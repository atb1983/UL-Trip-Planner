/**
 * GearCategoryWidget.mjs — V3 Per-Category Summary side card.
 * =============================================================
 *
 * Mounts into the right side panel on the Active Trip view.
 * Shows progress bars per gear category with packed counts.
 *
 * Mount: window.mountGearCategoryWidget(slotEl, props)
 * Window-attached; registered as 'GearCategory' in WidgetRegistry.
 */

// Canonical ghost-packed map reader (td_gear_packed_missing) lives in
// GearPackCore.mjs — single source of truth shared with the Gear Pack widget
// and the Weight Breakdown card (decomposition + side-widget audit).
import { _getGhostPacked } from '/js/widgets/GearPackCore.mjs';

  'use strict';

  function _getItems() {
    var items = [];
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList) && window.lastApiResult.totalList.length > 0) {
        items = window.lastApiResult.totalList.slice();
      }
    } catch (_) {}
    if (!items.length) {
      try {
        if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
          var all = window.GearRepository.getAll();
          if (Array.isArray(all) && all.length > 0) items = all.slice();
        }
      } catch (_) {}
    }
    if (!items.length) {
      try {
        var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('td_all_gear'));
        if (raw) {
          var closet = JSON.parse(raw);
          if (Array.isArray(closet) && closet.length > 0) items = closet;
        }
      } catch (_) {}
    }
    // Ghost-packed NOT-IN-CLOSET items (td_gear_packed_missing) are injected
    // as _ghost rows (skipping any name already backed by a real row) so a
    // ghost-only pack still shows its categories + weight share and warns
    // instead of rendering "No gear data" — same canonical read as the Gear
    // Pack + Weight Breakdown (GearPackCore._getGhostPacked). Ghosts carry
    // their own category from the pack map so they land in the right bucket.
    try {
      var ghostMap = _getGhostPacked();
      if (ghostMap) {
        var seen = {};
        for (var i = 0; i < items.length; i++) {
          var it = items[i];
          if (it) seen[String(it.name || it.item || '')] = 1;
        }
        for (var gk in ghostMap) {
          if (!Object.prototype.hasOwnProperty.call(ghostMap, gk) || !ghostMap[gk]) continue;
          if (seen[gk]) continue;
          seen[gk] = 1;
          var gd = ghostMap[gk];
          items.push({ name: gk, item: gk, weight: (gd && Number(gd.wt)) || 0, category: (gd && gd.cat) || undefined, _ghost: true });
        }
      }
    } catch (_) {}
    return items;
  }

  // Canonical taxonomy lives in src/services/GearTaxonomy.mjs, reached via
  // the `window.GearTaxonomy` bridge (this window-attached widget cannot
  // `import`). `_tax()` returns the bridge or null; a null bridge degrades to
  // a raw-label pass-through so the widget never throws (tests that don't
  // inject the taxonomy, or a failed load). The enum is NOT duplicated here.
  function _tax() {
    try { return (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { return null; }
  }
  function _normalizeCat(c) {
    var tx = _tax();
    if (tx) return tx.normalizeCategory(c);
    var raw = String(c || '').trim();
    return raw || 'Other';
  }
  function _catOfItem(item) {
    var tx = _tax();
    if (tx) return tx.resolveCategory(item);
    return String((item && item.category) || '').trim() || 'Other';
  }

  // Unit sits directly against the amount (user request): '61g', '1.5kg'.
  function _fmtWt(g) {
    if (g == null || isNaN(g)) return '--';
    if (g >= 1000) return (g / 1000).toFixed(2) + 'kg';
    return Math.round(g) + 'g';
  }

  function _fmtKg(g) {
    if (g == null || isNaN(g)) return '--';
    return (g / 1000).toFixed(1) + 'kg';
  }

  // Packed-state lookup — mirrors GearWeightWidget's implementation. The
  // canonical source is the td_gear_checklist object ({name:true}); legacy
  // ARRAY-shaped checklists are healed to an object so renders + toggles
  // behave. This was missing from the widget, which made mount throw a
  // ReferenceError and left the side card blank (swallowed by
  // atMountGearSideWidgets' try/catch).
  function _getPacked() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (raw !== null && raw !== undefined) {
        var packedLive = JSON.parse(raw);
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

  function mountGearCategoryWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var items = _getItems();
    var packed = _getPacked();

    // Categorize and compute weights. The distribution is by TOTAL weight
    // (carry + worn + consumables) so the shares always sum to 100% — the
    // bar IS the percentage shown next to it (reskin: the old card showed
    // packed-progress bars next to weight-share labels — two mismatched
    // semantics that read as broken). Packed progress moved to a chip.
    var cats = {};
    var totalWeight = 0;
    var packedItems = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      var cat = _catOfItem(item);
      var wt = item.weight != null ? Number(item.weight) : 0;
      if (!cats[cat]) cats[cat] = { total: 0, packed: 0, weight: 0 };
      cats[cat].total++;
      cats[cat].weight += wt;
      totalWeight += wt;
      if (packed[name] === true) { cats[cat].packed++; packedItems++; }
    }

    // Nothing-packed warning — the SAME condition as the Gear Pack's confirm
    // CTA (gp-confirm-wrap.warn-empty: packedCount === 0), so the chips warn
    // in the same amber when the checklist is empty instead of reading as
    // neutral 0/n counts.
    var warnPack = Object.keys(cats).length > 0 && packedItems === 0;

    var html = '<div class="gc-card' + (warnPack ? ' gc-warn' : '') + '">' +
      '<div class="gc-head">' +
        '<span class="gc-title"><span class="gc-emoji">&#128202;</span>Category Distribution</span>' +
        '<span class="gc-total">' + _fmtKg(totalWeight) + '</span>' +
      '</div>' +
      '<div class="gc-list">';

    var catNames = Object.keys(cats).sort(function (a, b) {
      var tx = _tax();
      var ord = (tx && tx.ORDER) ? tx.ORDER : [];
      var ia = ord.indexOf(a);
      var ib = ord.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      var c = cats[cn];
      var sharePct = totalWeight > 0 ? Math.round((c.weight / totalWeight) * 100) : 0;
      var tx = _tax();
      var icon = tx ? tx.icon(cn) : '📦';
      var color = tx ? tx.color(cn) : '#94a3b8';
      var done = c.packed === c.total && c.total > 0;

      html += '<div class="gc-row" data-gc-cat="' + _esc(cn) + '" style="--gc-c:' + color + ';">' +
        '<div class="gc-row-meta">' +
          '<span class="gc-name"><span class="gc-icon">' + icon + '</span>' + _esc(cn) + '</span>' +
          '<span class="gc-count-chip' + (done ? ' done' : '') + (warnPack ? ' warn' : '') + '">' + c.packed + '/' + c.total + (done ? ' &#10003;' : '') + '</span>' +
        '</div>' +
        '<div class="gc-bar-wrap">' +
          '<div class="gc-bar"><div class="gc-fill" style="width:' + sharePct + '%;background:linear-gradient(90deg,' + color + ',' + color + 'cc);box-shadow:0 0 8px ' + color + '44;"></div></div>' +
          '<span class="gc-weight-share">' + _fmtWt(c.weight) + (sharePct > 0 ? ' &middot; ' + sharePct + '%' : '') + '</span>' +
        '</div>' +
      '</div>';
    }

    if (catNames.length === 0) {
      html += '<div class="gc-empty">No gear data</div>';
    }

    html += '</div></div>';

    slotEl.innerHTML = html;

    // Click row to scroll to category group in canvas
    var rows = slotEl.querySelectorAll('.gc-row');
    for (var ri = 0; ri < rows.length; ri++) {
      rows[ri].addEventListener('click', function () {
        var catName = this.getAttribute('data-gc-cat');
        if (!catName) return;
        var targetGrp = document.querySelector('.gp-group[data-gp-cat="' + catName + '"]') ||
                        document.querySelector('.gp-group[data-gp-cat^="' + catName.split(' ')[0] + '"]');
        if (targetGrp) {
          targetGrp.scrollIntoView({ behavior: 'smooth', block: 'center' });
          targetGrp.classList.add('gp-group-highlight');
          setTimeout(function () { targetGrp.classList.remove('gp-group-highlight'); }, 1200);
        }
      });
    }
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function unmountGearCategoryWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof document !== 'undefined' && !document.getElementById('gc-styles')) {
    var style = document.createElement('style');
    style.id = 'gc-styles';
    style.textContent =
      // Reskin (user request): layered radial glows + hover lift + sheen
      // sweep; category rows react with a colored edge bar (their own
      // --gc-c hue), popping icon, brightening bar + glowing fill, and a
      // highlighted count chip. prefers-reduced-motion disables the motion.
      '.gc-card { background:radial-gradient(130% 100% at 85% -12%,rgba(245,158,11,0.18),transparent 55%),radial-gradient(120% 100% at -8% 112%,rgba(16,185,129,0.11),transparent 55%),linear-gradient(175deg,rgba(17,24,39,0.96) 0%,rgba(11,17,32,0.98) 100%); border:1px solid rgba(255,255,255,0.12); border-radius:18px; padding:16px 18px; box-shadow:0 20px 48px rgba(0,0,0,0.6),0 0 0 1px rgba(255,255,255,0.05); border-top:3px solid var(--warning,#f59e0b); position:relative; overflow:hidden; transition:transform 0.25s ease,box-shadow 0.25s ease,border-color 0.25s ease; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; } ' +
      '.gc-card::before { content:""; position:absolute; top:0; left:0; right:0; height:1px; background:linear-gradient(90deg,transparent,rgba(252,211,77,0.6),transparent); pointer-events:none; } ' +
      '.gc-card::after { content:""; position:absolute; inset:0; pointer-events:none; background:linear-gradient(115deg,transparent 32%,rgba(255,255,255,0.06) 50%,transparent 68%); transform:translateX(-110%); transition:transform 0.9s ease; } ' +
      '.gc-card:hover { transform:translateY(-2px); border-color:rgba(245,158,11,0.45); box-shadow:0 26px 60px rgba(0,0,0,0.7),0 0 32px rgba(245,158,11,0.18); } ' +
      '.gc-card:hover::after { transform:translateX(110%); } ' +
      '.gc-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; } ' +
      '.gc-title { display:flex; align-items:center; gap:8px; font-family:var(--font-display,Outfit,sans-serif); font-weight:850; font-size:11.5px; letter-spacing:1.2px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gc-emoji { font-size:15px; filter:drop-shadow(0 0 8px rgba(245,158,11,0.65)); } ' +
      '.gc-total { font-family:var(--font-display,Outfit,sans-serif); font-weight:900; font-size:15px; color:#fbbf24; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); padding:3px 10px; border-radius:99px; text-shadow:0 0 14px rgba(245,158,11,0.45); box-shadow:0 0 14px rgba(245,158,11,0.2); transition:all 0.25s ease; } ' +
      '.gc-card:hover .gc-total { transform:scale(1.05); text-shadow:0 0 24px rgba(245,158,11,0.85); box-shadow:0 0 20px rgba(245,158,11,0.35); } ' +
      '.gc-list { display:flex; flex-direction:column; gap:8px; } ' +
      '.gc-row { position:relative; display:flex; flex-direction:row; align-items:center; gap:12px; padding:8px 12px 8px 14px; border-radius:12px; background:rgba(255,255,255,0.025); border:1px solid rgba(255,255,255,0.05); transition:background 0.2s ease,transform 0.2s ease,box-shadow 0.2s ease,border-color 0.2s ease; cursor:pointer; } ' +
      '.gc-row::before { content:""; position:absolute; left:4px; top:20%; bottom:20%; width:3.5px; border-radius:99px; background:var(--gc-c,#94a3b8); opacity:0; transform:scaleY(0.3); transition:opacity 0.2s ease,transform 0.2s ease; box-shadow:0 0 8px var(--gc-c,#94a3b8); } ' +
      '.gc-row:hover { background:rgba(255,255,255,0.06); transform:translateX(4px); border-color:rgba(255,255,255,0.1); box-shadow:0 6px 18px rgba(0,0,0,0.35); } ' +
      '.gc-row:hover::before { opacity:1; transform:scaleY(1); } ' +
      '.gc-row-meta { display:flex; align-items:center; gap:8px; font-size:11.5px; flex-shrink:1; min-width:0; } ' +
      '.gc-name { display:flex; align-items:center; gap:8px; font-weight:750; color:var(--text-primary,#f8fafc); transition:color 0.2s ease; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; } ' +
      '.gc-icon { width:24px; height:24px; border-radius:7px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); display:flex; align-items:center; justify-content:center; font-size:13px; flex-shrink:0; transition:transform 0.2s ease; } ' +
      '.gc-row:hover .gc-icon { transform:scale(1.18) rotate(-6deg); } ' +
      '.gc-count-chip { flex-shrink:0; font-size:9px; font-weight:850; letter-spacing:0.4px; color:var(--text-secondary,#94a3b8); background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.09); padding:2px 8px; border-radius:99px; font-family:var(--font-display,Outfit,monospace); transition:all 0.2s ease; } ' +
      '.gc-count-chip.done { color:#34d399; background:rgba(16,185,129,0.15); border-color:rgba(16,185,129,0.4); box-shadow:0 0 10px rgba(16,185,129,0.25); } ' +
      '.gc-row:hover .gc-count-chip { color:#fff; background:rgba(255,255,255,0.15); border-color:rgba(255,255,255,0.28); transform:translateY(-1px); } ' +
      '.gc-count-chip.warn { color:#f59e0b; background:rgba(245,158,11,0.15); border-color:rgba(245,158,11,0.55); box-shadow:0 0 10px rgba(245,158,11,0.3); } ' +
      '.gc-row:hover .gc-count-chip.warn { color:#fbbf24; background:rgba(245,158,11,0.22); border-color:rgba(245,158,11,0.7); } ' +
      '.gc-card.gc-warn { border-color:rgba(245,158,11,0.4); } ' +
      '.gc-bar-wrap { display:flex; align-items:center; gap:10px; flex:1; min-width:70px; } ' +
      '.gc-bar { flex:1; height:8px; background:rgba(0,0,0,0.35); border-radius:99px; position:relative; overflow:hidden; box-shadow:inset 0 1px 3px rgba(0,0,0,0.6); border:1px solid rgba(255,255,255,0.06); } ' +
      '.gc-bar::after { content:""; position:absolute; inset:0; pointer-events:none; background:linear-gradient(90deg,transparent,rgba(255,255,255,0.18),transparent); background-size:60px 100%; background-repeat:no-repeat; animation:gcShimmer 2.8s linear infinite; } ' +
      '@keyframes gcShimmer { 0% { background-position:-60px 0; } 100% { background-position:calc(100% + 60px) 0; } } ' +
      '.gc-fill { position:absolute; left:0; top:0; height:100%; border-radius:99px; transition:width 0.6s cubic-bezier(.22,1,.36,1),filter 0.2s ease,box-shadow 0.2s ease; } ' +
      '.gc-row:hover .gc-fill { filter:brightness(1.3); box-shadow:0 0 14px var(--gc-c,#94a3b8); } ' +
      '.gc-weight-share { font-family:var(--font-display,Outfit,monospace); font-size:10.5px; font-weight:800; color:var(--text-secondary,#94a3b8); flex-shrink:0; min-width:78px; text-align:right; transition:color 0.2s ease; } ' +
      '.gc-row:hover .gc-weight-share { color:var(--gc-c,#94a3b8); } ' +
      '.gc-empty { text-align:center; font-size:10.5px; color:var(--text-tertiary,#64748b); padding:14px; border:1px dashed rgba(255,255,255,0.08); border-radius:12px; } ' +
      '.gc-row.gc-row-highlight { background:rgba(6,182,212,0.24) !important; border:1px solid rgba(6,182,212,0.65) !important; box-shadow:0 0 20px rgba(6,182,212,0.5) !important; transform:translateX(4px); animation:catPulse 1.6s ease-in-out infinite; } ' +
      '.gp-group.gp-group-highlight { outline:2px solid var(--accent,#06b6d4); box-shadow:0 0 24px rgba(6,182,212,0.3); border-radius:var(--radius-sm,8px); background:rgba(6,182,212,0.06); animation:groupGlow 1.2s ease-in-out infinite; } ' +
      '@keyframes catPulse { 0%,100% { box-shadow:0 0 14px rgba(6,182,212,0.2); } 50% { box-shadow:0 0 28px rgba(6,182,212,0.45); } } ' +
      '@keyframes groupGlow { 0%,100% { box-shadow:0 0 18px rgba(6,182,212,0.25), inset 0 0 0 1px rgba(6,182,212,0.3); } 50% { box-shadow:0 0 36px rgba(6,182,212,0.55), inset 0 0 0 1px rgba(6,182,212,0.55); } } ' +
      '@media (prefers-reduced-motion:reduce){.gc-card,.gc-card::after,.gc-row,.gc-row::before,.gc-icon,.gc-name,.gc-count-chip,.gc-fill,.gc-weight-share,.gc-total{transition:none!important}.gc-card::after{transform:none}.gc-bar::after,.gc-row.gc-row-highlight,.gp-group.gp-group-highlight{animation:none!important}} ';

    document.head.appendChild(style);
  }

  if (typeof window !== 'undefined') {
    window.mountGearCategoryWidget = mountGearCategoryWidget;
    window.unmountGearCategoryWidget = unmountGearCategoryWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('GearCategory', {
        mount: mountGearCategoryWidget,
        unmount: unmountGearCategoryWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountGearCategoryWidget, unmountGearCategoryWidget };
