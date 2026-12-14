(function () {
  'use strict';

  // ═══ GearSwapDialog — SHARED gear swap drawer ════════════════════════════
  // One drawer for every surface that swaps a gear item. The Gear Pack
  // renders it as its row-swap Gear Picker (`.gp-swap-overlay` inside the
  // card, teleported to <body> + `gp-swap-overlay--modal` while open) and the
  // Gear Optimizer renders the SAME drawer on its Swap action — always modal
  // (user request: "we want 'class=gp-swap-overlay gp-swap-overlay--modal'
  // instead"). Both surfaces show the identical dialog.
  //
  // Why a window bridge: both consumers run on the legacy include pipeline —
  // the pack is an ESM side-effect import (`/js/widgets/GearPackWidget.mjs`)
  // and the optimizer is an inlined classic include — so the shared drawer
  // is attached to `window` (same contract as the GearTaxonomy / GearKit /
  // GearItemDetail bridges; recorded in
  // scripts/window-namespace-repo-baseline.json). It is a UI component, not
  // a service.
  //
  // Contract:
  //   css()      → the swap drawer stylesheet (`gp-swap-overlay` / `gp-picker`
  //                / `gp-head` / `gp-compare` / `gp-search-panel` /
  //                `gp-list` / `gp-foot` rules). Consumers inject it once
  //                (the pack appends it to its style element, the optimizer
  //                creates a `<style id="gop-swap-styles">`).
  //   shell(o)   → the drawer OVERLAY markup (`.gp-swap-overlay` div with the
  //                full Gear Picker structure: head, compare cards, search +
  //                magic, chips, sortable table, Cancel/Replace footer).
  //                o.chips === false omits the filter-chips row (the
  //                optimizer's swap candidates are already same-layer, so the
  //                pack's subcategory/category/already-packed chips don't
  //                apply). Each surface fills the dynamic cells (compare
  //                cards, tbody rows, context pill) and binds its own
  //                interactions — the markup is shared, the wiring is not.
  //
  // Output-safety: the shell is STATIC markup (no user data interpolated).
  // Row/compare-card content is built by the caller's own escaping helpers
  // (AGENTS.md §3.6).

  // ── Drawer markup ────────────────────────────────────────────────────────
  // Byte-for-byte the Gear Pack's inline swap drawer (extracted so both
  // surfaces render the same dialog). data-gp-* hooks are the contract each
  // surface binds against.
  function shell(o) {
    o = o || {};
    function t(key, fallback) {
      try {
        if (typeof window !== 'undefined' && window.globalT) return window.globalT(key, fallback);
      } catch (_) {}
      return fallback;
    }
    function escAttr(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    function escHtml(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
    // Combined search/filter component (user request): search + scope chips +
    // mode/context pills live together so the picker has one control surface.
    // DEFAULT SCOPE IS SAME SUBCATEGORY: the chip applies both category and
    // subcategory filters together. The pack resets this default on every open.
    // Options: chips=false hides cat+packed chips (optimizer). packedChip=false
    // hides only the packed toggle while keeping cat chip available.
    var showCat = o.chips !== false && o.catChip !== false;
    var showPacked = o.chips !== false && o.packedChip !== false;
    var showActivity = o.chips !== false && o.activityChip !== false;
    var filterChips = '';
    if (showCat) {
      // Toggle chips carry `aria-pressed`: `on` is paint only, and the pack
      // syncs the attribute whenever it changes the class.
      filterChips += '<button type="button" class="gp-chip on" aria-pressed="true" data-gp-chip-cat=""><span class="gp-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1.5"></circle></svg></span> <span class="gp-chip-lbl">' + escHtml(t('widget.gearSwap.chipSameSubcategory', 'Same Subcategory')) + '</span></button>';
    }
    if (showPacked) {
      filterChips += '<button type="button" class="gp-chip" aria-pressed="false" data-gp-chip-packed=""><span class="gp-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"></path><circle cx="12" cy="12" r="3"></circle></svg></span> <span class="gp-chip-lbl">' + escHtml(t('widget.gearSwap.chipShowPacked', 'Show Already-Packed')) + '</span></button>';
    }
    if (showActivity) {
      filterChips += '<button type="button" class="gp-chip" aria-pressed="false" data-gp-chip-activity=""><span class="gp-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"></path></svg></span> <span class="gp-chip-lbl">' + escHtml(t('widget.gearSwap.chipSameActivity', 'Same Trip Activity')) + '</span></button>';
    }
    var filtersRow = filterChips
      ? '<div class="gp-search-filters">' + filterChips + '</div>'
      : '';
    return '<div class="gp-swap-overlay" hidden>' +
      '<div class="gp-swap-drawer gp-picker" role="dialog" aria-modal="true" aria-label="' + escAttr(t('widget.gearSwap.dialogAria', 'Swap item alternative')) + '">' +
        '<div class="gp-head">' +
          '<div class="gp-head-left">' +
            '<span class="gp-head-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 7h11l-3-3"></path><path d="M18 17H7l3 3"></path></svg></span>' +
            '<div>' +
              '<div class="gp-title">' + escHtml(t('widget.gearSwap.title', 'Swap Gear Item')) + '</div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="gp-close" data-gp-swap-close="" aria-label="' + escAttr(t('common.close', 'Close')) + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg></button>' +
        '</div>' +
        '<div class="gp-body">' +
          '<div class="gp-compare">' +
            '<div class="gp-cc">' +
              '<span class="gp-cc-ico" data-gp-cur-ico="">&#129518;</span>' +
              '<div class="gp-cc-txt">' +
                '<div class="gp-cc-lbl">' + escHtml(t('widget.gearSwap.currentItem', 'Current Item')) + '</div>' +
                '<div class="gp-cc-val" data-gp-cur-val="">&mdash;</div>' +
                '<div class="gp-cc-meta" data-gp-cur-meta=""></div>' +
              '</div>' +
            '</div>' +
            '<div class="gp-delta neutral" data-gp-delta-badge=""><span class="d-sub">' + escHtml(t('widget.gearSwap.delta', 'Delta')) + '</span><span class="d-val" data-gp-delta-val="">&mdash;</span></div>' +
            '<div class="gp-cc" data-gp-sel-card="">' +
              '<span class="gp-cc-ico" data-gp-sel-ico="">&#129300;</span>' +
              '<div class="gp-cc-txt">' +
                '<div class="gp-cc-lbl">' + escHtml(t('widget.gearSwap.selectedAlternative', 'Selected Alternative')) + '</div>' +
                '<div class="gp-cc-val ph" data-gp-sel-val="">&mdash;</div>' +
                '<div class="gp-cc-meta" data-gp-sel-meta="">' + escHtml(t('widget.gearSwap.pickItem', 'Pick an item below\u2026')) + '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="gp-search-panel">' +
            '<div class="gp-search-row">' +
              '<div class="gp-search-wrap">' +
                '<span class="gp-search-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg></span>' +
                '<input type="text" class="gp-search-input" data-gp-search="" placeholder="' + escAttr(t('widget.gearSwap.searchPlaceholder', 'Search gear closet by name, brand, or tag\u2026')) + '" autocomplete="off" aria-label="' + escAttr(t('widget.gearSwap.searchAria', 'Search your gear closet')) + '" />' +
                '<button type="button" class="gp-clear" data-gp-clear="" hidden><span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg></span> ' + escHtml(t('widget.gearSwap.clear', 'Clear')) + '</button>' +
              '</div>' +
              filtersRow +
            '</div>' +
          '</div>' +
          '<div class="gp-list">' +
            '<table class="gp-table">' +
              '<thead><tr>' +
                '<th style="width:auto;"><button type="button" class="gp-sort" data-gp-sort="name">' + escHtml(t('widget.gearSwap.colItems', 'Candidate Items')) + ' <span class="gp-sort-ind">&#8645;</span></button></th>' +
                '<th style="width:120px;"><button type="button" class="gp-sort" data-gp-sort="category">' + escHtml(t('widget.gearSwap.colCategory', 'Category')) + ' <span class="gp-sort-ind">&#8645;</span></button></th>' +
                '<th style="width:120px; text-align:center;"><button type="button" class="gp-sort" data-gp-sort="temp">' + escHtml(t('widget.gearSwap.colTemp', 'Temperature')) + ' <span class="gp-sort-ind">&#8645;</span></button></th>' +
                '<th style="width:100px; text-align:right;"><button type="button" class="gp-sort" data-gp-sort="weight">' + escHtml(t('widget.gearSwap.colWeight', 'Weight')) + ' <span class="gp-sort-ind">&#8645;</span></button></th>' +
                '<th style="width:110px; text-align:right;"><button type="button" class="gp-sort" data-gp-sort="delta">' + escHtml(t('widget.gearSwap.colDelta', 'Delta')) + ' <span class="gp-sort-ind">&#8645;</span></button></th>' +
              '</tr></thead>' +
              '<tbody data-gp-tbody=""></tbody>' +
            '</table>' +
            '<div class="gp-empty" data-gp-empty="" hidden>' +
              '<div class="gp-empty-msg">' + escHtml(t('widget.gearSwap.noMatches', 'No matches found in your closet.')) + '</div>' +
              '<button type="button" class="gp-btn gp-empty-add" data-gp-add-item=""><span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg></span> ' + escHtml(t('widget.gearSwap.addNewItem', 'Add new gear item')) + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="gp-foot">' +
            '<div class="gp-foot-hint"><span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 4c-5 0-9 3-11 8l-2 5 5-2c5-2 8-6 8-11z"></path><path d="M7 17 4 20"></path><path d="M10 14h4"></path></svg></span> ' + escHtml(t('widget.gearSwap.footHint', '= lightest option \u00B7 \u25BC = lighter \u00B7 \u25B2 = heavier than current')) + '</div>' +
            '<div>' +
              '<button type="button" class="gp-btn cancel" data-gp-cancel="">' + escHtml(t('common.cancel', 'Cancel')) + '</button>' +
              '<button type="button" class="gp-btn primary" data-gp-apply="" disabled><span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"></path></svg></span> ' + escHtml(t('widget.gearSwap.replaceItem', 'Replace Item')) + '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  // ── Drawer stylesheet ────────────────────────────────────────────────────
  function css() {
    return '.gp-swap-overlay { position:absolute; inset:0; z-index:80; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:16px; background:rgba(4,8,18,0.78); border-radius:inherit; overscroll-behavior:contain; } ' +
      '.gp-swap-overlay--modal { position:fixed; inset:0; z-index:9999; border-radius:0; padding:24px; background:rgba(4,8,18,0.85); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); } ' +
      '.gp-swap-overlay[hidden] { display:none; } ' +
      // Scroll lock while a modal drawer is open (see lockScroll): the page
      // behind must not move, or a touch scroll inside the list drags the whole
      // dialog with it and it stops reading as a fixed modal.
      'body.gp-swap-scroll-locked { overflow:hidden !important; overscroll-behavior:none; } ' +
      // The drawer is sized against the VIEWPORT, not against a percentage of an
      // overlay that a mobile browser may have already shrunk for its chrome:
      // it can never grow past the visible area, and dvh follows the toolbar.
      '.gp-swap-drawer { width:min(940px, calc(100vw - 32px)); margin:auto; background:linear-gradient(180deg,#111827 0%,#0b1120 100%); border:1px solid rgba(255,255,255,0.14); border-radius:20px; padding:0; box-shadow:0 32px 80px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.06); max-height:min(92%, calc(100dvh - 48px)); } ' +
      '.gp-swap-overlay .gp-picker { display:flex; flex-direction:column; overflow:hidden; border-radius:20px; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; } ' +
      '.gp-swap-overlay .gp-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:16px 22px; background:linear-gradient(135deg,rgba(6,182,212,0.14),rgba(124,111,240,0.10)); border-bottom:1px solid rgba(255,255,255,0.08); flex-shrink:0; } ' +
      '.gp-swap-overlay .gp-head-left { display:flex; align-items:center; gap:14px; min-width:0; } ' +
      '.gp-swap-overlay .gp-head-ico { width:42px; height:42px; flex-shrink:0; border-radius:12px; background:rgba(6,182,212,0.16); border:1px solid rgba(6,182,212,0.38); display:flex; align-items:center; justify-content:center; font-size:18px; box-shadow:0 0 14px rgba(6,182,212,0.25); color:#22d3ee; } .gp-swap-overlay .gp-head-ico .ul-ico-svg { width:20px; height:20px; } ' +
      '.gp-swap-overlay .gp-title { font-family:var(--font-display,"Sora",sans-serif); font-weight:850; font-size:15px; letter-spacing:0.5px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
     
      '.gp-swap-overlay button { margin-top:0; width:auto; padding:0; font-size:inherit; line-height:normal; } ' +
      '.gp-swap-overlay .gp-close { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:#9aa7bd; width:30px; height:30px; border-radius:8px; cursor:pointer; font-size:13px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s ease; font-family:inherit; } .gp-swap-overlay .gp-close .ul-ico-svg { width:14px; height:14px; } ' +
      '.gp-swap-overlay .gp-close:hover { background:rgba(239,68,68,0.25); border-color:rgba(239,68,68,0.5); color:#ff7675; transform:scale(1.05); } ' +
      '.gp-swap-overlay .gp-body { padding:16px 22px 20px; display:flex; flex-direction:column; gap:14px; overflow-y:auto; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; } ' +
      '.gp-swap-overlay .gp-compare { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:center; gap:14px; } ' +
      '.gp-swap-overlay .gp-cc { background:rgba(255,255,255,0.035); border:1px solid rgba(255,255,255,0.09); border-radius:16px; padding:12px 16px; display:flex; align-items:center; gap:14px; min-width:0; min-height:84px; box-sizing:border-box; overflow:hidden; transition:all 0.2s ease; } ' +
      '.gp-swap-overlay .gp-cc.picked { border:1.5px solid #10b981; background:rgba(16,185,129,0.07); box-shadow:0 0 24px rgba(16,185,129,0.25), inset 0 0 12px rgba(16,185,129,0.06); } ' +
      '.gp-swap-overlay .gp-cc-ico { width:52px; height:52px; flex-shrink:0; border-radius:12px; background:linear-gradient(145deg,rgba(255,255,255,0.08),rgba(255,255,255,0.02)); border:1px solid rgba(255,255,255,0.1); display:flex; align-items:center; justify-content:center; font-size:24px; box-shadow:inset 0 1px 0 rgba(255,255,255,0.08); overflow:hidden; } ' +
      // THE ITEM'S PICTURE FILLS ITS BOX (user report 2026-12-14: "it is not
      // showing the real images or stroke svg of the gear items"). The two
      // compare cards and every candidate row now draw the same visual the pack
      // row draws (`_itemVisual`: photo, then the item's glyph, then the
      // category icon), so an <img> here must fill the box the glyph used.
      '.gp-swap-overlay .gp-cc-ico img, .gp-swap-overlay .gp-cell-item .thumb img { width:100%; height:100%; object-fit:cover; border-radius:inherit; display:block; } ' +
      '.gp-swap-overlay .gp-cc-txt { min-width:0; flex:1; overflow:hidden; } ' +
      '.gp-swap-overlay .gp-cc-lbl { font-size:9px; font-weight:850; letter-spacing:0.9px; text-transform:uppercase; color:var(--text-tertiary,#64748b); margin-bottom:2px; } ' +
      '.gp-swap-overlay .gp-cc-val { font-family:var(--font-display,"Sora",sans-serif); font-size:14.5px; font-weight:850; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--text-primary,#f8fafc); line-height:1.25; } ' +
      '.gp-swap-overlay .gp-cc-val.ph { color:var(--text-tertiary,#64748b); font-weight:500; font-style:italic; font-size:13px; } ' +
      '.gp-swap-overlay .gp-cc-meta { font-size:10.5px; font-weight:700; color:var(--text-secondary,#94a3b8); margin-top:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:6px; } ' +
      '.gp-swap-overlay .gp-delta { align-self:center; justify-self:center; text-align:center; font-family:var(--font-display,"Sora",sans-serif); font-size:12px; font-weight:900; padding:8px 16px; border-radius:99px; white-space:nowrap; line-height:1.2; flex-shrink:0; transition:all 0.2s ease; } ' +
      '.gp-swap-overlay .gp-delta .d-sub { display:block; font-size:8px; font-weight:850; letter-spacing:0.7px; text-transform:uppercase; color:var(--text-tertiary,#64748b); margin-bottom:2px; } ' +
      '.gp-swap-overlay .gp-delta.saved { color:#34d399; background:radial-gradient(circle at center top,rgba(16,185,129,0.2) 0%,rgba(16,185,129,0.06) 100%); border:1.5px solid rgba(16,185,129,0.55); box-shadow:0 0 20px rgba(16,185,129,0.25); } ' +
      '.gp-swap-overlay .gp-delta.heavier { color:#fbbf24; background:radial-gradient(circle at center top,rgba(245,158,11,0.2) 0%,rgba(245,158,11,0.06) 100%); border:1.5px solid rgba(245,158,11,0.55); box-shadow:0 0 20px rgba(245,158,11,0.25); } ' +
      '.gp-swap-overlay .gp-delta.neutral { color:var(--text-tertiary,#64748b); background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); } ' +
      '.gp-swap-overlay .gp-search-panel { display:flex; flex-direction:column; gap:10px; padding:12px; background:rgba(255,255,255,0.025); border:1px solid rgba(255,255,255,0.08); border-radius:14px; } ' +
      '.gp-swap-overlay .gp-search-row { display:flex; gap:10px; align-items:center; flex-wrap:wrap; } ' +
      '.gp-swap-overlay .gp-search-wrap { flex:1 1 260px; min-width:0; position:relative; } ' +
      '.gp-swap-overlay .gp-search-ico { position:absolute; left:14px; top:50%; transform:translateY(-50%); font-size:14px; pointer-events:none; opacity:0.75; display:inline-flex; align-items:center; } .gp-swap-overlay .gp-search-ico .ul-ico-svg { width:14px; height:14px; } ' +
      '.gp-swap-overlay .gp-search-input { width:100%; height:42px; box-sizing:border-box; padding:0 88px 0 38px; margin:0; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.12); border-radius:12px; color:var(--text-primary,#f8fafc); font-family:inherit; font-size:12.5px; outline:none; transition:border-color 0.15s ease, box-shadow 0.15s ease; } ' +
      '.gp-swap-overlay .gp-search-input::placeholder { color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-search-input:focus { border-color:#06b6d4; box-shadow:0 0 0 3px rgba(6,182,212,0.22); background:rgba(255,255,255,0.06); } ' +
      '.gp-swap-overlay .gp-clear { position:absolute; right:10px; top:50%; transform:translateY(-50%); background:rgba(255,255,255,0.08); border:none; color:var(--text-secondary,#cbd5e1); cursor:pointer; font-size:10px; font-weight:800; padding:4px 10px; border-radius:6px; font-family:inherit; } ' +
      '.gp-swap-overlay .gp-clear:hover { color:#fff; background:rgba(255,255,255,0.18); } ' +
      '.gp-swap-overlay .gp-search-filters { display:flex; flex-wrap:wrap; gap:8px; align-items:center; } ' +
      '.gp-swap-overlay .gp-search-filters .gp-chip { flex:0 0 auto; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-chip { font-size:10.5px; font-weight:750; padding:6px 14px; border-radius:100px; cursor:pointer; border:1px solid rgba(255,255,255,0.1); background:rgba(255,255,255,0.04); color:var(--text-secondary,#94a3b8); font-family:inherit; transition:all 0.14s ease; display:inline-flex; align-items:center; gap:6px; } .gp-swap-overlay .gp-chip .ul-ico-svg, .gp-swap-overlay .gp-clear .ul-ico-svg, .gp-swap-overlay .gp-btn .ul-ico-svg, .gp-swap-overlay .gp-foot-hint .ul-ico-svg { width:1em; height:1em; vertical-align:-0.125em; } .gp-swap-overlay .gp-btn { display:inline-flex; align-items:center; gap:6px; } .gp-swap-overlay .gp-clear { display:inline-flex; align-items:center; gap:4px; } .gp-swap-overlay .gp-foot-hint { display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; } ' +
      '.gp-swap-overlay .gp-chip:hover { border-color:rgba(255,255,255,0.25); color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-chip.on { background:rgba(6,182,212,0.14); border-color:#06b6d4; color:#22d3ee; box-shadow:0 0 12px rgba(6,182,212,0.25); } ' +
      '.gp-swap-overlay .gp-list { max-height:260px; overflow-y:auto; overflow-x:auto; overscroll-behavior:contain; border:1px solid rgba(255,255,255,0.08); border-radius:14px; background:rgba(8,12,20,0.55); } ' +
      '.gp-swap-overlay .gp-table { width:100%; border-collapse:collapse; } ' +
      '.gp-swap-overlay .gp-table thead th { position:sticky; top:0; z-index:2; background:#111827; text-align:left; font-size:9px; font-weight:850; letter-spacing:0.8px; text-transform:uppercase; color:var(--text-tertiary,#64748b); padding:7px 10px; border-bottom:1px solid rgba(255,255,255,0.08); white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-table thead th .gp-sort { background:none; border:none; color:inherit; font:inherit; letter-spacing:inherit; cursor:pointer; padding:0; text-transform:inherit; font-weight:inherit; display:inline-flex; align-items:center; gap:4px; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-table thead th .gp-sort:hover { color:var(--text-secondary,#94a3b8); } ' +
      '.gp-swap-overlay .gp-sort-ind { opacity:0.55; font-size:8.5px; flex:0 0 auto; } ' +
      '.gp-swap-overlay .gp-row { cursor:pointer; transition:background 0.12s ease; } ' +
      '.gp-swap-overlay .gp-row:hover { background:rgba(6,182,212,0.08); } ' +
      '.gp-swap-overlay .gp-row.picked { background:rgba(16,185,129,0.12); box-shadow:inset 3px 0 0 var(--success,#10b981); } ' +
      '.gp-swap-overlay .gp-row.dim { opacity:0.45; } ' +
      '.gp-swap-overlay .gp-row td { padding:5px 14px; border-bottom:1px solid rgba(255,255,255,0.045); vertical-align:middle; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-row:last-child td { border-bottom:none; } ' +
      '.gp-swap-overlay .gp-cell-item { display:flex; align-items:center; gap:10px; min-width:0; } ' +
      '.gp-swap-overlay .gp-cell-item .thumb { width:28px; height:28px; flex-shrink:0; border-radius:8px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); display:flex; align-items:center; justify-content:center; font-size:14px; } ' +
      '.gp-swap-overlay .gp-cell-item .nm { min-width:0; } ' +
      '.gp-swap-overlay .gp-cell-item .brand { font-size:9px; color:var(--text-tertiary,#64748b); font-weight:600; text-transform:uppercase; letter-spacing:0.4px; display:block; } ' +
      '.gp-swap-overlay .gp-cell-item .name { font-size:12px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:6px; color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-micro { font-size:8px; font-weight:850; letter-spacing:0.4px; padding:2px 7px; border-radius:5px; flex-shrink:0; } ' +
      '.gp-swap-overlay .gp-micro.packed { background:rgba(6,182,212,0.14); color:#06b6d4; border:1px solid rgba(6,182,212,0.3); } ' +
      '.gp-swap-overlay .gp-micro.best { background:rgba(16,185,129,0.16); color:#34d399; border:1px solid rgba(16,185,129,0.5); } ' +
      '.gp-swap-overlay .gp-cell-cat { font-size:11px; font-weight:650; color:var(--text-secondary,#94a3b8); text-transform:capitalize; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-temp { text-align:center; } ' +
      '.gp-swap-overlay .gp-temp { font-size:9.5px; font-weight:800; padding:3px 9px; border-radius:99px; white-space:nowrap; display:inline-block; } ' +
      '.gp-swap-overlay .gp-temp-warn { font-size:8.5px; font-weight:800; color:#fca5a5; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); padding:2px 6px; border-radius:4px; margin-left:4px; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-wt { text-align:right; font-family:var(--font-display,"Sora",sans-serif); font-size:12px; font-weight:800; color:var(--text-primary,#f8fafc); white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-wt .feather { margin-right:3px; font-size:11px; color:#34d399; } ' +
      '.gp-swap-overlay .gp-cell-delta { text-align:right; font-family:var(--font-display,"Sora",sans-serif); font-size:12px; font-weight:850; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-delta.saved { color:#34d399; } ' +
      '.gp-swap-overlay .gp-cell-delta.heavier { color:#fbbf24; } ' +
      '.gp-swap-overlay .gp-cell-delta.neutral { color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-cell-delta .d-arrow { font-size:10px; } ' +
      '.gp-swap-overlay .gp-list .gp-empty { padding:26px 18px; text-align:center; font-size:12px; color:var(--text-tertiary,#64748b); display:flex; flex-direction:column; align-items:center; gap:10px; } ' +
      '.gp-swap-overlay .gp-list .gp-empty .gp-empty-add { padding:9px 18px; border-radius:9px; font-size:11px; background:rgba(6,182,212,0.15); border:1px solid rgba(6,182,212,0.45); color:#06b6d4; font-weight:800; } ' +
      '.gp-swap-overlay .gp-list .gp-empty .gp-empty-add:hover { background:rgba(6,182,212,0.25); } ' +
      '.gp-swap-overlay .gp-foot { display:flex; align-items:center; justify-content:space-between; gap:14px; flex-shrink:0; padding-top:6px; } ' +
      '.gp-swap-overlay .gp-foot > div:last-child { display:flex; align-items:center; gap:10px; } ' +
      '.gp-swap-overlay .gp-foot-hint { font-size:10.5px; font-weight:600; color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-btn { padding:10px 20px; border-radius:11px; font-family:inherit; font-size:11.5px; font-weight:850; letter-spacing:0.4px; cursor:pointer; border:1px solid transparent; transition:all 0.15s ease; text-transform:uppercase; } ' +
      '.gp-swap-overlay .gp-btn.cancel { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.12); color:var(--text-secondary,#94a3b8); } ' +
      '.gp-swap-overlay .gp-btn.cancel:hover { background:rgba(255,255,255,0.12); color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-btn.primary { background:linear-gradient(135deg,#10b981,#059669); border-color:rgba(16,185,129,0.6); color:#fff; box-shadow:0 0 20px rgba(16,185,129,0.35); } ' +
      '.gp-swap-overlay .gp-btn.primary:hover { transform:translateY(-1px); box-shadow:0 0 26px rgba(16,185,129,0.5); } ' +
      '.gp-swap-overlay .gp-btn.primary:disabled { opacity:0.4; cursor:not-allowed; transform:none; box-shadow:none; } ' +
      // ── Search + pills read as ONE control ─────────────────────────────
      // The chips were a second, free-floating row under the field (user
      // report 2026-11-29: "the pills should be more integrated with the
      // search"). They now sit at the field's right edge as one segmented
      // group — same 42px height and 12px radius as the input — so the panel
      // reads as a single search bar that also carries its two switches.
      // Only a genuinely narrow dialog wraps them onto their own line, where
      // they share the full width instead of shrinking into unreadable pills.
      '.gp-swap-overlay .gp-search-row { flex-wrap:nowrap; gap:8px; align-items:center; } ' +
      '.gp-swap-overlay .gp-search-wrap { flex:1 1 auto; min-width:0; } ' +
      '.gp-swap-overlay .gp-search-filters { margin-left:0; flex:0 0 auto; flex-wrap:nowrap; gap:0; border:1px solid rgba(255,255,255,0.12); border-radius:12px; overflow:hidden; background:rgba(255,255,255,0.03); } ' +
      '.gp-swap-overlay .gp-chip { height:42px; margin:0; border:0; border-radius:0; background:transparent; padding:0 14px; font-size:10.5px; justify-content:center; } ' +
      '.gp-swap-overlay .gp-chip + .gp-chip { border-left:1px solid rgba(255,255,255,0.1); } ' +
      '.gp-swap-overlay .gp-chip:hover { background:rgba(255,255,255,0.07); color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-chip.on { background:rgba(6,182,212,0.16); color:#22d3ee; box-shadow:inset 0 0 0 1px rgba(6,182,212,0.4); } ' +
      '.gp-swap-overlay .gp-chip-lbl { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } ' +
      '@media (max-width:560px) { .gp-swap-overlay .gp-search-row { flex-wrap:wrap; } .gp-swap-overlay .gp-search-filters { flex:1 1 100%; } .gp-swap-overlay .gp-chip { flex:1 1 auto; } } ' +
      '.gp-swap-overlay .gp-chip:focus-visible { outline:2px solid #06b6d4; outline-offset:-2px; } ';
  }

  /** Hold the page still while a modal drawer is open.
   *
   *  A dialog that is `position:fixed` is only fixed relative to the viewport —
   *  the page BEHIND it still scrolls, and on touch a drag inside the dialog
   *  chains to that scroll (the visible symptom is the dialog drifting under
   *  the finger). Both openers are modal, so both lock on open and release on
   *  close; the lock is a body class, never an inline style, so nothing has to
   *  remember (and restore) the previous value. Idempotent and safe to call
   *  from either surface. */
  function lockScroll(on) {
    if (typeof document === 'undefined' || !document.body || !document.body.classList) return false;
    try { document.body.classList.toggle('gp-swap-scroll-locked', !!on); } catch (_) { return false; }
    return true;
  }

  if (typeof window !== 'undefined') {
    window.GearSwapDialog = {
      css: css,
      shell: shell,
      lockScroll: lockScroll
    };
  }
})();
