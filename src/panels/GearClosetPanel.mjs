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
      if (window.appDataStore.healGearTags(items) && window.localStorage) {
        window.localStorage.setItem('td_gear_closet', JSON.stringify(items));
        window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(items));
      }
    } catch (_) { /* best-effort — never break the read */ }
    return items;
  }

  function _readItems() {
    if (typeof window === 'undefined') return [];
    if (Array.isArray(window.cachedGearItems)) return _healCachedTags(window.cachedGearItems);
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
  function _catIcon(cat) {
    var tx = _tax();
    if (tx) return tx.icon(cat);
    var k = String(cat || '').trim();
    var n = k.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    var legacy = { 'clothing': '🧥', 'companion': '🐕', 'sleep': '🛌', 'nutrition': '🍳', 'essentials': '🧭', 'other': '📦' };
    return legacy[n] || '📦';
  }
  function _catLabel(cat) {
    var tx = _tax();
    if (tx) return tx.label(cat);
    return String(cat || '').trim();
  }
  // Canonical per-category color (GearTaxonomy.color) — used to tint the
  // category weight bars so each category has its own accent. Falls back to
  // the taxonomy cyan when the bridge is missing (same degrade as _catIcon).
  function _catColor(cat) {
    var tx = _tax();
    if (tx && typeof tx.color === 'function') return tx.color(cat);
    return '#38bdf8';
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
      subParts.push((sp.length > 1 ? sp.slice(1).join('>') : subTokens[st]).trim());
    }
    return subParts.filter(Boolean).join(', ');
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

  // Table name-cell visual: same resolution chain as the card icon
  // (photo > subcategory icon > detected emoji > category emoji) but wrapped
  // in a tinted chip so the table row shows the item's own visual, not a
  // bare category glyph (user request — the td used to render only the
  // generic category emoji with no tint or photo).
  function _tdNameVisual(item) {
    var img = (typeof item.imgUrl === 'string' && /^https?:\/\//i.test(item.imgUrl)) ? item.imgUrl : '';
    if (img) {
      // Single-quoted src so _escUrl's quote/backslash escaping applies
      // (mirrors _cardVisual's XSS-safe img contract, AGENTS.md §3.6).
      return '<span class="gc-td-name-ico gc-td-name-ico--img" aria-hidden="true"><img class="gc-td-name-img" src=\'' + _escUrl(img) + '\' alt="" loading="lazy" /></span>';
    }
    var glyph = _subCatIcon(item)
      || (window.globalGetGearIcon ? window.globalGetGearIcon(item.name || '', item.category) : '')
      || _catIcon(item.category);
    return '<span class="gc-td-name-ico" aria-hidden="true">' + glyph + '</span>';
  }

  // Card icon visual: prefer the item's real photo (http(s) imgUrl), else
  // the canonical subcategory icon, else the detected element emoji, else the
  // category emoji. Returns the full inner-HTML for .gc-card-ico-wrap. Mirrors
  // the detail hero resolution (user request — image > subcategory > emoji).
  function _cardVisual(item) {
    var img = (typeof item.imgUrl === 'string' && /^https?:\/\//i.test(item.imgUrl)) ? item.imgUrl : '';
    if (img) {
      // Single-quoted src so _escUrl's quote/backslash escaping applies
      // (it escapes ' and \\ but NOT " — double-quoting here would let a
      // crafted http(s) URL inject an onerror handler, AGENTS.md §3.6).
      return '<img class="gc-card-ico-img" src=\'' + _escUrl(img) + '\' alt="" loading="lazy" />';
    }
    return _subCatIcon(item)
      || (window.globalGetGearIcon ? window.globalGetGearIcon(item.name || '', item.category) : '')
      || _catIcon(item.category);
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
    return isW ? { label: 'Worn', cls: 'worn' } : (isC ? { label: 'Cons.', cls: 'cons' } : { label: 'Base', cls: 'base' });
  }

  function _visCardHtml(item, idx) {
    var w = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var t = _visType(item);
    var name = _esc(item.name || item.displayName || 'Item');
    var sub = _esc(_subLabel(item));
    var brand = _esc(item.brand || '');
    var img = (typeof item.imgUrl === 'string' && /^https?:\/\//i.test(item.imgUrl)) ? item.imgUrl : '';
    var photo;
    if (img) {
      // Single-quoted src so _escUrl's quote/backslash escaping applies
      // (mirrors _cardVisual's XSS-safe img contract, AGENTS.md §3.6).
      photo = '<img class="vis-photo-img" src=\'' + _escUrl(img) + '\' alt="" loading="lazy" />';
    } else {
      var glyph = _subCatIcon(item)
        || (window.globalGetGearIcon ? window.globalGetGearIcon(item.name || '', item.category) : '')
        || _catIcon(item.category);
      photo = '<span class="vis-fallback-emoji" aria-hidden="true">' + glyph + '</span>';
    }
    return '<div class="vis-card" data-idx="' + idx + '" data-cat="' + _esc(_catLabel(item.category || 'Other')) + '" data-activity="' + _esc(_actDataAttr(item)) + '" data-type="' + t.label + '" data-name="' + _esc(item.name || item.displayName || '') + '" data-weight="' + w + '" data-search="' + _esc(_searchHaystack(item)) + '">'
      + '<div class="vis-photo' + (img ? '' : ' vis-photo--fallback') + '"' + (img ? '' : ' style="background:' + _catGradient(item.category) + '"') + '>'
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
    var type = isW ? 'Worn' : (isC ? 'Cons.' : 'Base');
    var typeCls = isW ? 'worn' : (isC ? 'cons' : 'base');
    // No 'Gear' placeholder brand (user request): unbranded items show
    // just their category label. The subcategory renders on its own line
    // under the brand/category (user request: it's important info).
    var brandCat = (item.brand ? item.brand + ' · ' : '') + _catLabel(item.category || 'Other');
    var sub = _subLabel(item);
    return '<div class="gc-card" data-idx="' + idx + '" data-cat="' + _esc(_catLabel(item.category || 'Other')) + '" data-activity="' + _esc(_actDataAttr(item)) + '" data-type="' + type + '" data-name="' + _esc(item.name || item.displayName || '') + '" data-weight="' + w + '" data-search="' + _esc(_searchHaystack(item)) + '">'
      + '<div class="gc-card-top">'
      + '<input type="checkbox" class="gc-card-checkbox gc-item-checkbox" data-idx="' + idx + '" />'
      + '<div class="gc-card-ico-wrap" aria-hidden="true">' + _cardVisual(item) + '</div>'
      + '<div class="gc-card-body"><div class="gc-card-name">' + _esc(item.name || item.displayName || 'Item') + '</div>'
      + '<div class="gc-card-brand">' + _esc(brandCat) + '</div>'
      + (sub ? '<div class="gc-card-sub">' + _esc(sub) + '</div>' : '')
      + '</div>'
      + '</div>'
      + '<div class="gc-card-footer">'
      + '<span class="gc-card-wt">' + _fmtCardWt(w) + '</span>'
      + '<div class="gc-card-actions">'
      + '<span class="gc-card-type ' + typeCls + '">' + type + '</span>'
      + '<button type="button" class="gc-card-edit gc-edit-item-btn" data-idx="' + idx + '">✏️</button>'
      + '</div>'
      + '</div>'
      + '</div>';
  }

  // Table row markup (extracted for the same Group-by reason as
  // _gcCardHtml). The name cell renders the item's own visual chip
  // (photo > subcategory icon > detected emoji > category emoji).
  function _gcTableRowHtml(item, idx) {
    var w = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var isW = item.isWorn === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 1);
    var isC = item.isConsumable === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 2);
    var type = isW ? 'Worn' : (isC ? 'Cons.' : 'Base');
    var typeCls = isW ? 'gc-type-worn' : (isC ? 'gc-type-cons' : 'gc-type-base');
    var sub = _subLabel(item);
    return '<tr class="gc-table-row" data-cat="' + _esc(_catLabel(item.category || 'Other')) + '" data-activity="' + _esc(_actDataAttr(item)) + '" data-type="' + type + '" data-name="' + _esc(item.name || item.displayName || '') + '" data-weight="' + w + '" data-search="' + _esc(_searchHaystack(item)) + '">'
      + '<td><input type="checkbox" class="gc-item-checkbox" data-idx="' + idx + '" /></td>'
      + '<td class="gc-td-name">' + _tdNameVisual(item) + ' '
      +   '<span class="gc-td-name-inner"><span class="gc-td-name-text">' + _esc(item.name || item.displayName || 'Item') + '</span>'
      +   (sub ? '<span class="gc-td-sub">' + _esc(sub) + '</span>' : '')
      +   '</span></td>'
      + '<td class="gc-td-brand">' + _esc(item.brand || '—') + '</td>'
      + '<td class="gc-td-cat">' + _esc(_catLabel(item.category || 'Other')) + '</td>'
      + '<td class="gc-td-wt">' + _fmtWeight(w) + '</td>'
      + '<td><span class="gc-table-type-badge ' + typeCls + '">' + type + '</span></td>'
      + '<td><button type="button" class="gc-card-edit gc-edit-item-btn" data-idx="' + idx + '">✏️</button></td>'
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
        'range_gt18': '🔥 >18°C',
        'range15_18': '☀️ 15–18°C',
        'range12_15': '🍃 12–15°C',
        'range8_12': '🌤️ 8–12°C',
        'range5_8': '🥶 5–8°C',
        'range2_5': '❄️ 2–5°C',
        'range0_2': '🧊 0–2°C',
        'range_lt0': '🏔️ <0°C'
      };
    }
    if (kit && typeof kit.actBadgeLabel === 'function') {
      ACT_LABELS = {
        'any': kit.actBadgeLabel('any'),
        'hiking': kit.actBadgeLabel('hiking'),
        'walk': kit.actBadgeLabel('walk'),
        'cycling': kit.actBadgeLabel('cycling'),
        'running': kit.actBadgeLabel('running')
      };
    } else {
      ACT_LABELS = {
        'any': '🌟 Any Activity',
        'hiking': '🏔️ Hiking',
        'walk': '🚶 Walk',
        'cycling': '🚴 Cycling',
        'running': '🏃 Running'
      };
    }
  })();

  // ── Group-by (Category / Subcategory / Activity) support ──────────
  // Activity grouping/filtering is gated on the activities customization
  // plugin (same contract as tdIsPluginEnabled('activities') in the
  // TripDesigner). Mirrors the inspiration widget's capability check.
  function _activitiesEnabled() {
    try {
      if (typeof window !== 'undefined' && typeof window.tdIsPluginEnabled === 'function') {
        return !!window.tdIsPluginEnabled('activities');
      }
      return (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem('plugin_activities') !== 'false'
        : true;
    } catch (_) { return true; }
  }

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
  function _actDataAttr(item) {
    return _actTokens(item && item.bestForActivity).join(';');
  }
  // Human label for an activity token (emoji + label from the canonical
  // vocabulary, falling back to the raw token for custom activities).
  function _actLabelFor(token) {
    if (ACT_LABELS && ACT_LABELS[token]) return ACT_LABELS[token];
    return token;
  }

  // Derives the ordered groups for the current _groupBy mode. Each group is
  // { key, label, iconHtml, items }. An item with multiple subcategories or
  // activities appears in each of its groups (multi-membership grouping).
  function _computeGroups(items, groupBy) {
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
        if (subs.length) { for (var s = 0; s < subs.length; s++) add(subs[s], it); }
        else add('Uncategorized', it);
      } else if (groupBy === 'activity') {
        var acts = _actTokens(it.bestForActivity);
        if (acts.length) { for (var a = 0; a < acts.length; a++) add(acts[a], it); }
        else add('any', it);
      } else {
        add(_catLabel(it.category || 'Other'), it);
      }
    }
    var groups = [];
    for (var k = 0; k < order.length; k++) {
      var key = order[k];
      var label, iconHtml;
      if (groupBy === 'subcategory') {
        label = key;
        iconHtml = (map[key][0] ? (_subCatIcon(map[key][0]) || '🏷️') : '🏷️');
      } else if (groupBy === 'activity') {
        label = _actLabelFor(key);
        iconHtml = '';
      } else {
        label = key;
        iconHtml = _catIcon(key);
      }
      groups.push({ key: key, label: label, iconHtml: iconHtml, items: map[key] });
    }
    // Stable, count-desc order (matches the legacy category ordering and
    // keeps the largest groups on top). 'Uncategorized'/'any' sink to the end.
    groups.sort(function (a, b) {
      if (a.key === 'Uncategorized' || a.key === 'any') return 1;
      if (b.key === 'Uncategorized' || b.key === 'any') return -1;
      return b.items.length - a.items.length;
    });
    return groups;
  }

  var _groupBy = 'category';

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

  /* ── HTML builder ─────────────────────────────────────────────── */
  function _buildHtml() {
    var items = _readItems();
    var totalItems = items.length;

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
    }
    var totalWeight = packWeight + wornWeight + consumableWeight;
    var basePct = totalWeight > 0 ? Math.round((packWeight / totalWeight) * 100) : 0;
    var wornPct = totalWeight > 0 ? Math.round((wornWeight / totalWeight) * 100) : 0;
    var baseKg = (packWeight / 1000).toFixed(2);

    var catList = Object.keys(categories).sort(function (a, b) { return categories[b] - categories[a]; });
    var catByWeight = Object.keys(categoryWeight).sort(function (a, b) { return categoryWeight[b] - categoryWeight[a]; });

    // The grid + table are always grouped by category (per-category headers).
    // The grid + table below are always grouped by category (per-category
    // headers). The earlier .gc-ov-groupby toggle was removed — group-by
    // is the only supported browse shape now.

    // ═══════════════════════════════════════════════════════════════
    // CONDENSED VIEW
    // ═══════════════════════════════════════════════════════════════
    var html = '<div class="sheet-condensed gc-v2-condensed">';

    // Hero header (condensed)
    html += '<div class="gc-hero panel-hero-tinted panel-hero-tint--red">'
      + '<div class="gc-hero-ico" aria-hidden="true">🎒</div>'
      + '<div class="gc-hero-body">'
      + '<div class="gc-hero-title-row"><div class="gc-hero-title">Gear Closet</div></div>'
      + '<div class="gc-hero-stats">'
      // Headline numbers only — the base/worn/consumable split lives in the
      // donut card below, so nothing is repeated across the digest.
      + '<span>🎒 <strong class="gc-hero-accent">' + totalItems + '</strong> items</span>'
      + '<span>⚖️ <strong class="gc-hero-accent">' + _fmtWeight(totalWeight) + '</strong> total</span>'
      + '</div>'
      + '</div>'
      + '</div>';

    if (totalItems > 0) {
      // Ultralight badge
      var ulBadge = packWeight < 4500
        ? '<span class="gc-badge gc-badge--super">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (packWeight < 9000
          ? '<span class="gc-badge gc-badge--light">🟡 Lightweight (&lt;9.0kg)</span>'
          : '<span class="gc-badge gc-badge--heavy">🔴 Traditional (&gt;9.0kg)</span>');

      // Donut card
      html += '<div class="gc-donut-card">'
        + '<div class="gc-donut-ring" style="background:conic-gradient(var(--accent, #06b6d4) 0% ' + basePct + '%, var(--accent-purple, #a78bfa) ' + basePct + '% ' + (basePct + wornPct) + '%, var(--warning, #f59e0b) ' + (basePct + wornPct) + '% 100%);">'
        + '<div class="gc-donut-center"><div class="gc-donut-val">' + baseKg + '</div><div class="gc-donut-label">kg base</div></div></div>'
        + '<div class="gc-donut-body">'
        // No title line — the item count already lives in the hero stats.
        // The sub is the ring legend: Base (center) · Worn · Consumable.
        + '<div class="gc-donut-sub">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + ' · Consum. ' + _fmtWeight(consumableWeight) + '</div>'
        + '<div class="gc-donut-badges">' + ulBadge + '<span class="gc-badge gc-badge--cat">' + catList.length + ' categories</span></div>'
        + '</div></div>';

      // Category bars
      if (catByWeight.length) {
        html += '<div class="gc-bars-sect">'
          // The right-side "X total base" was dropped — the hero total and
          // the donut center already show it; the bars are the breakdown.
          + '<div class="gc-bars-header"><span>📊 Category Weight Breakdown</span></div>';
        var maxCW = categoryWeight[catByWeight[0]] || 1;
        for (var j = 0; j < Math.min(catByWeight.length, 6); j++) {
          var c = catByWeight[j];
          var pct = Math.round((categoryWeight[c] / maxCW) * 100);
          html += '<div class="gc-bars-row">'
            + '<span class="gc-bars-label">' + _catIcon(c) + ' ' + _esc(_catLabel(c)) + '</span>'
            + '<div class="gc-bars-track"><div class="gc-bars-fill" style="--bar-c:' + _catColor(c) + ';width:' + pct + '%"></div></div>'
            + '<span class="gc-bars-val">' + _fmtWeight(categoryWeight[c]) + '</span></div>';
        }
        html += '</div>';
      }

      // Top 3 heaviest
      var heaviest = items.slice().filter(function (x) { return typeof x.weight === 'number' && isFinite(x.weight) && x.weight > 0; })
        .sort(function (a, b) { return b.weight - a.weight; }).slice(0, 3);
      if (heaviest.length) {
        var RANKS = ['gold', 'silver', 'bronze'];
        html += '<div class="gc-heavy-sect">'
          + '<div class="gc-heavy-header"><span>⚖️ Top 3 Heaviest Gear Items</span></div>';
        for (var h = 0; h < heaviest.length; h++) {
          var hi = heaviest[h];
          var hpct = packWeight > 0 ? Math.round((hi.weight / packWeight) * 100) : 0;
          // Real item visual (user request): same resolution chain as the
          // card/table visuals — http(s) photo first, then subcategory icon,
          // detected emoji, category emoji. The category glyph alone was not
          // the item's own image.
          var hImg = (typeof hi.imgUrl === 'string' && /^https?:\/\//i.test(hi.imgUrl)) ? hi.imgUrl : '';
          var hVisual = hImg
            ? '<img class="gc-heavy-ico-img" src=\'' + _escUrl(hImg) + '\' alt="" loading="lazy" />'
            : (_subCatIcon(hi)
              || (window.globalGetGearIcon ? window.globalGetGearIcon(hi.name || '', hi.category) : '')
              || _catIcon(hi.category));
          html += '<div class="gc-heavy-row">'
            + '<div class="gc-heavy-rank ' + RANKS[h] + '">' + (h + 1) + '</div>'
            + '<div class="gc-heavy-left"><span class="gc-heavy-ico">' + hVisual + '</span>'
            + '<div class="gc-heavy-body"><div class="gc-heavy-name">' + _esc(hi.name || hi.displayName || 'Item') + '</div>'
            + '<div class="gc-heavy-sub">' + _esc(hi.brand || _catLabel(hi.category) || '') + ' · <span class="pct">' + hpct + '%</span> of pack</div>'
            + '</div></div>'
            + '<span class="gc-heavy-wt">' + _fmtWeight(hi.weight) + '</span></div>';
        }
        html += '</div>';
      }

    } else {
      // Condensed empty state — read-only digest: no add/import actions here.
      // The canonical bottom CTA (#gc-open-full) opens the full panel where
      // adding/importing lives.
      html += '<div class="gc-empty">'
        + '<div class="gc-empty-ico">📦</div>'
        + '<strong class="gc-empty-title">Your Gear Closet is empty</strong>'
        + '<p class="gc-empty-desc">Start building your <span class="gc-empty-accent">ultralight</span> Gear Closet. Open the full panel to add items, import a CSV, or load pre-populated defaults.</p>'
        + '</div>';
    }

    // Canonical bottom "Open Full" CTA (matches LunarForecastPanel/SavedRoutesPanel
    // panel-open-full-btn pattern) — the only action the condensed digest exposes.
    html += '<button type="button" class="panel-open-full-btn" id="gc-open-full"><span aria-hidden="true">⛶</span> Open Full Gear Closet</button>';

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
        + '<div class="gc-hero-ico" aria-hidden="true">🎒</div>'
        + '<div class="gc-hero-body">'
        + '<div class="gc-hero-title-row">'
        + '<div class="gc-hero-title">Gear Closet</div>'
        + '<div class="gc-hero-sub"><span class="sel-count" id="gc-selected-count">0</span> of ' + totalItems + ' selected</div>'
        + '</div>'
        + '<div class="gc-hero-stats">'
        + '<span>🎒 <strong class="gc-hero-accent">' + totalItems + '</strong> items</span>'
        + '<span>⚖️ <strong class="gc-hero-accent">' + _fmtWeight(totalWeight) + '</strong> total</span>'
        + '<span>📦 <strong class="gc-hero-accent">' + _fmtWeight(packWeight) + '</strong> base</span>'
        + '<span>👕 <strong class="gc-hero-purple">' + _fmtWeight(wornWeight) + '</strong> worn</span>'
        + '</div>'
        + '</div>'
        + '<div class="gc-hero-actions">'
        + '<button type="button" class="btn-can btn-can--primary" id="gc-add-item-full">➕ Add Item</button>'
        + '<button type="button" class="btn-can gc-open-optimizer" title="Open the Gear Optimizer">⚖️ Optimizer</button>'
        + '<div class="ov-pos">'
        + '<button class="ov-btn gc-ov-trigger" type="button" title="View, sort &amp; options" aria-haspopup="true" aria-expanded="false">⋯</button>'
        + '<div class="ov-popover gc-ov-popover" role="menu" hidden>'
        + '<div class="ov-section"><div class="ov-section-label">View</div>'
        + '<div class="ov-row">'
        + '<button class="ov-chk gc-ov-view-card gc-ov-view-visual" role="menuitemradio" aria-checked="true">🎴 Card</button>'
        + '<button class="ov-chk gc-ov-view-grid" role="menuitemradio" aria-checked="false">▦ Grid</button>'
        + '<button class="ov-chk gc-ov-view-table gc-ov-view-list" role="menuitemradio" aria-checked="false">☰ List</button>'
        + '</div>'
        + '</div>'
        + '<div class="ov-section"><div class="ov-section-label">Sort by</div>'
        + '<div class="ov-row">'
        + '<button class="ov-chk gc-sort-name" role="menuitemradio" aria-checked="false">🔤 Name</button>'
        + '<button class="ov-chk gc-sort-weight" role="menuitemradio" aria-checked="false">⚖️ Weight</button>'
        + '<button class="ov-chk gc-sort-cat" role="menuitemradio" aria-checked="true">📂 Category</button>'
        + '</div>'
        + '</div>'
        + '<div class="ov-section"><div class="ov-section-label">Group by</div>'
        + '<div class="ov-row">'
        + '<button class="ov-chk gc-group-cat" role="menuitemradio" aria-checked="' + (_groupBy === 'category' ? 'true' : 'false') + '">📂 Category</button>'
        + '<button class="ov-chk gc-group-subcat" role="menuitemradio" aria-checked="' + (_groupBy === 'subcategory' ? 'true' : 'false') + '">🏷️ Subcategory</button>'
        + (_activitiesEnabled() ? '<button class="ov-chk gc-group-act" role="menuitemradio" aria-checked="' + (_groupBy === 'activity' ? 'true' : 'false') + '">🏃 Activity</button>' : '')
        + '</div>'
        + '</div>'
        + '<div class="ov-divider"></div>'
        + '<button class="ov-action gc-ov-import" role="menuitem">📥 Import Data</button>'
        + '<button class="ov-action gc-ov-export" role="menuitem">📤 Export Data</button>'
        + '<button class="ov-action gc-ov-refresh" role="menuitem">🔄 Refresh</button>' + '</div>'
        + '</div>'
        + '</div>'
        + '</div>';

      // Analytics — directly below the hero banner (before search/chips).
      var ulBadge2 = packWeight < 4500
        ? '<span class="gc-badge gc-badge--super">🟢 Super Ultralight (&lt;4.5kg)</span>'
        : (packWeight < 9000
          ? '<span class="gc-badge gc-badge--light">🟡 Lightweight (&lt;9.0kg)</span>'
          : '<span class="gc-badge gc-badge--heavy">🔴 Traditional (&gt;9.0kg)</span>');

      html += '<div class="gc-analytics">'
        + '<div class="gc-analytics-donut-card">'
        + '<div class="gc-analytics-donut-ring" style="background:conic-gradient(var(--accent, #06b6d4) 0% ' + basePct + '%, var(--accent-purple, #a78bfa) ' + basePct + '% ' + (basePct + wornPct) + '%, var(--warning, #f59e0b) ' + (basePct + wornPct) + '% 100%);">'
        + '<div class="gc-analytics-donut-center"><div class="gc-analytics-donut-val">' + baseKg + '</div><div class="gc-analytics-donut-label">kg base</div></div>'
        + '</div>'
        + '<div class="gc-analytics-donut-body"><div class="gc-analytics-donut-title">' + totalItems + ' items in closet</div>'
        + '<div class="gc-analytics-donut-sub">Base ' + _fmtWeight(packWeight) + ' · Worn ' + _fmtWeight(wornWeight) + '</div>'
        + '<div style="margin-top:6px;display:flex;gap:4px;flex-wrap:wrap">' + ulBadge2 + '</div>'
        + '</div>'
        + '</div>'
        + '<div class="gc-analytics-card">'
        + '<div class="gc-analytics-hdr">📊 Top Categories</div>';
      var maxCW2 = categoryWeight[catByWeight[0]] || 1;
      for (var j2 = 0; j2 < Math.min(catByWeight.length, 4); j2++) {
        var c2 = catByWeight[j2];
        var pct2 = Math.round((categoryWeight[c2] / maxCW2) * 100);
        html += '<div class="gc-analytics-bar-row">'
          + '<span class="gc-analytics-bar-label">' + _catIcon(c2) + ' ' + _esc(_catLabel(c2)) + '</span>'
          + '<div class="gc-analytics-bar-track"><div class="gc-analytics-bar-fill" style="--bar-c:' + _catColor(c2) + ';width:' + pct2 + '%"></div></div>'
          + '<span class="gc-analytics-bar-val">' + _fmtWeight(categoryWeight[c2]) + '</span></div>';
      }
      html += '</div></div>';

      // Search bar — canonical search component (same structure as
      // Discovery/Favourites: .search-input-canonical + clear button; the
      // shared buildPanelToolbar helper isn't used here because the panel
      // composes search into its own full-view flow, not the shared toolbar).
      html += '<div class="gc-search-wrap">'
        + '<span class="gc-search-ico" aria-hidden="true">🔍</span>'
        + '<input class="search-input-canonical" type="text" id="gc-panel-search" placeholder="Search gear by name, brand, category, or tags…" aria-label="Search gear by name, brand, category, or tags" />'
        + '<button type="button" class="gc-search-clear" id="gc-search-clear" aria-label="Clear search" hidden>✕</button>'
        + '</div>';

      // Category chips
      if (catList.length) {
        html += '<div class="gc-chips" id="gc-cat-chips">'
          + '<button type="button" class="gc-chip active" data-cat="all">All Items (' + totalItems + ')</button>';
        for (var k = 0; k < catList.length; k++) {
          var cn = catList[k];
          html += '<button type="button" class="gc-chip" data-cat="' + _esc(cn) + '">' + _catIcon(cn) + ' ' + _esc(_catLabel(cn)) + ' (' + categories[cn] + ')</button>';
        }
        html += '</div>';
      }

      // Activity filter chips (only when activities customization is on).
      // Each chip carries the raw activity token; cards/rows carry the
      // joined bestForActivity tokens in data-activity for multi-match.
      if (_activitiesEnabled()) {
        var actBuckets = {};
        for (var _ai = 0; _ai < items.length; _ai++) {
          var _toks = _actTokens(items[_ai].bestForActivity);
          if (!_toks.length) _toks = ['any'];
          for (var _at = 0; _at < _toks.length; _at++) {
            actBuckets[_toks[_at]] = (actBuckets[_toks[_at]] || 0) + 1;
          }
        }
        var actKeys = Object.keys(actBuckets).sort(function (a, b) {
          if (a === 'any') return 1; if (b === 'any') return -1;
          return (actBuckets[b] || 0) - (actBuckets[a] || 0);
        });
        if (actKeys.length) {
          html += '<div class="gc-chips gc-chips--activity" id="gc-act-chips">'
            + '<button type="button" class="gc-chip active" data-activity="all">All Activities (' + totalItems + ')</button>';
          for (var _ak = 0; _ak < actKeys.length; _ak++) {
            var _akTok = actKeys[_ak];
            html += '<button type="button" class="gc-chip" data-activity="' + _esc(_akTok) + '">' + _esc(_actLabelFor(_akTok)) + ' (' + actBuckets[_akTok] + ')</button>';
          }
          html += '</div>';
        }
      }

      // Bulk bar (hidden until items selected) - positioned above the grid/table views
      html += '<div class="gc-bulk-bar" id="gc-bulk-bar" hidden>'
        + '<label class="gc-bulk-select-all-lbl"><input type="checkbox" id="gc-bulk-select-all" /> Select All</label>'
        + '<span class="gc-bulk-bar-divider">·</span>'
        + '<span class="bulk-count" id="gc-bulk-count">0</span> selected'
        + '<span class="bulk-wt" id="gc-bulk-wt"></span>'
        + '<button type="button" class="btn-can gc-bulk-delete">🗑 Delete</button>'
        + '<button type="button" class="btn-can gc-bulk-export">📤 Export Selected</button>'
        + '</div>';

      // Grid + table + visual carousels are grouped by the active _groupBy
      // mode (category by default; subcategory or activity when chosen in the
      // overflow "Group by" control). Cards/rows keep their global data-idx so
      // select/Edit/detail handlers work unchanged.

      // Grid cards (hidden by default when Card view is active) — grouped by
      // the active _groupBy mode (category / subcategory / activity).
      html += '<div id="gc-view-grid" class="gc-grid" style="display:none;">';
      var _gridGroups = _computeGroups(items, _groupBy);
      for (var gz = 0; gz < _gridGroups.length; gz++) {
        var _gg = _gridGroups[gz];
        html += '<div class="gc-group-hdr" data-group="' + _esc(_gg.key) + '">' + _gg.iconHtml + ' ' + _esc(_gg.label) + '<span class="gc-group-count">' + _gg.items.length + '</span></div>';
        for (var g = 0; g < _gg.items.length; g++) {
          html += _gcCardHtml(_gg.items[g], items.indexOf(_gg.items[g]));
        }
      }
      html += '</div>';

      // Table view (hidden by default). Overflow/display live in CSS so the
      // container can carry the card background + rounded corners.
      html += '<div id="gc-view-table">'
        + '<table class="gc-table"><thead><tr>'
        + '<th><input type="checkbox" id="gc-select-all" class="gc-item-checkbox" title="Select All" /></th>'
        + '<th>Item / Model</th><th>Brand</th><th>Category</th><th>Weight</th><th>Type</th><th></th>'
        + '</tr></thead><tbody>';
      var _tableGroups = _computeGroups(items, _groupBy);
      for (var mz = 0; mz < _tableGroups.length; mz++) {
        var _tg = _tableGroups[mz];
        html += '<tr class="gc-group-row" data-group="' + _esc(_tg.key) + '"><td colspan="7" class="gc-group-hdr-cell">' + _tg.iconHtml + ' ' + _esc(_tg.label) + '<span class="gc-group-count">' + _tg.items.length + '</span></td></tr>';
        for (var m = 0; m < _tg.items.length; m++) {
          html += _gcTableRowHtml(_tg.items[m], items.indexOf(_tg.items[m]));
        }
      }
      html += '</tbody></table></div>';

      // Card view (formerly Visual view; photo-first browse — default view).
      // Contains a grid (scan everything) and per-category carousels.
      html += '<div id="gc-view-visual" class="gc-visual">'
        + '<div id="gc-visual-grid-sect">'
        + '<div class="vis-grid">';
      for (var vg = 0; vg < items.length; vg++) {
        html += _visCardHtml(items[vg], vg);
      }
      html += '</div></div>'
        + '<div id="gc-visual-carousel-sect" hidden>';
      // One carousel track per group (ordered by item count desc), matching
      // the grid/table group-by mode (category / subcategory / activity).
      var _visGroups = _computeGroups(items, _groupBy);
      for (var cv = 0; cv < _visGroups.length; cv++) {
        var _vg = _visGroups[cv];
        if (!_vg.items.length) continue;
        var cvHtml = '';
        for (var cvj = 0; cvj < _vg.items.length; cvj++) {
          cvHtml += _visCardHtml(_vg.items[cvj], items.indexOf(_vg.items[cvj]));
        }
        html += '<div class="vis-carousel-section">'
          + '<div class="vis-section">' + _vg.iconHtml + ' ' + _esc(_vg.label) + '<span class="vis-section-count">' + _vg.items.length + '</span></div>'
          + '<div class="carousel-wrap">'
          + '<button type="button" class="carousel-arrow carousel-arrow--prev" data-car-track="' + cv + '" aria-label="Previous ' + _esc(_vg.label) + ' items">‹</button>'
          + '<div class="carousel-track" id="gc-car-track-' + cv + '">' + cvHtml + '</div>'
          + '<button type="button" class="carousel-arrow carousel-arrow--next" data-car-track="' + cv + '" aria-label="Next ' + _esc(_vg.label) + ' items">›</button>'
          + '</div>'
          + '</div>';
      }
      html += '</div></div>';

      // Show more / pagination
      if (items.length > 12) {
        html += '<button type="button" class="gc-show-more" id="gc-show-more" data-total="' + items.length + '">↓ Show More · ' + (items.length - 12) + ' remaining</button>';
      }

    } else {
      // Empty full view
      html += '<div class="gc-empty">'
        + '<div class="gc-empty-ico">📦</div>'
        + '<strong class="gc-empty-title">Your Gear Closet is empty</strong>'
        + '<p class="gc-empty-desc">Start building your <span class="gc-empty-accent">ultralight</span> Gear Closet. Add items manually, or load data from a CSV file or the pre-populated defaults.</p>'
        + '<div class="gc-empty-actions">'
        + '<button type="button" class="btn-can btn-can--primary gc-empty-add">➕ Add New Item</button>'
        + '<div class="gc-empty-actions-row">'
        + '<button type="button" class="btn-can gc-ov-import">📥 Import Data</button>'
        + '<button type="button" class="btn-can gc-open-optimizer" title="Open the Gear Optimizer">⚖️ Optimizer</button>'
        + '</div>'
        + '</div></div>';
    }

    html += '</div>'; // close gc-v2-scroll (content scrolls above the footer)

    // Keyboard shortcuts — pinned footer bar. The full sheet is a flex
    // column, so this sits at the flex end: always visible at the bottom
    // of the screen while the grid/table scrolls in gc-v2-scroll above.
    // DESKTOP-ONLY (user request): browsers have no kbd footer; the
    // shortcuts themselves are gated the same way in _bindDocumentListeners.
    if (totalItems > 0 && _isDesktop()) {
      html += '<div class="gc-kbd-footer">'
        + '<span class="gc-kbd-footer-hdr">⌨️ Shortcuts</span>'
        + '<div class="kbd-item"><span class="kbd-key">⌘</span> K Search</div>'
        + '<div class="kbd-item"><span class="kbd-key">⌘</span> N New Item</div>'
        + '<div class="kbd-item"><span class="kbd-key">⌫</span> Delete</div>'
        + '<div class="kbd-item"><span class="kbd-key">⏎</span> Details</div>'
        + '<div class="kbd-item"><span class="kbd-key">G</span>/<span class="kbd-key">T</span>/<span class="kbd-key">V</span> Grid/List/Visual</div>'
        + '<div class="kbd-item"><span class="kbd-key">Esc</span> Close</div>'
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
  function _refreshAfterAdd() {
    var slotEl = (typeof window !== 'undefined' && window.GearClosetPanel) ? window.GearClosetPanel._slotEl : null;
    if (!slotEl) return;
    slotEl._gearFetched = false;
    mount(slotEl);
  }

  function _triggerAddItem() {
    if (typeof window.globalShowAddGearModal === 'function') window.globalShowAddGearModal(_refreshAfterAdd);
    else if (typeof window.globalShowAddGearModalWithPrefilledCategory === 'function') window.globalShowAddGearModalWithPrefilledCategory('', _refreshAfterAdd);
    else if (typeof window.globalOpenGearClosetInline === 'function') window.globalOpenGearClosetInline();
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
  function mount(slotEl) {
    if (!slotEl) return;
    // Store reference for subpanel callbacks (edit button in detail view)
    if (typeof window !== 'undefined' && window.GearClosetPanel) window.GearClosetPanel._slotEl = slotEl;
    slotEl.innerHTML = _buildHtml();

    // Fetch data in background
    var updateWithItems = function (items) {
      if (Array.isArray(items) && items.length > 0) {
        window.cachedGearItems = items;
        try { if (window.localStorage) window.localStorage.setItem('td_gear_closet', JSON.stringify(items)); } catch (_) { }
        if (slotEl.isConnected) { slotEl.innerHTML = _buildHtml(); _bindEvents(slotEl); }
        _notifyGearChanged();
      }
    };

    var fetchFromImporter = function () {
      if (window.GearDataImporter && typeof window.GearDataImporter.getCachedData === 'function') {
        window.GearDataImporter.getCachedData('Master Gear').then(updateWithItems).catch(function () { });
      }
    };

    if (!slotEl._gearFetched) {
      slotEl._gearFetched = true;
      if (window.API && typeof window.API.rpc === 'function') {
        window.API.rpc('getGearLibraryFull')
          .then(updateWithItems)
          .catch(function (err) {
            console.warn('[GearCloset] getGearLibraryFull failed — falling back to local importer cache:', (err && err.message) || err);
            fetchFromImporter();
          });
      } else {
        console.warn('[GearCloset] window.API.rpc unavailable — using local importer cache only');
        fetchFromImporter();
      }
    }

    _bindDocumentListeners();
    _bindEvents(slotEl);
  }

  /* ── Event binding ─────────────────────────────────────────────── */
  function _bindEvents(slotEl) {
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

    // ── Shared actions ──────────────────────────────────────────
    function _onAll(sel, fn) {
      var els = slotEl.querySelectorAll(sel);
      for (var e = 0; e < els.length; e++) els[e].addEventListener('click', fn);
    }

    _onAll('.gc-ov-import', function () {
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
      if (typeof window.globalExportGearLibraryToCsv === 'function') window.globalExportGearLibraryToCsv();
    });

    // Refresh
    _onAll('.gc-ov-refresh', function () { slotEl._gearFetched = false; mount(slotEl); });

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
      function setViewMode(mode) {
        var isVisual = (mode === 'card' || mode === 'visual');
        var isGrid = (mode === 'grid');
        var isTable = (mode === 'table' || mode === 'list');
        visualEl.hidden = !isVisual;
        gridEl.style.display = isGrid ? 'grid' : 'none';
        if (isTable) tableEl.classList.add('gc-table-shown');
        else tableEl.classList.remove('gc-table-shown');
        if (cardViewBtn) cardViewBtn.setAttribute('aria-checked', isVisual ? 'true' : 'false');
        if (gridViewBtn) gridViewBtn.setAttribute('aria-checked', isGrid ? 'true' : 'false');
        if (tableViewBtn) tableViewBtn.setAttribute('aria-checked', isTable ? 'true' : 'false');
        try { window.localStorage.setItem('td_gc_view', mode); } catch (_) { }
      }
      if (cardViewBtn) cardViewBtn.addEventListener('click', function () { setViewMode('visual'); });
      if (gridViewBtn) gridViewBtn.addEventListener('click', function () { setViewMode('grid'); });
      if (tableViewBtn) tableViewBtn.addEventListener('click', function () { setViewMode('table'); });
      try {
        var savedView = window.localStorage.getItem('td_gc_view');
        if (savedView === 'table' || savedView === 'list') setViewMode('table');
        else if (savedView === 'grid') setViewMode('grid');
        else setViewMode('visual');
      } catch (_) { }
    }

    // ── Sort ────────────────────────────────────────────────────
    var allSort = slotEl.querySelectorAll('.gc-sort-name, .gc-sort-weight, .gc-sort-cat');
    // Group-aware sorter: when the grid/table carry per-category headers,
    // items sort INSIDE their group (headers stay put — a Name sort never
    // scatters a category across the list). Sorting by Category also
    // reorders the groups by label. Returns false when no headers exist so
    // the caller falls back to the flat sort.
    function _sortGrouped(container, itemCls, key) {
      var headers = container.querySelectorAll('.gc-group-hdr, .gc-group-row');
      if (!headers.length) return false;
      var children = Array.prototype.slice.call(container.children);
      var groups = [];
      var cur = null;
      for (var ci = 0; ci < children.length; ci++) {
        var ch = children[ci];
        if (ch.classList.contains('gc-group-hdr') || ch.classList.contains('gc-group-row')) {
          cur = { hdr: ch, items: [] };
          groups.push(cur);
        } else if (cur && ch.classList.contains(itemCls)) {
          cur.items.push(ch);
        }
      }
      var cmp = function (a, b) {
        var va = a.getAttribute('data-' + key) || '';
        var vb = b.getAttribute('data-' + key) || '';
        if (key === 'weight') return parseFloat(va) - parseFloat(vb);
        return va.localeCompare(vb);
      };
      if (key === 'cat') {
        groups.sort(function (a, b) {
          var ga = (a.hdr.getAttribute && a.hdr.getAttribute('data-group')) || '';
          var gb = (b.hdr.getAttribute && b.hdr.getAttribute('data-group')) || '';
          return ga.localeCompare(gb);
        });
      }
      for (var g = 0; g < groups.length; g++) {
        groups[g].items.sort(cmp);
        container.appendChild(groups[g].hdr);
        for (var j = 0; j < groups[g].items.length; j++) container.appendChild(groups[g].items[j]);
      }
      return true;
    }
    function applySort(key) {
      for (var s = 0; s < allSort.length; s++) {
        allSort[s].setAttribute('aria-checked', allSort[s].classList.contains('gc-sort-' + key) ? 'true' : 'false');
      }
      if (gridEl) {
        if (!_sortGrouped(gridEl, 'gc-card', key)) {
          var cards = Array.prototype.slice.call(gridEl.children);
          cards.sort(function (a, b) {
            var va = a.getAttribute('data-' + key) || '';
            var vb = b.getAttribute('data-' + key) || '';
            if (key === 'weight') return parseFloat(va) - parseFloat(vb);
            return va.localeCompare(vb);
          });
          cards.forEach(function (c) { gridEl.appendChild(c); });
        }
      }
      if (tableEl) {
        var tbody = tableEl.querySelector('tbody');
        if (tbody) {
          if (!_sortGrouped(tbody, 'gc-table-row', key)) {
            var rows = Array.prototype.slice.call(tbody.children);
            rows.sort(function (a, b) {
              var va = a.getAttribute('data-' + key) || '';
              var vb = b.getAttribute('data-' + key) || '';
              if (key === 'weight') return parseFloat(va) - parseFloat(vb);
              return va.localeCompare(vb);
            });
            rows.forEach(function (r) { tbody.appendChild(r); });
          }
        }
      }
      if (visualEl) {
        var visGridEl = slotEl.querySelector('#gc-view-visual .vis-grid');
        if (visGridEl) {
          var visCards = Array.prototype.slice.call(visGridEl.children);
          visCards.sort(function (a, b) {
            var va = a.getAttribute('data-' + key) || '';
            var vb = b.getAttribute('data-' + key) || '';
            if (key === 'weight') return parseFloat(va) - parseFloat(vb);
            return va.localeCompare(vb);
          });
          visCards.forEach(function (c) { visGridEl.appendChild(c); });
        }
      }
    }
    _onAll('.gc-sort-name', function () { applySort('name'); });
    _onAll('.gc-sort-weight', function () { applySort('weight'); });
    _onAll('.gc-sort-cat', function () { applySort('cat'); });

    // ── Group by (Category / Subcategory / Activity) ────────────
    // Re-renders with the new grouping. mount() reuses the cached gear
    // (slotEl._gearFetched is already set), so no refetch happens.
    var groupBtns = slotEl.querySelectorAll('.gc-group-cat, .gc-group-subcat, .gc-group-act');
    for (var gi = 0; gi < groupBtns.length; gi++) {
      groupBtns[gi].addEventListener('click', function () {
        var key = this.classList.contains('gc-group-cat') ? 'category'
          : this.classList.contains('gc-group-subcat') ? 'subcategory' : 'activity';
        if (_groupBy === key) return;
        _groupBy = key;
        mount(slotEl);
      });
    }

    // ── Activity chip filter ───────────────────────────────────
    var actChips = slotEl.querySelectorAll('.gc-chip[data-activity]');
    for (var aci = 0; aci < actChips.length; aci++) {
      actChips[aci].addEventListener('click', function () {
        for (var x = 0; x < actChips.length; x++) actChips[x].classList.remove('active');
        this.classList.add('active');
        var selAct = this.getAttribute('data-activity');
        var acards = slotEl.querySelectorAll('.gc-card');
        var arows = slotEl.querySelectorAll('.gc-table-row');
        var avcards = slotEl.querySelectorAll('.vis-card');
        function _actMatches(el) {
          if (selAct === 'all') return true;
          var da = (el.getAttribute && el.getAttribute('data-activity')) || '';
          return (';' + da + ';').indexOf(';' + selAct + ';') !== -1;
        }
        for (var i = 0; i < acards.length; i++) acards[i].style.display = _actMatches(acards[i]) ? '' : 'none';
        for (var j = 0; j < arows.length; j++) arows[j].style.display = _actMatches(arows[j]) ? '' : 'none';
        for (var v = 0; v < avcards.length; v++) avcards[v].style.display = _actMatches(avcards[v]) ? '' : 'none';
        _syncGroupHeaders();
        _updateShowMoreCount();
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

    // ── Select all / selection counter / bulk bar ──────────────
    var selectAll = slotEl.querySelector('#gc-select-all');
    var checkboxes = slotEl.querySelectorAll('.gc-item-checkbox');
    var selCountEl = slotEl.querySelector('#gc-selected-count');
    var bulkBar = slotEl.querySelector('#gc-bulk-bar');
    var bulkCountEl = slotEl.querySelector('#gc-bulk-count');
    var bulkWtEl = slotEl.querySelector('#gc-bulk-wt');
    var bulkSelectAll = slotEl.querySelector('#gc-bulk-select-all');
    function updateCount() {
      var items = _readItems();
      var selectedMap = {};
      var tw = 0;

      for (var c = 0; c < checkboxes.length; c++) {
        var cb = checkboxes[c];
        var idxAttr = cb.getAttribute('data-idx');
        var card = cb.closest('.gc-card');
        var tr = cb.closest('tr');

        if (cb.checked) {
          if (card) card.classList.add('selected');
          if (tr) tr.classList.add('selected');
          if (idxAttr !== null && !selectedMap[idxAttr]) {
            selectedMap[idxAttr] = true;
            var idx = parseInt(idxAttr, 10);
            if (items[idx]) tw += (typeof items[idx].weight === 'number' && isFinite(items[idx].weight)) ? items[idx].weight : 0;
          }
        } else {
          if (card) card.classList.remove('selected');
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
      if (bulkWtEl) bulkWtEl.textContent = 'Total: ' + _fmtWeight(tw);

      var isAllSelected = (totalItemsCount > 0 && selectedCount === totalItemsCount);
      var isSomeSelected = (selectedCount > 0 && selectedCount < totalItemsCount);

      if (bulkSelectAll) {
        bulkSelectAll.checked = isAllSelected;
        bulkSelectAll.indeterminate = isSomeSelected;
      }
      if (selectAll) {
        selectAll.checked = isAllSelected;
        selectAll.indeterminate = isSomeSelected;
      }
    }

    function _updateShowMoreCount() {
      var showMoreBtn = slotEl.querySelector('#gc-show-more');
      if (!showMoreBtn) return;
      var visibleCards = slotEl.querySelectorAll('.gc-card:not([style*="display: none"])');
      var visibleRows = slotEl.querySelectorAll('.gc-table-row:not([style*="display: none"])');
      var visibleVis = slotEl.querySelectorAll('.vis-card:not([style*="display: none"])');
      var visibleCount = visibleCards.length + visibleRows.length + visibleVis.length;
      var total = parseInt(showMoreBtn.getAttribute('data-total') || '0', 10);
      var remaining = Math.max(0, total - visibleCount);
      showMoreBtn.textContent = '↓ Show More · ' + remaining + ' remaining';
    }

    function syncCheckboxGroup(targetCb) {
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
      for (var c = 0; c < checkboxes.length; c++) checkboxes[c].checked = chk;
      updateCount();
    }

    if (selectAll) selectAll.addEventListener('change', function () { toggleAll(selectAll.checked); });
    if (bulkSelectAll) bulkSelectAll.addEventListener('change', function () { toggleAll(bulkSelectAll.checked); });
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
          window.cachedGearItems = remaining;
          try {
            if (window.localStorage) {
              window.localStorage.setItem('td_gear_closet', JSON.stringify(remaining));
              window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(remaining));
            }
          } catch (e) {
            console.warn('[GearCloset] LocalStorage error:', e);
          }
          _notifyGearChanged();

          // 2. Remove from GearRepository
          if (window.GearRepository) {
            targetItems.forEach(function (it) {
              if (it && it.id && typeof window.GearRepository.deleteItem === 'function') {
                window.GearRepository.deleteItem(it.id);
              }
            });
            if (typeof window.GearRepository.save === 'function') window.GearRepository.save();
          }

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

          function updateProgress() {
            completed++;
            var pct = Math.min(100, Math.round((completed / total) * 100));
            var txt = progressEl.querySelector('.gc-progress-text');
            var bar = progressEl.querySelector('.gc-progress-bar');
            if (txt) txt.textContent = 'Deleting ' + completed + ' / ' + total + ' items...';
            if (bar) bar.style.width = pct + '%';
          }

          var promises = [];
          if (api && itemNames.length) {
            itemNames.forEach(function (nm) {
              var p = api.rpc('deleteGearItemServer', nm)
                .then(function () { updateProgress(); })
                .catch(function (err) {
                  console.warn('[GearCloset] deleteGearItemServer failed for "' + nm + '":', err && err.message || err);
                  if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                    try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
                  }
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
            slotEl._gearFetched = true;
            mount(slotEl);
          });
        };

        var confirmOpts = {
          title: 'Delete ' + targetItems.length + ' Item' + (targetItems.length > 1 ? 's' : '') + '?',
          message: 'Selected gear items will be permanently removed from your Gear Closet.',
          confirmLabel: 'Delete',
          cancelLabel: 'Cancel',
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
        if (selectedItems.length && typeof window.globalExportGearLibraryToCsv === 'function') {
          window.globalExportGearLibraryToCsv(selectedItems);
        }
      });
    }

    // ── Show more ──────────────────────────────────────────────
    var showMore = slotEl.querySelector('#gc-show-more');
    if (showMore) {
      showMore.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Group headers: hide any header whose items are all hidden (search
    // / category-chip filters), so an empty category never leaves a bare
    // header behind.
    function _syncGroupHeaders() {
      var conts = [];
      var gridC = slotEl.querySelector('#gc-view-grid');
      var tableC = slotEl.querySelector('#gc-view-table tbody');
      if (gridC) conts.push({ el: gridC, itemCls: 'gc-card', hdrCls: 'gc-group-hdr' });
      if (tableC) conts.push({ el: tableC, itemCls: 'gc-table-row', hdrCls: 'gc-group-row' });
      for (var c = 0; c < conts.length; c++) {
        var cont = conts[c];
        var kids = Array.prototype.slice.call(cont.el.children);
        for (var i = 0; i < kids.length; i++) {
          if (!kids[i].classList.contains(cont.hdrCls)) continue;
          var anyVisible = false;
          for (var j = i + 1; j < kids.length; j++) {
            if (kids[j].classList.contains(cont.hdrCls)) break;
            if (kids[j].classList.contains(cont.itemCls) && (kids[j].style.display || '') !== 'none') { anyVisible = true; break; }
          }
          kids[i].style.display = anyVisible ? '' : 'none';
        }
      }
    }

    // ── Search filter ───────────────────────────────────────────
    var searchInput = slotEl.querySelector('#gc-panel-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var q = (searchInput.value || '').toLowerCase().trim();
        // Haystack: prefer the builder's data-search (name · brand ·
        // category · tags, lowercased at render time) so tag matches work
        // even though tags aren't visible on the card; fall back to
        // textContent for robustness with non-builder rows.
        function matches(el) {
          if (!el) return false;
          var ds = (typeof el.getAttribute === 'function')
            ? (el.getAttribute('data-search') || '') : '';
          var hay = ds || (el.textContent || '').toLowerCase();
          return hay.indexOf(q) !== -1;
        }
        var cards = slotEl.querySelectorAll('.gc-card');
        var rows = slotEl.querySelectorAll('.gc-table-row');
        var vcards = slotEl.querySelectorAll('.vis-card');
        for (var i = 0; i < cards.length; i++) {
          cards[i].style.display = (!q || matches(cards[i])) ? '' : 'none';
        }
        for (var j = 0; j < rows.length; j++) {
          rows[j].style.display = (!q || matches(rows[j])) ? '' : 'none';
        }
        for (var v = 0; v < vcards.length; v++) {
          vcards[v].style.display = (!q || matches(vcards[v])) ? '' : 'none';
        }
        var clearBtn = slotEl.querySelector('#gc-search-clear');
        if (clearBtn) clearBtn.hidden = !q;
        _syncGroupHeaders();
        _updateShowMoreCount();
      });
      var clearBtn = slotEl.querySelector('#gc-search-clear');
      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          searchInput.value = '';
          searchInput.dispatchEvent(new Event('input'));
        });
      }
    }

    // ── Category chip filter ────────────────────────────────────
    var chips = slotEl.querySelectorAll('.gc-chip');
    for (var chi = 0; chi < chips.length; chi++) {
      chips[chi].addEventListener('click', function () {
        for (var x = 0; x < chips.length; x++) chips[x].classList.remove('active');
        this.classList.add('active');
        var selCat = this.getAttribute('data-cat');
        var cards = slotEl.querySelectorAll('.gc-card');
        var rows = slotEl.querySelectorAll('.gc-table-row');
        var vcards = slotEl.querySelectorAll('.vis-card');
        for (var i = 0; i < cards.length; i++) {
          cards[i].style.display = (selCat === 'all' || cards[i].getAttribute('data-cat') === selCat) ? '' : 'none';
        }
        for (var j = 0; j < rows.length; j++) {
          rows[j].style.display = (selCat === 'all' || rows[j].getAttribute('data-cat') === selCat) ? '' : 'none';
        }
        for (var v = 0; v < vcards.length; v++) {
          vcards[v].style.display = (selCat === 'all' || vcards[v].getAttribute('data-cat') === selCat) ? '' : 'none';
        }
        _syncGroupHeaders();
        _updateShowMoreCount();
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
        if (e.target.closest('input[type="checkbox"]') || e.target.closest('.gc-table-edit-btn')) return;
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
    if (iconEl && built.icon) iconEl.textContent = built.icon;
    // Re-render the ⋯ head actions AND the pinned footer (both carry the
    // item index, so an edit after open must refresh them with the new
    // payload). The close button is rebuilt alongside the head actions so
    // its data-subpanel-close wiring is re-established by the shell's
    // openSubPanel listener set.
    var actionsEl = overlay.querySelector('.insp-subpanel-head-actions');
    if (actionsEl && built.headerActions) {
      actionsEl.innerHTML = built.headerActions
        + '<button type="button" class="insp-subpanel-close" data-subpanel-close="true" aria-label="Close">✕</button>';
    }
    var footerEl = overlay.querySelector('.insp-subpanel-footer');
    if (footerEl && built.footerActions) {
      footerEl.innerHTML = built.footerActions;
    }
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
          items[idx] = merged;
          window.cachedGearItems = items;
          try { if (window.localStorage) window.localStorage.setItem('td_gear_closet', JSON.stringify(items)); } catch (_) { }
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

  // Detail HTML builder — shared by _openDetailPanel (initial open) and
  // _refreshDetailSubpanel (post-edit re-render) so the read-only detail
  // always reflects the latest saved item data. Returns { html, icon }.
  function _buildDetailHtml(item, idx) {
    var itemW = (typeof item.weight === 'number' && isFinite(item.weight)) ? item.weight : 0;
    var isW = item.isWorn === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 1);
    var isC = item.isConsumable === true || (typeof item.markedAsWeightType === 'number' && item.markedAsWeightType === 2);
    var typeLabel = isW ? 'Worn' : (isC ? 'Consumable' : 'Base Pack');
    var typeBadgeClass = isW ? 'gc-detail-badge--worn' : (isC ? 'gc-detail-badge--consumable' : 'gc-detail-badge--base');
    var typeEmoji = isW ? '👕' : (isC ? '⚡' : '🎒');
    // No 'Gear' placeholder brand (user request): an item without a brand
    // simply has no brand — the Brand spec card only renders when a real
    // brand exists (same no-empty-cards rule as Link/Photo).
    var brandStr = item.brand ? String(item.brand) : '';
    var catName = item.category || 'Other';
    // No-photo hero icon: the canonical subcategory icon wins, then the
    // detected element emoji, then the category emoji (user request — the
    // subcategory is the richer visual signal than a bare category).
    var iconHtml = _subCatIcon(item) || (window.globalGetGearIcon ? window.globalGetGearIcon(item.name || '', item.category) : _catIcon(item.category));
    var formattedWeight = itemW >= 1000
      ? (itemW / 1000).toFixed(1) + ' <span style="color:var(--text-tertiary,#64748b);font-weight:400;">kg</span>'
      : Math.round(itemW) + ' <span style="color:var(--text-tertiary,#64748b);font-weight:400;">g</span>';

    // ── Add Gear dialog parity fields ──────────────────────────────────
    // Product link: only http(s) URLs are rendered (never javascript:/data:)
    // and the href/text are escaped (AGENTS.md §3.6).
    var urlVal = (typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) ? item.url : '';
    var hasImg = typeof item.imgUrl === 'string' && /^https?:\/\//i.test(item.imgUrl);
    // Best-for-temp / activity — same pill vocabulary as the dialog. The
    // values are multi-select (';'-joined), so each selected range renders
    // its own badge chip (same chips the dialog shows when it opens). 'any'
    // renders one chip so the detail always states the temperature/activity
    // fit for every item.
    // Dialog parity: an item without stored values IS 'any' (the Add dialog
    // opens with ANY TEMP / ANY ACTIVITY active). Default empty/missing
    // values so every item states its fit.
    var tempBadges = _multiLabels(item.bestForTemp || 'any', TEMP_LABELS);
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
    var overflowItems = ''
      + '<button type="button" class="sp-detail-more-item" role="menuitem" data-gc-detail="edit" data-gc-idx="' + idx + '">✏️ Edit Item</button>'
      + '<button type="button" class="sp-detail-more-item" role="menuitem" data-gc-detail="duplicate" data-gc-idx="' + idx + '">🔄 Duplicate</button>'
      + '<button type="button" class="sp-detail-more-item" role="menuitem" data-gc-detail="export" data-gc-idx="' + idx + '">📤 Export</button>'
      + '<div class="sp-detail-more-divider" role="separator"></div>'
      + '<button type="button" class="sp-detail-more-item sp-detail-more-item--danger" role="menuitem" data-gc-detail="delete" data-gc-idx="' + idx + '">🗑 Delete</button>';
    // Header actions (user request): the ⋯ overflow button lives in the
    // INSPECTOR SUBPANEL HEAD (insp-subpanel-head), left of the ✕ close
    // button — not in the detail body. It's rendered through
    // openSubPanel's opts.headerActions slot; the menu stays a sibling of
    // the trigger so the document-delegated handler (parentNode lookup)
    // keeps working. The item name lives in the hero visual below
    // (mockup's icon+name hero), and the category eyebrow is redundant
    // with the specs Category card.
    var headerActions = ''
      + '<button type="button" class="sp-detail-more" data-gc-detail-more aria-haspopup="menu" aria-expanded="false" aria-label="Item options" title="Item options"><span aria-hidden="true">⋯</span></button>'
      + '<div class="sp-detail-more-menu" role="menu" aria-label="Item options" hidden>' + overflowItems + '</div>';

    // Hero visual: photo banner when present (name overlay + zoom only),
    // else the mockup's gradient hero panel with the big category icon and
    // the item name (mockup's sp-detail-hero: icon + name together). No
    // category/type badges here — category is in the specs card, type in the
    // weight hero card (single sources).
    var itemName = _esc(item.name || item.displayName || 'Item');
    // Badge row (hero): one chip per selected best-for-temp / best-for-
    // activity value — same vocabulary the Add Gear dialog's pills show.
    // Renders for every item ('any' included) so the fit is always stated.
    var badgeChips = '';
    for (var tb = 0; tb < tempBadges.length; tb++) {
      badgeChips += '<span class="sp-detail-badge sp-detail-badge--temp" role="listitem">' + _esc(tempBadges[tb]) + '</span>';
    }
    for (var ab = 0; ab < actBadges.length; ab++) {
      badgeChips += '<span class="sp-detail-badge sp-detail-badge--act" role="listitem">' + _esc(actBadges[ab]) + '</span>';
    }
    var badgeHtml = badgeChips ? '<div class="sp-detail-badges" role="list" aria-label="Best for temperature and activity">' + badgeChips + '</div>' : '';

    var heroHtml = hasImg
      ? '<div class="sp-detail-media" style="background-image:url(\'' + _escUrl(item.imgUrl) + '\')">'
        + '<div class="sp-detail-media-overlay">'
        + '<div class="sp-detail-hero-name sp-detail-media-name">' + itemName + '</div>'
        + badgeHtml
        + '<button type="button" class="sp-detail-media-zoom-btn" data-gc-detail="image" data-gc-img="' + _esc(item.imgUrl) + '" data-gc-img-name="' + _esc(item.name || item.displayName || '') + '" title="View Full Image">🔍 View Image</button>'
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
      + '<div class="sp-detail-weight-ico" aria-hidden="true">⚖️</div>'
      + '<div class="sp-detail-weight-info">'
      + '<div class="sp-detail-weight-label">Weight</div>'
      + '<div class="sp-detail-weight-val">' + formattedWeight + '</div>'
      + '</div>'
      + '<button type="button" class="sp-detail-weight-type ' + typeBadgeClass + '" data-gc-detail="cycle-type" data-gc-idx="' + idx + '" title="Click to cycle weight type: Base / Worn / Consumable" style="cursor:pointer;border:none;">' + typeEmoji + ' ' + typeLabel + '</button>'
      + '</div>';

    // Specs grid (mockup 2-col cards). Cards only render when the field has
    // a value — a bare item shows no empty Brand/Link/Photo cards.
    // Best-for-temp/activity live as BADGES in the hero (see badgeHtml),
    // not spec cards — they are the item's fit summary, not a spec.
    var specCards = '';
    if (brandStr) {
      specCards += '<div class="sp-detail-spec">'
        + '<div class="sp-spec-ico" aria-hidden="true">🏷️</div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">Brand</div>'
        + '<div class="sp-spec-value">' + _esc(brandStr) + '</div></div></div>';
    }
    specCards += '<div class="sp-detail-spec">'
      + '<div class="sp-spec-ico" aria-hidden="true">📂</div>'
      + '<div class="sp-spec-info"><div class="sp-spec-label">Category</div>'
      + '<div class="sp-spec-value">' + _esc(_catLabel(catName)) + '</div></div></div>';
    // Subcategory spec card (pairs with Category in the 2-col grid). Renders
    // only when the item actually has a subcategory (shared _subLabel
    // helper — same extraction the grid card + table row use).
    var subLabel = _subLabel(item);
    if (subLabel) {
      specCards += '<div class="sp-detail-spec">'
        + '<div class="sp-spec-ico" aria-hidden="true">🗂️</div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">Subcategory</div>'
        + '<div class="sp-spec-value">' + _esc(subLabel) + '</div></div></div>';
    }
    if (urlVal) {
      specCards += '<div class="sp-detail-spec">'
        + '<div class="sp-spec-ico" aria-hidden="true">🔗</div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">Product Link</div>'
        + '<a href="' + _esc(urlVal) + '" target="_blank" rel="noopener noreferrer" class="sp-detail-ext-link">'
        + '<span>Open product page</span><span class="sp-detail-ext-ico" aria-hidden="true">↗</span>'
        + '</a></div></div>';
    }
    // Photo card sits to the RIGHT of Product Link in the 2-col grid. It
    // opens the same image preview the hero zoom button uses (the photo is
    // still the hero banner; this is a paired spec link, not a duplicate).
    if (hasImg) {
      specCards += '<div class="sp-detail-spec">'
        + '<div class="sp-spec-ico" aria-hidden="true">📷</div>'
        + '<div class="sp-spec-info"><div class="sp-spec-label">Photo</div>'
        + '<button type="button" class="sp-detail-photo-link" data-gc-detail="image" data-gc-img="' + _esc(item.imgUrl) + '" data-gc-img-name="' + _esc(item.name || item.displayName || '') + '">'
        + '<span>View photo</span><span class="sp-detail-ext-ico" aria-hidden="true">↗</span>'
        + '</button></div></div>';
    }
    var specsHtml = '<div class="sp-detail-section-title">Specifications</div>'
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
      tagsHtml = '<div class="sp-detail-section-title">Tags</div>'
        + '<div class="sp-detail-tags">' + tagChips + '</div>';
    }

    // Notes & Specs — ALWAYS rendered, matching the Add Gear dialog which
    // always shows its Notes & Specs textarea. desc (dialog parity) wins;
    // a legacy separate notes value renders as a second card when it
    // differs; a muted placeholder keeps the section present for empty
    // items so the field is discoverable.
    var notesHtml = '<div class="sp-detail-section-title">Notes &amp; Specs</div>';
    if (descVal) {
      notesHtml += '<div class="sp-detail-notes-card">' + _esc(descVal) + '</div>';
    }
    if (notesVal) {
      notesHtml += '<div class="sp-detail-notes-card sp-detail-notes-card--legacy">' + _esc(notesVal) + '</div>';
    }
    if (!descVal && !notesVal) {
      notesHtml += '<div class="sp-detail-notes-card sp-detail-notes-card--empty">No notes added.</div>';
    }

    // Persistent footer actions (mockup): Edit (secondary) + Duplicate
    // (primary) rendered OUTSIDE the scrollable body via openSubPanel's
    // footerActions slot — the panel's transform/backdrop-filter create a
    // containing block that breaks position:sticky, so the footer slot is
    // the reliable way to pin the bar to the bottom (user request). All
    // other actions live in the header ⋯ overflow menu above.
    var footerActions = '<div class="sp-detail-actions">'
      + '<button type="button" class="sp-btn sp-btn--ghost" data-gc-detail="edit" data-gc-idx="' + idx + '">✏️ Edit</button>'
      + '<button type="button" class="sp-btn sp-btn--primary" data-gc-detail="duplicate" data-gc-idx="' + idx + '">🔄 Duplicate</button>'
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
      // the detail never shows two different glyphs for one item. The ⋯
      // overflow goes through the head-actions slot (user request: it
      // belongs in the subpanel head, left of the ✕ close button); the
      // Edit/Duplicate bar pins to the bottom through the footer slot.
      window.globalRightInspector.openSubPanel('gear-detail', { title: _esc(item.name || 'Gear Item'), icon: built.icon, headerActions: built.headerActions, footerActions: built.footerActions, props: { html: built.html } });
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
          if (window.localStorage) {
            window.localStorage.setItem('td_gear_closet', JSON.stringify(remaining));
            window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(remaining));
          }
        } catch (e) {
          console.warn('[GearCloset] LocalStorage write failed on single delete:', e);
        }
        _notifyGearChanged();
        if (window.GearRepository) {
          if (item.id && typeof window.GearRepository.deleteItem === 'function') {
            window.GearRepository.deleteItem(item.id);
          }
          if (typeof window.GearRepository.save === 'function') window.GearRepository.save();
        }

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
        if (api && nm) {
          api.rpc('deleteGearItemServer', nm)
            .then(function () { finishDelete(); })
            .catch(function (err) {
              console.warn('[GearCloset] deleteGearItemServer failed for "' + nm + '":', err && err.message || err);
              if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
                try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
              }
              finishDelete();
            });
        } else {
          if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.enqueue === 'function') {
            try { window.OfflineQueueService.enqueue('gear_item_delete', { name: nm }); } catch (_) {}
          }
          finishDelete();
        }
      };

      var singleConfirmOpts = {
        title: 'Delete this item?',
        message: '"' + (item.name || item.displayName || 'Item') + '" will be permanently removed from your Gear Closet.',
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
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
      dup.name = (dup.name || dup.displayName || 'Item') + ' (Copy)';

      items.push(dup);
      window.cachedGearItems = items;
      try {
        if (window.localStorage) {
          window.localStorage.setItem('td_gear_closet', JSON.stringify(items));
          window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(items));
        }
      } catch (_) { }
      _notifyGearChanged();
      if (window.GearRepository && typeof window.GearRepository.createItem === 'function') {
        window.GearRepository.createItem(dup);
        if (typeof window.GearRepository.save === 'function') window.GearRepository.save();
      }
      if (window.API && typeof window.API.rpc === 'function') {
        // 'saveGearItem' is NOT an allowlisted RPC — it rejected silently and
        // the copy resurrected on the next server fetch. addGearItemServer is
        // the allowlisted write and mirrors into the sheets Master Gear.
        window.API.rpc('addGearItemServer', dup).catch(function () { });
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
      try {
        var draftRaw = window.localStorage.getItem('td_shell_designer_draft');
        var draft = draftRaw ? JSON.parse(draftRaw) : {};
        if (!draft.gearItems) draft.gearItems = [];
        var exists = draft.gearItems.some(function (g) { return g.name === item.name; });
        if (!exists) {
          draft.gearItems.push(Object.assign({}, item));
          window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('Added "' + item.name + '" to Current Trip', 'success');
          }
        } else {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('"' + item.name + '" is already in Current Trip', 'info');
          }
        }
      } catch (_) { }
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

  /* ── Panel export ──────────────────────────────────────────────── */
  var GearClosetPanel = {
    mount: mount,
    unmount: function (slotEl) {
      // Detach the active-slot reference so the module-level listeners stop
      // acting on a removed slot (they are registered once per page load).
      if (slotEl && window.GearClosetPanel && window.GearClosetPanel._slotEl === slotEl) {
        window.GearClosetPanel._slotEl = null;
      }
    },
    refresh: mount,
    getContent: function () { return _buildHtml(); }
  };

  if (typeof window !== 'undefined') {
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
        // menu, so we close it here) — keeps the header tidy after Delete's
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
          if (it && typeof window.globalExportGearLibraryToCsv === 'function') {
            window.globalExportGearLibraryToCsv([it]);
          }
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
              if (window.localStorage) {
                window.localStorage.setItem('td_gear_closet', JSON.stringify(allItems));
                window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(allItems));
              }
            } catch (_) {}
            _notifyGearChanged();
            _refreshDetailSubpanel(itm, idx);
            var panelSlot = window.GearClosetPanel && window.GearClosetPanel._slotEl;
            if (panelSlot) mount(panelSlot);
          }
        }
      }, true);
    }
  }

  try {
    if (typeof window !== 'undefined' && window.OfflineQueueService && typeof window.OfflineQueueService.registerHandler === 'function') {
      window.OfflineQueueService.registerHandler('gear_item_delete', function (payload) {
        var api = (typeof window !== 'undefined' && window.API && typeof window.API.rpc === 'function') ? window.API : (typeof window !== 'undefined' && window.parent && window.parent.API && typeof window.parent.API.rpc === 'function' ? window.parent.API : null);
        if (api && payload && payload.name) {
          return api.rpc('deleteGearItemServer', payload.name);
        }
        return Promise.resolve();
      });
    }
  } catch (_) {}
})();
