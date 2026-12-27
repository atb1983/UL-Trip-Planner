/**
 * GearClosetPanel — inspector-slot adapter for Gear Closet.
 * ===================================================================
 * Rebuilt from scratch (2026-07-30) to match gear_closet_mockup.html
 * pixel-perfect. Follows ProfilePanel's mount/bindEvents pattern.
 *
 * NO import statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _escUrl(s) {
    return String(s || '').replace(/'/g, "\\'").replace(/\\/g, '\\\\');
  }

  // Broken external gear images (410/blocked host) degrade to the stored glyph.
  // `error` does not bubble, so listen in capture phase.
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('error', function (e) {
      var img = e && e.target;
      if (!img || !img.classList || !img.classList.contains('gc-ext-img')) return;
      // Remember the dead/blocked URL so the next render asks for the glyph
      // instead of requesting the same image again (the report showed one
      // blocked .jpeg fetched on every re-render).
      _gcMarkImgBad(img.getAttribute('src'));
      img.style.display = 'none';
      var fb = img.nextElementSibling;
      if (fb && fb.classList && fb.classList.contains('gc-img-fallback')) {
        fb.style.display = '';
      }
      var parent = img.parentNode;
      if (parent && parent.classList) {
        parent.classList.add('gc-img-failed');
        if (parent.classList.contains('vis-photo')) parent.classList.add('vis-photo--fallback');
      }
    }, true);
  }

  function _gcSvg(name, fallbackSvg) {
    try {
      var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
      if (name && icons[name]) return icons[name];
    } catch (_) {}
    return fallbackSvg || '';
  }
  function _gcStripLeadEmoji(str) {
    return String(str == null ? '' : str).replace(/^[^\p{L}\p{N}]+/u, '').trim();
  }
  var _GC_SVG_BACKPACK = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6.5V5a3 3 0 0 1 6 0v1.5"></path><rect x="5" y="6.5" width="14" height="14" rx="3"></rect><path d="M9 11h6"></path><path d="M9 15h6"></path></svg>';
  var _GC_SVG_WEIGHT = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v4"></path><path d="M6 7h12"></path><path d="M8 7l-3 6a3 3 0 0 0 6 0L8 7z"></path><path d="M16 7l-3 6a3 3 0 0 0 6 0l-3-6z"></path><path d="M12 7v14"></path></svg>';
  var _GC_SVG_CARD = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3.5" y="5" width="17" height="14" rx="2.5"></rect><path d="M7.5 9h5"></path><path d="M7.5 13h9"></path></svg>';
  var _GC_SVG_GRID = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4" y="4" width="6.5" height="6.5" rx="1.2"></rect><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"></rect><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"></rect><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"></rect></svg>';
  var _GC_SVG_LIST = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 6h12"></path><path d="M8 12h12"></path><path d="M8 18h12"></path><circle cx="4.5" cy="6" r="1"></circle><circle cx="4.5" cy="12" r="1"></circle><circle cx="4.5" cy="18" r="1"></circle></svg>';
  var _GC_SVG_NAME = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 18h16"></path><path d="M7 18 12 6l5 12"></path><path d="M9 14h6"></path></svg>';
  var _GC_SVG_FOLDER = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5H10l2 2h6.5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"></path></svg>';
  var _GC_SVG_PENCIL = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>';
  var _GC_SVG_FEATHER = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 4c-5.5.5-9.5 3-12 7-1.3 2.1-2 4.4-2 7 2.6 0 4.9-.7 7-2 4-2.5 6.5-6.5 7-12z"></path><path d="M6 18c2-2 5-5 10-10"></path></svg>';
  var _GC_SVG_SNOW = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v18"></path><path d="M4.5 7.5 19.5 16.5"></path><path d="M19.5 7.5 4.5 16.5"></path><path d="m9 5 3 2 3-2"></path><path d="m9 19 3-2 3 2"></path></svg>';
  var _GC_SVG_SHIRT = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 4 4 7l3 3 1-1v10h8V9l1 1 3-3-4-3-2 2h-4z"></path></svg>';
  var _GC_SVG_BOLT = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 2 4 14h6l-1 8 9-12h-6z"></path></svg>';

  // i18n — the established classic-include pattern (CrewPanel/SkytimePanel
  // + widget renderers): window._sharedPanel.t wraps globalT against the
  // EN+ES bridge dict with an English fallback; absent the bridge (early
  // boot, tests) the English fallback renders. Every user-facing string
  // goes through _t with a stable flat key + English value.
  var _S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };
  function _t(key, fallback) {
    if (typeof _S.t === 'function') return _S.t(key, fallback || key);
    return fallback || key;
  }

  // Fallback mutation epoch — works even when window.gearClosetStore is
  // unavailable (e.g. old/broken session), so in-flight getGearLibraryFull
  // fetches can be discarded after a local mutation instead of resurrecting
  // deleted items.
  var _gcMutationEpoch = 0;
  function _bumpGcEpoch() { _gcMutationEpoch++; }

  /** Phase 3 (reactive badge system): announce a gear change to keyed
   *  store subscribers (dashboard GearCloset widget re-syncs its counts,
   *  rail 'gear' badges refresh). Called at every gear mutation site. */
  function _notifyGearChanged() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.notify === 'function') {
        window.appDataStore.notify('gear');
      }
    } catch (_) { /* best-effort */ }
  }

  // THE ONE writer for the closet's persisted pair.
  //
  // The closet is persisted under TWO keys - `td_gear_closet` and
  // `trip_dialed_master_gear_cache` - and `_readItems` falls back from the first
  // to the second. Every writer must therefore update BOTH, or the pair drifts
  // and the next boot resurrects whatever the stale half still holds. Two sites
  // wrote only `td_gear_closet` (the background-resolve writer and the item-merge
  // writer), which is exactly how a confirmed delete could be undone: the delete
  // cleared both keys, then one of those writers put a stale list back into the
  // key the read PREFERS (user report: deleted all 67 items, the app confirmed
  // it, and 53 were back on the next open).
  //
  // Deliberately not a migration or a key rename: the read order stays
  // `td_gear_closet` first, so syncing the cache to the authoritative list
  // cannot discard items the app was already treating as current.
  function _closetStore() {
    return (typeof window !== 'undefined' && window.gearClosetStore) ? window.gearClosetStore : null;
  }
  // THE writer, delegated to the one owner (src/stores/gearClosetStore.mjs):
  // it sets the in-memory global and BOTH storage keys together and announces
  // the change once. Writing the pair apart is what let a confirmed delete come
  // back (67 deleted, 53 on the next open), so the pair is now the store's
  // business rather than each call site's.
  //
  // The fallback is the same pair, kept for load order only: the store is a
  // small module loaded in the shell's module block, and a panel that mounts
  // before it must still persist rather than silently drop the user's edit.
  function _persistCloset(items) {
    if (!Array.isArray(items)) return;
    _bumpGcEpoch();
    var store = _closetStore();
    if (store && typeof store.write === 'function') { store.write(items); return; }
    var json = JSON.stringify(items);
    try {
      if (window.localStorage) {
        window.localStorage.setItem('td_gear_closet', json);
        window.localStorage.setItem('trip_dialed_master_gear_cache', json);
      }
    } catch (_) { /* best-effort - never break the write */ }
  }

  // ── The delete TOMBSTONES: the read half of a delete ─────────────────────
  //
  // Reported as: "we delete items locally but not on the server … if I restart,
  // the app fetches again and I see a few remaining items." The local prune is
  // immediate; the server delete is a request that can still be queued, in
  // flight, or aborted by the app closing mid-write. While it is owed, the
  // server keeps answering `getGearLibraryFull` with the rows the user has
  // already thrown away — and the boot fetch applied them, which is the
  // resurrection half of the report.
  //
  // A tombstone is that record: this name is DELETED and still owed, so a
  // server-derived list must not repaint it. It is written in the same
  // synchronous block as the local prune (a fetch can never land between the
  // removal and the record that keeps it removed) and cleared the moment the
  // server confirms the row is gone — or the moment the name is written back
  // into the closet, which is the same statement.
  //
  // The owner is the closet store (`src/stores/gearClosetStore.mjs`): the key,
  // the shape (`{ [normalizedName]: epochMs }`) and the TTL prune all live
  // there. The raw fallbacks below are the SAME load-order exception as
  // `_persistCloset`'s — if the panel mounts before the store, a delete must
  // still record what it owes rather than silently drop the record — and they
  // mirror the store's key, shape and TTL deliberately.
  var GC_TOMBSTONE_KEY = 'td_gear_closet_tombstones';
  var GC_TOMBSTONE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  /** Normalize items (or bare names) to the canonical tombstone keys. */
  function _tombstoneKeys(names) {
    var out = [];
    var list = Array.isArray(names) ? names : [names];
    for (var i = 0; i < list.length; i++) {
      var key = _normItemName(_getItemName(list[i]) || list[i]);
      if (key) out.push(key);
    }
    return out;
  }

  function _writeDeleteTombstonesRaw(map) {
    try {
      if (window.localStorage) window.localStorage.setItem(GC_TOMBSTONE_KEY, JSON.stringify(map || {}));
    } catch (_) { /* best-effort */ }
    return map || {};
  }

  /** The live tombstones, pruned by age. The store owns this; see above. */
  function _readDeleteTombstones() {
    var store = _closetStore();
    if (store && typeof store.readTombstones === 'function') {
      try { return store.readTombstones() || {}; } catch (_) { /* fall through */ }
    }
    var map = {};
    try {
      var raw = window.localStorage && window.localStorage.getItem(GC_TOMBSTONE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) map = parsed;
    } catch (_) { map = {}; }
    var now = Date.now();
    var live = {};
    var aged = false;
    for (var k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      var at = Number(map[k]) || 0;
      if (at > 0 && now - at > GC_TOMBSTONE_TTL_MS) { aged = true; continue; }
      live[k] = at;
    }
    if (aged) _writeDeleteTombstonesRaw(live);
    return live;
  }

  /** Record names as deleted-but-unconfirmed. Called WITH the local prune. */
  function _addDeleteTombstones(names) {
    var keys = _tombstoneKeys(names);
    if (!keys.length) return;
    _bumpGcEpoch();
    var store = _closetStore();
    if (store && typeof store.addTombstones === 'function') {
      try { store.addTombstones(keys); return; } catch (_) { /* fall through */ }
    }
    var map = _readDeleteTombstones();
    var now = Date.now();
    for (var i = 0; i < keys.length; i++) map[keys[i]] = now;
    _writeDeleteTombstonesRaw(map);
  }

  /** The delete is confirmed (or void because the name is back on screen). */
  function _clearDeleteTombstones(names) {
    var keys = _tombstoneKeys(names);
    if (!keys.length) return;
    var store = _closetStore();
    if (store && typeof store.clearTombstones === 'function') {
      try { store.clearTombstones(keys); return; } catch (_) { /* fall through */ }
    }
    var map = _readDeleteTombstones();
    var changed = false;
    for (var i = 0; i < keys.length; i++) {
      if (Object.prototype.hasOwnProperty.call(map, keys[i])) { delete map[keys[i]]; changed = true; }
    }
    if (changed) { _bumpGcEpoch(); _writeDeleteTombstonesRaw(map); }
  }

  /**
   * Filter a list through the tombstones — the whole point of the record.
   *
   * STRICT: a tombstoned name is dropped, full stop. It used to be KEPT when it
   * was also present in the local closet ("back on screen = not deleted"), and
   * that release rule is exactly what let a stale cache defeat the record: a
   * boot read (the pack widget, the optimizer, a hydrated localStorage pair)
   * writes the server's rows back into the closet, so the deleted name is
   * suddenly "present locally", the next fetch clears its tombstone instead of
   * hiding it, and the rows are on screen for good. The user saw the inverse
   * half of the same defect: 104 rows painted on open, then removed ~500ms
   * later when the fetch finally filtered them.
   *
   * A name genuinely written back by the user is released EXPLICITLY at the
   * write-back site — `_clearDeleteTombstones` in the refusal restore below, the
   * Gear Edit dialog's own clear, and the default-gear import — so the "no name
   * is hidden forever" guarantee still holds (those clears, plus the TTL)
   * without letting a cache speak for the user.
   */
  function _applyDeleteTombstones(items) {
    if (!Array.isArray(items) || !items.length) return items;
    var tomb = _readDeleteTombstones();
    if (!Object.keys(tomb).length) return items;
    var kept = [];
    for (var i = 0; i < items.length; i++) {
      var key = _normItemName(_getItemName(items[i]));
      if (!key || !tomb[key]) kept.push(items[i]);
    }
    var dropped = items.length - kept.length;
    if (dropped && globalThis._Logger && typeof globalThis._Logger.debug === 'function') {
      globalThis._Logger.debug('[GearCloset] hid ' + dropped + ' item(s) whose delete is still owed');
    }
    return kept;
  }

  /**
   * The closet as the panel may PAINT it: the local list minus names whose
   * delete is still owed.
   *
   * The mount paint used to read the raw cache, so a stale copy — a boot fetch's
   * answer, a hydrated localStorage pair, the previous session's rows — put
   * deleted items on screen until the fetch resolved and repainted them out.
   * That is the "104 items, then empty half a second later" report. Paint and
   * fetch now answer from the same rule, so the FIRST frame is already correct:
   * the closet reads empty the moment its items are owed a delete.
   */
  function _paintableItems() {
    return _applyDeleteTombstones(_readItems());
  }

  // One-time heal on load (user request): legacy cached items that still
  // carry duplicated / ';'-joined / category-label tags show the old blob
  // everywhere until edited. Delegates to the canonical store heal
  // (window.appDataStore.healGearTags — appDataStore.mjs loads before this
  // panel in index-shell.html) and persists back ONLY when something
  // changed (dirty-detection → existing data heals exactly once). Skipped
  // in standalone/test contexts where the store is absent (fixtures pass
  // clean cachedGearItems anyway).
  function _healCachedTags(items) {
    if (!items || typeof window.appDataStore !== 'object' ||
        typeof window.appDataStore.healGearTags !== 'function') return items;
    try {
      if (window.appDataStore.healGearTags(items)) {
        // PR-SEP-6 (audit D7): through the ONE writer, like every other site.
        _persistCloset(items);
      }
    } catch (_) { /* best-effort — never break the read */ }
    return items;
  }

  function _readItems() {
    if (typeof window === 'undefined') return [];
    // An EMPTY `cachedGearItems` must not shadow a persisted closet. The guard
    // was `Array.isArray(...)`, and `[]` passes it - so once the in-memory global
    // was emptied (a mass delete sets it to []), every later read returned []
    // without ever consulting storage, while the panel still DISPLAYED items
    // fetched from elsewhere. That is why the gear export reported nothing to
    // export while 41 items were on screen (user report): `_openGearExport`
    // hands the exporter exactly what this returns.
    //
    // An empty global therefore only wins when storage is empty too, which is
    // the one case where "the closet really is empty" is the correct answer.
    var store = _closetStore();
    if (store && typeof store.read === 'function') {
      return _healCachedTags(store.read());
    }
    // Load-order fallback: the same rule, inline. A non-empty global wins; an
    // EMPTY one must not shadow a populated store - `Array.isArray([])` is true,
    // and that guard is what made the export report nothing while 41 items were
    // on screen.
    if (Array.isArray(window.cachedGearItems) && window.cachedGearItems.length) {
      return _healCachedTags(window.cachedGearItems);
    }
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) {
          _healCachedTags(p);
          window.cachedGearItems = p;
          return p;
        }
      }
    } catch (_) { }
    try {
      // PR-SEP-8c (audit D9): the read fallback is KEPT, and this is why. Unlike
      // the three write branches it is not dead everywhere — the widget-preview
      // stub (WidgetsPanel.html:2300) exposes getAll(), so this fires there and
      // returns three FAKE items over the real closet. In the running app
      // window.GearRepository is undefined and it never fires at all. Changing
      // preview behaviour is not what D9 asks for, so the branch stays and its
      // true reachability is recorded here rather than left to be misread as a
      // second source of truth.
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) {
          _healCachedTags(all);
          window.cachedGearItems = all;
          return all;
        }
      }
    } catch (_) { }
    return [];
  }

  // True when running inside the Electron desktop shell (window.
  // tripdialedDesktop is exposed by desktop/preload.js). The keyboard
  // shortcuts footer + the keydown listeners are desktop-only affordances
  // (user request): in a browser there is no kbd footer and no shortcuts.
  function _isDesktop() {
    try { return typeof window !== 'undefined' && !!window.tripdialedDesktop; } catch (_) { return false; }
  }

  // Shared guided gear exporter (js/gear-exporter.mjs) — one dialog shows a
  // summary of what will be exported + a format picker (CSV · PDF · JPG),
  // mirroring the route exporter. Falls back to the direct CSV download when
  // the exporter module hasn't loaded. Lives at MODULE scope (not in
  // _bindEvents) because the delegated document-level detail handler also
  // routes single-item Export here — a bind-scoped copy was a ReferenceError
  // at runtime ("_openGearExport is not defined").
  function _openGearExport(items) {
    if (items && items.length && typeof window.GearExporter === 'object' && typeof window.GearExporter.start === 'function') {
      window.GearExporter.start(items);
      return;
    }
    if (items && items.length && typeof window.globalExportGearLibraryToCsv === 'function') {
      window.globalExportGearLibraryToCsv(items);
    }
  }

  function _getUnitPref() {
    try {
      if (typeof window !== 'undefined' && window.Storage && window.Storage.agm && typeof window.Storage.agm.getWeightUnit === 'function') {
        return window.Storage.agm.getWeightUnit() === 'oz' ? 'oz' : 'g';
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem('pref_unit') === 'oz' ? 'oz' : 'g';
      }
    } catch (_) {}
    return 'g';
  }

  // Unit sits directly against the amount (user request): '61g', '1.5kg' (or '2.1oz', '1.2lb')
  // — no space between the number and the unit.
  function _fmtWeight(g) {
    var isOz = _getUnitPref() === 'oz';
    if (isOz) {
      var oz = (g || 0) * 0.03527396;
      if (oz >= 16) {
        var lbs = oz / 16;
        return lbs.toFixed(1) + 'lb';
      }
      return (oz < 10 ? oz.toFixed(1) : Math.round(oz)) + 'oz';
    }
    if (g >= 1000) return (g / 1000).toFixed(1) + 'kg';
    return Math.round(g) + 'g';
  }
  function _fmtCardWt(g) {
    var isOz = _getUnitPref() === 'oz';
    if (isOz) {
      var oz = (g || 0) * 0.03527396;
      if (oz >= 16) {
        var lbs = oz / 16;
        return lbs.toFixed(1) + '<span class="unit">lb</span>';
      }
      return (oz < 10 ? oz.toFixed(1) : Math.round(oz)) + '<span class="unit">oz</span>';
    }
    if (g >= 1000) return (g / 1000).toFixed(1) + '<span class="unit">kg</span>';
    return Math.round(g) + '<span class="unit">g</span>';
  }

  // Canonical taxonomy lives in src/services/GearTaxonomy.mjs, reached via
  // the `window.GearTaxonomy` bridge (this classic include-pipeline IIFE
  // cannot `import`). The bridge loads in the deferred shell module block and
  // is read at render time, so it is available here. `_tax()` degrades to null
  // so a missing bridge (or a test sandbox) falls back to the prior raw-label
  // behavior instead of throwing. The enum is NOT duplicated here.
  function _tax() {
    try { return (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { return null; }
  }
  // Backpack-as-category detection: the canonical 'Backpack 🎒' storage label
  // (GearTaxonomy.BACKPACK — a backpack was temporarily stored as
  // `Essentials 🧭>Pack`, which the taxonomy now relocates) or any pack-named
  // category. Shared by the icon resolution and the category-chip sort so the
  // pack row is consistent.
  function _isBackpackCat(cat) {
    var n = String(cat || '').toLowerCase();
    return n.indexOf('🎒') !== -1 || n.indexOf('backpack') !== -1
      || n.indexOf('daypack') !== -1 || n.indexOf('rucksack') !== -1;
  }
  function _catIcon(cat) {
    var tx = _tax();
    if (tx) {
      var k = (typeof tx.normalizeCategory === 'function') ? tx.normalizeCategory(cat) : String(cat || '').trim();
      // Chrome first: the shared stroke mark the dialog pills and every other
      // taxonomy surface use. The emoji below stays as the early-boot fallback.
      if (typeof tx.iconSvg === 'function') {
        var svg = '';
        try { svg = _isBackpackCat(cat) ? tx.iconSvg('Backpack') : tx.iconSvg(k); } catch (_) { svg = ''; }
        if (svg) return svg;
      }
      var m = (k && tx.CATEGORIES) ? tx.CATEGORIES[k] : null;
      if (m) return m.icon;
      // A pack's category is 'Backpack 🎒' (GearTaxonomy.BACKPACK); any other
      // pack-named category a legacy row still carries gets the same emoji
      // (user request) instead of the neutral 📦.
      var bp = tx.BACKPACK;
      if (_isBackpackCat(cat)) return (bp && bp.icon) || '🎒';
      return '📦';
    }
    var k2 = String(cat || '').trim();
    var n = k2.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    var legacy = { 'clothing': '🧥', 'companion': '🐕', 'sleep': '🛌', 'nutrition': '🍳', 'essentials': '🧭', 'other': '📦', 'backpack': '🎒' };
    return legacy[n] || (_isBackpackCat(cat) ? '🎒' : '📦');
  }
  function _catLabel(cat) {
    var tx = _tax();
    var raw = tx ? tx.label(cat) : String(cat || '').trim();
    var norm = String(raw || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]\uFE0F?/gu, '')
      .replace(/[&]/g, ' & ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    var keyMap = {
      'backpack': 'onboarding.welcome.breakdown.cat.backpack',
      'clothing': 'onboarding.welcome.breakdown.cat.clothing',
      'companion': 'onboarding.welcome.breakdown.cat.companion',
      'sleep': 'onboarding.welcome.breakdown.cat.sleep',
      'shelter': 'onboarding.welcome.breakdown.cat.shelter',
      'cook & hydration': 'onboarding.welcome.breakdown.cat.cookhydration',
      'cook and hydration': 'onboarding.welcome.breakdown.cat.cookhydration',
      'cook hydration': 'onboarding.welcome.breakdown.cat.cookhydration',
      'cooking & hydration': 'onboarding.welcome.breakdown.cat.cookhydration',
      'cocina e hidratacion': 'onboarding.welcome.breakdown.cat.cookhydration',
      'essentials': 'onboarding.welcome.breakdown.cat.essentials',
      'other': 'onboarding.welcome.breakdown.cat.other'
    };
    var key = keyMap[norm];
    if (key) {
      try {
        if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
          var gt = window.globalT(key, '');
          if (gt && gt !== key && gt !== raw) return gt;
        }
      } catch (_) {}
      var translated = _t(key, raw);
      if (translated && translated !== key) return translated;
    }
    return raw;
  }
  // Chip display label: backpack categories render bare ('Backpack') so the
  // canonical 🎒 icon is not doubled by the emoji-suffixed stored label.
  function _chipLabel(cat) {
    var lbl = _catLabel(cat);
    return _isBackpackCat(cat) ? String(lbl).replace(/\p{Extended_Pictographic}/gu, '').trim() : lbl;
  }
  // Canonical per-category color (GearTaxonomy.color) — used to tint the
  // category weight bars so each category has its own accent. Falls back to
  // the taxonomy cyan when the bridge is missing (same degrade as _catIcon).
  function _catColor(cat) {
    var tx = _tax();
    if (tx && typeof tx.color === 'function') return tx.color(cat);
    return '#38bdf8';
  }
  // Canonical SUBCATEGORY tint (user request 2026-11-25): a subcategory group
  // borrows its category's hue and takes its own shade of it
  // (GearTaxonomy.subColor), so the group bands read as one family — the same
  // shade the pack's subcategory badge paints. Falls back to the category tint
  // when the taxonomy bridge is absent, which is the old behaviour.
  function _subColorFor(cat, sub) {
    var tx = _tax();
    if (tx && typeof tx.subColor === 'function') {
      var c = tx.subColor(cat, sub);
      if (c) return c;
    }
    return _catColor(cat);
  }

  // Donut ring = the closet's weight split across its categories. The top four
  // categories fill the ring; anything left is a neutral remainder arc. This
  // describes the LIBRARY, not a trip pack (the two are different: a trip
  // carries a subset of the closet).
  function _categoryRingBg(catByWeight, categoryWeight, totalWeight) {
    if (!(totalWeight > 0)) return 'rgba(148, 163, 184, 0.18)';
    // Arcs are separated by GAP. Two opaque conic stops that meet on the same
    // percentage share that boundary: at 72px the antialiased seam mixes the
    // two colours into a third and reads as overlapping wedges. The gap shows
    // the ring's track, so every category owns its arc outright.
    var GAP = 1.2;
    var stops = [];
    var acc = 0;
    for (var i = 0; i < catByWeight.length && i < 4; i++) {
      var cat = catByWeight[i];
      var pct = (Number(categoryWeight[cat]) / totalWeight) * 100;
      if (!(pct > 0)) continue;
      var start = Math.min(acc + (stops.length ? GAP / 2 : 0), 100);
      var end = Math.min(acc + pct, 100) - GAP / 2;
      if (end > start) {
        stops.push(_catColor(cat) + ' ' + start.toFixed(2) + '% ' + end.toFixed(2) + '%');
      }
      acc += pct;
    }
    var remStart = Math.min(acc + (stops.length ? GAP / 2 : 0), 100);
    if (acc < 99.99 && remStart < 100) stops.push('rgba(148, 163, 184, 0.22) ' + remStart.toFixed(2) + '% 100%');
    return stops.length ? 'conic-gradient(from -90deg, ' + stops.join(', ') + ')' : 'rgba(148, 163, 184, 0.18)';
  }

  // Canonical order for grouped headers. Category and subcategory sections
  // follow GearTaxonomy.ORDER / CATEGORIES[cat].subs, never item count: the
  // taxonomy is the catalog's reading order (Clothing before Sleep before
  // Shelter, Tent before Tarp), and count-sorting made the grid jump around as
  // the library changed. Unknown groups sink below the canonical set.
  function _txOrder() {
    var tx = _tax();
    return (tx && Array.isArray(tx.ORDER)) ? tx.ORDER : null;
  }
  function _catRank(cat) {
    var order = _txOrder();
    if (!order) return 0;
    var i = order.indexOf(_catLabel(cat));
    return i === -1 ? order.length : i;
  }
  function _canonSubName(token) {
    var raw = String(token || '');
    var tx = _tax();
    if (tx && typeof tx.normalizeSubcategory === 'function') {
      try { raw = tx.normalizeSubcategory(raw) || raw; } catch (_) { /* keep raw */ }
    }
    var sep = raw.lastIndexOf('>');
    return (sep === -1 ? raw : raw.slice(sep + 1)).trim();
  }
  function _subRank(catKey, token) {
    var tx = _tax();
    if (!tx || typeof tx.subs !== 'function') return 0;
    var list = [];
    try { list = tx.subs(_catLabel(catKey || '')) || []; } catch (_) { list = []; }
    if (!list.length) return 0;
    var i = list.indexOf(_canonSubName(token));
    return i === -1 ? list.length : i;
  }
  function _subParentCat(token) {
    var raw = String(token || '');
    var sep = raw.lastIndexOf('>');
    return sep === -1 ? '' : _catLabel(raw.slice(0, sep).trim());
  }
  function _flatSubRank(group) {
    var cat = _subParentCat(group.key);
    if (!cat) return Number.MAX_SAFE_INTEGER;
    return _catRank(cat) * 1000 + _subRank(cat, group.key);
  }
  function _cmpCanonicalGroups(a, b, rankFn) {
    var au = a.key === 'Uncategorized' || a.key === 'any';
    var bu = b.key === 'Uncategorized' || b.key === 'any';
    if (au || bu) return au === bu ? 0 : (au ? 1 : -1);
    var ra = rankFn(a), rb = rankFn(b);
    if (ra !== rb) return ra - rb;
    if (a.items.length !== b.items.length) return b.items.length - a.items.length;
    return String(a.label || a.key).localeCompare(String(b.label || b.key));
  }

  /** Normalize an item's tags to a clean array (for the search haystack).
   *  Tags are stored as an array, or as a ';'/','-separated string (CSV
   *  export). Falsy entries are filtered in BOTH shapes, so a stray ''
   *  never pollutes the search string (mirrors the detail view's tag
   *  normalization). */
  function _itemTags(item) {
    if (!item) return [];
    if (Array.isArray(item.tags)) return item.tags.filter(Boolean);
    if (typeof item.tags === 'string' && item.tags.trim()) {
      return item.tags.split(/[;,]/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    return [];
  }

  /** Resolve a human-readable name from any gear item shape. Defined at
   *  module scope because BOTH the in-panel bulk-delete flow and the
   *  module-level window.globalDeleteGearItemFromDetail seam consume it
   *  (the detail subpanel's confirm dialog runs outside mount()'s scope).
   *  Previously defined inside mount(), the global delete path threw
   *  `ReferenceError: _getItemName is not defined` on confirm. */
  function _getItemName(it) {
    if (!it) return '';
    if (typeof it === 'string') return it.trim();
    if (Array.isArray(it)) return (it[0] || '').toString().trim();
    var nm = it.name || it.item || it.displayName || it.Item || it['Item Name'] || it.title || it.label || '';
    return String(nm || '').trim();
  }

  /** Build the search haystack for a gear item — name · brand · category
   *  label · tags, lowercased. Mirrors the legacy AllGearManager's
   *  data-search contract (its searchStr also covers name/brand/category/
   *  desc/tags) so the Gear Closet search behaves consistently: a tag match
   *  (e.g. "rain" or "insulation") finds the item even though tags don't
   *  render on the card itself. */
  function _searchHaystack(item) {
    return [item.name || item.displayName || '', item.brand || '', _catLabel(item.category || 'Other'), _subLabel(item)]
      .concat(_itemTags(item))
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }

  var _SUB_LABEL_KEYS = {
    // Other's catch-all filing (user request 2026-12-13: "others › any … it
    // should be canonical"). Its label is a WORD, so it needs both locales.
    'Any': 'panel.gearCloset.sub.any',
    'Accessories': 'panel.gearCloset.sub.accessories',
    'Active Layer': 'panel.gearCloset.sub.activeLayer',
    'Bag': 'panel.gearCloset.sub.bag',
    'Bivy': 'panel.gearCloset.sub.bivy',
    'Bottle': 'panel.gearCloset.sub.bottle',
    'Bottoms': 'panel.gearCloset.sub.bottoms',
    // The companion's own kit filings and the two new Other catch-alls (user
    // request 2026-12-13: "add more subcategories for the companion category …
    // also for essentials and … others"). Every one is a WORD, so it needs both
    // locales.
    'Comfort': 'panel.gearCloset.sub.comfort',
    'Cookware': 'panel.gearCloset.sub.cookware',
    'Documents': 'panel.gearCloset.sub.documents',
    'Dog Clothing': 'panel.gearCloset.sub.dogClothing',
    'Dog First Aid': 'panel.gearCloset.sub.dogFirstAid',
    'Dog Food': 'panel.gearCloset.sub.dogFood',
    'Dog Gear': 'panel.gearCloset.sub.dogGear',
    'Dog Hydration': 'panel.gearCloset.sub.dogHydration',
    'Dog Sleep': 'panel.gearCloset.sub.dogSleep',
    'Emergency': 'panel.gearCloset.sub.emergency',
    'Electronics': 'panel.gearCloset.sub.electronics',
    'Filter': 'panel.gearCloset.sub.filter',
    'Fire': 'panel.gearCloset.sub.fire',
    'First Aid': 'panel.gearCloset.sub.firstAid',
    'Food': 'panel.gearCloset.sub.food',
    'Gloves': 'panel.gearCloset.sub.gloves',
    'Groundsheet': 'panel.gearCloset.sub.groundsheet',
    'Head': 'panel.gearCloset.sub.head',
    'Neck': 'panel.gearCloset.sub.neck',
    'Headlamp': 'panel.gearCloset.sub.headlamp',
    'Hydration': 'panel.gearCloset.sub.hydration',
    'Hygiene': 'panel.gearCloset.sub.hygiene',
    'Mobile': 'panel.gearCloset.sub.mobile',
    'Navigation': 'panel.gearCloset.sub.navigation',
    'Other': 'panel.gearCloset.sub.other',
    'Others': 'panel.gearCloset.sub.others',
    'Pack': 'panel.gearCloset.sub.pack',
    'Pack Liner': 'panel.gearCloset.sub.packLiner',
    'Pad': 'panel.gearCloset.sub.pad',
    'Repair': 'panel.gearCloset.sub.repair',
    'Shell': 'panel.gearCloset.sub.shell',
    'Tools': 'panel.gearCloset.sub.tools',
    'Waste': 'panel.gearCloset.sub.waste',
    'Shoes': 'panel.gearCloset.sub.shoes',
    'Socks': 'panel.gearCloset.sub.socks',
    'Poles': 'panel.gearCloset.sub.poles',
    'Stakes': 'panel.gearCloset.sub.stakes',
    'Static': 'panel.gearCloset.sub.static',
    'Stove': 'panel.gearCloset.sub.stove',
    'Sun Protection': 'panel.gearCloset.sub.sunProtection',
    'Tarp': 'panel.gearCloset.sub.tarp',
    'Tent': 'panel.gearCloset.sub.tent',
    'Top': 'panel.gearCloset.sub.top',
    'Waterproof Cover': 'panel.gearCloset.sub.waterproofCover',
    'Winter Fuel': 'panel.gearCloset.sub.winterFuel'
  };
  function _subCatDisplayLabel(rawLabel) {
    var label = String(rawLabel == null ? '' : rawLabel).trim();
    if (!label) return '';
    var key = _SUB_LABEL_KEYS[label];
    if (key) {
      var translated = _t(key, label);
      if (translated && translated !== key) return translated;
      try {
        if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
          var gt = window.globalT(key, '');
          if (gt && gt !== key) return gt;
        }
      } catch (_) {}
    }
    return label;
  }

  // Subcategory label extraction: stored tokens are display-form
  // ('Clothing 🧥>Active Layer' — parent label > sub label, ';'-joined for
  // multiple). Renders the sub label(s), falling back to the raw token when
  // it has no '>' separator. Returns '' when the item has none — shared by
  // the grid card, table row, and detail spec card (user request: the
  // subcategory must show in every list surface, not just the detail).
  function _subLabel(item) {
    if (!item || item.subcategory == null) return '';
    var subTokens = Array.isArray(item.subcategory)
      ? item.subcategory.map(function (s) { return String(s).trim(); }).filter(Boolean)
      : String(item.subcategory).split(';').map(function (s) { return String(s).trim(); }).filter(Boolean);
    var subParts = [];
    for (var st = 0; st < subTokens.length; st++) {
      var sp = subTokens[st].split('>');
      var subTxt = (sp.length > 1 ? sp.slice(1).join('>') : subTokens[st]).trim();
      // Renamed subcategory values render canonically ('Camp Layer' → 'Static')
      // even for an item the one-pass store migration has not rewritten yet —
      // one alias table (GearTaxonomy), no second list here.
      try {
        var tax = window.GearTaxonomy;
        if (tax && typeof tax.normalizeSubcategory === 'function') subTxt = tax.normalizeSubcategory(subTxt) || subTxt;
      } catch (_) { /* keep the raw token */ }
      subParts.push(_subCatDisplayLabel(subTxt));
    }
    return subParts.filter(Boolean).join(', ');
  }

  // Backpack-as-gear: name heuristic mirroring the dialog's _isBackpackName
  // (Essentials > Pack + the carry regex) so legacy packs without the flag
  // still surface their capacity/comfort spec cards in the detail panel. The
  // explicit isBackpack flag is checked at the call site.
  function _isCarryName(item) {
    if (!item) return false;
    // THE SUB DECIDES THE PACK (user report 2026-12-13: "don't treat this as a
    // backpack, as it is just an 'other' subcategory — the real backpack is the
    // one that has the pack subcategory"). A row that states a subcategory and
    // it is not the pack token states no pack spec, whatever its category or a
    // stale flag says.
    var subStated0 = Array.isArray(item.subcategory)
      ? item.subcategory.join(' ').trim()
      : String(item.subcategory || '').trim();
    if (subStated0) {
      var tax0 = null;
      try { tax0 = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { tax0 = null; }
      var saysPack0 = (tax0 && typeof tax0.isBackpackSubcategory === 'function')
        ? !!tax0.isBackpackSubcategory(item.subcategory)
        : /(^|>|;)\s*pack\s*$/i.test(subStated0);
      if (!saysPack0) return false;
    }
    if (/\b(backpack|daypack|rucksack|fastpack|framepack|haul pack|hiking pack|day pack|trekking pack|overnight pack)\b/.test(String(item.name || item.item || '').toLowerCase())
      && !/(pack liner|packable|packing|pack cover|rain cover)/.test(String(item.name || item.item || '').toLowerCase())) {
      return true;
    }
    var subs = Array.isArray(item.subcategory)
      ? item.subcategory.join(' ')
      : String(item.subcategory || '');
    // The pack's OTHER subs are not packs: a liner or a cover must not bring
    // the backpack spec cards (capacity/comfort) with it, and '>Pack Liner'
    // would otherwise match the '>Pack ' prefix below.
    if (/pack liner|waterproof cover|pack cover/i.test(subs)) return false;
    return /(^|>|\s)pack(\s|$)/i.test(subs);
  }

  // Load-grade color for the hero's base-weight stat (user request: "use
  // color grading — red usually looks like overweight"). Same pack-aware
  // thresholds as the donut badge: red when the base is OVER the pack's
  // comfort load, amber when near it (80–100%), green when it fits (≤
  // comfort, above half), cyan when it's at or under half (ultralight).
  // No pack → generic 4.5/9.0 kg thresholds. Returns the CSS class suffix
  // ('over' | 'near' | 'fit' | 'ul') for the .gc-hero-stat--* palette.
  function _baseWeightGrade(packWeightG, bp) {
    if (bp && bp.comfortWeightG != null && Number(bp.comfortWeightG) > 0) {
      var com = Number(bp.comfortWeightG);
      if (packWeightG > com) return 'over';
      if (packWeightG > com * 0.8) return 'near';
      if (packWeightG > com / 2) return 'fit';
      return 'ul';
    }
    if (packWeightG > 9000) return 'over';
    if (packWeightG > 4500) return 'near';
    return 'ul';
  }

  // Backpack-aware weight classification for the recommendations snapshot:
  // when the closet owns a backpack with a comfort load, the base-weight
  // verdict is relative to THAT pack (docs/backpack-gear-feature.md §5) —
  // ultralight = at most half the comfort weight — instead of the generic
  // 4.5/9.0 kg thresholds. There is NO pack-specific "Over" badge: above
  // comfort returns '' so the caller falls back to the generic verdict.
  function _packVerdictBadge(packWeightG, bp) {
    if (!bp) return '';
    var comfortG = Number(bp.comfortWeightG);
    if (!(bp.comfortWeightG != null && !isNaN(comfortG) && comfortG > 0)) return '';
    var name = _esc(String(bp.name || bp.item || 'backpack'));
    var ulKg = (comfortG / 2000).toFixed(1);
    var comKg = (comfortG / 1000).toFixed(1);
    if (packWeightG <= comfortG / 2) {
      return '<span class="gc-badge gc-badge--super">⚡ ' + _t('panel.gearCloset.ulFor', 'UL for') + ' ' + name + ' (&lt;' + ulKg + 'kg)</span>';
    }
    if (packWeightG <= comfortG) {
      return '<span class="gc-badge gc-badge--light">✅ ' + _t('panel.gearCloset.fits', 'Fits') + ' ' + name + ' (≤' + comKg + 'kg)</span>';
    }
    return '';
  }

  // Detail-hero icon resolution: prefer the item's subcategory icon from the
  // canonical gear taxonomy (window.CONFIG.UNIFIED_GEAR_TAXONOMY — exposed by
  // Config.mjs for classic-script consumers) and fall back to the detected
  // name/category emoji when there is no matching subcategory. Stored
  // subcategory tokens are display-form ('Clothing 🧥>Active Layer' — parent
  // label > sub label, ';'-joined for multiple), so the lookup matches by
  // normalized label (emoji + punctuation stripped, lowercased) against the
  // taxonomy's category/subcategory labels. Returns '' when nothing matches
  // so the caller can fall through the chain.
  function _subCatIcon(item) {
    if (!item) return '';
    var raw = item.subcategory;
    var tokens = Array.isArray(raw)
      ? raw.map(function (s) { return String(s).trim(); }).filter(Boolean)
      : (typeof raw === 'string' && raw.trim()
          ? raw.split(';').map(function (s) { return String(s).trim(); }).filter(Boolean)
          : []);
    if (!tokens.length) return '';
    // Canonical chrome first: the SAME stroke mark the dialog's sub-pills draw.
    var bridge = _tax();
    if (bridge && typeof bridge.subIconSvg === 'function') {
      for (var bi = 0; bi < tokens.length; bi++) {
        var bparts = String(tokens[bi]).split('>');
        if (bparts.length < 2) continue;
        var bsvg = '';
        try { bsvg = bridge.subIconSvg(bparts[0], bparts.slice(1).join('>')); } catch (_) { bsvg = ''; }
        if (bsvg) return bsvg;
      }
    }
    var tax = (typeof window !== 'undefined' && window.CONFIG && window.CONFIG.UNIFIED_GEAR_TAXONOMY)
      ? window.CONFIG.UNIFIED_GEAR_TAXONOMY : null;
    if (!tax) return '';
    var norm = function (s) { return String(s == null ? '' : s).replace(/[^\p{L}\p{N}]/gu, '').toLowerCase(); };
    var catKeys = Object.keys(tax);
    // Scan ALL tokens (not just the first): legacy items can carry several
    // 'Parent>Sub' tokens, and any one that matches the taxonomy wins.
    for (var ti = 0; ti < tokens.length; ti++) {
      var parts = String(tokens[ti]).split('>');
      if (parts.length < 2) continue;
      var parentNorm = norm(parts[0]);
      var subNorm = norm(parts[1]);
      if (!parentNorm || !subNorm) continue;
      for (var i = 0; i < catKeys.length; i++) {
        var cat = tax[catKeys[i]];
        if (!cat || !cat.subcategories || norm(cat.label) !== parentNorm) continue;
        var subs = cat.subcategories;
        var subKeys = Object.keys(subs);
        for (var j = 0; j < subKeys.length; j++) {
          var sub = subs[subKeys[j]];
          if (sub && (norm(sub.label) === subNorm || norm(subKeys[j]) === subNorm)) return sub.icon || '';
        }
      }
    }
    return '';
  }

  // The item's own visual fields. A closet row reaches this panel from
  // several writers, and they do not all spell the photo the same way:
  // `imgUrl` is the local cache's field, `imageUrl` is the sheets/CSV field,
  // and older payloads used `photoUrl` / `photo`. Reading only `imgUrl` made
  // an imported item's real image invisible everywhere while the fallback
  // category glyph filled the tile.
  function _itemPhoto(item) {
    if (!item) return '';
    var raw = item.imgUrl || item.imageUrl || item.photoUrl || item.image || item.photo || '';
    if (typeof raw !== 'string') return '';
    raw = raw.trim();
    return /^https?:\/\//i.test(raw) ? raw : '';
  }

  // The item's own stored glyph, then the taxonomy's subcategory mark, then
  // name detection, then the category mark. A stored `emoji`/`icon` is the
  // user's item — it must outrank a generic subcategory glyph, or a real
  // "🧸" row displays the same 🛌 as every other sleep item.
  // The starter closet is GENERATED from the canonical GearKit catalog, and
  // the catalog's per-item `icon` is the real mark the item was saved with.
  // Seeded rows do not carry their own emoji/icon through the import row
  // shape, so without this lookup every default item fell through to the
  // shared taxonomy glyph — a Sun Hat / Cap showed the generic accessory tag
  // instead of 🧢 (user report). Exact-name match only; the catalog is the
  // single source of truth for these icons.
  function _kitIcon(name) {
    var kit = (typeof window !== 'undefined') ? window.GearKit : null;
    if (!kit || !kit.SUGGEST || !name) return '';
    // The starter list is imported under the reader's LANGUAGE, so a seeded row
    // is 'Botines para perro' while the catalogue says 'Dog Booties'. Resolve
    // through GearKit's both-spellings lookup first — otherwise every seeded
    // row loses its catalogue glyph the moment it is imported in Spanish.
    if (typeof kit.catalogEntryForName === 'function') {
      var hit = kit.catalogEntryForName(name);
      if (hit && hit.entry && hit.entry.icon) return hit.entry.icon;
    }
    var want = String(name).trim().toLowerCase();
    var cats = Object.keys(kit.SUGGEST);
    for (var ci = 0; ci < cats.length; ci++) {
      var list = kit.SUGGEST[cats[ci]] || [];
      for (var ii = 0; ii < list.length; ii++) {
        var entry = list[ii];
        if (entry && entry.icon && String(entry.name || '').trim().toLowerCase() === want) return entry.icon;
      }
    }
    return '';
  }

  function _itemGlyph(item) {
    if (!item) return _catIcon('Other');
    var own = (typeof item.emoji === 'string' && item.emoji.trim())
      ? item.emoji.trim()
      : (typeof item.icon === 'string' && item.icon.trim() ? item.icon.trim() : '');
    // Stored icons are text glyphs. Refuse markup here rather than treating a
    // user/imported value as trusted HTML; trusted SVG comes from _catIcon.
    if (own && own.indexOf('<') === -1) return _esc(own);
    var kitIcon = _kitIcon(item.name || '');
    if (kitIcon) return _esc(kitIcon);
    var detected = (window.globalGetGearIcon ? window.globalGetGearIcon(item.name || '', item.category) : '');
    return _subCatIcon(item) || (detected ? _esc(detected) : '') || _catIcon(item.category);
  }

  // Table name-cell visual: the item's own picture/glyph in a tinted chip, so
  // the row shows the stored item rather than a generic category mark (user
  // request — the td used to render only the category emoji).
  function _tdNameVisual(item) {
    var img = _itemPhoto(item);
    // A blocked photo is not requested a second time: the row shows the glyph
    // the fallback would have swapped in anyway.
    if (img && _gcImgKnownBad(img)) return '<span class="gc-td-name-ico" aria-hidden="true">' + _itemGlyph(item) + '</span>';
    if (img) {
      // Single-quoted src so _escUrl's quote/backslash escaping applies
      // (mirrors _cardVisual's XSS-safe img contract, AGENTS.md §3.6).
      return '<button type="button" class="gc-td-name-ico gc-td-name-ico--img gc-td-name-visual" data-gc-img="' + _esc(img) + '" data-gc-img-name="' + _esc(item.name || item.displayName || '') + '" title="' + _esc(_t('panel.gearCloset.viewImage', 'View image')) + '" aria-label="' + _esc(_t('panel.gearCloset.viewImageOf', 'View image of {name}').replace(/\{name\}/g, item.name || item.displayName || _t('panel.gearCloset.item', 'item'))) + '"><img class="gc-td-name-img gc-ext-img" src=\'' + _escUrl(img) + '\' alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" /><span class="gc-img-fallback" aria-hidden="true" style="display:none">' + _itemGlyph(item) + '</span></button>';
    }
    return '<span class="gc-td-name-ico" aria-hidden="true">' + _itemGlyph(item) + '</span>';
  }

  // Card icon visual: prefer the item's real photo, else its own stored
  // glyph, else the canonical subcategory icon, else the detected element
  // emoji, else the category emoji. Returns the full inner-HTML for
  // .gc-card-ico-wrap.
  function _cardVisual(item) {
    var img = _itemPhoto(item);
    if (img && _gcImgKnownBad(img)) return _itemGlyph(item);
    if (img) {
      // Single-quoted src so _escUrl's quote/backslash escaping applies
      // (it escapes ' and \\ but NOT " — double-quoting here would let a
      // crafted http(s) URL inject an onerror handler, AGENTS.md §3.6).
      return '<img class="gc-card-ico-img gc-ext-img" src=\'' + _escUrl(img) + '\' alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />'
        + '<span class="gc-img-fallback" aria-hidden="true" style="display:none">' + _itemGlyph(item) + '</span>';
    }
    return _itemGlyph(item);
  }

  /* ── Visual view (photo-first browse cards) ───────────────────────
   * Big 3:4 cards where the photo fills the hero; items without a photo get
   * a rich per-category gradient + big category glyph so nothing looks
   * broken. Same data-* contract as .gc-card (data-idx/cat/type/name/
   * weight/search) so search, sort, category chips, and the detail-open
   * handler work unchanged on the visual surface too. */
  var VIS_GRADS = {
    'clothing': 'radial-gradient(ellipse at 30% 25%, rgba(6,182,212,0.28) 0%, transparent 60%), radial-gradient(ellipse at 75% 75%, rgba(167,139,250,0.18) 0%, transparent 55%), linear-gradient(160deg, #16233f 0%, #0e1730 55%, #0a0f1d 100%)',
    'companion': 'radial-gradient(ellipse at 30% 25%, rgba(244,63,94,0.26) 0%, transparent 60%), radial-gradient(ellipse at 75% 75%, rgba(167,139,250,0.16) 0%, transparent 55%), linear-gradient(160deg, #331522 0%, #220f1a 55%, #140a10 100%)',
    'sleep': 'radial-gradient(ellipse at 30% 25%, rgba(167,139,250,0.3) 0%, transparent 60%), radial-gradient(ellipse at 75% 75%, rgba(6,182,212,0.14) 0%, transparent 55%), linear-gradient(160deg, #241b3f 0%, #161030 55%, #0b0818 100%)',
    'cookhydration': 'radial-gradient(ellipse at 30% 25%, rgba(245,158,11,0.26) 0%, transparent 60%), radial-gradient(ellipse at 75% 75%, rgba(239,68,68,0.12) 0%, transparent 55%), linear-gradient(160deg, #33270f 0%, #201a0c 55%, #120e08 100%)',
    'nutrition': 'radial-gradient(ellipse at 30% 25%, rgba(245,158,11,0.26) 0%, transparent 60%), radial-gradient(ellipse at 75% 75%, rgba(239,68,68,0.12) 0%, transparent 55%), linear-gradient(160deg, #33270f 0%, #201a0c 55%, #120e08 100%)',
    'essentials': 'radial-gradient(ellipse at 30% 25%, rgba(56,189,248,0.26) 0%, transparent 60%), radial-gradient(ellipse at 75% 75%, rgba(16,185,129,0.14) 0%, transparent 55%), linear-gradient(160deg, #0f2c33 0%, #0b1c21 55%, #071013 100%)',
    'shelter': 'radial-gradient(ellipse at 30% 25%, rgba(16,185,129,0.26) 0%, transparent 60%), radial-gradient(ellipse at 75% 75%, rgba(56,189,248,0.16) 0%, transparent 55%), linear-gradient(160deg, #12322b 0%, #0d211d 55%, #081412 100%)',
    'other': 'radial-gradient(ellipse at 30% 25%, rgba(148,163,184,0.2) 0%, transparent 60%), radial-gradient(ellipse at 75% 75%, rgba(100,116,139,0.12) 0%, transparent 55%), linear-gradient(160deg, #1c2230 0%, #13161f 55%, #0c0e14 100%)'
  };
  function _catGradient(cat) {
    var k = String(cat || '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    return VIS_GRADS[k] || VIS_GRADS['other'];
  }

  function _visType(item) {
    var isW = item.isWorn === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 1);
    var isC = item.isConsumable === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 2);
    // Weight-class labels: Carry / Worn / Consumed (user request — "instead
    // of type BASE we should say if Carry, Worn or Consumed"; 'Carry' also
    // matches the legacy AllGearManager weight-type select).
    return isW ? { label: _t('panel.gearCloset.worn', 'Worn'), cls: 'worn' }
      : (isC ? { label: _t('panel.gearCloset.consumed', 'Consumed'), cls: 'cons' }
        : { label: _t('panel.gearCloset.carry', 'Carry'), cls: 'base' });
  }

  function _visCardHtml(item, idx) {
    var w = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var t = _visType(item);
    var name = _esc(item.name || item.displayName || 'Item');
    var sub = _esc(_subLabel(item));
    var brand = _esc(item.brand || '');
    var img = _itemPhoto(item);
    var photo;
    if (img) {
      // Single-quoted src so _escUrl's quote/backslash escaping applies
      // (mirrors _cardVisual's XSS-safe img contract, AGENTS.md §3.6).
      photo = '<img class="vis-photo-img gc-ext-img" src=\'' + _escUrl(img) + '\' alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />'
        + '<span class="vis-fallback-emoji gc-img-fallback" aria-hidden="true" style="display:none">' + _itemGlyph(item) + '</span>';
    } else {
      photo = '<span class="vis-fallback-emoji" aria-hidden="true">' + _itemGlyph(item) + '</span>';
    }
    return '<div class="vis-card" data-idx="' + idx + '" data-cat="' + _esc(_catLabel(item.category || 'Other')) + '" data-activity="' + _esc(_actDataAttr(item)) + '" data-temp="' + _esc(item.bestForTemp || 'any') + '" data-type="' + t.label + '" data-weight-class="' + (t.cls === 'worn' ? 'worn' : (t.cls === 'cons' ? 'consumable' : 'carry')) + '" data-photo="' + (_itemPhoto(item) ? '1' : '0') + '" data-name="' + _esc(item.name || item.displayName || '') + '" data-weight="' + w + '" data-search="' + _esc(_searchHaystack(item)) + '">'
      + '<div class="vis-photo' + (img ? '' : ' vis-photo--fallback') + '"' + (img ? '' : ' style="background:' + _catGradient(item.category) + '"') + '>'
      +   '<input type="checkbox" class="gc-item-checkbox vis-card-checkbox" data-idx="' + idx + '" aria-label="' + _esc(_t('panel.gearCloset.selectItem', 'Select item')) + '" />'
      +   photo
      +   '<div class="vis-chip-row">'
      +     '<span class="vis-type-chip vis-type-chip--' + t.cls + '">' + t.label + '</span>'
      +     '<span class="vis-wt-chip">' + _fmtWeight(w) + '</span>'
      +   '</div>'
      + '</div>'
      + '<div class="vis-body">'
      +   '<div class="vis-name">' + name + '</div>'
      +   '<div class="vis-meta">'
      +     (sub ? '<span class="vis-sub">' + sub + '</span>' : '')
      +     (sub && brand ? '<span class="vis-dot">·</span>' : '')
      +     (brand ? '<span class="vis-brand">' + brand + '</span>' : '')
      +   '</div>'
      + '</div>'
      + '</div>';
  }

  // Grid card markup (extracted so the Group-by view can emit cards per
  // category while keeping the same data-* contract + global data-idx).
  function _gcCardHtml(item, idx) {
    var w = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var isW = item.isWorn === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 1);
    var isC = item.isConsumable === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 2);
    var type = isW ? _t('panel.gearCloset.worn', 'Worn') : (isC ? _t('panel.gearCloset.consumed', 'Consumed') : _t('panel.gearCloset.carry', 'Carry'));
    var typeCls = isW ? 'worn' : (isC ? 'cons' : 'base');
    // No 'Gear' placeholder brand (user request): unbranded items show
    // just their category label. The subcategory renders on its own line
    // under the brand/category (user request: it's important info).
    var brandCat = (item.brand ? item.brand + ' · ' : '') + _catLabel(item.category || 'Other');
    var sub = _subLabel(item);
    return '<div class="gc-card" data-idx="' + idx + '" data-cat="' + _esc(_catLabel(item.category || 'Other')) + '" data-activity="' + _esc(_actDataAttr(item)) + '" data-temp="' + _esc(item.bestForTemp || 'any') + '" data-type="' + type + '" data-weight-class="' + (typeCls === 'worn' ? 'worn' : (typeCls === 'cons' ? 'consumable' : 'carry')) + '" data-photo="' + (_itemPhoto(item) ? '1' : '0') + '" data-name="' + _esc(item.name || item.displayName || '') + '" data-weight="' + w + '" data-search="' + _esc(_searchHaystack(item)) + '">'
      + '<div class="gc-card-top">'
      + '<div class="gc-card-ico-wrap">'
      + '<input type="checkbox" class="gc-card-checkbox gc-item-checkbox" data-idx="' + idx + '" aria-label="' + _esc(_t('panel.gearCloset.selectItem', 'Select item')) + '" />'
      + '<span class="gc-card-ico-visual" aria-hidden="true">' + _cardVisual(item) + '</span>'
      + '</div>'
      + '<div class="gc-card-body"><div class="gc-card-name">' + _esc(item.name || item.displayName || 'Item') + '</div>'
      + '<div class="gc-card-brand">' + _esc(brandCat) + '</div>'
      + (sub ? '<div class="gc-card-sub">' + _esc(sub) + '</div>' : '')
      // Backpack-as-gear: a compact capacity chip on backpack cards (the
      // explicit flag OR the carry name/sub — same _isCarryName shim).
      + ((item.isBackpack === true || _isCarryName(item)) && item.capacityL != null && !isNaN(Number(item.capacityL))
        ? '<div class="gc-card-cap">🎒 ' + _esc(String(Number(item.capacityL))) + ' L</div>' : '')
      + '</div>'
      + '</div>'
      + '<div class="gc-card-footer">'
      + '<span class="gc-card-type ' + typeCls + '">' + type + '</span>'
      + '<span class="gc-card-wt">' + _fmtCardWt(w) + '</span>'
      + '<button type="button" class="gc-card-edit gc-edit-item-btn" data-idx="' + idx + '" title="' + _esc(_t('panel.gearCloset.editItem', 'Edit item')) + '" aria-label="' + _esc(_t('panel.gearCloset.editItem', 'Edit item')) + '">' + _GC_SVG_PENCIL + '</button>'
      + '</div>'
      + '</div>';
  }

  // Compact temperature span badge for the table temp column.
  // Shows min→max temp points when multiple bands are selected; falls back to
  // plain labels for single/any. Uses Gear Optimizer's span badge vocabulary.
  function _tempCellHtml(item) {
    var tokens = _tempTokens(item);
    var plain = [];
    for (var i = 0; i < tokens.length; i++) {
      plain.push(_tempLabelFor(tokens[i]).trim());
    }
    var plainText = plain.join(', ');
    if (!tokens.length) {
      // No rating is not a rating: the cell stays a plain, translated word.
      var none = _t('panel.gearCloset.anyTemp', 'Any Temp');
      return { html: _esc(none), title: none };
    }
    if (tokens.length === 1 && tokens[0] === 'any') {
      var anyLbl = _tempLabelFor('any');
      return { html: _esc(anyLbl), title: anyLbl };
    }
    if (tokens.length === 1) {
      return { html: _esc(plainText), title: plainText };
    }
    var ordered = tokens.slice().sort(function (a, b) { return _tempRank(a) - _tempRank(b); });
    function pointLabel(tk) {
      var s = _tempLabelFor(tk);
      // Strip leading emoji/symbols for a compact point label (e.g. "🍃 12–14°C" -> "12–14°C")
      s = s.replace(/^[^\w<>\d-]+/u, '').trim();
      return s || String(tk);
    }
    var minTk = ordered[0];
    var maxTk = ordered[ordered.length - 1];
    var minL = pointLabel(minTk);
    var maxL = pointLabel(maxTk);
    var spanInner;
    if (minTk === maxTk) {
      spanInner = '<span class="span-t-point span-cold">' + _esc(minL) + '</span>';
    } else {
      spanInner = '<span class="span-t-point span-cold">' + _esc(minL) + '</span> <span class="span-arrow">→</span> <span class="span-t-point span-warm">' + _esc(maxL) + '</span>';
    }
    var html = '<span class="compact-span-badge gc-temp-span">'
      + '<span class="span-lbl">' + _esc(_t('panel.gearOptimizer.span', 'Span:')) + '</span>'
      + '<span class="span-gradient-track">' + spanInner + '</span>'
      + '</span>';
    return { html: html, title: plainText };
  }

  // Table row markup (extracted for the same Group-by reason as
  // _gcCardHtml). The name cell renders the item's own visual chip
  // (photo > subcategory icon > detected emoji > category emoji).
  function _gcTableRowHtml(item, idx, groupLabel, compact) {
    var w = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var isW = item.isWorn === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 1);
    var isC = item.isConsumable === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 2);
    // data-type is kept on the row (weight classification) for downstream
    // consumers; the Type COLUMN itself is removed (user request).
    var type = isW ? _t('panel.gearCloset.worn', 'Worn') : (isC ? _t('panel.gearCloset.consumed', 'Consumed') : _t('panel.gearCloset.carry', 'Carry'));
    var sub = _subLabel(item);
    // The group header already names this level; repeating it under every item
    // made the Accessories rows read "Accessories · Accessories".
    if (sub && groupLabel && sub.toLowerCase() === String(groupLabel).toLowerCase()) sub = '';
    if (sub && (_groupBy === 'subcategory' || _groupBy === 'activity')) sub = '';
    var tempCell = _tempCellHtml(item);
    var linkUrl = (typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) ? item.url : '';
    // The activities the grouping does NOT show (each item lives in one group
    // now, see `_computeGroups`): stated on the row so the extra tag survives.
    var alsoActs = _actAlsoTokens(item);
    var alsoTxt = alsoActs.length
      ? _t('panel.gearCloset.alsoActivity', 'also {list}').replace('{list}', alsoActs.map(_actLabelFor).join(', '))
      : '';
    // The class and `data-cat` stay byte-exact: the panel's search/select
    // contract and tests pin `class="gc-table-row" data-cat=`. Compactness
    // rides on a trailing data attribute.
    return '<tr class="gc-table-row" data-cat="' + _esc(_catLabel(item.category || 'Other')) + '" data-activity="' + _esc(_actDataAttr(item)) + '" data-temp="' + _esc(item.bestForTemp || 'any') + '" data-type="' + type + '" data-weight-class="' + (isW ? 'worn' : (isC ? 'consumable' : 'carry')) + '" data-photo="' + (_itemPhoto(item) ? '1' : '0') + '" data-brand="' + _esc(item.brand || '') + '" data-name="' + _esc(item.name || item.displayName || '') + '" data-weight="' + w + '" data-link="' + (linkUrl ? '1' : '0') + '" data-search="' + _esc(_searchHaystack(item)) + '"' + (compact ? ' data-gc-compact="1"' : '') + '>'
      + '<td><input type="checkbox" class="gc-item-checkbox" data-idx="' + idx + '" /></td>'
      // Name/Brand/Weight: the CELL VALUE itself is the edit control (user
      // choice: no pencil — a dotted underline on hover signals
      // click-to-edit, and the value swaps into the inline editor).
      // The visual chip and the value button are ONE inline-flex row. Two
      // inline-level siblings each centring on their own baseline is what left
      // the row looking off beside a real photo (user report 2026-11, twice): a
      // 32px chip and a two-line button compute different "middles". Inside a
      // flex row they share one, whatever their heights are, and the cell keeps
      // its table-cell layout (a flex `td` is what once broke the row's
      // separator).
      + '<td class="gc-td-name"><span class="gc-td-name-row">'
      +   _tdNameVisual(item) + ' '
      +   '<button type="button" class="gc-td-inline-edit" data-gc-inline="name" data-idx="' + idx + '" title="' + _t('panel.gearCloset.renameItem', 'Rename item') + '" aria-label="' + _t('panel.gearCloset.renameItemAria', 'Rename') + ' ' + _esc(item.name || item.displayName || 'item') + '">'
      +   '<span class="gc-td-name-inner"><span class="gc-td-name-text">' + _esc(item.name || item.displayName || 'Item') + '</span>'
      +   ((sub || alsoTxt) ? '<span class="gc-td-meta">'
      +     (sub ? '<span class="gc-td-sub">' + _esc(sub) + '</span>' : '')
      +     (sub && alsoTxt ? '<span class="gc-td-meta-sep" aria-hidden="true">·</span>' : '')
      +     (alsoTxt ? '<span class="gc-td-also gc-act-trigger" data-gc-act-trigger="1" title="' + _esc(_t('panel.gearCloset.editActivities', 'Edit activities')) + '">' + _esc(alsoTxt) + '</span>' : '')
      +   '</span>' : '')
      +   '</span></button>'
      +   '</span></td>'
      + '<td class="gc-td-notes"><button type="button" class="gc-td-inline-edit gc-td-notes-btn" data-gc-inline="notes" data-idx="' + idx + '" title="' + _esc(((item.desc || item.description || ((item.notes && item.notes !== (item.desc || item.description || '')) ? item.notes : '') || '') ? (item.desc || item.description || ((item.notes && item.notes !== (item.desc || item.description || '')) ? item.notes : '')) : _t('panel.gearCloset.editNotes', 'Edit notes'))) + '" aria-label="' + _esc(_t('panel.gearCloset.editNotes', 'Edit notes')) + '">' + _esc((item.desc || item.description || ((item.notes && item.notes !== (item.desc || item.description || '')) ? item.notes : '') || '—')) + '</button></td>'
      + '<td class="gc-td-brand"><button type="button" class="gc-td-inline-edit" data-gc-inline="brand" data-idx="' + idx + '" title="' + _t('panel.gearCloset.editBrand', 'Edit brand') + '" aria-label="' + _t('panel.gearCloset.editBrand', 'Edit brand') + '">' + _esc(item.brand || '—') + '</button></td>'
      + (((_groupBy === 'category') || (_groupBy === 'subcategory') || (_groupBy === 'activity')) ? '' : '<td class="gc-td-cat">' + _esc(_catLabel(item.category || 'Other')) + '</td>')
      + '<td class="gc-td-wt"><button type="button" class="gc-td-inline-edit" data-gc-inline="weight" data-idx="' + idx + '" title="' + _t('panel.gearCloset.editWeight', 'Edit weight (grams)') + '" aria-label="' + _t('panel.gearCloset.editWeightAria', 'Edit weight in grams') + '">' + _fmtWeight(w) + '</button></td>'
      + '<td class="gc-td-temp"><button type="button" class="gc-td-inline-edit gc-temp-edit-btn" data-gc-inline="temp" data-idx="' + idx + '" title="' + _esc(_t('panel.gearCloset.editTemperature', 'Edit temperature rating')) + '" aria-label="' + _esc(_t('panel.gearCloset.editTemperature', 'Edit temperature rating')) + '">' + tempCell.html + '</button></td>'
      + (linkUrl
          ? '<td class="gc-td-link"><a class="gc-td-link-ico" href="' + _esc(linkUrl) + '" target="_blank" rel="noopener noreferrer" title="' + _t('panel.gearCloset.openProductPage', 'Open product page') + '" aria-label="' + _t('panel.gearCloset.openProductPageAria', 'Open product page of') + ' ' + _esc(item.name || item.displayName || 'item') + '">🔗</a></td>'
          : '<td class="gc-td-link"></td>')
      + '<td><button type="button" class="gc-card-edit gc-edit-item-btn" data-idx="' + idx + '" title="' + _esc(_t('panel.gearCloset.editItem', 'Edit item')) + '" aria-label="' + _esc(_t('panel.gearCloset.editItem', 'Edit item')) + '">' + _GC_SVG_PENCIL + '</button></td>'
      + '</tr>';
  }

  // Best-for-temp / best-for-activity label maps — derived from the CANONICAL
  // vocabulary (window.GearKit.tempBadgeLabel / actBadgeLabel, the same
  // emoji + label format the Gear Optimizer temp tags and the pack's picker
  // column use). The Add Gear dialog stores ';'-joined multi-values with the
  // legacy 'range_*' tokens; the kit normalizes both key shapes. Inline
  // fallbacks keep the pre-kit classic surfaces working when the module
  // block hasn't run (mirrors the GearTaxonomy/GearKit fallback pattern).
  var TEMP_LABELS = null;
  var ACT_LABELS = null;
  (function () {
    var kit = (typeof window !== 'undefined') ? window.GearKit : null;
    if (kit && typeof kit.tempBadgeLabel === 'function') {
      TEMP_LABELS = {
        'any': kit.tempBadgeLabel('any'),
        'range_gt18': kit.tempBadgeLabel('range_gt18'),
        'range15_18': kit.tempBadgeLabel('range15_18'),
        'range12_15': kit.tempBadgeLabel('range12_15'),
        'range8_12': kit.tempBadgeLabel('range8_12'),
        'range5_8': kit.tempBadgeLabel('range5_8'),
        'range2_5': kit.tempBadgeLabel('range2_5'),
        'range0_2': kit.tempBadgeLabel('range0_2'),
        'range_lt0': kit.tempBadgeLabel('range_lt0')
      };
    } else {
      TEMP_LABELS = {
        'any': '🌡️ Any Temp',
        'range_gt18': '🔥 21°C+',
        'range15_18': '☀️ 17–20°C',
        'range12_15': '🍃 13–16°C',
        'range8_12': '🌤️ 9–12°C',
        'range5_8': '🥶 5–8°C',
        'range2_5': '❄️ 1–4°C',
        'range0_2': '🧊 −4–0°C',
        'range_lt0': '🏔️ ≤−5°C'
      };
    }
    // Normalize legacy/canonical aliases and keep hot/cold band labels human.
    if (TEMP_LABELS) {
      // ONE SOURCE: these labels are the table's, not literals that drift when
      // a window is re-labelled. The literals are only the pre-kit fallback.
      var _kitLabel = function (k) {
        return (kit && typeof kit.tempBadgeLabel === 'function') ? kit.tempBadgeLabel(k) : '';
      };
      var hotLabel = _kitLabel('range_gt18') || _kitLabel('gt18');
      var coldLabel = _kitLabel('range_lt0') || _kitLabel('lt0');
      var warmLabel = _kitLabel('range15_18');
      TEMP_LABELS['gt18'] = hotLabel || '🔥 21°C+';
      TEMP_LABELS['range_gt18'] = hotLabel || '🔥 21°C+';
      TEMP_LABELS['range15_18'] = warmLabel || '☀️ 17–20°C';
      TEMP_LABELS['lt0'] = coldLabel || '🏔️ ≤−5°C';
      TEMP_LABELS['range_lt0'] = coldLabel || '🏔️ ≤−5°C';
    }
    if (kit && typeof kit.actBadgeLabel === 'function') {
      ACT_LABELS = {
        'any': kit.actBadgeLabel('any'),
        'walk': kit.actBadgeLabel('walk'),
        'hiking': kit.actBadgeLabel('hiking'),
        'cycling': kit.actBadgeLabel('cycling'),
        'running': kit.actBadgeLabel('running')
      };
    } else {
      ACT_LABELS = {
        'any': '🌟 Any Activity',
        'walk': '🚶 Walking',
        'hiking': '🏔️ Hiking',
        'cycling': '🚴 Cycling',
        'running': '🏃 Running'
      };
    }
  })();

  // ── Group-by (Category / Subcategory / Activity) support ──────────
  // Activity grouping/filtering is DYNAMIC BY CONTENT (user request): the
  // filter chips and the ⋯ Group by ▸ Activity toggle follow what the closet
  // ACTUALLY CONTAINS, not the activities-customization plugin switch. A
  // plugin-off closet that already carries tagged items still offers its
  // activities; a closet with no tagged items shows neither chips nor the
  // grouping entry. (The plugin gate used to decide this — it was redundant
  // when the closet was empty of tags and wrong when it wasn't.)

  // Multi-value token extractors (subcategory is ';'-joined; bestForActivity
  // may be ';'-joined too). Returned in storage order, de-duped, non-empty.
  function _subTokens(item) {
    if (!item || item.subcategory == null) return [];
    var raw = Array.isArray(item.subcategory) ? item.subcategory : String(item.subcategory).split(';');
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var s = String(raw[i]).trim();
      if (s && out.indexOf(s) === -1) out.push(s);
    }
    return out;
  }
  function _actTokens(val) {
    if (!val) return [];
    var parts = String(val).split(';');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i].trim();
      if (s && out.indexOf(s) === -1) out.push(s);
    }
    return out;
  }
  // Activity values are a CLOSED vocabulary (GearKit: walk / hiking / cycling /
  // running). A token outside it — 'camping', 'climbing', a file's own word —
  // is dropped instead of rendered as a chip, a group or a filter value, so
  // the closet can never show an activity the app cannot plan, colour or
  // filter (user report: two made-up chips after an import).
  var _ACT_ALIAS = {
    walk: 'walk', walking: 'walk', hike: 'hiking', hiking: 'hiking', trekking: 'hiking',
    run: 'running', running: 'running', jog: 'running', jogging: 'running',
    bike: 'cycling', biking: 'cycling', cycle: 'cycling', cycling: 'cycling'
  };
  function _actCanonTokens(val) {
    var parts = _actTokens(val);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var key = String(parts[i]).toLowerCase().trim();
      var canon = _ACT_ALIAS[key] || '';
      if (canon && out.indexOf(canon) === -1) out.push(canon);
    }
    return out;
  }
  function _actDataAttr(item) {
    return _actCanonTokens(item && item.bestForActivity).join(';');
  }
  // The activities an item is ALSO good for, minus its grouping HOME (the first
  // tag, which is the order the user stored them in). [] for a single- or
  // untagged item, so no chip renders.
  function _actAlsoTokens(item) {
    var acts = _actCanonTokens(item && item.bestForActivity);
    return acts.length > 1 ? acts.slice(1) : [];
  }
  // Best-for-temperature tokens (';'-joined with legacy range_* shape) and a
  // numeric sort rank (min °C; 'any' sinks to the end) so the table's Temp
  // column sorts coldest → warmest rather than alphabetically.
  function _tempTokens(item) {
    var v = item && item.bestForTemp;
    return (v && String(v).trim()) ? _actTokens(v) : ['any'];
  }
  function _tempRank(val) {
    var tok = String(val || '').split(';')[0] || 'any';
    var map = {
      'lt0': -5, 'range_lt0': -5, 'range0_2': 0, 'range2_5': 2, 'range5_8': 5,
      'range8_12': 8, 'range12_15': 12, 'range15_18': 15, 'gt18': 19, 'range_gt18': 19,
      'any': 99
    };
    return (typeof map[tok] === 'number') ? map[tok] : 99;
  }
  // Human label for an activity token (emoji + label from the canonical
  // vocabulary, falling back to the raw token for custom activities).
  // Temperature chip label. The BANDS are emoji + degrees (`TEMP_LABELS`, built
  // once at module load, identical in every language), but the WILDCARD is a
  // word: 'Any Temp' has to follow the locale like every other text the panel
  // prints (user report 2026-11-28: a Spanish table rendered '🌡️ Any Temp').
  // Resolved per render, so a locale flip repaints it — the label map cannot,
  // it is frozen at module load. Same shape as `_actLabelFor` below.
  function _tempLabelFor(token) {
    var k = String(token == null ? '' : token);
    if (k === 'any') {
      var fallback = 'Any Temp';
      var label = fallback;
      try {
        if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
          var gt = window.globalT('panel.gearCloset.anyTemp', '');
          if (gt && gt !== 'panel.gearCloset.anyTemp') label = gt;
        }
      } catch (_) {}
      if (label === fallback) label = _t('panel.gearCloset.anyTemp', fallback);
      return '🌡️ ' + label;
    }
    return String((TEMP_LABELS && TEMP_LABELS[k]) || k || '');
  }
  function _actLabelFor(token) {
    var icons = { walk: '🚶', hiking: '🏔️', cycling: '🚴', running: '🏃', any: '🌟' };
    var keyMap = {
      walk: 'dashboard.widget.inspiration.activity.walking',
      hiking: 'dashboard.widget.inspiration.activity.hiking',
      cycling: 'dashboard.widget.inspiration.activity.cycling',
      running: 'dashboard.widget.inspiration.activity.running',
      any: 'panel.gearCloset.anyActivity'
    };
    if (token && keyMap[token]) {
      var fallback = (ACT_LABELS && ACT_LABELS[token]) ? String(ACT_LABELS[token]).replace(/^[^\p{L}\p{N}]+/u, '').trim() : token;
      var label = fallback;
      try {
        if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
          var gt = window.globalT(keyMap[token], '');
          if (gt && gt !== keyMap[token]) label = gt;
        }
      } catch (_) {}
      if (label === fallback) label = _t(keyMap[token], fallback);
      if (icons[token]) return icons[token] + ' ' + label;
      return label;
    }
    return ACT_LABELS && ACT_LABELS[token] ? ACT_LABELS[token] : token;
  }
  // Canonical activity sequence for grouping/chips (GearKit vocabulary order),
  // matching the optimizer/fixture ribbon: known activities in GearKit order,
  // then unknown/custom activities alphabetically after them.
  function _actGroupRank(token) {
    if (token === 'any') return 999;
    try {
      var GK = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;
      var base = (GK && GK.ACT_BASE_COLORS) || (GK && GK.ACT_BASE_ICONS) || null;
      if (base) {
        var ids = Object.keys(base);
        var idx = ids.indexOf(token);
        if (idx !== -1) return idx;
      }
    } catch (_) {}
    var fb = ['hiking', 'walk', 'running', 'cycling'];
    var fi = fb.indexOf(token);
    return fi !== -1 ? fi : 100;
  }
  // Canonical per-activity tint for the filter chip's border / bottom bar —
  // GearKit.actMeta().color (same hues as .gop-ab-* badges). Unknown tokens
  // answer '' so the chip keeps its neutral border.
  function _actColorFor(token) {
    if (token === 'all' || token === 'any') return '#10b981';
    var kit = (typeof window !== 'undefined') ? window.GearKit : null;
    if (kit && typeof kit.actMeta === 'function') {
      return kit.actMeta(token).color || '';
    }
    var fb = { hiking: '#10b981', walk: '#60a5fa', running: '#f43f5e', cycling: '#22d3ee' };
    return fb[token] || '';
  }

  // ═══ Trip Dialed Recommendations ════════════════════════════════════════
  // The ⋯ menu's "Trip Dialed Recommendations" modal composes the closet's
  // weight snapshot, band × activity coverage, the most pressing gaps, and
  // duplicate / redundant items ("things to sell") into one read-only
  // digest. The coverage + layer primitives reuse the SAME exported GearKit
  // engine the Gear Optimizer and Gear Pack consume
  // (requiredLayersForBand + matchForBandActivity + layerFor), so the verdict
  // matches the optimizer — no parallel hand-rolled engine. Duplicate
  // detection is the one genuinely new computation (optimizer has none).
  //
  // Fallback temperature bands (used only when window.GearKit.TEMPS is
  // unavailable at early boot) mirror the canonical kit's 8-band list.
  var RECO_TEMPS = [
    { key: "lt0", label: "≤−5°C", icon: "🏔️" },
    { key: "range0_2", label: "−4–0°C", icon: "🧊" },
    { key: "range2_5", label: "1–4°C", icon: "❄️" },
    { key: "range5_8", label: "5–8°C", icon: "🥶" },
    { key: "range8_12", label: "9–12°C", icon: "🌤️" },
    { key: "range12_15", label: "13–16°C", icon: "🍃" },
    { key: "range15_18", label: "17–20°C", icon: "☀️" },
    { key: "gt18", label: "21°C+", icon: "🔥" }
  ];
  // Friendly names for the Clothing layer keys required by the weather spec.
  var RECO_LAYER_LABELS = {
    'active': 'Base / active layer', 'static': 'Insulation (puffy)', 'shell': 'Rain / wind shell',
    'bottom': 'Bottoms', 'socks': 'Socks', 'shoes': 'Shoes', 'gloves': 'Gloves', 'acc': 'Headwear'
  };
  function _recoLayerLabel(k) {
    var fb = RECO_LAYER_LABELS[k] || k;
    return _t('panel.gearCloset.layer.' + k, fb);
  }
  var RECO_KIT_I18N = {
    'Shelter': 'panel.gearCloset.kit.shelter',
    'Sleep': 'panel.gearCloset.kit.sleep',
    'Companion': 'panel.gearCloset.kit.companion',
    'Shelter (tent/tarp/bivy)': 'panel.gearCloset.kitRole.shelterSystem',
    'Groundsheet': 'panel.gearCloset.kitRole.groundsheet',
    'Stakes': 'panel.gearCloset.kitRole.stakes',
    'Sleeping bag': 'panel.gearCloset.kitRole.sleepingBag',
    'Sleeping pad': 'panel.gearCloset.kitRole.sleepingPad',
    'Dog gear': 'panel.gearCloset.kitRole.dogGear',
    'Dog sleep': 'panel.gearCloset.kitRole.dogSleep'
  };
  function _recoKitStr(s) {
    var k = RECO_KIT_I18N[String(s || '')];
    return k ? _t(k, s) : s;
  }

  function _recoGk() {
    return (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;
  }

  // Conservative duplicate grouping requires a recognized role, so a tent and
  // its footprint never collide. Canonical activities for the matrix.
  function _recoActs(GK) {
    if (GK && Array.isArray(GK.ACT_DISPLAY_ORDER) && GK.ACT_DISPLAY_ORDER.length) {
      return GK.ACT_DISPLAY_ORDER.slice();
    }
    return (GK && GK.ACT_BASE_ICONS)
      ? Object.keys(GK.ACT_BASE_ICONS)
      : ['walk', 'hiking', 'cycling', 'running'];
  }
  function _recoBands(GK) {
    return (GK && GK.TEMPS && GK.TEMPS.length) ? GK.TEMPS : RECO_TEMPS;
  }

  // Normalized item name for duplicate matching (case/punct/whitespace folded).
  // The ONE normalizer (src/services/gearNameKey.mjs, audit D8 / PR-SEP-1).
  //
  // This used to lowercase and collapse separator runs to a single SPACE, so
  // "Sea to Summit" keyed as "sea to summit" while GearPackCore keyed the same
  // name as "seatosummit" — the closet's duplicate clustering and the pack's
  // ownership test could therefore disagree about the same item, which is why
  // PR-GP-7's duplicate guard could not be reused here.
  //
  // The pack's key is the canonical one and is frozen: `td_gear_checklist` is
  // keyed by it, so changing THAT would re-key every user's packed state. This
  // side moves to it. Only the duplicate-clustering key reads it — not display,
  // not sort, not storage — so the change costs nothing and closes the split.
  // The inline fallback keeps the pre-boot behaviour if the module is absent.
  function _normItemName(s) {
    try {
      if (typeof window !== 'undefined' && window.GearNameKey &&
          typeof window.GearNameKey.normGearName === 'function') {
        return window.GearNameKey.normGearName(s);
      }
    } catch (_) {}
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/^\s+|\s+$/g, '');
  }
  // Strip generation/model noise so "Rain Shell V2" ≈ "Rain Shell". Now built on
  // the shared seam rather than on this file's own weaker key, so the two cannot
  // drift apart again. Kept at least one character so a bare name never
  // collapses to ''.
  function _stemItemName(s) {
    try {
      if (typeof window !== 'undefined' && window.GearNameKey &&
          typeof window.GearNameKey.stemGearName === 'function') {
        return window.GearNameKey.stemGearName(s);
      }
    } catch (_) {}
    return _normItemName(s);
  }

  // Normalized best-for-temp / best-for-activity token lists (accepts either
  // the mapped { temp, act } arrays or the stored ';'-joined bestForTemp /
  // bestForActivity shape). Empty → ['any'].
  function _itemTempTokens(item, GK) {
    var v = item && (item.bestForTemp != null ? item.bestForTemp : item.temp);
    var raw = String(v == null ? '' : v).trim();
    if (!raw) return ['any'];
    var parts = raw.split(';');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i].trim();
      if (!t) continue;
      out.push((GK && typeof GK.normTempKey === 'function') ? GK.normTempKey(t) : t);
    }
    if (!out.length) out.push('any');
    return out;
  }
  function _itemActTokens(item, GK) {
    var v = item && (item.bestForActivity != null ? item.bestForActivity : item.act);
    var raw = String(v == null ? '' : v).trim();
    if (!raw) return ['any'];
    var parts = raw.split(';');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i].trim();
      if (!t) continue;
      out.push((GK && typeof GK.normActivityId === 'function') ? GK.normActivityId(t) : t);
    }
    if (!out.length) out.push('any');
    return out;
  }
  function _itemWeightG(it) {
    return (it && typeof it.weight === 'number' && isFinite(it.weight)) ? it.weight : 0;
  }
  function _itemIsWorn(it) {
    return it && (it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1));
  }
  function _itemIsConsumable(it) {
    return it && (it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2));
  }
  function _itemCategory(it) {
    return _catLabel((it && (it.category || 'Other')) ? String(it.category).trim() : 'Other');
  }
  // The canonical CATEGORY KEY ('Clothing', 'Shelter', 'Sleep'…) for MATCHING.
  // `_itemCategory` is the DISPLAY label, and `_catLabel` translates it, so in
  // Spanish it answers 'Ropa' / 'Refugio' / 'Sueño'. Anything that compares a
  // category against the GearKit vocabulary must read this instead: the
  // coverage matrix, the kit rows and the gap filter all did compare labels,
  // so a full closet reported 0/8 layers in every band and 0/3 Shelter while
  // the shelf in front of the owner held a tent, a groundsheet and stakes
  // (user report 2026-11-28). Goes through GearTaxonomy's alias table (which
  // already canonicalizes localized and emoji-suffixed labels) so there is no
  // second copy of that vocabulary here; without the bridge it still strips
  // the storage chrome ('Clothing 🧥' → 'Clothing').
  function _itemCatKey(it) {
    var raw = (it && (it.category || 'Other')) ? String(it.category).trim() : 'Other';
    var tx = _tax();
    if (tx && typeof tx.normalizeCategory === 'function') {
      try {
        var k = tx.normalizeCategory(raw);
        if (k) return String(k);
      } catch (_) { /* fall back to the chrome strip below */ }
    }
    return raw.replace(/[^\p{L}& ]/gu, ' ').replace(/\s+/g, ' ').trim() || 'Other';
  }
  // A recommendation must reason about the WHOLE coverage, not just one
  // shared token. Two shells that both cover 8–11°C are not interchangeable
  // when one also covers <0°C or adds an activity: the heavier one earns its
  // place. 'any' is the full axis, so it covers every explicit value; an
  // explicit set is stored sorted so equality does not depend on click order.
  function _recoAxisCov(tokens) {
    if (!tokens || tokens.indexOf('any') !== -1) return { all: true, keys: [] };
    var seen = {}, keys = [];
    for (var i = 0; i < tokens.length; i++) {
      var k = String(tokens[i]);
      if (!k || seen[k]) continue;
      seen[k] = true;
      keys.push(k);
    }
    keys.sort();
    return { all: false, keys: keys };
  }
  function _recoItemCoverage(item, GK) {
    return {
      temp: _recoAxisCov(_itemTempTokens(item, GK)),
      act: _recoAxisCov(_itemActTokens(item, GK))
    };
  }
  function _recoAxisCovers(a, b) {
    if (a.all) return true;
    if (b.all) return false;
    for (var i = 0; i < b.keys.length; i++) if (a.keys.indexOf(b.keys[i]) === -1) return false;
    return true;
  }
  function _recoAxisEqual(a, b) {
    if (a.all || b.all) return a.all === b.all;
    if (a.keys.length !== b.keys.length) return false;
    for (var i = 0; i < a.keys.length; i++) if (a.keys[i] !== b.keys[i]) return false;
    return true;
  }
  function _recoCoverageCovers(a, b) {
    return _recoAxisCovers(a.temp, b.temp) && _recoAxisCovers(a.act, b.act);
  }
  function _recoCoverageEqual(a, b) {
    return _recoAxisEqual(a.temp, b.temp) && _recoAxisEqual(a.act, b.act);
  }

  // Layer a closet item occupies for its category — reuses GearKit.layerFor
  // so the gap/redundancy view lines up with the optimizer's matrix columns.
  function _recoLayer(item, GK) {
    if (GK && typeof GK.layerFor === 'function') {
      var l = GK.layerFor(item, _itemCatKey(item));
      if (l) return l;
    }
    return '';
  }

  // Recognizable-role key for redundancy grouping: the item's NORMALIZED
  // subcategory token set (parent prefix + emoji stripped, lowercase), sorted
  // and joined. Two items only share a "role" when they sit in the SAME
  // category AND SAME subcategory — the coarse GearKit.layerFor collapses
  // whole categories to one layer (e.g. every Companion item → 'dog'), which
  // falsely flagged a bowl, booties, a jacket and a pack as "the same role"
  // (user report). Returns '' when the item has no subcategory, so
  // unrecognized items are never grouped as same-role (exact-name duplicates
  // still catch literal repeats).
  function _recoSubKey(item) {
    var toks = _subTokens(item);
    if (!toks.length) return '';
    var norm = [];
    for (var i = 0; i < toks.length; i++) {
      var t = String(toks[i]).toLowerCase();
      var gt = t.indexOf('>');
      if (gt >= 0) t = t.slice(gt + 1);
      t = t.replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
      if (t) norm.push(t);
    }
    return norm.sort().join('|');
  }

  // Type signature for same-role redundancy — the "improved detection" that
  // separates genuinely different garments sharing a subcategory (a Softshell
  // and a Rain Shell are both 'Shells' but DIFFERENT types — user report:
  // "to sell would be 2 rain shells covering the same temperatures and
  // activities"). Combines the garment kind (top vs bottom) with the
  // material/weather family (rain/hard, soft, wind, insulated, fleece, base).
  // Returns '' when the name carries no recognizable type word, so
  // undetectable items are never flagged as same-role (conservative: a miss
  // beats a false "sell this" on different gear).
  function _recoTypeSig(item) {
    var n = String(item.name || item.item || '').toLowerCase();
    var k = [];
    if (/\b(jacket|shell|hoody|hoodie|top|shirt|pullover|parka|coat|puffy|windbreaker|windshirt|poncho|vest|jersey|baselayer|base\s*layer|midlayer|mid\s*layer)\b/.test(n)) k.push('top');
    if (/\b(pants|trousers|tights|leggings|bottoms|shorts|skirt|skort)\b/.test(n)) k.push('bottom');
    // Garment KIND, so "Bottoms" does not make running shorts, tights and
    // storm pants one interchangeable role. This is the failure the grouping
    // audit surfaced: every one of them was 'bottom', so the lightest shorts
    // became the keeper for a pile of genuinely different trousers.
    if (/\bshorts?\b/.test(n)) k.push('shorts');
    if (/\btights?\b|\bleggings?\b/.test(n)) k.push('tights');
    if (/\bpants?\b|\btrousers?\b/.test(n)) k.push('pants');
    if (/\b(skirt|skort)\b/.test(n)) k.push('skirt');
    // Footwear is its own kind: boots and running shoes are not stand-ins for
    // one another even when their temperature bands match (user example).
    if (/\b(boots?|shoes?|sneakers?|trainers?|runners?|sandals?)\b/.test(n)) k.push('footwear');
    if (/\bboots?\b/.test(n)) k.push('boot');
    // Sandals are their own kind, like boots: an open shoe is not the thing a
    // closed runner replaces (user report 2026-11: the duplicate view kept a
    // 230 g trail runner and offered to sell the trail sandals beside it). The
    // same "different garments are not interchangeable" rule that already keeps
    // boots out of the shoe role.
    else if (/\bsandals?\b/.test(n)) k.push('sandals');
    else if (/\b(shoes?|sneakers?|trainers?|runners?)\b/.test(n)) k.push('shoe');
    if (/\b(rain|hardshell|hard\s?shell|waterproof|storm)\b/.test(n)) k.push('rain');
    if (/\bsoftshell\b|\bsoft\s?shell\b|\bsoft\b/.test(n)) k.push('soft');
    if (/\bwind\w*\b/.test(n)) k.push('wind');
    if (/\b(down|puffy|insulated|parka)\b/.test(n)) k.push('insulated');
    if (/\bfleece\b/.test(n)) k.push('fleece');
    if (/\b(merino|wool|base\s*layer)\b/.test(n)) k.push('base');
    return k.length ? k.sort().join('|') : '';
  }

  // One Clothing band × activity cell — how many of the required layers are
  // satisfied by matching closet items (via the canonical matcher).
  function _clothingBandState(items, GK, bandKey, actKey) {
    var spec = (GK && typeof GK.requiredLayersForBand === 'function')
      ? GK.requiredLayersForBand('Clothing', bandKey, 'clear')
      : null;
    if (!spec) return { state: 'none', satisfied: 0, total: 0, missing: [], hasItems: false };
    var byLayer = {};
    var matched = false;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (_itemCatKey(it) !== 'Clothing') continue;
      var layer = _recoLayer(it, GK);
      if (!layer) continue;
      if (typeof GK.matchForBandActivity !== 'function' || !GK.matchForBandActivity(it, bandKey, actKey)) continue;
      matched = true;
      if (!byLayer[layer]) byLayer[layer] = true;
    }
    var satisfied = 0;
    var missing = [];
    var req = spec.req || [], anyOf = spec.anyOf || [];
    var total = req.length + anyOf.length;
    for (var r = 0; r < req.length; r++) {
      if (byLayer[req[r]]) satisfied++; else missing.push(req[r]);
    }
    for (var g = 0; g < anyOf.length; g++) {
      var grp = anyOf[g]; var ok = false;
      for (var m = 0; m < grp.length; m++) if (byLayer[grp[m]]) { ok = true; break; }
      if (ok) satisfied++; else missing.push(grp[0] || 'layer');
    }
    return {
      state: total ? (satisfied === total ? 'covered' : (satisfied ? 'partial' : 'gap')) : 'none',
      satisfied: satisfied, total: total, missing: missing, hasItems: matched
    };
  }

  // Full Clothing coverage matrix (8 bands × 4 activities) + tally.
  function _recoCoverage(items, GK) {
    var kit = GK || _recoGk();
    var acts = _recoActs(kit);
    var bands = _recoBands(kit);
    var rows = [];
    var covered = 0, partial = 0, gap = 0, total = 0;
    for (var b = 0; b < bands.length; b++) {
      var c = [];
      for (var a = 0; a < acts.length; a++) {
        var st = _clothingBandState(items, kit, bands[b].key, acts[a]);
        var icon = (kit && kit.ACT_BASE_ICONS) ? (kit.ACT_BASE_ICONS[acts[a]] || '📍') : '📍';
        c.push({ act: acts[a], icon: icon, state: st.state, frac: st.total ? st.satisfied + '/' + st.total : '—', missing: st.missing });
        if (st.state === 'covered') covered++;
        else if (st.state === 'partial') partial++;
        else if (st.state === 'gap') gap++;
        total++;
      }
      rows.push({ band: bands[b], cells: c });
    }
    return { rows: rows, covered: covered, partial: partial, gap: gap, total: total, acts: acts };
  }

  // Most pressing Clothing gaps: cold→warm, one line per band that isn't fully
  // covered, with the specific missing role labels + how many activities lack it.
  function _recoGaps(coverage, GK) {
    var out = [];
    var kit = GK || _recoGk();
    var rows = coverage.rows || [];
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      var missingAgg = {};
      var missingCells = [];
      for (var a = 0; a < row.cells.length; a++) {
        var cell = row.cells[a];
        if (cell.state === 'covered') continue;
        missingCells.push(cell);
        var miss = cell.missing || [];
        for (var m = 0; m < miss.length; m++) missingAgg[miss[m]] = true;
      }
      if (!missingCells.length) continue;
      var keys = Object.keys(missingAgg).map(function (k) { return _recoLayerLabel(k); });
      var actTxt = missingCells.slice(0, 2).map(function (cell) {
        var an = ((kit && typeof kit.actDisplay === 'function') ? kit.actDisplay(cell.act) : cell.act);
        var actKey = { walk: 'panel.gearCloset.act.walk', hiking: 'panel.gearCloset.act.hiking', cycling: 'panel.gearCloset.act.cycling', running: 'panel.gearCloset.act.running' }[String(cell.act || '').toLowerCase()];
        if (actKey) an = _t(actKey, an);
        return cell.icon + ' ' + an;
      }).join(' · ');
      if (missingCells.length > 2) actTxt += ' +' + (missingCells.length - 2);
      out.push({
        bandKey: row.band.key, bandLabel: row.band.label, bandIcon: row.band.icon || '',
        missing: keys, actTxt: actTxt, actsMissing: missingCells.length
      });
    }
    return out;
  }

  // ═══ Trip kit coverage — the categories the Clothing matrix cannot answer ══
  // The coverage matrix scores Clothing (8 bands × 4 activities). A closet with
  // no sleeping bag, no shelter and no dog bed still read "every layer is
  // covered", because Shelter, Sleep and Companion are not Clothing: their rows
  // only ever reached the snapshot weight and the duplicate detector. This
  // scores the OWNED roles those three categories need, trip-independent (a
  // closet is not a trip, so no temperature tier applies), through the SAME
  // engine vocabulary the matrix uses (`layerFor`).
  //
  // Companion is SKIPPED unless the closet holds any Companion item: "no dog"
  // is not a gap, and a closet that has never had dog gear must not be nagged
  // about a dog bed.
  var RECO_KIT_SPECS = [
    {
      key: 'Shelter', icon: '⛺', label: 'Shelter',
      anyOf: [['tent', 'tarp', 'bivy']], req: ['ground', 'stakes'],
      roles: { system: 'Shelter (tent/tarp/bivy)', ground: 'Groundsheet', stakes: 'Stakes' }
    },
    {
      key: 'Sleep', icon: '🛌', label: 'Sleep',
      anyOf: [], req: ['bag', 'pad'],
      roles: { bag: 'Sleeping bag', pad: 'Sleeping pad' }
    },
    {
      key: 'Companion', icon: '🐕', label: 'Companion',
      anyOf: [], req: ['dog', 'dog-sleep'], dogOnly: true,
      roles: { dog: 'Dog gear', 'dog-sleep': 'Dog sleep' }
    }
  ];

  // The canonical CATEGORY KEY, not its display label — see `_itemCatKey`.
  // `layerFor` matches exact keys ('Shelter'), so a translated or
  // emoji-suffixed label recognised the category and then resolved none of its
  // roles (and under a Spanish UI it did not recognise the category at all).
  function _recoCatKey(it) {
    return _itemCatKey(it);
  }

  function _recoKitCoverage(items, GK) {
    var kit = GK || _recoGk();
    // No engine, no vocabulary: state nothing rather than invent roles.
    if (!kit || typeof kit.layerFor !== 'function') return [];
    var list = Array.isArray(items) ? items : [];
    var out = [];
    for (var s = 0; s < RECO_KIT_SPECS.length; s++) {
      var spec = RECO_KIT_SPECS[s];
      var owned = {};
      var hasCat = false;
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        var catKey = _recoCatKey(it);
        if (catKey !== spec.key) continue;
        hasCat = true;
        var layer = '';
        try { layer = kit.layerFor(it, catKey) || ''; } catch (_) { layer = ''; }
        if (layer) owned[layer] = true;
      }
      if (spec.dogOnly && !hasCat) continue;
      var total = spec.req.length + spec.anyOf.length;
      var have = 0;
      var missing = [];
      for (var a = 0; a < spec.anyOf.length; a++) {
        var grp = spec.anyOf[a];
        var ok = false;
        for (var g = 0; g < grp.length; g++) if (owned[grp[g]]) { ok = true; break; }
        if (ok) have++;
        else missing.push(spec.roles.system || grp[0]);
      }
      for (var r = 0; r < spec.req.length; r++) {
        if (owned[spec.req[r]]) have++;
        else missing.push(spec.roles[spec.req[r]] || spec.req[r]);
      }
      out.push({ key: spec.key, icon: spec.icon, label: spec.label, have: have, total: total, missing: missing });
    }
    return out;
  }

  // Build one duplicate group from an index set. `keepIdx` is the coverage
  // winner chosen by _recoCoverageGroups; it is never heavier than a sell
  // item. `kind` lets the findings row split exact repeats from same-role
  // groups without depending on the localized reason text.
  function _recoGroupFromIdxs(items, idxList, GK, reason, keepIdx, kind) {
    var keep = (keepIdx != null && idxList.indexOf(keepIdx) !== -1) ? keepIdx : idxList[0];
    var sell = [];
    for (var i = 0; i < idxList.length; i++) {
      var ix = idxList[i];
      if (ix === keep) continue;
      sell.push({ idx: ix, name: String(items[ix].name || items[ix].item || 'Item'), weight: _itemWeightG(items[ix]) });
    }
    sell.sort(function (x, y) { return x.weight - y.weight; });
    var drop = 0;
    for (var s = 0; s < sell.length; s++) drop += sell[s].weight;
    return {
      kind: kind || 'redundant',
      keepIdx: keep,
      keepName: String(items[keep].name || items[keep].item || 'Item'),
      keepWeight: _itemWeightG(items[keep]),
      sell: sell, drop: drop, reason: reason
    };
  }

  // A candidate may stand in for another only when it covers every temperature
  // band AND every activity the other covers, and is no heavier. Ties prefer
  // the broader item, then the earlier index (stable and acyclic).
  function _recoKeeperBetter(items, a, b, covs) {
    var wa = _itemWeightG(items[a]), wb = _itemWeightG(items[b]);
    if (wa !== wb) return wa < wb;
    var aCoversB = _recoCoverageCovers(covs[a], covs[b]);
    var bCoversA = _recoCoverageCovers(covs[b], covs[a]);
    if (aCoversB !== bCoversA) return aCoversB;
    return a < b;
  }

  // Cluster a candidate set by coverage-safe replacement. Each item points at
  // the best (lightest, then broadest) item that fully covers it and is no
  // heavier; the root of each keeper chain is the one to keep. Components are
  // only formed through those safe edges, so an extra band or activity always
  // stops a heavier item from being sold — the "UL Softshell vs Softshell"
  // case where the heavier shell earns its place by covering more weather.
  function _recoCoverageGroups(items, idxList, GK, kind) {
    if (idxList.length < 2) return [];
    var covs = {};
    for (var c = 0; c < idxList.length; c++) covs[idxList[c]] = _recoItemCoverage(items[idxList[c]], GK);

    var keeper = {};
    for (var p = 0; p < idxList.length; p++) {
      var cand = idxList[p];
      var best = null;
      for (var q = 0; q < idxList.length; q++) {
        var other = idxList[q];
        if (other === cand) continue;
        if (!_recoCoverageCovers(covs[other], covs[cand])) continue;
        if (_itemWeightG(items[other]) > _itemWeightG(items[cand])) continue;
        // Strictly better only: equal coverage + equal weight resolves by
        // index, so two items cannot point at each other and cycle.
        if (!_recoKeeperBetter(items, other, cand, covs)) continue;
        if (best == null || _recoKeeperBetter(items, other, best, covs)) best = other;
      }
      if (best != null) keeper[cand] = best;
    }

    function root(idx) {
      var seen = {};
      while (keeper[idx] != null && !seen[idx]) {
        seen[idx] = true;
        idx = keeper[idx];
      }
      return idx;
    }

    var buckets = {};
    for (var b = 0; b < idxList.length; b++) {
      var ix = idxList[b];
      if (keeper[ix] == null) continue;
      var r = root(ix);
      (buckets[r] = buckets[r] || []).push(ix);
    }

    var out = [];
    var roots = Object.keys(buckets);
    for (var g = 0; g < roots.length; g++) {
      var keep = Number(roots[g]);
      var members = [keep].concat(buckets[roots[g]]);
      var sameCoverage = true;
      for (var m = 0; m < members.length; m++) {
        if (!_recoCoverageEqual(covs[members[m]], covs[keep])) { sameCoverage = false; break; }
      }
      var reason = kind === 'exact'
        ? _t('panel.gearCloset.recoWhyExact', 'Exact duplicate')
        : (sameCoverage
          ? _t('panel.gearCloset.recoWhySameCoverage', 'Same role — covers the same temperature range & activity')
          : _t('panel.gearCloset.recoWhyLighter', 'Lighter option covers at least the same temperature range & activity'));
      out.push(_recoGroupFromIdxs(items, members, GK, reason, keep, kind));
    }
    return out;
  }

  function _recoDuplicates(items, GK) {
    var kit = GK || _recoGk();
    var n = items.length;
    // 0g does not mean weightless — it means nobody filled the weight in. Such
    // an item can neither be the keeper (a 0g twin would make the real, weighed
    // item the one to sell) nor a sell candidate (there is nothing to shed).
    // User request: "ignore 0g elements".
    function hasWeight(item) { return _itemWeightG(item) > 0; }
    var groups = [];
    var consumed = {};

    function consume(group) {
      consumed[group.keepIdx] = true;
      for (var s = 0; s < group.sell.length; s++) consumed[group.sell[s].idx] = true;
    }

    // 1) Exact normalized-name duplicates (same name + category). The name is
    // strong evidence, but the sell advice still respects full coverage: a
    // same-name entry with extra bands/activities is never the one to sell.
    var byNorm = {};
    for (var i = 0; i < n; i++) {
      var nm = _normItemName(items[i].name || items[i].item || '');
      if (!nm || !hasWeight(items[i])) continue;
      nm = _itemCatKey(items[i]) + '|' + nm;
      (byNorm[nm] = byNorm[nm] || []).push(i);
    }
    var nk = Object.keys(byNorm);
    for (var x = 0; x < nk.length; x++) {
      var bucket = byNorm[nk[x]];
      if (bucket.length < 2) continue;
      var exactGroups = _recoCoverageGroups(items, bucket, kit, 'exact');
      for (var eg = 0; eg < exactGroups.length; eg++) {
        groups.push(exactGroups[eg]);
        consume(exactGroups[eg]);
      }
    }

    // 2) Same-role redundant: same category + recognizable subcategory +
    //    same detectable TYPE. Coverage is the WHOLE temperature/activity set,
    //    and only a no-heavier item that covers at least as much can replace
    //    another. Different garment kinds (shorts vs pants, boots vs shoes)
    //    and different activity sets stay separate.
    var byRole = {};
    for (var r = 0; r < n; r++) {
      if (consumed[r] || !hasWeight(items[r])) continue;
      var sub = _recoSubKey(items[r]);
      var sig = _recoTypeSig(items[r]);
      if (!sub || !sig) continue;
      var role = _itemCatKey(items[r]) + '|' + sub + '|' + sig;
      (byRole[role] = byRole[role] || []).push(r);
    }
    var rk = Object.keys(byRole);
    for (var y = 0; y < rk.length; y++) {
      var roleBucket = byRole[rk[y]];
      if (roleBucket.length < 2) continue;
      var roleGroups = _recoCoverageGroups(items, roleBucket, kit, 'redundant');
      for (var rg = 0; rg < roleGroups.length; rg++) {
        groups.push(roleGroups[rg]);
        consume(roleGroups[rg]);
      }
    }

    groups.sort(function (x, y) { return y.drop - x.drop; });
    var totalDrop = 0;
    for (var t = 0; t < groups.length; t++) totalDrop += groups[t].drop;
    return { groups: groups, drop: totalDrop, count: groups.length };
  }

  // Golden-path computation feeding the modal: single pure-ish entry so tests
  // and the renderer share one model. Returns { snapshot, coverage, gaps, dupes }.
  function _recoCompute(items, GK) {
    var kit = GK || _recoGk();
    var list = Array.isArray(items) ? items : [];
    var totalItems = list.length, totalWeight = 0, baseWeight = 0, wornWeight = 0, consWeight = 0;
    var bpItem = null;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      var w = _itemWeightG(it);
      totalWeight += w;
      if (_itemIsWorn(it)) wornWeight += w;
      else if (_itemIsConsumable(it)) consWeight += w;
      else baseWeight += w;
      if (!bpItem && (it.isBackpack === true || _isCarryName(it)) && it.comfortWeightG != null && Number(it.comfortWeightG) > 0) {
        bpItem = it;
      }
    }
    var verdict = bpItem ? _packVerdictBadge(baseWeight, bpItem) : '';
    if (!verdict) {
      verdict = baseWeight < 4500
        ? '<span class="gc-badge gc-badge--super">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (baseWeight < 9000
          ? '<span class="gc-badge gc-badge--light">🟡 Lightweight (&lt;9.0kg)</span>'
          : '');
    }
    var coverage = _recoCoverage(list, kit);
    var kitCoverage = _recoKitCoverage(list, kit);
    // Clothing gaps (the temperature ladder) first, then the kit roles a closet
    // simply has not got. ONE list: a gap is a gap, so the 🩹 Top gaps section,
    // the gaps pill count and the hero summary all read the same array.
    var gaps = _recoGaps(coverage, kit);
    for (var kg = 0; kg < kitCoverage.length; kg++) {
      if (!kitCoverage[kg].missing.length) continue;
      gaps.push({
        kind: 'kit', bandKey: kitCoverage[kg].key, bandIcon: kitCoverage[kg].icon,
        bandLabel: kitCoverage[kg].label, missing: kitCoverage[kg].missing, actTxt: ''
      });
    }
    var dupes = _recoDuplicates(list, kit);

    // Coverage is only scoreable when the closet actually has Clothing — with
    // none, the matrix is all gaps and a "0% coverage" pill would mislead.
    var hasClothing = false;
    for (var hc = 0; hc < list.length; hc++) {
      if (_itemCatKey(list[hc]) === 'Clothing') { hasClothing = true; break; }
    }

    // Findings row for "Closet at a glance": one pill per concern. Split the
    // duplicate groups into literal repeats (exact) vs same-role redundants so
    // the row can tell "2 rain shells you own" apart from "4 dog items that
    // are actually different" (user rule: to sell = the SAME type covering
    // the same temps/activities). `kind` is language-independent; the visible
    // reason is localized, so it must not decide this split.
    var dupExact = 0, dupRedundant = 0;
    for (var gi = 0; gi < dupes.groups.length; gi++) {
      if (dupes.groups[gi].kind === 'exact') dupExact++;
      else dupRedundant++;
    }
    // NO RECORDED WEIGHT is a finding of its own (user request 2026-11-25:
    // "also include if some elements got 0grs we need to flag those"). The
    // duplicate scan already refuses to sell a 0 g item, and the pack refuses
    // to recommend one; that left the owner with no surface saying WHICH items
    // the totals cannot weigh. The digest names them so the number in every
    // total is explainable, and the pill filters the closet to the same rows.
    var weightless = [];
    for (var wl = 0; wl < list.length; wl++) {
      if (_itemWeightG(list[wl]) > 0) continue;
      weightless.push({
        idx: wl,
        name: String(list[wl].name || list[wl].item || 'Item'),
        category: _itemCategory(list[wl])
      });
    }
    return {
      snapshot: {
        totalItems: totalItems, totalWeight: totalWeight, baseWeight: baseWeight,
        wornWeight: wornWeight, consumableWeight: consWeight,
        bp: bpItem && { name: bpItem.name || bpItem.item || 'backpack', capacity: bpItem.capacityL, comfortG: bpItem.comfortWeightG }
      },
      verdict: verdict,
      // `items` powers the pill click-to-filter (data.idx matches the rendered
      // cards/rows), so the shared _recoFindIdxSet can map keys to indices.
      items: list,
      coverage: coverage, kitCoverage: kitCoverage, gaps: gaps, dupes: dupes,
      weightless: weightless,
      findings: {
        coveragePct: (hasClothing && coverage.total) ? Math.round(((coverage.covered + coverage.partial * 0.5) / coverage.total) * 100) : null,
        gaps: gaps.length,
        duplicates: dupExact,
        redundant: dupRedundant,
        weightless: weightless.length,
        shed: dupes.drop
      }
    };
  }

  // Derives the ordered groups for the current _groupBy mode. Each group is
  // { key, label, iconHtml, items }. An item with multiple subcategories or
  // activities appears in each of its groups (multi-membership grouping).
  function _computeGroups(items, groupBy, activityFilter) {
    // 'none' = NO grouping (user request 2026-11-26: "add a None group by").
    // ONE flat pseudo-group keeps every renderer's walk uniform; `flat` is what
    // tells them to skip its header, so the rows/cards read as one continuous
    // list while the active column sort still orders them.
    if (groupBy === 'none') {
      var flatGroup = { key: '', label: '', iconHtml: '', tint: '', flat: true, items: items.slice() };
      _sortGroupItems([flatGroup]);
      return [flatGroup];
    }
    var map = {};
    var order = [];
    function add(key, item) {
      if (!map[key]) { map[key] = []; order.push(key); }
      map[key].push(item);
    }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (groupBy === 'subcategory') {
        var subs = _subTokens(it);
        if (!subs.length) {
          // The taxonomy's own catch-all. A category that DECLARES an 'Other'
          // sub files its unsubbed rows there — the pack does (hip belts and the
          // worn bags are `Backpack 🎒>Other`), and the optimizer now draws that
          // column. Grouping the rows under a bare 'Backpack' bucket instead
          // made the closet show three subs where the matrix shows four (user
          // request 2026-11-22: "make the Gear Closet group and filter by the
          // same subcategory set the optimizer now draws").
          var _catDeclSubs = [];
          var _declTx = _tax();
          try { _catDeclSubs = (_declTx && typeof _declTx.subs === 'function') ? (_declTx.subs(_catLabel(it.category || '')) || []) : []; } catch (_) { _catDeclSubs = []; }
          if (_catDeclSubs && _catDeclSubs.indexOf('Other') !== -1) subs = ['Other'];
        }
        if (subs.length) { for (var s = 0; s < subs.length; s++) add(subs[s], it); }
        // A row with no subcategory still HAS a category, and filing it under
        // "Uncategorized" told the reader it had neither (user report 2026-11:
        // a Backpack item appeared under 🏷️ Uncategorized). Its own category
        // is the honest home: "Daypack 20-25 L" groups under Backpack, which
        // is also the column the row already prints.
        else add(_chipLabel(it.category || 'Other'), it);
      } else if (groupBy === 'activity') {
        // ONE group per item (user report 2026-11: "here I have a backpack that
        // is best for hiking and walk … looks like the backpack is
        // duplicated"). Multi-membership pushed the same item into every group
        // it was tagged for, so the table drew it once per tag with the SAME
        // `data-idx` — two checkboxes for one item, and group counts that added
        // up to more than the closet. Its FIRST tag is its home; the rest are
        // stated on the row itself (`_actAlsoTokens` → "also Walk"), so the tag
        // is still visible and the filters still find the item.
        var acts = _actCanonTokens(it.bestForActivity);
        // An active activity chip is the lens the user asked for, so a
        // multi-tagged item belongs under THAT activity — not under its first
        // tag. Without this, filtering Running still painted a Walk group and
        // filed every walk/running item there. 'all' keeps first-tag grouping
        // (one home per item, no duplicate rows).
        var home = acts.length ? acts[0] : 'any';
        if (activityFilter && activityFilter !== 'all' && acts.indexOf(activityFilter) !== -1) {
          home = activityFilter;
        }
        add(home, it);
      } else {
        add(_catLabel(it.category || 'Other'), it);
      }
    }
    var groups = [];
    for (var k = 0; k < order.length; k++) {
      var key = order[k];
      var label, iconHtml;
      if (groupBy === 'subcategory') {
        var firstItem = map[key][0];
        // A bucket named after its CATEGORY (a row with no subcategory) wears
        // that category's own icon, not the generic tag: "Backpack" with a 🎒
        // reads as a category, "Backpack" with a 🏷️ reads as a broken group.
        var isCatBucket = !!(firstItem && _chipLabel(firstItem.category || 'Other') === key);
        if (isCatBucket) {
          label = key;
        } else {
          // A SUBCATEGORY HEADER NAMES BOTH HALVES (user report 2026-11-25:
          // "we are missing the category here, it only shows the subcategory").
          // "Headlamp" alone is not an address: the same leaf exists under more
          // than one category, and the flat subcategory mode has no parent header
          // above it to supply the missing half — unlike the nested activity tree,
          // where the category is the row above. The leaf still sorts and files
          // exactly as before; only the visible label gained its parent.
          var subLeaf = _canonSubName(key);
          var subParent = _subParentCat(key);
          var subLabel = _subCatDisplayLabel(subLeaf || key);
          label = subParent ? (_catLabel(subParent) + ' \u203A ' + subLabel) : subLabel;
        }
        iconHtml = isCatBucket
          ? _catIcon(key)
          : (firstItem ? (_subCatIcon(firstItem) || '🏷️') : '🏷️');
      } else if (groupBy === 'activity') {
        label = _actLabelFor(key);
        iconHtml = '';
      } else {
        label = key;
        iconHtml = _catIcon(key);
      }
      // Canonical tint per group (user request): a CATEGORY group carries the
      // category colour; a SUBCATEGORY group carries that sub's shade of it
      // ('Clothing 🧥>Active Layer' → Clothing's blue grading); activity groups
      // are neutral. One owner for the shades (GearTaxonomy.subColor), so the
      // closet band and the pack badge cannot drift into two palettes.
      var tint = '';
      if (groupBy === 'subcategory') {
        var sepIdx = key.indexOf('>');
        tint = (!isCatBucket && sepIdx !== -1)
          ? _subColorFor(key.slice(0, sepIdx).trim(), key.slice(sepIdx + 1).trim())
          : _catColor(key);
      } else if (groupBy !== 'activity') {
        tint = _catColor(key);
      }
      groups.push({ key: key, label: label, iconHtml: iconHtml, tint: tint, items: map[key] });
    }
    // Category and subcategory sections follow the taxonomy's reading order.
    // Category, subcategory and activity sections follow canonical reading
    // order (user request: activities must not sort by item count). 'Uncategorized'
    // sinks to the end in every mode; the 'any' activity bucket stays last.
    if (groupBy === 'subcategory') {
      groups.sort(function (a, b) { return _cmpCanonicalGroups(a, b, _flatSubRank); });
    } else if (groupBy === 'activity') {
      groups.sort(function (a, b) {
        if (a.key === 'any') return 1;
        if (b.key === 'any') return -1;
        var ra = _actGroupRank(a.key), rb = _actGroupRank(b.key);
        if (ra !== rb) return ra - rb;
        return a.label < b.label ? -1 : (a.label > b.label ? 1 : 0);
      });
    } else {
      groups.sort(function (a, b) {
        return _cmpCanonicalGroups(a, b, function (g) { return _catRank(g.key); });
      });
    }
    // ACTIVITY is NESTED (user request: "group by activity, then by category,
    // then by subcategory") — the top level is the activity and each level
    // below carries the same { key, label, iconHtml, tint, items } shape, so
    // every renderer, header counter and "+" affordance stays uniform.
    if (groupBy === 'activity') {
      for (var gn = 0; gn < groups.length; gn++) {
        groups[gn].subgroups = _nestByCategory(groups[gn].items);
      }
    }
    // The active column sort orders the rows INSIDE every group (user
    // request: the Item / Model header must sort each group's items). Sorting
    // the model once is what lets the table, grid and carousel agree; the
    // header click re-renders through mount() rather than trusting DOM
    // shuffling, which is what left groups unsorted.
    _sortGroupItems(groups);
    return groups;
  }

  // Compare two gear items by the column the user sorted on. Weight and temp
  // sort numerically (temp by the band's rank, not its label); text fields
  // compare case-insensitively with numeric-aware collation.
  function _gcSortValue(item, field) {
    if (field === 'weight') return _itemWeightG(item);
    if (field === 'name') return String(item.name || item.item || '').toLowerCase();
    if (field === 'brand') return String(item.brand || '').toLowerCase();
    if (field === 'notes') return String(item.desc || item.description || item.notes || '').toLowerCase();
    if (field === 'cat') return String(_itemCategory(item) || '').toLowerCase();
    if (field === 'temp') return _tempRank(item.bestForTemp);
    // Link sorts by PRESENCE, matching the row's `data-link` (see `_thCol`):
    // linked items gather together rather than ordering by URL text.
    if (field === 'link') return (typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) ? '1' : '0';
    return '';
  }

  function _gcSortCmp(a, b, field) {
    var va = _gcSortValue(a, field), vb = _gcSortValue(b, field);
    if (typeof va === 'number' && typeof vb === 'number') return va - vb;
    return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' });
  }

  function _sortGroupItems(groups) {
    var sort = _activeTableSort;
    if (!sort || !sort.field || !Array.isArray(groups)) return;
    var dir = sort.dir === 'desc' ? -1 : 1;
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      if (Array.isArray(g.items)) g.items.sort(function (a, b) { return dir * _gcSortCmp(a, b, sort.field); });
      if (Array.isArray(g.subgroups)) _sortGroupItems(g.subgroups);
    }
  }

  // Level 2 of the nested activity grouping: the items of one activity, split
  // by canonical category (taxonomy order, canonical tint). Each category
  // carries its own subcategory level.
  function _nestByCategory(items) {
    var byCat = {};
    var order = [];
    for (var i = 0; i < items.length; i++) {
      var catKey = _catLabel(items[i].category || 'Other');
      if (!byCat[catKey]) { byCat[catKey] = []; order.push(catKey); }
      byCat[catKey].push(items[i]);
    }
    var out = [];
    for (var k = 0; k < order.length; k++) {
      var key = order[k];
      out.push({
        key: key,
        label: key,
        iconHtml: _catIcon(key),
        tint: _catColor(key),
        items: byCat[key],
        // The level below needs to know which category it belongs to, so the
        // "+" on a subcategory header can pre-fill BOTH fields.
        cat: key,
        subgroups: _nestBySubcategory(byCat[key], key)
      });
    }
    out.sort(function (a, b) {
      return _cmpCanonicalGroups(a, b, function (g) { return _catRank(g.key); });
    });
    return out;
  }

  // Level 3: one category's items split by subcategory token. Multi-membership
  // is kept (an item with two subcategories appears in both), exactly like the
  // flat subcategory mode. The stored token is the full path
  // ('Sleep 🛌>Quilts'); at this depth the parent is the header ABOVE, so the
  // label and the add-prefill use the child token alone.
  function _nestBySubcategory(items, catKey) {
    var map = {};
    var order = [];
    function bucket(key) {
      if (!map[key]) { map[key] = []; order.push(key); }
      return map[key];
    }
    for (var i = 0; i < items.length; i++) {
      var subs = _subTokens(items[i]);
      // A row with no subcategory still HAS a category — and at this depth that
      // category is the header ABOVE it. Filing the row under "Uncategorized"
      // told the reader it had neither (user report 2026-11: imported Backpack
      // rows appeared under a 🏷️ Uncategorized bucket INSIDE the Backpack
      // group), which is the same defect the FLAT subcategory mode was already
      // corrected for. The category's own label is the honest home; it inherits
      // nothing, so it gets no per-group "+".
      if (!subs.length) { bucket(_chipLabel(items[i].category || catKey || 'Other')).push(items[i]); continue; }
      for (var s = 0; s < subs.length; s++) bucket(subs[s]).push(items[i]);
    }
    var out = [];
    for (var k = 0; k < order.length; k++) {
      var key = order[k];
      var sep = key.indexOf('>');
      // 'Sleep 🛌>Quilts' → 'Quilts'; a bare token has no parent to name, so
      // the + (if any) stays on the category level above.
      var child = (key === 'Uncategorized' || sep === -1) ? '' : key.slice(sep + 1).trim();
      // A bucket named after its CATEGORY (a row with no subcategory) wears that
      // category's own icon — the same rule the flat mode applies, so a sub-less
      // row reads as a category, never as a broken group.
      var firstRow = map[key][0];
      var isCatBucket = !!(firstRow && _chipLabel(firstRow.category || 'Other') === key);
      var displayChild = child ? _subCatDisplayLabel(child) : '';
      out.push({
        key: key,
        label: isCatBucket ? key : (displayChild || child || key),
        iconHtml: isCatBucket
          ? _catIcon(key)
          : (firstRow ? (_subCatIcon(firstRow) || '🏷️') : '🏷️'),
        tint: isCatBucket ? _catColor(key) : _subColorFor(catKey, child || key),
        items: map[key],
        cat: catKey,
        sub: child
      });
    }
    out.sort(function (a, b) {
      return _cmpCanonicalGroups(a, b, function (g) { return _subRank(catKey, g.key); });
    });
    return out;
  }

  /**
   * Depth-first walk of the (possibly nested) group tree, shared by the grid,
   * table and card renderers so a level added here reaches all three at once.
   * `depth` is 1-based; items are only rendered on the LEAVES (a group with
   * subgroups keeps its own `items` for its header count).
   */
  function _walkGroups(groups, depth, onHead, onItem, parentPath) {
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      // Path is the group's address in the tree ('hiking/Clothing'), so two
      // same-named categories under different activities collapse separately.
      var path = (parentPath ? parentPath + '/' : '') + String(g.key);
      if (onHead) onHead(g, depth, path);
      if (g.subgroups && g.subgroups.length) _walkGroups(g.subgroups, depth + 1, onHead, onItem, path);
      else for (var k = 0; k < g.items.length; k++) onItem(g, g.items[k], depth);
    }
  }

  // Collapsed groups are a READING state, kept in memory only: reopening the
  // panel must never hide gear the user has forgotten about. Keyed by the
  // active mode + tree path.
  var _collapsedGroups = {};
  var GC_COLLAPSED_CLASS = 'gc-collapsed-child';
  function _groupKey(path) { return _groupBy + '|' + path; }
  function _isGroupCollapsed(path) { return !!_collapsedGroups[_groupKey(path)]; }
  function _groupToggleHtml(path) {
    var collapsed = _isGroupCollapsed(path);
    var lbl = collapsed
      ? _t('panel.gearCloset.expandGroup', 'Expand group')
      : _t('panel.gearCloset.collapseGroup', 'Collapse group');
    return '<button type="button" class="gc-group-toggle" data-gc-group-toggle="' + _esc(path) + '"'
      + ' aria-expanded="' + (collapsed ? 'false' : 'true') + '"'
      + ' title="' + _esc(lbl) + '" aria-label="' + _esc(lbl) + '">'
      + '<span aria-hidden="true">▾</span></button>';
  }
  // Hides every header/item below a collapsed header. The whole header is the
  // hit area (the toggle button is the keyboard/AT affordance, not the only
  // target), so a 44px touch target is the header row itself.
  function _applyGroupCollapse(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var conts = [slotEl.querySelector('#gc-view-grid'), slotEl.querySelector('#gc-view-table tbody'), slotEl.querySelector('#gc-view-visual .vis-grid')];
    for (var c = 0; c < conts.length; c++) {
      var cont = conts[c];
      if (!cont) continue;
      var kids = Array.prototype.slice.call(cont.children || []);
      var stack = [];
      for (var i = 0; i < kids.length; i++) {
        var el = kids[i];
        var isHdr = el.classList && (el.classList.contains('gc-group-hdr') || el.classList.contains('gc-group-row'));
        if (!isHdr) {
          _setCollapsedClass(el, !!(stack.length && stack[stack.length - 1].collapsed));
          continue;
        }
        var depth = Number(el.getAttribute('data-gc-depth')) || 1;
        while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
        var parentCollapsed = !!(stack.length && stack[stack.length - 1].collapsed);
        _setCollapsedClass(el, parentCollapsed);
        var path = el.getAttribute('data-gc-path') || '';
        var collapsed = _isGroupCollapsed(path);
        if (collapsed) el.classList.add('gc-group-collapsed');
        else el.classList.remove('gc-group-collapsed');
        var btn = el.querySelector && el.querySelector('.gc-group-toggle');
        if (btn) btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        stack.push({ depth: depth, collapsed: collapsed || parentCollapsed });
      }
    }
  }
  // classList.toggle's second (force) argument is not implemented by every
  // DOM the panel runs in (the tests' mini-DOM), so state is set explicitly.
  function _setCollapsedClass(el, hide) {
    if (!el || !el.classList) return;
    if (hide) el.classList.add(GC_COLLAPSED_CLASS);
    else el.classList.remove(GC_COLLAPSED_CLASS);
  }
  // One fold action, shared by the direct header listener and the slot-level
  // fallback below so the two paths can never disagree.
  function _toggleGroupHeader(slotEl, hdr) {
    if (!hdr) return;
    var path = hdr.getAttribute('data-gc-path');
    if (!path) return;
    var key = _groupKey(path);
    if (_collapsedGroups[key]) delete _collapsedGroups[key];
    else _collapsedGroups[key] = true;
    _applyGroupCollapse(slotEl);
  }
  // The "+" (and any future link/field in a header) is a control, not a fold
  // target. The event may land on a child of that control, so use closest.
  function _isFoldControlTarget(t) {
    if (!t) return false;
    if (t.classList && t.classList.contains('gc-add-in-group')) return true;
    if (t.closest && t.closest('.gc-add-in-group')) return true;
    // The caret is a fold target too: it bubbles to the header and folds once.
    if (t.closest && t.closest('a, input, select, textarea')) return true;
    return false;
  }
  function _bindGroupCollapse(slotEl) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    // Two single-selector queries, not one comma list: a comma list is real
    // DOM syntax, but the harness's mini-DOM only matches a single simple
    // selector, and a binding that silently matches nothing is worse than two
    // lookups.
    var heads = Array.prototype.slice.call(slotEl.querySelectorAll('.gc-group-hdr'));
    var rows = slotEl.querySelectorAll('.gc-group-row');
    for (var r = 0; r < rows.length; r++) heads.push(rows[r]);
    for (var i = 0; i < heads.length; i++) {
      (function (h) {
        if (h._gcCollapseBound) return;
        h._gcCollapseBound = true;
        h.addEventListener('click', function (e) {
          if (_isFoldControlTarget(e && e.target)) return;
          _toggleGroupHeader(slotEl, h);
        });
      })(heads[i]);
    }
    // The async gear fetch repaints the closet after mount, which replaces the
    // header elements and takes their listeners with them. One delegated
    // listener on the slot survives that (and any later repaint); it only acts
    // on headers the direct pass has not bound, so a click never folds twice.
    if (!slotEl._gcFoldDelegated && typeof slotEl.addEventListener === 'function') {
      slotEl._gcFoldDelegated = true;
      slotEl.addEventListener('click', function (e) {
        var t = e && e.target;
        if (!t || !t.closest || _isFoldControlTarget(t)) return;
        var hdr = t.closest('.gc-group-row, .gc-group-hdr');
        if (!hdr || hdr._gcCollapseBound) return;
        _toggleGroupHeader(slotEl, hdr);
      });
    }
  }

  // The "+" pre-fill for a header: a nested level hands over its own
  // category/subcategory, the flat modes derive them from the key (unchanged).
  function _groupAddOpts(group, depth) {
    if (depth > 1) return { cat: group.cat || '', sub: group.sub || '' };
    // Depth 1 is the ACTIVITY level of the nested tree (and of the flat
    // activity mode); in the flat category/subcategory modes it is the
    // category itself, which `_groupAddHtml` derives from the key as before.
    // It used to return `null` for every depth-1 header, which is why the "+"
    // never appeared on <td … data-gc-depth="1"> 🌟 Any Activity (user report).
    // `subgroups` is the tell: the activity level is the one that nests.
    var isActivityLevel = (_groupBy === 'activity') || !!(group.subgroups && group.subgroups.length);
    return isActivityLevel ? { act: String(group.key || '') } : null;
  }

  // One grid/card-view group header. `data-gc-depth` is what the depth-aware
  // header sync reads to hide empty groups and count the SHOWN items.
  function _groupHdrHtml(group, depth, path) {
    return '<div class="gc-group-hdr' + (_isGroupCollapsed(path) ? ' gc-group-collapsed' : '') + '"'
      + ' data-group="' + _esc(group.key) + '" data-gc-depth="' + depth + '" data-gc-path="' + _esc(path) + '"'
      + (group.tint ? ' style="--gc-group-tint:' + _esc(group.tint) + '"' : '') + '>'
      + group.iconHtml + ' ' + _esc(group.label)
      + '<span class="gc-group-count">' + group.items.length + '</span>'
      + _groupAddHtml(group, _groupAddOpts(group, depth))
      + _groupToggleHtml(path) + '</div>';
  }

  // "+" on a grouped header (user request): opens the Add Item dialog
  // pre-filled with that group's category (and its subcategory when grouping
  // by subcategory), so a new item lands directly in its section. Returns the
  // button markup or '' when there is nothing to inherit: the flat activity
  // groups (a + there can't pick a category) and the 'Uncategorized' bucket
  // (no category to copy — that click falls back to the plain Add flow).
  // `nested` (optional) is { cat, sub } for a level of the nested activity
  // grouping: the subcategory level inherits both, the category level only the
  // category, and the activity level none.
  function _groupAddHtml(group, nested) {
    if (!group) return '';
    var key = String(group.key || '');
    var label = String(group.label || key || '');
    var cat = '';
    var sub = '';
    var act = '';
    if (nested) {
      cat = String(nested.cat || '');
      sub = String(nested.sub || '');
      act = String(nested.act || '');
    } else if (_groupBy === 'activity') {
      // FLAT activity mode: the activity is the one thing this header names,
      // so the + files the new item into this section instead of vanishing.
      act = key;
    } else {
      cat = key;
      if (_groupBy === 'subcategory') {
        if (key === 'Uncategorized' || !key) return ''; // nothing to inherit
        var sep = key.indexOf('>');
        if (sep === -1) return ''; // bare sub token without a parent
        cat = key.slice(0, sep).trim();
        sub = key.slice(sep + 1).trim();
      }
    }
    if (!cat && !act) return '';
    return '<button type="button" class="gc-add-in-group"'
      + (cat ? ' data-add-cat="' + _esc(cat) + '"' : '')
      + (sub ? ' data-add-sub="' + _esc(sub) + '"' : '')
      + (act ? ' data-add-act="' + _esc(act) + '"' : '')
      + ' title="' + _t('panel.gearCloset.addInGroup', 'Add item in') + ' ' + _esc(label) + '" aria-label="' + _t('panel.gearCloset.addInGroup', 'Add item in') + ' ' + _esc(label) + '">+</button>';
  }

  // One table column header: a decorative UL_ICONS mark beside the localized
  // label (user request: "the headers could have some elegant icons"). The
  // glyph is CHROME, not copy — aria-hidden, so the LABEL stays the accessible
  // name and the sort caret (th[data-sort]::after) keeps its own place in the
  // flow. Fail-soft: with no UL_ICONS loaded (early boot, or a test sandbox
  // that does not include the UiKit) the header renders the plain word it
  // always did, so the table never loses a column label.
  //   opts = { sort, icon, title, key, label }
  function _thCol(opts) {
    var attrs = '';
    var text = _t(opts.key, opts.label);
    if (opts.sort) {
      // A sortable header is a CONTROL, not just a label: its tooltip and
      // accessible name say what the next click does (user request
      // 2026-11-26: "we need to support sort by a-z and z-a"). A new column
      // starts A–Z and re-clicking it flips to Z–A; `applySort` rewrites both
      // strings so they always name the direction the NEXT click produces.
      var action = _t('panel.gearCloset.sortAtoZ', 'Sort {column} A–Z').replace('{column}', text);
      attrs += ' data-sort="' + _esc(opts.sort) + '" aria-sort="none" data-sort-col="' + _esc(text) + '"';
      // Temp and Link explain what their column means; that explanation stays
      // part of the tooltip rather than being overwritten by the sort action.
      if (opts.title) attrs += ' data-sort-base="' + _esc(opts.title) + '"';
      attrs += ' title="' + _esc(opts.title ? (action + ' · ' + opts.title) : action) + '"';
    } else if (opts.title) attrs += ' title="' + _esc(opts.title) + '"';
    var glyph = (window.UL_ICONS && window.UL_ICONS[opts.icon]) || '';
    if (!glyph) return '<th' + attrs + '>' + text + '</th>';
    return '<th' + attrs + '><span class="gc-th-lbl">'
      + '<span class="ul-ico gc-th-ico" aria-hidden="true">' + glyph + '</span>'
      + '<span>' + text + '</span></span></th>';
  }

  // ── Browse preferences (view / sort / group) ────────────────────
  // Owner: this panel. Three single-purpose, optional keys:
  //   td_gc_view   'visual' | 'grid' | 'table'   (legacy 'card' → visual,
  //                                               legacy 'list' → table)
  //   td_gc_sort   JSON { field: 'name'|'brand'|'cat'|'weight'|'temp'|'link',
  //                      dir: 'asc'|'desc' }
  //   td_gc_group  'category' | 'subcategory' | 'activity' | 'none'
  // All three are read once per mount BEFORE the first paint
  // (_hydrateBrowsePrefs), so the ⋯ menu's checked state and the grouping are
  // correct without a flash. Every value is validated on read; an unreadable
  // or unknown value falls back to the defaults below and is never written
  // back over the user's choice. Removal plan: stop reading the key and keep
  // the default.
  var _groupBy = 'subcategory';
  var _viewMode = 'visual';
  // Quick filters from the browse ribbon (td_gc_quick_filters, JSON
  // { lightweight, heavy, cold, weightClass }). The first three match the
  // optimizer's; weightClass is the closet's own carry / worn / consumable
  // filter — ONE filter with three mutually exclusive choices, so the badge
  // counts it as one regardless of which class is selected.
  // `weightless` is the fourth: the items whose weight is 0 or empty, which
  // every total has to skip (user request 2026-11-25: "include another filter
  // that allows me to display only the items with 0 or emtpy weight").
  var _gcQuickFilters = { lightweight: false, heavy: false, cold: false, weightless: false, noPhoto: false, weightClass: null };
  // The limits those three filters compare against. They are USER-EDITABLE
  // (the number in each menu row) and shared with the Gear Optimizer through
  // ONE key, so "heavy" means the same weight on both surfaces: a closet that
  // calls 300g heavy and an optimizer that calls 200g heavy is the same word
  // with two answers. Validated/clamped on read; an unreadable value falls
  // back to the defaults below and is never written back.
  var _gcThresholds = { lightMax: 100, heavyMin: 200, coldMax: 8 };
  function _gcClampThr(key, n) {
    var fallback = key === 'coldMax' ? 8 : (key === 'lightMax' ? 100 : 200);
    var v = Number(n);
    if (!isFinite(v)) return fallback;
    if (key === 'coldMax') return Math.min(20, Math.max(-30, Math.round(v)));
    return Math.min(5000, Math.max(0, Math.round(v)));
  }
  function _gcWriteThresholds() {
    _writePref('td_gear_filter_thresholds', JSON.stringify(_gcThresholds));
  }
  // Active sort ({ field, dir }) — module-scoped so a header sort survives the
  // re-render/refresh cycle (mount re-applies it at bind time).
  var _activeTableSort = null;
  // Set by the Group by control and consumed by the next mount: ONLY a grouping
  // change animates the rows into their new sections — filters, edits and data
  // refreshes repaint without replaying it.
  var _gcRegroupAnimPending = false;

  function _readPref(key) {
    try {
      return (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem(key) : null;
    } catch (_) { return null; }
  }
  function _writePref(key, val) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) window.localStorage.setItem(key, val);
    } catch (_) { }
  }
  function _hydrateBrowsePrefs() {
    var v = _readPref('td_gc_view');
    _viewMode = (v === 'grid' || v === 'table' || v === 'visual') ? v
      : (v === 'list') ? 'table'
        : (v === 'card') ? 'visual'
          : 'visual';
    var g = _readPref('td_gc_group');
    if (g === 'category' || g === 'subcategory' || g === 'activity' || g === 'none') _groupBy = g;
    var rawSort = _readPref('td_gc_sort');
    if (rawSort) {
      try {
        var s = JSON.parse(rawSort);
        // EVERY sortable header persists, not just the original four: Brand and
        // Link were clickable but their choice was dropped on the next mount.
        if (s && (s.field === 'name' || s.field === 'weight' || s.field === 'cat' || s.field === 'temp'
          || s.field === 'brand' || s.field === 'link')) {
          _activeTableSort = { field: s.field, dir: s.dir === 'desc' ? 'desc' : 'asc' };
        }
      } catch (_) { }
    }
    var rawFlt = _readPref('td_gc_quick_filters');
    if (rawFlt) {
      try {
        var f = JSON.parse(rawFlt);
        if (f && typeof f === 'object') {
          var wc = (f.weightClass === 'carry' || f.weightClass === 'worn' || f.weightClass === 'consumable')
            ? f.weightClass : null;
          // MERGE, never replace: a stored object written before a filter
          // existed carries no key for it, and replacing the state dropped
          // that key — so the new row rendered inert (its toggle guard saw an
          // undefined key and returned) for every user upgrading with saved
          // filters. Assigning the stored fields keeps every default the
          // object was built with.
          _gcQuickFilters.lightweight = !!f.lightweight;
          _gcQuickFilters.heavy = !!f.heavy;
          _gcQuickFilters.cold = !!f.cold;
          _gcQuickFilters.weightless = !!f.weightless;
          _gcQuickFilters.noPhoto = !!f.noPhoto;
          _gcQuickFilters.weightClass = wc;
        }
      } catch (_) { }
    }
    var rawThr = _readPref('td_gear_filter_thresholds');
    if (rawThr) {
      try {
        var t = JSON.parse(rawThr);
        if (t && typeof t === 'object') {
          if ('lightMax' in t) _gcThresholds.lightMax = _gcClampThr('lightMax', t.lightMax);
          if ('heavyMin' in t) _gcThresholds.heavyMin = _gcClampThr('heavyMin', t.heavyMin);
          if ('coldMax' in t) _gcThresholds.coldMax = _gcClampThr('coldMax', t.coldMax);
        }
      } catch (_) { }
    }
  }
  // Full-view packing-analytics section starts COLLAPSED (audit: the
  // expanded donut + top-categories card pushed the search/list below the
  // fold on open; it's a summary, not the working surface — the toggle
  // persists the user's choice across re-mounts).
  var _gcAnalyticsCollapsed = true;

  // Multi-value label resolver for best-for-temp / best-for-activity.
  // The Add Gear dialog stores MULTI-SELECT values joined with ';' (e.g.
  // 'range8_12;range5_8' — GEAR_MULTI_SEP contract in GearEditDialog), so
  // a bare TEMP_LABELS[value] lookup would miss the whole string. Split on
  // ';', map each token through the dialog's vocabulary, and dedupe so a
  // repeated selection never renders two identical chips. Falls back to the
  // raw token when it isn't in the map (custom activities).
  function _multiLabels(val, map) {
    var out = [];
    if (!val) return out;
    var parts = String(val).split(';').map(function (s) { return s.trim(); }).filter(Boolean);
    // Mirror the dialog's globalJoinGearMultiValue normalization: 'any' is
    // mutually exclusive with concrete values (picking a range clears ANY
    // TEMP), so a legacy/corrupt 'any;range8_12' never renders contradictory
    // chips — drop 'any' whenever concrete tokens exist.
    var hasConcrete = parts.some(function (p) { return p !== 'any'; });
    for (var i = 0; i < parts.length; i++) {
      if (hasConcrete && parts[i] === 'any') continue;
      var label = map[parts[i]] || parts[i];
      if (out.indexOf(label) === -1) out.push(label);
    }
    return out;
  }

  // Temperatures read COLD → HOT (user request 2026-11-23: "order temperatures
  // from cold to hot"). `_multiLabels` keeps the ORDER the item stores, which is
  // whatever the Add Gear dialog happened to write — the hero row for a cap read
  // >20, 18-20, 15-18, 12-15, i.e. backwards from how anyone reads a
  // temperature range. The rank is one list, so a new band added to
  // `TEMP_LABELS` has an obvious place to add its rank beside it.
  //
  // `any` is last on purpose: it renders alone (the multi-value normalizer drops
  // it whenever concrete bands exist), and when it does render it is the widest
  // statement, not the coldest one.
  var TEMP_COLD_TO_HOT = ['range_lt0', 'lt0', 'range0_2', 'range2_5', 'range5_8',
    'range8_12', 'range12_15', 'range15_18', 'range15_18', 'range_gt18', 'gt18', 'any'];

  function _gcTempBadges(val) {
    var out = [];
    if (!val) return out;
    var parts = String(val).split(';').map(function (x) { return x.trim(); }).filter(Boolean);
    // Same normalization `_multiLabels` applies: 'any' is mutually exclusive
    // with concrete bands, so a legacy 'any;range8_12' cannot render both.
    var hasConcrete = parts.some(function (x) { return x !== 'any'; });
    if (hasConcrete) parts = parts.filter(function (x) { return x !== 'any'; });
    var rank = function (k) {
      var i = TEMP_COLD_TO_HOT.indexOf(k);
      return i === -1 ? TEMP_COLD_TO_HOT.length : i;   // unknown token: keep it last
    };
    // STABLE: equal ranks keep the order the item stored.
    var ordered = parts.map(function (k, i) { return { k: k, i: i }; })
      .sort(function (a, b) { return (rank(a.k) - rank(b.k)) || (a.i - b.i); })
      .map(function (x) { return x.k; });
    for (var i = 0; i < ordered.length; i++) {
      var label = _tempLabelFor(ordered[i]) || ordered[i];
      if (out.indexOf(label) === -1) out.push(label);
    }
    return out;
  }

  /* The signature a paint was built from. A resolve that CONFIRMS what is
     already on screen must not churn the panel: the mount fetch repainted the
     whole panel a few milliseconds after it first painted, so a row being
     edited, an open menu, the scroll position — and, reported by the user, a
     DOM change made in devtools — came back as if the panel had been reloaded.
     Fields are the ones the cards/rows render; order is kept because display
     order is data order. */
  function _paintSignature(items) {
    var list = Array.isArray(items) ? items : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i] || {};
      out.push(String(it.id == null ? it.name : it.id) + '|' + (it.weight == null ? '' : it.weight)
        + '|' + (it.bestForActivity == null ? '' : it.bestForActivity)
        + '|' + (it.category == null ? '' : it.category) + '|' + (it.name == null ? '' : it.name)
        // Visual fields are part of the paint: a server resolve can add the
        // photo/emoji while every scalar above is unchanged, and the panel
        // must repaint then rather than keep the generic fallback.
        + '|' + (it.subcategory == null ? '' : (Array.isArray(it.subcategory) ? it.subcategory.join(';') : it.subcategory))
        + '|' + (it.imgUrl || it.imageUrl || it.photoUrl || it.image || it.photo || '')
        + '|' + (it.emoji || it.icon || ''));
    }
    return out.join(';');
  }

  /* ── HTML builder ─────────────────────────────────────────────── */
  function _buildHtml(activityFilter) {
    var groupFilter = activityFilter || 'all';
    // Paint through the delete record, not the raw cache: an owed delete must
    // not be drawn at all (see `_paintableItems`). Every total, chip, group
    // count and the empty state below is derived from this list, so they all
    // agree with the rows that are actually shown.
    // TWO lists, ONE index space. `items` is what may be PAINTED (a delete
    // still owed for a name hides that row), while every click handler
    // resolves `data-idx` against `_readItems()`. Numbering the rows from the
    // filtered list therefore shifted every row AFTER a tombstoned one, so
    // editing or deleting a card acted on the wrong gear (and did so only for
    // closets that had a pending delete — the reason it read as random). The
    // DOM index is the index in the full list; `items` stays the source for
    // counts, chips and groups.
    // `_readItems()` is kept ONLY for the stable global row index: every row's
    // `data-idx` is a position in the UNFILTERED list (the checkbox/edit
    // handlers resolve it against `_readItems()`), so filtering before
    // numbering would shift the index of every row after a hidden one. The
    // painted list itself comes from the ONE paint seam, the same rule the
    // fetch applies — a second call to the filter here would be a second rule
    // that could drift from it.
    var allItems = _readItems();
    var items = _paintableItems();
    var totalItems = items.length;

    // Activity vocabulary, derived from CONTENT (computed once here so both
    // the hero's ⋯ Group by ▸ Activity toggle and the toolbar's filter chips
    // agree on it). Every item counts into actBuckets; untagged items fall
    // into the 'any' pseudo-bucket, which is counted but never offered as a
    // chip (see the chips block below). actSelectable = the activities that
    // at least one item actually carries — i.e. what the chips row shows
    // beyond the default "All Activities" chip, and the condition for
    // offering activity grouping at all.
    var actBuckets = {};
    for (var _ai = 0; _ai < items.length; _ai++) {
      var _toks = _actCanonTokens(items[_ai].bestForActivity);
      if (!_toks.length) _toks = ['any'];
      for (var _at = 0; _at < _toks.length; _at++) {
        actBuckets[_toks[_at]] = (actBuckets[_toks[_at]] || 0) + 1;
      }
    }
    // CANONICAL activity order, not item count (user report: a closet with 37
    // walks and 37 hikes listed Walk before Hiking). The vocabulary's order is
    // GearKit's `ACT_BASE_COLORS` key order — the same order the optimizer's
    // ribbon and the fixture vocabulary use (hiking, walk, running, cycling).
    // Activities the map does not name fall in alphabetically after them, and
    // the 'any' pseudo-bucket stays last.
    var _actRank = {};
    try {
      var _gkActs = (typeof window !== 'undefined' && window.GearKit && window.GearKit.ACT_BASE_COLORS) || null;
      if (_gkActs) {
        var _gkIds = Object.keys(_gkActs);
        for (var _gr = 0; _gr < _gkIds.length; _gr++) _actRank[_gkIds[_gr]] = _gr;
      }
    } catch (_) {}
    var actKeys = Object.keys(actBuckets).sort(function (a, b) {
      if (a === 'any') return 1; if (b === 'any') return -1;
      var ra = _actRank[a], rb = _actRank[b];
      if (ra != null && rb != null) return ra - rb;
      if (ra != null) return -1;
      if (rb != null) return 1;
      return a < b ? -1 : (a > b ? 1 : 0);
    });
    var actSelectable = actKeys.filter(function (k) { return k !== 'any'; });
    // Canonical display order lives in GearKit (Walk/Walking, Hike/Hiking,
    // Cycle/Cycling, Run/Running). Show all canonical activities by default
    // (like Gear Optimizer), even when count is 0, then append any other tagged
    // activities found in content.
    var _kitAct = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;
    var _actChipOrder = (_kitAct && Array.isArray(_kitAct.ACT_DISPLAY_ORDER) && _kitAct.ACT_DISPLAY_ORDER.length)
      ? _kitAct.ACT_DISPLAY_ORDER.slice()
      : ['walk', 'hiking', 'cycling', 'running'];
    var _actOrdered = [];
    for (var _aco = 0; _aco < _actChipOrder.length; _aco++) {
      var _akOrd = _actChipOrder[_aco];
      _actOrdered.push(_akOrd);
      if (!actBuckets[_akOrd]) actBuckets[_akOrd] = 0;
    }
    for (var _acr = 0; _acr < actSelectable.length; _acr++) {
      if (_actOrdered.indexOf(actSelectable[_acr]) === -1) _actOrdered.push(actSelectable[_acr]);
    }
    actSelectable = _actOrdered;

    var packWeight = 0, wornWeight = 0, consumableWeight = 0;
    var categories = {}, categoryWeight = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var w = (typeof it.weight === 'number' && isFinite(it.weight)) ? it.weight : 0;
      // Normalize the category key at aggregation time so legacy 'Water'
      // and canonical 'Hydration' entries merge into one bucket/chip.
      var cat = _catLabel((it.category || 'Other').toString().trim());
      categories[cat] = (categories[cat] || 0) + 1;
      // Top Categories must reflect EVERY item, not just base-weight items:
      // worn (👕) and consumable (⚡) items are real categories too, so their
      // weight contributes to the per-category breakdown as well (user
      // request: a lone worn Clothing item never appeared in the card).
      categoryWeight[cat] = (categoryWeight[cat] || 0) + w;
      var isW = it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1);
      var isC = it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2);
      if (isW) wornWeight += w;
      else if (isC) consumableWeight += w;
      else packWeight += w;
    }    var totalWeight = packWeight + wornWeight + consumableWeight;

    // Gear-insight findings row for the FULL hero. Uses the SAME shared
    // _recoFindingsHtml renderer + _recoCompute engine as the
    // Trip Dialed Recommendations modal, so the hero pills and the modal
    // always show the exact same numbers. Best-effort — skipped when GearKit
    // isn't loaded yet.
    var recoData = null;
    if (items.length && (typeof window === 'undefined' || window.GearKit)) {
      try { recoData = _recoCompute(items, _recoGk()); } catch (_) { recoData = null; }
    }

    // Category chips + list follow the CANONICAL taxonomy order (GearTaxonomy
    // ORDER), not item count (user request: "gc-cat-chips are not in canonical
    // order"). Custom/unknown categories sink after the canonical set, sorted
    // by count so the most-used custom group leads.
    var txOrder = _txOrder();
    var catList = Object.keys(categories).sort(function (a, b) {
      // Canonical taxonomy order, then unknown groups by item count.
      if (txOrder) {
        var ia = txOrder.indexOf(a);
        var ib = txOrder.indexOf(b);
        if (ia === -1 && ib === -1) return categories[b] - categories[a];
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      }
      return categories[b] - categories[a];
    });
    var catByWeight = Object.keys(categoryWeight).sort(function (a, b) { return categoryWeight[b] - categoryWeight[a]; });

    // Library composition, not a pack grade: the closet can hold many items
    // while a trip carries only a subset, so the analytics ring shows how the
    // library's weight is distributed across categories and the center states
    // the inventory total. Carry / worn / UL verdicts would grade a pack the
    // user has not assembled.
    var totalKg = (totalWeight / 1000).toFixed(2);
    var avgItemWeight = totalItems > 0 ? totalWeight / totalItems : 0;
    var categoryRingBg = _categoryRingBg(catByWeight, categoryWeight, totalWeight);

    // The grid + table are grouped per the ⋯ menu's Group by choice (category /
    // subcategory / activity); the default is Activity, which nests category and
    // subcategory inside each activity. _computeGroups handles all three modes;
    // multi-value subcategories/activities appear in each of their groups.

    // ═══════════════════════════════════════════════════════════════
    // CONDENSED VIEW
    // ═══════════════════════════════════════════════════════════════
    var html = '<div class="sheet-condensed gc-v2-condensed">';

    // Hero header (condensed)
    html += '<div class="gc-hero panel-hero-tinted panel-hero-tint--red">'
      + '<div class="gc-hero-ico" aria-hidden="true">'
      + '<img class="gc-hero-ico-img" src="assets/svg/plugins/gear closet.svg" alt="" />'
      + '</div>'
      + '<div class="gc-hero-body">'
      + '<div class="gc-hero-title-row"><div class="gc-hero-title">' + _t('panel.gearCloset.title', 'Gear Closet') + '</div></div>'
      + '<div class="gc-hero-stats">'
      // Headline numbers only — the donut below describes the library's
      // composition, so nothing is repeated across the digest.
      + '<span><span class="gc-stat-ico" aria-hidden="true">' + _gcSvg('svgBox', _GC_SVG_BACKPACK) + '</span> <strong class="gc-hero-accent">' + totalItems + '</strong> ' + _t('panel.gearCloset.items', 'items') + '</span>'
      + '<span><span class="gc-stat-ico" aria-hidden="true">' + _gcSvg('svgScale', _GC_SVG_WEIGHT) + '</span> <strong class="gc-hero-accent">' + _fmtWeight(totalWeight) + '</strong> ' + _t('panel.gearCloset.total', 'total') + '</span>'
      + '</div>'
      + '</div>'
      + '</div>';

    if (totalItems > 0) {
      // Condensed digest: essentials plus a few high-value insights (without the
      // full analytics breakdown: donut, bars, full heaviest list).
      var missingWeightCount = 0;
      var heaviestItem = null;
      for (var csi = 0; csi < items.length; csi++) {
        var csIt = items[csi] || {};
        var csW = (typeof csIt.weight === 'number' && isFinite(csIt.weight) && csIt.weight > 0) ? csIt.weight : 0;
        if (csW <= 0) missingWeightCount++;
        if (!heaviestItem || csW > heaviestItem._w) {
          heaviestItem = { name: (csIt.name || '').toString(), _w: csW, cat: _catLabel((csIt.category || 'Other').toString().trim()) };
        }
      }
      var topCat = catByWeight.length ? catByWeight[0] : (catList.length ? catList[0] : '');
      var topCatCount = topCat ? (categories[topCat] || 0) : 0;
      var topCatWeight = topCat ? (categoryWeight[topCat] || 0) : 0;

      var splitParts = [];
      if (packWeight > 0) splitParts.push(_t('panel.gearCloset.carry', 'Carry') + ' ' + _fmtWeight(packWeight));
      if (wornWeight > 0) splitParts.push(_t('panel.gearCloset.worn', 'Worn') + ' ' + _fmtWeight(wornWeight));
      if (consumableWeight > 0) splitParts.push(_t('panel.gearCloset.consumable', 'consumable') + ' ' + _fmtWeight(consumableWeight));
      if (!splitParts.length) splitParts.push(_t('panel.gearCloset.carry', 'Carry') + ' ' + _fmtWeight(packWeight));

      html += '<div class="gc-cond-summary">'
        + '<div class="gc-cond-summary-row">'
        + '<span class="gc-cond-summary-k"><span class="gc-cond-summary-ico" aria-hidden="true">▥</span>' + _t('panel.gearCloset.categories', 'Categories') + '</span>'
        + '<span class="gc-cond-summary-v">' + catList.length + '</span>'
        + '</div>'
        + '<div class="gc-cond-summary-row">'
        + '<span class="gc-cond-summary-k"><span class="gc-cond-summary-ico" aria-hidden="true">⚖</span>' + _t('panel.gearCloset.avgItem', 'Avg item') + '</span>'
        + '<span class="gc-cond-summary-v">' + _fmtWeight(avgItemWeight) + '</span>'
        + '</div>'
        + '<div class="gc-cond-summary-row">'
        + '<span class="gc-cond-summary-k"><span class="gc-cond-summary-ico" aria-hidden="true">◔</span>' + _t('panel.gearCloset.weightSplit', 'Weight split') + '</span>'
        + '<span class="gc-cond-summary-v">' + _esc(splitParts.join(' · ')) + '</span>'
        + '</div>';
      if (topCat) {
        var topCatMeta = _fmtWeight(topCatWeight) + ' · ' + topCatCount + ' ' + (topCatCount === 1 ? _t('panel.gearCloset.itemSingular', 'item') : _t('panel.gearCloset.items', 'items'));
        html += '<div class="gc-cond-summary-row">'
          // The shared stroke tag, not a bare label emoji (emoji audit: an icon
          // position needs a glyph every platform can draw — a bare U+1F3F7 asks
          // for a TEXT tag no ordinary font carries, so some platforms answer
          // with a boxed hex). The animated emoji stays as the last-resort
          // fallback for a build without UiKit.
          + '<span class="gc-cond-summary-k"><span class="gc-cond-summary-ico" aria-hidden="true">' + ((typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS.svgTag) || '\uD83C\uDFF7\uFE0F') + '</span>' + _t('panel.gearCloset.topCategory', 'Top category') + '</span>'
          + '<span class="gc-cond-summary-v">' + _esc(topCat) + ' <span style="opacity:.75;font-weight:500;">(' + _esc(topCatMeta) + ')</span></span>'
          + '</div>';
      }
      if (heaviestItem && heaviestItem._w > 0) {
        html += '<div class="gc-cond-summary-row">'
          + '<span class="gc-cond-summary-k"><span class="gc-cond-summary-ico" aria-hidden="true">▲</span>' + _t('panel.gearCloset.heaviestItem', 'Heaviest item') + '</span>'
          + '<span class="gc-cond-summary-v">' + _esc(heaviestItem.name || _t('panel.gearCloset.itemSingular', 'Item')) + ' <span style="opacity:.75;font-weight:500;">(' + _esc(_fmtWeight(heaviestItem._w)) + ')</span></span>'
          + '</div>';
      }
      if (missingWeightCount > 0) {
        html += '<div class="gc-cond-summary-row">'
          + '<span class="gc-cond-summary-k"><span class="gc-cond-summary-ico" aria-hidden="true">○</span>' + _t('panel.gearCloset.missingWeight', 'Missing weight') + '</span>'
          + '<span class="gc-cond-summary-v">' + missingWeightCount + ' ' + (missingWeightCount === 1 ? _t('panel.gearCloset.itemSingular', 'item') : _t('panel.gearCloset.items', 'items')) + '</span>'
          + '</div>';
      }
      html += '</div>';

    } else {
      // Condensed empty state — read-only digest: no add/import actions here.
      // The canonical bottom CTA (#gc-open-full) opens the full panel where
      // adding/importing lives.
      html += '<div class="gc-empty">'
        + '<div class="gc-empty-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgBox || '📦') + '</div>'
        + '<strong class="gc-empty-title">' + (_gcLibraryAnswered
          ? _t('panel.gearCloset.emptyTitle', 'Nothing in your Gear Closet yet')
          : _t('panel.gearCloset.loadingTitle', 'Loading your Gear Closet')) + '</strong>'
        + '<p class="gc-empty-desc">' + (_gcLibraryAnswered
          ? _t('panel.gearCloset.emptyDescCondensed', 'Open the full panel to add items, import a CSV, or start with the recommended list.')
          : _t('panel.gearCloset.loadingDesc', 'Please wait while your gear syncs — this usually takes a moment.')) + '</p>'
        + '</div>';
    }

    // Canonical bottom "Open Full" CTA (matches LunarForecastPanel/SavedRoutesPanel
    // panel-open-full-btn pattern) — the only action the condensed digest exposes.
    html += '<button type="button" class="panel-open-full-btn" id="gc-open-full"><span aria-hidden="true">⛶</span> ' + _t('panel.gearCloset.openFull', 'Open Full Gear Closet') + '</button>';

    html += '</div>'; // close sheet-condensed

    // ═══════════════════════════════════════════════════════════════
    // FULL VIEW
    // ═══════════════════════════════════════════════════════════════
    html += '<div class="sheet-full-only gc-v2-full">';

    // Inner scroll region: everything except the shortcuts footer scrolls
    // here, so the footer stays pinned at the bottom of the SCREEN (the
    // full sheet is a flex column filling the panel height).
    html += '<div class="gc-v2-scroll">';

    // Hero banner with embedded stats & toolbar actions (only when closet has items)
    if (totalItems > 0) {
      html += '<div class="gc-hero gc-hero--full panel-hero-tinted panel-hero-tint--red">'
        + '<div class="gc-hero-main">'
        + '<div class="gc-hero-ico" aria-hidden="true">'
        + '<img class="gc-hero-ico-img" src="assets/svg/plugins/gear closet.svg" alt="" />'
        + '</div>'
        + '<div class="gc-hero-body">'
        + '<div class="gc-hero-title-row">'
        + '<div class="gc-hero-title">' + _t('panel.gearCloset.title', 'Gear Closet') + '</div>'
        + '</div>'
        + '<div class="gc-hero-stats">'
        + '<span><span class="gc-stat-ico" aria-hidden="true">' + _gcSvg('svgBox', _GC_SVG_BACKPACK) + '</span> <strong class="gc-hero-accent">' + totalItems + '</strong> ' + _t('panel.gearCloset.items', 'items') + '</span>'
        + '<span><span class="gc-stat-ico" aria-hidden="true">' + _gcSvg('svgScale', _GC_SVG_WEIGHT) + '</span> <strong class="gc-hero-accent">' + _fmtWeight(totalWeight) + '</strong> ' + _t('panel.gearCloset.total', 'total') + '</span>'
        + (recoData
          // ONE summary pill (user request): the four findings pills + the
          // separate shortcut collapsed into a single pill that opens the
          // full Trip Dialed Recommendations modal on click.
          ? '<button type="button" class="gc-hero-reco-btn" title="' + _t('panel.gearCloset.recoBtnTitle', 'Open Trip Dialed Recommendations — coverage, gaps, duplicates &amp; things to sell') + '">' + _recoSummaryPill(recoData.findings || {}) + '</button>'
          : '')
        + '</div>'
        + '</div>'
        + '<div class="gc-hero-actions">'
        // The glyph is a TEXT plus in a span, not the emoji the label carries:
        // an emoji keeps its own colour, so no `color` could ever paint it white
        // (user request 2026-11 — same fix the empty state's Add New Item button
        // already carries). The span is aria-hidden; the label is the name, and
        // the leading emoji is stripped from the translated string so the two
        // locales read the same in the toolbar as in the empty state.
        + '<button type="button" class="btn-can btn-can--primary" id="gc-add-item-full"><span class="gc-btn-plus" aria-hidden="true">＋</span> ' + _t('panel.gearCloset.addItem', '➕ Add Item').replace(/^[➕＋]\s*/, '') + '</button>'
        + '<button type="button" class="btn-can gc-open-optimizer" title="' + _t('panel.gearCloset.optimizerTitle', 'Open the Gear Optimizer') + '">' + _t('panel.gearCloset.optimizer', '⚖️ Optimizer') + '</button>'
        + '<div class="ov-pos">'
        + '<button class="ov-btn gc-ov-trigger" type="button" title="' + _t('panel.gearCloset.ovTitle', 'View, sort &amp; options') + '" aria-label="' + _t('panel.gearCloset.ovTitle', 'View, sort &amp; options') + '" aria-haspopup="true" aria-expanded="false">⋯</button>'
        + '<div class="ov-popover gc-ov-popover" role="menu" hidden>'
        + '<div class="ov-section"><div class="ov-section-label">' + _t('panel.gearCloset.view', 'View') + '</div>'
        + '<div class="ov-row">'
        + '<button class="ov-chk gc-ov-view-card gc-ov-view-visual" role="menuitemradio" aria-checked="' + (_viewMode === 'visual' ? 'true' : 'false') + '"><span class="ov-ico" aria-hidden="true">' + _GC_SVG_CARD + '</span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.card', 'Card')) + '</span></button>'
        + '<button class="ov-chk gc-ov-view-grid" role="menuitemradio" aria-checked="' + (_viewMode === 'grid' ? 'true' : 'false') + '"><span class="ov-ico" aria-hidden="true">' + _GC_SVG_GRID + '</span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.grid', 'Grid')) + '</span></button>'
        + '<button class="ov-chk gc-ov-view-table gc-ov-view-list" role="menuitemradio" aria-checked="' + (_viewMode === 'table' ? 'true' : 'false') + '"><span class="ov-ico" aria-hidden="true">' + _GC_SVG_LIST + '</span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.list', 'List')) + '</span></button>'
        + '</div>'
        + '</div>'
        /* NO SORT SECTION. The menu keeps what has no other home (view, group
           by); the table headers already name every sortable field and show the
           direction with aria-sort + ▲/▼, so a radio list that only re-picked
           the same fields was a second control for one job (user request
           2026-11-26). The stored `td_gc_sort` still applies — a header pick or
           a saved choice from before this change is not lost. */
        + '<div class="ov-section"><div class="ov-section-label">' + _t('panel.gearCloset.groupBy', 'Group by') + '</div>'
        + '<div class="ov-row">'
        + '<button class="ov-chk gc-group-cat" role="menuitemradio" aria-checked="' + (_groupBy === 'category' ? 'true' : 'false') + '"><span class="ov-ico" aria-hidden="true">' + _GC_SVG_FOLDER + '</span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.category', 'Category')) + '</span></button>'
        + '<button class="ov-chk gc-group-subcat" role="menuitemradio" aria-checked="' + (_groupBy === 'subcategory' ? 'true' : 'false') + '"><span class="ov-ico" aria-hidden="true">' + _gcSvg('svgTag', _GC_SVG_FOLDER) + '</span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.subcategory', 'Subcategory')) + '</span></button>'
        + (actSelectable.length ? '<button class="ov-chk gc-group-act" role="menuitemradio" aria-checked="' + (_groupBy === 'activity' ? 'true' : 'false') + '"><span class="ov-ico" aria-hidden="true">' + _gcSvg('svgActivity', _GC_SVG_NAME) + '</span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.activity', 'Activity')) + '</span></button>' : '')
        /* None = one continuous list, no bands (user request 2026-11-26). It is
           always offered: unlike Activity, it depends on nothing in the closet. */
        + '<button class="ov-chk gc-group-none" role="menuitemradio" aria-checked="' + (_groupBy === 'none' ? 'true' : 'false') + '"><span class="ov-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M8 12h8"></path></svg></span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.groupNone', 'None')) + '</span></button>'
        + '</div>'
        + '</div>'
        + '<div class="ov-divider"></div>'
        + '<button class="ov-action gc-ov-reco" role="menuitem" title="' + _t('panel.gearCloset.recoTitle', 'Summary of your closet — coverage, gaps, duplicates &amp; things to sell') + '"><span class="ov-ico" aria-hidden="true">' + _gcSvg('svgChart', _gcSvg('svgTarget','')) + '</span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.reco', 'Trip Dialed Recommendations')) + '</span></button>'
        + '<div class="ov-divider"></div>'
        + '<button class="ov-action gc-ov-import"' + (_importJobBusy() ? ' disabled aria-disabled="true" aria-busy="true" title="' + _esc(_t('panel.gearCloset.waitImportTitle', 'Waiting for the current import to finish')) + '"' : '') + ' role="menuitem"><span class="gc-btn-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgImport || '📥') + '</span> ' + (_importJobBusy() ? _esc(_t('panel.gearCloset.importing', 'Importing…')) : _t('panel.gearCloset.importData', 'Import Data').replace(/^📥\s*/, '')) + '</button>'
        + '<button class="ov-action gc-ov-export" role="menuitem"><span class="ov-ico" aria-hidden="true">' + _gcSvg('svgExport', _gcSvg('svgShare','')) + '</span><span>' + _gcStripLeadEmoji(_t('panel.gearCloset.exportData', 'Export Data')) + '</span></button>' + '</div>'
        + '</div>'
        + '</div>'
        + '</div>'; // close gc-hero-main

      // Analytics integrated into the hero as a collapsible section (user request).
      // The donut describes the LIBRARY (total weight + category shares), never a
      // hypothetical trip pack. Toggle header flips aria-expanded + collapsed class;
      // state lives in _gcAnalyticsCollapsed so a re-mount keeps the choice.
      html += '<button type="button" class="gc-analytics-toggle" id="gc-analytics-toggle" aria-expanded="' + (!_gcAnalyticsCollapsed) + '" aria-controls="gc-analytics-body" title="' + _t('panel.gearCloset.analyticsToggle', 'Expand or collapse the packing analytics') + '">'
        + '<span class="gc-analytics-toggle-title"><span class="gc-analytics-toggle-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 3v18h18"></path><path d="M7 15l3-3 3 2 4-6"></path></svg></span> ' + _t('panel.gearCloset.analytics', 'Analytics').replace(/^📊\s*/, '') + '</span>'
        + '<span class="gc-analytics-toggle-chev" aria-hidden="true">▾</span>'
        + '</button>'
        + '<div class="gc-analytics' + (_gcAnalyticsCollapsed ? ' gc-analytics--collapsed' : '') + '" id="gc-analytics-body">'
        + '<div class="gc-analytics-donut-card" style="--donut-tint:' + _esc(_catColor(catByWeight[0] || 'Other')) + ';">'
        + '<div class="gc-analytics-donut-ring" style="--ring-bg:' + categoryRingBg + ';">'
        + '<div class="gc-analytics-donut-center"><div class="gc-analytics-donut-val">' + totalKg + '</div><div class="gc-analytics-donut-label">kg</div></div>'
        + '</div>'
        + '<div class="gc-analytics-donut-body"><div class="gc-analytics-donut-title">' + totalItems + ' ' + _t('panel.gearCloset.itemsInCloset', 'items in closet') + '</div>'
        // Library facts only — no base/worn split or load verdict, because a
        // trip carries a subset of this closet rather than the whole library.
        + '<div class="gc-analytics-donut-pills">'
        + '<span class="gc-badge gc-badge--cat gc-badge--tint" style="--badge-c:var(--donut-tint)"><span class="gc-badge-ico" aria-hidden="true">' + _gcSvg('svgGrid', _GC_SVG_GRID) + '</span> ' + catList.length + ' ' + _t('panel.gearCloset.categories', 'categories') + '</span>'
        + '<span class="gc-badge gc-badge--cat gc-badge--tint" style="--badge-c:#a78bfa"><span class="gc-badge-ico" aria-hidden="true">' + _gcSvg('svgScale', _GC_SVG_WEIGHT) + '</span> ' + _fmtWeight(avgItemWeight) + ' ' + _t('panel.gearCloset.avgItem', 'avg item') + '</span>'
        + '</div>'
        + '<div class="gc-analytics-donut-legend" aria-label="' + _esc(_t('panel.gearCloset.topCategories', '📊 Top Categories').replace(/^📊\s*/, '')) + '">'
        + (function () {
            var legend = '';
            var maxLegend = Math.min(catByWeight.length, 5);
            for (var li = 0; li < maxLegend; li++) {
              var lc = catByWeight[li];
              var lColor = _catColor(lc);
              legend += '<span class="gc-analytics-donut-legend-item" style="--legend-c:' + _esc(lColor) + '" title="' + _esc(_catLabel(lc)) + '">'
                + '<span class="gc-analytics-donut-legend-ico" aria-hidden="true">' + _catIcon(lc) + '</span>'
                + '<span class="gc-analytics-donut-legend-lbl">' + _esc(_catLabel(lc)) + '</span>'
                + '</span>';
            }
            return legend;
          })()
        + '</div>'
        + '</div>'
        + '</div>'
        + '<div class="gc-analytics-card">'
        + '<div class="gc-analytics-hdr">' + _t('panel.gearCloset.topCategories', '📊 Top Categories') + '</div>';
      var maxCW2 = categoryWeight[catByWeight[0]] || 1;
      for (var j2 = 0; j2 < Math.min(catByWeight.length, 4); j2++) {
        var c2 = catByWeight[j2];
        var pct2 = Math.round((categoryWeight[c2] / maxCW2) * 100);
        html += '<div class="gc-analytics-bar-row">'
          + '<span class="gc-analytics-bar-label">' + _catIcon(c2) + ' ' + _esc(_catLabel(c2)) + '</span>'
          + '<div class="gc-analytics-bar-track"><div class="gc-analytics-bar-fill" style="--bar-c:' + _catColor(c2) + ';width:' + pct2 + '%"></div></div>'
          + '<span class="gc-analytics-bar-val">' + _fmtWeight(categoryWeight[c2]) + '</span></div>';
      }
      html += '</div></div>'
        + '</div>'; // close hero

      // Activity filter chips — DYNAMIC BY CONTENT, MERGED into the toolbar
      // ribbon (user request: match the Gear Optimizer's gop-act-row, one
      // toolbar instead of a third stacked row). The chips row renders iff
      // the closet carries at least one tagged activity (actSelectable,
      // computed at the top of _buildHtml) — the activities-customization
      // plugin no longer gates it. Each chip carries the raw activity token;
      // cards/rows carry the joined bestForActivity tokens in data-activity
      // for multi-match.
      var actChipsHtml = '';
      if (actSelectable.length) {
        // "Any Activity" is NOT offered as a filter chip. It is the pseudo-
        // bucket for items carrying no activity tag at all, not an activity
        // the user picks, and "All Activities" already reaches those items
        // (user request: hide it).
        //
        // It was also a filter that could not work. No card carries that
        // token: `_actDataAttr` returns the joined `bestForActivity` tokens,
        // which is EMPTY for an untagged item, and the 'any' fallback at the
        // top of _buildHtml exists only to COUNT the bucket for this chip.
        // So selecting the chip matched nothing (`(';' + '' + ';')` never
        // contains ';any;') and the list went empty behind a chip labelled
        // with a non-zero count. Those items are reachable through "All
        // Activities", so withdrawing the chip removes no capability.
        //
        // No invisible filter can be left behind either: `_snapshotFilters`
        // reads the token off the LIVE `.gc-chip.active[data-activity]`, and
        // the activity filter is never persisted, so a token with no chip
        // can never be re-applied.
        // Each activity chip carries its OWN hue (--act-c from GearKit's
        // ACT_BASE_COLORS) so the border + bottom bar are activity-colored,
        // not one shared accent. "All Activities" stays green.
        actChipsHtml = '<div class="gc-chips gc-chips--activity" id="gc-act-chips">'
          + '<button type="button" class="gc-chip active" data-activity="all" style="--act-c:#10b981">' + _t('panel.gearCloset.allActivities', 'All Activities') + ' <span class="gc-chip-cnt">' + totalItems + '</span></button>';
        for (var _ak = 0; _ak < actSelectable.length; _ak++) {
          var _akTok = actSelectable[_ak];
          var _akCol = _actColorFor(_akTok);
          var _akStyle = _akCol ? ' style="--act-c:' + _esc(_akCol) + '"' : '';
          actChipsHtml += '<button type="button" class="gc-chip" data-activity="' + _esc(_akTok) + '"' + _akStyle + '>' + _esc(_actLabelFor(_akTok)) + ' <span class="gc-chip-cnt">' + actBuckets[_akTok] + '</span></button>';
        }
        actChipsHtml += '</div>';
      }

      // Browse ribbon — ONE row with the optimizer's exact order/metrics:
      // Activity chips · search · ⚡ Quick Filters. The two stacked
      // rows this replaced pushed the activity chips below the search and had
      // no quick filters at all.
      html += '<div class="gc-browse-controls">'
        + '<div class="gc-browse-row">';
      if (actChipsHtml) {
        html += actChipsHtml;
      }
      html += '<div class="gc-search-wrap">'
        + '<span class="gc-search-ico" aria-hidden="true">🔍</span>'
        + '<input class="search-input-canonical" type="text" id="gc-panel-search" placeholder="' + _t('panel.gearCloset.searchPlaceholder', 'Search gear by name, brand, category, or tags…') + '" aria-label="' + _t('panel.gearCloset.searchAria', 'Search gear by name, brand, category, or tags') + '" />'
        + '<button type="button" class="gc-search-clear" id="gc-search-clear" aria-label="' + _t('panel.gearCloset.clearSearch', 'Clear search') + '" hidden>✕</button>'
        + '</div>'
        + '<div class="gc-filter-wrap" id="gc-filter-wrap">'
        + '<button type="button" class="gc-filter-pill" id="gc-filter-pill" aria-haspopup="true" aria-expanded="false" title="' + _t('panel.gearCloset.quickFilters', 'Quick filters') + '" aria-label="' + _t('panel.gearCloset.quickFilters', 'Quick filters') + '"><span class="gc-filter-ico" aria-hidden="true">' + _GC_SVG_BOLT + '</span><span>' + _t('panel.gearCloset.filters', 'Filters') + '</span>'
        + '<span class="gc-filter-badge" id="gc-filter-badge"'
        + (_gcFilterCount() > 0 ? '>' : ' hidden>')
        + _gcFilterCount() + '</span></button>'
        + '<div class="gc-filter-menu" id="gc-filter-menu" role="group" aria-label="' + _t('panel.gearCloset.quickFilters', 'Quick filters') + '" hidden>'
        + _gcFilterItemHtml('lightweight', _GC_SVG_FEATHER, _t('panel.gearCloset.filterLightweight', 'Lightweight'), '≤', 'lightMax', _t('panel.gearFilters.grams', 'g'))
        + _gcFilterItemHtml('heavy', _gcSvg('svgScale', _GC_SVG_WEIGHT), _t('panel.gearCloset.filterHeavy', 'Heavy'), '>', 'heavyMin', _t('panel.gearFilters.grams', 'g'))
        + _gcFilterItemHtml('cold', _GC_SVG_SNOW, _t('panel.gearCloset.filterCold', 'Cold-rated'), '≤', 'coldMax', _t('panel.gearFilters.celsius', '°C'))
        + _gcFilterItemHtml('weightless', _gcSvg('svgScale', '⚖️'), _t('panel.gearCloset.filterNoWeight', 'No weight'))
        + _gcFilterItemHtml('noPhoto', _gcSvg('svgCamera', '📷'), _t('panel.gearCloset.filterNoPhoto', 'No photo'))
        + '<div class="gc-filter-sep" aria-hidden="true"></div>'
        + '<div class="gc-filter-class" role="group" aria-label="' + _t('panel.gearCloset.weightClass', 'Weight class') + '">'
        +   '<div class="gc-filter-class-label">' + _t('panel.gearCloset.weightClass', 'Weight class') + '</div>'
        +   '<div class="gc-filter-class-opts">'
        +     _gcClassFilterBtn('carry', _gcSvg('svgBox', _GC_SVG_BACKPACK), _t('panel.gearCloset.carry', 'Carry'))
        +     _gcClassFilterBtn('worn', _GC_SVG_SHIRT, _t('panel.gearCloset.worn', 'Worn'))
        +     _gcClassFilterBtn('consumable', _GC_SVG_BOLT, _t('panel.gearCloset.filterConsumable', 'Consumable'))
        +   '</div>'
        + '</div>'
        + '</div>'
        + '</div>'
        + '</div>'
        // Active pill-driven findings filter (hero/modal pill click) — rendered
        // by _recoApplyFindFilter with a ✕ Clear affordance; hidden by default.
        + '<div class="gc-find-filter-bar" id="gc-find-filter-bar" hidden></div>'
        + '</div>';

      // Category chips — single-line scrolling rail mirroring the optimizer's
      // gop-cat-rail: per-category tint (--cat-c), count pill + total weight
      // per category, horizontal scroll instead of wrapping rows.
      if (catList.length) {
        // Two-line rail pills (user request): icon + label + count on the
        // first line, total weight centered underneath — mirrors the
        // optimizer's gop-cat-tab (gop-nm on top, gop-cnt · gop-cat-wt meta
        // below). The All Items pill shows the closet total weight.
        html += '<div class="gc-chips" id="gc-cat-chips">'
          + '<button type="button" class="gc-chip gc-chip--rail active" data-cat="all" style="--cat-c:#38bdf8">'
          + '<span class="gc-chip-top">' + _t('panel.gearCloset.allItems', 'All Items') + ' <span class="gc-chip-cnt">' + totalItems + '</span></span>'
          + '<span class="gc-chip-wt">' + _fmtWeight(totalWeight) + '</span>'
          + '</button>';
        for (var k = 0; k < catList.length; k++) {
          var cn = catList[k];
          html += '<button type="button" class="gc-chip gc-chip--rail" data-cat="' + _esc(cn) + '" style="--cat-c:' + _catColor(cn) + '">'
            + '<span class="gc-chip-top">' + _catIcon(cn) + ' ' + _esc(_chipLabel(cn)) + ' <span class="gc-chip-cnt">' + categories[cn] + '</span></span>'
            + '<span class="gc-chip-wt">' + _fmtWeight(categoryWeight[cn] || 0) + '</span>'
            + '</button>';
        }
        html += '</div>';
      }

      // Grid + table + visual carousels are grouped by the active _groupBy
      // mode (category by default; subcategory or activity when chosen in the
      // overflow "Group by" control). Cards/rows keep their global data-idx so
      // select/Edit/detail handlers work unchanged.

      // Grid cards (hidden by default when Card view is active) — grouped by
      // the active _groupBy mode (category / subcategory / activity).
      html += '<div id="gc-view-grid" class="gc-grid" style="display:none;">';
      var _gridGroups = _computeGroups(items, _groupBy, groupFilter);
      // One BLOCK per leaf group (user request: a group's cards must read as
      // their own block, not a run of loose cards between two headers). The
      // header stays a direct child of the grid — collapse and the header sync
      // walk the grid's children — and the cards sit in a `.gc-group-cards`
      // block right after it. Grid placement puts the header on its own row and
      // the block on the next, so a block can never straddle another group's
      // header; the block is what receives the fold class when the group folds.
      var _gridBlockOpen = false;
      _walkGroups(_gridGroups, 1,
        function (grp, depth, path) {
          if (_gridBlockOpen) { html += '</div>'; _gridBlockOpen = false; }
          // Group by ▸ None: one flat pseudo-group, so there is no band to paint.
          if (!grp.flat) html += _groupHdrHtml(grp, depth, path);
        },
        function (grp, item) {
          if (!_gridBlockOpen) { html += '<div class="gc-group-cards">'; _gridBlockOpen = true; }
          html += _gcCardHtml(item, allItems.indexOf(item));
        });
      if (_gridBlockOpen) html += '</div>';
      html += _gcNoResultsHtml('gc-grid-empty');
      html += '</div>';

      // Table view (hidden by default). Overflow/display live in CSS so the
      // container can carry the card background + rounded corners.
      html += '<div id="gc-view-table">'
        + '<table class="gc-table"><thead><tr>'
        + '<th><input type="checkbox" id="gc-select-all" class="gc-item-checkbox" title="' + _t('panel.gearCloset.selectAll', 'Select all') + '" /></th>'
        + _thCol({ sort: 'name', icon: 'svgBox', key: 'panel.gearCloset.colItem', label: 'Item / Model' })
        + _thCol({ sort: 'notes', icon: 'svgNote', key: 'panel.gearCloset.colNotes', label: 'Notes' })
        + _thCol({ sort: 'brand', icon: 'svgTag', key: 'panel.gearCloset.colBrand', label: 'Brand' })
        + (((_groupBy === 'category') || (_groupBy === 'subcategory') || (_groupBy === 'activity')) ? '' : _thCol({ sort: 'cat', icon: 'svgLayers', key: 'panel.gearCloset.colCategory', label: 'Category' }))
        + _thCol({ sort: 'weight', icon: 'svgScale', key: 'panel.gearCloset.colWeight', label: 'Weight' })
        + _thCol({ sort: 'temp', icon: 'svgThermometer', title: _t('panel.gearCloset.bestForTemp', 'Best for temperature'), key: 'panel.gearCloset.colTemp', label: 'Temp' })
        /* EVERY column header sorts, Link included (user request 2026-11-26:
           "allow me to sort by any header"). Link sorts by PRESENCE: a row with
           a product URL carries `data-link="1"`, one without `0`, so the click
           gathers the linked items at one end instead of ordering by a URL
           nobody reads. */
        + _thCol({ sort: 'link', icon: 'svgLink', title: _t('panel.gearCloset.productLink', 'Product link'), key: 'panel.gearCloset.colLink', label: 'Link' })
        + '<th></th>'
        + '</tr></thead><tbody>';
      var _tableGroups = _computeGroups(items, _groupBy, groupFilter);
      // GROUPING ALWAYS WINS in the table (user report 2026-11-26: "group by is
      // not working, I don't see the group headers when I select the category
      // group by"). A saved COLUMN sort used to render the table FLAT, so every
      // group header vanished while the Group by control still showed a choice
      // — the panel looked broken until the sort was cleared. The column sort
      // now orders the rows INSIDE each group (`_computeGroups` →
      // `_sortGroupItems`): the header bands stay, and the visible order is
      // still the one the user picked (A→Z, or Z→A on a re-click).
      _walkGroups(_tableGroups, 1,
        function (grp, depth, path) {
          // Group by ▸ None: no band row, just its rows.
          if (grp.flat) return;
          // The depth lives on the ROW (the header-sync walks rows) and on the
          // CELL (the depth styling hangs off it). The path is the tree address
          // the collapse state and the indent rail key off.
          html += '<tr class="gc-group-row' + (_isGroupCollapsed(path) ? ' gc-group-collapsed' : '') + '"'
            + ' data-group="' + _esc(grp.key) + '" data-gc-depth="' + depth + '" data-gc-path="' + _esc(path) + '"'
            + (grp.tint ? ' style="--gc-group-tint:' + _esc(grp.tint) + '"' : '') + '>'
            // The group's own select-all control. It is a real table cell in
            // the checkbox column (the item rows' first cell), so the band's
            // label starts where every other row's content starts. Hover-revealed
            // by CSS like an item checkbox; the fold target ignores inputs, so
            // ticking it never collapses the group.
            + '<td class="gc-group-row-cb"><input type="checkbox" class="gc-item-checkbox gc-group-checkbox" data-gc-group-check="1" title="' + _esc(_t('panel.gearCloset.selectGroup', 'Select group')) + '" aria-label="' + _esc(_t('panel.gearCloset.selectGroupAria', 'Select all items in {group}').replace('{group}', grp.label)) + '" /></td>'
            + '<td colspan="' + (((_groupBy === 'category') || (_groupBy === 'subcategory') || (_groupBy === 'activity')) ? '7' : '8') + '" class="gc-group-hdr-cell" data-gc-depth="' + depth + '">'
            // The cell's contents are ONE inline-flex row, so the label, the
            // count pill and the 20px "+" share a centre line instead of
            // straddling the text baseline (user request). The td itself stays
            // display:table-cell (a flex td loses its colspan box).
            + '<span class="gc-group-hdr-in">'
            + grp.iconHtml + ' ' + _esc(grp.label)
            + '<span class="gc-group-count">' + grp.items.length + '</span>'
            + _groupAddHtml(grp, _groupAddOpts(grp, depth))
            + _groupToggleHtml(path) + '</span></td></tr>';
        },
        // Activity groups in the nested walk carry subgroups rather than their
        // own items array; guard before reading a length off it.
        function (grp, item) { html += _gcTableRowHtml(item, allItems.indexOf(item), grp.label, !!(grp.items && grp.items.length <= 4)); });
      html += '</tbody></table>' + _gcNoResultsHtml('gc-table-empty') + '</div>';

      // Card view (formerly Visual view; photo-first browse — default view).
      // Contains a grid (scan everything) and per-category carousels. The
      // GRID respects the active group-by mode like the grid/table views
      // (user report: "Card view and grouped by category don't work well
      // together") — .gc-group-hdr headers carry the canonical tint, and
      // _syncGroupHeaders keeps empty groups hidden under filters.
      html += '<div id="gc-view-visual" class="gc-visual">'
        + '<div id="gc-visual-grid-sect">'
        + '<div class="vis-grid">';
      var _visGroups = _computeGroups(items, _groupBy, groupFilter);
      _walkGroups(_visGroups, 1,
        function (grp, depth, path) { if (!grp.flat) html += _groupHdrHtml(grp, depth, path); },
        function (grp, item) { html += _visCardHtml(item, allItems.indexOf(item)); });
      html += _gcNoResultsHtml('gc-visual-empty')
        + '</div></div>'
        + '<div id="gc-visual-carousel-sect" hidden>';
      // One carousel track per LEAF group, under the SAME tree the scan grid
      // walks: a level that has children (an Activity, then a Category) is a
      // heading, and only the leaves own a track. Reading the top-level list
      // here made Activity grouping paint one long track per activity with the
      // category/subcategory hierarchy erased.
      var cv = 0;
      _walkGroups(_visGroups, 1,
        function (grp, depth, path) {
          var lbl = grp.label;
          var tint = grp.tint ? ' style="--gc-group-tint:' + _esc(grp.tint) + '"' : '';
          if (grp.subgroups && grp.subgroups.length) {
            html += '<div class="vis-carousel-subhead" data-gc-car-depth="' + depth + '" data-gc-car-path="' + _esc(path) + '"' + tint + '>'
              + grp.iconHtml + ' ' + lbl
              + '<span class="vis-section-count">' + grp.items.length + '</span>'
              + '</div>';
            return;
          }
          var cvHtml = '';
          for (var cvj = 0; cvj < grp.items.length; cvj++) {
            cvHtml += _visCardHtml(grp.items[cvj], allItems.indexOf(grp.items[cvj]));
          }
          var idx = cv++;
          // The tint travels to the SECTION too, not just the label: the
          // carousel header paints its marker from --gc-group-tint, so the
          // card view's leaf bands match the grid/table headers.
          // Group by ▸ None keeps the single track but paints no band above it
          // (there is no group to name and no "+" to file into).
          html += '<div class="vis-carousel-section" data-gc-car-depth="' + depth + '" data-gc-car-path="' + _esc(path) + '"' + tint + '>'
            + (grp.flat ? ''
              : '<div class="vis-section">' + grp.iconHtml + ' ' + _esc(lbl)
              + '<span class="vis-section-count">' + grp.items.length + '</span>'
              + _groupAddHtml(grp, _groupAddOpts(grp, depth)) + '</div>')
            + '<div class="carousel-wrap">'
            + '<button type="button" class="carousel-arrow carousel-arrow--prev" data-car-track="' + idx + '" aria-label="' + _t('panel.gearCloset.prevItems', 'Previous') + ' ' + _esc(lbl) + ' ' + _t('panel.gearCloset.items', 'items') + '">‹</button>'
            + '<div class="carousel-track" id="gc-car-track-' + idx + '">' + cvHtml + '</div>'
            + '<button type="button" class="carousel-arrow carousel-arrow--next" data-car-track="' + idx + '" aria-label="' + _t('panel.gearCloset.nextItems', 'Next') + ' ' + _esc(lbl) + ' ' + _t('panel.gearCloset.items', 'items') + '">›</button>'
            + '</div></div>';
        },
        function () { /* leaves own their track; items render above */ });
      html += '</div></div>';

    } else {
      // Empty full view
      var _gcIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
      // A BACKGROUND IMPORT IS RUNNING. The empty state is the right place to
      // say so — it is what the user is looking at — and it must NOT offer the
      // import buttons again (a second batch would race the first). The live
      // numbers come from the job's own record and from the shared pill, not
      // from a second spinner invented here.
      var _job = _readImportJob();
      // `pending`/`queued` are the same wait to the user as `running`: a batch
      // is on its way, so the import buttons must not come back.
      var _jobBusy = _importJobBusy();
      if (_jobBusy) {
        var _jobPct = Math.max(0, Math.min(100, Math.round(Number(_job.percent) || 0)));
        html += '<div class="gc-empty" role="status" aria-live="polite">'
          + '<div class="gc-empty-ico" aria-hidden="true">' + (_gcIcons.svgImport || '📥') + '</div>'
          + '<strong class="gc-empty-title">' + _t('panel.gearCloset.buildingTitle', 'Building your Gear Closet') + '</strong>'
          + '<p class="gc-empty-desc" id="gc-import-progress-step">' + _esc(_job.step || _t('panel.gearCloset.buildingStep', 'Importing starter gear…')) + '</p>'
          + '<div class="gc-import-progress" id="gc-import-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + _jobPct + '" style="height:6px;border-radius:999px;background:rgba(148,163,184,0.18);overflow:hidden;max-width:320px;margin:2px auto 6px;">'
          + '<div class="gc-import-progress-fill" id="gc-import-progress-fill" style="height:100%;width:' + _jobPct + '%;border-radius:999px;background:linear-gradient(90deg,#06b6d4,#3b82f6);transition:width .25s ease;"></div>'
          + '</div>'
          + '<p class="gc-empty-desc" style="margin:0; text-align:center;"><span id="gc-import-progress-pct">' + _jobPct + '%</span> · '
          + _esc(_t('panel.gearCloset.buildingDesc', 'You can keep using the app — this finishes in the background.')) + '</p>'
          + '</div>';
      } else if (!_gcLibraryAnswered) {
      // NO ANSWER YET — say so instead of claiming the closet is empty.
      html += '<div class="gc-empty" role="status" aria-live="polite">'
        + '<div class="gc-empty-ico" aria-hidden="true">' + (_gcIcons.svgImport || '📥') + '</div>'
        + '<strong class="gc-empty-title">' + _t('panel.gearCloset.loadingTitle', 'Loading your Gear Closet') + '</strong>'
        + '<p class="gc-empty-desc">' + _t('panel.gearCloset.loadingDesc', 'Please wait while your gear syncs — this usually takes a moment.') + '</p>'
        + '<div class="gc-loading-bar" aria-hidden="true"><span></span></div>'
        + '</div>';
      } else {
      html += '<div class="gc-empty">'
        + '<div class="gc-empty-ico" aria-hidden="true">' + (_gcIcons.svgBox || '📦') + '</div>'
        + '<strong class="gc-empty-title">' + _t('panel.gearCloset.emptyTitle', 'Nothing in your Gear Closet yet') + '</strong>'
        + '<p class="gc-empty-desc">' + _t('panel.gearCloset.emptyDescFull', 'Add your first item, import a CSV file, or start with the recommended list. You can edit or remove anything later.') + '</p>'
        + '<div class="gc-empty-actions">'
        // The glyph is a TEXT plus in a span, not the emoji ➕ the label carries:
        // an emoji keeps its own colour, so the button could never paint it white
        // (user request). The span is `aria-hidden` — the label is the name.
        // Primary action keeps its own line above the two secondary choices so
        // the starting point reads clearly instead of three equal buttons.
        + '<button type="button" class="btn-can btn-can--primary gc-empty-add"><span class="gc-empty-add-ico" aria-hidden="true">' + (_gcIcons.svgPlus || '＋') + '</span> ' + _t('panel.gearCloset.addNewItem', 'Add an item').replace(/^➕\s*/, '') + '</button>'
        + '<div class="gc-empty-actions-row">'
        + '<button type="button" class="btn-can gc-ov-import"' + (_importJobBusy() ? ' disabled aria-disabled="true" aria-busy="true"' : '') + '><span class="gc-btn-ico" aria-hidden="true">' + (_gcIcons.svgImport || '📥') + '</span> ' + (_importJobBusy() ? _esc(_t('panel.gearCloset.importing', 'Importing…')) : _t('panel.gearCloset.importData', 'Import Data').replace(/^📥\s*/, '')) + '</button>'
        // EMPTY state offers the DEFAULTS, not the Optimizer (user request: "here
        // instead of Optimizer we could show the load default recommended
        // data"). An Optimizer over zero items has nothing to weigh, while the
        // starter catalog is exactly what an empty closet is missing. The
        // ⚖️ switch keeps its home in the hero above, where items exist and the
        // comparison means something.
        + '<button type="button" class="btn-can gc-empty-defaults"' + (_importJobBusy() ? ' disabled aria-disabled="true" aria-busy="true"' : '') + ' title="' + _esc(_importJobBusy() ? _t('panel.gearCloset.waitImportTitle', 'Waiting for the current import to finish') : _t('panel.gearCloset.loadDefaultsTitle', 'Load the default gear list into your closet')) + '"><span class="gc-btn-ico" aria-hidden="true">' + (_gcIcons.svgSparkle || '🧰') + '</span> ' + (_importJobBusy() ? _esc(_t('panel.gearCloset.importing', 'Importing…')) : _t('panel.gearCloset.loadDefaults', 'Use the recommended list').replace(/^🧰\s*/, '')) + '</button>'
        + '</div>'
        + '</div></div>';
      }
    }

    html += '</div>'; // close gc-v2-scroll (content scrolls above the footer)

    // Bulk selection bar — PINNED to the panel bottom (user request: "pin this
    // bar at the bottom of the panel"). It is rendered OUTSIDE the scrolling
    // container, between it and the shortcuts footer, so the full sheet's flex
    // column keeps it on screen while the rows scroll under it. The handlers
    // query it by id, so moving it out of the scroll content changes nothing
    // about the selection contract. Hidden until something is selected.
    if (items.length) {
      html += '<div class="gc-bulk-bar" id="gc-bulk-bar" hidden>'
        + '<label class="gc-bulk-select-all-lbl"><input type="checkbox" id="gc-bulk-select-all" /> <span id="gc-bulk-select-all-lbl">' + _t('panel.gearCloset.selectAll', 'Select all') + '</span></label>'
        + '<span class="gc-bulk-bar-divider">·</span>'
        + '<span class="bulk-count" id="gc-bulk-count">0</span> ' + _t('panel.gearCloset.selected', 'selected')
        + '<span class="bulk-wt" id="gc-bulk-wt"></span>'
        + '<button type="button" class="btn-can gc-bulk-delete">' + _t('panel.gearCloset.delete', '🗑️ Delete') + '</button>'
        + '<button type="button" class="btn-can gc-bulk-export">' + _t('panel.gearCloset.exportSelected', '📤 Export Selected') + '</button>'
        + '</div>';
    }

    // Keyboard shortcuts — pinned footer bar. The full sheet is a flex
    // column, so this sits at the flex end: always visible at the bottom
    // of the screen while the grid/table scrolls in gc-v2-scroll above.
    // DESKTOP-ONLY (user request): browsers have no kbd footer; the
    // shortcuts themselves are gated the same way in _bindDocumentListeners.
    if (totalItems > 0 && _isDesktop()) {
      html += '<div class="gc-kbd-footer">'
        + '<span class="gc-kbd-footer-hdr">' + _t('panel.gearCloset.shortcuts', '⌨️ Shortcuts') + '</span>'
        + '<div class="kbd-item"><span class="kbd-key">⌘</span> K ' + _t('panel.gearCloset.kbdSearch', 'Search') + '</div>'
        + '<div class="kbd-item"><span class="kbd-key">⌘</span> N ' + _t('panel.gearCloset.kbdNewItem', 'New Item') + '</div>'
        + '<div class="kbd-item"><span class="kbd-key">⌫</span> ' + _t('panel.gearCloset.kbdDelete', 'Delete') + '</div>'
        + '<div class="kbd-item"><span class="kbd-key">⏎</span> ' + _t('panel.gearCloset.kbdDetails', 'Details') + '</div>'
        + '<div class="kbd-item"><span class="kbd-key">G</span>/<span class="kbd-key">T</span>/<span class="kbd-key">V</span> ' + _t('panel.gearCloset.kbdViews', 'Grid/List/Visual') + '</div>'
        + '<div class="kbd-item"><span class="kbd-key">Esc</span> ' + _t('panel.gearCloset.kbdClose', 'Close') + '</div>'
        + '</div>';
    }

    html += '</div>'; // close sheet-full-only
    return html;
  }

  // After a successful add the panel must re-fetch — slotEl._gearFetched
  // guards mount()'s server call, so without resetting it the newly added
  // item would never appear (the dialog only refreshes AllGearManager).
  // Shared by every add entry point (toolbar button, keyboard shortcut,
  // detail-panel fallback) so no path leaves the panel stale.
  // ═════════════════════════════════════════════════════════════════
  // Background gear import — the shared progress pill, not a modal bar
  // ═════════════════════════════════════════════════════════════════
  //
  // The starter import used to run inside the import dialog's own progress
  // bar: the user watched a bar while ~85 server writes landed, with the app
  // unusable behind the overlay (user report 2026-11-13: "we need to do it in
  // bg instead of blocking the ui"). It is now a JOB:
  //
  //   · the dialog starts it and closes, so the batch outlives the modal;
  //   · progress reports through `window.DiscoveryPanel.showBackgroundProgress`
  //     — the SAME pill discovery's nearby scan ships, so background work looks
  //     like one thing in this app instead of N spinners;
  //   · the state is persisted (`td_gear_import_job`, app-owned UI state, no
  //     user data) so THIS panel's empty state can explain the wait after a
  //     re-mount instead of offering the import buttons again mid-flight;
  //   · finishing refreshes the closet through `_refreshAfterAdd`, the same
  //     seam every other add path uses.
  var GEAR_IMPORT_JOB_KEY = 'td_gear_import_job';

  // Has the library ever ANSWERED? An unanswered closet is not an empty one:
  // the first paint and every re-read after an import land here with no rows
  // yet, and painting "Your Gear Closet is empty" plus the import buttons at
  // that moment told the user their data was gone while the sync was still in
  // flight (and invited a second import on top of the first). Cleared whenever
  // a re-read is started, set whenever an answer arrives.
  var _gcLibraryAnswered = false;

  function _readImportJob() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(GEAR_IMPORT_JOB_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (_) { return null; }
  }

  /** Is a batch on its way? pending/queued are the same wait to the user. */
  function _importJobBusy() {
    var s = _readImportJob();
    return !!(s && (s.state === 'running' || s.state === 'pending' || s.state === 'queued'));
  }

  function _writeImportJob(state) {
    try {
      if (!window.localStorage) return;
      if (state) window.localStorage.setItem(GEAR_IMPORT_JOB_KEY, JSON.stringify(state));
      else window.localStorage.removeItem(GEAR_IMPORT_JOB_KEY);
    } catch (_) { /* storage blocked — the job still runs, unremembered */ }
  }

  /** Paint the INLINE progress the empty state shows (no re-mount per item). */
  function _paintImportJobDom(state) {
    if (typeof document === 'undefined' || !state) return;
    try {
      var pct = Math.max(0, Math.min(100, Math.round(Number(state.percent) || 0)));
      var fill = document.getElementById('gc-import-progress-fill');
      if (fill) fill.style.width = pct + '%';
      var bar = document.getElementById('gc-import-progress');
      if (bar) bar.setAttribute('aria-valuenow', String(pct));
      var step = document.getElementById('gc-import-progress-step');
      if (step && state.step) step.textContent = String(state.step);
      var pctEl = document.getElementById('gc-import-progress-pct');
      if (pctEl) pctEl.textContent = pct + '%';
    } catch (_) { /* the pill still carries it */ }
  }

  function _setCtaLabel(btn, text) {
    if (!btn) return;
    var last = btn.lastChild;
    if (last && last.nodeType === 3) last.nodeValue = ' ' + text;
    else if (typeof btn.textContent === 'string') btn.textContent = ' ' + text;
  }

  /** Flip the import/defaults CTAs into (or out of) their waiting state.
   *  Called on every progress report, on finish/fail, and after mount so a
   *  stale painted button can never invite a second batch. */
  function _syncImportCtas(busy) {
    var slot = (window.GearClosetPanel && window.GearClosetPanel._slotEl) || null;
    if (!slot || typeof slot.querySelectorAll !== 'function') return;
    if (typeof busy !== 'boolean') busy = _importJobBusy();
    var imps = slot.querySelectorAll('.gc-ov-import');
    for (var i = 0; i < imps.length; i++) {
      var b = imps[i];
      if (busy) b.setAttribute('disabled', '');
      else b.removeAttribute('disabled');
      b.disabled = busy;
      b.setAttribute('aria-disabled', busy ? 'true' : 'false');
      b.setAttribute('aria-busy', busy ? 'true' : 'false');
      if (busy) b.classList.add('gc-import-wait');
      else b.classList.remove('gc-import-wait');
      b.title = busy ? _t('panel.gearCloset.waitImportTitle', 'Waiting for the current import to finish') : '';
      _setCtaLabel(b, busy ? _t('panel.gearCloset.importing', 'Importing…') : _t('panel.gearCloset.importData', 'Import Data').replace(/^📥\s*/, ''));
    }
    var defs = slot.querySelectorAll('.gc-empty-defaults');
    for (var d = 0; d < defs.length; d++) {
      var bd = defs[d];
      if (busy) bd.setAttribute('disabled', '');
      else bd.removeAttribute('disabled');
      bd.disabled = busy;
      bd.setAttribute('aria-disabled', busy ? 'true' : 'false');
      bd.title = busy ? _t('panel.gearCloset.waitImportTitle', 'Waiting for the current import to finish') : _t('panel.gearCloset.loadDefaultsTitle', 'Load the default gear list into your closet');
      _setCtaLabel(bd, busy ? _t('panel.gearCloset.importing', 'Importing…') : _t('panel.gearCloset.loadDefaults', 'Use the recommended list').replace(/^🧰\s*/, ''));
    }
  }

  /** Repaint ONLY when the import's busy state flips and the closet is showing
   *  the real empty state. The empty card is a render-time branch, so a job
   *  that starts after that paint (the dialog begins the batch, then reports)
   *  left "Your Gear Closet is empty" on screen with Importing… buttons — a
   *  contradiction, and no progress bar. Progress ticks are far too frequent to
   *  rebuild the panel, so this fires on the transition, not on every report. */
  function _repaintForJobState() {
    var slot = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
    if (!slot || !slot.isConnected) return;
    var busy = _importJobBusy();
    if (slot._gcJobBusyPaint === busy) return;
    slot._gcJobBusyPaint = busy;
    var showingEmpty = (typeof slot.querySelector === 'function') ? slot.querySelector('.gc-empty-actions') : null;
    // With items on screen the background pill already explains the work; do
    // not throw away the user's scroll/filters for a progress bar they cannot
    // see anyway.
    if (busy && !showingEmpty) return;
    if (typeof slot._gcRepaintCloset === 'function') slot._gcRepaintCloset();
  }

  function _reportImportProgress(percent, step) {
    var state = _readImportJob() || {};
    state.state = 'running';
    state.percent = Math.max(0, Math.min(100, Number(percent) || 0));
    state.step = String(step || state.step || '');
    _writeImportJob(state);
    try {
      if (window.DiscoveryPanel && typeof window.DiscoveryPanel.showBackgroundProgress === 'function') {
        window.DiscoveryPanel.showBackgroundProgress(state.step, { percent: state.percent });
      }
    } catch (_) { /* no pill in a partial host */ }
    _paintImportJobDom(state);
    _syncImportCtas(true);
    _repaintForJobState();
  }

  var _gearImportJob = {
    /** Begin a background import. `label` is the empty state's title line. */
    start: function (opts) {
      var o = opts || {};
      var state = {
        state: 'running',
        label: String(o.label || ''),
        step: String(o.step || ''),
        percent: 0,
        startedAt: Date.now()
      };
      _writeImportJob(state);
      _reportImportProgress(0, state.step);
      return state;
    },
    /** 0-100 + the sentence the user is reading right now. */
    report: function (percent, step) { _reportImportProgress(percent, step); },
    /** The batch landed: hide the pill after a readable beat, refresh the closet. */
    finish: function (count) {
      var n = Number(count) || 0;
      _writeImportJob({ state: 'done', count: n, percent: 100, finishedAt: Date.now() });
      try {
        if (window.DiscoveryPanel && typeof window.DiscoveryPanel.hideBackgroundProgress === 'function') {
          window.DiscoveryPanel.hideBackgroundProgress(1600);
        }
      } catch (_) {}
      try {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('panel.gearCloset.importJobDone', '✅ {n} gear items imported').replace('{n}', String(n)), 'success');
        }
      } catch (_) {}
      // The closet paints from the server: re-read through the ONE add seam.
      try { _refreshAfterAdd(); } catch (_) {}
      _syncImportCtas(false);
      // The record is UI state, not a fact worth keeping: drop it once painted.
      setTimeout(function () { _writeImportJob(null); }, 4000);
    },
    /** The batch failed: the pill says why, the closet keeps what it had. */
    fail: function (message) {
      _writeImportJob(null);
      _syncImportCtas(false);
      // A failed batch is not necessarily an empty one: a timeout happens
      // AFTER the server committed (user report: "most of the items were
      // actually imported" and only appeared after a restart). Re-read the
      // closet instead of painting the stale pre-import state, so whatever
      // landed is on screen and the progress card is gone either way.
      try { _refreshAfterAdd(); } catch (_) {}
      _repaintForJobState();
      try {
        if (window.DiscoveryPanel && typeof window.DiscoveryPanel.hideBackgroundProgress === 'function') {
          window.DiscoveryPanel.hideBackgroundProgress(0);
        }
      } catch (_) {}
      try {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(String(message || _t('panel.gearCloset.importJobFailed', 'Import failed. You can try again.')), 'error');
        }
      } catch (_) {}
    },
    read: _readImportJob,
    isRunning: function () { var s = _readImportJob(); return !!(s && s.state === 'running'); }
  };

  function _refreshAfterAdd() {
    // Invalidate BEFORE the mounted-only guard: a batch that timed out on the
    // client can still have committed, and the failure path calls this while
    // the panel may be closed. Every cached library answer (the widgets read
    // through cachedRpc) would otherwise serve the pre-import empty list for
    // an hour, so the imported rows only appeared after an unrelated add
    // happened to refresh the closet (user report).
    try {
      if (typeof window !== 'undefined' && window.AppCache && typeof window.AppCache.clear === 'function') {
        window.AppCache.clear('getGearLibraryFull');
      }
      if (typeof window !== 'undefined' && window.parent && window.parent !== window
          && window.parent.AppCache && typeof window.parent.AppCache.clear === 'function') {
        window.parent.AppCache.clear('getGearLibraryFull');
      }
    } catch (_) {}
    var slotEl = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
    if (!slotEl) return;
    slotEl._gearFetched = false;
    // A re-read is starting (add, import finish, delete): the next paint shows
    // the wait state rather than momentarily claiming the closet is empty.
    _gcLibraryAnswered = false;
    mount(slotEl);
  }

  function _triggerAddItem() {
    if (typeof window.globalShowAddGearModal === 'function') window.globalShowAddGearModal(_refreshAfterAdd);
    else if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') window.globalShowAddGearModalWithPrefilledCategory('', _refreshAfterAdd);
    else if (typeof window.globalOpenGearClosetInline === 'function') window.globalOpenGearClosetInline();
  }

  // The + on a group header (see _groupAddHtml) opens the Add Item dialog
  // pre-filled with that group's category — and its subcategory too when
  // grouping by subcategory (user request: the fields come pre-filled).
  // Falls back to the category-only bridge, then to the plain Add flow.
  function _triggerAddInGroup(cat, sub, act) {
    var activity = String(act || '').trim();
    if (activity && typeof window.globalShowAddGearModalWithPrefilledItem === 'function') {
      // The activity level cannot name a category, but it CAN name the activity
      // — and the Add dialog already reads `prefill.bestForActivity`
      // (GearEditDialog globalShowAddGearModalWithPrefilledItem). So the + files
      // the new item into the section the reader clicked. A neutral 'any' is a
      // real value here (the "Any Activity" bucket), not a missing one.
      window.globalShowAddGearModalWithPrefilledItem(
        { category: cat || '', subcategory: sub || '', bestForActivity: activity },
        _refreshAfterAdd
      );
      return;
    }
    if (sub && typeof window.globalShowAddGearModalWithPrefilledItem === 'function') {
      window.globalShowAddGearModalWithPrefilledItem({ category: cat || '', subcategory: sub }, _refreshAfterAdd);
      return;
    }
    if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') {
      window.globalShowAddGearModalWithPrefilledCategory(cat || '', _refreshAfterAdd);
      return;
    }
    _triggerAddItem();
  }

  /* ── Module-level document listeners ──────────────────────────────
   * Registered exactly once per page load (guarded by _docListenersBound)
   * and reading the active slot from GearClosetPanel._slotEl. Keeps the
   * popover outside-click close and the keyboard shortcuts working across
   * remounts without stacking a fresh document listener on every mount.
   */
  var _docListenersBound = false;
  function _bindDocumentListeners() {
    if (_docListenersBound || typeof document === 'undefined') return;
    _docListenersBound = true;

    document.addEventListener('click', function (e) {
      var slotEl = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
      if (!slotEl || !slotEl.isConnected) return;
      var wraps = slotEl.querySelectorAll('.ov-pos');
      for (var i = 0; i < wraps.length; i++) {
        var pop = wraps[i].querySelector('.gc-ov-popover');
        if (pop && !pop.hidden && !wraps[i].contains(e.target)) pop.hidden = true;
      }
    });

    // Keyboard shortcuts are desktop-only (user request — same gate as the
    // kbd footer in _buildHtml; browsers rely on the visible controls).
    if (!_isDesktop()) return;

    document.addEventListener('keydown', function (e) {
      var slotEl = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
      if (!slotEl || !slotEl.isConnected) return;
      var tag = (e.target.tagName || '').toUpperCase();
      var inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;
      var meta = e.metaKey || e.ctrlKey;
      if (meta && e.key === 'k') { e.preventDefault(); var si = slotEl.querySelector('#gc-panel-search'); if (si) si.focus(); }
      // ⌘N (new item) is a FULL-VIEW-only shortcut: the condensed digest is
      // read-only and must not open the add-item modal (same rule as the
      // hidden add/import affordances). Tradeoff: if a host context ever
      // rendered the full view without a .rail-sheet-wrapper carrying the
      // fullscreen class, the shortcut would stay off — conservatively
      // safe, since the toolbar Add Item button always works in full view.
      if (meta && e.key === 'n') {
        var fullWrap = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (fullWrap && fullWrap.classList.contains('fullscreen')) { e.preventDefault(); _triggerAddItem(); }
      }
      if (!inInput && (e.key === 'c' || e.key === 'v')) { var cb = slotEl.querySelector('.gc-ov-view-card, .gc-ov-view-visual'); if (cb) cb.click(); }
      if (!inInput && e.key === 'g') { var gb = slotEl.querySelector('.gc-ov-view-grid'); if (gb) gb.click(); }
      if (!inInput && (e.key === 'l' || e.key === 't')) { var tb = slotEl.querySelector('.gc-ov-view-table, .gc-ov-view-list'); if (tb) tb.click(); }
    });
  }

  /* ── Mount ────────────────────────────────────────────────────── */
  // Capture the current DOM-driven filter state (active category/activity
  // chips + the search query) so it can be restored after a re-mount.
  // The closet's filters are DOM-only (.active chip classes + inline
  // display toggling) with no backing state var, so a full re-render resets
  // them to defaults — preserving them across edit/add/delete/refresh keeps
  // the user pinned where they were working. Returns { cat, activity, search }.
  function _snapshotFilters(slotEl) {
    var snap = { cat: 'all', activity: 'all', search: '' };
    if (!slotEl || typeof slotEl.querySelector !== 'function') return snap;
    var catChip = slotEl.querySelector('.gc-chip.active[data-cat]');
    if (catChip) snap.cat = catChip.getAttribute('data-cat') || 'all';
    var actChip = slotEl.querySelector('.gc-chip.active[data-activity]');
    if (actChip) snap.activity = actChip.getAttribute('data-activity') || 'all';
    var si = slotEl.querySelector('#gc-panel-search');
    if (si) snap.search = si.value;
    return snap;
  }

  // Re-apply a captured filter snapshot onto a freshly rendered closet DOM:
  // light the matching chips and re-hide cards/rows/vis-cards that don't
  // match the category, activity, and (case-insensitive) search filters in
  // turn. Each re-filter overwrites display, so the combination is an AND.
  function _restoreFilters(slotEl, snap) {
    if (!slotEl || !snap || typeof slotEl.querySelector !== 'function') return;
    var chips = slotEl.querySelectorAll('.gc-chip[data-cat]');
    for (var i = 0; i < chips.length; i++) {
      chips[i].classList.toggle('active', chips[i].getAttribute('data-cat') === snap.cat);
    }
    var actChips = slotEl.querySelectorAll('.gc-chip[data-activity]');
    for (var j = 0; j < actChips.length; j++) {
      actChips[j].classList.toggle('active', actChips[j].getAttribute('data-activity') === snap.activity);
    }
    var selectors = ['.gc-card', '.gc-table-row', '.vis-card'];
    for (var s = 0; s < selectors.length; s++) {
      var els = slotEl.querySelectorAll(selectors[s]);
      for (var q = 0; q < els.length; q++) {
        var el = els[q];
        var showByCat = (snap.cat === 'all' || el.getAttribute('data-cat') === snap.cat);
        var da = el.getAttribute('data-activity') || '';
        var showByAct = (snap.activity === 'all' || (';' + da + ';').indexOf(';' + snap.activity + ';') !== -1);
        var hay = (el.getAttribute('data-search') || '').toLowerCase();
        var qs = (snap.search || '').toLowerCase().trim();
        var showBySearch = !qs || hay.indexOf(qs) !== -1;
        el.style.display = (showByCat && showByAct && showBySearch) ? '' : 'none';
      }
    }
    var si = slotEl.querySelector('#gc-panel-search');
    if (si) si.value = snap.search;
    var clearBtn = slotEl.querySelector('#gc-search-clear');
    if (clearBtn) clearBtn.hidden = !snap.search;
    _syncClosetGroupHeaders(slotEl);
    _updateFilterStatus(slotEl);
  }

  function _updateFilterStatus(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var el = slotEl.querySelector('#gc-filter-status');
    if (!el) return;
    try {
      var parts = [];
      var si = slotEl.querySelector('#gc-panel-search');
      var q = si ? String(si.value || '').trim() : '';
      if (q) parts.push(_t('panel.gearCloset.filterSearch', 'Search'));
      var catChip = slotEl.querySelector('.gc-chip.active[data-cat]');
      var cat = catChip ? String(catChip.getAttribute('data-cat') || 'all') : 'all';
      if (cat && cat !== 'all') parts.push(_t('panel.gearCloset.filterCategory', 'Category'));
      var actChip = slotEl.querySelector('.gc-chip.active[data-activity]');
      var act = actChip ? String(actChip.getAttribute('data-activity') || 'all') : 'all';
      if (act && act !== 'all') parts.push(_t('panel.gearCloset.filterActivity', 'Activity'));
      var findBar = slotEl.querySelector('#gc-find-filter-bar');
      var hasFind = !!(findBar && !findBar.hidden && String(findBar.textContent || '').trim());
      if (hasFind) parts.push(_t('panel.gearCloset.filterInsights', 'Insights'));
      if (!parts.length) { el.innerHTML = ''; return; }
      var label = _t('panel.gearCloset.filtersActive', 'Filters active') + ': ' + parts.join(' · ');
      el.innerHTML = '<span>' + _esc(label) + '</span>'
        + ' <button type="button" class="gc-filter-clear" data-gc-clear-filters="1">' + _esc(_t('panel.gearCloset.clearFilters', 'Clear')) + '</button>';
      var btn = el.querySelector('[data-gc-clear-filters]');
      if (btn && !btn._bound) {
        btn._bound = true;
        btn.addEventListener('click', function () { _clearClosetFilters(slotEl); });
      }
    } catch (_) { try { el.innerHTML = ''; } catch (_) {} }
  }

  // Replicated from _bindEvents' local _syncGroupHeaders (which is bind-scoped
  // and therefore unavailable at the module level): after a filter restore,
  // hide any group header whose group has no currently-visible item so the
  // grid doesn't show empty category/subcategory/activity headers.
  function _syncClosetGroupHeaders(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var conts = [];
    var gridC = slotEl.querySelector('#gc-view-grid');
    var visGridC = slotEl.querySelector('#gc-view-visual .vis-grid');
    if (gridC) conts.push({ el: gridC, itemCls: 'gc-card', hdrCls: 'gc-group-hdr' });
    // Both sheets render a table under the same id; counting only the first
    // left the visible copy's group counters stale after a filter.
    var tableConts = slotEl.querySelectorAll('#gc-view-table');
    for (var tc = 0; tc < tableConts.length; tc++) {
      var tableBody = tableConts[tc].querySelector('tbody');
      if (tableBody) conts.push({ el: tableBody, itemCls: 'gc-table-row', hdrCls: 'gc-group-row' });
    }
    if (visGridC) conts.push({ el: visGridC, itemCls: 'vis-card', hdrCls: 'gc-group-hdr' });
    // Depth-aware (the activity grouping nests activity → category →
    // subcategory): a header owns the items up to the next header of the SAME
    // OR HIGHER level, and a deeper sub-header counts as part of its parent.
    var depthOf = function (el) {
      var d = el.getAttribute ? Number(el.getAttribute('data-gc-depth')) : 1;
      return (d && isFinite(d)) ? d : 1;
    };
    for (var c = 0; c < conts.length; c++) {
      var cont = conts[c];
      var kids = Array.prototype.slice.call(cont.el.children);
      for (var i = 0; i < kids.length; i++) {
        if (!kids[i].classList.contains(cont.hdrCls)) continue;
        var myDepth = depthOf(kids[i]);
        var visible = 0;
        var total = 0;
        var blockEl = null;
        for (var j = i + 1; j < kids.length; j++) {
          if (kids[j].classList.contains(cont.hdrCls)) {
            if (depthOf(kids[j]) <= myDepth) break;
            continue; // a deeper sub-header belongs to this group
          }
          // The grid keeps each leaf group's cards in ONE `.gc-group-cards`
          // block (one block per group), so there the items are one level
          // down: count the block's cards, not the block itself.
          if (kids[j].classList.contains('gc-group-cards')) {
            blockEl = kids[j];
            var blk = kids[j].children || [];
            for (var b = 0; b < blk.length; b++) {
              if (!blk[b].classList || !blk[b].classList.contains(cont.itemCls)) continue;
              total++;
              if ((blk[b].style.display || '') !== 'none') visible++;
            }
            continue;
          }
          if (kids[j].classList.contains(cont.itemCls)) {
            total++;
            if ((kids[j].style.display || '') !== 'none') visible++;
          }
        }
        // Hide a group entirely when a filter/search hides every item in it —
        // header AND its block, so no empty compartment is left behind.
        kids[i].style.display = visible > 0 ? '' : 'none';
        if (blockEl) blockEl.style.display = visible > 0 ? '' : 'none';
        // Reflect the SHOWN count (user request: group counters should track
        // the filtered view). When only part of a group is visible, show
        // "visible/total" so the hidden remainder is clear; else just total.
        var cnt = kids[i].querySelector && kids[i].querySelector('.gc-group-count');
        if (cnt) cnt.textContent = (visible > 0 && visible < total) ? visible + '/' + total : String(total);
      }
    }

    // Card view carousel: same rule one level deeper. A track whose cards are
    // all filtered out disappears, and a subhead with no visible track under
    // it goes with it — otherwise a search left the carousel showing empty
    // sections under headings for groups that matched nothing.
    var carSect = slotEl.querySelector('#gc-visual-carousel-sect');
    if (carSect) {
      var carList = Array.prototype.slice.call(carSect.children);
      for (var ci = 0; ci < carList.length; ci++) {
        var cEl = carList[ci];
        if (!cEl.classList.contains('vis-carousel-section')) continue;
        var cCards = cEl.querySelectorAll('.vis-card');
        var cVisible = 0;
        for (var cc = 0; cc < cCards.length; cc++) {
          if ((cCards[cc].style.display || '') !== 'none') cVisible++;
        }
        cEl.style.display = cVisible > 0 ? '' : 'none';
        var cCnt = cEl.querySelector && cEl.querySelector('.vis-section-count');
        if (cCnt) {
          cCnt.textContent = (cVisible > 0 && cVisible < cCards.length)
            ? cVisible + '/' + cCards.length : String(cCards.length);
        }
      }
      for (var ci2 = 0; ci2 < carList.length; ci2++) {
        var shEl = carList[ci2];
        if (!shEl.classList.contains('vis-carousel-subhead')) continue;
        var shDepth = Number(shEl.getAttribute('data-gc-car-depth')) || 1;
        var hasVisibleChild = false;
        for (var cj = ci2 + 1; cj < carList.length; cj++) {
          if (carList[cj].classList.contains('vis-carousel-subhead')) {
            var nd = Number(carList[cj].getAttribute('data-gc-car-depth')) || 1;
            if (nd <= shDepth) break;
            continue;
          }
          if (carList[cj].classList.contains('vis-carousel-section')
            && (Number(carList[cj].getAttribute('data-gc-car-depth')) || 1) > shDepth
            && carList[cj].style.display !== 'none') { hasVisibleChild = true; break; }
        }
        shEl.style.display = hasVisibleChild ? '' : 'none';
      }
    }
    // Every filter path (search, chips, quick filters, thresholds, the
    // findings lens, a restore after re-render) reaches this one seam, so the
    // "no matches" state follows the view it belongs to.
    _syncClosetEmptyStates(slotEl);
    _updateFilterStatus(slotEl);
  }

  // Upper °C bound of each temperature band. The Cold-rated filter compares a
  // band's bound against the user's `coldMax` (default 8°C = through
  // range5_8), so moving the threshold moves the band set with it instead of
  // silently keeping a hardcoded rank. Both token spellings are listed: the
  // catalog uses `range_lt0`/`range_gt18`, while older rows carry `lt0`/`gt18`.
  var _GC_BAND_UPPER = {
    lt0: 0, range_lt0: 0, range0_2: 2, range2_5: 5, range5_8: 8,
    range8_12: 12, range12_15: 15, range15_18: 18, gt18: 99, range_gt18: 99
  };
  // Cold-rated: covers the user's cold threshold or colder. 'any' explicitly
  // covers cold bands and stays.
  function _isColdRated(val) {
    var toks = String(val || 'any').split(';');
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i].trim();
      if (!t || t === 'any') return true;
      var upper = _GC_BAND_UPPER[t];
      if (upper != null && upper <= _gcThresholds.coldMax) return true;
    }
    return false;
  }

  // One menu row for the browse ribbon: the filter's own label + an editable
  // limit, so the thresholds are configurable where they are used. The number
  // input is a sibling of the row's checkbox role — the row's click/keydown
  // handlers ignore events that originate inside it, so typing a value never
  // toggles the filter.
  // The weight-class filter is ONE filter with three mutually exclusive
  // choices, so it contributes a single unit to the pill's badge.
  function _gcFilterCount() {
    return Number(!!_gcQuickFilters.lightweight)
      + Number(!!_gcQuickFilters.heavy)
      + Number(!!_gcQuickFilters.cold)
      + Number(!!_gcQuickFilters.weightless)
      + Number(!!_gcQuickFilters.noPhoto)
      + (_gcQuickFilters.weightClass ? 1 : 0);
  }
  function _gcClassFilterBtn(cls, ico, label) {
    var on = _gcQuickFilters.weightClass === cls;
    return '<button type="button" class="gc-filter-class-btn' + (on ? ' active' : '') + '"'
      + ' data-weight-class-opt="' + cls + '" aria-pressed="' + on + '">'
      + '<span class="gc-filter-ico" aria-hidden="true">' + ico + '</span><span class="gc-filter-txt">' + _esc(label) + '</span></button>';
  }

  // `thrKey` is optional: a filter with no limit (No weight) has nothing to
  // compare against, so it renders the label + checkbox and no number input.
  // Each quick filter carries ONE tint, so the menu reads as a set of lenses
  // rather than six identical grey rows (`--f-c` drives the icon, the active
  // wash and the check circle — see GearClosetPanel.css).
  var _GC_FILTER_TINT = {
    lightweight: '#34d399', // feather / light
    heavy: '#fbbf24',       // weight
    cold: '#38bdf8',        // cold
    weightless: '#a78bfa',  // nothing recorded
    noPhoto: '#f472b6'      // missing data
  };
  function _gcFilterItemHtml(key, ico, label, cmp, thrKey, unit) {
    var on = !!_gcQuickFilters[key];
    var aria = _t('panel.gearFilters.thresholdAria', 'Quick-filter threshold') + ' · ' + label;
    // The limit stays in the DOM (the panel reads `.gc-filter-thr` for the
    // defaults and the persistence) but is only SHOWN while the filter is on:
    // five number fields on a menu whose rows are mostly off is the clutter
    // this menu is being simplified out of.
    var thrHtml = thrKey
      ? '<span class="gc-filter-thr-wrap"><span aria-hidden="true">' + cmp + '</span>'
        + '<input type="number" class="gc-filter-thr" data-thr="' + thrKey + '" value="' + _gcThresholds[thrKey] + '" min="' + (thrKey === 'coldMax' ? -30 : 0) + '" max="' + (thrKey === 'coldMax' ? 20 : 5000) + '" step="' + (thrKey === 'coldMax' ? 1 : 10) + '" inputmode="numeric" aria-label="' + _esc(aria) + '" />'
        + '<span class="gc-filter-unit">' + _esc(unit) + '</span></span>'
      : '';
    return '<div class="gc-filter-item' + (on ? ' active' : '') + '" data-filter="' + key + '" role="checkbox" aria-checked="' + on + '" tabindex="0" style="--f-c:' + (_GC_FILTER_TINT[key] || '#22d3ee') + '">'
      + '<span class="gc-filter-name"><span class="gc-filter-ico" aria-hidden="true">' + ico + '</span><span>' + _esc(label) + '</span></span>'
      + thrHtml
      // The state is drawn by CSS from `.active`, not by swapping a box glyph:
      // one source for the row's look, and no `☑/◻` text to keep in step.
      + '<span class="gc-filter-chk" aria-hidden="true"></span>'
      + '</div>';
  }

  // The empty state for "the closet has gear, but the filters hide all of it".
  // It is painted INSIDE each list container (#gc-view-table, #gc-view-grid,
  // the card grid) so the message takes the rows' place instead of leaving a
  // blank panel. `hidden` until _syncClosetEmptyStates proves every rendered
  // item is filtered out.
  function _gcNoResultsHtml(id) {
    var ico = (typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS.svgBox) || '';
    return '<div class="gc-no-results" id="' + id + '" role="status" aria-live="polite" hidden>'
      + '<div class="gc-no-results-ico" aria-hidden="true">' + ico + '</div>'
      + '<div class="gc-no-results-title">' + _esc(_t('panel.gearCloset.noMatches', 'No gear matches these filters')) + '</div>'
      + '<p class="gc-no-results-desc">' + _esc(_t('panel.gearCloset.noMatchesDesc', 'Try a different search term, or clear the filters to see everything in your closet.')) + '</p>'
      + '<button type="button" class="btn-can gc-no-results-clear">' + _esc(_t('panel.gearCloset.clearFilters', 'Clear')) + '</button>'
      + '</div>';
  }

  // Show that state only when the view HAS items and every one of them is
  // hidden by the filters. A genuinely empty closet renders the .gc-empty
  // onboarding state instead of these containers, so "nothing rendered" here
  // means "not painted yet", never "no matches".
  function _syncClosetEmptyStates(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var views = [
      { item: '.gc-card', empty: '#gc-grid-empty' },
      { item: '.gc-table-row', empty: '#gc-table-empty' },
      { item: '.vis-card', empty: '#gc-visual-empty' }
    ];
    for (var v = 0; v < views.length; v++) {
      var empty = slotEl.querySelector(views[v].empty);
      if (!empty) continue;
      var items = slotEl.querySelectorAll(views[v].item);
      var visible = 0;
      for (var i = 0; i < items.length; i++) {
        if ((items[i].style.display || '') !== 'none') visible++;
      }
      empty.hidden = !(items.length > 0 && visible === 0);
    }
  }

  // ONE clear for both Clear affordances (the status bar's and the no-results
  // state's): search, category, activity, the findings lens AND the quick
  // filters, because any of them can be the reason nothing matches.
  function _clearClosetFilters(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    try {
      // Quick filters first: an activity-chip click re-mounts the panel, and
      // the re-mount reads these prefs, so they must already be cleared.
      _gcQuickFilters.lightweight = false;
      _gcQuickFilters.heavy = false;
      _gcQuickFilters.cold = false;
      _gcQuickFilters.weightless = false;
      _gcQuickFilters.noPhoto = false;
      _gcQuickFilters.weightClass = null;
      _writePref('td_gc_quick_filters', JSON.stringify(_gcQuickFilters));
      var filterItems = slotEl.querySelectorAll('.gc-filter-item');
      for (var i = 0; i < filterItems.length; i++) {
        filterItems[i].classList.remove('active');
        filterItems[i].setAttribute('aria-checked', 'false');
      }
      var classBtns = slotEl.querySelectorAll('[data-weight-class-opt]');
      for (var c = 0; c < classBtns.length; c++) {
        classBtns[c].classList.remove('active');
        classBtns[c].setAttribute('aria-pressed', 'false');
      }
      var badge = slotEl.querySelector('#gc-filter-badge');
      if (badge) { badge.hidden = true; badge.textContent = '0'; }
      var search = slotEl.querySelector('#gc-panel-search');
      if (search) {
        search.value = '';
        try { search.dispatchEvent(new Event('input', { bubbles: true })); } catch (_) { /* best-effort */ }
      }
      var allCat = slotEl.querySelector('.gc-chip[data-cat="all"]');
      if (allCat && typeof allCat.click === 'function') allCat.click();
      var allAct = slotEl.querySelector('.gc-chip[data-activity="all"]');
      if (allAct && typeof allAct.click === 'function') allAct.click();
      _recoFindState = null;
      _recoApplyFindFilter(slotEl);
      _applyClosetBrowseFilters(slotEl);
      _updateFilterStatus(slotEl);
    } catch (_) { /* clearing must never throw */ }
  }

  // ONE predicate for the browse ribbon: search · category · activity · quick
  // filters, applied to every row copy (card grid, table, photo cards) and
  // then to the group headers. Keeping all four in one place is what lets
  // them compose instead of the last control clicked winning.
  //
  // The search fold: the ONE implementation lives on `window._sharedPanel`
  // (`foldSearch`), because every search input in the app has to answer
  // "penon" the same way. A harness that mounts this panel without the shell
  // has no bridge, so the rule is restated here — NFD + drop the combining
  // marks + lowercase — rather than letting the field fall back to a raw
  // comparison that only finds the accented spelling.
  function foldSearch(value) {
    var S = (typeof window !== 'undefined') ? window._sharedPanel : null;
    if (S && typeof S.foldSearch === 'function') return S.foldSearch(value);
    var s = String(value == null ? '' : value);
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* raw */ }
    return s.toLowerCase().trim();
  }

  function _applyClosetBrowseFilters(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var si = slotEl.querySelector('#gc-panel-search');
    // Accent-insensitive search (user request 2026-11-30): "penon" finds
    // "Peñón", "mochila de dia" finds "Mochila de día". The fold lives in ONE
    // place (`_sharedPanel.foldSearch`) so this field and every other search
    // answer the same word the same way; the inline fallback keeps a bare
    // harness (no shared panel loaded) searching case-insensitively.
    var q = foldSearch(si ? si.value : '');
    var catChip = slotEl.querySelector('.gc-chip.active[data-cat]');
    var cat = catChip ? String(catChip.getAttribute('data-cat') || 'all') : 'all';
    // Activity is part of the SAME predicate. The chip handler re-groups via
    // mount (so cross-tagged items file under the chosen activity) and
    // _restoreFilters lights the chip, but the visibility decision has to
    // live here too or this pass would un-hide everything that mount just
    // filtered out.
    var actChip = slotEl.querySelector('.gc-chip.active[data-activity]');
    var act = actChip ? String(actChip.getAttribute('data-activity') || 'all') : 'all';
    var selectors = ['.gc-card', '.gc-table-row', '.vis-card'];
    for (var s = 0; s < selectors.length; s++) {
      var els = slotEl.querySelectorAll(selectors[s]);
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        var ok = true;
        if (q) {
          var hay = foldSearch((typeof el.getAttribute === 'function') ? (el.getAttribute('data-search') || '') : '');
          if (hay.indexOf(q) === -1) ok = false;
        }
        if (ok && cat !== 'all' && el.getAttribute('data-cat') !== cat) ok = false;
        if (ok && act !== 'all'
          && (';' + (el.getAttribute('data-activity') || '') + ';').indexOf(';' + act + ';') === -1) ok = false;
        var w = parseFloat(el.getAttribute('data-weight'));
        if (ok && _gcQuickFilters.lightweight && (!isFinite(w) || w > _gcThresholds.lightMax)) ok = false;
        if (ok && _gcQuickFilters.heavy && !(isFinite(w) && w > _gcThresholds.heavyMin)) ok = false;
        if (ok && _gcQuickFilters.cold && !_isColdRated(el.getAttribute('data-temp'))) ok = false;
        // No weight keeps ONLY the rows with nothing recorded. `data-weight`
        // writes 0 for both a stored 0 and a missing value, and a row with no
        // numeric weight parses as NaN — both are exactly the rows the totals
        // cannot count, which is what this lens is for.
        if (ok && _gcQuickFilters.weightless && isFinite(w) && w > 0) ok = false;
        // No photo keeps only the rows whose tile falls back to a glyph.
        // `data-photo` is written from the SAME `_itemPhoto()` reader the card
        // uses, so the filter and the picture cannot disagree about what
        // counts as having one.
        if (ok && _gcQuickFilters.noPhoto && el.getAttribute('data-photo') !== '0') ok = false;
        if (ok && _gcQuickFilters.weightClass
          && el.getAttribute('data-weight-class') !== _gcQuickFilters.weightClass) ok = false;
        el.style.display = ok ? '' : 'none';
      }
    }
    var clearBtn = slotEl.querySelector('#gc-search-clear');
    if (clearBtn) clearBtn.hidden = !q;
    // The pill-driven findings lens runs LAST: this predicate resets display
    // on every row copy, so re-asserting the id-keyed lens here keeps the two
    // filters composed instead of the browse pass un-hiding its rows.
    if (_recoFindApplied) _recoApplyFindFilter(slotEl);
    _syncClosetGroupHeaders(slotEl);
    // A filter just changed what is on screen, so the select-all controls have
    // to re-read it: their state and their copy both describe the visible set.
    if (typeof slotEl._gcUpdateCount === 'function') {
      try { slotEl._gcUpdateCount(); } catch (_) { /* selection state is best-effort */ }
    }
  }

  function mount(slotEl) {
    if (!slotEl) return;
    // The pill-driven findings filter is keyed by ITEM ID, so it survives the
    // re-render below: _recoApplyFindFilter re-resolves ids against the fresh
    // DOM (indices may shift on add/delete; the ids don't). _recoFindApplied
    // is reset because this is a fresh DOM (no inline hides to undo).
    _recoFindApplied = false;
    // Browse prefs (view / sort / group) come from storage BEFORE the paint:
    // the menu's checked state and the grouping must be the saved ones on the
    // first frame, not after a restore pass.
    _hydrateBrowsePrefs();
    // Preserve the user's selected category/activity/search across the
    // re-render below (and the async re-fetch), so editing/saving an item
    // doesn't reset the filters.
    var _fs = _snapshotFilters(slotEl);
    // Store reference for subpanel callbacks (edit button in detail view)
    if (typeof window !== 'undefined' && window.GearClosetPanel) window.GearClosetPanel._slotEl = slotEl;
    slotEl.innerHTML = _buildHtml(_fs.activity);
    // Group headers fold on click (whole header = hit area); state is rebuilt
    // from _collapsedGroups so a re-render keeps what the user folded.
    _bindGroupCollapse(slotEl);
    _applyGroupCollapse(slotEl);
    _syncImportCtas();
    _restoreFilters(slotEl, _fs);
    _recoApplyFindFilter(slotEl);
    // Quick filters restore with the view, before anything is read as visible.
    _applyClosetBrowseFilters(slotEl);
    // A Group by change fades the rows/cards into their new sections. The class
    // rides on the SLOT because `innerHTML` replaces the painted tree; CSS kills
    // the animation under prefers-reduced-motion, and the timer clears it so a
    // later repaint never replays it.
    if (_gcRegroupAnimPending) {
      _gcRegroupAnimPending = false;
      try {
        slotEl.classList.add('gc-regroup-anim');
        setTimeout(function () { slotEl.classList.remove('gc-regroup-anim'); }, 340);
      } catch (_) {}
    }
    slotEl._gcPaintSig = _paintSignature(_readItems());
    // Which copy of the empty state this paint is: the waiting one or the real
    // one. The paint gate below compares it as well, because the ANSWER can
    // arrive with the same item set (delete the last item, the fetch confirms
    // zero rows) — the signature matches, yet the screen is still claiming to
    // be loading.
    slotEl._gcAnsweredPaint = _gcLibraryAnswered;
    // Which import state this paint reflects, so the first progress report can
    // turn the empty card into the building card exactly once.
    slotEl._gcJobBusyPaint = _importJobBusy();

    // Fetch data in background. Apply ANY successful resolve — including an
    // empty array — so a closet emptied on the server is reflected here
    // instead of leaving a stale cache on screen (audit: the old
    // `items.length > 0` guard skipped empty results, so deleted items
    // lingered until the next local mutation).
    var updateWithItems = function (items) {
      if (!Array.isArray(items)) return;
      // A fetch can still contain rows whose delete the user has already made:
      // the local prune is immediate, the server call is a request. Filter the
      // tombstones out BEFORE anything is painted or persisted, so no boot
      // fetch can repaint what is still owed to be deleted.
      items = _applyDeleteTombstones(items);
      var paintSig = _paintSignature(items);
      window.cachedGearItems = items;
      // BOTH keys, via the one writer - a single-key write here is what let a
      // background resolve undo a confirmed delete on the next boot.
      _persistCloset(items);
      // Repaint only when the answer differs from what is on screen. The
      // resolve usually CONFIRMS the paint the mount just made; repainting
      // anyway threw away focus, scroll, an open row, and any DOM change the
      // user had made (user report: a removed bulk bar came back).
      if (slotEl.isConnected
          && (slotEl._gcPaintSig !== paintSig || slotEl._gcAnsweredPaint !== _gcLibraryAnswered)) {
        // Re-capture at resolution time so whatever the user has selected
        // right now (not the pre-mount state) survives the data refresh.
        var fsNow = _snapshotFilters(slotEl);
        // A data refresh is not a navigation: keep the reader's place in the
        // table instead of jumping back to row 1 (see `_sharedPanel.keepScroll`).
        var savedScrollU = (typeof _S.captureScroll === 'function') ? _S.captureScroll(slotEl) : null;
        slotEl.innerHTML = _buildHtml(fsNow.activity);
        _restoreFilters(slotEl, fsNow);
        _applyClosetBrowseFilters(slotEl);
        _recoApplyFindFilter(slotEl);
        _bindEvents(slotEl);
        if (savedScrollU) _S.restoreScroll(slotEl, savedScrollU);
        slotEl._gcPaintSig = paintSig;
        slotEl._gcAnsweredPaint = _gcLibraryAnswered;
      }
      _notifyGearChanged();
    };

    var _repaintCloset = function () {
      if (!slotEl || !slotEl.isConnected) return;
      var fsNow = _snapshotFilters(slotEl);
      // Same rule as the data refresh above: a repaint after an edit must not
      // move the table under the reader.
      var savedScrollR = (typeof _S.captureScroll === 'function') ? _S.captureScroll(slotEl) : null;
      slotEl.innerHTML = _buildHtml(fsNow.activity);
      _restoreFilters(slotEl, fsNow);
      _applyClosetBrowseFilters(slotEl);
      _recoApplyFindFilter(slotEl);
      _bindEvents(slotEl);
      if (savedScrollR) _S.restoreScroll(slotEl, savedScrollR);
      slotEl._gcPaintSig = _paintSignature(_readItems());
      slotEl._gcAnsweredPaint = _gcLibraryAnswered;
      slotEl._gcJobBusyPaint = _importJobBusy();
    };
    // Module-level job callbacks repaint through this seam (they have no closure
    // over the mount, and duplicating the build would let the two disagree).
    slotEl._gcRepaintCloset = _repaintCloset;

    var fetchFromImporter = function () {
      var done = function (items) {
        _gcLibraryAnswered = true;
        if (Array.isArray(items)) {
          updateWithItems(items);
        } else {
          // No items answer from importer: clear loading state using current data.
          _repaintCloset();
        }
      };
      if (window.GearDataImporter && typeof window.GearDataImporter.getCachedData === 'function') {
        window.GearDataImporter.getCachedData('Master Gear').then(done).catch(function () {
          _gcLibraryAnswered = true;
          _repaintCloset();
        });
      } else {
        _gcLibraryAnswered = true;
        _repaintCloset();
      }
    };

    if (!slotEl._gearFetched) {
      slotEl._gearFetched = true;
      if (window.API && typeof window.API.rpc === 'function') {
        // The mutation epoch, captured BEFORE the request goes out. A delete
        // (or add, or edit) issued while this is in flight makes the answer
        // stale, and applying it would put the deleted items straight back —
        // reported as "shows 0 for a few seconds, then a fetch brings the
        // deleted items back". The delete was never lost; the READ was stale.
        // See gearClosetStore's epoch note for the whole sequence.
        var fetchLibrary = function (attempt) {
        var fetchToken = (window.gearClosetStore && typeof window.gearClosetStore.mutationToken === 'function')
          ? window.gearClosetStore.mutationToken()
          : null;
        var fetchEpoch = _gcMutationEpoch;
        var settled = false;
        var settle = function (fn) {
          if (settled) return;
          settled = true;
          try { fn(); } catch (_) {}
        };
        // If the RPC hangs (network stall/offline edge), don't leave the closet
        // stuck on "Loading..." forever — fall back to local/importer cache.
        var timeoutId = setTimeout(function () {
          settle(function () {
            if (_gcLibraryAnswered) return;
            console.warn('[GearCloset] getGearLibraryFull timed out — falling back to local importer cache');
            fetchFromImporter();
          });
        }, 12000);
        window.API.rpc('getGearLibraryFull')
          .then(function (items) {
            clearTimeout(timeoutId);
            settle(function () {
            var storeStale = fetchToken !== null && window.gearClosetStore &&
                typeof window.gearClosetStore.isTokenCurrent === 'function' &&
                !window.gearClosetStore.isTokenCurrent(fetchToken);
            var epochStale = fetchEpoch !== _gcMutationEpoch;
            if (storeStale || epochStale) {
              // Something was written while this was in flight, so the closet
              // on screen is NEWER than this answer. Applying it would undo a
              // confirmed mutation. Drop it and leave the current state alone.
              //
              // A READ THAT LOST THE RACE IS RE-ISSUED ONCE, not simply
              // dropped: the write that invalidated it is often the very save
              // that asked for this re-read (the gear dialog's
              // `gearClosetStore.refresh()` lands after this mount captured its
              // token). Dropping it then left the freshly-emptied paint — the
              // "Your Gear Closet is empty" state — on screen until the sheet
              // was closed and reopened (user report). The re-issue captures a
              // NEW token, so it can still never apply the stale answer.
              if (attempt < 1) {
                if (globalThis._Logger && typeof globalThis._Logger.debug === 'function') {
                  globalThis._Logger.debug('[GearCloset] getGearLibraryFull resolve was stale — re-reading once');
                }
                fetchLibrary(attempt + 1);
                return;
              }
              if (globalThis._Logger && typeof globalThis._Logger.debug === 'function') {
                globalThis._Logger.debug('[GearCloset] discarded a stale getGearLibraryFull resolve');
              }
              // The answer arrived, it was just too old to apply: stop claiming
              // to be loading, or the wait bar never goes away.
              _gcLibraryAnswered = true;
              _repaintCloset();
              return;
            }
            _gcLibraryAnswered = true;
            updateWithItems(items);
            });
          })
          .catch(function (err) {
            clearTimeout(timeoutId);
            settle(function () {
            console.warn('[GearCloset] getGearLibraryFull failed — falling back to local importer cache:', (err && err.message) || err);
            // A failed read is still an ANSWER: the local fallback paints now,
            // and leaving the wait bar up would hide it.
            fetchFromImporter();
            });
          });
        };
        fetchLibrary(0);
      } else {
        console.warn('[GearCloset] window.API.rpc unavailable — using local importer cache only');
        fetchFromImporter();
      }
    }

    _bindDocumentListeners();
    _bindEvents(slotEl);
  }

  /* ── Event binding ─────────────────────────────────────────────── */
  // One photo-fallback listener per slot. _bindEvents runs on EVERY
  // mount/re-render, so registering again stacked a second capture handler for
  // the same `error`: the first swapped the broken viewer for a glyph chip,
  // then the second called replaceChild on a button whose parent was already
  // gone and crashed the mount (reported as "can't access property
  // replaceChild, btn.parentNode is null").
  var _imgFallbackSlots = typeof WeakSet === 'function' ? new WeakSet() : null;
  function _bindEvents(slotEl) {
    if (!slotEl) return;
    // ONE BIND PER RENDERED DOM. The fast fetch path repaints and binds inside
    // `updateWithItems`, and mount's own final bind then ran over those SAME
    // nodes — every control carried two listeners, so one press on a quick
    // filter toggled it twice and the row appeared inert. A repaint replaces
    // the slot's children, so the first child is the generation marker.
    var genNode = (slotEl.children && slotEl.children.length) ? slotEl.children[0] : null;
    if (genNode && slotEl._gcBoundNode === genNode) return;
    if (genNode) slotEl._gcBoundNode = genNode;
    // A product photo that fails to load (a 410 from the retailer, a dead
    // CDN) must not leave a blank 1x1 tile where the item's visual belongs.
    // Capture phase: image `error` events do not bubble, and no inline
    // onerror is introduced (AGENTS.md §3.6) — the same seam the Gear Pack
    // widget uses.
    function _onNameImgError(ev) {
      var img = ev && ev.target;
      if (!img || !img.classList || !img.classList.contains('gc-td-name-img')) return;
      // Remember the dead URL so the next render does not request it again.
      _gcMarkImgBad(img.getAttribute('src'));
      var btn = img.parentNode;
      if (!btn || !btn.classList || !btn.classList.contains('gc-td-name-visual')) return;
      // A re-render can detach the button before this handler runs (and a
      // stale node must never be replaced): bail instead of replacing a node
      // with no parent.
      if (!btn.parentNode || (slotEl.contains && !slotEl.contains(btn))) return;
      var name = btn.getAttribute('data-gc-img-name') || '';
      var items = _readItems();
      var item = null;
      for (var i = 0; i < items.length; i++) {
        if (String(items[i].name || items[i].item || '') === name) { item = items[i]; break; }
      }
      // Swap the broken viewer for the plain glyph chip the icon rows use.
      var chip = slotEl.ownerDocument.createElement('span');
      chip.className = 'gc-td-name-ico';
      chip.setAttribute('aria-hidden', 'true');
      chip.innerHTML = _itemGlyph(item || { name: name });
      btn.parentNode.replaceChild(chip, btn);
    }
    if (!_imgFallbackSlots) {
      slotEl.addEventListener('error', _onNameImgError, true);
    } else if (!_imgFallbackSlots.has(slotEl)) {
      _imgFallbackSlots.add(slotEl);
      slotEl.addEventListener('error', _onNameImgError, true);
    }

    // Open full button (condensed) — canonical bottom CTA
    var openFullBtn = slotEl.querySelector('#gc-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Overflow popover wiring ─────────────────────────────────
    var ovWraps = slotEl.querySelectorAll('.ov-pos');
    for (var o = 0; o < ovWraps.length; o++) {
      (function (ovWrap) {
        var ovBtn = ovWrap.querySelector('.gc-ov-trigger');
        var ovPopover = ovWrap.querySelector('.gc-ov-popover');
        if (!ovBtn || !ovPopover) return;
        ovBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          var isHidden = !ovPopover.hidden;
          ovPopover.hidden = isHidden;
          ovBtn.setAttribute('aria-expanded', String(!isHidden));
          // Move focus INTO the menu on open (role=menu contract) so arrow
          // keys work immediately.
          if (!isHidden) {
            var firstItem = ovPopover.querySelector('[role^="menuitem"]');
            if (firstItem && typeof firstItem.focus === 'function') firstItem.focus();
          }
        });
        // ArrowDown on the trigger opens the menu and focuses its first item.
        ovBtn.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowDown' && ovPopover.hidden) {
            e.preventDefault();
            ovPopover.hidden = false;
            ovBtn.setAttribute('aria-expanded', 'true');
            var firstItem = ovPopover.querySelector('[role^="menuitem"]');
            if (firstItem && typeof firstItem.focus === 'function') firstItem.focus();
          }
        });
        // Menu keyboard nav (audit): role=menu expects arrows — ArrowDown/
        // ArrowUp cycle focus, Home/End jump, Esc closes + returns focus to
        // the trigger. Items are real buttons, so Enter/Space stay native.
        var menuItems = Array.prototype.slice.call(ovPopover.querySelectorAll('[role^="menuitem"]'));
        ovPopover.addEventListener('keydown', function (e) {
          if (e.key === 'Escape') {
            ovPopover.hidden = true;
            ovBtn.setAttribute('aria-expanded', 'false');
            if (typeof ovBtn.focus === 'function') ovBtn.focus();
            return;
          }
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
          var idx = menuItems.indexOf(document.activeElement);
          if (idx === -1) return;
          e.preventDefault();
          var next = (e.key === 'Home') ? 0
            : (e.key === 'End') ? menuItems.length - 1
              : (e.key === 'ArrowDown') ? (idx + 1) % menuItems.length
                : (idx - 1 + menuItems.length) % menuItems.length;
          var target = menuItems[next];
          if (target && typeof target.focus === 'function') target.focus();
        });
        // Outside-click close is handled by the module-level document listener.
        var actions = ovPopover.querySelectorAll('[role^="menuitem"]');
        for (var a = 0; a < actions.length; a++) {
          actions[a].addEventListener('click', function () {
            ovPopover.hidden = true;
            ovBtn.setAttribute('aria-expanded', 'false');
          });
        }
      })(ovWraps[o]);
    }

    // ── Analytics collapse toggle (user request) ────────────────
    var anaToggle = slotEl.querySelector('#gc-analytics-toggle');
    if (anaToggle) {
      anaToggle.addEventListener('click', function () {
        var body = slotEl.querySelector('#gc-analytics-body');
        if (!body) return;
        _gcAnalyticsCollapsed = !body.classList.contains('gc-analytics--collapsed');
        body.classList.toggle('gc-analytics--collapsed', _gcAnalyticsCollapsed);
        anaToggle.setAttribute('aria-expanded', String(!_gcAnalyticsCollapsed));
      });
    }

    // ── Shared actions ──────────────────────────────────────────
    function _onAll(sel, fn) {
      var els = slotEl.querySelectorAll(sel);
      for (var e = 0; e < els.length; e++) els[e].addEventListener('click', fn);
    }

    _onAll('.gc-ov-import', function () {
      if (_importJobBusy()) {
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('panel.gearCloset.importInProgress', 'An import is already running — the closet refreshes when it finishes.'), 'info');
          }
        } catch (_) {}
        return;
      }
      var clearFirst = slotEl.querySelector('.gc-ov-clear');
      var importOpts = {
        expectedType: 'gear',
        onComplete: _refreshAfterAdd
      };
      if (clearFirst && clearFirst.checked) importOpts.clearFirst = true;
      if (typeof window.globalOpenOnboardingImportDialog === 'function') window.globalOpenOnboardingImportDialog(importOpts);
      else if (typeof window.globalShowImportDialog === 'function') window.globalShowImportDialog();
      else if (typeof window.globalClickSelectFile === 'function') window.globalClickSelectFile();
    });

    _onAll('.gc-ov-export', function () {
      _openGearExport(_readItems());
    });

    // Refresh
    // Trip Dialed Recommendations — composes the closet's weight snapshot,
    // band × activity coverage, top gaps and duplicate / "things to sell"
    // candidates into one modal (reuses the shared GearKit coverage engine,
    // so it agrees with the Gear Optimizer). `updateCount` is the bind-scoped
    // bulk-selection refresher (hoisted), so "Select in closet" reuses it.
    _onAll('.gc-ov-reco', function () {
      _openRecommendations(slotEl, updateCount);
    });
    // Full-hero shortcut chip — opens the SAME Trip Dialed Recommendations
    // modal as the ⋯ menu action (hero chips are computed from the same
    // engine, so the button deepens rather than duplicates).
    _onAll('.gc-hero-reco-btn', function () {
      _openRecommendations(slotEl, updateCount);
    });
    // Findings-pill filtering now lives exclusively in the modal (the hero
    // collapses to ONE summary pill that opens it — user request). The modal
    // binds its own pills inside _openRecommendations.


    // Drag & Drop CSV onto the Gear Closet canvas
    var dropZone = slotEl.querySelector('.gc-container') || slotEl;
    if (dropZone && typeof dropZone.addEventListener === 'function') {
      dropZone.addEventListener('dragover', function (ev) {
        if (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
        }
        dropZone.classList.add('gc-drag-active');
      });
      dropZone.addEventListener('dragleave', function (ev) {
        if (ev) {
          ev.preventDefault();
          ev.stopPropagation();
        }
        dropZone.classList.remove('gc-drag-active');
      });
      dropZone.addEventListener('drop', function (ev) {
        if (!ev) return;
        ev.preventDefault();
        ev.stopPropagation();
        dropZone.classList.remove('gc-drag-active');
        var files = ev.dataTransfer ? ev.dataTransfer.files : null;
        if (files && files.length > 0) {
          var file = files[0];
          if (file && (file.name.endsWith('.csv') || file.type.includes('csv') || file.type.includes('text'))) {
            var reader = new FileReader();
            reader.onload = function (e) {
              var text = e.target ? e.target.result : '';
              if (text && typeof window.globalImportCsvText === 'function') {
                try { window.globalImportCsvText(text, _refreshAfterAdd); } catch (_) {}
              } else if (typeof window.globalOpenOnboardingImportDialog === 'function') {
                window.globalOpenOnboardingImportDialog({ expectedType: 'gear', onComplete: _refreshAfterAdd });
              }
            };
            reader.readAsText(file);
          }
        }
      });
    }

    // ── Switch to the Gear Optimizer full panel (user request) ───────
    // Closes the Gear Closet full panel and opens the Gear Optimizer full:
    // mountPanel unmounts the current panel, and opts.fullscreen keeps the
    // sheet full for the optimizer. Passes designingContext only when the
    // shell is actually in designing mode (mirrors the rail tab open).
    _onAll('.gc-open-optimizer', function () {
      var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
      if (insp && typeof insp.mountPanel === 'function') {
        var designing = !!(window.globalShellMode && window.globalShellMode.currentMode === 'designing');
        insp.mountPanel('gear-optimizer', designing ? { designingContext: true } : {}, { fullscreen: true });
        return;
      }
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gear-optimizer');
    });

    // ── View toggle (Card / Grid / List) ─────────────────────
    var cardViewBtn = slotEl.querySelector('.gc-ov-view-card') || slotEl.querySelector('.gc-ov-view-visual');
    var gridViewBtn = slotEl.querySelector('.gc-ov-view-grid');
    var tableViewBtn = slotEl.querySelector('.gc-ov-view-table') || slotEl.querySelector('.gc-ov-view-list');
    var visualEl = slotEl.querySelector('#gc-view-visual');
    var gridEl = slotEl.querySelector('#gc-view-grid');
    var tableEl = slotEl.querySelector('#gc-view-table');
    if ((cardViewBtn || gridViewBtn || tableViewBtn) && gridEl && tableEl && visualEl) {
      function setViewMode(mode, persist) {
        var isVisual = (mode === 'card' || mode === 'visual');
        var isGrid = (mode === 'grid');
        var isTable = (mode === 'table' || mode === 'list');
        visualEl.hidden = !isVisual;
        gridEl.style.display = isGrid ? 'grid' : 'none';
        if (isTable) tableEl.classList.add('gc-table-shown');
        else tableEl.classList.remove('gc-table-shown');
        _viewMode = isVisual ? 'visual' : isGrid ? 'grid' : 'table';
        if (cardViewBtn) cardViewBtn.setAttribute('aria-checked', isVisual ? 'true' : 'false');
        if (gridViewBtn) gridViewBtn.setAttribute('aria-checked', isGrid ? 'true' : 'false');
        if (tableViewBtn) tableViewBtn.setAttribute('aria-checked', isTable ? 'true' : 'false');
        // A restore must not rewrite the stored choice; only a user click does.
        if (persist !== false) _writePref('td_gc_view', _viewMode);
      }
      if (cardViewBtn) cardViewBtn.addEventListener('click', function () { setViewMode('visual'); });
      if (gridViewBtn) gridViewBtn.addEventListener('click', function () { setViewMode('grid'); });
      if (tableViewBtn) tableViewBtn.addEventListener('click', function () { setViewMode('table'); });
      // Already hydrated before the paint; apply the saved mode without
      // re-writing the key.
      setViewMode(_viewMode, false);
    }

    // ── Sort ────────────────────────────────────────────────────
    // Group-aware sorter: when the grid/table carry per-category headers,
    // items sort INSIDE their group (headers stay put — a Name sort never
    // scatters a category across the list). Sorting by Category also
    // reorders the groups by label. Returns false when no headers exist so
    // the caller falls back to the flat sort.
    function _sortGrouped(container, itemCls, key, desc) {
      desc = !!desc;
      var headers = container.querySelectorAll('.gc-group-hdr, .gc-group-row');
      if (!headers.length) return false;
      var children = Array.prototype.slice.call(container.children);
      var groups = [];
      var cur = null;
      for (var ci = 0; ci < children.length; ci++) {
        var ch = children[ci];
        if (ch.classList.contains('gc-group-hdr') || ch.classList.contains('gc-group-row')) {
          cur = { hdr: ch, items: [], block: null };
          groups.push(cur);
        } else if (cur && ch.classList.contains('gc-group-cards')) {
          // The grid keeps a leaf group's cards in one block (one block per
          // group): sort INSIDE the block and re-append the block under its
          // header, so a sort never unpicks the grouping.
          cur.block = ch;
          var blkKids = Array.prototype.slice.call(ch.children || []);
          for (var bk = 0; bk < blkKids.length; bk++) {
            if (blkKids[bk].classList && blkKids[bk].classList.contains(itemCls)) cur.items.push(blkKids[bk]);
          }
        } else if (cur && ch.classList.contains(itemCls)) {
          cur.items.push(ch);
        }
      }
      var cmp = function (a, b) {
        var va = a.getAttribute('data-' + key) || '';
        var vb = b.getAttribute('data-' + key) || '';
        var r = (key === 'weight') ? (parseFloat(va) - parseFloat(vb))
          : (key === 'temp') ? (_tempRank(va) - _tempRank(vb)) : va.localeCompare(vb);
        return desc ? -r : r;
      };
      // Sort by Category reorders FLAT category groups. The nested activity
      // tree keeps its own order (activities stay count-desc, children stay
      // taxonomy order): reordering a parent by label would detach it from the
      // activity it belongs to.
      if (key === 'cat' && _groupBy !== 'activity') {
        groups.sort(function (a, b) {
          var ga = (a.hdr.getAttribute && a.hdr.getAttribute('data-group')) || '';
          var gb = (b.hdr.getAttribute && b.hdr.getAttribute('data-group')) || '';
          var g = ga.localeCompare(gb);
          return desc ? -g : g;
        });
      }
      for (var g = 0; g < groups.length; g++) {
        groups[g].items.sort(cmp);
        container.appendChild(groups[g].hdr);
        var target = groups[g].block || container;
        for (var j = 0; j < groups[g].items.length; j++) target.appendChild(groups[g].items[j]);
        if (groups[g].block) container.appendChild(groups[g].block);
      }
      return true;
    }
    // Sort a container by the row's data-<key> attr; numeric for weight.
    function _flatSort(container, itemCls, key, desc) {
      var els = Array.prototype.slice.call(container.children);
      els.sort(function (a, b) {
        var va = a.getAttribute('data-' + key) || '';
        var vb = b.getAttribute('data-' + key) || '';
        var r = (key === 'weight') ? (parseFloat(va) - parseFloat(vb))
          : (key === 'temp') ? (_tempRank(va) - _tempRank(vb)) : va.localeCompare(vb);
        return desc ? -r : r;
      });
      els.forEach(function (c) { container.appendChild(c); });
    }
    function applySort(key, desc) {
      // `desc` arrives as a DIRECTION ('asc' | 'desc') from both callers —
      // `doSort` passes `dir` and the sticky re-apply passes
      // `_activeTableSort.dir`. `!!desc` read the string 'asc' as TRUE, so every
      // pass painted the header as descending: the first tap on Item / Model
      // set aria-sort="descending", turned the caret the wrong way, promised
      // "Sort … Z–A" and DOM-sorted the rows in reverse, while the model sort
      // that the repaint renders was ascending. Nothing ever showed A–Z, and a
      // second tap looked like no change (user report 2026-11-26: tapping a
      // header does not toggle A–Z / Z–A). Normalize the direction, never the
      // mere presence of a value.
      desc = (typeof desc === 'string') ? (desc === 'desc') : !!desc;
      // Reflect the active sort on the column headers. Plain tag scan + a
      // data-sort read, not `th[data-sort]`: the same lookup has to work in
      // the test sandbox, whose selector engine handles tags and classes but
      // not attribute selectors — and a binding that only exists in a browser
      // is a binding the test can never prove.
      var ths = slotEl.querySelectorAll('th');
      for (var hi = 0; hi < ths.length; hi++) {
        var sortKey = ths[hi].getAttribute ? ths[hi].getAttribute('data-sort') : '';
        if (!sortKey) continue;
        var isActive = sortKey === key;
        ths[hi].setAttribute('aria-sort', isActive ? (desc ? 'descending' : 'ascending') : 'none');
        if (ths[hi].classList) ths[hi].classList.toggle('sorted', isActive);
        // Name the NEXT click, not the current state: an inactive column starts
        // A–Z, the active one offers the opposite of where it now sits. Without
        // this the reverse direction existed only as a second click nobody was
        // told about (user request 2026-11-26: sort by a-z and z-a).
        // `isActive && !desc`, not `!(isActive && desc)`: the latter was only
        // "right" while `desc` was the truthy string 'asc' for BOTH directions,
        // so an ascending column promised the A–Z click it had just performed
        // (user report 2026-11-26: the header never named Z–A).
        var nextDesc = isActive && !desc;
        // The key follows the NEXT direction, like the wording does: a column
        // that will go descending on the next click must read Z–A, not A–Z.
        var action = _t(nextDesc ? 'panel.gearCloset.sortZtoA' : 'panel.gearCloset.sortAtoZ',
          nextDesc ? 'Sort {column} Z–A' : 'Sort {column} A–Z');
        var colText = ths[hi].getAttribute ? (ths[hi].getAttribute('data-sort-col') || '') : '';
        action = action.replace('{column}', colText);
        var baseTitle = ths[hi].getAttribute ? (ths[hi].getAttribute('data-sort-base') || '') : '';
        ths[hi].setAttribute('title', baseTitle ? (action + ' · ' + baseTitle) : action);
        ths[hi].setAttribute('aria-label', action);
      }
      if (gridEl && !_sortGrouped(gridEl, 'gc-card', key, desc)) _flatSort(gridEl, 'gc-card', key, desc);
      // EVERY rendered table, not just the first match: the condensed and full
      // sheets both draw the table, so `querySelector` sorted the hidden copy
      // while the one on screen kept its old row order (user report: the Item /
      // Model header updated aria-sort and sorted nothing).
      var tables = slotEl.querySelectorAll('#gc-view-table');
      for (var ti = 0; ti < tables.length; ti++) {
        var tbody = tables[ti].querySelector('tbody');
        if (!tbody) continue;
        if (!_sortGrouped(tbody, 'gc-table-row', key, desc)) _flatSort(tbody, 'gc-table-row', key, desc);
      }
      if (visualEl) {
        var visGridEl = slotEl.querySelector('#gc-view-visual .vis-grid');
        if (visGridEl) _flatSort(visGridEl, 'vis-card', key, desc);
      }
    }
    // Unified entry, and now the ONLY one (the ⋯ menu's radio sort is gone): a
    // header names a FIELD and toggles its direction, shown on the header itself
    // with aria-sort + ▲/▼. A new field starts ASCENDING; the same field flips.
    function doSort(field) {
      var dir = (_activeTableSort && _activeTableSort.field === field && _activeTableSort.dir === 'asc') ? 'desc' : 'asc';
      _activeTableSort = { field: field, dir: dir };
      _writePref('td_gc_sort', JSON.stringify(_activeTableSort));
      // The DOM pass is an optimisation of the re-render below, never a
      // precondition for it: if a view it walks is not on screen (a hidden table,
      // or the grouping the user just left), the model sort inside mount() still
      // has to run — otherwise the header updates aria-sort and nothing moves.
      try { applySort(field, dir); } catch (_) {}
      _syncClosetGroupHeaders(slotEl);
      // The model order is what every view renders (see _sortGroupItems), so
      // rebuild the panel: DOM shuffling alone left the rows of each group in
      // their old order (user report: the Item / Model header sorted nothing).
      mount(slotEl);
    }
    // ── Sortable column headers (user request: sort by ANY field) ──
    // Each sortable <th data-sort> toggles asc/desc on click. The last
    // chosen field/dir is kept in _activeTableSort so a re-render (inline
    // edit, add, group-by change) re-applies it below.
    var sortThs = [];
    var allThs = slotEl.querySelectorAll('th');
    for (var tsi = 0; tsi < allThs.length; tsi++) {
      if (allThs[tsi].getAttribute && allThs[tsi].getAttribute('data-sort')) sortThs.push(allThs[tsi]);
    }
    for (var thi = 0; thi < sortThs.length; thi++) {
      sortThs[thi].addEventListener('click', function () {
        doSort(this.getAttribute('data-sort'));
      });
    }
    // Re-apply any previously chosen sort after this mount's render + bind
    // (keeps a header sort sticky across re-renders, like the filters).
    if (_activeTableSort) {
      try { applySort(_activeTableSort.field, _activeTableSort.dir); } catch (_) {}
      _syncClosetGroupHeaders(slotEl);
    }

    // ── Group by (Category / Subcategory / Activity) ────────────
    // Re-renders with the new grouping. mount() reuses the cached gear
    // (slotEl._gearFetched is already set), so no refetch happens.
    var groupBtns = slotEl.querySelectorAll('.gc-group-cat, .gc-group-subcat, .gc-group-act, .gc-group-none');
    for (var gi = 0; gi < groupBtns.length; gi++) {
      groupBtns[gi].addEventListener('click', function () {
        var key = this.classList.contains('gc-group-cat') ? 'category'
          : this.classList.contains('gc-group-subcat') ? 'subcategory'
            : this.classList.contains('gc-group-none') ? 'none' : 'activity';
        if (_groupBy === key) return;
        _groupBy = key;
        _gcRegroupAnimPending = true;
        _writePref('td_gc_group', key);
        mount(slotEl);
      });
    }

    // ── Activity chip filter ───────────────────────────────────
    var actChips = slotEl.querySelectorAll('.gc-chip[data-activity]');
    for (var aci = 0; aci < actChips.length; aci++) {
      actChips[aci].addEventListener('click', function () {
        for (var x = 0; x < actChips.length; x++) actChips[x].classList.remove('active');
        this.classList.add('active');
        // Re-render through mount(): the selected chip becomes the grouping
        // lens, so cross-tagged items move under Running instead of staying
        // in the Walk group with their non-running siblings. mount snapshots
        // the new active chip and restores it after the rebuild.
        mount(slotEl);
      });
    }

    // ── Add item button ─────────────────────────────────────────
    var addBtn = slotEl.querySelector('#gc-add-item-full');
    if (addBtn) addBtn.addEventListener('click', _triggerAddItem);
    // Empty-state add buttons
    var emptyAddBtns = slotEl.querySelectorAll('.gc-empty-add');
    for (var ea = 0; ea < emptyAddBtns.length; ea++) {
      emptyAddBtns[ea].addEventListener('click', _triggerAddItem);
    }
    // Empty-state "Load defaults": the starter closet is already GENERATED, so
    // open the shared import dialog in defaults mode — no file picker — and let
    // its preview / progress / results path do the sync. The rows come from the
    // same globalGenerateSampleGearRows source the welcome flow and the importer
    // use, so there is no second catalog.
    var emptyDefaultsBtn = slotEl.querySelector('.gc-empty-defaults');
    if (emptyDefaultsBtn) {
      emptyDefaultsBtn.addEventListener('click', function () {
        if (emptyDefaultsBtn.disabled || _importJobBusy()) {
          try {
            if (typeof window.globalShowToast === 'function') {
              window.globalShowToast(_t('panel.gearCloset.importInProgress', 'An import is already running — the closet refreshes when it finishes.'), 'info');
            }
          } catch (_) {}
          return;
        }
        var openImport = (typeof window !== 'undefined'
          && typeof window.globalOpenOnboardingImportDialog === 'function')
          ? window.globalOpenOnboardingImportDialog : null;
        if (!openImport) {
          // A control that does nothing is worse than none: say why.
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('panel.gearCloset.loadDefaultsUnavailable',
              'Default data is unavailable right now. Reload and try again.'), 'warning');
          }
          return;
        }
        openImport({
          expectedType: 'gear',
          defaults: true,
          onComplete: function () {
            // Drop the cached gear payload BEFORE repainting: the import is the
            // cache-policy owner for getGearLibraryFull (3600s TTL), and without
            // this the re-read resolves from the pre-import empty copy. Then
            // remount the panel so the empty state is replaced by the rows that
            // were just written, without a page reload.
            try {
              if (typeof window.AppCache === 'object' && window.AppCache && typeof window.AppCache.clear === 'function') {
                window.AppCache.clear('getGearLibraryFull');
              }
              if (window.parent && window.parent !== window && window.parent.AppCache
                && typeof window.parent.AppCache.clear === 'function') {
                window.parent.AppCache.clear('getGearLibraryFull');
              }
            } catch (_) { /* cache seam is best-effort */ }
            try {
              var closetStore = window.gearClosetStore;
              if (closetStore && typeof closetStore.refresh === 'function') closetStore.refresh();
            } catch (_) { /* store seam is best-effort */ }
            _refreshAfterAdd();
          }
        });
      });
    }
    // ── ＋ on group headers: pre-fill the Add dialog with the group ──
    // (category + subcategory when grouping by subcategory — user request).
    // stopPropagation keeps it from tripping any header-level handling.
    var groupAdds = slotEl.querySelectorAll('.gc-add-in-group');
    for (var gai = 0; gai < groupAdds.length; gai++) {
      groupAdds[gai].addEventListener('click', function (e) {
        if (e) e.stopPropagation();
        _triggerAddInGroup(
          this.getAttribute('data-add-cat') || '',
          this.getAttribute('data-add-sub') || '',
          this.getAttribute('data-add-act') || ''
        );
      });
    }

    // ── Select all / selection counter / bulk bar ──────────────
    var selectAll = slotEl.querySelector('#gc-select-all');
    var searchSelectAll = slotEl.querySelector('#gc-select-all-search');
    var checkboxes = slotEl.querySelectorAll('.gc-item-checkbox');
    var selCountEl = slotEl.querySelector('#gc-selected-count');
    var bulkBar = slotEl.querySelector('#gc-bulk-bar');
    var bulkCountEl = slotEl.querySelector('#gc-bulk-count');
    var bulkWtEl = slotEl.querySelector('#gc-bulk-wt');
    var bulkSelectAll = slotEl.querySelector('#gc-bulk-select-all');
    // The item rows a group band owns: its descendants up to the next header of
    // the SAME or a HIGHER depth. Filtered-out rows are skipped, so "select
    // group" can never select something the reader cannot see.
    function _groupItemRows(groupRow) {
      var rows = [];
      if (!groupRow) return rows;
      var depth = Number(groupRow.getAttribute('data-gc-depth')) || 1;
      var sib = groupRow.nextElementSibling;
      while (sib) {
        if (sib.classList && sib.classList.contains('gc-group-row')) {
          if ((Number(sib.getAttribute('data-gc-depth')) || 1) <= depth) break;
        } else if (sib.classList && sib.classList.contains('gc-table-row')
          && (sib.style.display || '') !== 'none') {
          rows.push(sib);
        }
        sib = sib.nextElementSibling;
      }
      return rows;
    }

    function _groupItemCheckboxes(groupRow) {
      var out = [];
      var rows = _groupItemRows(groupRow);
      for (var r = 0; r < rows.length; r++) {
        var cb = rows[r].querySelector && rows[r].querySelector('.gc-item-checkbox[data-idx]');
        if (cb) out.push(cb);
      }
      return out;
    }

    // A group checkbox states the group: checked when every visible item in it
    // is selected, indeterminate when only some are. Recomputed after every
    // item change, so the band can never disagree with its rows.
    function syncGroupCheckboxes() {
      var groups = slotEl.querySelectorAll('.gc-group-checkbox');
      for (var g = 0; g < groups.length; g++) {
        var gb = groups[g];
        var cbs = _groupItemCheckboxes(gb.closest('tr'));
        var checked = 0;
        for (var i = 0; i < cbs.length; i++) { if (cbs[i].checked) checked++; }
        gb.checked = cbs.length > 0 && checked === cbs.length;
        gb.indeterminate = checked > 0 && checked < cbs.length;
      }
    }

    /** Is this element (or any container above it) painted out of view? The
     *  filters hide a row with `style.display`, and the grid / table / visual
     *  containers hide themselves the same way, so walking up is what makes
     *  "visible" mean what the reader sees — not merely "this copy is on". */
    function _isHiddenEl(el) {
      var node = el;
      while (node && node !== slotEl) {
        if (node.hidden === true) return true;
        if (node.style && String(node.style.display || '') === 'none') return true;
        node = node.parentNode || node.parentElement;
      }
      return false;
    }

    /** The filters are on when any of them can narrow the list. The quick
     *  filters and the findings lens hide rows without touching the chips, so
     *  reading only the search / chips would call a filtered list unfiltered. */
    function _filtersActive() {
      try {
        var si = slotEl.querySelector('#gc-panel-search');
        if (si && String(si.value || '').trim()) return true;
        var catChip = slotEl.querySelector('.gc-chip.active[data-cat]');
        if (catChip && String(catChip.getAttribute('data-cat') || 'all') !== 'all') return true;
        var actChip = slotEl.querySelector('.gc-chip.active[data-activity]');
        if (actChip && String(actChip.getAttribute('data-activity') || 'all') !== 'all') return true;
      } catch (_) { /* a fixture without chips is simply unfiltered */ }
      var qf = _gcQuickFilters;
      if (qf && (qf.lightweight || qf.heavy || qf.cold || qf.weightless || qf.noPhoto || qf.weightClass)) return true;
      return !!_recoFindApplied;
    }

    /** The THREE select-all controls say what they will do: "Select all" when
     *  the whole closet is on screen, "Select all visible" once a filter narrows
     *  it (user request 2026-11-26: "since we are filtering, select all should
     *  be applicable to the visible ones"). */
    function syncSelectAllCopy() {
      var visibleOnly = _filtersActive();
      var label = visibleOnly
        ? _t('panel.gearCloset.selectAllVisible', 'Select all visible')
        : _t('panel.gearCloset.selectAll', 'Select all');
      var title = visibleOnly
        ? _t('panel.gearCloset.selectAllVisibleTitle', 'Select all visible gear items')
        : _t('panel.gearCloset.selectAllTitle', 'Select all gear items');
      var bulkLbl = slotEl.querySelector('#gc-bulk-select-all-lbl');
      if (bulkLbl) bulkLbl.textContent = label;
      var boxes = [selectAll, bulkSelectAll, searchSelectAll];
      for (var b = 0; b < boxes.length; b++) {
        if (!boxes[b]) continue;
        boxes[b].title = title;
        // Both, deliberately: the property is the DOM's own reflection, and the
        // attribute is what a fixture/DOM shim can read back.
        boxes[b].setAttribute('title', title);
        boxes[b].setAttribute('aria-label', title);
      }
    }

    /** Unique item indices whose row is currently on screen (grid, table and
     *  visual copies of one item share an index). */
    function _visibleIdxSet() {
      var map = {};
      for (var c = 0; c < checkboxes.length; c++) {
        var cb = checkboxes[c];
        if (cb.classList && cb.classList.contains('gc-group-checkbox')) continue;
        var idxAttr = cb.getAttribute('data-idx');
        if (idxAttr === null || map[idxAttr]) continue;
        if (_isHiddenEl(cb)) continue;
        map[idxAttr] = cb.checked ? 'on' : 'off';
      }
      return map;
    }

    function updateCount() {
      var items = _readItems();
      var selectedMap = {};
      var tw = 0;

      for (var c = 0; c < checkboxes.length; c++) {
        var cb = checkboxes[c];
        // The group band's checkbox states its rows; it is not an item of the
        // closet and must not enter the selected map (it has no data-idx).
        if (cb.classList && cb.classList.contains('gc-group-checkbox')) continue;
        var idxAttr = cb.getAttribute('data-idx');
        var card = cb.closest('.gc-card');
        var visCard = cb.closest('.vis-card');
        var tr = cb.closest('tr');

        if (cb.checked) {
          if (card) card.classList.add('selected');
          if (visCard) visCard.classList.add('selected');
          if (tr) tr.classList.add('selected');
          if (idxAttr !== null && !selectedMap[idxAttr]) {
            selectedMap[idxAttr] = true;
            var idx = parseInt(idxAttr, 10);
            if (items[idx]) tw += (typeof items[idx].weight === 'number' && isFinite(items[idx].weight)) ? items[idx].weight : 0;
          }
        } else {
          if (card) card.classList.remove('selected');
          if (visCard) visCard.classList.remove('selected');
          if (tr) tr.classList.remove('selected');
        }
      }

      var selectedKeys = Object.keys(selectedMap);
      var selectedCount = selectedKeys.length;
      var totalItemsCount = items.length;

      if (selCountEl) {
        selCountEl.textContent = selectedCount;
        selCountEl.setAttribute('data-count', selectedCount);
      }
      if (bulkBar) bulkBar.hidden = selectedCount === 0;
      if (bulkCountEl) bulkCountEl.textContent = selectedCount;
      if (bulkWtEl) bulkWtEl.innerHTML = _t('panel.gearCloset.bulkTotal', 'Total: {weight}').replace('{weight}', _fmtWeight(tw));

      // The select-all boxes state the VISIBLE rows, so a filter that narrows
      // 111 items to 6 reads "all" once those 6 are ticked (user request
      // 2026-11-26). With no filter the sets are identical.
      var visibleMap = _visibleIdxSet();
      var visTotal = 0;
      var visChecked = 0;
      for (var vk in visibleMap) {
        if (!Object.prototype.hasOwnProperty.call(visibleMap, vk)) continue;
        visTotal++;
        if (visibleMap[vk] === 'on') visChecked++;
      }
      var isAllSelected = (visTotal > 0 && visChecked === visTotal);
      var isSomeSelected = (visChecked > 0 && visChecked < visTotal);
      if (visTotal === 0) {
        // Nothing on screen: the box cannot claim the closet is selected.
        isAllSelected = false;
        isSomeSelected = false;
      }

      if (bulkSelectAll) {
        bulkSelectAll.checked = isAllSelected;
        bulkSelectAll.indeterminate = isSomeSelected;
      }
      if (selectAll) {
        selectAll.checked = isAllSelected;
        selectAll.indeterminate = isSomeSelected;
      }
      if (searchSelectAll) {
        searchSelectAll.checked = isAllSelected;
        searchSelectAll.indeterminate = isSomeSelected;
      }
      syncGroupCheckboxes();
      syncSelectAllCopy();
    }

    function syncCheckboxGroup(targetCb) {
      // A GROUP checkbox selects/deselects every visible item in its band; it
      // is not a mirror of an item index.
      if (targetCb.classList && targetCb.classList.contains('gc-group-checkbox')) {
        var groupCbs = _groupItemCheckboxes(targetCb.closest('tr'));
        for (var gc = 0; gc < groupCbs.length; gc++) groupCbs[gc].checked = targetCb.checked;
        updateCount();
        return;
      }
      var idxAttr = targetCb.getAttribute('data-idx');
      if (idxAttr !== null) {
        for (var c = 0; c < checkboxes.length; c++) {
          if (checkboxes[c].getAttribute('data-idx') === idxAttr) {
            checkboxes[c].checked = targetCb.checked;
          }
        }
      }
      updateCount();
    }

    function toggleAll(chk) {
      for (var c = 0; c < checkboxes.length; c++) {
        var cb = checkboxes[c];
        // Group bands follow their rows (syncGroupCheckboxes); writing them here
        // too would let the select-all state fight the per-item state.
        if (cb.classList && cb.classList.contains('gc-group-checkbox')) continue;
        // The table header box is not an item.
        if (cb.getAttribute('data-idx') === null) continue;
        // FILTERED OUT IS NOT SELECTABLE: "select all" speaks for the rows the
        // reader can see (user request 2026-11-26: with 6 visible of 111 it
        // selected all 111). Selections already made stay as they are — a
        // filter must never silently drop a choice the user made.
        if (_isHiddenEl(cb)) continue;
        cb.checked = chk;
      }
      updateCount();
    }

    // Let a later filter pass re-read the selection state (defined here, where
    // the checkboxes live; `_applyClosetBrowseFilters` runs before this on the
    // first paint and after it on every filter change).
    slotEl._gcUpdateCount = updateCount;
    updateCount();

    if (selectAll) selectAll.addEventListener('change', function () { toggleAll(selectAll.checked); });
    if (bulkSelectAll) bulkSelectAll.addEventListener('change', function () { toggleAll(bulkSelectAll.checked); });
    if (searchSelectAll) searchSelectAll.addEventListener('change', function () { toggleAll(searchSelectAll.checked); });
    for (var c = 0; c < checkboxes.length; c++) {
      checkboxes[c].addEventListener('click', function (e) { e.stopPropagation(); });
      checkboxes[c].addEventListener('change', function () { syncCheckboxGroup(this); });
    }

    // ── Bulk delete & export ────────────────────────────────────
    function _getSelectedIndices() {
      var map = {};
      for (var c = 0; c < checkboxes.length; c++) {
        if (checkboxes[c].checked) {
          var idxAttr = checkboxes[c].getAttribute('data-idx');
          if (idxAttr !== null && !isNaN(idxAttr)) map[idxAttr] = true;
        }
      }
      return Object.keys(map).map(function (k) { return parseInt(k, 10); });
    }

    var bulkDel = slotEl.querySelector('.gc-bulk-delete');

    if (bulkDel) {
      bulkDel.addEventListener('click', function () {
        var items = _readItems();
        var toDeleteIndices = _getSelectedIndices();
        if (!toDeleteIndices.length) return;

        var targetItems = toDeleteIndices.map(function (idx) { return items[idx]; }).filter(Boolean);

        var executeDelete = function () {
          // Progress overlay
          var progressEl = document.createElement('div');
          progressEl.className = 'gc-delete-progress-overlay';
          progressEl.style.cssText = 'position:absolute;inset:0;background:rgba(15,23,42,0.92);backdrop-filter:blur(8px);z-index:999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:#f8fafc;font-weight:600;font-size:14px;';
          progressEl.innerHTML = '<div style="width:32px;height:32px;border:3px solid rgba(255,255,255,0.2);border-top-color:#38bdf8;border-radius:50%;animation:gcSpin 0.8s linear infinite;"></div>'
            + '<style>@keyframes gcSpin { to { transform: rotate(360deg); } }</style>'
            + '<div class="gc-progress-text" style="letter-spacing:0.02em;">Deleting 0 / ' + targetItems.length + ' items...</div>'
            + '<div style="width:220px;height:6px;background:rgba(255,255,255,0.12);border-radius:3px;overflow:hidden;"><div class="gc-progress-bar" style="width:0%;height:100%;background:linear-gradient(90deg,#38bdf8,#818cf8);transition:width 0.15s ease;"></div></div>';
          if (getComputedStyle(slotEl).position === 'static') {
            slotEl.style.position = 'relative';
          }
          slotEl.appendChild(progressEl);

          // 1. Remove from in-memory cache & localStorage
          var remaining = items.filter(function (it, idx) { return toDeleteIndices.indexOf(idx) === -1; });
          // TOMBSTONES, in the same synchronous block as the prune: the record
          // that these names must not come back is written with the removal it
          // describes, so a fetch that resolves later (a boot fetch, or one
          // already in flight) is filtered through it. Covers every branch of
          // this delete — batch, per-item and "no transport" — because they all
          // run after this point.
          _addDeleteTombstones(targetItems);
          window.cachedGearItems = remaining;
          try {
            // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
            // of this pair is a second owner of two keys that must stay in lockstep —
            // which is how a confirmed delete came back (67 gone, 53 on the next open).
            _persistCloset(remaining);
          } catch (e) {
            console.warn('[GearCloset] LocalStorage error:', e);
          }
          _notifyGearChanged();

          // PR-SEP-8c (audit D9): the GearRepository branch is GONE. It was
          // dead in the running app — nothing attaches window.GearRepository
          // there, and the only definition anywhere is the widget-preview
          // stub (src/components/WidgetsPanel.html:2300), which exposes ONLY
          // getAll(). So `deleteItem` / `createItem` / `save` were never
          // functions, and the branch guarded work that does not happen.
          //
          // That mattered beyond the dead bytes: the comment named a step
          // ("Remove from GearRepository") that a reader would look for in a
          // mirror which does not exist — and `cachedGearItems` is the only
          // local truth, which is exactly what D1, D2 and D10 lean on to look
          // like they worked. A claim of a second source is how the real one
          // stops being checked.
          // 2. (removed — see above)

          // 3. Clear browser AppCache for gear library
          try {
            if (window.AppCache) {
              if (typeof window.AppCache.invalidate === 'function') window.AppCache.invalidate('gear-import');
              if (typeof window.AppCache.clear === 'function') window.AppCache.clear('getGearLibraryFull');
            }
            if (window.parent && window.parent.AppCache) {
              if (typeof window.parent.AppCache.invalidate === 'function') window.parent.AppCache.invalidate('gear-import');
              if (typeof window.parent.AppCache.clear === 'function') window.parent.AppCache.clear('getGearLibraryFull');
            }
          } catch (_) { }

          // 4. Resolve API instance & extract item names
          var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);

          var itemNames = targetItems.map(_getItemName).filter(Boolean);

          var completed = 0;
          var total = itemNames.length || 1;

          function updateProgress(n) {
            completed += (n || 1);
            var pct = Math.min(100, Math.round((completed / total) * 100));
            var txt = progressEl.querySelector('.gc-progress-text');
            var bar = progressEl.querySelector('.gc-progress-bar');
            if (txt) txt.textContent = _t('panel.gearCloset.deletingProgress', 'Deleting {completed} / {total} items...').replace('{completed}', String(completed)).replace('{total}', String(total));
            if (bar) bar.style.width = pct + '%';
          }

          // PR-SEP-5 (D10): the names the server REFUSED. A bulk delete can


          // partially fail, and the ones that failed are still in the closet.


          var refusedNames = [];

          // Names whose delete the server REFUSED (an answer arrived and said
          // the row is not gone) live in `refusedNames` and are restored to the
          // closet. Names whose delete got NO USABLE ANSWER — a rejected or
          // aborted request, a timeout, a resolve with no `{ missing }` shape,
          // or no transport at all — are a different outcome and must NOT be
          // restored: the delete is still owed, the queued intent is still the
          // record of it, and the tombstone must keep hiding the row until a
          // real answer arrives. Treating the two as one is what un-hid a whole
          // bulk delete at page unload: the pending RPC aborted, the abort was
          // routed to the refusal restore, and the restore cleared every
          // tombstone while the server still held all 12 rows (measured: delete
          // 12 offline, reload → 12 rows back, 0 tombstones, 12 queued intents).
          var unconfirmedNames = [];


          var promises = [];
          if (api && itemNames.length > 1) {
            // ── ONE batch call for a multi-item delete ──────────────────
            //
            // This path used to fire one `deleteGearItemServer` per selected
            // item, all in parallel. Both stores then raced: `gear_items` is
            // per-document (safe), but the Gear Closet reads the ONE Master
            // Gear sheet document, whose removal is a read-modify-write — so
            // every call overwrote the previous one's result. Measured: 67
            // parallel calls left 66 of 67 rows in the sheet while every call
            // reported `persisted: true`; the items reappeared on the next
            // fetch (the user report this fixes).
            //
            // `bulkModifyGearLibraryCsvServer(names, 'delete')` already
            // existed, is allowlisted, and removes the rows in ONE guarded
            // write — so the race is gone by construction, and one request
            // replaces N. The server answers with `missing`: names that
            // matched no row (a name mismatch), which stay owed.
            //
            // Write-ahead intents are still recorded BEFORE the request, one
            // per name, so an app closed mid-flight still replays every owed
            // delete. Intents are cleared only for names the server did not
            // report missing.
            //
            // Selection is capped by the RPC's schema (5000 names). A larger
            // closet falls into the catch below: every name stays queued and
            // replays per item, so the delete is late rather than lost.
            var batchIntents = [];
            itemNames.forEach(function (nm) {
              var intentId = null;
              try {
                if (window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                  intentId = window.OfflineQueueService.enqueue('gear_item_delete', { name: nm });
                }
              } catch (_) {}
              batchIntents.push({ name: nm, id: intentId });
            });
            var batchDeletePromise = api.rpc('bulkModifyGearLibraryCsvServer', itemNames, 'delete')
              .then(function (res) {
                // ONLY AN ANSWER THAT STATES WHAT IT MATCHED CAN CONFIRM A
                // DELETE. The handler answers `{ removed, missing }`; a resolve
                // without that shape (a transport timeout that resolves empty,
                // an older server stub answering `{ success: true }`) used to
                // default `missing` to [] and therefore confirm EVERY name —
                // clearing the tombstones and dropping the queued intents while
                // the server had removed nothing.
                if (!res || typeof res !== 'object' || !Array.isArray(res.missing)) {
                  for (var uai = 0; uai < batchIntents.length; uai++) {
                    unconfirmedNames.push(batchIntents[uai].name);
                  }
                  updateProgress(itemNames.length);
                  return;
                }
                var missing = res.missing;
                var missingKeys = {};
                var confirmedNames = [];
                for (var mi = 0; mi < missing.length; mi++) {
                  missingKeys[String(missing[mi] == null ? '' : missing[mi]).toLowerCase().trim()] = true;
                }
                for (var bi = 0; bi < batchIntents.length; bi++) {
                  var entry = batchIntents[bi];
                  var key = String(entry.name == null ? '' : entry.name).toLowerCase().trim();
                  if (missingKeys[key]) {
                    // The server removed nothing for this name, so the delete
                    // is still owed: keep the queued intent and route the
                    // name into the same restore + toast + re-read machinery
                    // a rejected request reaches.
                    var stillOwed = (refusedNames || (refusedNames = []));
                    stillOwed.push(entry.name);
                    if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
                      globalThis._Logger.warn('[GearCloset] batch delete matched no server row', { name: entry.name });
                    }
                  } else {
                    // The server removed this row: the delete is CONFIRMED, so
                    // the name stops being owed a hiding. Collected (not
                    // written per name) so a 67-item delete is one write, and
                    // unconditional on the queue being available — a tombstone
                    // must clear even when no intent was ever recorded.
                    confirmedNames.push(entry.name);
                    if (entry.id && window.OfflineQueueService && typeof window.OfflineQueueService.remove === 'function') {
                      try { window.OfflineQueueService.remove(entry.id); } catch (_) {}
                    }
                  }
                }
                if (confirmedNames.length) _clearDeleteTombstones(confirmedNames);
                updateProgress(itemNames.length);
              })
              .catch(function () {
                // Transport failure / abort (closing or reloading the app
                // mid-flight): nothing was deleted server-side, so every name
                // stays owed — the intents stay queued AND the tombstones keep
                // hiding the rows. This is NOT a refusal: restoring the rows
                // here would clear the record and paint them all back on the
                // next boot, which is the reported "a few remaining items".
                for (var ci = 0; ci < batchIntents.length; ci++) {
                  unconfirmedNames.push(batchIntents[ci].name);
                }
                updateProgress(itemNames.length);
              });
            promises.push(batchDeletePromise);
          } else if (api && itemNames.length) {
            itemNames.forEach(function (nm) {
              // WRITE AHEAD, then send.
              //
              // Reported as: "the closet shows 0 after restarting, then a fetch
              // brings the previously deleted items back". The delete was never
              // lost — it was never FINISHED. The local prune is immediate and
              // persisted; the server delete was a fire-and-forget request, and
              // the queue was only reached from the FAILURE path. So closing
              // or reloading the app mid-flight aborted the request, nothing
              // rejected, no catch ran, and the intent evaporated with the tab.
              // The next boot then fetched the server's rows — which still had
              // the items — and put them back.
              //
              // So the intent is recorded BEFORE the request and cleared only
              // once the server confirms. The queue is then the durable record
              // of "this delete is still owed", and it is drained on boot and
              // whenever the handler registers (OfflineQueueService), so an
              // interrupted delete replays instead of evaporating.
              var intentId = null;
              try {
                if (window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                  intentId = window.OfflineQueueService.enqueue('gear_item_delete', { name: nm });
                }
              } catch (_) {}
              var p = api.rpc('deleteGearItemServer', nm)
                .then(function (res) {
                  // A resolve with no answer object is not a confirmation: the
                  // intent stays queued and the tombstone stays put (see
                  // `unconfirmedNames`). Only an explicit answer is judged.
                  if (!res || typeof res !== 'object') {
                    unconfirmedNames.push(nm);
                    updateProgress();
                    return;
                  }
                  // The intent is cleared ONLY when the server actually
                  // removed the row. `persisted: false` means it matched
                  // nothing, so the delete is still owed and the queued intent
                  // must survive — which is why this is an `if` on success and
                  // not an unconditional remove.
                  if (!(res && res.persisted === false) && intentId
                      && window.OfflineQueueService && typeof window.OfflineQueueService.remove === 'function') {
                    try { window.OfflineQueueService.remove(intentId); } catch (_) {}
                  }
                  // A RESOLVED promise is not a deleted item. The server now
                  // computes `persisted` instead of asserting it, because a
                  // delete that matched no row in either store used to look
                  // exactly like a successful one: the panel pruned its local
                  // copy, showed nothing, logged nothing, and the item came
                  // back on the next fetch.
                  //
                  // D10's restore path could not catch that, because it only
                  // ever ran on a REJECTION. This is the same refusal, found
                  // one layer earlier — so it joins the same list and gets the
                  // same restore, toast and queue.
                  if (res && res.persisted === false) {
                    if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                      try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
                    }
                    var notFound = (refusedNames || (refusedNames = []));
                    notFound.push(nm);
                    if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
                      globalThis._Logger.warn('[GearCloset] delete matched no server row', { name: nm });
                    }
                  }
                  updateProgress();
                })
                .catch(function (err) {
                  // Transport failure / abort. The enqueue keeps the user's
                  // intent, and the name goes to `unconfirmedNames` rather than
                  // the refusal list: the row is still OWED a deletion, so the
                  // tombstone must keep hiding it instead of the finally block
                  // restoring it and releasing the record.
                  if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                    try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
                  }
                  unconfirmedNames.push(nm);
                  updateProgress();
                });
              promises.push(p);
            });
          } else if (itemNames.length) {
            itemNames.forEach(function (nm) {
              if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
              }
            });
          }

          Promise.all(promises).finally(function () {
            if (progressEl.parentNode) progressEl.parentNode.removeChild(progressEl);
            // PR-SEP-5 (D10): a PARTIAL failure must not be rendered as a
            // finished delete. If anything was refused, put those items back and
            // CLEAR the fetch flag so the next mount re-reads the server's real
            // state — setting it true here is what let a failed bulk delete stand
            // as a completed one for the rest of the session.
            if (refusedNames && refusedNames.length) {
              var byName = {};
              for (var ri = 0; ri < refusedNames.length; ri++) {
                byName[String(refusedNames[ri] || '').trim().toLowerCase()] = true;
              }
              var restore = _readItems().filter(function (it) {
                var n = String((it && (it.name || it.item || it.displayName)) || '').trim().toLowerCase();
                return !byName[n];
              });
              // The server REFUSED these, so the delete is void: release the
              // record that hides them. Without this the strict paint filter
              // would keep the items we are about to restore off screen — and
              // re-restoring them on every fetch.
              _clearDeleteTombstones(refusedNames);
              window.cachedGearItems = restore;
              // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
              // of this pair is a second owner of two keys that must stay in lockstep —
              // which is how a confirmed delete came back (67 gone, 53 on the next open).
              _persistCloset(restore);
              _notifyGearChanged();
              slotEl._gearFetched = false;
              mount(slotEl);
              var lbl = refusedNames.length === 1
                ? '"' + refusedNames[0] + '"'
                : refusedNames.length + ' items';
              if (typeof window.globalShowToast === 'function') {
                window.globalShowToast(_t('panel.gearCloset.deleteQueued', 'Could not delete {lbl} yet. They are still in your closet and the deletes are queued.').replace('{lbl}', lbl), 'error');
              }
              if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
                globalThis._Logger.warn('[GearCloset] bulk delete partially refused; items restored', { count: refusedNames.length });
              }
              return;
            }
            if (unconfirmedNames && unconfirmedNames.length) {
              // The delete is still OWED. The local prune and the tombstone that
              // hides the rows both stay, and the intents stay queued, so the
              // replay finishes it; nothing is restored and nothing is released.
              // The re-read is allowed (flag cleared) so a place the server did
              // delete is reflected, but the tombstone filter keeps every owed
              // row out of the paint.
              slotEl._gearFetched = false;
              mount(slotEl);
              var pendingLbl = unconfirmedNames.length === 1
                ? '"' + unconfirmedNames[0] + '"'
                : unconfirmedNames.length + ' items';
              if (typeof window.globalShowToast === 'function') {
                window.globalShowToast(_t('panel.gearCloset.deletePendingSync', 'Could not reach the server yet. The deletes are queued and will finish when it answers. ({lbl})').replace('{lbl}', pendingLbl), 'error');
              }
              if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
                globalThis._Logger.warn('[GearCloset] bulk delete unanswered; still owed and hidden', { count: unconfirmedNames.length });
              }
              return;
            }
            slotEl._gearFetched = true;
            mount(slotEl);
            // A completed delete leaves no visible trace once the panel
            // re-mounts, so the destructive action confirms itself with the
            // count (user request: a toast after deleting). Partial failures
            // returned above with the restore toast instead.
            if (typeof window.globalShowToast === 'function') {
              // NOT named after the server's delete-response count field: the
              // panel deliberately does not read that field (see the premise in
              // GearClosetPanel.delete-persisted.tests.js). This is the count of
              // rows the batch asked to delete.
              var deletedN = targetItems.length;
              window.globalShowToast(deletedN === 1
                ? _t('panel.gearCloset.bulkDeletedOne', '✅ Item deleted')
                : _t('panel.gearCloset.bulkDeletedMany', '✅ {n} items deleted').replace('{n}', String(deletedN)),
                'success');
            }
          });
        };

        var _delN = targetItems.length;
        var confirmOpts = {
          title: _delN === 1
            ? _t('panel.gearCloset.deleteBulkTitleOne', 'Delete 1 item?')
            : _t('panel.gearCloset.deleteBulkTitleMany', 'Delete {n} items?').replace('{n}', String(_delN)),
          message: _t('panel.gearCloset.deleteBulkMsg', 'Selected gear items will be permanently removed from your Gear Closet.'),
          confirmLabel: _t('common.delete', 'Delete'),
          cancelLabel: _t('common.cancel', 'Cancel'),
          onConfirm: executeDelete
        };

        if (typeof window.globalShowDeleteConfirmModal === 'function') {
          window.globalShowDeleteConfirmModal(confirmOpts);
        } else if (typeof window.globalShowConfirmDialogV2 === 'function') {
          window.globalShowConfirmDialogV2(confirmOpts);
        } else if (typeof window.globalShowConfirmDialog === 'function') {
          window.globalShowConfirmDialog(confirmOpts);
        } else {
          executeDelete();
        }
      });
    }

    var bulkExp = slotEl.querySelector('.gc-bulk-export');
    if (bulkExp) {
      bulkExp.addEventListener('click', function () {
        var items = _readItems();
        var selIndices = _getSelectedIndices();
        var selectedItems = selIndices.map(function (idx) { return items[idx]; }).filter(Boolean);
        _openGearExport(selectedItems);
      });
    }

    // ── Group headers: hide any header whose items are all hidden (search
    // / category-chip filters), so an empty category never leaves a bare
    // header behind.
    // Delegates to the module-level sync so filter/search/sort all keep the
    // per-group SHOWN counters (and empty-group hiding) correct. Kept as a
    // thin wrapper for the historical intra-bind call sites.
    function _syncGroupHeaders() {
      _syncClosetGroupHeaders(slotEl);
    }

    // The no-results state's Clear button is painted with the list at mount,
    // so it is bound here like the other static controls.
    var noResClearBtns = slotEl.querySelectorAll('.gc-no-results-clear');
    for (var nrc = 0; nrc < noResClearBtns.length; nrc++) {
      noResClearBtns[nrc].addEventListener('click', function () { _clearClosetFilters(slotEl); });
    }

    // ── Search + quick filters (ONE predicate) ─────────────────
    // Search, category and the quick filters all narrow the same rows. They
    // used to each write display on their own dimension, so the last control
    // clicked won; _applyClosetBrowseFilters composes them instead.
    var searchInput = slotEl.querySelector('#gc-panel-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        _applyClosetBrowseFilters(slotEl);
      });
      // Escape is the keyboard twin of the field's own ✕, with the same three
      // effects (clear, re-filter, release focus) — the contract the pack's
      // search and the optimizer's search share (user request: "escape to close
      // and unify search close").
      searchInput.addEventListener('keydown', function (e) {
        if (!e || e.key !== 'Escape') return;
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        searchInput.value = '';
        _applyClosetBrowseFilters(slotEl);
        var ecb = slotEl.querySelector('#gc-search-clear');
        if (ecb) ecb.hidden = true;
        _updateFilterStatus(slotEl);
        if (typeof searchInput.blur === 'function') searchInput.blur();
      });
      var clearBtn = slotEl.querySelector('#gc-search-clear');
      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          searchInput.value = '';
          _applyClosetBrowseFilters(slotEl);
          if (typeof searchInput.focus === 'function') searchInput.focus();
        });
      }
    }

    // ── Quick Filters pill (optimizer parity) ──────────────────
    var filterPill = slotEl.querySelector('#gc-filter-pill');
    var filterMenu = slotEl.querySelector('#gc-filter-menu');
    var filterBadge = slotEl.querySelector('#gc-filter-badge');
    function syncFilterBadge() {
      var n = _gcFilterCount();
      if (filterBadge) {
        if (n > 0) { filterBadge.hidden = false; filterBadge.textContent = String(n); }
        else { filterBadge.hidden = true; filterBadge.textContent = '0'; }
      }
    }
    if (filterPill && filterMenu) {
      filterPill.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var willOpen = filterMenu.hidden;
        filterMenu.hidden = !willOpen;
        filterPill.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      });
      var filterItems = filterMenu.querySelectorAll('[data-filter]');
      for (var fi = 0; fi < filterItems.length; fi++) {
        (function (item) {
          function toggleFilter() {
            var key = item.getAttribute('data-filter');
            if (!(key in _gcQuickFilters)) return;
            _gcQuickFilters[key] = !_gcQuickFilters[key];
            item.classList.toggle('active', _gcQuickFilters[key]);
            item.setAttribute('aria-checked', String(_gcQuickFilters[key]));
            syncFilterBadge();
            _writePref('td_gc_quick_filters', JSON.stringify(_gcQuickFilters));
            _applyClosetBrowseFilters(slotEl);
          }
          // The row is a checkbox AND hosts a number input; a click or key
          // aimed at the input belongs to the input, not to the toggle.
          function fromThresholdInput(e) {
            var t = e && e.target;
            return !!(t && t.classList && t.classList.contains('gc-filter-thr'));
          }
          item.addEventListener('click', function (e) {
            if (fromThresholdInput(e)) return;
            if (e && e.stopPropagation) e.stopPropagation();
            toggleFilter();
          });
          item.addEventListener('keydown', function (e) {
            if (fromThresholdInput(e)) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggleFilter();
            }
          });
        })(filterItems[fi]);
      }

      // Weight class: one filter, three mutually exclusive choices. Clicking
      // the active choice clears the filter; choosing another moves it.
      var classBtns = filterMenu.querySelectorAll('[data-weight-class-opt]');
      function syncClassBtns() {
        for (var ci = 0; ci < classBtns.length; ci++) {
          var on = _gcQuickFilters.weightClass === classBtns[ci].getAttribute('data-weight-class-opt');
          classBtns[ci].setAttribute('aria-pressed', String(on));
          classBtns[ci].classList.toggle('active', on);
        }
      }
      for (var cbi = 0; cbi < classBtns.length; cbi++) {
        (function (btn) {
          btn.addEventListener('click', function (e) {
            if (e && e.stopPropagation) e.stopPropagation();
            var cls = btn.getAttribute('data-weight-class-opt');
            _gcQuickFilters.weightClass = _gcQuickFilters.weightClass === cls ? null : cls;
            syncClassBtns();
            syncFilterBadge();
            _writePref('td_gc_quick_filters', JSON.stringify(_gcQuickFilters));
            _applyClosetBrowseFilters(slotEl);
          });
        })(classBtns[cbi]);
      }
    }

    // Editable thresholds: clamp on change, persist to the key the Gear
    // Optimizer reads too, and re-run the one predicate so the visible set
    // follows the new limit immediately.
    var thrInputs = slotEl.querySelectorAll('.gc-filter-thr');
    for (var ti = 0; ti < thrInputs.length; ti++) {
      (function (inp) {
        inp.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
        });
        inp.addEventListener('change', function () {
          var key = inp.getAttribute('data-thr');
          if (!(key in _gcThresholds)) return;
          _gcThresholds[key] = _gcClampThr(key, inp.value);
          inp.value = String(_gcThresholds[key]);
          _gcWriteThresholds();
          _applyClosetBrowseFilters(slotEl);
        });
      })(thrInputs[ti]);
    }

    // ── Category chip filter ────────────────────────────────────
    // Only chips that carry data-cat (category + All) belong here — the
    // activity chips are ALSO .gc-chip and live in the same browse row; do
    // not reset their selection when changing category.
    var chips = slotEl.querySelectorAll('.gc-chip[data-cat]');
    for (var chi = 0; chi < chips.length; chi++) {
      chips[chi].addEventListener('click', function () {
        var selCat = this.getAttribute('data-cat');
        if (selCat === null) return; // defensive
        for (var x = 0; x < chips.length; x++) chips[x].classList.remove('active');
        this.classList.add('active');
        _applyClosetBrowseFilters(slotEl);
      });
    }

    // ── Edit buttons ────────────────────────────────────────────
    var editBtns = slotEl.querySelectorAll('.gc-edit-item-btn');
    for (var ei = 0; ei < editBtns.length; ei++) {
      editBtns[ei].addEventListener('click', function (e) {
        e.stopPropagation();
        var idx = parseInt(this.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        _openEditForm(item, idx, slotEl);
      });
    }

    // ── Inline table editing ────────────────────────────────────
    // Pencil buttons on Name/Brand/Weight cells open a small inline editor.
    var inlineBtns = slotEl.querySelectorAll('.gc-td-inline-edit');
    for (var ile = 0; ile < inlineBtns.length; ile++) {
      inlineBtns[ile].addEventListener('click', function (e) {
        e.stopPropagation();
        var target = e && e.target;
        var act = (target && target.closest) ? target.closest('[data-gc-act-trigger]') : null;
        if (act && this.getAttribute('data-gc-inline') === 'name') {
          _beginActivityInlineEdit(slotEl, this);
          return;
        }
        _beginInlineEdit(slotEl, this);
      });
    }
    // ── Table photo thumbnails open the image preview overlay ──
    // Tapping the item's photo chip (when it has one) opens the shared image
    // viewer (user request) — same preview the detail's "View Image" uses.
    var tableImgVisuals = slotEl.querySelectorAll('.gc-td-name-visual');
    for (var tiv = 0; tiv < tableImgVisuals.length; tiv++) {
      tableImgVisuals[tiv].addEventListener('click', function (e) {
        e.stopPropagation();
        var imgUrl = this.getAttribute('data-gc-img');
        var imgName = this.getAttribute('data-gc-img-name') || '';
        if (imgUrl && typeof window.globalShowImagePreview === 'function') {
          window.globalShowImagePreview(imgUrl, imgName, e);
        }
      });
    }
    // ── Card click → detail view ───────────────────────────────
    var cards = slotEl.querySelectorAll('.gc-card');
    for (var ci = 0; ci < cards.length; ci++) {
      cards[ci].addEventListener('click', function (e) {
        if (e.target.closest('input[type="checkbox"]') || e.target.closest('.gc-card-edit')) return;
        var idx = parseInt(this.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        if (item) _openDetailPanel(item, idx);
      });
    }

    // ── Table row click → detail view ──────────────────────────
    var tableRows = slotEl.querySelectorAll('.gc-table-row');
    for (var tri = 0; tri < tableRows.length; tri++) {
      tableRows[tri].addEventListener('click', function (e) {
        // The in-cell editor (input + ✓/✕ controls) lives inside the row —
        // its clicks must never bubble into this detail-opener.
        if (e.target.closest('input[type="checkbox"]') || e.target.closest('.gc-table-edit-btn')
          || e.target.closest('.gc-inline-editor, .gc-inline-editor-act')
          || e.target.closest('.gc-temp-popover, .gc-temp-edit-btn')) return;
        var checkbox = this.querySelector('.gc-item-checkbox');
        if (!checkbox) return;
        var idx = parseInt(checkbox.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        if (item) _openDetailPanel(item, idx);
      });
    }

    // ── Visual card click → detail view ────────────────────────
    var visCards = slotEl.querySelectorAll('.vis-card');
    for (var vci = 0; vci < visCards.length; vci++) {
      visCards[vci].addEventListener('click', function () {
        var idx = parseInt(this.getAttribute('data-idx'), 10);
        var items = _readItems();
        var item = items[idx];
        if (item) _openDetailPanel(item, idx);
      });
    }

    // ── Visual grid / carousel sub-mode ────────────────────────
    var modeGridBtn = slotEl.querySelector('#gc-visual-mode-grid');
    var modeCarBtn = slotEl.querySelector('#gc-visual-mode-carousel');
    var visGridSect = slotEl.querySelector('#gc-visual-grid-sect');
    var visCarSect = slotEl.querySelector('#gc-visual-carousel-sect');
    if (modeGridBtn && modeCarBtn && visGridSect && visCarSect) {
      function setVisualMode(isCarousel) {
        visGridSect.hidden = isCarousel;
        visCarSect.hidden = !isCarousel;
        modeGridBtn.classList.toggle('active', !isCarousel);
        modeCarBtn.classList.toggle('active', isCarousel);
        try { window.localStorage.setItem('td_gc_visual_mode', isCarousel ? 'carousel' : 'grid'); } catch (_) { }
      }
      modeGridBtn.addEventListener('click', function () { setVisualMode(false); });
      modeCarBtn.addEventListener('click', function () { setVisualMode(true); });
      try { if (window.localStorage.getItem('td_gc_visual_mode') === 'carousel') setVisualMode(true); } catch (_) { }
    }

    // ── Carousel arrows (‹ › per track) ────────────────────────
    var carArrows = slotEl.querySelectorAll('.carousel-arrow');
    for (var ca = 0; ca < carArrows.length; ca++) {
      carArrows[ca].addEventListener('click', function () {
        var track = slotEl.querySelector('#gc-car-track-' + this.getAttribute('data-car-track'));
        if (!track) return;
        var dir = this.classList.contains('carousel-arrow--prev') ? -1 : 1;
        var card = track.querySelector('.vis-card');
        var step = (card && card.offsetWidth) ? card.offsetWidth + 14 : 280;
        if (typeof track.scrollBy === 'function') track.scrollBy({ left: dir * step, behavior: 'smooth' });
      });
    }

    // Keyboard shortcuts live on the module-level document listener (see
    // _bindDocumentListeners) so remounts never stack duplicate handlers.
  }

  // After an edit-save the OPEN read-only detail subpanel must show the new
  // data (previously only the grid remounted, leaving stale HTML behind).
  // The dialog's save callback delivers the edited item, so we merge it into
  // the cache at the same index, remount the grid, and re-render the open
  // gear-detail subpanel body in place (its actions are document-delegated,
  // so no re-wiring is needed).
  function _refreshDetailSubpanel(item, idx) {
    var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
    if (!insp || !item) return;
    var c = insp.container || (typeof document !== 'undefined' && typeof document.querySelector === 'function' ? document.querySelector('#shell-inspector') : null);
    if (!c) return;
    var overlay = c.querySelector('[data-subpanel="gear-detail"]');
    if (!overlay) return;
    var bodyEl = overlay.querySelector('.insp-subpanel-body');
    if (!bodyEl) return;
    var built = _buildDetailHtml(item, idx);
    bodyEl.innerHTML = built.html;
    var titleEl = overlay.querySelector('.insp-subpanel-title');
    if (titleEl) titleEl.textContent = item.name || item.displayName || 'Gear Item';
    var iconEl = overlay.querySelector('.insp-subpanel-icon');
    // The icon is MARKUP (a subcategory SVG), not text. textContent serialized
    // it as visible `&lt;svg…` in the head after an edit-save (user report).
    // `built.icon` is internal, trusted icon markup — never item/user input.
    if (iconEl && built.icon) iconEl.innerHTML = built.icon;
    // Re-render the pinned footer (it carries the item index, so an edit
    // after open must refresh it with the new payload). The head now
    // holds only the ✕ close button — headerActions is empty by design,
    // so the refresh below strips any stale head actions instead of
    // re-adding them. It must NOT rebuild the ✕ close button (see the
    // inline comment — that was a user-reported dead-close bug).
    var actionsEl = overlay.querySelector('.insp-subpanel-head-actions');
    if (actionsEl) {
      // Re-render ONLY the action part: the ✕ close button that follows it
      // was bound by shell's openSubPanel at open time (its handler lives on
      // THAT node). A wholesale innerHTML swap destroys the live node and
      // leaves a replica with NO listener — the subpanel could then never
      // be closed again (user report: after editing from the detail, the
      // right panel got stuck open). Preserve the existing button and slip
      // the fresh actions in before it.
      var keepBtn = null;
      var kids = Array.prototype.slice.call((actionsEl.children || []));
      for (var ki = 0; ki < kids.length; ki++) {
        if (kids[ki].getAttribute && kids[ki].getAttribute('data-subpanel-close') === 'true') { keepBtn = kids[ki]; break; }
      }
      var canPreserve = !!keepBtn
        && typeof actionsEl.insertBefore === 'function'
        && typeof keepBtn.previousSibling !== 'undefined'
        && typeof keepBtn.nextSibling !== 'undefined';
      if (canPreserve) {
        var staleNode = keepBtn.previousSibling;
        while (staleNode) {
          var doomed = staleNode;
          staleNode = staleNode.previousSibling;
          try { if (typeof actionsEl.removeChild === 'function') actionsEl.removeChild(doomed); } catch (_r) {}
        }
        var holder = (typeof document !== 'undefined' && typeof document.createElement === 'function') ? document.createElement('span') : null;
        if (holder) {
          holder.innerHTML = built.headerActions;
          var freshNode = holder.firstChild;
          while (freshNode) {
            var nextN = freshNode.nextSibling;
            try { actionsEl.insertBefore(freshNode, keepBtn); } catch (_f) {}
            freshNode = nextN;
          }
        }
      } else {
        // No surviving node (or a non-browser test DOM): keep the old full
        // swap, but RE-BIND the replacement close button so it never dangles.
        actionsEl.innerHTML = built.headerActions
          + '<button type="button" class="insp-subpanel-close" data-subpanel-close="true" aria-label="' + _esc(_t('panel.gearCloset.close', 'Close')) + '">✕</button>';
        var freshClose = actionsEl.querySelector('.insp-subpanel-close');
        if (freshClose && typeof freshClose.addEventListener === 'function') {
          freshClose.addEventListener('click', function (e) {
            if (e) e.stopPropagation();
            var ins = (typeof window !== 'undefined') ? window.globalRightInspector : null;
            if (ins && typeof ins.closeSubPanel === 'function') {
              // No closure over the original key listener here, so drop the
              // top overlay directly; the stale keydown handler self-neuters
              // (its `top === overlay` guard fails after removal).
              var cont = ins.container;
              if (cont && typeof cont.querySelector === 'function') {
                var top = cont.querySelector('.insp-subpanel-overlay:last-of-type');
                if (top && top.parentNode) top.parentNode.removeChild(top);
              }
            }
          });
        }
      }
    }
    var footerEl = overlay.querySelector('.insp-subpanel-footer');
    if (footerEl && built.footerActions) {
      footerEl.innerHTML = built.footerActions;
    }
  }

  // ── Inline table editing ────────────────────────────────────────
  // The table's Name / Brand / Weight cells get a pencil (user request: edit
  // in place without opening the full dialog); the Type badge cycles
  // Base → Worn → Consumable on click. Every committed change persists
  // through the SAME server RPC the full GearEditDialog uses
  // (editGearItemServer = originalName + updatedItem in the dialog's field
  // vocabulary) so an inline edit survives a reload — plus an optimistic local
  // merge + re-render (without a server re-fetch, so the hot change isn't
  // clobbered by a stale read).
  function _itemToEditVocabulary(item) {
    var wtype = (typeof item.markedAsWeightType === 'number')
      ? item.markedAsWeightType : (item.isWorn ? 1 : (item.isConsumable ? 2 : 0));
    return {
      brand: item.brand || '',
      category: item.category || '',
      subcategory: Array.isArray(item.subcategory) ? item.subcategory.join(';') : String(item.subcategory || ''),
      description: item.description || item.desc || '',
      imageUrl: item.imageUrl || item.imgUrl || '',
      item: item.name || item.item || item.displayName || '',
      listSubtitle: item.displayName || '',
      listTitle: item.listTitle || '',
      markedAsWeightType: wtype,
      isBackpack: item.isBackpack === true ? true : undefined,
      capacityL: item.capacityL != null ? item.capacityL : undefined,
      comfortWeightG: item.comfortWeightG != null ? item.comfortWeightG : undefined,
      // The optional declared pack ZONE. Undefined means "no opinion", which is
      // NOT the same as an empty string: the map derives a zone from the layer
      // class instead of the user overriding it.
      packZone: item.packZone != null ? item.packZone : undefined,
      price: item.price || '',
      quantity: (typeof item.quantity === 'number' && isFinite(item.quantity)) ? item.quantity : 1,
      unit: item.unit || 'g',
      url: item.url || '',
      bestForTemp: item.bestForTemp || 'any',
      bestForActivity: item.bestForActivity || 'any',
      weight: (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0,
      tags: Array.isArray(item.tags) ? item.tags.slice() : []
    };
  }

  // patch is in closet-key terms ({ name? | brand? | weight? |
  // markedAsWeightType? }). Updates the local cache/localStorage, re-renders
  // from memory (no refetch → filters/sort persist), notifies subscribers,
  // then fires the server RPC best-effort.
  function _gcCaptureScroll(slotEl) {
    var nodes = [];
    var el = slotEl;
    while (el && el !== (typeof document !== 'undefined' ? document.body : null)) {
      try { if (el.scrollTop > 0) nodes.push({ el: el, top: el.scrollTop }); } catch (_) {}
      el = el.parentElement || null;
    }
    return nodes;
  }
  function _gcRestoreScroll(nodes) {
    if (!nodes || !nodes.length) return;
    for (var i = 0; i < nodes.length; i++) {
      try { if (nodes[i] && nodes[i].el) nodes[i].el.scrollTop = nodes[i].top; } catch (_) {}
    }
  }

  function _persistInlineEdit(slotEl, idx, patch) {
    var items = _readItems();
    var it = items[idx];
    if (!slotEl || !it || !patch) return;
    var originalName = String(it.name || it.item || '');
    // PR-SEP-4b (audit D3): the local cache is mutated BEFORE the server is
    // asked, so a refusal has to be able to put the original item back. Without
    // this handle the local state stays diverged from the server and the rename
    // silently disappears at the next fetch instead of telling anyone.
    var originalItem = it;
    var vocab = _itemToEditVocabulary(it);
    var merged = {};
    for (var k in it) merged[k] = it[k];
    if ('name' in patch) { var nv = String(patch.name).trim(); vocab.item = nv; merged.name = nv; merged.item = nv; merged.displayName = nv; }
    if ('brand' in patch) { vocab.brand = patch.brand; merged.brand = patch.brand; }
    if ('weight' in patch) { vocab.weight = patch.weight; merged.weight = patch.weight; }
    if ('markedAsWeightType' in patch) {
      vocab.markedAsWeightType = patch.markedAsWeightType;
      merged.markedAsWeightType = patch.markedAsWeightType;
      merged.isWorn = patch.markedAsWeightType === 1;
      merged.isConsumable = patch.markedAsWeightType === 2;
    }
    if ('bestForTemp' in patch) {
      vocab.bestForTemp = patch.bestForTemp;
      merged.bestForTemp = patch.bestForTemp;
    }
    if ('bestForActivity' in patch) {
      vocab.bestForActivity = patch.bestForActivity;
      merged.bestForActivity = patch.bestForActivity;
    }
    items[idx] = merged;
    window.cachedGearItems = items;
    try {
      // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
      // of this pair is a second owner of two keys that must stay in lockstep —
      // which is how a confirmed delete came back (67 gone, 53 on the next open).
      _persistCloset(items);
    } catch (_) { /* best-effort — never break the edit */ }
    _notifyGearChanged();
    // Re-render from memory WITHOUT a server re-fetch: mount's fetch block is
    // keyed on _gearFetched, and we leave it true here so the fresh data (and
    // the preserved filters from the mount snapshot/restore) come from cache.
    var scroll = _gcCaptureScroll(slotEl);
    mount(slotEl);
    _gcRestoreScroll(scroll);
    if (window.API && typeof window.API.rpc === 'function' && originalName) {
      window.API.rpc('editGearItemServer', originalName, vocab)
        .then(function (res) {
          // PR-SEP-4b (audit D3): the server now REFUSES a rename onto a name
          // you already own, because the two stores used to disagree about the
          // collision — gear_items merged to one document while the sheets
          // mirror kept a second row with the same name — and
          // removeRowsFromMasterGearSheet drops EVERY row matching a name, so
          // deleting the renamed item later took the unrelated one with it.
          // "I renamed one thing and later deleted it and an unrelated item
          // vanished too."
          //
          // A refusal here is NOT a warning: the local cache has already been
          // mutated, so the edit is rolled back to exactly what it was and the
          // user is told. Rolling back is the whole point — leaving the local
          // copy renamed means the closet shows a name the server never accepted.
          if (res && res.duplicate) {
            _rollbackInlineRename(slotEl, idx, originalItem, res.existingName || res.name);
          }
        })
        .catch(function (err) {
          // PR-SEP-5b (D6): this was a console.warn, so an offline edit was
          // applied to the local cache, announced by _notifyGearChanged, and
          // then silently discarded at the next fetch. The user had no way to
          // know the change was not going to survive.
          //
          // The edit is now QUEUED, so the work is not lost — the closet can
          // replay it because the handler above is registered here rather than
          // in a panel that may never mount. The user is still told, because a
          // queued edit is not a saved one.
          try {
            if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
              window.OfflineQueueService.enqueue('gear_item_edit', { origName: originalName, payload: vocab });
            }
          } catch (_) { /* queueing must never break the panel */ }
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('panel.gearCloset.editQueued', 'Could not save your change to "{name}" yet. It is queued and will sync when you are back online.').replace('{name}', originalName), 'error');
          }
          if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
            globalThis._Logger.warn('[GearCloset] inline edit queued, not saved', { name: originalName, reason: (err && err.message) || err });
          }
        });
    }
  }

  // Swap a Name/Brand/Weight cell into a small inline editor (input + ✓/✕)
  // with Enter-commits / Esc-cancels. Commit builds a closet-key patch and
  // persists; cancel re-renders to restore the original cell.
  function _beginActivityInlineEdit(slotEl, buttonEl) {
    if (!slotEl || !buttonEl) return;
    var idx = parseInt(buttonEl.getAttribute('data-idx'), 10);
    var items = _readItems();
    var item = items[idx];
    if (!item) return;
    var cell = buttonEl.closest ? buttonEl.closest('td') : (buttonEl.parentElement || buttonEl.parentNode);
    if (!cell) return;
    var old = slotEl.querySelector('.gc-temp-popover');
    if (old && old.parentNode) old.parentNode.removeChild(old);

    var selected = {};
    var toks = _actTokens(item && item.bestForActivity);
    for (var ti = 0; ti < toks.length; ti++) selected[String(toks[ti])] = true;
    if (!Object.keys(selected).length) selected.any = true;

    var doc = (typeof window !== 'undefined' && window.document) ? window.document : null;
    if (!doc) return;

    var wrap = doc.createElement('div');
    wrap.className = 'gc-temp-popover gc-act-popover popover-box emc-picker-popover emc-picker-popover--multi open';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', _t('panel.gearCloset.editActivities', 'Best for activity'));

    var head = doc.createElement('div');
    head.className = 'popover-header';
    var title = doc.createElement('span');
    title.textContent = _t('panel.gearCloset.editActivities', 'Best for activity');
    var closeBtn = doc.createElement('button');
    closeBtn.type = 'button'; closeBtn.className = 'popover-close-btn';
    closeBtn.setAttribute('aria-label', _t('common.close', 'Close')); closeBtn.textContent = '✕';
    head.appendChild(title); head.appendChild(closeBtn);

    var help = doc.createElement('div');
    help.className = 'emc-picker-help';
    help.textContent = _t('panel.gearCloset.actHelp', 'Select all that apply. Choosing a specific activity clears Any.');

    var grid = doc.createElement('div');
    grid.className = 'activity-pills-row emc-picker-options gc-temp-pills-grid';
    grid.setAttribute('role', 'group');

    var options = [
      { key: 'any', label: '🌟 ' + _t('panel.gearCloset.anyActivity', 'Any Activity') },
      { key: 'walk', label: '🚶 ' + _t('dashboard.widget.inspiration.activity.walking', 'Walking') },
      { key: 'hiking', label: '🏔️ ' + _t('dashboard.widget.inspiration.activity.hiking', 'Hiking') },
      { key: 'cycling', label: '🚴 ' + _t('dashboard.widget.inspiration.activity.cycling', 'Cycling') },
      { key: 'running', label: '🏃 ' + _t('dashboard.widget.inspiration.activity.running', 'Running') }
    ];

    function syncPills() {
      var btns = grid.querySelectorAll('[data-multi-val]');
      for (var bi = 0; bi < btns.length; bi++) {
        var k = btns[bi].getAttribute('data-multi-val');
        var on = !!selected[k];
        btns[bi].classList.toggle('active', on);
        btns[bi].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
    for (var oi = 0; oi < options.length; oi++) {
      (function (opt) {
        var b = doc.createElement('button');
        b.type = 'button';
        b.className = 'act-pill temp-pill' + (selected[opt.key] ? ' active' : '');
        b.setAttribute('data-act', opt.key);
        b.setAttribute('data-multi-val', opt.key);
        b.setAttribute('aria-pressed', selected[opt.key] ? 'true' : 'false');
        b.textContent = opt.label;
        b.addEventListener('click', function (e) {
          if (e) e.stopPropagation();
          if (opt.key === 'any') { selected = { any: true }; }
          else {
            delete selected.any;
            if (selected[opt.key]) delete selected[opt.key]; else selected[opt.key] = true;
            if (!Object.keys(selected).length) selected.any = true;
          }
          syncPills();
        });
        grid.appendChild(b);
      })(options[oi]);
    }

    var footer = doc.createElement('div');
    footer.className = 'emc-picker-footer emc-picker-footer--split';
    var clearBtn = doc.createElement('button');
    clearBtn.type = 'button'; clearBtn.className = 'btn-ghost emc-picker-clear';
    clearBtn.textContent = _t('panel.gearCloset.clearToAny', 'Clear to Any');
    clearBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); selected = { any: true }; syncPills(); });
    var doneBtn = doc.createElement('button');
    doneBtn.type = 'button'; doneBtn.className = 'btn-primary popover-done-btn';
    doneBtn.textContent = _t('common.done', 'Done');
    footer.appendChild(clearBtn); footer.appendChild(doneBtn);
    wrap.appendChild(head); wrap.appendChild(help); wrap.appendChild(grid); wrap.appendChild(footer);

    var closed = false;
    function closePopover() {
      if (closed) return; closed = true;
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      doc.removeEventListener('mousedown', onDocDown, true);
      doc.removeEventListener('keydown', onKey, true);
    }
    function commitAct() {
      if (closed) return;
      var keys = [];
      for (var k in selected) if (selected[k]) keys.push(k);
      if (!keys.length) keys = ['any'];
      var order = { any: 0, walk: 1, hiking: 2, cycling: 3, running: 4 };
      keys.sort(function (a,b) { return (order[a] == null ? 50 : order[a]) - (order[b] == null ? 50 : order[b]); });
      var val = (keys.indexOf('any') !== -1 && keys.length === 1) ? 'any' : keys.filter(function (x) { return x !== 'any'; }).join(';');
      if (!val) val = 'any';
      closePopover();
      _persistInlineEdit(slotEl, idx, { bestForActivity: val });
    }
    closeBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); closePopover(); });
    doneBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); commitAct(); });
    wrap.addEventListener('click', function (e) { if (e) e.stopPropagation(); });
    function onDocDown(e) {
      if (!wrap.parentNode) return;
      if (wrap.contains(e.target)) return;
      if (buttonEl && buttonEl.contains && buttonEl.contains(e.target)) return;
      closePopover();
    }
    function onKey(e) { if (e && e.key === 'Escape') { e.preventDefault(); closePopover(); } }
    doc.addEventListener('mousedown', onDocDown, true);
    doc.addEventListener('keydown', onKey, true);

    var r = (buttonEl && buttonEl.getBoundingClientRect) ? buttonEl.getBoundingClientRect() : { left: 8, bottom: 40 };
    var vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    var vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 800;
    wrap.style.position = 'fixed';
    wrap.style.top = Math.max(8, Math.min((r.bottom || 0) + 6, vh - 320)) + 'px';
    wrap.style.left = Math.max(8, Math.min((r.left || 0), vw - 360)) + 'px';
    wrap.style.zIndex = '9999';
    (doc.body || cell).appendChild(wrap);
  }

  function _beginTempInlineEdit(slotEl, buttonEl) {
    if (!slotEl || !buttonEl) return;
    var idx = parseInt(buttonEl.getAttribute('data-idx'), 10);
    var items = _readItems();
    var item = items[idx];
    if (!item) return;
    var cell = buttonEl.closest ? buttonEl.closest('td') : (buttonEl.parentElement || buttonEl.parentNode);
    if (!cell) return;
    // Close any existing temp popover.
    var old = slotEl.querySelector('.gc-temp-popover');
    if (old && old.parentNode) old.parentNode.removeChild(old);

    var selected = {};
    var toks = _tempTokens(item);
    for (var ti = 0; ti < toks.length; ti++) selected[String(toks[ti])] = true;
    if (!Object.keys(selected).length) selected.any = true;

    var doc = (typeof window !== 'undefined' && window.document) ? window.document : null;
    if (!doc) return;

    var wrap = doc.createElement('div');
    wrap.className = 'gc-temp-popover popover-box emc-picker-popover emc-picker-popover--multi open';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-label', _t('panel.gearCloset.editTemperature', 'Best for temperature'));

    var head = doc.createElement('div');
    head.className = 'popover-header';
    var title = doc.createElement('span');
    title.textContent = _t('panel.gearCloset.editTemperature', 'Best for temp');
    var closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'popover-close-btn';
    closeBtn.setAttribute('aria-label', _t('common.close', 'Close'));
    closeBtn.textContent = '✕';
    head.appendChild(title);
    head.appendChild(closeBtn);

    var help = doc.createElement('div');
    help.className = 'emc-picker-help';
    help.textContent = _t('panel.gearCloset.tempHelp', 'Select all that apply. Choosing a specific range clears Any.');

    var grid = doc.createElement('div');
    grid.className = 'temp-pills-grid emc-picker-options gc-temp-pills-grid';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', _t('panel.gearCloset.editTemperature', 'Best for temperature'));

    var options = [
      { key: 'range_lt0', label: '🏔️ ≤−5°C' },
      { key: 'range0_2', label: '🧊 −4–0°C' },
      { key: 'range2_5', label: '❄️ 1–4°C' },
      { key: 'range5_8', label: '🥶 5–8°C' },
      { key: 'range8_12', label: '🌤️ 9–12°C' },
      { key: 'range12_15', label: '🍃 13–16°C' },
      { key: 'range15_18', label: '☀️ 17–20°C' },
      { key: 'range_gt18', label: '🔥 21°C+' },
      { key: 'any', label: '🌡️ ' + _t('panel.gearCloset.anyTemp', 'ANY TEMP').toUpperCase() }
    ];

    function syncPills() {
      var btns = grid.querySelectorAll('[data-multi-val]');
      for (var bi = 0; bi < btns.length; bi++) {
        var k = btns[bi].getAttribute('data-multi-val');
        var on = !!selected[k];
        btns[bi].classList.toggle('active', on);
        btns[bi].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    for (var oi = 0; oi < options.length; oi++) {
      (function (opt) {
        var b = doc.createElement('button');
        b.type = 'button';
        b.className = 'temp-pill' + (selected[opt.key] ? ' active' : '');
        b.setAttribute('data-temp', opt.key);
        b.setAttribute('data-multi-val', opt.key);
        b.setAttribute('aria-pressed', selected[opt.key] ? 'true' : 'false');
        b.textContent = opt.label;
        b.addEventListener('click', function (e) {
          if (e) e.stopPropagation();
          if (opt.key === 'any') {
            selected = { any: true };
          } else {
            delete selected.any;
            if (selected[opt.key]) delete selected[opt.key]; else selected[opt.key] = true;
            if (!Object.keys(selected).length) selected.any = true;
          }
          syncPills();
        });
        grid.appendChild(b);
      })(options[oi]);
    }

    var footer = doc.createElement('div');
    footer.className = 'emc-picker-footer emc-picker-footer--split';
    var clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn-ghost emc-picker-clear';
    clearBtn.setAttribute('data-clear-multi', 'temp');
    clearBtn.textContent = _t('panel.gearCloset.clearToAny', 'Clear to Any');
    clearBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); selected = { any: true }; syncPills(); });
    var doneBtn = doc.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'btn-primary popover-done-btn';
    doneBtn.textContent = _t('common.done', 'Done');
    footer.appendChild(clearBtn);
    footer.appendChild(doneBtn);

    wrap.appendChild(head);
    wrap.appendChild(help);
    wrap.appendChild(grid);
    wrap.appendChild(footer);

    var closed = false;
    function closePopover() {
      if (closed) return;
      closed = true;
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
      doc.removeEventListener('mousedown', onDocDown, true);
      doc.removeEventListener('keydown', onKey, true);
    }
    function commitTemp() {
      if (closed) return;
      var keys = [];
      for (var k in selected) if (selected[k]) keys.push(k);
      if (!keys.length) keys = ['any'];
      // Keep stable order except any.
      var order = { range_lt0:1, range0_2:2, range2_5:3, range5_8:4, range8_12:5, range12_15:6, range15_18:7, range_gt18:8, any:99 };
      keys.sort(function (a,b) { return (order[a]||50) - (order[b]||50); });
      var val = keys.indexOf('any') !== -1 && keys.length === 1 ? 'any' : keys.filter(function (x) { return x !== 'any'; }).join(';');
      if (!val) val = 'any';
      closePopover();
      _persistInlineEdit(slotEl, idx, { bestForTemp: val });
    }
    closeBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); closePopover(); });
    doneBtn.addEventListener('click', function (e) { if (e) e.stopPropagation(); commitTemp(); });
    wrap.addEventListener('click', function (e) { if (e) e.stopPropagation(); });

    function onDocDown(e) {
      if (!wrap.parentNode) return;
      if (wrap.contains(e.target)) return;
      if (buttonEl && buttonEl.contains && buttonEl.contains(e.target)) return;
      closePopover();
    }
    function onKey(e) {
      if (e && e.key === 'Escape') { e.preventDefault(); closePopover(); }
    }
    doc.addEventListener('mousedown', onDocDown, true);
    doc.addEventListener('keydown', onKey, true);

    // Position as fixed popover near the tapped cell (avoids table overflow clipping).
    var r = (buttonEl && buttonEl.getBoundingClientRect) ? buttonEl.getBoundingClientRect() : { left: 8, bottom: 40 };
    var vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1200;
    var vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 800;
    wrap.style.position = 'fixed';
    wrap.style.top = Math.max(8, Math.min((r.bottom || 0) + 6, vh - 360)) + 'px';
    wrap.style.left = Math.max(8, Math.min((r.left || 0), vw - 360)) + 'px';
    wrap.style.zIndex = '9999';
    (doc.body || cell).appendChild(wrap);
  }

  function _beginInlineEdit(slotEl, buttonEl) {
    if (!slotEl || !buttonEl) return;
    var kind = buttonEl.getAttribute('data-gc-inline');
    if (kind === 'temp') { _beginTempInlineEdit(slotEl, buttonEl); return; }
    var idx = parseInt(buttonEl.getAttribute('data-idx'), 10);
    // The pencil lives directly inside its cell, so prefer the parent for the
    // td — closest('td') works in real browsers but not every test DOM.
    var cell = buttonEl.parentElement || buttonEl.parentNode;
    if (!cell || (kind !== 'name' && kind !== 'brand' && kind !== 'weight' && kind !== 'notes')) return;
    var doc = (typeof window !== 'undefined' && window.document) ? window.document : null;
    if (!doc) return;
    var items = _readItems();
    var item = items[idx];
    if (!item) return;
    var cur = (kind === 'name') ? (item.name || item.displayName || '')
      : (kind === 'brand') ? (item.brand || '')
      : (kind === 'notes') ? (item.desc || item.description || ((item.notes && item.notes !== (item.desc || item.description || '')) ? item.notes : '') || '')
      : String((typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0);
    var input = doc.createElement('input');
    input.type = (kind === 'weight') ? 'number' : 'text';
    if (input.type === 'number') { input.step = '1'; input.min = '0'; }
    input.className = 'gc-inline-editor';
    input.value = cur;
    input.setAttribute('aria-label', 'Edit ' + kind);
    var ok = doc.createElement('button');
    ok.type = 'button'; ok.className = 'gc-inline-editor-act gc-inline-editor-act--ok';
    ok.textContent = '✓'; ok.setAttribute('aria-label', 'Save');
    var x = doc.createElement('button');
    x.type = 'button'; x.className = 'gc-inline-editor-act gc-inline-editor-act--x';
    x.textContent = '✕'; x.setAttribute('aria-label', 'Cancel');
    cell.textContent = '';
    cell.appendChild(input);
    cell.appendChild(ok);
    cell.appendChild(x);
    var finished = false;
    var commit = function () {
      if (finished) return; finished = true;
      var raw = input.value;
      if (kind === 'name') {
        var nv = String(raw).trim();
        if (!nv) { var scroll = _gcCaptureScroll(slotEl); mount(slotEl); _gcRestoreScroll(scroll); return; }
        _persistInlineEdit(slotEl, idx, { name: nv });
      } else if (kind === 'brand') {
        _persistInlineEdit(slotEl, idx, { brand: String(raw).trim() });
      } else if (kind === 'notes') {
        var noteVal = String(raw).trim();
        _persistInlineEdit(slotEl, idx, { desc: noteVal, description: noteVal, notes: noteVal });
      } else {
        var wv = parseFloat(raw);
        if (isNaN(wv) || wv < 0) { var scroll = _gcCaptureScroll(slotEl); mount(slotEl); _gcRestoreScroll(scroll); return; }
        _persistInlineEdit(slotEl, idx, { weight: wv });
      }
    };
    var cancel = function () { if (finished) return; finished = true; var scroll = _gcCaptureScroll(slotEl); mount(slotEl); _gcRestoreScroll(scroll); };
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); commit(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    });
    // The ✓/✕ live INSIDE the row — stop propagation so the click never
    // bubbles up to the row's detail-opener (user report: cancelling an
    // inline edit opened the item detail panel).
    ok.addEventListener('click', function (e) { if (e) e.stopPropagation(); commit(); });
    x.addEventListener('click', function (e) { if (e) e.stopPropagation(); cancel(); });
    // focus/select are best-effort — absent in non-browser/test DOMs.
    try { if (typeof input.focus === 'function') input.focus(); } catch (_) {}
    try { if (typeof input.select === 'function') input.select(); } catch (_) {}
  }

  function _openEditForm(item, idx, slotEl) {
    if (item && typeof window.globalShowEditGearModal === 'function') {
      window.globalShowEditGearModal(item, function (updatedItem) {
        // Merge the dialog's edited values (its field vocabulary: item /
        // imageUrl / description / markedAsWeightType) into the cached item
        // so the re-render shows the new data immediately, even before the
        // async server re-fetch lands.
        if (updatedItem && typeof updatedItem === 'object') {
          var items = _readItems();
          var orig = items[idx] || {};
          var merged = {};
          for (var k in orig) merged[k] = orig[k];
          // The dialog's working copy is authoritative and ALWAYS emits these
          // keys (empty string when the user cleared a field) — assign
          // unconditionally so clearing the photo/link/subcategory propagates
          // instead of keeping the stale value.
          merged.name = updatedItem.item || merged.name || '';
          merged.displayName = updatedItem.item || merged.displayName || '';
          merged.brand = updatedItem.brand || '';
          merged.category = updatedItem.category || '';
          merged.subcategory = updatedItem.subcategory || '';
          merged.desc = updatedItem.description || '';
          merged.description = updatedItem.description || '';
          merged.imgUrl = updatedItem.imageUrl || '';
          merged.url = updatedItem.url || '';
          if (typeof updatedItem.weight === 'number' && isFinite(updatedItem.weight)) merged.weight = updatedItem.weight;
          if (typeof updatedItem.markedAsWeightType === 'number') {
            merged.markedAsWeightType = updatedItem.markedAsWeightType;
            // Reconcile the legacy booleans so a weight-type flip (e.g. Worn
            // → Base Pack) actually re-renders as the new type — stale
            // isWorn:true would otherwise keep the old badge.
            merged.isWorn = updatedItem.markedAsWeightType === 1;
            merged.isConsumable = updatedItem.markedAsWeightType === 2;
          }
          merged.bestForTemp = updatedItem.bestForTemp || 'any';
          merged.bestForActivity = updatedItem.bestForActivity || 'any';
          if (Array.isArray(updatedItem.tags)) merged.tags = updatedItem.tags.slice();
          if (typeof updatedItem.price !== 'undefined') merged.price = updatedItem.price;
          if (typeof updatedItem.quantity === 'number' && isFinite(updatedItem.quantity)) merged.quantity = updatedItem.quantity;
          if (updatedItem.unit) merged.unit = updatedItem.unit;
          // PR-SEP-8b (audit D11): the backpack spec the dialog SENT.
          //
          // `_itemToEditVocabulary` hands the dialog `isBackpack`, `capacityL`
          // and `comfortWeightG`, and the detail card reads all three (:584 for
          // capacity, :1165 for the comfort weight). This merge copied every
          // other field but not these, so an edit to a capacity never reached
          // the cached item: `merged` starts as a copy of `orig`, so the value
          // the user just changed was silently discarded in favour of the one
          // they were editing away from.
          //
          // The refetch that follows (below, `_gearFetched = false`) would
          // eventually correct the LIST — but not before
          // `_refreshDetailSubpanel(fresh, idx)` paints the open detail from
          // the merged cache, so the card the user is looking at showed the old
          // capacity until a reload. That is the reported symptom.
          //
          // Each is copied only when the dialog actually sent it, so an
          // unrelated edit cannot blank a backpack's spec by omission.
          if (typeof updatedItem.isBackpack !== 'undefined') merged.isBackpack = updatedItem.isBackpack === true;
          if (updatedItem.capacityL != null && updatedItem.capacityL !== '' && !isNaN(Number(updatedItem.capacityL))) {
            merged.capacityL = Number(updatedItem.capacityL);
          }
          if (updatedItem.comfortWeightG != null && updatedItem.comfortWeightG !== '' && !isNaN(Number(updatedItem.comfortWeightG))) {
            merged.comfortWeightG = Number(updatedItem.comfortWeightG);
          }
          // An EMPTY packZone is a deliberate "derive it instead", so it is copied
          // whenever the dialog sent the key at all — the opposite of the
          // omission rule above, which exists so an unrelated edit cannot blank a
          // backpack's spec. Clearing an override has to be possible.
          if (typeof updatedItem.packZone !== 'undefined') {
            merged.packZone = String(updatedItem.packZone || '').trim().toLowerCase() || undefined;
          }
          items[idx] = merged;
          window.cachedGearItems = items;
          // BOTH keys, via the one writer (same reason as the resolve path).
          _persistCloset(items);
        }
        slotEl._gearFetched = false;
        mount(slotEl);
        // The open read-only detail must reflect the edit too (its HTML was
        // built from the pre-edit item and never re-rendered before).
        var fresh = _readItems()[idx] || item;
        _refreshDetailSubpanel(fresh, idx);
      });
    } else if (typeof window.globalShowAddGearModal === 'function') {
      window.globalShowAddGearModal(_refreshAfterAdd);
    }
  }

  /* ── Product photos the browser refuses to load ──────────────────────
   * A retailer CDN can answer with `Cross-Origin-Resource-Policy: same-origin`
   * (Vinted does), and Firefox then refuses the image — reported in the console
   * as "blocked by OpaqueResponseBlocking" (NS_ERROR_DOM_NETWORK_ERR) — while a
   * dead host or a 410 looks identical from here. A CSS background-image has no
   * error event, so the detail banner painted an EMPTY gradient and every
   * re-render requested the same .jpeg again (the report showed five GETs of
   * one blocked URL and nothing on screen explaining it).
   *
   * The memo below remembers, for the session, which URLs are unreachable. The
   * banner then renders its icon hero instead of an image it knows is blocked,
   * and the list/card thumbnails render their glyph, so a blocked photo costs
   * one request and NEVER a blank tile. Fail-open everywhere: an absent Image
   * constructor or a thrown probe leaves the markup exactly as it renders.
   */
  var _gcBadImgUrls = (typeof Set === 'function') ? new Set() : null;
  var _gcImgProbing = (typeof Map === 'function') ? new Map() : null;
  function _gcImgKnownBad(url) {
    var u = String(url == null ? '' : url);
    if (!u) return false;
    try { return !!(_gcBadImgUrls && _gcBadImgUrls.has(u)); } catch (_) { return false; }
  }
  function _gcMarkImgBad(url) {
    var u = String(url == null ? '' : url);
    if (!u) return;
    try { if (_gcBadImgUrls) _gcBadImgUrls.add(u); } catch (_) { /* fail open */ }
    // …and tell the worker to FORGET it. The service worker device-caches remote
    // product photos, and a retail CDN with no CORS headers answers opaquely, so
    // the worker cannot tell a photo from an HTML error page before storing it.
    // The page can: it just failed to paint. Evicting here is what keeps that
    // cache honest — a poisoned entry never outlives the render that saw it.
    try {
      var sw = (typeof navigator !== 'undefined' && navigator && navigator.serviceWorker)
        ? navigator.serviceWorker.controller : null;
      if (sw && typeof sw.postMessage === 'function') sw.postMessage({ type: 'td-evict-image', url: u });
    } catch (_) { /* no worker (dev, Safari private) — the memo above still holds */ }
  }
  // One probe per URL per session. `onFail` runs after the URL is marked, so a
  // caller can swap the rendered banner in place.
  function _gcProbeImg(url, onFail) {
    var u = String(url == null ? '' : url);
    if (!u) return;
    var ImgCtor = (typeof Image === 'function') ? Image
      : (typeof window !== 'undefined' && typeof window.Image === 'function' ? window.Image : null);
    if (!ImgCtor || _gcImgKnownBad(u)) return;
    try { if (_gcImgProbing && _gcImgProbing.has(u)) return; } catch (_) { /* probe anyway */ }
    try {
      var probe = new ImgCtor();
      if (_gcImgProbing) _gcImgProbing.set(u, true);
      var release = function () { try { if (_gcImgProbing) _gcImgProbing.delete(u); } catch (_) { /* noop */ } };
      probe.onload = release;
      probe.onerror = function () {
        release();
        _gcMarkImgBad(u);
        try { if (typeof onFail === 'function') onFail(u); } catch (_) { /* fail open */ }
      };
      if ('referrerPolicy' in probe) probe.referrerPolicy = 'no-referrer';
      probe.src = u;
    } catch (_) { /* fail open — the banner stays as rendered */ }
  }
  // In-place swap for a banner already on screen (no re-render, so focus and
  // scroll in the subpanel are untouched): the CSS keeps the gradient, drops
  // the dead background and reveals the glyph layer.
  function _gcApplyPhotoFallback() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    try {
      var banners = document.querySelectorAll('.sp-detail-media[data-gc-photo]');
      for (var i = 0; i < banners.length; i++) {
        var b = banners[i];
        if (_gcImgKnownBad(b.getAttribute('data-gc-photo'))) b.classList.add('sp-detail-media--noimg');
      }
    } catch (_) { /* fail open */ }
  }

  // Detail HTML builder — shared by _openDetailPanel (initial open) and
  // _refreshDetailSubpanel (post-edit re-render) so the read-only detail
  // always reflects the latest saved item data. Returns { html, icon }.
  function _buildDetailHtml(item, idx) {
    var itemW = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var isW = item.isWorn === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 1);
    var isC = item.isConsumable === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 2);
    var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
    var typeBadgeClass = isW ? 'gc-detail-badge--worn' : (isC ? 'gc-detail-badge--consumable' : 'gc-detail-badge--base');
    var typeEmoji = isW ? _gcSvg('svgShirt','👕') : (isC ? _gcSvg('svgBolt','⚡') : _gcSvg('svgBackpack','🎒'));
    // No 'Gear' placeholder brand (user request): an item without a brand
    // simply has no brand — the Brand spec card only renders when a real
    // brand exists (same no-empty-cards rule as Link/Photo).
    var brandStr = item.brand ? String(item.brand) : '';
    var catName = item.category || 'Other';
    // No-photo hero icon: the item's own stored glyph wins, then the
    // canonical subcategory icon, then the detected element emoji, then the
    // category emoji.
    var iconHtml = _itemGlyph(item);
    var formattedWeight = itemW >= 1000
      ? (itemW / 1000).toFixed(1) + ' <span style="color:var(--text-tertiary,#64748b);font-weight:400;">kg</span>'
      : Math.round(itemW) + ' <span style="color:var(--text-tertiary,#64748b);font-weight:400;">g</span>';

    // ── Add Gear dialog parity fields ──────────────────────────────────
    // Product link: only http(s) URLs are rendered (never javascript:/data:)
    // and the href/text are escaped (AGENTS.md §3.6).
    var urlVal = (typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) ? item.url : '';
    var itemImg = _itemPhoto(item);
    // A photo known unreachable renders the icon hero instead — that is the
    // difference between one failed request and an empty banner.
    var hasImg = !!itemImg && !_gcImgKnownBad(itemImg);
    // Best-for-temp / activity — same pill vocabulary as the dialog. The
    // values are multi-select (';'-joined), so each selected range renders
    // its own badge chip (same chips the dialog shows when it opens). 'any'
    // renders one chip so the detail always states the temperature/activity
    // fit for every item.
    // Dialog parity: an item without stored values IS 'any' (the Add dialog
    // opens with ANY TEMP / ANY ACTIVITY active). Default empty/missing
    // values so every item states its fit.
    var tempBadges = _gcTempBadges(item.bestForTemp || 'any');
    var actBadges = _multiLabels(item.bestForActivity || 'any', ACT_LABELS);
    // Tags: stored as an array, or as a ';'/','-separated string (CSV export).
    // Falsy entries are filtered in BOTH shapes so a stray '' never renders
    // an empty chip (shared normalization — same helper the card/table
    // builders use for their data-search haystack).
    var tagList = _itemTags(item);
    // Notes & Specs (the dialog's desc field) + legacy separate notes.
    var descVal = item.desc || item.description || '';
    var notesVal = (item.notes && item.notes !== descVal) ? item.notes : '';

    // ── Mockup-style layout (proposal/gear_item_detail_mockup.html) ──
    // Header row: category eyebrow + name + ⋯ overflow (all secondary
    // actions live here, matching the mockup's header-actions). The type
    // badge appears ONCE in the whole detail — in the weight hero card.
    var _gcIco = function(svg,f){ return '<span class="sp-detail-more-ico" aria-hidden="true">' + svg + '</span> '; };
    var _gcEditSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>';
    var _gcDupSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="11" height="11" rx="2"></rect><rect x="4" y="4" width="11" height="11" rx="2"></rect></svg>';
    var _gcExpSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12"></path><path d="m7 8 5-5 5 5"></path><path d="M5 21h14"></path></svg>';
    var _gcDelSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg>';
    var overflowItems = ''
      + '<button type="button" class="sp-detail-more-item" role="menuitem" data-gc-detail="edit" data-gc-idx="' + idx + '">' + _gcIco(_gcEditSvg) + _esc(_t('panel.gearCloset.editItem', 'Edit Item')) + '</button>'
      + '<button type="button" class="sp-detail-more-item" role="menuitem" data-gc-detail="duplicate" data-gc-idx="' + idx + '">' + _gcIco(_gcDupSvg) + _esc(_t('panel.gearCloset.duplicate', 'Duplicate')) + '</button>'
      + '<button type="button" class="sp-detail-more-item" role="menuitem" data-gc-detail="export" data-gc-idx="' + idx + '">' + _gcIco(_gcExpSvg) + _esc(_t('panel.gearCloset.export', 'Export')) + '</button>'
      + '<div class="sp-detail-more-divider" role="separator"></div>'
      + '<button type="button" class="sp-detail-more-item sp-detail-more-item--danger" role="menuitem" data-gc-detail="delete" data-gc-idx="' + idx + '">' + _gcIco(_gcDelSvg) + _esc(_gcStripLeadEmoji(_t('panel.gearCloset.delete', 'Delete'))) + '</button>';
    var _gcSearchSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>';
    var _gcScaleSvg = _gcSvg('svgScale', _GC_SVG_WEIGHT);
    // Header actions: NONE (user request) — the ⋯ overflow lives in the
    // pinned footer, far right after Edit. The subpanel head keeps only
    // the ✕ close button. The item name lives in the hero visual below
    // (mockup's icon+name hero), and the category eyebrow is redundant
    // with the specs Category card.
    var headerActions = '';

    // Hero visual: photo banner when present (name overlay + zoom only),
    // else the mockup's gradient hero panel with the big category icon and
    // the item name (mockup's sp-detail-hero: icon + name together). No
    // category/type badges here — category is in the specs card, type in the
    // weight hero card (single sources).
    var itemName = _esc(item.name || item.displayName || 'Item');
    // Badge row (hero): one chip per selected best-for-temp / best-for-
    // activity value — same vocabulary the Add Gear dialog's pills show.
    // Renders for every item ('any' included) so the fit is always stated.
    // The label vocabulary is emoji + text ('🧊 0–1°C'). The chip already
    // draws its own stroke icon, so the emoji MUST be stripped or every pill
    // showed the icon twice. The old character-class stripped lone surrogates
    // (no /u flag), leaving the low half of 🧊 behind — a real duplicate mark
    // for every astral emoji.
    var _gcStripLead = function(s){ return String(s == null ? '' : s).replace(/^[\s\uFEFF]+/, '').replace(/^(?:[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]+\s*)+/u, '').trim(); };
    var _gcThermSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"></path></svg>';
    var _gcActSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>';
    var badgeChips = '';
    for (var tb = 0; tb < tempBadges.length; tb++) {
      badgeChips += '<span class="sp-detail-badge sp-detail-badge--temp" role="listitem"><span class="sp-detail-badge-ico" aria-hidden="true">' + _gcThermSvg + '</span> ' + _esc(_gcStripLead(tempBadges[tb])) + '</span>';
    }
    for (var ab = 0; ab < actBadges.length; ab++) {
      badgeChips += '<span class="sp-detail-badge sp-detail-badge--act" role="listitem"><span class="sp-detail-badge-ico" aria-hidden="true">' + _gcActSvg + '</span> ' + _esc(_gcStripLead(actBadges[ab])) + '</span>';
    }
    var badgeHtml = badgeChips ? '<div class="sp-detail-badges" role="list" aria-label="' + _esc(_t('panel.gearCloset.bestForBadges', 'Best for temperature and activity')) + '">' + badgeChips + '</div>' : '';

    var heroHtml = hasImg
      ? '<div class="sp-detail-media" data-gc-photo="' + _esc(itemImg) + '" style="background-image:url(\'' + _escUrl(itemImg) + '\')">'
        // Glyph layer under the photo: revealed by `--noimg` when the image
        // turns out to be blocked, so a failed banner still says what the item
        // is instead of holding an empty frame.
        + '<div class="sp-detail-media-fallback" aria-hidden="true"><span class="sp-detail-hero-ico">' + iconHtml + '</span></div>'
        + '<div class="sp-detail-media-overlay">'
        + '<div class="sp-detail-hero-name sp-detail-media-name">' + itemName + '</div>'
        + '<button type="button" class="sp-detail-media-zoom-btn" data-gc-detail="image" data-gc-img="' + _esc(itemImg) + '" data-gc-img-name="' + _esc(item.name || item.displayName || '') + '" title="' + _esc(_t('panel.gearCloset.viewFullImage', 'View image')) + '"><span aria-hidden="true">' + _gcSearchSvg + '</span> ' + _esc(_t('panel.gearCloset.viewImage', 'View image')) + '</button>'
        // Fit chips LAST: pinned top-right they collided with the item title
        // (user report), so they now sit under the name at the bottom of the
        // banner and the eye reads image → title → fit.
        + badgeHtml
        + '</div>'
        + '</div>'
      : '<div class="sp-detail-hero-visual">'
        + '<div class="sp-detail-hero-ico" aria-hidden="true">' + iconHtml + '</div>'
        + '<div class="sp-detail-hero-name">' + itemName + '</div>'
        + badgeHtml
        + '</div>';

    // Weight hero card (mockup): ⚖️ tile + big value + type chip. The type
    // badge renders here and ONLY here — the single source in the detail.
    var weightHeroHtml = '<div class="sp-detail-weight-hero">'
      + '<div class="sp-detail-weight-ico" aria-hidden="true">' + _gcScaleSvg + '</div>'
      + '<div class="sp-detail-weight-info">'
      + '<div class="sp-detail-weight-label">' + _esc(_t('panel.gearCloset.weightLabel', 'Weight')) + '</div>'
      + '<div class="sp-detail-weight-val">' + formattedWeight + '</div>'
      + '</div>'
      + '<button type="button" class="sp-detail-weight-type ' + typeBadgeClass + '" data-gc-detail="cycle-type" data-gc-idx="' + idx + '" title="' + _esc(_t('panel.gearCloset.cycleWeightType', 'Click to cycle weight type: Base / Worn / Consumable')) + '" style="cursor:pointer;border:none;">' + typeEmoji + ' ' + typeLabel + '</button>'
      + '</div>';

    // Specs grid (mockup 2-col cards). Cards only render when the field has
    // a value — a bare item shows no empty Brand/Link/Photo cards.
    // Best-for-temp/activity live as BADGES in the hero (see badgeHtml),
    // not spec cards — they are the item's fit summary, not a spec.
    var specCards = '';
    if (brandStr) {
      specCards += '<div class="sp-detail-spec">'
        + '<div class="sp-spec-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.6 13.4 12 22l-8.6-8.6a2 2 0 0 1 0-2.8L10 4h8v8l-6.6 6.6a2 2 0 0 1-2.8 0z"></path><circle cx="14.5" cy="7.5" r="1"></circle></svg></div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">' + _esc(_t('panel.gearCloset.brandLabel', 'Brand')) + '</div>'
        + '<div class="sp-spec-value">' + _esc(brandStr) + '</div></div></div>';
    }
    // Category + subcategory spec cards carry the CANONICAL taxonomy icons
    // (user request) — the same emoji used in the chips/bars/groups — instead
    // of generic folder glyphs; sub falls back to the folder when the stored
    // token has no taxonomy match.
    specCards += '<div class="sp-detail-spec">'
      + '<div class="sp-spec-ico" aria-hidden="true">' + _catIcon(catName) + '</div>'
      + '<div class="sp-spec-info"><div class="sp-spec-label">' + _esc(_t('panel.gearCloset.categoryLabel', 'Category')) + '</div>'
      + '<div class="sp-spec-value">' + _esc(_catLabel(catName)) + '</div></div></div>';
    // Subcategory spec card (pairs with Category in the 2-col grid). Renders
    // only when the item actually has a subcategory (shared _subLabel
    // helper — same extraction the grid card + table row use).
    var subLabel = _subLabel(item);
    if (subLabel) {
      specCards += '<div class="sp-detail-spec">'
        + '<div class="sp-spec-ico" aria-hidden="true">' + (_subCatIcon(item) || '🗂️') + '</div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">' + _esc(_t('panel.gearCloset.subcategoryLabel', 'Subcategory')) + '</div>'
        + '<div class="sp-spec-value">' + _esc(subLabel) + '</div></div></div>';
    }
    // Backpack-as-gear: capacity + comfort-load spec cards for backpacks
    // (mirror the dialog's Backpack Specs drawer — the detail panel must
    // surface the same specs the user entered, docs/backpack-gear-feature.md).
    var bpCapL = (item.isBackpack === true || _isCarryName(item)) ? item.capacityL : null;
    if (bpCapL != null && !isNaN(Number(bpCapL))) {
      specCards += '<div class="sp-detail-spec sp-detail-spec--bp">'
        + '<div class="sp-spec-ico" aria-hidden="true">' + _gcSvg('svgBackpack','🎒') + '</div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">' + _esc(_t('panel.gearCloset.capacityLabel', 'Capacity')) + '</div>'
        + '<div class="sp-spec-value">' + _esc(String(Number(bpCapL))) + ' L</div></div></div>';
    }
    var bpComfortG = (item.isBackpack === true || _isCarryName(item)) ? item.comfortWeightG : null;
    if (bpComfortG != null && !isNaN(Number(bpComfortG))) {
      specCards += '<div class="sp-detail-spec sp-detail-spec--bp">'
        + '<div class="sp-spec-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="5" r="2"></circle><path d="M4 20h16"></path><path d="M7 20l3-11h4l3 11"></path></svg></div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">' + _esc(_t('panel.gearCloset.comfortLoadLabel', 'Comfort Load')) + '</div>'
        + '<div class="sp-spec-value">' + _esc(_fmtWeight(Number(bpComfortG))) + '</div></div></div>';
    }
    if (urlVal) {
      specCards += '<div class="sp-detail-spec">'
        + '<div class="sp-spec-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"></path><path d="M14 11a5 5 0 0 0-7.1 0l-3 3a5 5 0 1 0 7.1 7.1l1.7-1.7"></path></svg></div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">' + _esc(_t('panel.gearCloset.productLinkLabel', 'Product Link')) + '</div>'
        + '<a href="' + _esc(urlVal) + '" target="_blank" rel="noopener noreferrer" class="sp-detail-ext-link">'
        + '<span>' + _esc(_t('panel.gearCloset.openProductPageText', 'Open product page')) + '</span><span class="sp-detail-ext-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 17 17 7"></path><path d="M9 7h8v8"></path></svg></span>'
        + '</a></div></div>';
    }
    // No Photo spec card: the image IS the hero banner with its 🔍 View
    // Image zoom (user request — a second Photo spec card was a duplicate).
    var specsHtml = '<div class="sp-detail-section-title">' + _esc(_t('panel.gearCloset.specifications', 'Specifications')) + '</div>'
      + '<div class="sp-detail-specs">' + specCards + '</div>';

    // Tags — mockup colored chips (accent / purple / orange cycling). The
    // tested sp-detail-tag class is kept on every chip.
    var tagsHtml = '';
    if (tagList.length) {
      var TAG_PALETTE = ['', ' tag--purple', ' tag--orange'];
      var tagChips = '';
      for (var tg = 0; tg < tagList.length; tg++) {
        tagChips += '<span class="sp-detail-tag' + TAG_PALETTE[tg % TAG_PALETTE.length] + '">' + _esc(tagList[tg]) + '</span>';
      }
      tagsHtml = '<div class="sp-detail-section-title">' + _esc(_t('panel.gearCloset.tagsLabel', 'Tags')) + '</div>'
        + '<div class="sp-detail-tags">' + tagChips + '</div>';
    }

    // Notes & Specs — ALWAYS rendered, matching the Add Gear dialog which
    // always shows its Notes & Specs textarea. desc (dialog parity) wins;
    // a legacy separate notes value renders as a second card when it
    // differs; a muted placeholder keeps the section present for empty
    // items so the field is discoverable.
    var notesHtml = '<div class="sp-detail-section-title">' + _esc(_t('panel.gearCloset.notesAndSpecs', 'Notes & Specs')) + '</div>';
    if (descVal) {
      notesHtml += '<div class="sp-detail-notes-card">' + _esc(descVal) + '</div>';
    }
    if (notesVal) {
      notesHtml += '<div class="sp-detail-notes-card sp-detail-notes-card--legacy">' + _esc(notesVal) + '</div>';
    }
    if (!descVal && !notesVal) {
      notesHtml += '<div class="sp-detail-notes-card sp-detail-notes-card--empty">' + _esc(_t('panel.gearCloset.noNotes', 'No notes added.')) + '</div>';
    }

    // Persistent footer actions rendered OUTSIDE the scrollable body via
    // openSubPanel's footerActions slot — the panel's transform/backdrop-filter
    // create a containing block that breaks position:sticky, so the footer
    // slot is the reliable way to pin the bar to the bottom (user request).
    // Edit + the ⋯ overflow (user request: ⋯ moved from the subpanel head
    // to the far right of this bar, after Edit; Cancel removed — the head
    // ✕ closes). The menu stays a sibling of its trigger inside the
    // positioned wrap so the document-delegated handler (parentNode
    // lookup) keeps working and the menu opens upward from the footer.
    var footerActions = '<div class="sp-detail-actions">'
      + '<button type="button" class="sp-btn sp-btn--ghost" data-gc-detail="edit" data-gc-idx="' + idx + '"><span aria-hidden="true">' + _gcEditSvg + '</span> ' + _esc(_t('panel.gearCloset.edit', 'Edit').replace(/^[^\p{L}\p{N}]+/u, '').trim()) + '</button>'
      + '<span class="sp-detail-more-wrap">'
      + '<button type="button" class="sp-detail-more" data-gc-detail-more aria-haspopup="menu" aria-expanded="false" aria-label="' + _esc(_t('panel.gearCloset.itemOptions', 'Item options')) + '" title="' + _esc(_t('panel.gearCloset.itemOptions', 'Item options')) + '"><span aria-hidden="true">⋯</span></button>'
      + '<div class="sp-detail-more-menu" role="menu" aria-label="' + _esc(_t('panel.gearCloset.itemOptions', 'Item options')) + '" hidden>' + overflowItems + '</div>'
      + '</span>'
      + '</div>';
    var html = '<div class="sp-detail-wrap">'
      + heroHtml
      + weightHeroHtml
      + specsHtml
      + tagsHtml
      + notesHtml
      + '</div>';
    return { html: html, icon: iconHtml, headerActions: headerActions, footerActions: footerActions };
  }

  function _openDetailPanel(item, idx) {
    if (!item) return;
    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      var built = _buildDetailHtml(item, idx);
      // The subpanel title icon reuses the SAME resolved icon as the hero so
      // the detail never shows two different glyphs for one item. The
      // Edit + ⋯ bar pins to the bottom through the footer slot (user
      // request: ⋯ moved from the head to the far right of Edit; the head
      // keeps only the ✕ close button).
      window.globalRightInspector.openSubPanel('gear-detail', { title: item.name || 'Gear Item', icon: built.icon, headerActions: built.headerActions, footerActions: built.footerActions, props: { html: built.html } });
      // Prove the photo while the banner is up: a blocked/dead URL swaps the
      // banner to its glyph layer in place and is not requested again.
      var photo = _itemPhoto(item);
      if (photo && !_gcImgKnownBad(photo)) _gcProbeImg(photo, _gcApplyPhotoFallback);
    }
  }

  if (typeof window !== 'undefined') {
    window.globalEditGearItemFromDetail = function (idx) {
      var items = _readItems();
      var item = items[idx];
      var slotEl = window.GearClosetPanel && window.GearClosetPanel._slotEl;
      if (!item) return;
      if (slotEl) {
        _openEditForm(item, idx, slotEl);
        return;
      }
      // No closet mount — the detail subpanel was opened from another
      // surface (e.g. the Gear Optimizer's Full Details). Open the SAME
      // edit modal directly; on save, notify gear listeners so any open
      // surface (closet/optimizer/pack) refreshes.
      if (typeof window.globalShowEditGearModal === 'function') {
        window.globalShowEditGearModal(item, function () {
          _notifyGearChanged();
        });
      }
    };

    // Optimizer 'Full Details' seam: opens the SAME read-only item-detail
    // subpanel the Gear Closet uses (right inspector), from any surface that
    // holds a closet item. The item is re-matched by id/name against the
    // closet list so the detail's actions (edit/delete/… via data-gc-idx)
    // keep working. Returns true when the subpanel opened, false otherwise
    // so the caller can fall back.
    window.globalOpenGearItemDetail = function (item) {
      if (!item) return false;
      var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
      if (!insp || typeof insp.openSubPanel !== 'function') return false;
      var items = _readItems();
      var name = String(item.name || item.item || item.displayName || '').trim().toLowerCase();
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var sameId = item.id != null && it.id != null && String(item.id) === String(it.id);
        var itName = String(it.name || it.item || it.displayName || '').trim().toLowerCase();
        if (sameId || (name && itName === name)) {
          _openDetailPanel(it, i);
          return true;
        }
      }
      return false;
    };

    window.globalDeleteGearItemFromDetail = function (idx) {
      var items = _readItems();
      var item = items[idx];
      if (!item) return;

      var runDelete = function () {
        var remaining = items.filter(function (it, i) { return i !== idx; });
        window.cachedGearItems = remaining;
        try {
          // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
          // of this pair is a second owner of two keys that must stay in lockstep —
          // which is how a confirmed delete came back (67 gone, 53 on the next open).
          _persistCloset(remaining);
        } catch (e) {
          console.warn('[GearCloset] LocalStorage write failed on single delete:', e);
        }
        _notifyGearChanged();
        // PR-SEP-8c (D9): the GearRepository branch is GONE — see the bulk
        // delete above. Dead in the running app; the preview stub has no such methods.

        // Clear AppCache
        try {
          if (window.AppCache) {
            if (typeof window.AppCache.invalidate === 'function') window.AppCache.invalidate('gear-import');
            if (typeof window.AppCache.clear === 'function') window.AppCache.clear('getGearLibraryFull');
          }
          if (window.parent && window.parent.AppCache) {
            if (typeof window.parent.AppCache.invalidate === 'function') window.parent.AppCache.invalidate('gear-import');
            if (typeof window.parent.AppCache.clear === 'function') window.parent.AppCache.clear('getGearLibraryFull');
          }
        } catch (_) { }

        var finishDelete = function () {
          // Close ONLY the item-detail subpanel (the deleted item's overlay).
          // Never call globalRightInspector.close() here: it tears down the
          // whole inspector (removes inspector-open + fullscreen + unmounts
          // the sheet), which yanks the user out of the Gear Closet full
          // panel mid-workflow (user request).
          if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
            window.globalRightInspector.closeSubPanel();
          }
          var slotEl = window.GearClosetPanel && window.GearClosetPanel._slotEl;
          if (slotEl) {
            slotEl._gearFetched = true;
            mount(slotEl);
          }
        };

        var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
        var nm = _getItemName(item);
        // The reading half of the same write-ahead pairing the bulk path uses:
        // recorded with the intent, BEFORE the request, so an app closed
        // mid-flight cannot have the item repainted by the next boot fetch.
        if (nm) _addDeleteTombstones([nm]);
        if (api && nm) {
          // WRITE AHEAD (D17-era lesson, applied here too): the single-item
          // path had the same durability hole as the bulk one — the intent was
          // only recorded from the FAILURE path, so an app closed mid-request
          // lost the delete entirely and the item returned on the next fetch.
          var intentId = null;
          try {
            if (window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
              intentId = window.OfflineQueueService.enqueue('gear_item_delete', { name: nm });
            }
          } catch (_) {}
          api.rpc('deleteGearItemServer', nm)
            .then(function (res) {
              // Cleared only on a real delete — see the bulk path for why.
              if (!(res && res.persisted === false) && intentId
                  && window.OfflineQueueService && typeof window.OfflineQueueService.remove === 'function') {
                try { window.OfflineQueueService.remove(intentId); } catch (_) {}
              }
              // …and the reading half of the same answer: once the server has
              // no row by this name, the tombstone has done its job and must
              // stop filtering this name out of fetches.
              if (!(res && res.persisted === false)) _clearDeleteTombstones([nm]);
              // Same contract as the bulk path: a resolved call is not a
              // deleted item. `persisted: false` means the server matched no
              // row, so the item is still there and must go back on screen.
              if (res && res.persisted === false) {
                if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                  try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
                }
                if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
                  globalThis._Logger.warn('[GearCloset] delete matched no server row', { name: nm });
                }
                _restoreRefusedDelete(
                  window.GearClosetPanel && window.GearClosetPanel._slotEl, item, idx,
                  'the server has no item named "' + nm + '"',
                );
                return;
              }
              finishDelete();
            })
            .catch(function (err) {
              // PR-SEP-5 (D10): the enqueue is right — the user's intent is
              // preserved and will replay. Calling finishDelete() here is what
              // made the refusal invisible: it re-mounted with _gearFetched
              // true, so the pruned cache stood in for the server for the rest of
              // the session. Restore the item and say what actually happened.
              if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
              }
              _restoreRefusedDelete(window.GearClosetPanel && window.GearClosetPanel._slotEl, item, idx, (err && err.message) || err);
            });
        } else {
          // PR-SEP-5 (D10): no transport at all is the same situation as a
          // refusal — the server still has the item. Queue it, put it back, and
              // do not paint a deletion that never happened.
          if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
            try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
          }
          _restoreRefusedDelete(window.GearClosetPanel && window.GearClosetPanel._slotEl, item, idx, 'no API available');
        }
      };

      var _delName = String(item.name || item.displayName || 'Item');
      var singleConfirmOpts = {
        title: _t('panel.gearCloset.deleteSingleTitle', 'Delete this item?'),
        message: _t('panel.gearCloset.deleteSingleMsg', '"{name}" will be permanently removed from your Gear Closet.').replace('{name}', _delName),
        confirmLabel: _t('common.delete', 'Delete'),
        cancelLabel: _t('common.cancel', 'Cancel'),
        onConfirm: runDelete
      };

      if (typeof window.globalShowDeleteConfirmModal === 'function') {
        window.globalShowDeleteConfirmModal(singleConfirmOpts);
      } else if (typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2(singleConfirmOpts);
      } else if (typeof window.globalShowConfirmDialog === 'function') {
        window.globalShowConfirmDialog(singleConfirmOpts);
      } else {
        runDelete();
      }
    };

    window.globalDuplicateGearFromDetail = function (idx) {
      var items = _readItems();
      var item = items[idx];
      if (!item) return;
      var dup = Object.assign({}, item);
      delete dup.id;
      delete dup._id;
      // PR-SEP-4c (D4): a minted name that is not already owned, so pressing
      // Duplicate twice yields "<name> (Copy)" and "<name> (Copy 2)" rather than
      // two identical rows where the second silently overwrote the first.
      dup.name = _mintDuplicateName(items, dup.name || dup.displayName || 'Item');

      items.push(dup);
      var dupIndex = items.length - 1;
      window.cachedGearItems = items;
      try {
        // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
        // of this pair is a second owner of two keys that must stay in lockstep —
        // which is how a confirmed delete came back (67 gone, 53 on the next open).
        _persistCloset(items);
      } catch (_) { }
      _notifyGearChanged();
      // PR-SEP-8c (D9): the GearRepository branch is GONE — see the bulk delete
      // above. Dead in the running app; the preview stub has no createItem/save.
      if (window.API && typeof window.API.rpc === 'function') {
        // 'saveGearItem' is NOT an allowlisted RPC — it rejected silently and
        // the copy resurrected on the next server fetch. addGearItemServer is
        // the allowlisted write and mirrors into the sheets Master Gear.
        // PR-SEP-2: the server now REFUSES a create whose normalized name is
        // already owned, because an unconditional upsert blanked the existing
        // item's brand/description/photo/URL/tags and still reported success
        // (audit D1, data loss). This path is the user's explicit "create it
        // anyway" from the duplicate prompt, so it opts in deliberately - which
        // is the only way a duplicate is ever written.
        // PR-SEP-4c (D4): the failure was swallowed with `.catch(function () {})`,
        // which is this session's recurring character — a write that reports
        // success and changes nothing. Worse here, because the local list keeps
        // the phantom copy and `_gearFetched` stays true, so the closet shows a
        // row the server never took until something forces a refetch.
        //
        // A duplicate is a DELIBERATE duplicate, so the opt-in is right; but a
        // failure must roll the local push back and say so, exactly as a refused
        // rename does (PR-SEP-4b). The rollback is the point — the name is
        // already unique, so the retry the user makes will mint a fresh one.
        window.API.rpc('addGearItemServer', dup, { allowDuplicate: true })
          .then(null, function (err) {
            _rollbackDuplicateCopy(slotEl, dupIndex, dup, (err && err.message) || 'save failed');
          });
      }

      var slotEl = window.GearClosetPanel && window.GearClosetPanel._slotEl;
      if (slotEl) {
        slotEl._gearFetched = true;
        mount(slotEl);
      }
      _openDetailPanel(dup, items.length - 1);
    };

    window.globalAddGearToTripFromDetail = function (idx) {
      var items = _readItems();
      var item = items[idx];
      if (!item) return;
      // The "Add to Current Trip" action used to write draft.gearItems,
      // but gear is owned by GearPackCore (td_gear_checklist). The closet
      // may offer the action, but it must not be the trip's writer.
      // Per PR-SEP-16: remove the write, keep the toast honest.
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.gearCloset.useGearPack', 'Use the Gear Pack panel to manage trip gear.'), 'info');
      }
    };

    window.globalViewGearInOptimizerFromDetail = function (idx) {
      if (typeof window.globalShowPanel === 'function') {
        // The Pack Optimizer panel is registered as 'gear-optimizer' (see
        // index-shell.html + InspectorSlot aliases); the old 'optimizer' id
        // matched no registered panel, so the action silently did nothing.
        window.globalShowPanel('gear-optimizer');
      }
    };
  }

  /* ── Trip Dialed Recommendations modal ═══════════════════════════ */
  // Shared "findings" pills row — ONE renderer used by BOTH the full hero and
  // the recommendations modal (user request: "make it the same and make it
  // shareable so we use exact the same"). Pills are <button>s carrying
  // data-gcr-find so any surface can wire click-to-filter: tapping a pill
  // filters the closet list to the items that drive that pill (duplicates →
  // the duplicate items, coverage → the Clothing items that score it, …).
  // Single overall-recommendations pill for the FULL hero (user request:
  // the hero's findings pills + shortcut collapse into ONE summary pill the
  // user clicks to see the full summary). Composes the non-zero findings
  // into a compact line — e.g. "📊 90% coverage · 2 gaps · 1 dup · 1
  // redundant" — and falls back to a plain "📊 Recommendations" when there
  // is nothing to report (no Clothing, or a perfect closet). The pill opens
  // the SAME Trip Dialed Recommendations modal.
  function _recoSummaryPill(f) {
    var parts = [];
    var ico = '<span class="gc-stat-ico" aria-hidden="true">' + _gcSvg('svgChart', _gcSvg('svgTarget', '')) + '</span> ';
    if (f && f.coveragePct != null) parts.push('<strong>' + f.coveragePct + '%</strong> ' + _t('panel.gearCloset.recoCoverage', 'coverage'));
    if (f && f.gaps) parts.push('<strong>' + f.gaps + '</strong> ' + (f.gaps === 1
      ? _t('panel.gearCloset.recoGap', 'gap area')
      : _t('panel.gearCloset.recoGaps', 'gap areas')));
    if (f && f.duplicates) parts.push('<strong>' + f.duplicates + '</strong> ' + _t('panel.gearCloset.recoDup', 'dup'));
    if (f && f.redundant) parts.push('<strong>' + f.redundant + '</strong> ' + _t('panel.gearCloset.recoRedundant', 'redundant'));
    if (f && f.weightless) parts.push('<strong>' + f.weightless + '</strong> ' + _t('panel.gearCloset.recoNoWeight', 'no weight'));
    return ico + (parts.length ? parts.join(' · ') : _t('panel.gearCloset.recoRecommendations', 'Recommendations'));
  }

  // Stroke icon set for the digest. UL_ICONS is the canonical vocabulary; the
  // inline marks below are the fallback so the dialog never drops back to a
  // colour emoji when a glyph is missing from a partial host.
  var _GCR_HALF = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8"></circle><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" stroke="none"></path></svg>';
  var _GCR_DOWN = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4v14"></path><path d="m6 12 6 6 6-6"></path></svg>';
  var _GCR_ALERT = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3 2.5 20h19L12 3Z"></path><path d="M12 9v5"></path><path d="M12 17.5h.01"></path></svg>';
  var _GCR_REPEAT = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17 2l4 4-4 4"></path><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><path d="M7 22l-4-4 4-4"></path><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>';

  function _recoFindingsHtml(f) {
    if (!f || f.coveragePct == null) return '';
    var covCls = f.coveragePct >= 90 ? 'gcr-finding--ok' : (f.coveragePct >= 50 ? 'gcr-finding--mid' : 'gcr-finding--warn');
    var pill = function (cls, key, title, ico, inner) {
      return '<button type="button" class="gcr-finding gcr-find-pill ' + cls + '" data-gcr-find="' + key + '" title="' + _esc(title) + '">'
        + '<span class="gcr-find-ico" aria-hidden="true">' + ico + '</span>'
        + '<span class="gcr-find-txt">' + inner + '</span></button>';
    };
    return '<div class="gcr-findings">'
      + pill(covCls, 'coverage', _t('panel.gearCloset.findCoverageTitle', 'Filter the closet to the Clothing items that score this coverage'),
        _gcSvg('svgLayers', '🧥'), '<strong>' + f.coveragePct + '%</strong> ' + _esc(_t('panel.gearCloset.recoCoverage', 'coverage')))
      + pill(f.gaps === 0 ? 'gcr-finding--ok' : 'gcr-finding--warn', 'gaps', _t('panel.gearCloset.findGapsTitle', 'Filter to Clothing in the bands that still have gaps'),
        _gcSvg('svgTarget', _GCR_ALERT), '<strong>' + f.gaps + '</strong> ' + _esc(f.gaps === 1
          ? _t('panel.gearCloset.recoGap', 'gap area')
          : _t('panel.gearCloset.recoGaps', 'gap areas')))
      + pill(f.duplicates === 0 ? 'gcr-finding--ok' : 'gcr-finding--warn', 'dup', _t('panel.gearCloset.findDupTitle', 'Filter to the duplicate items (same name & category)'),
        // The shed figure is stated once, in the Duplicates tab's caption;
        // repeating it on the summary pill put the same saving on screen twice.
        _gcSvg('svgTrash', '♻️'), '<strong>' + f.duplicates + '</strong> ' + _esc(_t('panel.gearCloset.recoDup', 'dup')))
      + pill(f.redundant === 0 ? 'gcr-finding--ok' : 'gcr-finding--warn', 'redundant', _t('panel.gearCloset.findRedundantTitle', 'Filter to the redundant same-role items'),
        _gcSvg('svgRepeat', _GCR_REPEAT), '<strong>' + f.redundant + '</strong> ' + _esc(_t('panel.gearCloset.recoRedundant', 'redundant')))
      + pill((f.weightless || 0) === 0 ? 'gcr-finding--ok' : 'gcr-finding--warn', 'weightless', _t('panel.gearCloset.findNoWeightTitle', 'Filter to the items with no recorded weight'),
        _gcSvg('svgScale', '⚖️'), '<strong>' + (f.weightless || 0) + '</strong> ' + _esc(_t('panel.gearCloset.recoNoWeight', 'no weight')))
      + '</div>';
  }

  // Labels for the active find-filter chip rendered above the closet list.
  var RECO_FIND_LABELS = {
    coverage: _t('panel.gearCloset.findCoverage', '🧥 Coverage items'),
    gaps: _t('panel.gearCloset.findGaps', '🩹 Gap-related Clothing'),
    dup: _t('panel.gearCloset.findDup', '♻️ Duplicates'),
    redundant: _t('panel.gearCloset.findRedundant', '🔁 Redundant'),
    weightless: _t('panel.gearCloset.findNoWeight', '⚖️ Missing weights')
  };

  // Active pill-driven find filter on the closet list — { key, idSet, label }.
  // Keyed by ITEM ID (not index) so the filter survives a re-render/refresh:
  // add/edit/delete can shift data-idx, but _recoApplyFindFilter re-resolves
  // the ids against the current DOM each time, so the lens stays correct
  // (user request: "persist filter by id"). Module scope so the hero pills
  // (full view) AND the modal pills (teleported overlay) drive the SAME filter.
  var _recoFindState = null;
  // True once a find-filter has been APPLIED to the current DOM: clearing it
  // must reset exactly those elements. On a fresh mount it's false, so
  // _recoApplyFindFilter leaves the standard cat/activity/search filters' own
  // inline displays untouched.
  var _recoFindApplied = false;

  // Stable per-item key for the find-filter: the item's id when present,
  // otherwise a synthetic 'idx:<index>' key (best-effort — id-less items
  // can't be re-matched after a re-render, they just drop out of the lens).
  function _recoItemKey(it, i) {
    return (it && it.id != null && String(it.id) !== '') ? String(it.id) : 'idx:' + i;
  }

  // Item IDS that "drive" a findings pill, from the computed model:
  //   dup        → every member of the exact-name duplicate groups
  //   redundant  → every member of the same-role redundant groups
  //   coverage   → every Clothing item (they are what the matrix scores)
  //   gaps       → Clothing items that match a band × activity cell with a gap
  function _recoFindIdxSet(key, data, GK) {
    var set = {};
    if (!data) return set;
    if (key === 'dup' || key === 'redundant') {
      var groups = data.dupes ? data.dupes.groups : [];
      var items = Array.isArray(data.items) ? data.items : [];
      for (var g = 0; g < groups.length; g++) {
        var grp = groups[g];
        var isExact = grp.reason.indexOf('Exact') === 0;
        if ((key === 'dup') !== isExact) continue;
        if (grp.keepIdx != null && items[grp.keepIdx]) set[_recoItemKey(items[grp.keepIdx], grp.keepIdx)] = true;
        for (var s = 0; s < (grp.sell || []).length; s++) {
          var si = grp.sell[s].idx;
          if (items[si]) set[_recoItemKey(items[si], si)] = true;
        }
      }
      return set;
    }
    var items2 = Array.isArray(data.items) ? data.items : [];
    // weightless → every item whose weight the totals cannot count, whatever
    // its category (an unweighed tent is as unwiegheable as a sock).
    if (key === 'weightless') {
      for (var wi = 0; wi < items2.length; wi++) {
        if (_itemWeightG(items2[wi]) <= 0) set[_recoItemKey(items2[wi], wi)] = true;
      }
      return set;
    }
    var kit = GK || _recoGk();
    var cov = data.coverage;
    var rows = cov && cov.rows ? cov.rows : [];
    for (var i = 0; i < items2.length; i++) {
      var it = items2[i];
      // Canonical key, never the display label: `_itemCategory` is translated
      // under a non-English UI, which made this filter match nothing.
      if (_itemCatKey(it) !== 'Clothing') continue;
      if (key === 'coverage') { set[_recoItemKey(it, i)] = true; continue; }
      if (key === 'gaps') {
        for (var r = 0; r < rows.length; r++) {
          var cells = rows[r].cells || [];
          for (var c = 0; c < cells.length; c++) {
            if (cells[c].state !== 'gap') continue;
            if (!kit || typeof kit.matchForBandActivity !== 'function'
              || kit.matchForBandActivity(it, rows[r].band.key, cells[c].act)) {
              set[_recoItemKey(it, i)] = true;
              r = rows.length; break;
            }
          }
        }
      }
    }
    return set;
  }

  // Reset the DOM-driven cat/activity/search filters so a pill filter is the
  // only active lens (it is applied LAST, overriding the others).
  function _recoResetDomFilters(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var chips = slotEl.querySelectorAll('.gc-chip[data-cat], .gc-chip[data-activity]');
    for (var i = 0; i < chips.length; i++) chips[i].classList.remove('active');
    var alls = slotEl.querySelectorAll('.gc-chip[data-cat="all"], .gc-chip[data-activity="all"]');
    for (var a = 0; a < alls.length; a++) alls[a].classList.add('active');
    var si = slotEl.querySelector('#gc-panel-search');
    if (si) si.value = '';
    var clearBtn = slotEl.querySelector('#gc-search-clear');
    if (clearBtn) clearBtn.hidden = true;
  }

  // Resolve the id-keyed find filter against the CURRENT item list, returning
  // { curIdx: true } for the indices that still match (items re-resolve by id,
  // so a delete/add/edit that shifts indices doesn't break the lens).
  function _recoResolveFindIds(st) {
    var out = {};
    if (!st || !st.idSet) return out;
    var items = _readItems();
    for (var i = 0; i < items.length; i++) {
      if (st.idSet[_recoItemKey(items[i], i)]) out[String(i)] = true;
    }
    return out;
  }

  // Apply (or clear) the module-scope find filter against the current closet
  // DOM: hide every card/row/vis-card whose data-idx isn't in the id-resolved
  // set, and render a "✕ Clear" chip above the list. Runs AFTER the standard
  // cat/activity/search restore so it is the final override.
  function _recoApplyFindFilter(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var st = _recoFindState;
    var selectors = ['.gc-card', '.gc-table-row', '.vis-card'];
    var hasSet = st && st.idSet && Object.keys(st.idSet).length > 0;
    if (hasSet) {
      // Re-resolve by id on every apply — this is what makes the filter
      // survive re-renders/refreshes (user request: "persist filter by id").
      var cur = _recoResolveFindIds(st);
      var matched = Object.keys(cur).length;
      if (matched === 0) {
        // Every item behind the pill is gone (e.g. the dup items were
        // deleted) — the lens is meaningless, clear it instead of hiding all.
        _recoFindState = null;
        st = null;
        hasSet = false;
      } else {
        for (var s = 0; s < selectors.length; s++) {
          var els = slotEl.querySelectorAll(selectors[s]);
          for (var q = 0; q < els.length; q++) {
            var el = els[q];
            var di = el.getAttribute('data-idx');
            el.style.display = (di !== null && cur[di]) ? '' : 'none';
          }
        }
        _recoFindApplied = true;
      }
    }
    if (!hasSet && _recoFindApplied) {
      // Clear the previously-applied find-filter hiding (the pill flow resets
      // the standard filters first, so '' is the correct visible state).
      for (var s2 = 0; s2 < selectors.length; s2++) {
        var els2 = slotEl.querySelectorAll(selectors[s2]);
        for (var q2 = 0; q2 < els2.length; q2++) els2[q2].style.display = '';
      }
      _recoFindApplied = false;
    }
    // else: no find-filter was ever applied to this DOM — leave the standard
    // cat/activity/search filters' own inline displays untouched.
    var bar = slotEl.querySelector('#gc-find-filter-bar');
    if (bar) {
      if (!hasSet) { bar.hidden = true; bar.innerHTML = ''; }
      else {
        bar.hidden = false;
        var n = Object.keys(_recoResolveFindIds(st)).length;
        bar.innerHTML = '<span class="gc-find-filter-lbl">' + (st.label || _t('panel.gearCloset.filtered', 'Filtered')) + ' · ' + n + ' ' + _t('panel.gearCloset.item', 'item') + (n === 1 ? '' : 's') + '</span>'
          + '<button type="button" class="gc-find-filter-clear" id="gc-find-filter-clear" aria-label="' + _t('panel.gearCloset.clearFindingsFilter', 'Clear findings filter') + '">✕ ' + _t('panel.gearCloset.clear', 'Clear') + '</button>';
        // The clear chip is created dynamically (the bar starts empty), so it
        // can't be pre-bound at mount — attach it here, right after render.
        var clearBtn = bar.querySelector('#gc-find-filter-clear');
        if (clearBtn && typeof clearBtn.addEventListener === 'function') {
          clearBtn.addEventListener('click', function () {
            _recoFindState = null;
            _recoApplyFindFilter(slotEl);
          });
        }
      }
    }
    _syncClosetGroupHeaders(slotEl);
  }

  // Shared pill-click handler: compute the item set for the key from a fresh
  // recompute (indices match the rendered DOM), set the module-scope state,
  // reset the other filters, and apply. Empty set → clears the filter (e.g.
  // tapping "0 gaps" when fully covered just shows everything again).
  function _recoFindFilter(slotEl, key) {
    if (!slotEl) return;
    var data = _recoCompute(_readItems(), _recoGk());
    var idSet = _recoFindIdxSet(key, data, _recoGk());
    var has = Object.keys(idSet).length > 0;
    _recoFindState = has ? { key: key, idSet: idSet, label: RECO_FIND_LABELS[key] || key } : null;
    if (has) _recoResetDomFilters(slotEl);
    _recoApplyFindFilter(slotEl);
    if (has) {
      var first = null;
      var selectors = ['.gc-card', '.gc-table-row', '.vis-card'];
      for (var s = 0; s < selectors.length && !first; s++) {
        var els = slotEl.querySelectorAll(selectors[s]);
        for (var q = 0; q < els.length; q++) {
          if (els[q].style.display !== 'none') { first = els[q]; break; }
        }
      }
      if (first && typeof first.scrollIntoView === 'function') {
        try { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
      }
    }
  }

  // Render the read-only recommendations modal markup from the computed model.
  function _recoModalHtml(data, GK) {
    var kit = GK || _recoGk();
    var s = data.snapshot;
    // THREE chips, not five: carry + worn + consumable ARE the total, so one
    // breakdown chip says the same thing the three separate chips did without
    // making the reader add them up (audit: the row restated one number four
    // times).
    // Three stat cards, not a run-on line: icon tile + value + label, so the
    // numbers read at a glance instead of being parsed out of a sentence.
    var snap = '<div class="gcr-snap">'
      + '<div class="gcr-stat"><span class="gcr-stat-ico" aria-hidden="true">' + _gcSvg('svgBox', '🎒') + '</span>'
      + '<span class="gcr-stat-v">' + s.totalItems + '</span><span class="gcr-stat-l">' + _t('panel.gearCloset.items', 'items') + '</span></div>'
      + '<div class="gcr-stat"><span class="gcr-stat-ico" aria-hidden="true">' + _gcSvg('svgScale', '⚖️') + '</span>'
      + '<span class="gcr-stat-v">' + _fmtWeight(s.totalWeight) + '</span><span class="gcr-stat-l">' + _t('panel.gearCloset.total', 'total') + '</span></div>'
      // Zero segments are DROPPED: a closet with nothing worn read
      // "27.4kg Carry · 0g Worn · 0g consumable", which restated the total and
      // printed two absences. The card states only the weights that exist.
      // The breakdown is a SECOND telling of the total, and it only earns its
      // row when the numbers actually differ: an all-carry closet printed
      // "34.5kg total" beside "34.5kg Carry". With worn/consumable weight the
      // line explains the total instead of repeating it.
      + ((s.wornWeight > 0 || s.consumableWeight > 0)
        ? '<div class="gcr-stat gcr-stat--wide"><span class="gcr-stat-ico" aria-hidden="true">' + _gcSvg('svgLayers', '📦') + '</span>'
          + '<span class="gcr-stat-v">' + _fmtWeight(s.baseWeight) + '</span><span class="gcr-stat-l">' + _t('panel.gearCloset.carry', 'Carry')
          + (s.wornWeight > 0 ? ' · ' + _fmtWeight(s.wornWeight) + ' ' + _t('panel.gearCloset.worn', 'Worn') : '')
          + (s.consumableWeight > 0 ? ' · ' + _fmtWeight(s.consumableWeight) + ' ' + _t('panel.gearCloset.consumable', 'consumable') : '') + '</span></div>'
        : '')
      + '</div>';
    // Findings pills row (user request) — shared renderer, same pills as the
    // full hero. Hidden when the closet has no Clothing items (no coverage
    // model to score). In the modal the pills close it and filter the closet.
    var findHtml = _recoFindingsHtml(data.findings || {});

    // The pack line joins the verdict row: the badge already NAMES the pack, so
    // a second full-width line for the same pack was one row of restatement.
    var bp = '';
    if (s.bp) {
      bp = '<span class="gcr-bp">🎒 <strong>' + _esc(s.bp.name) + '</strong>'
        + (s.bp.capacity != null && s.bp.capacity !== '' ? ' · ' + _esc(String(s.bp.capacity)) + 'L' : '')
        + (s.bp.comfortG != null && Number(s.bp.comfortG) > 0 ? ' · ≤ ' + _fmtWeight(Number(s.bp.comfortG)) + ' ' + _t('panel.gearCloset.comfort', 'comfort') : '')
        + '</span>';
    }

    // Coverage matrix (activity columns × band rows).
    var cov = data.coverage;
    var actsHtml = cov.acts.map(function (a) {
      var ic = (kit && kit.ACT_BASE_ICONS) ? (kit.ACT_BASE_ICONS[a] || '📍') : '📍';
      return '<th scope="col" title="' + _esc((kit && typeof kit.actDisplay === 'function') ? kit.actDisplay(a) : a) + '">' + _esc(ic) + '</th>';
    }).join('');
    var rowsHtml = cov.rows.map(function (row) {
      var cells = row.cells.map(function (cell) {
        var m = 'gcr-m-' + cell.state;
        var lbl = cell.state === 'covered'
          ? _t('panel.gearCloset.cellCovered', 'Covered —') + ' ' + cell.frac + ' ' + _t('panel.gearCloset.layersPresent', 'layers present')
          : (cell.state === 'partial' ? _t('panel.gearCloset.cellPartial', 'Partial —') + ' ' + cell.frac + ' ' + _t('panel.gearCloset.layers', 'layers') : _t('panel.gearCloset.cellGap', 'Gap —') + ' ' + cell.frac + ' ' + _t('panel.gearCloset.layersMissing', 'layers missing'));
        var cellTitle = row.band.label + ' · ' + lbl;
        var mark = cell.state === 'covered' ? _gcSvg('svgCheck', '✓')
          : (cell.state === 'partial' ? _GCR_HALF : _gcSvg('svgX', '✗'));
        return '<td class="' + m + '" title="' + _esc(cellTitle) + '"><span class="gcr-cell-mark">'
          + mark + '</span></td>';
      }).join('');
      return '<tr><th scope="row" class="gcr-band">' + _esc(row.band.icon || '') + ' ' + _esc(row.band.label) + '</th>' + cells + '</tr>';
    }).join('');
    var matrix = cov.total
      ? '<div class="gcr-matrix-wrap"><table class="gcr-matrix"><thead><tr><th class="gcr-band-hd"></th>' + actsHtml + '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>'
      : '<div class="gcr-empty">' + _t('panel.gearCloset.noItemsYet', 'No closet items yet — add gear to see your coverage.') + '</div>';
    // The marks ARE the legend: the matrix prints ✓/◐/✗ in every cell, so a
    // row of coloured dots explaining those same three glyphs was a second
    // telling with its own three elements.
    var legend = '<div class="gcr-legend">'
      + '<span class="gcr-legend-marks">'
      + '<span class="gcr-legend-key gcr-legend-key--covered">' + _gcSvg('svgCheck', '✓') + ' ' + _t('panel.gearCloset.covered', 'covered') + '</span>'
      + '<span class="gcr-legend-key gcr-legend-key--partial">' + _GCR_HALF + ' ' + _t('panel.gearCloset.partial', 'partial') + '</span>'
      + '<span class="gcr-legend-key gcr-legend-key--gap">' + _gcSvg('svgX', '✗') + ' ' + _t('panel.gearCloset.gap', 'gap') + '</span></span>'
      + '<span class="gcr-tally">' + cov.covered + ' · ' + cov.partial + ' · ' + cov.gap
      + ' ' + _t('panel.gearCloset.gapCells', 'gap cells') + '</span></div>';

    // Shelter · Sleep · Companion — the roles the Clothing matrix cannot score.
    // One pill per category: ✓ when the closet answers every owned role, the
    // count + the missing roles when it does not. Companion only appears when a
    // dog kit exists at all (see RECO_KIT_SPECS).
    var kitRow = '';
    if (data.kitCoverage && data.kitCoverage.length) {
      kitRow = '<div class="gcr-kit">' + data.kitCoverage.map(function (c) {
        var covered = !c.missing.length;
        return '<span class="gcr-kit-item ' + (covered ? 'gcr-kit-ok' : 'gcr-kit-warn') + '">'
          + '<span class="gcr-kit-ico" aria-hidden="true">' + _gcSvg('svgBox', c.icon) + '</span>'
          + '<span class="gcr-kit-name">' + _esc(_recoKitStr(c.label)) + '</span>'
          + (covered
            ? '<span class="gcr-kit-mark" aria-hidden="true">' + _gcSvg('svgCheck', '✓') + '</span>'
            : '<span class="gcr-kit-count"><strong>' + c.have + '/' + c.total + '</strong> — ' + _t('panel.gearCloset.add', 'add:') + ' ' + c.missing.map(function (m) { return _esc(_recoKitStr(m)); }).join(' · ') + '</span>')
          + '</span>';
      }).join('') + '</div>';
    }

    // Top gaps.
    var gapsHtml;
    if (data.gaps.length) {
      gapsHtml = '<ul class="gcr-gaps">' + data.gaps.map(function (g) {
        var bandLbl = g.kind === 'kit' ? _recoKitStr(g.bandLabel) : g.bandLabel;
        return '<li class="gcr-gap' + (g.kind === 'kit' ? ' gcr-gap--kit' : '') + '"><span class="gcr-gap-band">' + _esc(g.bandIcon) + ' ' + _esc(bandLbl) + '</span>'
          + (g.actTxt ? '<span class="gcr-gap-act">' + _esc(g.actTxt) + '</span>' : '')
          + '<span class="gcr-gap-missing">' + _t('panel.gearCloset.add', 'add:') + ' ' + g.missing.map(function (m) { return _esc(_recoKitStr(m)); }).join(' · ') + '</span></li>';
      }).join('') + '</ul>';
    } else {
      gapsHtml = '<div class="gcr-empty gcr-empty--ok">🎉 ' + _t('panel.gearCloset.allCovered', 'Every Clothing layer is covered for every activity × temperature.') + '</div>';
    }

    // Duplicates / things to sell.
    var dupHtml;
    if (data.dupes.groups.length) {
      dupHtml = '<div class="gcr-dups">' + data.dupes.groups.map(function (g) {
        return '<div class="gcr-dup">'
          + '<div class="gcr-dup-head">'
          + '<span class="gcr-dup-reason">' + _gcSvg('svgRepeat', _GCR_REPEAT) + _esc(g.reason) + '</span>'
          + '<span class="gcr-dup-drop" title="' + _esc(_t('panel.gearCloset.recoShed', 'shed')) + '">' + _GCR_DOWN + _fmtWeight(g.drop) + '</span>'
          + '<button type="button" class="gcr-btn gcr-btn--sm gcr-btn--primary gcr-select" data-gcr-select="' + g.sell.map(function (x) { return x.idx; }).join(',') + '">'
          + _gcSvg('svgCheck', '✓') + '<span>' + _t('panel.gearCloset.selectInCloset', 'Select in closet') + '</span></button>'
          + '</div>'
          + '<div class="gcr-dup-list">'
          + '<div class="gcr-dup-item gcr-dup-keep"><span class="gcr-dup-ico" aria-hidden="true">' + _gcSvg('svgCheck', '✅') + '</span>'
          + '<span class="gcr-dup-name">' + _t('panel.gearCloset.keep', 'Keep') + ' <strong>' + _esc(g.keepName) + '</strong></span>'
          + '<span class="gcr-dup-w">' + _fmtWeight(g.keepWeight) + '</span></div>'
          + g.sell.map(function (x) { return '<div class="gcr-dup-item gcr-dup-sell"><span class="gcr-dup-ico" aria-hidden="true">' + _gcSvg('svgX', '🔻') + '</span>'
            + '<span class="gcr-dup-name">' + _esc(x.name) + '</span><span class="gcr-dup-w">' + _fmtWeight(x.weight) + '</span></div>'; }).join('')
          + '</div>'
          + '</div>';
      }).join('') + '</div>';
    } else {
      dupHtml = '<div class="gcr-empty gcr-empty--ok">🎉 ' + _t('panel.gearCloset.noDuplicates', 'No obvious duplicates — everything earns its weight.') + '</div>';
    }

    // Missing weights: the items every total has to skip. Reuses the gaps list
    // styling (category · name) so the digest stays one visual vocabulary.
    var noWtHtml;
    if (data.weightless && data.weightless.length) {
      noWtHtml = '<ul class="gcr-gaps">' + data.weightless.map(function (it) {
        return '<li class="gcr-gap"><span class="gcr-gap-band">' + _esc(it.category) + '</span>'
          + '<span class="gcr-gap-missing">' + _esc(it.name) + ' · ' + _t('panel.gearCloset.recoNoWeight', 'no weight') + '</span></li>';
      }).join('') + '</ul>';
    } else {
      noWtHtml = '<div class="gcr-empty gcr-empty--ok">🎉 ' + _t('panel.gearCloset.recoNoWeightOk', 'Every item has a recorded weight.') + '</div>';
    }
    // Missing weights belong to the OVERVIEW, not a fifth tab: it is one list
    // about the totals beside it, and a tab that appears only when some item
    // lacks a weight is a tab that moves the other three around.
    var weightlessSection = '<section class="gcr-sec" data-gcr-sec="weightless">'
      + '<div class="gcr-sec-title"><span class="gcr-sec-ico" aria-hidden="true">' + _gcSvg('svgScale', '⚖️') + '</span>'
      + '<span class="gcr-sec-name">' + _gcStripLeadEmoji(_t('panel.gearCloset.recoWeightless', '⚖️ Missing weights')) + '</span>'
      + ' <span class="gcr-sec-sub">' + _t('panel.gearCloset.recoWeightlessSub', 'Items with no recorded weight — no total can count them') + '</span></div>'
      + noWtHtml + '</section>';
    // FOUR TABS over four panels (user request). The dialog used to stack every
    // section into one scroll: the same counts appeared in the stat row, the
    // findings pills and again in each section heading, and the reader had to
    // travel past three sections to reach the fourth.
    var tabDefs = [
      { key: 'overview', label: _t('panel.gearCloset.recoTabOverview', 'Overview') },
      { key: 'coverage', label: _t('panel.gearCloset.recoTabCoverage', 'Coverage') },
      { key: 'gaps', label: _t('panel.gearCloset.recoTabGaps', 'Gaps') },
      { key: 'dupes', label: _t('panel.gearCloset.recoTabDupes', 'Duplicates') }
    ];
    var tabsHtml = '<div class="gcr-tabs" role="tablist" aria-label="' + _esc(_t('panel.gearCloset.recoTabsAria', 'Recommendations sections')) + '">'
      + tabDefs.map(function (td, ti) {
        return '<button type="button" class="gcr-tab' + (ti === 0 ? ' is-active' : '') + '" role="tab"'
          + ' id="gcr-tab-' + td.key + '" aria-controls="gcr-panel-' + td.key + '"'
          + ' aria-selected="' + (ti === 0 ? 'true' : 'false') + '" tabindex="' + (ti === 0 ? '0' : '-1') + '"'
          + ' data-gcr-tab="' + td.key + '">' + _esc(td.label) + '</button>';
      }).join('') + '</div>';

    return '<div class="gcr-modal" role="dialog" aria-modal="true" aria-labelledby="gcr-title">'
      + '<div class="gcr-head">'
      // ONE MARK, NOT TWO. The icon tile carries the plate glyph, so the title
      // states the name only — it used to open with the same 📊 the tile above
      // it already showed, and the head read as a doubled icon (user request:
      // "remove the duplicated icon"). The tile is decorative: the title beside
      // it is the dialog's accessible name (`aria-labelledby="gcr-title"`).
      + '<div class="gcr-head-title"><span class="gcr-ico" aria-hidden="true">' + _gcSvg('svgChart', '📊') + '</span><div>'
      + '<div class="gcr-title" id="gcr-title">' + _t('panel.gearCloset.recoModalTitle', 'Gear Recommendations &amp; Gaps') + '</div>'
      + '<div class="gcr-sub">' + _t('panel.gearCloset.recoSub', 'Read-only summary · duplicate removal is a closet action you confirm') + '</div>'
      + '</div></div>'
      + '<button type="button" class="gcr-close" data-gcr-close aria-label="' + _t('panel.gearCloset.close', 'Close') + '">✕</button>'
      + '</div>'
      + tabsHtml
      + '<div class="gcr-body">'
      + '<section class="gcr-panel" id="gcr-panel-overview" role="tabpanel" aria-labelledby="gcr-tab-overview" data-gcr-sec="snapshot" data-gcr-panel="overview">'
      + snap + findHtml + '<div class="gcr-verdict">' + data.verdict + bp + '</div>'
      + kitRow + weightlessSection + '</section>'
      // One panel per tab. The tab label IS the section name, so the panels
      // carry no second title: "Layer coverage" heading a Coverage tab was the
      // same words twice, and the row of four headings is what made the dialog
      // a 2000px scroll.
      + '<section class="gcr-panel" id="gcr-panel-coverage" role="tabpanel" aria-labelledby="gcr-tab-coverage" data-gcr-sec="coverage" data-gcr-panel="coverage" hidden>'
      + '<p class="gcr-cap">' + _t('panel.gearCloset.recoLayerCoverageSub', 'Clothing × temperature × activity') + '</p>'
      + matrix + legend + '</section>'
      + '<section class="gcr-panel" id="gcr-panel-gaps" role="tabpanel" aria-labelledby="gcr-tab-gaps" data-gcr-sec="gaps" data-gcr-panel="gaps" hidden>'
      + gapsHtml + '</section>'
      + '<section class="gcr-panel" id="gcr-panel-dupes" role="tabpanel" aria-labelledby="gcr-tab-dupes" data-gcr-sec="dupes" data-gcr-panel="dupes" hidden>'
      + (data.dupes.count ? '<p class="gcr-cap">' + _t('panel.gearCloset.recoKeepLightest', 'keep the lightest · shed') + ' ' + _fmtWeight(data.dupes.drop) + '</p>' : '')
      + dupHtml + '</section>'
      + '</div>'
      + '</div>';
  }

  // Check the closet's row boxes for the given item indices (data-idx), then
  // let the caller refresh the bulk bar (the bind-scoped updater). The header
  // select-all box has no data-idx, so it is never affected.
  function _selectItemIndices(slotEl, idxList) {
    if (!slotEl || !idxList || !idxList.length) return;
    var set = {};
    for (var i = 0; i < idxList.length; i++) set[String(idxList[i])] = true;
    var boxes = slotEl.querySelectorAll('.gc-item-checkbox');
    for (var c = 0; c < boxes.length; c++) {
      var attr = boxes[c].getAttribute('data-idx');
      if (attr !== null && set[attr]) boxes[c].checked = true;
    }
  }

  // Open the Trip Dialed Recommendations modal (teleported to <body> like the
  // other shared dialogs). `updater` is the bind-scoped bulk-selection
  // refresher so "Select in closet" highlights the sell candidates and shows
  // the bulk bar.
  // `focusSection` (optional) deep-links the dialog to a section — e.g. the
  // hero gaps pill opens it with the 🩹 Top gaps section scrolled + highlighted
  // (gaps are missing layers, so the pill shows the list instead of filtering).
  function _openRecommendations(slotEl, updater, focusSection) {
    if (typeof document === 'undefined' || !document.body) return;
    var items = _readItems();
    var GK = _recoGk();
    var data = _recoCompute(items, GK);
    var overlay = document.createElement('div');
    overlay.setAttribute('class', 'gcr-backdrop');
    overlay.setAttribute('id', 'gcr-overlay');
    overlay.innerHTML = _recoModalHtml(data, GK);
    document.body.appendChild(overlay);
    var prevActive = document.activeElement || null;
    function close() {
      if (typeof overlay.remove === 'function') overlay.remove();
      else if (overlay.parentNode && typeof overlay.parentNode.removeChild === 'function') overlay.parentNode.removeChild(overlay);
      if (typeof document.removeEventListener === 'function') document.removeEventListener('keydown', onKey);
      if (prevActive && typeof prevActive.focus === 'function') { try { prevActive.focus(); } catch (_) {} }
    }
    function onKey(e) {
      if (e && e.key === 'Escape') { e.preventDefault(); close(); }
    }
    document.addEventListener('keydown', onKey);
    var closers = overlay.querySelectorAll('[data-gcr-close]');
    for (var i = 0; i < closers.length; i++) closers[i].addEventListener('click', close);
    // ── Tabs: click to switch, arrows/Home/End to move ───────────────────
    // A tablist is one tab stop with roving tabindex, so Left/Right must move
    // BOTH the selection and focus; without the key handler the other three
    // tabs were mouse-only.
    var tabBtns = overlay.querySelectorAll('[data-gcr-tab]');
    for (var tb = 0; tb < tabBtns.length; tb++) {
      tabBtns[tb].addEventListener('click', function () {
        _gcrActivateTab(overlay, this.getAttribute('data-gcr-tab'));
      });
    }
    var tabRow = overlay.querySelector ? overlay.querySelector('.gcr-tabs') : null;
    if (tabRow && typeof tabRow.addEventListener === 'function') {
      tabRow.addEventListener('keydown', function (e) {
        var k = e && e.key;
        if (k !== 'ArrowRight' && k !== 'ArrowLeft' && k !== 'Home' && k !== 'End') return;
        var tabs = overlay.querySelectorAll('[data-gcr-tab]');
        if (!tabs.length) return;
        var at = -1;
        for (var ti = 0; ti < tabs.length; ti++) {
          if (tabs[ti].getAttribute('aria-selected') === 'true') at = ti;
        }
        var next = k === 'Home' ? 0
          : (k === 'End' ? tabs.length - 1
            : (k === 'ArrowRight' ? (at + 1) % tabs.length : (at - 1 + tabs.length) % tabs.length));
        if (e.preventDefault) e.preventDefault();
        _gcrActivateTab(overlay, tabs[next].getAttribute('data-gcr-tab'));
        if (typeof tabs[next].focus === 'function') { try { tabs[next].focus(); } catch (_) {} }
      });
    }
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    var selectors = overlay.querySelectorAll('[data-gcr-select]');
    for (var s = 0; s < selectors.length; s++) {
      selectors[s].addEventListener('click', function () {
        var raw = this.getAttribute('data-gcr-select') || '';
        var idxs = [];
        var parts = raw.split(',');
        for (var p = 0; p < parts.length; p++) {
          var v = parseInt(parts[p], 10);
          if (!isNaN(v)) idxs.push(v);
        }
        _selectItemIndices(slotEl, idxs);
        if (typeof updater === 'function') updater();
        close();
        var wrap = slotEl && typeof slotEl.closest === 'function' ? slotEl.closest('.rail-sheet-wrapper') : null;
        var target = wrap || slotEl;
        if (target && typeof target.scrollIntoView === 'function') {
          try { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
        }
      });
    }
    // Findings pills (shared renderer with the hero) — tapping one filters the
    // closet list to the items that drive that pill, then closes the modal
    // (the pill's filter lens replaces the read-only overlay). EXCEPT gaps:
    // we're already inside the dialog, so the gaps pill scrolls to + highlights
    // the 🩹 Top gaps section instead (user request).
    var findPills = overlay.querySelectorAll('[data-gcr-find]');
    for (var fp = 0; fp < findPills.length; fp++) {
      findPills[fp].addEventListener('click', function () {
        var key = this.getAttribute('data-gcr-find');
        if (key === 'gaps') { _recoFocusSection(overlay, 'gaps'); return; }
        close();
        if (slotEl) _recoFindFilter(slotEl, key);
      });
    }
    var first = overlay.querySelector('[data-gcr-close]');
    if (first && typeof first.focus === 'function') { try { first.focus(); } catch (_) {} }
    // Deep-link focus (e.g. the hero gaps pill → open with Top gaps in view).
    if (focusSection) _recoFocusSection(overlay, focusSection);
  }

  // Scroll a recommendations-dialog section into view and pulse-highlight it
  // (used by the gaps pill: gaps are MISSING layers, so instead of filtering
  // to nothing the pill deep-links to the gap list).
  // Which tab a deep-link lands on. The dialog's sections are panels now, so
  // "focus the gaps section" means "select the Gaps tab" — a hidden panel
  // cannot be scrolled into view.
  var _GCR_TAB_FOR_SECTION = { overview: 'overview', snapshot: 'overview', weightless: 'overview', coverage: 'coverage', gaps: 'gaps', dupes: 'dupes' };
  function _gcrActivateTab(overlay, key) {
    if (!overlay || typeof overlay.querySelectorAll !== 'function') return '';
    var map = _GCR_TAB_FOR_SECTION;
    var want = map[key] || '';
    if (!want) return '';
    var tabs = overlay.querySelectorAll('[data-gcr-tab]');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-gcr-tab') === want;
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
      tabs[i].setAttribute('tabindex', on ? '0' : '-1');
      if (tabs[i].classList) tabs[i].classList.toggle('is-active', on);
    }
    var panels = overlay.querySelectorAll('[data-gcr-panel]');
    for (var p = 0; p < panels.length; p++) {
      if (panels[p].getAttribute('data-gcr-panel') === want) panels[p].removeAttribute('hidden');
      else panels[p].setAttribute('hidden', '');
    }
    return want;
  }

  function _recoFocusSection(overlay, secKey) {
    if (!overlay || typeof overlay.querySelector !== 'function') return;
    _gcrActivateTab(overlay, secKey);
    var sec = overlay.querySelector('[data-gcr-sec="' + secKey + '"]');
    if (!sec || typeof sec.classList === 'undefined') return;
    sec.classList.add('gcr-sec-focus');
    if (typeof sec.scrollIntoView === 'function') {
      try { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
    }
    if (typeof window !== 'undefined' && window.setTimeout) {
      window.setTimeout(function () { sec.classList.remove('gcr-sec-focus'); }, 2600);
    }
  }

  /* ── Panel export ──────────────────────────────────────────────── */
  var GearClosetPanel = {
    mount: mount,
    // Trip Dialed Recommendations — public seams so tests and other surfaces
    // can compute/build without a full DOM mount. These ARE the shared "share
    // view": the Gear Optimizer's ⋯ menu calls openRecommendations(null, null)
    // to open this same digest (one implementation, no duplicated engine).
    buildRecommendations: function (items, GK) {
      var gk = GK || _recoGk();
      return _recoModalHtml(_recoCompute(items || _readItems(), gk), gk);
    },
    openRecommendations: function (slotEl, updater) { _openRecommendations(slotEl, updater); },
    _recoCompute: _recoCompute,
    _recoCoverage: _recoCoverage,
    _recoKitCoverage: _recoKitCoverage,
    _recoDuplicates: _recoDuplicates,
    _recoFindingsHtml: _recoFindingsHtml,
    _recoSummaryPill: _recoSummaryPill,
    _recoFindIdxSet: _recoFindIdxSet,
    // Grouping seam: the nested activity tree (activity → category →
    // subcategory) is covered by tests without a rendered pane (same
    // precedent as the _reco* seams above).
    _computeGroups: _computeGroups,
    _setGroupBy: function (key) { _groupBy = key; },
    _recoFindFilter: _recoFindFilter,
    _recoFocusSection: _recoFocusSection,
    /* MOVE A ROW TO A PACK ZONE (the Pack Load Map's "Move to" control).
     *
     * It lives HERE because this panel owns both halves of that write: the item's
     * FULL edit vocabulary and the cached list the closet and the map read. A
     * caller that built its own payload could blank columns it never sees — the
     * sheets mirror writes the row it is handed — so the map asks for the move
     * rather than performing it. Returns false when the row is not in the closet
     * (a plan-derived placeholder) or no transport is available. */
    setPackZone: function (name, zone) {
      try {
        var items = _readItems();
        if (!items || !items.length) return false;
        var idx = -1;
        for (var i = 0; i < items.length; i++) {
          var nm = String((items[i] && (items[i].name || items[i].item)) || '');
          if (nm === String(name)) { idx = i; break; }
        }
        if (idx === -1) return false;
        var it = items[idx];
        var vocab = _itemToEditVocabulary(it);
        var z = String(zone == null ? '' : zone).trim().toLowerCase();
        // Empty means "no opinion": the map derives the zone from the layer again.
        vocab.packZone = z || undefined;
        it.packZone = vocab.packZone;
        items[idx] = it;
        window.cachedGearItems = items;
        _persistCloset(items);
        _notifyGearChanged();
        var slotEl = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
        if (slotEl && typeof mount === 'function') mount(slotEl);
        if (window.API && typeof window.API.rpc === 'function') {
          window.API.rpc('editGearItemServer', String(name), vocab).catch(function () {
            /* best-effort, like every other closet write: the local cache is
               already correct and the next fetch reconciles. */
          });
        }
        return true;
      } catch (_) { return false; }
    },
    unmount: function (slotEl) {
      // Detach the active-slot reference so the module-level listeners stop
      // acting on a removed slot (they are registered once per page load).
      if (slotEl && window.GearClosetPanel && window.GearClosetPanel._slotEl === slotEl) {
        window.GearClosetPanel._slotEl = null;
      }
    },
    // A shell refresh is not a navigation either — the reader keeps their place
    // in the table (`mount` alone would rebuild from the top).
    refresh: function (slotEl, props) {
      var keep = (typeof _S.captureScroll === 'function') ? _S.captureScroll(slotEl) : null;
      mount(slotEl, props);
      if (keep) _S.restoreScroll(slotEl, keep);
    },
    getContent: function () { return _buildHtml(); }
  };

  // PR-SEP-5 (audit D10, high): a delete the server REFUSED must not be rendered
  // as one that happened.
  //
  // The delete paths are optimistic: `runDelete` prunes the item locally, then
  // `finishDelete` sets `slotEl._gearFetched = true` and re-mounts — and because
  // `mount()` only fetches `if (!slotEl._gearFetched)`, that flag deliberately
  // SKIPS the re-read and paints the pruned cache. On success that is a harmless
  // optimisation. On failure it is a lie that persists: the catch enqueues
  // `gear_item_delete` and then calls `finishDelete()` anyway, so the item is
  // gone from the panel and, with no fetch behind it, STAYS gone for the rest of
  // the session. It comes back on the next reload — or is silently deleted then,
  // if the queue replays. Either way the user is shown a state the server never
  // agreed to. "I deleted it and it was back", and worse, the reverse.
  //
  // The honest state after a refused delete is: the item is still there (that is
  // what the server says), and the request is queued. So it goes back, the fetch
  // flag is CLEARED so the next mount re-reads the truth, and the user is told
  // it is queued rather than done. One owner for both the single and bulk paths,
  // which had the same defect independently.
  function _restoreRefusedDelete(slotEl, item, idx, reason) {
    try {
      var now = _readItems();
      // Re-insert at the original position so the list does not reshuffle under
      // the user. Identity first: if the same item is somehow already back
      // (a refetch restored it), do not add a second copy of it.
      var already = false;
      for (var i = 0; i < now.length; i++) {
        if (now[i] === item) { already = true; break; }
        if (item && now[i] && item.id != null && now[i].id != null
          && String(now[i].id) === String(item.id)) { already = true; break; }
      }
      if (!already && item) {
        var at = (typeof idx === 'number' && idx >= 0 && idx <= now.length) ? idx : now.length;
        now.splice(at, 0, item);
      }
      window.cachedGearItems = now;
      // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
      // of this pair is a second owner of two keys that must stay in lockstep —
      // which is how a confirmed delete came back (67 gone, 53 on the next open).
      _persistCloset(now);
      _notifyGearChanged();
      // CLEARED, not set: the next mount must re-read, or the panel keeps
      // painting a local guess as though it were the server's answer.
      if (slotEl) { slotEl._gearFetched = false; mount(slotEl); }
      var label = (item && (item.name || item.item || item.displayName)) || 'item';
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.gearCloset.deleteQueuedSingle', 'Could not delete "{name}" yet. It is still in your closet and the delete is queued.').replace('{name}', label), 'error');
      }
      if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
        globalThis._Logger.warn('[GearCloset] delete refused; item restored', { name: label, reason: reason });
      }
    } catch (err) {
      if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
        globalThis._Logger.warn('[GearCloset] could not restore a refused delete', { error: (err && err.message) || err });
      }
    }
  }

  // PR-SEP-4c (audit D4): a copy the server did not take must not sit in the
  // closet pretending it did. One owner, mirroring _rollbackInlineRename.
  function _rollbackDuplicateCopy(slotEl, dupIndex, dup, reason) {
    try {
      var now = _readItems();
      // Remove by identity first, then by index: an intervening edit can have
      // re-ordered the array, and removing the wrong row would be a second
      // silent data loss on top of the first.
      var at = -1;
      for (var i = 0; i < now.length; i++) {
        if (now[i] === dup) { at = i; break; }
        if (i === dupIndex && now[i] && dup && now[i].name === dup.name) { at = i; break; }
      }
      if (at >= 0) now.splice(at, 1);
      window.cachedGearItems = now;
      // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
      // of this pair is a second owner of two keys that must stay in lockstep —
      // which is how a confirmed delete came back (67 gone, 53 on the next open).
      _persistCloset(now);
      _notifyGearChanged();
      if (slotEl) { slotEl._gearFetched = false; mount(slotEl); }
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.gearCloset.duplicateFailed', 'Could not duplicate "{name}". It was not saved.').replace('{name}', (dup.name || 'item')), 'error');
      }
      if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
        globalThis._Logger.warn('[GearCloset] duplicate copy not saved', { name: dup.name, reason: reason });
      }
    } catch (err) {
      if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
        globalThis._Logger.warn('[GearCloset] duplicate rollback failed', { error: (err && err.message) || err });
      }
    }
  }

  // PR-SEP-4c (audit D4): mint a duplicate name that is NOT already owned.
  //
  // Pressing Duplicate twice used to mint the same "<name> (Copy)" both times,
  // so the local list held two rows with one name, the sheets upsert overwrote
  // the first copy, and the panel showed two `(Copy)` rows while the server held
  // one — until the next mount cleared `_gearFetched` and the phantom vanished.
  //
  // The ownership test goes through the ONE normalizer (PR-SEP-1 / D8) rather
  // than a fresh comparison, which is the whole point of having built it: this
  // is a third surface that needed to know "do I already own this?", and a
  // private string compare here is how the three-way split happened again.
  function _mintDuplicateName(items, base) {
    var norm = (window.GearNameKey && typeof window.GearNameKey.normGearName === 'function')
      ? function (n) { return window.GearNameKey.normGearName(n); }
      // Same rule, inline, for a pre-boot call before the seam loads.
      : function (n) { return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
    var taken = {};
    for (var i = 0; i < items.length; i++) {
      var key = norm((items[i] && (items[i].name || items[i].item)) || '');
      if (key) taken[key] = true;
    }
    var stem = String(base || 'Item');
    var first = stem + ' (Copy)';
    if (!taken[norm(first)]) return first;
    // Numbered rather than timestamped: "(Copy 2)" reads as a duplicate of the
    // original, where a timestamp reads as a different product.
    for (var n = 2; n < 1000; n++) {
      var candidate = stem + ' (Copy ' + n + ')';
      if (!taken[norm(candidate)]) return candidate;
    }
    return stem + ' (Copy ' + Date.now() + ')';
  }

  // PR-SEP-4b (audit D3): undo a refused rename, and say so. One owner, so the
  // inline path and any future caller cannot each invent a rollback.
  function _rollbackInlineRename(slotEl, idx, originalItem, takenName) {
    try {
      var now = _readItems();
      if (originalItem) now[idx] = originalItem;
      window.cachedGearItems = now;
      // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
      // of this pair is a second owner of two keys that must stay in lockstep —
      // which is how a confirmed delete came back (67 gone, 53 on the next open).
      _persistCloset(now);
      _notifyGearChanged();
      if (slotEl) {
        var scroll = _gcCaptureScroll(slotEl);
        mount(slotEl);
        _gcRestoreScroll(scroll);
      }
      var msg = 'You already have an item named "' + (takenName || '') + '". Rename cancelled.';
      if (typeof window.globalShowToast === 'function') window.globalShowToast(msg, 'error');
      if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
        globalThis._Logger.warn('[GearCloset] rename refused (already owned)', { taken: takenName });
      }
    } catch (err) {
      if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
        globalThis._Logger.warn('[GearCloset] rename rollback failed', { error: (err && err.message) || err });
      }
    }
  }

  // PR-SEP-4: the ONE place a weight type reaches the server. Named so the
  // intent is greppable and so no second copy grows beside it — the D8 shape
  // (one judgement, several owners) is what made this class of defect hard to
  // see in the first place.
  function _persistWeightType(itm, nextType) {
    var name = (itm && (itm.name || itm.item)) || '';
    if (!name) return;
    var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function')
      ? window.API
      : (window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
    if (!api) {
      // No transport at all: the local flip stands (it still drives this
      // session's weight budget) but the user is told it is not saved, rather
      // than being left to discover it at the next reload.
      _reportWeightTypeFailure(name, 'no API available');
      return;
    }
    try {
      var pending = api.rpc('setGearWeightTypeServer', name, nextType);
      if (pending && typeof pending.then === 'function') {
        pending.then(null, function (err) {
          _reportWeightTypeFailure(name, (err && err.message) || 'save failed');
        });
      }
    } catch (err) {
      _reportWeightTypeFailure(name, (err && err.message) || 'save failed');
    }
  }

  function _reportWeightTypeFailure(name, reason) {
    try {
      if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
        globalThis._Logger.warn('[GearCloset] weight type not saved', { name: name, reason: reason });
      }
    } catch (_) { /* logging must never break the UI */ }
    try {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.gearCloset.saveFailedReset', 'Could not save "{name}". It will reset on the next sync.').replace('{name}', name), 'error');
      }
    } catch (_) { /* a toast must never break the UI */ }
  }

  if (typeof window !== 'undefined') {
    // The background import job lives on this panel's existing bridge (no new
    // global): the import dialog starts it, this panel's empty state reads it.
    GearClosetPanel.importJob = _gearImportJob;
    window.GearClosetPanel = GearClosetPanel;

    // Delegated click handling for the inspector subpanel detail actions
    // (registered once per page load). Data-attribute routed so no
    // user-controlled value is interpolated into an inline handler.
    if (typeof document !== 'undefined' && !window._gcDetailDelegated) {
      window._gcDetailDelegated = true;
      document.addEventListener('click', function (e) {
        // ⋯ overflow toggle (detail header): open/close its menu, and close
        // any OTHER open detail menu first so only one shows at a time.
        var moreBtn = e.target && e.target.closest ? e.target.closest('[data-gc-detail-more]') : null;
        if (moreBtn) {
          var ownMenu = moreBtn.parentNode ? moreBtn.parentNode.querySelector('.sp-detail-more-menu') : null;
          document.querySelectorAll('.sp-detail-more-menu').forEach(function (menu) {
            if (menu !== ownMenu) menu.hidden = true;
          });
          if (ownMenu) ownMenu.hidden = !ownMenu.hidden;
          moreBtn.setAttribute('aria-expanded', ownMenu && !ownMenu.hidden ? 'true' : 'false');
          return;
        }
        // Outside-click close for any open detail overflow menu (also resets
        // the trigger's aria-expanded so the a11y state never drifts).
        var openMenu = document.querySelector('.sp-detail-more-menu:not([hidden])');
        if (openMenu && !(e.target && e.target.closest && e.target.closest('.sp-detail-more-menu'))) {
          openMenu.hidden = true;
          var trig = openMenu.parentNode ? openMenu.parentNode.querySelector('[data-gc-detail-more]') : null;
          if (trig) trig.setAttribute('aria-expanded', 'false');
        }

        var btn = e.target && e.target.closest ? e.target.closest('[data-gc-detail]') : null;
        if (!btn) return;
        // A menu item click runs its action AND closes its own menu (the
        // outside-click branch above deliberately skips targets INSIDE the
        // menu, so we close it here) — keeps the footer tidy after Delete's
        // confirm dialog or any other action that doesn't open an overlay.
        var itemMenu = btn.closest ? btn.closest('.sp-detail-more-menu') : null;
        if (itemMenu && !itemMenu.hidden) {
          itemMenu.hidden = true;
          var mTrig = itemMenu.parentNode ? itemMenu.parentNode.querySelector('[data-gc-detail-more]') : null;
          if (mTrig) mTrig.setAttribute('aria-expanded', 'false');
        }
        var action = btn.getAttribute('data-gc-detail');
        var idx = parseInt(btn.getAttribute('data-gc-idx'), 10);
        if (action === 'edit') { if (window.globalEditGearItemFromDetail) window.globalEditGearItemFromDetail(idx); }
        else if (action === 'delete') { if (window.globalDeleteGearItemFromDetail) window.globalDeleteGearItemFromDetail(idx); }
        else if (action === 'trip') { if (window.globalAddGearToTripFromDetail) window.globalAddGearToTripFromDetail(idx); }
        else if (action === 'optimizer') { if (window.globalViewGearInOptimizerFromDetail) window.globalViewGearInOptimizerFromDetail(idx); }
        else if (action === 'duplicate') { if (window.globalDuplicateGearFromDetail) window.globalDuplicateGearFromDetail(idx); }
        else if (action === 'export') {
          var items = _readItems();
          var it = items && items[idx];
          if (it) _openGearExport([it]);
        }
        else if (action === 'image') {
          var imgUrl = btn.getAttribute('data-gc-img');
          var imgName = btn.getAttribute('data-gc-img-name') || '';
          if (window.globalShowImagePreview) window.globalShowImagePreview(imgUrl, imgName, e);
        }
        else if (action === 'cycle-type') {
          var allItems = _readItems();
          var itm = allItems && allItems[idx];
          if (itm) {
            var currType = itm.isWorn ? 1 : (itm.isConsumable ? 2 : 0);
            var nextType = (currType + 1) % 3;
            itm.isWorn = (nextType === 1);
            itm.isConsumable = (nextType === 2);
            itm.markedAsWeightType = nextType;
            try {
              // PR-SEP-6 (audit D7): through the ONE writer. Every hand-written copy
              // of this pair is a second owner of two keys that must stay in lockstep —
              // which is how a confirmed delete came back (67 gone, 53 on the next open).
              _persistCloset(allItems);
            } catch (_) {}
            _notifyGearChanged();
            _refreshDetailSubpanel(itm, idx);
            var panelSlot = window.GearClosetPanel && window.GearClosetPanel._slotEl;
            if (panelSlot) mount(panelSlot);

            // PR-SEP-4 — audit D2 (high: silent non-persistence).
            //
            // Everything above is LOCAL. The flip survived every re-render and
            // died on the next server fetch, because this handler issued no RPC:
            // the panel's entire RPC surface was getGearLibraryFull / add / edit
            // / delete. "I marked my puffy as worn and it went back to base
            // weight when I reloaded it" — and until that reload, worn weight
            // was excluded from base weight on every surface that reads it, so
            // the weight budget was quietly wrong the whole time.
            //
            // The seam already existed and was already allowlisted
            // (setGearWeightTypeServer), fully implemented to write gear_items
            // AND mirror into the sheets `markedAsWeightType` column the closet
            // actually reads. It had ZERO live callers — only the dead All Gear
            // Manager (audit D5) reached it. So this is not new behaviour, it
            // is a missing call.
            //
            // The value is `nextType`, the 0/1/2 the local model already uses.
            // The server's parseSheetWeightType turns '1'/'2' back into 1/2 and
            // anything else into 0, and the sheets column is written as a NUMBER,
            // so every reader's
            // `typeof markedAsWeightType === 'number' && === 1` still holds.
            // (The server's `String(weightType || 'g')` turns base 0 into 'g',
            // which parseSheetWeightType maps back to 0 — correct, but by
            // accident rather than by design, so it is recorded here.)
            //
            // A failure is REPORTED, never swallowed: a silent catch here would
            // recreate D2 exactly, just on a different day.
            _persistWeightType(itm, nextType);
          }
        }
      }, true);
    }
  }

  try {
    // PR-SEP-5b (audit D6): the closet could QUEUE an edit but had no handler
    // for it — `gear_item_edit` was registered only by the Gear Optimizer panel,
    // so a queued closet edit silently replayed as a no-op unless that panel had
    // been mounted in the same session. And `gear_item_add` existed nowhere at
    // all, so an offline add had no way back to the server even in principle.
    //
    // Both are registered HERE, by the panel that produces them. A queue type
    // whose handler lives in a different panel is a queue type that silently
    // drops work, which is the same "reports success, changes nothing" shape as
    // the rest of D6 — just with the failure arriving minutes later and
    // attributed to nothing.
    if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.registerHandler === 'function') {
      window.OfflineQueueService.registerHandler('gear_item_add', function (payload) {
        var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
        if (api && payload && payload.payload) {
          // A queued add is a DELIBERATE duplicate when it came from one of the
          // "add it anyway" paths, so it replays with the same opt-in it was
          // made under — otherwise the replay would be refused by PR-SEP-2 and
          // the user's item would vanish a second time.
          return api.rpc('addGearItemServer', payload.payload,
            payload.allowDuplicate ? { allowDuplicate: true } : undefined);
        }
        return Promise.resolve();
      });
      window.OfflineQueueService.registerHandler('gear_item_edit', function (payload) {
        var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
        if (api && payload && payload.origName && payload.payload) {
          return api.rpc('editGearItemServer', payload.origName, payload.payload);
        }
        return Promise.resolve();
      });
    }

    if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.registerHandler === 'function') {
      window.OfflineQueueService.registerHandler('gear_item_delete', function (payload) {
        var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
        if (api && payload && payload.name) {
          return api.rpc('deleteGearItemServer', payload.name).then(function (res) {
            // The replay is the delete's last chance to be confirmed. Whatever
            // the call answered, this name is no longer owed a hiding: the
            // server removed the row, or it had no such row by that name. A
            // TRANSPORT failure rejects and never reaches here, so the tombstone
            // survives for the next replay — which is why this is a `then` and
            // not a fire-and-forget clear. Deliberately not branching on
            // `persisted`: on REPLAY a no-match is success (the sibling suite
            // pins that asymmetry).
            _clearDeleteTombstones([payload.name]);
            return res;
          });
        }
        return Promise.resolve();
      });
    }

    // A queued delete the queue has GIVEN UP ON is reported, never dropped.
    //
    // `OfflineQueueService` retries each item up to three attempts and then
    // abandons it. Before this handler existed, abandonment meant two silent
    // statements at once: the queue dropped the item, and the tombstone kept
    // hiding the row until its 7-day TTL aged out — so the item reappeared days
    // later out of nowhere (user report: "it comes back on its own") while the
    // user believed the delete had happened. The two records must end together:
    // the moment the queue stops retrying, the hiding stops, and the user is
    // told why.
    if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.registerFailureHandler === 'function') {
      window.OfflineQueueService.registerFailureHandler('gear_item_delete', function (item) {
        var name = item && item.payload ? item.payload.name : '';
        if (!name) return;
        // Release the hiding FIRST, so the item is visible again even if the
        // repaint or the toast below cannot run.
        _clearDeleteTombstones([name]);
        // The panel is usually mounted when this fires (the queue drains while
        // the user watches) — re-read the server's truth so the row is actually
        // back on screen, not merely un-hidden in storage. `_refreshAfterAdd`
        // is the panel's existing "force a re-read" seam (clear the mount's
        // fetch flag, re-mount), so the pattern has one owner.
        try { _refreshAfterAdd(); } catch (_) { /* best-effort repaint */ }
        if (typeof window.globalShowToast === 'function') {
          // Escaped: an item name is user input and the toast renders markup.
          window.globalShowToast(_t('panel.gearCloset.deleteGaveUpTitle', 'Could not delete')
            + ' "' + _esc(name) + '". '
            + _t('panel.gearCloset.deleteGaveUpBody',
              'It is still in your closet and will be retried when you are back online.'), 'error');
        }
        if (globalThis._Logger && typeof globalThis._Logger.warn === 'function') {
          globalThis._Logger.warn('[GearCloset] queued delete abandoned after repeated failures',
            { attempts: (item && item.attempts) || 0 });
        }
      });
    }
  } catch (_) {}
})();
