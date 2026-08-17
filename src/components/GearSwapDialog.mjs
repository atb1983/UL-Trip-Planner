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
  //                / `gp-head` / `gp-compare` / `gp-search` / `gp-chips` /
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
    var chipsRow = o.chips !== false
      ? '<div class="gp-chips">' +
          '<button type="button" class="gp-chip on" data-gp-chip-sub="">&#127919; Same subcategory</button>' +
          '<button type="button" class="gp-chip on" data-gp-chip-cat="">&#128230; Same category</button>' +
          '<button type="button" class="gp-chip" data-gp-chip-packed="">&#128270; Show already-packed</button>' +
        '</div>'
      : '';
    return '<div class="gp-swap-overlay" hidden>' +
      '<div class="gp-swap-drawer gp-picker" role="dialog" aria-modal="true" aria-label="Swap item alternative">' +
        '<div class="gp-head">' +
          '<div class="gp-head-left">' +
            '<span class="gp-head-ico">&#128260;</span>' +
            '<div>' +
              '<div class="gp-title">Swap Gear Item</div>' +
              '<div class="gp-title-sub">' +
                '<span class="gp-pill" data-gp-mode-pill="">GEAR PICKER &#183; ACTIVE LAYER</span>' +
                '<span class="gp-pill ghost" data-gp-context-pill="">SAME CATEGORY</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="gp-close" data-gp-swap-close="" aria-label="Close">&#10005;</button>' +
        '</div>' +
        '<div class="gp-body">' +
          '<div class="gp-compare">' +
            '<div class="gp-cc">' +
              '<span class="gp-cc-ico" data-gp-cur-ico="">&#129518;</span>' +
              '<div class="gp-cc-txt">' +
                '<div class="gp-cc-lbl">Current Item</div>' +
                '<div class="gp-cc-val" data-gp-cur-val="">&mdash;</div>' +
                '<div class="gp-cc-meta" data-gp-cur-meta=""></div>' +
              '</div>' +
            '</div>' +
            '<div class="gp-delta neutral" data-gp-delta-badge=""><span class="d-sub">Delta</span><span data-gp-delta-val="">&mdash;</span></div>' +
            '<div class="gp-cc" data-gp-sel-card="">' +
              '<span class="gp-cc-ico" data-gp-sel-ico="">&#129300;</span>' +
              '<div class="gp-cc-txt">' +
                '<div class="gp-cc-lbl">Selected Alternative</div>' +
                '<div class="gp-cc-val ph" data-gp-sel-val="">&mdash;</div>' +
                '<div class="gp-cc-meta" data-gp-sel-meta="">Pick an item below&#8230;</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="gp-search">' +
            '<div class="gp-search-wrap">' +
              '<span class="gp-search-ico">&#128269;</span>' +
              '<input type="text" class="gp-search-input" data-gp-search="" placeholder="Search gear closet by name, brand, or tag\u2026" autocomplete="off" aria-label="Search your gear closet" />' +
              '<button type="button" class="gp-clear" data-gp-clear="" hidden>&#10005; Clear</button>' +
            '</div>' +
            '<button type="button" class="gp-magic" data-gp-magic="" title="Auto-select lightest item" aria-label="Auto-select lightest item">&#129686; Auto-Pick Lightest</button>' +
          '</div>' +
          chipsRow +
          '<div class="gp-list">' +
            '<table class="gp-table">' +
              '<thead><tr>' +
                '<th style="width:auto;"><button type="button" class="gp-sort" data-gp-sort="name">Candidate Items <span class="gp-sort-ind">&#8645;</span></button></th>' +
                '<th style="width:110px;"><button type="button" class="gp-sort" data-gp-sort="category">Category <span class="gp-sort-ind">&#8645;</span></button></th>' +
                '<th style="width:110px; text-align:center;">Temperature</th>' +
                '<th style="width:96px; text-align:right;"><button type="button" class="gp-sort" data-gp-sort="weight">Weight <span class="gp-sort-ind">&#8645;</span></button></th>' +
                '<th style="width:104px; text-align:right;"><button type="button" class="gp-sort" data-gp-sort="delta">Delta <span class="gp-sort-ind">&#8645;</span></button></th>' +
              '</tr></thead>' +
              '<tbody data-gp-tbody=""></tbody>' +
            '</table>' +
            '<div class="gp-empty" data-gp-empty="" hidden>' +
              '<div class="gp-empty-msg">No matches found in your closet.</div>' +
              '<button type="button" class="gp-btn gp-empty-add" data-gp-add-item="">&#10133; Add item</button>' +
            '</div>' +
          '</div>' +
          '<div class="gp-foot">' +
            '<div class="gp-foot-hint">\uD83E\uDEB6 = lightest option \u00B7 \u25BC = lighter \u00B7 \u25B2 = heavier than current</div>' +
            '<div>' +
              '<button type="button" class="gp-btn cancel" data-gp-cancel="">Cancel</button>' +
              '<button type="button" class="gp-btn primary" data-gp-apply="" disabled>&#9889; Replace Item</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  // ── Drawer stylesheet ────────────────────────────────────────────────────
  function css() {
    return '.gp-swap-overlay { position:absolute; inset:0; z-index:80; display:flex; align-items:flex-start; justify-content:center; overflow-y:auto; padding:16px; background:rgba(4,8,18,0.75); border-radius:inherit; } ' +
      '.gp-swap-overlay--modal { position:fixed; inset:0; z-index:9999; border-radius:0; padding:24px; background:rgba(4,8,18,0.82); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); } ' +
      '.gp-swap-overlay[hidden] { display:none; } ' +
      '.gp-swap-drawer { width:min(920px, 100%); margin:auto; background:linear-gradient(160deg,#111827 0%,#0b1120 100%); border:1px solid rgba(255,255,255,0.14); border-radius:18px; padding:0; box-shadow:0 28px 70px rgba(0,0,0,0.85), 0 0 0 1px rgba(255,255,255,0.06); max-height:92%; } ' +
      '.gp-swap-overlay .gp-picker { display:flex; flex-direction:column; overflow:hidden; border-radius:18px; } ' +
      '.gp-swap-overlay .gp-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:14px 20px; background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(155,89,182,0.08)); border-bottom:1px solid rgba(255,255,255,0.08); flex-shrink:0; } ' +
      '.gp-swap-overlay .gp-head-left { display:flex; align-items:center; gap:12px; min-width:0; } ' +
      '.gp-swap-overlay .gp-head-ico { width:38px; height:38px; flex-shrink:0; border-radius:10px; background:rgba(6,182,212,0.16); border:1px solid rgba(6,182,212,0.35); display:flex; align-items:center; justify-content:center; font-size:17px; } ' +
      '.gp-swap-overlay .gp-title { font-family:Outfit,sans-serif; font-weight:850; font-size:14px; letter-spacing:0.5px; text-transform:uppercase; color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-title-sub { display:flex; align-items:center; gap:6px; margin-top:3px; flex-wrap:wrap; } ' +
      '.gp-swap-overlay .gp-pill { background:linear-gradient(135deg,#06b6d4,#7c6ff0); color:#fff; font-size:8.5px; font-weight:900; letter-spacing:1px; padding:2px 8px; border-radius:100px; text-transform:uppercase; box-shadow:0 0 10px rgba(6,182,212,0.3); } ' +
      '.gp-swap-overlay .gp-pill.ghost { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); color:var(--text-secondary,#94a3b8); box-shadow:none; } ' +
      '.gp-swap-overlay button { margin-top:0; width:auto; padding:0; font-size:inherit; line-height:normal; } ' +
      '.gp-swap-overlay .gp-close { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.1); color:#9aa7bd; width:28px; height:28px; border-radius:8px; cursor:pointer; font-size:12px; display:flex; align-items:center; justify-content:center; flex-shrink:0; transition:all 0.15s; font-family:inherit; } ' +
      '.gp-swap-overlay .gp-close:hover { background:rgba(231,76,60,0.2); border-color:rgba(231,76,60,0.4); color:#ff7675; } ' +
      '.gp-swap-overlay .gp-body { padding:14px 18px 18px; display:flex; flex-direction:column; gap:12px; overflow-y:auto; } ' +
      '.gp-swap-overlay .gp-compare { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:stretch; gap:12px; } ' +
      '.gp-swap-overlay .gp-cc { background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.09); border-radius:14px; padding:10px 14px; display:flex; align-items:center; gap:12px; min-width:0; overflow:hidden; transition:all 0.2s ease; } ' +
      '.gp-swap-overlay .gp-cc.picked { border-color:rgba(16,185,129,0.7); background:rgba(16,185,129,0.06); box-shadow:0 0 0 1px rgba(16,185,129,0.3), 0 0 20px rgba(16,185,129,0.18); } ' +
      '.gp-swap-overlay .gp-cc-ico { width:40px; height:40px; flex-shrink:0; border-radius:10px; background:linear-gradient(145deg,rgba(255,255,255,0.08),rgba(255,255,255,0.02)); border:1px solid rgba(255,255,255,0.1); display:flex; align-items:center; justify-content:center; font-size:18px; } ' +
      '.gp-swap-overlay .gp-cc-txt { min-width:0; flex:1; overflow:hidden; } ' +
      '.gp-swap-overlay .gp-cc-lbl { font-size:8.5px; font-weight:800; letter-spacing:0.8px; text-transform:uppercase; color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-cc-val { font-family:Outfit,sans-serif; font-size:13px; font-weight:800; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-top:2px; color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-cc-val.ph { color:var(--text-tertiary,#64748b); font-weight:500; font-style:italic; } ' +
      '.gp-swap-overlay .gp-cc-meta { font-size:9.5px; color:var(--text-secondary,#94a3b8); margin-top:3px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:6px; } ' +
      '.gp-swap-overlay .gp-delta { align-self:center; justify-self:center; text-align:center; font-family:Outfit,ui-monospace,monospace; font-size:11px; font-weight:850; padding:6px 12px; border-radius:99px; white-space:nowrap; line-height:1.2; flex-shrink:0; } ' +
      '.gp-swap-overlay .gp-delta .d-sub { display:block; font-size:7.5px; font-weight:800; letter-spacing:0.6px; text-transform:uppercase; color:var(--text-tertiary,#64748b); margin-bottom:2px; } ' +
      '.gp-swap-overlay .gp-delta.saved { color:#34d399; background:rgba(16,185,129,0.15); border:1px solid rgba(16,185,129,0.45); box-shadow:0 0 14px rgba(16,185,129,0.2); } ' +
      '.gp-swap-overlay .gp-delta.heavier { color:#fbbf24; background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.45); box-shadow:0 0 14px rgba(245,158,11,0.2); } ' +
      '.gp-swap-overlay .gp-delta.neutral { color:var(--text-tertiary,#64748b); background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); } ' +
      '.gp-swap-overlay .gp-search { display:flex; gap:8px; align-items:center; } ' +
      '.gp-swap-overlay .gp-search-wrap { flex:1; position:relative; } ' +
      '.gp-swap-overlay .gp-search-ico { position:absolute; left:12px; top:50%; transform:translateY(-50%); font-size:13px; pointer-events:none; opacity:0.75; } ' +
      '.gp-swap-overlay .gp-search-input { width:100%; height:40px; box-sizing:border-box; padding:0 84px 0 36px; margin:0; background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.12); border-radius:10px; color:var(--text-primary,#f8fafc); font-family:inherit; font-size:12px; outline:none; transition:border-color 0.15s ease, box-shadow 0.15s ease; } ' +
      '.gp-swap-overlay .gp-search-input::placeholder { color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-search-input:focus { border-color:#06b6d4; box-shadow:0 0 0 3px rgba(6,182,212,0.2); } ' +
      '.gp-swap-overlay .gp-clear { position:absolute; right:10px; top:50%; transform:translateY(-50%); background:rgba(255,255,255,0.07); border:none; color:var(--text-tertiary,#64748b); cursor:pointer; font-size:10px; font-weight:800; padding:4px 9px; border-radius:6px; font-family:inherit; } ' +
      '.gp-swap-overlay .gp-clear:hover { color:var(--text-primary,#f8fafc); background:rgba(255,255,255,0.15); } ' +
      '.gp-swap-overlay .gp-magic { height:40px; padding:0 14px; flex-shrink:0; border-radius:10px; font-size:11px; font-weight:800; cursor:pointer; border:1px solid rgba(245,158,11,0.4); background:rgba(245,158,11,0.14); color:#fbbf24; display:flex; align-items:center; gap:6px; transition:all 0.15s; font-family:inherit; } ' +
      '.gp-swap-overlay .gp-magic:hover { background:rgba(245,158,11,0.25); border-color:#fbbf24; transform:translateY(-1px); box-shadow:0 0 14px rgba(245,158,11,0.25); } ' +
      '.gp-swap-overlay .gp-chips { display:flex; flex-wrap:nowrap; gap:6px; overflow-x:auto; scrollbar-width:thin; padding-bottom:2px; } ' +
      '.gp-swap-overlay .gp-chips .gp-chip { flex:1 1 auto; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-chip { font-size:10px; font-weight:750; padding:5px 12px; border-radius:100px; cursor:pointer; border:1px solid rgba(255,255,255,0.1); background:rgba(255,255,255,0.04); color:var(--text-secondary,#94a3b8); font-family:inherit; transition:all 0.13s; } ' +
      '.gp-swap-overlay .gp-chip:hover { border-color:rgba(255,255,255,0.25); color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-chip.on { background:rgba(6,182,212,0.14); border-color:rgba(6,182,212,0.5); color:#06b6d4; } ' +
      '.gp-swap-overlay .gp-list { max-height:240px; overflow-y:auto; overflow-x:auto; border:1px solid rgba(255,255,255,0.08); border-radius:12px; background:rgba(8,12,20,0.45); } ' +
      '.gp-swap-overlay .gp-table { width:100%; border-collapse:collapse; } ' +
      '.gp-swap-overlay .gp-table thead th { position:sticky; top:0; z-index:2; background:#131a2b; text-align:left; font-size:8.5px; font-weight:800; letter-spacing:0.7px; text-transform:uppercase; color:var(--text-tertiary,#64748b); padding:9px 12px; border-bottom:1px solid rgba(255,255,255,0.08); } ' +
      '.gp-swap-overlay .gp-table thead th .gp-sort { background:none; border:none; color:inherit; font:inherit; letter-spacing:inherit; cursor:pointer; padding:0; text-transform:inherit; font-weight:inherit; } ' +
      '.gp-swap-overlay .gp-table thead th .gp-sort:hover { color:var(--text-secondary,#94a3b8); } ' +
      '.gp-swap-overlay .gp-sort-ind { opacity:0.55; font-size:8px; } ' +
      '.gp-swap-overlay .gp-row { cursor:pointer; transition:background 0.12s ease; } ' +
      '.gp-swap-overlay .gp-row:hover { background:rgba(6,182,212,0.07); } ' +
      '.gp-swap-overlay .gp-row.picked { background:rgba(16,185,129,0.12); box-shadow:inset 3px 0 0 var(--success,#10b981); } ' +
      '.gp-swap-overlay .gp-row.dim { opacity:0.45; } ' +
      '.gp-swap-overlay .gp-row td { padding:8px 12px; border-bottom:1px solid rgba(255,255,255,0.045); vertical-align:middle; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-row:last-child td { border-bottom:none; } ' +
      '.gp-swap-overlay .gp-cell-item { display:flex; align-items:center; gap:10px; min-width:0; } ' +
      '.gp-swap-overlay .gp-cell-item .thumb { width:30px; height:30px; flex-shrink:0; border-radius:8px; background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.08); display:flex; align-items:center; justify-content:center; font-size:14px; } ' +
      '.gp-swap-overlay .gp-cell-item .nm { min-width:0; } ' +
      '.gp-swap-overlay .gp-cell-item .brand { font-size:8.5px; color:var(--text-tertiary,#64748b); font-weight:600; display:block; } ' +
      '.gp-swap-overlay .gp-cell-item .name { font-size:12px; font-weight:650; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:6px; color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-micro { font-size:7.5px; font-weight:800; letter-spacing:0.3px; padding:2px 6px; border-radius:4px; flex-shrink:0; } ' +
      '.gp-swap-overlay .gp-micro.packed { background:rgba(6,182,212,0.14); color:#06b6d4; border:1px solid rgba(6,182,212,0.3); } ' +
      '.gp-swap-overlay .gp-micro.best { background:rgba(16,185,129,0.15); color:#34d399; border:1px solid rgba(16,185,129,0.45); } ' +
      '.gp-swap-overlay .gp-cell-cat { font-size:10.5px; color:var(--text-secondary,#94a3b8); text-transform:capitalize; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-temp { text-align:center; } ' +
      '.gp-swap-overlay .gp-temp { font-size:9px; font-weight:800; padding:2px 8px; border-radius:99px; white-space:nowrap; display:inline-block; } ' +
      '.gp-swap-overlay .gp-temp-warn { font-size:8px; font-weight:800; color:#fca5a5; background:rgba(239,68,68,0.15); border:1px solid rgba(239,68,68,0.3); padding:2px 5px; border-radius:4px; margin-left:4px; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-wt { text-align:right; font-family:Outfit,ui-monospace,monospace; font-size:11px; font-weight:750; color:var(--text-primary,#f8fafc); white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-wt .feather { margin-right:3px; font-size:10px; color:#34d399; } ' +
      '.gp-swap-overlay .gp-cell-delta { text-align:right; font-family:Outfit,ui-monospace,monospace; font-size:11px; font-weight:800; white-space:nowrap; } ' +
      '.gp-swap-overlay .gp-cell-delta.saved { color:#34d399; } ' +
      '.gp-swap-overlay .gp-cell-delta.heavier { color:#fbbf24; } ' +
      '.gp-swap-overlay .gp-cell-delta.neutral { color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-cell-delta .d-arrow { font-size:9px; } ' +
      '.gp-swap-overlay .gp-list .gp-empty { padding:24px 16px; text-align:center; font-size:11.5px; color:var(--text-tertiary,#64748b); display:flex; flex-direction:column; align-items:center; gap:10px; } ' +
      '.gp-swap-overlay .gp-list .gp-empty .gp-empty-add { padding:8px 16px; border-radius:8px; font-size:10.5px; background:rgba(6,182,212,0.15); border:1px solid rgba(6,182,212,0.45); color:#06b6d4; font-weight:800; } ' +
      '.gp-swap-overlay .gp-list .gp-empty .gp-empty-add:hover { background:rgba(6,182,212,0.25); } ' +
      '.gp-swap-overlay .gp-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-shrink:0; padding-top:4px; } ' +
      '.gp-swap-overlay .gp-foot > div:last-child { display:flex; align-items:center; gap:10px; } ' +
      '.gp-swap-overlay .gp-foot-hint { font-size:10px; color:var(--text-tertiary,#64748b); } ' +
      '.gp-swap-overlay .gp-btn { padding:9px 18px; border-radius:10px; font-family:inherit; font-size:11px; font-weight:850; letter-spacing:0.4px; cursor:pointer; border:1px solid transparent; transition:all 0.15s ease; text-transform:uppercase; } ' +
      '.gp-swap-overlay .gp-btn.cancel { background:rgba(255,255,255,0.06); border-color:rgba(255,255,255,0.12); color:var(--text-secondary,#94a3b8); } ' +
      '.gp-swap-overlay .gp-btn.cancel:hover { background:rgba(255,255,255,0.12); color:var(--text-primary,#f8fafc); } ' +
      '.gp-swap-overlay .gp-btn.primary { background:linear-gradient(135deg,#10b981,#059669); border-color:rgba(16,185,129,0.5); color:#fff; box-shadow:0 0 18px rgba(16,185,129,0.3); } ' +
      '.gp-swap-overlay .gp-btn.primary:hover { transform:translateY(-1px); box-shadow:0 0 24px rgba(16,185,129,0.45); } ' +
      '.gp-swap-overlay .gp-btn.primary:disabled { opacity:0.4; cursor:not-allowed; transform:none; box-shadow:none; } ';
  }

  if (typeof window !== 'undefined') {
    window.GearSwapDialog = {
      css: css,
      shell: shell
    };
  }
})();
