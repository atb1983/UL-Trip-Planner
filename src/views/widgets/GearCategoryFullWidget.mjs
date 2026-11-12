/**
 * GearCategoryFullWidget.mjs — inspector full version of the Per-Category widget.
 * =================================================================================
 *
 * Full inspector panel for the gear per-category summary (GearCategoryWidget).
 * In addition to the base card's progress bars it renders an expandable item
 * list per category (click a category row to reveal its items with weight +
 * packed state) so users can drill from category totals into individual gear.
 *
 * Data: window.lastApiResult.totalList + packed state
 *   (td_gear_checklist → getPackedItems → packedItems), same cascade as the
 *   base widget — scoped to the CHECKLIST universe, so the panel reports the
 *   trip's pack, never the whole closet.
 *
 * Mount: window.mountGearCategoryFull(slotEl, props)
 */

// Canonical pack list + checklist membership + the ONE completion pair.
// _getGearItems is the pack list (planned ∪ owned closet);
// _checklistPresentSet / _normGearName are the same membership keys
// gearPackChecklistProgress counts; _packedKeySet / _packedKeyHas are the
// canonical packed lookup (an item packed under its emoji/case twin must read
// packed here too).
import { _getGearItems, _getGhostPacked, _checklistPresentSet, _normGearName, _packedKeySet, _packedKeyHas, gearPackChecklistProgress, gearPackChecklistUniverseSet, gearPackPackedExtraRows, gearPackStorageKey, _catOfItem, _catOrder, _catKey, _catColor } from '/js/widgets/GearPackCore.mjs';

  'use strict';

  // The gear UNIVERSE (normalized names) — read from the ONE seam the badge,
  // Pack All and the sibling card use, instead of this third private copy of
  // the rule. That duplication is how this panel's list drifted from the
  // 0/4 badge rendered directly above it.
  function _checklistUniverseSet(packed) {
    var universe = _checklistPresentSet(packed || {});
    try {
      var shared = gearPackChecklistUniverseSet();
      for (var k in shared) {
        if (Object.prototype.hasOwnProperty.call(shared, k)) universe[k] = true;
      }
    } catch (_) {}
    return universe;
  }

  // The category SEAMS come from GearPackCore (imported above), the same ones
  // the pack canvas groups by. They used to be re-derived here from a private
  // `tx.resolveCategory` + a private `ord.indexOf` sort — the same duplication
  // the compact Category Distribution card had, with the same two symptoms:
  // the pack's LEADING category ('Backpack 🎒' is not a taxonomy member) fell
  // into the unknown tail and sorted last, and `tx.color` has no Backpack
  // entry, so it painted the neutral grey Other uses. Sharing the seam makes
  // this panel, the compact card and the pack agree by construction.
  function _tax() {
    try { return (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { return null; }
  }

  // ── i18n helpers (mirrors SupportFull/SupportWidget) ─────────────────

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n=\"([^\"]+)\"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  // ── Data helpers (mirrors sibling full widgets) ───────────────────────

  // The CANONICAL pack list — planned ∪ owned closet, deduped by normalized
  // name (GearPackCore._getGearItems) — the resolution the Gear Pack card and
  // the Category card use. The plan-only read this replaced returned []
  // whenever `window.lastApiResult` was null, which is exactly the Active Trip,
  // so the panel rendered "No gear data" beside a side card that listed the
  // closet (the G4 defect, one surface over). Falls back to the plan-only read
  // when GearPackCore is not loaded (a stripped harness).
  function _getItems() {
    try {
      if (typeof _getGearItems === 'function') {
        var canonical = _getGearItems();
        if (Array.isArray(canonical)) {
          // The PACKED rows among the published extras (plan-derived Water
          // Carry / Food Rations / Electrolyte Tabs) — no ghost carries them,
          // so plan ∪ closet ∪ ghosts alone omitted their rows and grams here.
          try {
            var extraRows = gearPackPackedExtraRows(canonical);
            for (var xi = 0; xi < extraRows.length; xi++) canonical.push(extraRows[xi]);
          } catch (_) {}
          return canonical;
        }
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        return window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    return [];
  }

  function _getPacked() {
    try {
      // The surface's own checklist — Core's key rule (dashboard = simulator).
      var raw = window.localStorage && window.localStorage.getItem(gearPackStorageKey('td_gear_checklist'));
      if (raw !== null && raw !== undefined) {
        var packedLive = JSON.parse(raw);
        // Heal legacy ARRAY-shaped checklists (old toggle stringified a raw
        // array; JSON.stringify drops string-keyed props). Normalize to
        // {name:true} so renders + toggles behave; next toggle writes an object.
        if (Array.isArray(packedLive)) {
          var packedLiveMap = {};
          for (var pli = 0; pli < packedLive.length; pli++) {
            if (packedLive[pli]) packedLiveMap[packedLive[pli]] = true;
          }
          return packedLiveMap;
        }
        if (packedLive && typeof packedLive === 'object') return packedLive;
      }
    } catch (_) {}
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

  function _fmtWt(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
    return Math.round(g) + ' g';
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Mount ────────────────────────────────────────────────────────────

  function mountGearCategoryFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var items = _getItems();
    var packed = _getPacked();

    // Scope to the CHECKLIST universe (checklist presence ∪ plan ∪ ghosts) —
    // the closet is inventory, not this trip's pack. The rows, their weights
    // and every per-category count below measure only those rows.
    var candidateCount = items.length;
    var universe = _checklistUniverseSet(packed);
    items = items.filter(function (it) {
      if (!it) return false;
      var key = _normGearName(it.name || it.item || '');
      return !!(key && universe[key]);
    });

    // Packed state is asked through the canonical index, never a raw name
    // lookup (audit O4: an emoji/case twin read as unpacked here while the
    // checklist row showed ticked).
    var packedKeys = _packedKeySet(packed);

    // Categorize with item detail
    var cats = {};
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var isPacked = _packedKeyHas(packedKeys, name);
      var cat = _catOfItem(item);
      if (!cats[cat]) cats[cat] = { total: 0, packed: 0, list: [] };
      cats[cat].total++;
      if (isPacked) cats[cat].packed++;
      cats[cat].list.push({
        name: name,
        weight: item.weight,
        packed: isPacked,
        wtType: (item.weightType || item.markedAsWeightType || ''),
        isWorn: item.isWorn === true,
        isConsumable: item.isConsumable === true
      });
    }

    // ONE ordering rule, shared with the compact card and the pack:
    // _catOrder()'s ranks (Backpack seeded to -1 so the pack leads, the
    // canonical GearTaxonomy ORDER next, unknown keys last), looked up
    // through _catKey so a label-form key still resolves.
    var listOrder = _catOrder();
    var catNames = Object.keys(cats).sort(function (a, b) {
      var ak = _catKey(a);
      var bk = _catKey(b);
      return (listOrder[ak] != null ? listOrder[ak] : 99) - (listOrder[bk] != null ? listOrder[bk] : 99);
    });

    // Overall progress = the CANONICAL checklist pair (GearPackCore.
    // gearPackChecklistProgress), so the panel badge and the bar state the one
    // "how packed is this pack" this app has — the same number as the Gear Pack
    // card's badge, the mini preview and the Gear Weight card's confirm button.
    // The per-category rows above still partition the checklist rows this panel
    // holds; only the pair is the seam's. A harness without GearPackCore keeps
    // the local list counts (the import is stripped there).
    var totalItems = 0, packedItems = 0;
    for (var ci = 0; ci < catNames.length; ci++) {
      totalItems += cats[catNames[ci]].total;
      packedItems += cats[catNames[ci]].packed;
    }
    try {
      if (typeof gearPackChecklistProgress === 'function') {
        var pair = gearPackChecklistProgress();
        if (pair && pair.total !== undefined && pair.total !== null) {
          totalItems = Math.max(0, Number(pair.total) || 0);
          packedItems = Math.min(Math.max(0, Number(pair.packed) || 0), totalItems);
        }
      }
    } catch (_) {}
    var overallPct = totalItems > 0 ? Math.round((packedItems / totalItems) * 100) : 0;

    var rows = '';
    for (var ci2 = 0; ci2 < catNames.length; ci2++) {
      var cn = catNames[ci2];
      var c = cats[cn];
      var pct = c.total > 0 ? Math.round((c.packed / c.total) * 100) : 0;
      var tx = _tax();
      var icon = tx
        ? (((typeof tx.iconSvg === 'function') ? (tx.iconSvg(cn) || '') : '') || tx.icon(cn))
        : '📦';
      var color = _catColor(cn);
      var done = c.packed === c.total && c.total > 0;

      // Item list (collapsed by default)
      var listHtml = '';
      if (c.list.length > 0) {
        for (var li = 0; li < c.list.length; li++) {
          var it = c.list[li];
          var t = (it.wtType || '').toString().toLowerCase();
          // Canonical weight-type semantics: numeric markedAsWeightType 1 =
          // worn, 2 = consumable; isWorn/isConsumable booleans are the
          // MissionPlanner plan shape.
          if (t === '1') t = 'worn';
          else if (t === '2') t = 'consumable';
          else if (!t && it.isWorn) t = 'worn';
          else if (!t && it.isConsumable) t = 'consumable';
          var tag = t === 'worn' ? 'Worn' : t === 'consumable' ? 'Cons' : '';
          var tagKey = t === 'worn' ? 'widget.gearCategoryFull.typeWorn' : t === 'consumable' ? 'widget.gearCategoryFull.typeCons' : '';
          listHtml +=
            '<div class="at-insp-cat-item">' +
              '<span class="at-insp-cat-cb' + (it.packed ? ' on' : '') + '" aria-hidden="true">' + (it.packed ? '✓' : '') + '</span>' +
              '<span class="at-insp-cat-name">' + _esc(it.name) + (tag ? '<em data-i18n="' + tagKey + '">' + tag + '</em>' : '') + '</span>' +
              '<span class="at-insp-cat-wt">' + _fmtWt(it.weight) + '</span>' +
            '</div>';
        }
      }

      rows +=
        '<div class="at-insp-cat-row" data-cat="' + _esc(cn) + '" tabindex="0" role="button" aria-expanded="false">' +
          '<span class="at-insp-cat-ico">' + icon + '</span>' +
          '<div class="at-insp-cat-main">' +
            '<div class="at-insp-cat-top">' +
              '<span class="at-insp-cat-label">' + _esc(cn) + '</span>' +
              '<span class="at-insp-cat-count">' + c.packed + '/' + c.total + (done ? ' ✓' : '') + '</span>' +
            '</div>' +
            '<div class="at-insp-cat-bar"><div class="at-insp-cat-fill" style="width:' + pct + '%;background:' + color + ';"></div></div>' +
          '</div>' +
          '<span class="at-insp-cat-chev" aria-hidden="true">▸</span>' +
        '</div>' +
        '<div class="at-insp-cat-items" data-cat-items="' + _esc(cn) + '" hidden>' + listHtml + '</div>';
    }

    if (catNames.length === 0) {
      // A closet with nothing in the checklist is not "no gear" — it names
      // what is missing (same copy rule as the Category card).
      rows = candidateCount > 0
        ? '<div class="at-insp-gear-empty" data-i18n="widget.gearCategoryFull.emptyChecklist">No items in your checklist yet</div>'
        : '<div class="at-insp-gear-empty" data-i18n="widget.gearCategoryFull.empty">No gear data — add gear in the Gear Closet.</div>';
    }

    var html =
      '<div class="at-insp-panel" data-panel-name="gearCategory" id="at-insp-gear-category" role="region" aria-labelledby="at-insp-gear-category-title">' +
        '<div class="at-insp-panel-head">' +
          '<span class="at-insp-panel-icon" aria-hidden="true">📊</span>' +
          '<span class="at-insp-panel-title" id="at-insp-gear-category-title" data-i18n="widget.title.gearCategory">Per Category</span>' +
          '<span class="at-insp-panel-badge" data-bind="at-insp-gear-category-badge">' + (totalItems > 0 ? packedItems + '/' + totalItems : '--/--') + '</span>' +
        '</div>' +

        '<div class="at-insp-cat-overall">' +
          '<div class="at-insp-cat-overall-top">' +
            '<span class="at-insp-cat-overall-lbl" data-i18n="widget.gearCategoryFull.overall">Overall packed</span>' +
            // An EMPTY checklist has no fraction to state (the one rule the
            // Gear Weight card's progress row and the Gear Pack badge follow):
            // the overall reads a dash rather than a vacant "0%".
            '<span class="at-insp-cat-overall-val">' + (totalItems > 0 ? overallPct + '%' : '\u2014') + '</span>' +
          '</div>' +
          '<div class="at-insp-cat-overall-bar"><div class="at-insp-cat-overall-fill" style="width:' + overallPct + '%;"></div></div>' +
        '</div>' +

        '<div class="at-insp-cat-list">' + rows + '</div>' +
      '</div>';

    slotEl.innerHTML = applyI18n(html, props.locale || detectLocale());

    // ── Expand/collapse category item lists (delegated, keyboard-safe) ──
    var listEl = slotEl.querySelector('.at-insp-cat-list');
    if (!listEl) return;

    function toggleCat(rowEl) {
      var cat = rowEl && rowEl.getAttribute('data-cat');
      if (!cat) return;
      var itemsEl = slotEl.querySelector('[data-cat-items="' + cat + '"]');
      if (!itemsEl) return;
      var open = itemsEl.hasAttribute('hidden');
      itemsEl.hidden = !open;
      rowEl.setAttribute('aria-expanded', open ? 'true' : 'false');
      var chev = rowEl.querySelector('.at-insp-cat-chev');
      if (chev) chev.classList.toggle('open', open);
    }

    listEl.addEventListener('click', function (e) {
      var row = e.target.closest ? e.target.closest('.at-insp-cat-row') : null;
      if (row) toggleCat(row);
    });
    listEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        var row = e.target.closest ? e.target.closest('.at-insp-cat-row') : null;
        if (row) { e.preventDefault(); toggleCat(row); }
      }
    });
  }

  function unmountGearCategoryFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Panel-scoped styles (namespaced at-insp-cat-*) ────────────────────
  if (typeof document !== 'undefined' && !document.getElementById('gcat-full-styles')) {
    var style = document.createElement('style');
    style.id = 'gcat-full-styles';
    style.textContent =
      '.at-insp-cat-overall { padding:6px 2px 12px; } ' +
      '.at-insp-cat-overall-top { display:flex; align-items:center; justify-content:space-between; font-size:10px; font-weight:700; color:var(--text-secondary,#94a3b8); text-transform:uppercase; letter-spacing:0.6px; margin-bottom:5px; } ' +
      '.at-insp-cat-overall-val { font-family:Sora,sans-serif; font-weight:850; font-size:13px; color:var(--accent,#06b6d4); } ' +
      '.at-insp-cat-overall-bar { height:7px; background:rgba(255,255,255,0.04); border-radius:99px; overflow:hidden; } ' +
      '.at-insp-cat-overall-fill { height:100%; border-radius:99px; background:linear-gradient(90deg,var(--accent,#06b6d4),#3b82f6); transition:width 0.5s ease; } ' +
      '.at-insp-cat-list { display:flex; flex-direction:column; gap:6px; } ' +
      '.at-insp-cat-row { display:flex; align-items:center; gap:10px; padding:8px 10px; border-radius:var(--radius-sm,8px); background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); cursor:pointer; transition:all 0.15s ease; } ' +
      '.at-insp-cat-row:hover { background:rgba(6,182,212,0.05); border-color:rgba(6,182,212,0.2); } ' +
      '.at-insp-cat-row:focus-visible { outline:2px solid var(--accent,#06b6d4); outline-offset:2px; } ' +
      '.at-insp-cat-ico { font-size:15px; flex-shrink:0; } ' +
      '.at-insp-cat-main { flex:1; min-width:0; } ' +
      '.at-insp-cat-top { display:flex; align-items:center; justify-content:space-between; margin-bottom:4px; } ' +
      '.at-insp-cat-label { font-size:11px; font-weight:700; color:var(--text-primary,#f8fafc); } ' +
      '.at-insp-cat-count { font-size:9px; font-weight:800; color:var(--text-secondary,#94a3b8); } ' +
      '.at-insp-cat-bar { height:5px; background:rgba(255,255,255,0.03); border-radius:99px; overflow:hidden; } ' +
      '.at-insp-cat-fill { height:100%; border-radius:99px; transition:width 0.5s ease; } ' +
      '.at-insp-cat-chev { font-size:10px; color:var(--text-tertiary,#64748b); transition:transform 0.2s ease; flex-shrink:0; } ' +
      '.at-insp-cat-chev.open { transform:rotate(90deg); } ' +
      '.at-insp-cat-items { display:flex; flex-direction:column; gap:2px; padding:2px 0 2px 22px; } ' +
      '.at-insp-cat-items[hidden] { display:none; } ' +
      '.at-insp-cat-item { display:flex; align-items:center; gap:8px; padding:5px 10px; border-radius:var(--radius-sm,8px); font-size:10.5px; } ' +
      '.at-insp-cat-item:hover { background:rgba(255,255,255,0.03); } ' +
      '.at-insp-cat-cb { width:14px; height:14px; border-radius:4px; border:1.5px solid rgba(255,255,255,0.15); display:flex; align-items:center; justify-content:center; font-size:9px; color:transparent; flex-shrink:0; } ' +
      '.at-insp-cat-cb.on { background:rgba(16,185,129,0.15); border-color:var(--success,#10b981); color:var(--success,#10b981); } ' +
      '.at-insp-cat-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text-secondary,#94a3b8); } ' +
      '.at-insp-cat-name em { font-style:normal; font-size:8px; font-weight:700; text-transform:uppercase; letter-spacing:0.4px; color:var(--text-tertiary,#64748b); margin-left:6px; } ' +
      '.at-insp-cat-wt { font-family:ui-monospace,monospace; font-size:9.5px; color:var(--text-tertiary,#64748b); flex-shrink:0; } ' +
      '.at-insp-gear-empty { text-align:center; padding:16px; font-size:11.5px; color:var(--text-tertiary,#64748b); }';
    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearCategoryFull = mountGearCategoryFull;
    window.unmountGearCategoryFull = unmountGearCategoryFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearCategoryFull', { mount: mountGearCategoryFull, unmount: unmountGearCategoryFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearCategoryFull, unmountGearCategoryFull };
