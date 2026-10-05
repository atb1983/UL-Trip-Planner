/**
 * GearPackRender.mjs — Gear Pack pure HTML builders.
 * =============================================================================
 * Extracted from GearPackWidget.mjs (decomposition). Pure markup builders that
 * take data and return HTML strings (pack summary, drift review, item rows,
 * quick-add bar). No window writes, no widget module state — all shared
 * helpers come from GearPackCore.mjs.
 */

'use strict';

import { _gearMode, _gk, _catColor, _catIcon, _catKey, _catLabel, _catOfItem, _catOrder, _countsAs, _rowCountsAs, _detailPopover, _esc, _fmtWt, _getOwnedClosetItems, _getWeightOverrides, _getWornState, _isCarryItem, _isCategoryAllowed, _itemTempKeys, _itemVisual, _layer, _mustReason, _normGearName, _recChecklistName, _rowSub, _safeUrl, _strategyModeDelta, _subCaption, _tagChips, _tax, _tempRangeLabel, _thumb, _typicalWeight, _wtType, _checklistKeyFor, _packedKeyHas, _packedKeySet, gearPackCheckClosetDrift, gearRowWeight, gearResolvedWeight } from '/js/widgets/GearPackCore.mjs';
// The collapsible-card switch has ONE owner. This card's ▾ is the same
// `.br-card-toggle` the Briefing and Active Trip cards use — same markup, same
// wiring, same CSS rule — not a third pattern.
import { cardToggleButtonHtml } from '/js/card-toggle.mjs';
import { resolveText } from '/js/i18n-bridge.mjs';

// The engine's two tier words. The render is the THIRD surface that held its
// own 'must' / 'auto' comparisons, and it is where they were user-visible: the
// tag column printed the literal words MUST and AUTO. It now asks the engine
// like the pack and the widget do.
// ✨ is the app's RECOMMENDED symbol (the same one the achievements and
// celestial rules already use). It is deliberately the glyph ALONE: the word
// moves to the tooltip and the accessible name, because a chip on every
// recommended row was four characters of repeated shouting and the tier was
// already carried by the yellow rec tint beside it.
//
// U+2728 is outside audit:emoji-presentation's text-default set (all 26xx /
// 1Fxxx), so unlike e.g. 🌡 it needs no variation selector and no
// .emoji-selector class - which is why the rest of the app writes it bare.
//
// One builder for all three call sites. They had drifted into three
// hand-written copies of the same chip, which is how the ghost row ended up
// with a different tooltip from the plain one.
/**
 * The Counts-As pill's vocabulary — ONE list, asked by both render sites.
 *
 * The pill states what an item COUNTS AS in this pack (Carry 🎒 · Worn 👕 ·
 * Consumable 🍵), and it is a class, not a past event: the shipped label read
 * "Consumed" while its own tooltip read "Counts As: Consumable", so one control
 * stated two different things about the same row (user report: "instead of
 * consumed, it should say consumible"). The two render sites — the pack list row
 * and the Pack Summary dock — each carried their own hand-written copy of the
 * three-way vocabulary, which is how they drifted (one said "Carried in pack",
 * the other "Carry"), so the wording now lives here once.
 *
 * The STORED value is untouched: the cycle writes `weightType`
 * (carry / worn / consumable), so this is a label change with no migration.
 * The weight-breakdown metric ("In Bag / Worn / Consumed / Total") is a
 * different statement — an aggregate BUCKET of weight, not an item's class —
 * and deliberately keeps its own word.
 */
export function countsAsPill(countsAs) {
  var type = (countsAs === 'worn' || countsAs === 'consumable') ? countsAs : 'carry';
  if (type === 'worn') {
    return { cls: ' is-worn', label: '&#128085; Worn', word: 'Worn' };
  }
  if (type === 'consumable') {
    return { cls: ' gp-worn-toggle--cons', label: '&#127861; Consumable', word: 'Consumable' };
  }
  return { cls: ' gp-worn-toggle--carry', label: '&#127890; Carry', word: 'Carried in pack' };
}

function _recBadge(reason) {
  var label = resolveText('widget.gearPack.badge.recommended', 'Recommended');
  var tip = reason ? (label + ' \u00b7 ' + reason) : label;
  return '<span class="gp-badge gp-badge-rec gp-badge-ico" role="img" aria-label="' + _esc(tip) +
    '" title="' + _esc(tip) + '">\u2728</span>';
}

/**
 * The badges a PACKED row carries — ONE owner, two surfaces.
 *
 * The pack row and the Packed Items Summary are the same list twice, and they
 * used to carry the same RULE written down twice. The Summary kept only half of
 * it: it printed the purple NOT-IN-CLOSET badge and dropped the yellow tier
 * badge entirely, so a ghost the engine had recommended read "NOT IN CLOSET"
 * with no recommendation on it (user report: "here it is missing the
 * recommended badge"). Two copies of a rule means the summary can only ever be
 * a stale half of the row.
 *
 * `cls` is the row TINT and belongs to the pack row; the summary paints no tint,
 * so it reads `html` and ignores the rest. That asymmetry is deliberate — the
 * alternative is a second argument that means "ignore this bit".
 *
 * @param {object} g — the merged row (`_ghost`, `_must`, `_badge`).
 * @returns {{html: string, cls: string}}
 */
function _packedRowBadges(g) {
  var row = g || {};
  // The ghost reason is resolved ONLY for a ghost row. The first version resolved
  // it for EVERY row, which meant the summary called the resolver once per item
  // \u2014 and a sandbox without the i18n module (the weight card's own suite loads
  // none) threw before the modal could mount at all. A row with no badge must not
  // be able to fail because a string it never prints could not be translated.
  // `try` because the same module is loaded bare by several harnesses.
  var ghostReason = 'Packed as a placeholder. Add it to the closet to make it real.';
  if (row._ghost) {
    try {
      ghostReason = resolveText('widget.gearPack.badge.recGhost', ghostReason) || ghostReason;
    } catch (_) { /* a bare harness with no i18n module keeps the fallback */ }
  }
  var notInCloset = '<span class="gp-badge gp-badge-missing" title="' + _esc(ghostReason) +
    '"><span class="gop-b-miss-ico" aria-hidden="true"></span> NOT IN CLOSET</span>';
  // Ghost-packed rows keep the tier their recommendation row carried (persisted
  // with the ghost, so packing a suggested row never strips its badge) PLUS the
  // purple identity — packing must NOT flip a not-owned item to RECOMMENDED
  // (user: "if something is not in closet and we pack it, don't change the badge
  // to recommended"). The tint stays purple (missing).
  if (row._ghost) {
    var tiered = row._must === true || row._badge === _tierWord('OPTIONAL');
    return {
      html: (tiered ? _recBadge(ghostReason) : '') + notInCloset,
      cls: ' gp-item-missing'
    };
  }
  // Both engine tiers land on the same badge. An untiered row (the user's own
  // gear, no engine verdict) still gets no badge: this removes a severity, it
  // does not badge every row.
  if (row._badge === _tierWord('RECOMMENDED') || row._badge === _tierWord('OPTIONAL')) {
    return { html: _recBadge(), cls: ' gp-item-rec' };
  }
  return { html: '', cls: '' };
}

function _tierWord(which) {
  const gk = _gk();
  if (gk && gk.TIER && gk.TIER[which]) return gk.TIER[which];
  return which === 'OPTIONAL' ? 'optional' : 'recommended';
}

  // Layer class → icon for the item-details subcategory badge (the LAYERS
  // entries in GearPackCore carry cls/label/color but no icon; this map
  // mirrors the optimizer's LAYER_COLS icon vocabulary so the badge reads
  // the same in both popovers).
  var LAYER_ICOS = {
    active: '👕', insulation: '🧥', shell: '🛡️', bottom: '👖', socks: '🧦', shoes: '🥾',
    gloves: '🧤', accessory: '🧣', carry: '🎒', pad: '🛌', bag: '😴', tent: '⛺',
    tarp: '🎪', bivy: '🛏️', ground: '🧶', foot: '🪢', stakes: '📌', stove: '🔥',
    'winter-fuel': '⛽', cookware: '🍲', filter: '💧', bottle: '🧴', food: '🥣', nav: '🧭', first: '⛑️',
    light: '🔦', repair: '🩹', sun: '🕶️', top: '👕', dog: '🦴', 'dog-sleep': '🐾'
  };

  // Hex → rgba() for inline badge tints (canonical category/layer color +
  // alpha) — same helper the optimizer's popover uses.
  function _hexA(hex, a) {
    var h = String(hex || '').replace('#', '');
    if (h.length !== 6) return 'rgba(148,163,184,' + a + ')';
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function _summaryItemVisual(item, catKey) {
    // The canonical resolver (GearPackCore._itemVisual) owns this order now;
    // this is its `gop-c-img` class, so the optimizer's stylesheet keeps
    // sizing the image without a second copy of the rule.
    return _itemVisual(item, catKey, { cls: 'gop-c-img' });
  }

  function _packSummaryModel(filtered, packed) {
    var wornState = _getWornState();
    var wo = _getWeightOverrides();
    var packedKeys = _packedKeySet(packed);
    var byCat = {};
    var packedWt = 0, wornWt = 0, consWt = 0, count = 0;
    for (var i = 0; i < filtered.length; i++) {
      var it = filtered[i];
      var name = it && (it._name || it.name || it.item);
      if (!it || !name || !_packedKeyHas(packedKeys, name)) continue;
      // ONE weight seam. This used to read `Number(it.weight || 0)`, which is
      // 0 for every weightless row — so the Packed Items Summary printed 0 g for
      // a Down Parka the engine weighs at 450 g, and the distribution card (which
      // asks `gearRowWeight`) printed 450 g for the same row. Two surfaces, one
      // pack, two numbers.
      //
      // The ORDER matters and is the same one the pack uses everywhere else: a
      // typed weight OVERRIDE wins, because it is something the user entered for
      // this row; otherwise ask `gearRowWeight`, which is the recorded weight else
      // the engine's estimate. A row with neither is still 0 — and the Load Map
      // says so by name rather than dropping it.
      var wt = gearRowWeight(it);
      var weightKey = _checklistKeyFor(wo, name);
      if (wo && wo[weightKey] != null) wt = Number(wo[weightKey]) || 0;
      /* The Counts-As resolver's vocabulary is 'carry' | 'worn' | 'consumable';
         this model's is 'packed' | 'worn' | 'consumable', because `role` has
         always been compared against 'packed' everywhere downstream. The
         translation happens HERE, at the boundary, so every consumer below keeps
         one meaning rather than a second one that starts as 'carry' and has to
         be renamed in a dozen places (and is exactly the kind of vocabulary
         drift that made a Carry row render as Worn). */
      var countsAs = _countsAs(name, it);
      var role = countsAs === 'carry' ? 'packed' : countsAs;
      if (role === 'worn') wornWt += wt;
      else if (role === 'consumable') consWt += wt;
      else packedWt += wt;
      count++;
      var cat = _catOfItem(it);
      if (!byCat[cat]) byCat[cat] = [];
      byCat[cat].push({ item: it, name: name, wt: wt, role: role, cat: cat });
    }
    return { byCat: byCat, packedWt: packedWt, wornWt: wornWt, consWt: consWt, count: count };
  }

  function _packSummarySectionsHtml(model) {
    var order = _catOrder();
    var cats = Object.keys(model.byCat).sort(function (a, b) {
      return (order[a] != null ? order[a] : 99) - (order[b] != null ? order[b] : 99);
    });
    var html = '';
    for (var c = 0; c < cats.length; c++) {
      var ck = cats[c];
      var list = model.byCat[ck];
      html += '<div class="summary-cat-section">' +
        '<div class="summary-cat-head"><span>' + _catIcon(ck) + ' ' + _esc(_catLabel(ck)) + '</span>' +
        '<span style="font-size:10px; color:var(--text-secondary,#94a3b8); font-family:var(--font-mono, monospace);">' + list.length + ' item' + (list.length > 1 ? 's' : '') + '</span></div>' +
        '<div class="summary-cat-items">';
      for (var r = 0; r < list.length; r++) {
        var row = list[r];
        // The SAME badges the pack row carries, from the SAME helper. This used
        // to be a local copy that kept only the ghost half, so a recommended
        // ghost printed "NOT IN CLOSET" and lost its recommendation — the two
        // surfaces disagreed about one list. A summary that lists a placeholder
        // as an ordinary packed item is a list claiming it is in the closet when
        // it is not; a summary that drops its tier is a list that hides why the
        // engine picked it.
        var rowBadges = _packedRowBadges(row.item);
        // The name and its caption wear the SAME classes the optimizer's own
        // summary rows wear (`GearOptimizerPanel.css` owns them), not a private
        // inline copy of the same values. That matters on paper: the app's
        // `@media print` block and the standalone print document below both
        // re-theme `.summary-item-name` to ink for a white sheet, and an inline
        // `color:#fff` — which no stylesheet rule can beat without `!important` —
        // printed every item name white-on-white. A ghost row, whose name is the
        // only thing that says WHICH item is a placeholder, exported as a bare
        // NOT-IN-CLOSET badge with a blank in front of it.
        html += '<div class="summary-item-row"><div class="sum-item-left">' +
          '<span class="summary-item-visual" aria-hidden="true">' + _summaryItemVisual(row.item, row.cat) + '</span>' +
          '<div><span class="summary-item-name">' + _esc(row.name) + '</span> ' +
          '<span class="summary-item-meta">(' + _esc(_subCaption(row.item)) + ')</span>' + rowBadges.html + '</div></div>' +
          '<div style="display:flex; align-items:center; gap:8px;">' +
          '<span class="sum-role-badge role-' + row.role + '">' + _esc(_roleLabel(row.role)) + '</span>' +
          '<span style="font-family:var(--font-mono, monospace); font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8); min-width:45px; text-align:right;">' + _esc(_fmtWt(row.wt)) + '</span></div></div>';
      }
      html += '</div></div>';
    }
    return html;
  }

  // i18n lookup for the shared summary chrome (inline flat-key dict, EN/ES —
  // AGENTS.md §5.5). Same shape as GearPackWidget's `_tGp`; kept local so this
  // pure builder stays free of widget module state.
  function _tR(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
        return entry[locale] || entry.en || fallback || key;
      }
    } catch (_) {}
    return fallback || key;
  }

  // The three pack roles have ONE label, and the i18n dict owns its wording
  // (`panel.gearOptimizer.role*` — the same keys the optimizer's summary
  // reads, so the two summaries can't state different words for the same
  // role; AGENTS.md §5.5). The map is only the no-dict fallback: a row must
  // still say "carried" before/without the catalog rather than falling back to
  // the raw id, which is the very word the badge was renamed away from. The
  // internal id stays `packed`/`worn`/`consumable`: it is what the weight sums,
  // the `role-*` colour rules and the copied-text grouping are keyed on.
  var ROLE_LABEL_FALLBACK = { packed: 'carried', worn: 'worn', consumable: 'consumable' };
  function _roleLabel(role) {
    var id = String(role || '');
    return _tR('panel.gearOptimizer.role' + id.charAt(0).toUpperCase() + id.slice(1),
      ROLE_LABEL_FALLBACK[id] || id);
  }

  // Plain-text projection of the SAME model the modal renders, so "Copy
  // Checklist" can never state something the visible summary doesn't. Built
  // from `_packSummaryModel` (one model, one owner) rather than scraped back
  // out of the DOM.
  function _packSummaryText(model, title) {
    var m = model || {};
    var cats = Object.keys(m.byCat || {}).sort(function (a, b) {
      var order = _catOrder();
      return (order[a] != null ? order[a] : 99) - (order[b] != null ? order[b] : 99);
    });
    var lines = ['--- ' + (title || 'PACK LIST') + ' ---'];
    for (var c = 0; c < cats.length; c++) {
      var list = m.byCat[cats[c]] || [];
      lines.push('');
      lines.push('[' + _catLabel(cats[c]).toUpperCase() + ']');
      for (var r = 0; r < list.length; r++) {
        lines.push('[x] ' + list[r].name + ' (' + _roleLabel(list[r].role) + ', ' + _fmtWt(list[r].wt) + ')');
      }
    }
    var total = (m.packedWt || 0) + (m.wornWt || 0) + (m.consWt || 0);
    lines.push('');
    lines.push('Total: ' + _fmtWt(total));
    return lines.join('\n');
  }

  // Standalone print document for the SHARED summary. Printing the live
  // overlay is unreliable here for the same reason the optimizer builds its
  // own: the modal is viewport-bound and scrollable, so a print engine can
  // capture only the visible slice of a long pack. A dedicated document drops
  // that constraint. `modalHtml` is the caller's rendered `.pack-summary-modal`
  // markup, so the PDF is the same projection the user was just looking at.
  function _packSummaryPrintDocumentHtml(modalHtml, title) {
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<title>' + _esc(title || 'Pack Summary') + '</title>' +
      '<style>' +
      '@page{size:A4;margin:11mm}' +
      'html,body{margin:0;padding:0;background:#eef3f8;color:#172033}' +
      'body{font-family:Inter,system-ui,-apple-system,sans-serif;padding:0}' +
      '.gop-pack-summary-overlay{position:static!important;display:block!important;inset:auto!important;padding:0!important;background:#eef3f8!important;backdrop-filter:none!important;animation:none!important}' +
      '.pack-summary-modal{display:block!important;width:100%!important;max-width:none!important;height:auto!important;max-height:none!important;overflow:visible!important;border:0!important;border-radius:0!important;box-shadow:0 10px 30px rgba(15,39,66,.12)!important;background:#fff!important;color:#172033!important;animation:none!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.summary-modal-header{padding:26px 34px!important;background:linear-gradient(135deg,#102a43,#164e63)!important;border:0!important;display:flex!important;align-items:flex-start!important}' +
      '.summary-modal-title{color:#fff!important;font-size:21px!important;line-height:1.25!important;display:flex!important;flex-direction:column!important;gap:12px!important}' +
      '.summary-modal-title>span:first-child{font-family:Sora,Inter,system-ui,sans-serif;font-size:22px!important;font-weight:900!important;letter-spacing:-.02em!important}' +
      '.summary-strategy-badge{color:#e6f7f5!important;background:rgba(255,255,255,.14)!important;border:1px solid rgba(255,255,255,.28)!important;font-size:10px!important;width:fit-content!important}' +
      '.summary-metrics-ribbon{padding:16px 34px!important;background:#f5f8fc!important;border-bottom:1px solid #d8e2ef!important;display:grid!important;grid-template-columns:repeat(4,1fr)!important;gap:10px!important}' +
      '.summary-metric-box{background:#fff!important;border:1px solid #d8e2ef!important;border-radius:10px!important;padding:10px 12px!important;min-height:54px!important}' +
      '.summary-metric-box:last-child{background:#e8f7f4!important;border-color:#9bd8cf!important}' +
      '.sum-metric-lbl{color:#526274!important;font-size:8px!important;letter-spacing:.08em!important}.sum-metric-val{color:#172033!important;font-size:16px!important;font-weight:900!important}' +
      '.summary-modal-body{display:flex!important;flex-direction:column!important;gap:14px!important;padding:22px 34px 30px!important;overflow:visible!important;max-height:none!important;color:#172033!important}' +
      '.summary-cat-section{background:#fff!important;border:1px solid #d8e2ef!important;border-radius:12px!important;break-inside:avoid;page-break-inside:avoid;margin:0!important;overflow:hidden!important}' +
      '.summary-cat-head{padding:10px 14px!important;background:#edf5f7!important;border-bottom:1px solid #d8e2ef!important;color:#164e63!important;font-size:12px!important}' +
      '.summary-cat-items{padding:7px 14px!important;display:flex!important;flex-direction:column!important;gap:0!important}' +
      '.summary-item-row{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:14px!important;padding:8px 0!important;border-bottom:1px solid #e8eef4!important;break-inside:avoid;page-break-inside:avoid;color:#172033!important}' +
      '.summary-item-row:last-child{border-bottom:0!important}.sum-item-left{gap:10px!important}.summary-item-visual{width:30px!important;height:30px!important;flex-basis:30px!important;border-radius:7px!important;background:#eef5f7!important}' +
      // The item NAME and its caption are re-themed for paper by the same class
      // rules the optimizer's standalone document and the app's `@media print`
      // block use — one vocabulary for one list. This window carries no app
      // stylesheet, so without these two the name kept its screen colour (white)
      // over a white sheet and every row exported nameless.
      '.summary-item-name{color:#172033!important;font-weight:800!important;font-size:11.5px!important}.summary-item-meta{color:#526274!important;font-size:9.5px!important}' +
      // The role pill and the pack badges are also injected app styles, absent
      // here. A ghost row's whole identity is its NOT-IN-CLOSET badge, so it has
      // to survive as a MARKER on paper, not as loose words between two blanks.
      '.sum-role-badge{font-size:8px!important;border-radius:999px!important;padding:1px 6px!important;border:1px solid #cbd5e1!important}' +
      '.sum-role-badge.role-packed{color:#0369a1!important;background:#e0f2fe!important;border-color:#7dd3fc!important}' +
      '.sum-role-badge.role-worn{color:#047857!important;background:#d1fae5!important;border-color:#6ee7b7!important}' +
      '.sum-role-badge.role-consumable{color:#b45309!important;background:#fef3c7!important;border-color:#fcd34d!important}' +
      '.summary-item-row .gp-badge{font-size:8px!important;border-radius:999px!important;padding:1px 6px!important;margin-left:4px!important;display:inline-block!important}' +
      '.gp-badge-missing{color:#6d28d9!important;background:#f3e8ff!important;border:1px solid #c4b5fd!important}' +
      '.gp-badge-rec,.gp-badge-must{color:#b45309!important;background:#fef3c7!important;border:1px solid #fcd34d!important}' +
      '.summary-item-row>div:last-child{color:#172033!important}' +
      // The Category Distribution card keeps its OWN dark chrome in the PDF
      // rather than being re-themed: its text is light, so surviving a white
      // sheet would mean overriding every `.gc-*` colour, while the dark block
      // is legible as it stands — and this document already sets
      // `print-color-adjust:exact`, so the gradient prints. Only what a page
      // break or a hover could damage is neutralised.
      '.gc-card{break-inside:avoid;page-break-inside:avoid;box-shadow:none!important;transition:none!important;overflow:hidden!important}' +
      // The footer is app chrome (Print / Copy / Done) — never part of the PDF.
      '.summary-modal-footer,.gop-mcp-close{display:none!important}' +
      '</style></head><body>' + (modalHtml || '') + '</body></html>';
  }

  // Print action for the shared summary. Prefers a standalone print document;
  // falls back to printing the live overlay when pop-ups are blocked, and
  // restores whatever hidden state it found.
  function _printPackSummaryModal(modalEl, title) {
    if (typeof window === 'undefined' || typeof window.print !== 'function') return;
    var pw = null;
    if (typeof window.open === 'function') {
      try { pw = window.open('', '_blank', 'width=900,height=1200'); } catch (_) { pw = null; }
    }
    if (pw && pw.document && typeof pw.document.write === 'function') {
      try {
        pw.document.open();
        pw.document.write(_packSummaryPrintDocumentHtml(modalEl ? modalEl.outerHTML : '', title));
        pw.document.close();
        if (typeof pw.focus === 'function') pw.focus();
        pw.print();
        return;
      } catch (_) {
        try { if (pw.close) pw.close(); } catch (_) {}
      }
    }
    if (!modalEl) { window.print(); return; }
    var doc = window.document;
    var wasHidden = modalEl.hasAttribute('hidden');
    modalEl.removeAttribute('hidden');
    var restored = false;
    var cleanup = function () {
      if (restored) return;
      restored = true;
      if (typeof window.removeEventListener === 'function') window.removeEventListener('afterprint', cleanup);
      if (wasHidden) modalEl.setAttribute('hidden', '');
    };
    if (typeof window.addEventListener === 'function') window.addEventListener('afterprint', cleanup);
    try { window.print(); } catch (_) { cleanup(); return; }
    if (typeof window.addEventListener !== 'function') cleanup();
  }

  // Wire the shared summary's Print / Copy actions inside `root`. Both are
  // bound by delegated click on the modal itself, so a surface that re-renders
  // its markup (or teleports the overlay to <body>) never needs re-binding.
  // `getText` supplies the copy payload; when omitted the text is read back
  // from the rendered modal, which keeps the clipboard equal to the view.
  function _wirePackSummaryActions(root, opts) {
    if (!root || typeof root.addEventListener !== 'function') return;
    opts = opts || {};
    root.addEventListener('click', function (e) {
      var t = e && e.target;
      if (!t || typeof t.closest !== 'function') return;
      var modal = typeof root.querySelector === 'function' ? root.querySelector('.pack-summary-modal') : null;
      if (t.closest('[data-gp-summary-print]')) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        _printPackSummaryModal(modal, opts.title);
        return;
      }
      if (t.closest('[data-gp-summary-copy]')) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        var text = typeof opts.getText === 'function' ? opts.getText() : _summaryModalText(modal);
        if (!text) return;
        var done = function () {
          if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
            window.globalShowToast(_tR('widget.gearpack.toastChecklistCopied', '📋 Checklist copied to clipboard!'));
          }
        };
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          try {
            var pr = navigator.clipboard.writeText(text);
            if (pr && typeof pr.then === 'function') pr.then(done, function () {});
            else done();
            return;
          } catch (_) {}
        }
        // execCommand fallback for non-secure contexts / older engines.
        try {
          var ta = window.document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          window.document.body.appendChild(ta);
          ta.select();
          window.document.execCommand('copy');
          window.document.body.removeChild(ta);
          done();
        } catch (_) {}
      }
    });
  }

  // Text of an already-rendered shared modal, for callers that don't hold the
  // model. Reads the visible rows so the clipboard matches the view.
  function _summaryModalText(modal) {
    if (!modal || typeof modal.querySelectorAll !== 'function') return '';
    var head = modal.querySelector('.summary-modal-title > span');
    var lines = ['--- ' + ((head && head.textContent) || 'PACK LIST').replace(/^\uD83C\uDF92\s*/, '') + ' ---'];
    var secs = modal.querySelectorAll('.summary-cat-section');
    for (var s = 0; s < secs.length; s++) {
      var h = secs[s].querySelector('.summary-cat-head');
      lines.push('');
      lines.push('[' + String((h && h.textContent) || '').trim() + ']');
      var rows = secs[s].querySelectorAll('.summary-item-row');
      for (var r = 0; r < rows.length; r++) {
        var name = rows[r].querySelector('.gp-c-name, .sum-item-left span');
        var role = rows[r].querySelector('.sum-role-badge');
        var wt = rows[r].querySelector('.gp-c-wt');
        lines.push('[x] ' + String((name && name.textContent) || '').trim() +
          (role ? ' (' + String(role.textContent).trim() + (wt ? ', ' + String(wt.textContent).trim() : '') + ')' : ''));
      }
    }
    return lines.join('\n');
  }

  // Canonical packed-items modal body. The Gear Checklist and Gear Weight
  // surfaces both call this one builder; the optimizer owns the same
  // `.pack-summary-modal` view for its simulator data, so there is no second
  // checklist summary design to keep in sync.
  function _buildPackSummaryModalHtml(filtered, packed, opts) {
    opts = opts || {};
    var model = _packSummaryModel(filtered || [], packed || {});
    var totalWt = model.packedWt + model.wornWt + model.consWt;
    var title = opts.title || 'Packed Items Summary';
    var closeAttr = opts.closeAttr || 'data-gp-summary-close';
    var strategy = opts.strategyLabel ? '<span class="summary-strategy-badge">' + _esc(opts.strategyLabel) + '</span>' : '';
    var metrics = '<div class="summary-metrics-ribbon">' +
      '<div class="summary-metric-box"><span class="sum-metric-lbl">🎒 In Bag</span><span class="sum-metric-val">' + _esc(_fmtWt(model.packedWt)) + '</span></div>' +
      '<div class="summary-metric-box"><span class="sum-metric-lbl">👕 Worn</span><span class="sum-metric-val">' + _esc(_fmtWt(model.wornWt)) + '</span></div>' +
      '<div class="summary-metric-box"><span class="sum-metric-lbl">💧 Consumed</span><span class="sum-metric-val">' + _esc(_fmtWt(model.consWt)) + '</span></div>' +
      '<div class="summary-metric-box" style="background:rgba(34,211,238,0.1); border-color:rgba(34,211,238,0.3);"><span class="sum-metric-lbl" style="color:var(--accent,#22d3ee);">⚖️ Total</span><span class="sum-metric-val" style="color:var(--accent,#22d3ee);">' + _esc(_fmtWt(totalWt)) + '</span></div>' +
      '</div>';
    var body = model.count ? _packSummarySectionsHtml(model) : '<div class="summary-empty">Nothing packed yet — mark items above, then open the summary.</div>';
    // The Category Distribution card's host. This dock is the card's ONLY home:
    // the Gear Checklist used to mount it into the modal's side column, and that
    // slot now belongs to the pack advice card. Present only when there is a pack
    // to distribute — the `summary-empty` branch above already speaks for an
    // empty checklist, and two empty states in one dialog is one too many.
    //
    // Mounted on OPEN by `_mountSummaryCategoryCard`, never here: the Gear
    // Checklist rebuilds this whole overlay's markup on every checklist paint, so
    // a build-time mount would re-mount the card into a fresh hidden node on
    // every pack tick and pay the no-rebuild contract for a surface nobody is
    // looking at. The optimizer's simulator summary is NOT this builder — it
    // renders its own `.pack-summary-modal` — so it has no dock and no card.
    //
    // It is a SIBLING of the scroll body, not a child of it: the dock sits
    // immediately ABOVE the footer, so the distribution stays in view while the
    // item sections scroll past it. Inside the body it rode the scroll and only
    // appeared at the top of the list, above the sections it summarises.
    var catHost = model.count ? '<div data-gp-summary-category></div>' : '';
    return '<div class="pack-summary-modal" role="dialog" aria-modal="true" aria-label="' + _esc(title) + '">' +
      '<div class="summary-modal-header"><div class="summary-modal-title"><span>🎒 ' + _esc(title) + '</span>' + strategy + '</div>' +
      '<button type="button" class="gop-mcp-close" ' + closeAttr + ' aria-label="Close">✕</button></div>' +
      metrics + '<div class="summary-modal-body">' + body + '</div>' + catHost +
      // Footer actions. Print / PDF and Copy Checklist are NOT optional
      // chrome here — a pack summary you cannot take off the device is half a
      // feature, and this modal is the one a user opens mid-trail to read what
      // they are carrying (user report: the Active Trip summary offered only
      // "Done"). Both act on the SAME model this modal rendered, so the
      // exported document can never state something the view didn't.
      '<div class="summary-modal-footer"><div style="display:flex; gap:8px;">' +
        '<button type="button" class="gop-mcp-btn" data-gp-summary-print style="max-width:130px;">🖨️ ' + _tR('widget.gearpack.printPdf', 'Print / PDF') + '</button>' +
        '<button type="button" class="gop-mcp-btn" data-gp-summary-copy style="max-width:140px;">📋 ' + _tR('widget.gearpack.copyChecklist', 'Copy Checklist') + '</button>' +
      '</div>' +
      '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" ' + closeAttr + ' style="max-width:100px;">' + _tR('widget.gearpack.done', 'Done') + '</button></div></div>';
  }

  // ── The Category Distribution card's mount seam ─────────────────────────
  // ONE pair for every host of the shared summary, so the distribution cannot
  // end up mounted by one host and missing from another. Both live hosts (the
  // Gear Checklist's own overlay and the weight card's) call these at open/close;
  // the card itself is the same `.gc-card` GearCategoryWidget has always
  // rendered, with its own empty state, so neither helper invents copy.
  // Idempotent by construction: the widget's own "same model + a live card →
  // return" path backs the `.gc-card` guard below, which is what keeps a
  // re-open (or a second wiring pass) from stacking two cards in one dock.
  function _mountSummaryCategoryCard(root) {
    if (!root || typeof root.querySelector !== 'function') return false;
    var host = null;
    try { host = root.querySelector('[data-gp-summary-category]'); } catch (_) { return false; }
    if (!host) return false;
    try { if (host.querySelector && host.querySelector('.gc-card')) return true; } catch (_) {}
    if (typeof window === 'undefined' || typeof window.mountGearCategoryWidget !== 'function') return false;
    try { window.mountGearCategoryWidget(host); return true; } catch (_) { return false; }
  }

  function _unmountSummaryCategoryCard(root) {
    if (!root || typeof root.querySelector !== 'function') return false;
    var host = null;
    try { host = root.querySelector('[data-gp-summary-category]'); } catch (_) { return false; }
    if (!host) return false;
    if (typeof window === 'undefined' || typeof window.unmountGearCategoryWidget !== 'function') return false;
    try { window.unmountGearCategoryWidget(host); return true; } catch (_) { return false; }
  }

  // Legacy body export retained for callers that only need the shared body;
  // checklist and weight surfaces use _buildPackSummaryModalHtml above.
  function _buildPackSummaryHtml(filtered, packed) {
    var model = _packSummaryModel(filtered || [], packed || {});
    return '<div class="summary-modal-body">' + (model.count ? _packSummarySectionsHtml(model) : '<div class="summary-empty">Nothing packed yet — mark items above, then open the summary.</div>') + '</div>';
  }

  // Unifies the three drift categories (weight changes / ghosts now in the
  // closet / lighter alternatives) into ONE review panel — the same data
  // gearPackCheckClosetDrift returns and the passive toasts surface one at
  // a time. Empty state: pack and closet are in sync.
  //
  // `progress` is the caller's `GearPackCore.gearPackChecklistProgress()` read
  // — the ONE checklist pair. The review is a pack-vs-closet diff, so it names
  // the pack's progress ONCE from that same seam rather than leaving the
  // surface with no count at all (and never a private one): the number under
  // the title is the badge behind the dialog, letter for letter. A caller with
  // no seam loaded (a direct builder call) omits the line.
  function _buildDriftReviewHtml(drift, progress) {
    var w = (drift && drift.weight) || [], f = (drift && drift.fit) || [], g = (drift && drift.ghosts) || [];
    var pair = '';
    if (progress && Number(progress.total) > 0) {
      // No leading glyph: this is a label's leading icon, and the app draws
      // those as UL_ICONS inline SVG (there is no pack icon there yet) rather
      // than a platform glyph. The number alone is the statement.
      pair = '<div class="gp-drift-pair">' +
        Number(progress.packed) + '/' + Number(progress.total) + ' packed' +
      '</div>';
    }
    if (!w.length && !f.length && !g.length) {
      return pair + '<div class="gp-drift-empty">\u2705 Pack and closet are in sync \u2014 nothing changed.</div>';
    }
    var html = pair;
    if (w.length) {
      html += '<div class="gp-drift-sec"><div class="gp-drift-sec-h">&#9878;&#65039; Weight changes</div>';
      for (var i = 0; i < w.length; i++) {
        html += '<div class="gp-drift-row"><span class="nm">' + _esc(w[i].name) + '</span>' +
          '<span class="dl">' + _fmtWt(w[i].oldWt) + ' \u2192 ' + _fmtWt(w[i].newWt) + '</span></div>';
      }
      html += '</div>';
    }
    if (g.length) {
      html += '<div class="gp-drift-sec"><div class="gp-drift-sec-h">\uD83C\uDF90 Now in your closet</div>';
      for (var j = 0; j < g.length; j++) {
        html += '<div class="gp-drift-row"><span class="nm">' + _esc(g[j]) + '</span>' +
          '<span class="tag">now in closet</span></div>';
      }
      html += '</div>';
    }
    if (f.length) {
      html += '<div class="gp-drift-sec"><div class="gp-drift-sec-h">\uD83E\uDEB6 Lighter alternatives</div>';
      for (var k = 0; k < f.length; k++) {
        html += '<div class="gp-drift-row"><span class="nm">' + _esc(f[k].alt) + ' (' + _fmtWt(f[k].altWt) + ')</span>' +
          '<span class="dl">replaces ' + _esc(f[k].packed) + ' (' + _fmtWt(f[k].packedWt) + ')</span></div>';
      }
      html += '</div>';
    }
    return html;
  }

  // Temperature range chip for the item-details popover (user request:
  // "item details, show the temperature range for that item") — a compact
  // gradient strip (canonical GearKit palette, same as the optimizer's chip
  // micro-bars) plus the band label(s). 'any' → full cold→warm spectrum.
  function _tempChipHtml(item) {
    var gk = null;
    try { gk = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null; } catch (_) {}
    var keys = _itemTempKeys(item);
    var grad = '';
    if (gk && typeof gk.tempGradient === 'function') grad = gk.tempGradient(keys);
    if (!grad) grad = 'background:linear-gradient(90deg,#fca5a5,#c4b5fd,#67e8f9,#fcd34d);';
    var lbl = _esc(_tempRangeLabel(keys));
    return '<span class="dh-temp-bar" style="' + grad + '" aria-hidden="true"></span>' +
      '<span class="dh-temp-lbl">&#127777;&#65039; ' + lbl + '</span>';
  }

  /**
   * Quick-add result row → hidden item-details popover.
   * Same _detailPopover body as the pack rows so the QA row opens the
   * EXISTING details view — never a second markup source. Actions land the
   * candidate through the shared data-gp-qa-add / data-gp-qa-swap handlers
   * (unpacked parity with the row's ＋ Add / Swap controls); Full Details
   * reuses data-gp-detail-full.
   * @param {object} item closet candidate (name/category/weight/bestFor*)
   * @param {{name:string, cat:string, sub:string, wt:number, collision?:object}} opts
   * @returns {string} hidden `.gp-detail-pop` shell (revealed by a row click)
   */
  function _buildQaDetailHtml(item, opts) {
    opts = opts || {};
    var it = item || {};
    var mName = opts.name || it.name || it.item || '';
    var mCatKey = _catOfItem(it);
    var mCatLbl = _catLabel(opts.cat || mCatKey);
    var mCatIco = _catIcon(mCatKey);
    var mCatClr = _catColor(mCatKey);
    var mSub = opts.sub || (it.subcategory ? String(it.subcategory) : '');
    var mWt = Number(opts.wt != null ? opts.wt : (it.weight || 0));
    var wtStr = _fmtWt(mWt);
    var mCatAttr = _esc(it.category || opts.cat || 'Essentials');
    var mSubAttr = _esc(mSub);
    var hasCollision = !!(opts.collision && opts.collision._name && opts.collision._name !== mName);
    var colName = hasCollision ? String(opts.collision._name) : '';
    var colDelta = hasCollision ? mWt - Number(opts.collision.weight || 0) : 0;
    var deltaLabel = (colDelta > 0 ? '+' : '') + Math.round(colDelta) + 'g';
    var gHasRealTags = (Array.isArray(it.tags) && it.tags.length > 0)
      || (typeof it.tags === 'string' && String(it.tags).trim() !== '');
    var lyr = _layer(it);
    return '<div class="gp-detail-pop detail-hover gid-pop" hidden>' +
      _detailPopover({
        name: mName,
        badgeHtml: '',
        closeHtml: '<button type="button" class="dh-close gp-dp-close" data-gp-detail-close aria-label="Close details">\u2715</button>',
        photoHtml: _itemVisual(it, mCatKey),
        url: it.url,
        tagsHtml: gHasRealTags ? _tagChips(it, mSub) : '',
        tempHtml: _tempChipHtml(it),
        metaHtml:
          '<div class="gid-tax">' +
            '<span class="gid-badge gid-badge-cat" style="color:' + _esc(mCatClr) + ';background:' + _hexA(mCatClr, 0.12) + ';border-color:' + _hexA(mCatClr, 0.35) + ';">' + mCatIco + ' ' + _esc(mCatLbl) + '</span>' +
            (mSub ? '<span class="gid-badge gid-badge-sub" style="color:' + _esc(lyr && lyr.color) + ';background:' + _hexA(lyr && lyr.color, 0.10) + ';border-color:' + _hexA(lyr && lyr.color, 0.30) + ';">' + (LAYER_ICOS[lyr && lyr.cls] || '📦') + ' ' + _esc(mSub) + '</span>' : '') +
          '</div>' +
          '<div class="gid-meta-row">' +
            (it.brand ? '<span class="gid-meta-left">&#127991;&#65039; ' + _esc(it.brand) + '</span>' : '<span class="gid-meta-left"></span>') +
            '<span class="gid-wt">' + wtStr + '</span>' +
          '</div>' +
          '<span class="gid-closet"><span class="gid-closet-ico" aria-hidden="true"></span> In your closet</span>',
        fullHtml: '<button type="button" class="dh-detail-btn" data-gp-detail-full="' + _esc(mName) + '">&#128203; Full Details</button>',
        actionsHtml:
          (hasCollision
            ? '<button type="button" class="swap gp-dpa gp-dpa-swap" data-gp-qa-swap="' + _esc(colName) + '" data-gp-qa-swap-new="' + _esc(mName) + '" data-gp-qa-cat="' + mCatAttr + '" data-gp-qa-wt="' + mWt + '" title="Swap out ' + _esc(colName) + ' (' + _esc(deltaLabel) + ')">&#128260; Swap</button>'
            : '') +
          '<button type="button" class="add gp-dpa gp-dpa-add" data-gp-qa-add="' + _esc(mName) + '" data-gp-qa-cat="' + mCatAttr + '" data-gp-qa-wt="' + mWt + '" data-gp-qa-sub="' + mSubAttr + '">&#xFF0B; Add to Pack</button>'
      }) +
    '</div>';
  }

  /**
   * The category tab strip.
   *
   * @param {object} categorized  category → the OWNED rows (decides which tabs
   *   exist and their order — GearTaxonomy rank, Backpack first)
   * @param {object} rowCounts    category → how many rows the BODY renders for
   *   it. Deliberately a different collection from `categorized`: the body also
   *   draws the gap-fill/recommendation rows and the derived hydration rows, so
   *   counting `categorized` made every tab read low next to its own group
   *   header ("All Categories 18" over 24 rows; Clothing 5 vs "6 left").
   * @param {number} totalRows    the same rows, summed
   * @param {string} activeFilter
   */
  function _buildFilterBar(categorized, rowCounts, totalRows, activeFilter) {
    activeFilter = activeFilter || 'all';
    var barOrder = _catOrder();
    var catNames = Object.keys(categorized || {}).sort(function (a, b) {
      var ak = _catKey(a);
      var bk = _catKey(b);
      return (barOrder[ak] != null ? barOrder[ak] : 99) - (barOrder[bk] != null ? barOrder[bk] : 99);
    });
    var totalCount = typeof totalRows === 'number' ? totalRows : 0;
    var countFor = function (cat) {
      if (rowCounts && Object.prototype.hasOwnProperty.call(rowCounts, cat)) return rowCounts[cat];
      return (categorized[cat] || []).length;
    };
    var tabsHtml = '<button type="button" class="cat-tab' + (activeFilter === 'all' ? ' active' : '') + '" data-gp-filter-cat="all">All Categories <span class="tab-count" id="countAll">' + totalCount + '</span></button>';
    for (var i = 0; i < catNames.length; i++) {
      var cn = catNames[i];
      var count = countFor(cn);
      var icon = _catIcon(cn);
      var label = _catLabel(cn);
      var isActive = activeFilter === cn || activeFilter === _catKey(cn);
      tabsHtml += '<button type="button" class="cat-tab' + (isActive ? ' active' : '') + '" data-gp-filter-cat="' + _esc(cn) + '">' + icon + ' ' + _esc(label) + ' <span class="tab-count">' + count + '</span></button>';
    }
    return '<div class="gp-filter-bar"><div class="gp-category-tabs" data-gp-cat-tabs="1">' + tabsHtml + '</div></div>';
  }

  // The Base Pack Weight ADVICE, the one the Weight Breakdown card used to hide
  // behind a ⓘ popover. It is computed here through `GearLogicCore` — the same
  // seam the Pack Weight cards and the full weight panel read — so the number,
  // the target and the advice cannot drift from them, and the card that states
  // it is the ONE pack-load advisory (user: "integrate… so we only have the
  // latter component"). Returns `{ chip, carryG, targetG }`; `chip` is '' when
  // there is nothing to advise (a pack inside the target says so in its own
  // numbers and must not repeat itself).
  function _baseWeightAdvice(items, packed) {
    var GLC = (typeof window !== 'undefined') ? window.GearLogicCore : null;
    var targetG = (GLC && GLC.UL_BASE_TARGET_GRAMS) || 4500;
    var targetKg = (targetG / 1000).toFixed(1);
    var list = [];
    var src = items || [];
    for (var i = 0; i < src.length; i++) {
      var it = src[i];
      if (!it) continue;
      list.push({
        name: it._name || it.name || it.item || '',
        weight: Number(it.weight || 0),
        weightType: it.weightType || it.markedAsWeightType || '',
        isWorn: it.isWorn,
        isConsumable: it.isConsumable,
      });
    }
    var s = (GLC && typeof GLC.computePackWeightSummary === 'function')
      ? GLC.computePackWeightSummary(list, packed || {})
      : { carryWt: 0, packedCount: 0 };
    var out = { chip: '', carryG: s.carryWt || 0, targetG: targetG };
    if (!s.packedCount) {
      out.chip = '<div class="gp-bp-chip gp-bp-chip--warn"><span class="ic">&#9888;&#65039;</span>' +
        '<span>' + _esc(_tR('widget.gearPack.advisory.selectToCalculate',
          'Select items in the checklist to calculate your Base Pack Weight against the ' + targetKg + ' kg target.')) + '</span></div>';
      return out;
    }
    if (!s.carryWt) {
      out.chip = '<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#128161;</span>' +
        '<span><b>' + _esc(_tR('widget.gearPack.advisory.onlyWorn', 'Only worn / consumable gear packed.')) + '</b> ' +
        _esc(_tR('widget.gearPack.advisory.addCarry', 'Add carry items to evaluate base weight against the ' + targetKg + ' kg UL target.')) + '</span></div>';
      return out;
    }
    if (s.carryWt > targetG) {
      // Name the heaviest carried item when it is worth naming — "swap
      // something" is only advice if the reader knows what.
      var heaviest = null;
      for (var h = 0; h < list.length; h++) {
        var c = list[h];
        if (!c) continue;
        if (!packed || !_packedKeyHas(_packedKeySet(packed), c.name)) continue;
        var ct = String(c.weightType || '').toLowerCase();
        if (ct === '1' || ct === 'worn' || c.isWorn === true) continue;
        if (ct === '2' || ct === 'consumable' || c.isConsumable === true) continue;
        if (!heaviest || c.weight > heaviest.weight) heaviest = c;
      }
      if (heaviest && heaviest.weight >= 400) {
        out.chip = '<div class="gp-bp-chip gp-bp-chip--amber"><span class="ic">&#128161;</span>' +
          '<span><b>' + _esc(_tR('widget.gearPack.advisory.heaviest', 'Heaviest carry:')) + '</b> ' +
          '<em>' + _esc(heaviest.name) + '</em> (' + _fmtWt(heaviest.weight) + '). ' +
          _esc(_tR('widget.gearPack.advisory.swapHint', 'Swapping it can dial your BPW.')) + '</span></div>';
      } else {
        out.chip = '<div class="gp-bp-chip gp-bp-chip--warn"><span class="ic">&#9888;&#65039;</span>' +
          '<span><b>' + _esc(_tR('widget.gearPack.advisory.overTarget', 'Over the ' + targetKg + ' kg UL target:')) + '</b> ' +
          _esc(_tR('widget.gearPack.advisory.overTargetHint', 'move non-essential items or swap to lighter alternatives.')) + '</span></div>';
      }
    }
    return out;
  }

  // "Ultralight vs Recommended" — the mode delta, as a chip in the same
  // vocabulary as the capacity and base-weight calls beside it.
  //
  // It answers the question the strategy segment cannot: what did picking
  // Ultralight actually BUY? Without it the segment just silently changes the
  // list, and a user who chose the lighter mode has no way to see whether it
  // saved 500 g of kitchen or cost them a warm layer. Two shapes, because
  // there are two true answers:
  //
  //   • the plans DIFFER → name what left, what arrived, and the net weight.
  //     "500 g" alone would be a claim with nothing behind it; naming the
  //     stove and the cook pot is what makes it checkable against the rows.
  //   • the plans AGREE  → say so. A mild day trip carries no kitchen to
  //     trim, so ultralight is a no-op here; a "−0 g saved" line would read
  //     as a broken control rather than as the truthful answer.
  function _modeDeltaChip(delta) {
    if (!delta) return '';
    if (delta.identical) {
      return '<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#129718;</span>' +
        '<span><b>' + _esc(_tR('widget.gearPack.delta.sameTitle', 'Ultralight changes nothing here')) + '</b> — ' +
        _esc(_tR('widget.gearPack.delta.sameBody', 'for this trip both plans name the same gear, so the lighter mode costs you no kit.')) +
        '</span></div>';
    }
    // Cap the list at three per side: the chip lives in a narrow modal column
    // and a seven-item sentence is unreadable there. The remainder is counted,
    // never silently dropped.
    var fmtList = function (list, joiner) {
      var CAP = 3;
      var head = list.slice(0, CAP).map(function (e) {
        return '<em>' + _esc(e.name) + '</em> (' + _fmtWt(e.wt) + ')';
      });
      var rest = list.length - CAP;
      var txt = head.join(joiner);
      if (rest > 0) {
        txt += (head.length ? joiner : '') + _esc(_tR('widget.gearPack.delta.andMore', 'and {n} more').replace('{n}', String(rest)));
      }
      return txt;
    };
    var parts = [];
    if (delta.dropped.length) {
      parts.push(_esc(_tR('widget.gearPack.delta.drops', 'drops')) + ' ' + fmtList(delta.dropped, ', '));
    }
    if (delta.added.length) {
      parts.push(_esc(_tR('widget.gearPack.delta.adds', 'adds')) + ' ' + fmtList(delta.added, ', '));
    }
    var net = delta.dwG;
    var netTxt = net === 0
      ? _esc(_tR('widget.gearPack.delta.netZero', 'same weight'))
      : (net < 0 ? '−' : '+') + _fmtWt(Math.abs(net));
    return '<div class="gp-bp-chip gp-bp-chip--ok"><span class="ic">&#129718;</span>' +
      '<span><b>' + _esc(_tR('widget.gearPack.delta.title', 'Ultralight vs Recommended')) + '</b> — ' +
      parts.join('; ') + '. ' +
      _esc(_tR('widget.gearPack.delta.net', 'Net:')) + ' <b>' + netTxt + '</b> ' +
      _esc(_tR('widget.gearPack.delta.counts', '({n} items vs {m})')
        .replace('{n}', String(delta.nTo)).replace('{m}', String(delta.nFrom))) +
      '</span></div>';
  }

  // Backpack-as-gear (docs/backpack-gear-feature.md §4.1): capacity + comfort
  // advisories for the packed backpack. Weight-type-aware — only carried
  // (base) items plus the pack's OWN weight count toward capacity/utilization;
  // worn + consumable items are excluded (they don't live in the pack).
  //
  // It is also the ONE home of the pack-load ADVICE: the Base Pack Weight tip
  // the Weight Breakdown card hid behind a ⓘ popover lives here now, in the
  // same card and the same chips as the capacity call, so the Edit Pack modal
  // says one thing about the load instead of two components saying two
  // (user: "integrate… so we only have the latter component"). Because that
  // advice does not need a backpack, the card renders WITHOUT one too — an
  // empty checklist used to leave this slot empty and the warning with it.
// ── NOT-IN-CLOSET (ghost) warning row — moved HERE from GearWeightWidget ──
  // It used to be a banner inside the Weight card, so one fact about the pack
  // was stated in a component that owns weight, and it appeared twice for one
  // pack (the side stack and the Edit Pack modal). It is advice about the pack
  // itself, so it now lives in the pack's own advisory card: one place, one
  // owner, and the summary modal that lists the items travels with it.
  var _gpGhostDetails = [];

  // The ghost-packed NOT-IN-CLOSET items (name + weight + category). A ghost
  // name is only "resolved" when a NON-ghost row backs it (the user later added
  // the item properly / created it in the closet), so the warning can go quiet
  // once the item really exists. Only ghosts the user actually has PACKED
  // (checklist true) are reported — an unpacked ghost is just an unpacked row.
  function _ghostItems(items, packed) {
    var ghostMap = _getGhostPacked();
    var ghosts = [];
    var real = {};
    var list = items || [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it && it._ghost !== true) real[(it.name || it.item || '')] = true;
    }
    var packedKeys = _packedKeySet(packed);
    for (var gk in ghostMap) {
      if (!Object.prototype.hasOwnProperty.call(ghostMap, gk)) continue;
      if (!_packedKeyHas(packedKeys, gk)) continue;
      if (real[gk]) continue;
      ghosts.push(gk);
    }
    var details = [];
    for (var gi = 0; gi < ghosts.length; gi++) {
      var gmeta = ghostMap[ghosts[gi]] || {};
      var gItem = null;
      for (var fi = 0; fi < list.length; fi++) {
        var fit = list[fi];
        if (fit && (fit.name || fit.item || '') === ghosts[gi]) { gItem = fit; break; }
      }
      details.push({
        name: ghosts[gi],
        wt: gItem && gItem.weight != null ? Number(gItem.weight) : (Number(gmeta.wt) || 0),
        cat: (gItem && gItem.category) || gmeta.cat || ''
      });
    }
    return details;
  }

  // The warning row. Returns '' when nothing is ghost-packed so the card
  // renders unchanged. Purple = the app's NOT-IN-CLOSET identity colour.
  function _ghostWarnRow(items, packed) {
    _gpGhostDetails = _ghostItems(items, packed);
    if (!_gpGhostDetails.length) return '';
    var n = _gpGhostDetails.length;
    return '<div class="gw-ghost-warn" data-gp-ghost-warn="1">' +
      '<span class="gw-ghost-ico" aria-hidden="true">&#9888;&#65039;</span>' +
      '<span class="gw-ghost-txt" role="status"><strong>' + n + ' packed item' + (n > 1 ? 's' : '')
      + ' not in your gear closet yet.</strong></span>' +
      '<button type="button" class="gw-ghost-view" data-gp-ghost-view>View all</button>' +
    '</div>';
  }

  // A COPY of the details from the most recent advisory paint, so the host can
  // capture what is on screen and the summary can never describe a later,
  // unrelated render (the details are module state; the summary must not read
  // it lazily at click time).
  function _gpGhostDetailsSnapshot() { return _gpGhostDetails.slice(); }

  // The View-all summary modal's contents (the host widget teleports this to
  // <body>, so the advisory card's containing block cannot trap the overlay).
  // PURE: it describes the `details` it is handed, not ambient state.
  function _gpGhostSummaryHtml(details, o) {
    o = o || {};
    var t = o.t || null;
    var items = details || [];
    // GP-6: each row now offers the SAME hand-off the pack rows do. The action
    // ADDRESSES ITSELF (`data-gp-add-closet-*`) rather than relying on an
    // ancestor row: a button in this teleported modal has no `.gp-item-missing`
    // ancestor by construction, so the ancestry resolution would have opened
    // the closet PANEL instead of the pre-filled create dialog.
    // GP-8: the row renders the action only while the pack is unconfirmed — a
    // closet write funnels through `_writeChecklist` and would silently reopen
    // the gear confirmation. The LIST still reports either way, which is the
    // honest fallback.
    var canCreate = o && o.canCreateCloset !== false;
    var addLbl = t ? (t('widget.gearpack.addToCloset', '+ Add to Closet') || '+ Add to Closet') : '+ Add to Closet';
    var rows = items.map(function (g) {
      var gName = g && g.name ? g.name : '';
      var act = (canCreate && gName)
        ? '<button type="button" class="gp-dpa gp-dpa-add gw-ghost-item-act" data-gp-action="open-gear-closet"'
          + ' data-gp-add-closet-name="' + _esc(gName) + '"'
          + ' data-gp-add-closet-cat="' + _esc((g && g.cat) || '') + '"'
          + ' data-gp-add-closet-wt="' + (Number(g && g.wt) || 0) + '"'
          // Interpolated HERE, not by the resolver: the pack's `t` is the
          // two-argument `_tGp`, so passing `{name}` through it would print the
          // placeholder literally.
          + ' aria-label="' + _esc(String(t
            ? t('widget.gearpack.addToClosetAria', 'Add {name} to your gear closet')
            : 'Add {name} to your gear closet').split('{name}').join(gName)) + '"'
          + '>' + _esc(addLbl) + '</button>'
        : '';
      return '<li class="gw-ghost-item">' +
        '<span class="gw-ghost-item-name">' + _esc(gName) + '</span>' +
        (g && g.cat ? '<span class="gw-ghost-item-cat">' + _esc(g.cat) + '</span>' : '') +
        '<span class="gw-ghost-item-wt">' + (g && g.wt ? _fmtWt(g.wt) : '--') + '</span>' +
        act +
      '</li>';
    }).join('');
    return '<div class="gw-ghost-modal" role="dialog" aria-modal="true" aria-labelledby="gp-ghost-title">' +
      '<div class="gw-ghost-head"><strong id="gp-ghost-title">Not in your gear closet</strong>' +
        '<button type="button" class="gw-ghost-close" data-gp-ghost-close aria-label="Close">&#10005;</button></div>' +
      '<p class="gw-ghost-sub">These items were packed for speed and exist only in this pack — add them to your gear closet when you get a chance.</p>' +
      '<ul class="gw-ghost-list">' + rows + '</ul>' +
    '</div>';
  }

  function _gpGhostDetailsCount() { return _gpGhostDetails.length; }

  function _buildBackpackAdvisory(filtered, packed) {
    var wornState = _getWornState();
    var bp = null;
    var bpWt = 0;
    var carriedG = 0;
    var otherPacked = 0;
    for (var i = 0; i < (filtered || []).length; i++) {
      var it = filtered[i];
      if (!it) continue;
      var nm = it._name || it.name || it.item || '';
      if (!packed || !_packedKeyHas(_packedKeySet(packed), nm)) continue;
      var itType = _wtType(it);
      if ((wornState[_checklistKeyFor(wornState, nm)] === true) || itType === 'worn') continue; // worn — not in the pack
      var wt = Number(it.weight || 0);
      if (wt <= 0) continue;
      // Identify the backpack via the shared _isCarryItem (explicit flag or
      // carry-layer classification — ONE source with the missing scan).
      if (_isCarryItem(it)) {
        bp = it;
        bpWt = wt;
        continue; // its weight counts below with the rest of the carried set
      }
      if (itType !== 'consumable') {
        carriedG += wt;
        otherPacked++;
      }
    }
    var capacityL = (bp && bp.capacityL != null && !isNaN(Number(bp.capacityL))) ? Number(bp.capacityL) : null;
    var comfortG = (bp && bp.comfortWeightG != null && !isNaN(Number(bp.comfortWeightG))) ? Number(bp.comfortWeightG) : null;
    var load = _baseWeightAdvice(filtered, packed);
    // The ultralight delta. It is engine-derived (both plans from the same
    // `strategyPlan` call, only the mode differs), so it cannot disagree with
    // the rows this card is sitting above. Shown ONLY under ultralight: from
    // any other mode "the delta" has no referent, and recommended is the
    // baseline rather than a comparison.
    var delta = null;
    try {
      delta = _strategyModeDelta(_gearMode(), null, null);
    } catch (_) { delta = null; }
    var deltaChip = delta ? _modeDeltaChip(delta) : '';
    // The NOT-IN-CLOSET warning is part of this card now, so a pack with only
    // ghost items and no backpack still gets its card rendered.
    var ghostRow = _ghostWarnRow(filtered, packed);
    if ((!bp || capacityL == null) && !load.chip && !deltaChip && !ghostRow) return '';

    var chips = [];
    if (load.chip) chips.push(load.chip);
    if (deltaChip) chips.push(deltaChip);
    var capLeft = '';
    var capRight = '';
    if (bp && capacityL != null) {
      var totalG = carriedG + bpWt; // the pack itself is carried too
      var capG = capacityL * 1000;
      var utilizationPct = capG > 0 ? (totalG / capG) * 100 : 0;
      var bpName = _esc(bp._name || bp.name || bp.item || 'Backpack');
      var capLabel = bpName + ' · ' + capacityL + ' L';
      capLeft = capLabel;
      capRight = '<b>' + Math.round(utilizationPct) + '%</b> used · ' + _fmtWt(totalG) + ' carried';
      // Nothing else packed yet — the fit advice is premature; show a neutral
      // "how it works" chip instead of a misleading 'comfy' or 'over-load'
      // call. The Base Pack Weight chip above already says the same thing in
      // that state, so it is not repeated.
      if (otherPacked === 0) {
        if (!load.chip) {
          chips.push('<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#128230;</span>' +
            '<span><b>' + capLabel + '</b> — pack your gear and this will flag when your kit is nearly full or over your comfort load.</span></div>');
        }
      } else {
        if (comfortG != null && totalG > comfortG) {
          var overG = totalG - comfortG;
          chips.push('<div class="gp-bp-chip gp-bp-chip--red"><span class="ic">&#127947;&#65039;</span>' +
            '<span><b>Over comfort load</b> — ' + _fmtWt(totalG) + ' carried exceeds your pack\'s ~' + _fmtWt(comfortG) + ' recommended load.</span>' +
            '<span class="right">+' + _fmtWt(overG) + '</span></div>');
        }
        if (utilizationPct > 90) {
          chips.push('<div class="gp-bp-chip gp-bp-chip--amber"><span class="ic">&#127777;&#65039;</span>' +
            '<span><b>Nearly full</b> — ~' + Math.round(utilizationPct) + '% of capacity used. Dense gear may need strapping outside.</span>' +
            '<span class="right">' + Math.round(utilizationPct) + '%</span></div>');
        } else if (utilizationPct > 0 && carriedG < capG * 0.2) {
          chips.push('<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#129718;</span>' +
            '<span><b>Consider a smaller pack</b> — only ' + _fmtWt(totalG) + ' for a ' + capacityL + ' L pack. A 20–30 L daypack may suit this trip.</span></div>');
        }
        if (chips.length === (load.chip ? 1 : 0)) {
          chips.push('<div class="gp-bp-chip gp-bp-chip--ok"><span class="ic">&#128230;</span>' +
            '<span><b>All in, comfy</b> — ' + _fmtWt(totalG) + ' carried is inside ' + _esc(capLabel) + '.</span></div>');
        }
      }
    } else {
      // No packed backpack to measure against: the caption states the load the
      // advice is about — the Base Pack Weight against its UL target.
      capLeft = _esc(_tR('widget.gearPack.advisory.baseWeight', 'Base Pack Weight'));
      capRight = '<b>' + _fmtWt(load.carryG) + '</b> ' + _esc(_tR('widget.gearPack.advisory.ofTarget', 'of the ' + (load.targetG / 1000).toFixed(1) + ' kg UL target'));
    }
    // Side-panel card (user request): the advisory is an OWN gc-card
    // sibling on the Edit Pack modal's right column — chrome comes from
    // .gc-card; .gp-bp-advisory only contributes the stacked layout so the
    // body checklist no longer hosts a second card chrome.
    //
    // The ▾ in the caption is the CANONICAL collapsible-card switch (user
    // request): the same `.br-card-toggle` class, the same markup builder and
    // the same wiring owner (js/card-toggle.mjs) as the Briefing and Active
    // Trip cards. GearPackWidget wires it right after it paints this markup
    // under its own key, `td_gp_backpack_advisory_expanded`, so collapsing
    // the pack advice never moves the summary cards beside it.
    return '<div class="gc-card gp-bp-advisory" data-gp-bp-advisory="1">' +
      '<div class="gp-bp-cap"><span>' + capLeft + '</span>' +
      '<span>' + capRight + '</span>' +
      cardToggleButtonHtml({
        ariaLabel: _esc(_tR('widget.gearPack.advisory.toggleAria', 'Collapse or expand the backpack advisory')),
        title: _esc(_tR('widget.gearPack.advisory.toggleTitle', 'Collapse/Expand'))
      }) +
      '</div>' +
      chips.join('') +
      ghostRow +
      '</div>';
  }

  function _buildItems(categorized, packed, wxCtx, missingItems, draft, isManual, activeFilter, opts) {
    // GP-6/GP-8: `opts` carries the closet hand-off's two runtime facts — the
    // i18n resolver for the `+ Add to Closet` copy, and whether creation is
    // allowed at all. Both default to today's behaviour when absent, so a
    // direct model/HTML call keeps rendering the action.
    opts = opts || {};
    var _tt = opts.t || function (_k, fb) { return fb; };
    var packedKeys = _packedKeySet(packed);
    var wornState = _getWornState();
    var html = '';
    var listOrder = _catOrder();
    var catNames = Object.keys(categorized).sort(function (a, b) {
      var ak = _catKey(a);
      var bk = _catKey(b);
      return (listOrder[ak] != null ? listOrder[ak] : 99) - (listOrder[bk] != null ? listOrder[bk] : 99);
    });

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      if (!_isCategoryAllowed(cn, draft)) continue;
      var items = categorized[cn] || [];
      // A few recommendations have a deliberate checklist display category
      // (Bivy is canonically Shelter but belongs beside the sleep system in
      // this view). The item's `category` remains canonical for persistence;
      // `_displayCategory` is presentation-only and prevents a duplicate row.
      var catMissing = (missingItems || []).filter(function(m) {
        return (m._displayCategory || _catOfItem(m)) === cn;
      });
      var isCatVisible = !activeFilter || activeFilter === 'all' || activeFilter === cn || _catKey(activeFilter) === _catKey(cn);
      // ALWAYS render every main category header — even a category with zero
      // items shows its header so the user can see the full category set
      // (user request: "always show all the main categories, no rules to
      // hide any of them for now").

      var catPacked = 0;
      var reqUnpacked = 0;
      for (var cii = 0; cii < items.length; cii++) {
        // Nothing is auto-packed (user rule): derived hydration rows count
        // toward the category total only when the user actually packed them.
        if (_packedKeyHas(packedKeys, items[cii]._name)) catPacked++;
        else if (items[cii]._badge === _tierWord('RECOMMENDED') || items[cii]._must === true) reqUnpacked++;
      }
      // Required-but-unentered: recommendation rows for this category that
      // aren't packed yet. A row with a CLOSET MATCH packs the owned item's
      // name (the same key its checkbox writes and the mount promotes), so the
      // counter, the row and the group button read ONE key per row — reading
      // the catalog name here reported an owned, packed match as still
      // "left".
      var recPending = 0;
      for (var cmi = 0; cmi < catMissing.length; cmi++) {
        if (_packedKeyHas(packedKeys, _recChecklistName(catMissing[cmi]))) continue;
        reqUnpacked++;
        recPending++;
      }
      // "Pack all" covers the whole category — the checklist rows AND its
      // recommendation rows, which is exactly what the counter above counts.
      // The label used to read `items` alone, so a category whose only
      // remaining row was a recommendation showed "Pack all" over packed rows
      // and then UNPACKED them (user report).
      var allDone = (items.length + catMissing.length) > 0 && catPacked === items.length && recPending === 0;
      var totalDisplayCount = items.length + catMissing.length;
      var leftCount = totalDisplayCount - catPacked;
      // gp-gcount state (user request): the badge reads "N packed · M left",
      // RED while required elements remain unpacked or nothing is packed,
      // GREEN once the whole category (including required) is packed,
      // neutral otherwise (partial progress with nothing required).

      var catLabel = _catLabel(cn);
      // Canonical subcategory sections (user request: the pack shows the same
      // subcategories as the closet/optimizer — INCLUDING empty ones — so a
      // manual-mode user can add gear to any slot and see at a glance what
      // the trip needs). Rows bucket into their canonical sub (stored
      // subcategory caption first, layer-class mapping second); rows that
      // match none (legacy/uncategorized) stay flat at the end exactly as
      // before. When the taxonomy has no subs for the category (Other,
      // legacy groups) the body renders flat unchanged.
      var canonSubs = [];
      try { var subTx = _tax(); if (subTx && typeof subTx.subs === 'function') canonSubs = subTx.subs(_catKey(cn)) || []; } catch (_) {}
      var subBuckets = {};
      var flatRows = '';
      html += '<div class="gp-group" data-gp-cat="' + _esc(cn) + '"' + (isCatVisible ? '' : ' style="display:none;"') + '>' +
        '<div class="gp-group-h" data-gp-toggle="' + _esc(cn) + '">' +            '<span class="gp-glabel"><span class="gp-gi">' + _catIcon(cn) + '</span>' + _esc(catLabel) +
            '<span class="gp-gcount' + (totalDisplayCount > 0 ? (catPacked === totalDisplayCount ? ' is-green' : (reqUnpacked > 0 || catPacked === 0 ? ' is-red' : '')) : '') + '">' + (totalDisplayCount > 0 ? catPacked + ' packed \u00b7 ' + leftCount + ' left' : totalDisplayCount + (totalDisplayCount === 1 ? ' item' : ' items')) + '</span></span>' +
          '<div class="gp-gright">' +
            (totalDisplayCount > 0 ? '<span class="gp-pack-btn" data-gp-pack-cat="' + _esc(cn) + '">' + (allDone ? '&#128230; Unpack all' : '&#128230; Pack all') + '</span>' : '') +
            '<span class="gp-add-icon" data-gp-focus-qa title="Add item" role="button" aria-label="Add item to ' + _esc(catLabel) + '">&#10010;</span>' +
            '<span class="gp-chevron gp-chev-open">&#9654;</span>' +
          '</div>' +
        '</div>' +
        '<div class="gp-group-body">';

      // Render missing mandatory recommendations first in category. These
      // rows mirror the real item rows (grams, worn/carry, swap) so a
      // recommended item that isn't in the closet reads like a pack row, not
      // a dead link. A recommendation the user already OWNS (closet match)
      // becomes a green-dashed "Pack" row showing the real item's weight +
      // worn/carry state; only truly-unowned requirements keep the amber
      // dashed "+ Add to Closet" row. Both variants carry the same compact
      // "⚠ REQUIRED" badge (reason as tooltip) — the in-closet vs missing state
      // is conveyed by the cb, row border, and action, not by a badge
      // (user report: a valid t-shirt in the closet was still flagged
      // NOT IN CLOSET).
      for (var mi = 0; mi < catMissing.length; mi++) {
        var m = catMissing[mi];
        var match = m._closetMatch || null;
        // The tooltip used to carry its OWN question: a boolean "is this a
        // worn-layer row" that the pill did not consult, and it had no third
        // state at all — so it said "Carried in pack" about a freeze-dried meal
        // that the pill was about to call something else. The tooltip now states
        // the ROLE the pill shows, from the same one answer.
        var mWt = match ? Number(match.weight || 0) : _typicalWeight(m);
        var _wo = _getWeightOverrides();
        if (_wo && _wo[m._name] != null) mWt = Number(_wo[m._name]) || 0;
        // Worn-pill identity: for a closet MATCH the pill reflects the real
        // closet item's worn state (user-cycle + weightType); for an unowned
        // recommendation it reflects the layer heuristic UNLESS the user
        // explicitly toggled it (wornState wins over the layer guess). The
        // pill is now a real button (user: "gp-worn-toggle is-worn is not
        // working — the button I mean") — it used to be an aria-hidden hint.
        var wornRowKey = match ? (match.name || match.item || '') : m._name;
        /* ONE resolver, for the pill AND the role this row plays. The pill used
           to read the worn map with a RAW index (`wornState[wornRowKey]`) while
           the packed row read it through `_checklistKeyFor` — two spellings of
           one lookup, so a row whose stored key was not byte-identical to its
           rendered name showed one Counts-As on the recommendation row and a
           DIFFERENT one the moment it was packed. `_countsAs` inside
           `_rowCountsAs` also prefers the stored choice over the item's own
           `weightType`, which is what lets a ghost keep what the reader picked
           for it.

           A recommendation row with no closet match has no item to carry a
           `weightType`, so the layer heuristic (`mWornCls`) is the ONLY default
           it has. `_rowCountsAs` is where that heuristic lives — ONE answer,
           asked here, by the pill's own cycle, and again when the row is packed
           and becomes a ghost. It is used ONLY as a fallback for a name with no
           stored choice, never to overrule one, which is what let a row read
           Worn on the recommendation and Carry the moment it was packed. */
        var mRowCountsAs = _rowCountsAs(wornRowKey, match || m, {
          hasClosetMatch: !!match,
          layerCls: m._layer && m._layer.cls
        });
        var mIsWorn = mRowCountsAs === 'worn';
        // The pill's own vocabulary (countsAsPill) — a worn-by-clothing row is
        // 'worn' even when the persisted Counts-As says 'carry'.
        var mPill = countsAsPill(mRowCountsAs);
        var mTitle = match
          ? 'In your gear closet — not packed. Click Pack to add it.'
          : 'Not found in your gear closet. Click to add. (' + (
              mRowCountsAs === 'worn' ? 'Worn on body'
                : mRowCountsAs === 'consumable' ? 'Eaten on the trip'
                  : 'Carried in pack')
            + (mWt ? ' · ~' + _fmtWt(mWt) + ' typical' : '') + ')';
        // Three-tier badges (user spec): red ⚠ REQUIRED for mandatory items,
        // yellow ✦ RECOMMENDED for auto-recommended, purple NOT IN CLOSET
        // for items the user doesn't own. The row carries the matching tint
        // + border (gp-item-rec / gp-item-missing). The
        // reason stays available as the badge tooltip.
        // Multiple badges (user request): a NOT-IN-CLOSET row that is also
        // an essential (REQUIRED) requirement carries BOTH — the red
        // essential badge next to the purple identity badge (same pairing
        // the optimizer's suggestion chips show: REQUIRED + NOT IN CLOSET).
        // ONE tier: RECOMMENDED (user request: "there is not really a
        // distinction between required and recommended … let's do it here
        // too"). The rows still carry the engine's `_must` flag, so nothing
        // downstream loses the signal — the vocabulary just stops printing it
        // as a second, competing label. NOT IN CLOSET stays a SEPARATE badge:
        // that one is a fact about the closet, not a severity, which is why it
        // survives when the severity word does not.
        var badgeHtml = _recBadge(m._reason) +
          (!match
            ? '<span class="gp-badge gp-badge-missing" title="' + _esc(m._reason) + '"><span class="gop-b-miss-ico" aria-hidden="true"></span> NOT IN CLOSET</span>'
            : '');
        // Speed path (user request): NOT-IN-CLOSET recommendations can be
        // packed DIRECTLY without creating the item first — the row packs the
        // ghost item (typical weight) and the weight widget warns. "+ Add to
         // Closet" stays as the secondary action for users who want to create
         // it properly.
         // The row carries a dedicated checkbox (data-gp-cb-pack) for packing;
        // tapping the row itself does NOT pack/unpack — only the checkbox does.
        // A recommendation is displayed in its canonical category — the bivy
        // in Shelter, like the closet and the optimizer show it. It used to be
        // re-homed into Sleep and captioned 'Bag', which is what left the
        // Shelter card with accessories only on a hot night.
        var mSubTxt = _subCaption(match || m) || (m._layer && m._layer.label) || '';
        // Tier row class is exclusive: owned recs tint amber (gp-item-rec),
        // unowned tint purple (gp-item-missing) — never both, or the later
        // CSS rule would win and paint an owned row purple.
        var mSub = _rowSub(match || m, true, canonSubs);
        // Popover category chrome (user: item details lacked badges/icons/
        // color grading): the recommendation's OWN category icon + label in
        // the canonical category color, and the subcategory caption in the
        // layer color (same palette as the row's layer strip).
        var mCatKey = m._displayCategory || _catOfItem(match || m);
        var mCatLbl = _catLabel(mCatKey);
        var mCatIco = _catIcon(mCatKey);
        var mCatClr = _catColor(mCatKey);
        // The row CLASS keeps its identity contract: an unowned
        // recommendation is ALWAYS `.gp-item-missing` (purple tint + the
        // pulse + the closest() target the Add-to-Closet flow resolves),
        // while an owned match carries the tint of the tier it states — red
        // for REQUIRED, amber for RECOMMENDED.
        var mRowHtml = '<div class="gp-item' + (match ? ' gp-item-rec' : ' gp-item-missing') + '" data-gp-missing="' + _esc(m._name) + '" data-gp-missing-cat="' + _esc(_catOfItem(match || m)) + '" title="' + _esc(mTitle) + '" style="--gp-layer-color:' + m._layer.color + '">' +
          // The layer colour travels as a CUSTOM PROPERTY, not as a per-layer
          // CSS class. It used to be both: the strip carried an inline
          // `background` AND a `gp-ls-<cls>` class, and thirteen hand-written
          // per-layer rules copied the colour onto the row's caption. That
          // family had drifted from GearPackCore's LAYERS (31 classes, counted):
          // only 11 had a rule, so twenty captions stayed untinted beside a
          // coloured strip, and two rules named classes LAYERS no longer has.
          // Reading the colour from the SAME LAYERS entry removes the second
          // copy, so it cannot go stale.
          //
          // It sits on the ROW, not on the strip: the strip and the caption are
          // SIBLINGS, and a custom property inherits DOWN a subtree only, so a
          // property set on the strip is out of scope for the caption beside
          // it. On the row both reach it.
          '<span class="gp-layer-strip" data-gp-layer="' + m._layer.cls + '"></span>' +
          // The item's OWN visual, not the category's — the same `_itemVisual`
          // the quick-add results and the pack rows resolve through. It read
          // only `photo` before, so an item stored under `imgUrl`/`image` (or
          // carrying an `emoji`/`icon` instead of a photo) fell through to the
          // category glyph: two backpacks in one closet both read 🎒 (user
          // report). An unowned recommendation keeps its engine-supplied
          // `m._thumb` — that is a suggestion's OWN glyph, not a fallback.
          '<span class="gp-thumb">' + (match ? _itemVisual(match, mCatKey, { cls: 'gp-item-visual' }) : m._thumb) + '</span>' +
          // Uniform pack checkbox (mockup): white box that turns green + ✓
          // once packed. No data-gp-cb here — the tap bubbles to the row's
          // action (Pack the owned closet item / Pack the missing one), the
          // same path as clicking the row or its CTA button.
          '<div class="gp-cb" role="checkbox" aria-checked="false" tabindex="0" data-gp-cb-pack="1" aria-label="' + (match ? 'Pack ' + _esc(match.name || match.item) : 'Pack ' + _esc(m._name)) + ' — ' + _esc(m._reason) + '"></div>' +
          '<div class="gp-info">' +
            '<span class="gp-name"><span class="gp-name-txt">' + _esc(match ? (match.name || match.item) : m._name) + '</span> ' + badgeHtml + '</span>' +
            '<span class="gp-sub">' + _esc(mSubTxt) + '</span>' +
          '</div>' +
          '<span class="gp-worn-toggle' + mPill.cls + '" data-gp-worn="' + _esc(wornRowKey) + '"' + (!match ? ' data-gp-worn-simple="1"' : '') + ' title="Counts As: ' + _esc(mPill.word) + ' \u2014 click to change">' + mPill.label + '</span>' +
           '<span class="gp-weight" data-gp-wt-name="' + _esc(m._name) + '" data-gp-wt="' + (Number(mWt || 0)) + '">' + (mWt ? (match ? _fmtWt(mWt) : '~' + _fmtWt(mWt)) : '--') + '</span>' +
          '<div class="gp-detail-pop detail-hover gid-pop" hidden>' +
            _detailPopover({
              name: match ? (match.name || match.item) : m._name,
              badgeHtml: badgeHtml,
              closeHtml: '<button type="button" class="dh-close gp-dp-close" data-gp-detail-close aria-label="Close details">\u2715</button>',
              photoHtml: match ? _itemVisual(match, mCatKey) : m._thumb,
              url: match && match.url,
              // Subcategory moved OUT of the unowned tags row into the
              // colored meta line — it previously rendered twice (tags chip
              // + meta, user: "item details repeats the subcategory").
              tagsHtml: match ? _tagChips(match, 'In Closet') : '<span class="dh-tag">Recommendation</span>',
              tempHtml: _tempChipHtml(match ? match : m),
              // Category + subcategory BADGES (user: "the ACTIVE could be a
              // badge with an icon (subcategory) we need the category
              // (clothing) as well before the active") — same gid-badge
              // treatment as the optimizer popover; category carries the
              // canonical category color, sub carries the layer strip color.
              // Weight moves to the RIGHT in the bigger display font, the
              // reason stays left. The sub is NO LONGER a tags chip (it
              // would repeat the badge).
              metaHtml:
                '<div class="gid-tax">' +
                  '<span class="gid-badge gid-badge-cat" style="color:' + _esc(mCatClr) + ';background:' + _hexA(mCatClr, 0.12) + ';border-color:' + _hexA(mCatClr, 0.35) + ';">' + mCatIco + ' ' + _esc(mCatLbl) + '</span>' +
                  (mSubTxt ? '<span class="gid-badge gid-badge-sub" style="color:' + _esc(m._layer && m._layer.color) + ';background:' + _hexA(m._layer && m._layer.color, 0.10) + ';border-color:' + _hexA(m._layer && m._layer.color, 0.30) + ';">' + (LAYER_ICOS[m._layer && m._layer.cls] || '📦') + ' ' + _esc(mSubTxt) + '</span>' : '') +
                '</div>' +
                '<div class="gid-meta-row">' +
                  '<span class="gid-meta-left">&#9888;&#65039; ' + _esc(m._reason || 'Auto-flagged') + '</span>' +
                  (mWt ? '<span class="gid-wt">' + (match ? _fmtWt(mWt) : '~' + _fmtWt(mWt)) + '</span>' : '') +
                '</div>' +
                // A recommendation the user already OWNS (closet match) gets
                // the same green in-your-closet badge as owned rows; truly
                // unowned rows keep the purple NOT-IN-CLOSET badge instead.
                (match ? '<span class="gid-closet"><span class="gid-closet-ico" aria-hidden="true"></span> In your closet</span>' : ''),
              actionsHtml:
                '<button type="button" class="swap gp-dpa gp-dpa-swap" data-gp-missing-swap="' + _esc(m._name) + '">&#128260; Swap</button>' +
                (match ? '<button type="button" class="pack gp-dpa gp-dpa-pack" data-gp-pack="' + _esc(match.name || match.item) + '" data-gp-pack-cat="' + _esc(match.category || 'Clothing') + '" data-gp-pack-wt="' + (Number(match.weight || 0)) + '">&#128229; Pack</button>' : (opts.canCreateCloset === false ? '' : '<button type="button" class="add gp-dpa gp-dpa-add" data-gp-action="open-gear-closet">' + _esc(_tt('widget.gearpack.addToCloset', '+ Add to Closet')) + '</button>'))
            }) +
          '</div>' +
        '</div>';
        if (mSub) {
          if (!subBuckets[mSub]) subBuckets[mSub] = { missing: '', items: '', missingN: 0, itemsN: 0 };
          subBuckets[mSub].missing += mRowHtml;
          subBuckets[mSub].missingN++;
        } else {
          flatRows += mRowHtml;
        }
      }

      for (var i3 = 0; i3 < items.length; i3++) {
        var g = items[i3];
        if (!g || !g._name) continue;
        // Derived hydration rows (Water/Food/Electrolytes) are computed from
        // the HydrationScenario service (cyan AUTO badge = plan-calculated
        // amounts), but packed state is USER-controlled like every other row
        // — nothing is auto-packed (user rule).
        var isPacked = _packedKeyHas(packedKeys, g._name);
        var wtStr = (g.weight != null) ? _fmtWt(Number(g.weight)) : '--';
        // Three-tier badges (user spec): red REQUIRED / yellow RECOMMENDED /
        // purple NOT IN CLOSET — the row tint + border matches the badge.
        // Manual mode recommends nothing (optimizer parity: the matrix shows
        // no rec badges on owned picks either), so the yellow RECOMMENDED
        // badge + its row tint are suppressed there.
        var badgeHtml = '';
        var tierCls = '';
        if (g._derivedHydration) {
          badgeHtml = '<span class="gp-badge gp-badge-auto" title="Calculated from your Hydration &amp; Nutrition plan \u2014 amounts follow the side card; tick the row to pack it">AUTO</span>';
          tierCls = ' gp-item-auto';
        }
        // Ghost-packed rows (packed NOT-IN-CLOSET recommendations) keep the
        // purple NOT-IN-CLOSET badge + tint — the item is still not in the
        // closet, and packing it must NOT flip it to RECOMMENDED (user: "if
        // something is not in closet and we pack it, don't change the badge
        // to recommended"). The badge tooltip repeats the reason.
        // The AUTO-derived branch is exclusive: derived rows never fall
        // through to the ghost/must/auto chain (their _badge is 'auto').
        else if (g._ghost) {
          // Ghost-packed rows keep the tier their recommendation row carried
          // plus the purple NOT IN CLOSET identity; owned tiered rows keep the
          // yellow badge. ONE rule, shared with the Packed Items Summary — see
          // `_packedRowBadges`, which exists because the two drifted apart and
          // the summary ended up printing half a rule.
          var packedBadges = _packedRowBadges(g);
          badgeHtml = packedBadges.html;
          tierCls = packedBadges.cls;
        }
        // Both engine tiers land on the same badge, and the `!isManual` gate
        // is gone: it made the distinction half-dead exactly where the user hit
        // it — a MANUAL pack could show red REQUIRED but never the yellow
        // RECOMMENDED next to it, so there was nothing to distinguish FROM.
        // An untiered row (the user's own gear, no engine verdict) still gets
        // no badge: this removes a severity, it does not badge every row.
        else if (g._badge === _tierWord('RECOMMENDED') || g._badge === _tierWord('OPTIONAL')) {
          var recBadges = _packedRowBadges(g);
          badgeHtml = recBadges.html;
          tierCls = recBadges.cls;
        }
        var lyr = _layer(g);
        // Real category · subcategory caption (user): the item's own
        // taxonomy beats the layer heuristic label (e.g. 'Clothing · Active
        // Layer' instead of 'Accessory · Detail'); layer label is the
        // fallback for items without a subcategory. Carries the category
        // tint (same canonical color as the Gear Category widgets).
         var subTxt = _subCaption(g) || lyr.label;
        // weightType / markedAsWeightType may be numeric (canonical closet
        // shape: 1 = worn, 2 = consumable) or strings ('worn'/'carry').
        // _wtType maps the numeric forms (1 → worn) matching the Gear Closet
        // and never crashes on a non-string flag (seen: WidgetRegistry
        // mountProfile threw on (1).toLowerCase).
        var countsAsType = _countsAs(g._name, g);
        var isWorn = countsAsType === 'worn';

        // Counts-as pill (user request): EVERY item shows how it counts
        // toward the pack — Carry (🎒 backpack), Worn (👕), Consumable (🍵) —
        // matching the weight-breakdown palette instead of a Pack/Worn toggle.
        // Clicking cycles Carry → Worn → Consumable. The vocabulary is
        // `countsAsPill`, shared with the pack list row so the two cannot drift.
        var countsAsP = countsAsPill(countsAsType);
        var wornBtnHtml =
          '<span class="gp-worn-toggle' + countsAsP.cls + '" data-gp-worn="' + _esc(g._name) + '" title="Counts As: ' + _esc(countsAsP.word) + ' — click to change">' +
            countsAsP.label +
          '</span>';

        var gSub = _rowSub(g, false, canonSubs);
        // Popover category chrome (user: item details lacked badges/icons/
        // color grading): category icon + label in the canonical category
        // color, subcategory caption in the layer color (the row's strip
        // palette). Real item tags stay in the tags row; the subcategory is
        // NO LONGER the no-tags fallback chip (it would repeat the meta line).
        var gCatKey = _catOfItem(g);
        var gCatLbl = _catLabel(gCatKey);
        var gCatIco = _catIcon(gCatKey);
        var gCatClr = _catColor(gCatKey);
        var gHasRealTags = (Array.isArray(g.tags) && g.tags.length > 0)
          || (typeof g.tags === 'string' && String(g.tags).trim() !== '');
        var gRowHtml = '<div class="gp-item' + tierCls + (isPacked ? ' gp-checked' : '') + (isWorn ? ' is-worn' : '') + '" data-gp-item="' + _esc(g._name) + '"' + (g._derivedHydration ? ' data-gp-derived-hydration="1"' : '') + ' style="--gp-layer-color:' + lyr.color + '">' +
          // The layer colour travels as a custom property (see the missing-item
          // row above) so the strip and its caption read ONE LAYERS entry
          // rather than a hand-written per-layer rule that can drift from it.
          '<span class="gp-layer-strip" data-gp-layer="' + lyr.cls + '"></span>' +
          // ONE owner for "what does this item look like": `_itemVisual`
          // resolves photo → emoji/icon → category glyph, and accepts every
          // photo key the closet stores (photo/imgUrl/imageUrl/image) rather
          // than `photo` alone. The row hand-rolled its own <img> from
          // `g.photo` only, so an item whose picture lived under another key —
          // or which had an emoji and no photo — showed the 🎒 category glyph
          // on a row the user owns (user report). The popover below now reads
          // the SAME resolution, so a row and its own detail card cannot show
          // two different pictures of one item.
          '<span class="gp-thumb">' + _itemVisual(g, gCatKey, { cls: 'gp-item-visual' }) + '</span>' +
          // Named, like its sibling two blocks up (the recommendation row
          // `data-gp-cb-pack`): a `role="checkbox"` with no accessible name is an
          // unnamed control to a screen reader, and this row shipped one on
          // every pack item.
          '<div class="gp-cb" role="checkbox" aria-checked="' + (isPacked ? 'true' : 'false') + '" tabindex="0" data-gp-cb="" aria-label="' + _esc('Pack ' + String(g._name == null ? '' : g._name)) + '">' +
            (isPacked ? '<span class="gp-cb-check">&#10003;</span>' : '') +
          '</div>' +
          '<div class="gp-info">' +
            '<span class="gp-name"><span class="gp-name-txt">' + _esc(g._name) + '</span> ' + badgeHtml + '</span>' +
            '<span class="gp-sub">' + _esc(subTxt) + '</span>' +
          '</div>' +
          wornBtnHtml +
          '<span class="gp-weight" data-gp-wt-name="' + _esc(g._name) + '" data-gp-wt="' + (Number(g.weight) || 0) + '">' + wtStr + '</span>' +
          '<div class="gp-detail-pop detail-hover gid-pop" hidden>' +
            _detailPopover({
              name: g._name,
              badgeHtml: badgeHtml,
              closeHtml: '<button type="button" class="dh-close gp-dp-close" data-gp-detail-close aria-label="Close details">\u2715</button>',
              photoHtml: _itemVisual(g, gCatKey),
              url: g.url,
              tagsHtml: gHasRealTags ? _tagChips(g, subTxt) : '',
              tempHtml: _tempChipHtml(g),
              // Category + subcategory BADGES (same treatment as the
              // optimizer popover): category in the canonical category
              // color, sub in the layer strip color + its icon. Weight
              // moves to the RIGHT in the bigger display font; brand stays
              // left. Owned rows close with the green in-your-closet badge.
              metaHtml:
                '<div class="gid-tax">' +
                  '<span class="gid-badge gid-badge-cat" style="color:' + _esc(gCatClr) + ';background:' + _hexA(gCatClr, 0.12) + ';border-color:' + _hexA(gCatClr, 0.35) + ';">' + gCatIco + ' ' + _esc(gCatLbl) + '</span>' +
                  (subTxt ? '<span class="gid-badge gid-badge-sub" style="color:' + _esc(lyr && lyr.color) + ';background:' + _hexA(lyr && lyr.color, 0.10) + ';border-color:' + _hexA(lyr && lyr.color, 0.30) + ';">' + (LAYER_ICOS[lyr && lyr.cls] || '📦') + ' ' + _esc(subTxt) + '</span>' : '') +
                '</div>' +
                '<div class="gid-meta-row">' +
                  (g.brand ? '<span class="gid-meta-left">&#127991;&#65039; ' + _esc(g.brand) + '</span>' : '<span class="gid-meta-left"></span>') +
                  '<span class="gid-wt">' + wtStr + '</span>' +
                '</div>' +
                // OWNED rows only. A ghost IS a packed NOT-IN-CLOSET
                // placeholder, so this line contradicted the NOT IN CLOSET badge
                // printed directly above it in the same popover — measured on
                // the built app, every packed placeholder read "NOT IN CLOSET"
                // and "In your closet" at once. The sibling sites already guard
                // this (the recommendation row on `match`, the quick-add row
                // because its subject IS a closet candidate); this copy was the
                // one that never got the guard.
                (g._ghost ? '' : '<span class="gid-closet"><span class="gid-closet-ico" aria-hidden="true"></span> In your closet</span>') +
                // MUST items explain WHY (user: "if an item is a must we need
                // to add to the item details the reason"). Ghost-packed
                // essentials carry _must; owned rows carry the rules badge.
                ((g._badge === _tierWord('RECOMMENDED') || g._must === true) ? '<br><span class="dh-reason">&#9888;&#65039; ' + _esc(_mustReason(g, wxCtx)) + '</span>' : ''),
              fullHtml: '<button type="button" class="dh-detail-btn" data-gp-detail-full="' + _esc(g._name) + '">&#128203; Full Details</button>',
              actionsHtml:
                '<button type="button" class="swap gp-dpa gp-dpa-swap" data-gp-swap="' + _esc(g._name) + '">&#128260; Swap</button>' +
                // Ghost rows (packed NOT-IN-CLOSET placeholders) offer
                // "+ Add to Closet" instead of "Edit" — the item isn't in the
                // closet, so editing a non-existent row is the wrong action;
                // promoting it to the closet is the correct one (user review:
                // "when a new closet item is created from a ghost via
                // '+ Add to Closet', reuse the ghost name and delete the
                // ghost map entry immediately"). Same open-gear-closet seam
                // as the missing-row button; the handler resolves the name
                // via data-gp-item and the save callback clears the ghost
                // map entry on the spot.
                (g._ghost
                  ? (opts.canCreateCloset === false
                    ? ''
                    : '<button type="button" class="add gp-dpa gp-dpa-add" data-gp-action="open-gear-closet">' + _esc(_tt('widget.gearpack.addToCloset', '+ Add to Closet')) + '</button>')
                  : '<button type="button" class="edit gp-dpa gp-dpa-edit" data-gp-edit="' + _esc(g._name) + '">&#9999;&#65039; Edit</button>') +
                '<button type="button" class="unpin gp-dpa gp-dpa-remove" data-gp-delete="' + _esc(g._name) + '">&#10005; Remove</button>'
            }) +
          '</div>' +
        '</div>';
        if (gSub) {
          if (!subBuckets[gSub]) subBuckets[gSub] = { missing: '', items: '', missingN: 0, itemsN: 0 };
          subBuckets[gSub].items += gRowHtml;
          subBuckets[gSub].itemsN++;
        } else {
          flatRows += gRowHtml;
        }
      }

      // Render the canonical subcategory sections in taxonomy order. Missing
      // rows render before owned rows inside each section (the pack's
      // recommendation-first flow). The "+ Add gear" chip row renders at
      // the BOTTOM of the group and only for canonical subcategories that
      // have no rows yet; a populated subcategory is already represented by
      // its section, so repeating it as a chip is noise. Rows that matched
      // no canonical sub (legacy/uncategorized) stay flat below the sections,
      // exactly as before.
      if (canonSubs.length) {
        // Non-empty subs render as sections (header + rows). They are NOT
        // stacked with duplicate sub-header rows (user: "we don't need the
        // gp-sub-h"): every row already carries its subcategory caption, so
        // the header was duplicate chrome pushing the list down. Empty subs
        // collapse into the ONE compact horizontal chip row at the bottom of
        // the category — each chip is the "+ Add gear to this sub"
        // affordance itself, so there is no duplicate header+row pair and no
        // vertical waste.
        var addChips = '';
        for (var ss = 0; ss < canonSubs.length; ss++) {
          var sLabel = canonSubs[ss];
          var bucket = subBuckets[sLabel];
          if (bucket && (bucket.missing || bucket.items)) {
            html += '<div class="gp-sub-sec" data-gp-sub="' + _esc(sLabel) + '">' +
              bucket.missing + bucket.items +
            '</div>';
          } else {
            // Only empty subcategories need an add chip. Populated ones are
            // already visible above, so listing them again makes the row
            // look like a duplicate category index.
            addChips += '<button type="button" class="gp-sub-chip" data-gp-add-sub="' + _esc(sLabel) + '" title="Add gear to ' + _esc(sLabel) + '" aria-label="Add gear to ' + _esc(sLabel) + '">&#10010; ' + _esc(sLabel) + '</button>';
          }
        }
        // The row is ALSO a jump-to-quick-add target (user: tapping the
        // empty-sub row should scroll to and focus the quick add from gear
        // closet — the row sits at the bottom of a long category, so
        // tapping it brings the search bar into view). Chips inside still
        // open the create dialog; tapping the row background jumps to the
        // search input.
        // Appended to flatRows so the chip bar is the LAST element of the
        // group — sections first, then any legacy/uncategorized flat rows,
        // THEN the compact "+ Add gear" row, when at least one sub is empty.
        if (addChips) {
          flatRows += '<div class="gp-sub-empty-row" data-gp-qa-jump>' + addChips + '</div>';
        }
      } else if (!flatRows) {
        // A group with NO canonical subcategories and NO rows rendered a
        // literally EMPTY body — `<div class="gp-group-body"></div>` — because
        // the chip row above is gated on `canonSubs.length`, and the header's
        // "Pack all" is gated on `items.length`. So the two affordances that
        // could have filled it were each suppressed by the other's condition:
        // a dead end the user can only leave by collapsing the group (user
        // report: the Backpack group "is missing something similar to
        // <div class="gp-sub-empty-row">"). `Backpack` and `Other` are the two
        // categories that land here — neither is a GearTaxonomy member, so
        // `subs()` answers [] for both.
        //
        // The row is the SAME component (one rule, one style, one tap target):
        // `.gp-sub-empty-row` + `data-gp-qa-jump`, so tapping its background
        // jumps to quick-add through the existing handler. The chip carries
        // `data-gp-add-cat` and NOT `data-gp-add-sub` — a subcategory filter of
        // "Backpack" would search a subcategory that does not exist and return
        // nothing, which is how an add affordance becomes a dead control.
        flatRows += '<div class="gp-sub-empty-row" data-gp-qa-jump>' +
          '<button type="button" class="gp-sub-chip" data-gp-add-cat="' + _esc(cn) + '"' +
          ' title="Add gear to ' + _esc(catLabel) + '"' +
          ' aria-label="Add gear to ' + _esc(catLabel) + '">&#10010; Add gear</button>' +
        '</div>';
      }
      html += flatRows;
      html += '</div></div>';
    }
    return html || '<div class="gp-empty">No weather-relevant gear found. Add gear in the Gear Closet.</div>';
  }

  function _buildQuickAddBar() {
    // The search component (.gp-qa-wrap) owns the icon + input + embedded
    // clear button — one unit, like the canonical search fields. The Gear
    // Closet / Gear Optimizer panel shortcuts moved up to the strategy bar
    // (_getGearShortcutsHtml — user request); the context pill stays as a
    // bar sibling.
    return '<div class="gp-quick-add-bar">' +
      '<div class="gp-qa-wrap">' +
        // Two paths in one bar (user: "it is a search and you can also add
        // elements to your gear pack directly without gear closet"): type to
        // SEARCH your closet, or type a NEW name to pack it directly as a
        // not-in-closet placeholder — the placeholder says both.
        '<span class="gp-qa-icon" aria-hidden="true">&#128269;</span>' +
        '<input type="text" class="gp-qa-input search-input-canonical" placeholder="Search gear closet, or type to add new\u2026" autocomplete="off" aria-label="Search gear closet, or type to add a new item to your checklist" />' +
        // Embedded clear ✕: absolutely positioned over the input's reserved
        // right padding (the canonical input reserves 40px), so it travels
        // with the search component instead of sitting between bar items.
        '<button type="button" class="gp-qa-clear" hidden aria-label="Clear search">\u2715</button>' +
      '</div>' +
      // Trip-fit toggle (user request): a permanent switch LEFT of the
      // context pill — same pill chrome, never removable. ON (default)
      // filters results to the trip's activity × best-for temperature band
      // via GearKit.matchForBandActivity; OFF shows the whole closet.
      // State lives in the widget (td_gear_qa_relevance); this builder only
      // ships the shell the mount paints.
      '<button type="button" class="gp-qa-rel" data-gp-qa-rel aria-pressed="true" title="Only gear that fits this trip’s activity and temperature" aria-label="Trip fit filter — only gear that fits this trip’s activity and temperature">🎯 Trip fit</button>' +
      // Context pill (user request): when the search opens from a sub-chip or
      // a group ✕, a clearable pill shows the destination category (+ sub)
      // and filters the results to that category; clicking it (or its ✕)
      // clears back to the unfiltered search. Filled by _renderQaPill.
      '<button type="button" class="gp-qa-pill" data-gp-qa-pill-clear hidden aria-label="Clear category filter"></button>' +
      '<div class="gp-qa-results" hidden>' +
        '<div class="gp-qa-empty" hidden>No matching items in your gear closet.</div>' +
      '</div>' +
    '</div>';
  }

  function _getGearShortcutsHtml() {
    var closetOn = true;
    var optimizerOn = true;
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        closetOn = window.globalIsPluginEnabled('gear-closet') || window.globalIsPluginEnabled('gear');
        optimizerOn = window.globalIsPluginEnabled('gear-optimizer') || window.globalIsPluginEnabled('optimizer');
      } else if (typeof window !== 'undefined' && window.localStorage) {
        if (window.localStorage.getItem('plugin_gear-closet') === 'false' || window.localStorage.getItem('plugin_gear') === 'false') closetOn = false;
        if (window.localStorage.getItem('plugin_gear-optimizer') === 'false' || window.localStorage.getItem('plugin_optimizer') === 'false') optimizerOn = false;
      }
    } catch (_) {}
    var html = '';
    if (closetOn) {
      html += '<button type="button" class="gp-qa-panel" data-gp-action="open-gear-closet" title="Open your full Gear Closet" aria-label="Open your full Gear Closet">&#128230;</button>';
    }
    if (optimizerOn) {
      html += '<button type="button" class="gp-qa-panel" data-gp-action="open-gear-optimizer" title="Open the full Gear Optimizer matrix" aria-label="Open the full Gear Optimizer matrix">&#9881;&#65039;</button>';
    }
    return html;
  }

  // ── V3 parity: swap drawer + mobile summary state ─────────────────────
  // The drawer is a SWAP surface (row 🔄 → replace an item). The group-header
  // ✚ focuses the quick-add search prefilled with the category instead.

  // ── The collapsed card's ONE reading ───────────────────────────────────
  // The mini preview states the PACK's state and nothing else (user request:
  // "the mini version should just say if the user has packed and how many or
  // it not and still need to confirm gear, and or if x recommended items are
  // still not packed"). It used to state a PERCENTAGE, a weight and a progress
  // BAR as well — three more numbers than the mini contract's 28px row can
  // carry, and the percentage's reserved 34px column (.gp-mini-pct) pushed the
  // actual reading ~65px right of the card's content edge, which is what the
  // "content is not offset the outer container" report is about. So the row is
  // the icon, then the reading, then AT MOST ONE note line, and the bar is
  // gone from the markup (it was `display:none` in mini state, so it was dead
  // weight in every collapsed card).
  //
  // The note states what the count alone cannot: an UNCONFIRMED checklist, and
  // — in a strategy-driven pack only — how many of the ENGINE's recommended
  // items are still unpacked. `recommendedMissing` is the caller's
  // already-mode-gated count (the missing scan is empty in Manual mode), so
  // "recommended items" can never be claimed for a manual list.
  //
  // ONE builder for BOTH surfaces: the interactive checklist and the
  // read-only summary render this same frame, so a collapsed Gear Pack can
  // never differ between them.
  function gpMiniReading(o) {
    o = o || {};
    var t = typeof o.t === 'function' ? o.t : function (k, fb) { return fb; };
    var total = Math.max(0, Number(o.total) || 0);
    var packed = Math.max(0, Number(o.packed) || 0);
    var label = total === 0
      ? t('widget.gearpack.badgeEmpty', 'No items yet')
      : (packed > 0
        ? packed + '/' + total + ' packed'
        : t('widget.gearpack.miniNonePacked', 'Nothing packed yet'));
    var notes = [];
    if (o.confirmNeeded) notes.push(t('widget.gearpack.miniUnconfirmed', 'Gear not confirmed yet'));
    var recMissing = Math.max(0, Number(o.recommendedMissing) || 0);
    if (recMissing > 0) {
      // {n} is a COUNT, interpolated here (the caller's resolver is a plain
      // key lookup) — the only interpolation this reading does.
      notes.push(t('widget.gearpack.miniRecommendedMissing', '{n} recommended items not packed')
        .replace(/\{n\}/g, String(recMissing)));
    }
    return {
      label: label,
      note: notes.join(' · '),
      // The unconfirmed state is the one that blocks Start Trip, so it is the
      // one that earns the attention colour.
      noteCls: o.confirmNeeded ? ' gp-mini-note--warn' : ''
    };
  }

  function gpMiniPreviewHtml(o) {
    o = o || {};
    var reading = gpMiniReading(o);
    return '<div class="widget-mini-preview gearpack-mini" data-gp-mini="1">' +
        '<div class="gp-mini-row">' +
          '<span class="mp-ico" aria-hidden="true">' + (o.icon || '&#127754;') + '</span>' +
          '<span class="gp-mini-info">' +
            '<span class="gp-mini-label">' + _esc(reading.label) + '</span>' +
            (reading.note
              ? '<span class="gp-mini-note' + reading.noteCls + '">' + _esc(reading.note) + '</span>'
              : '') +
          '</span>' +
        '</div>' +
      '</div>';
  }

  // Shared chrome for BOTH summary cards: the standard widget header (the
  // registry preserves .w-h in mini state) + the compact mini preview. One
  // frame means the collapsed card can never differ between v1 and v2.
  // `t` is the caller's string resolver (GearPackWidget._tGp) and `mini` the
  // collapsed reading's extra state (confirmNeeded / recommendedMissing); an
  // empty checklist states its own copy instead of a vacant "0/0 packed"
  // (user request: the badge and the Weight card's confirm button must read
  // properly when the checklist holds nothing).
  function _gpSummaryFrame(metaTxt, metaCls, totalCount, packedCount, t, mini) {
    mini = mini || {};
    return '<div class="w-h"><span class="w-emoji" aria-hidden="true">🎒</span>' +
        '<span class="w-title" id="gp-widget-title">Gear Pack</span>' +
        '<span class="w-meta' + metaCls + '">' + metaTxt + '</span>' +
        '<span class="widget-actions"><button type="button" class="gp-summary-edit-btn" data-gp-action="edit-pack" aria-label="Edit pack list">&#9999;&#65039; Edit Pack</button></span>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — the collapsed reading, shown
      // when the card is collapsed in a secondary-grid slot (the AT canvas
      // collapses secondary-grid widgets via setWidgetState('mini')). The
      // interactive checklist carries .w-h + .widget-mini-preview, so the
      // registry preserves them; this summary card has NEITHER, so without
      // this block EVERY child would be hidden and the card would vanish
      // from the canvas (user report: gear pack missing on the active trip).
      gpMiniPreviewHtml({
        icon: '&#127754;', t: t, total: totalCount, packed: packedCount,
        confirmNeeded: !!mini.confirmNeeded,
        recommendedMissing: mini.recommendedMissing
      });
  }

  // ── Gear Pack v2 (trip-specific status card) ─────────────────────────────
  //
  // Trip-specific pack STATUS card, rendered ONLY into the Active Trip's
  // #slot-gearpack-at while the trip is live (the gate lives in
  // GearPackWidget._mountGearPackSummary — every other surface keeps v1).
  // Where v1 states closet-wide metric tiles + category chips, v2 states what
  // THIS trip's pack actually holds: completion status, weight by role, the
  // items under each role, the REQUIRED items still missing, and the closet
  // items this trip's own rules keep out of the pack.
  //
  // Both builders are pure — the caller owns the gate, the i18n resolver and
  // the event wiring.
  function buildGearPackSummaryV2Model(o) {
    o = o || {};
    var t = o.t || null;
    var tt = function (key, fb) {
      var s = t ? t(key, fb) : fb;
      return (s === undefined || s === null || s === '') ? fb : s;
    };
    var fill = function (s, vars) {
      for (var vk in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, vk)) s = s.split('{' + vk + '}').join(String(vars[vk]));
      }
      return s;
    };
    var K = 'widget.gearpack.v2.';

    var allItems = o.allItems || [];
    var packed = o.packed || {};
    var wornState = o.wornState || {};

    // Required-but-unpacked rows the caller already detected (manual strategy
    // hands back none). _thumb mirrors the checklist row's icon fallback.
    var srcMissing = o.missingItems || [];
    var missing = [];
    for (var mi = 0; mi < srcMissing.length; mi++) {
      var mm = srcMissing[mi];
      if (!mm) continue;
      var mnm = mm._name || mm.name || mm.item || '';
      if (!mnm) continue;
      missing.push({ name: mnm, icon: mm._thumb || _thumb(mm), must: mm._must === true });
    }

    var baseG = 0, wornG = 0, consG = 0;
    var totalCount = 0, packedCount = 0;
    var packedKeys = _packedKeySet(packed);
    var packedRows = [], wornRows = [], consRows = [];

    for (var i = 0; i < allItems.length; i++) {
      var it = allItems[i];
      if (!it) continue;
      var nm = it._name || it.name || it.item || '';
      // THE weight seam — `gearResolvedWeight`, not the raw read. This site used
      // `Number(it.weight || it.weightG) || 0`, which ignores BOTH the user's
      // typed override and the engine estimate, so a weightless owned row
      // printed 0 g here while Packed Items Summary printed its estimate for
      // the same row. The comment above this loop claimed the seam was already
      // obeyed; it was not.
      var wt = gearResolvedWeight(it);
      // Counts mirror v1 exactly (truthy lookup, every item totals) so the v2
      // status badge can never disagree with the mini preview beside it.
      totalCount++;
      if (!_packedKeyHas(packedKeys, nm)) continue;
      packedCount++;
      var row = { name: nm, icon: it._thumb || _thumb(it), wt: wt, tag: '' };
      /* ONE resolver for base weight, so the mini preview can never disagree
         with the pill beside it: the pill reads `_countsAs`, and a preview that
         re-derived worn/consumed from `weightType` alone counted a Consumed row
         as base weight. */
      var nmCountsAs = _countsAs(nm, it);
      var isWorn = nmCountsAs === 'worn';
      var isCons = nmCountsAs === 'consumable';
      if (isWorn) { wornG += wt; row.tag = 'worn'; wornRows.push(row); }
      else if (isCons) { consG += wt; row.tag = 'cons'; consRows.push(row); }
      else {
        baseG += wt;
        row.tag = it._badge === _tierWord('RECOMMENDED') ? 'recommended' : (it._badge === _tierWord('OPTIONAL') ? 'optional' : '');
        packedRows.push(row);
      }
    }

    // The completion PAIR describes the LIST this card draws, exactly as the
    // Edit Pack footer was corrected to do (see `docs/AUDIT_SEPT_2026.md` §24,
    // which absorbed the former standalone checklist audit).
    // `o.progress` is
    // gearPackChecklistProgress, whose denominator is `_gearUniverse` — the
    // plan ∪ ghosts ∪ the whole GEAR CLOSET — so a user who owns 68 items
    // whose trip packs 19 read "20 / 68 items packed for this trip" and "29%"
    // directly above a list of their own 19 rows totalling 3.21 kg (user
    // report: "it is counting the gear closet total items"). The rows, the
    // weight tiles and the fraction were describing three different sets.
    //
    // The list counts above are therefore kept, and the universe is now a
    // FALLBACK for the no-rows case only — so a direct model call with an empty
    // list still reports the checklist rather than claiming "0 / 0".
    var prog = o.progress;
    var countsFromProgress = false;
    if (!totalCount && prog && prog.total !== undefined && prog.total !== null) {
      totalCount = Math.max(0, Number(prog.total) || 0);
      packedCount = Math.min(Math.max(0, Number(prog.packed) || 0), totalCount);
      countsFromProgress = true;
    }

    // ── Rows the checklist holds that the pack list could NOT resolve ──────
    // A packed row must never disappear.
    //
    // In MANUAL mode the two halves of this card read DIFFERENT seams: the
    // fraction comes from `gearPackChecklistProgress`, whose universe IS the
    // checklist, while the rows come from `allItems` (plan ∪ closet ∪ ghosts)
    // narrowed to the checklist. So a checklist name the app has no record of —
    // the realistic case being an OWNED item later deleted from the closet,
    // which leaves its name in `td_gear_checklist` and writes no ghost, because
    // ghosts are only written for not-owned recommendations — is counted as
    // packed by one half and rendered by neither.
    //
    // The result was measured, not imagined: "100% · 15 / 15 items packed for
    // this trip · 0 g total pack weight" directly above "Nothing packed yet"
    // (user report). A count without the rows is not a summary of a pack; it is
    // two surfaces disagreeing, which is the exact thing the count was moved
    // onto the checklist to prevent.
    //
    // So every packed name that produced no row becomes a row. Its weight is 0
    // because we do not know it — the row prints a dash, never a "0 g" claim —
    // and the totals stay a FLOOR, which the header already reports honestly.
    //
    // It runs AFTER the progress fallback because that is where we learn which
    // seam supplied the counts: if `progress` did, these names are already
    // counted and adding them again would print 15 / 30.
    var unresolved = 0;
    var packedMap = o.packed || {};
    for (var ck in packedMap) {
      if (!Object.prototype.hasOwnProperty.call(packedMap, ck) || !packedMap[ck]) continue;
      var cnm = String(ck);
      if (!cnm) continue;
      // NORMALIZED, like every other membership test on this surface. This was
      // an exact `===` compare against RAW checklist keys while the loop above
      // uses `_packedKeyHas`, so a decorated key ('Puffy Jacket U+1F9E5' packed
      // vs 'Puffy Jacket' listed) failed to match: the rescue appended a
      // DUPLICATE row, double-counted packedCount/totalCount, and printed a
      // false "(1 with no recorded weight)" directly beneath a row that does
      // show a weight. The rescue exists to prevent exactly this class of
      // raw-key drift, so it must not reintroduce it (AGENTS.md 4.3 / 9.6).
      var cKey = _normGearName(cnm);
      if (!cKey) continue;
      var has = false;
      for (var ri = 0; ri < packedRows.length && !has; ri++) { if (_normGearName(packedRows[ri].name) === cKey) has = true; }
      for (var wi = 0; wi < wornRows.length && !has; wi++) { if (_normGearName(wornRows[wi].name) === cKey) has = true; }
      for (var ci = 0; ci < consRows.length && !has; ci++) { if (_normGearName(consRows[ci].name) === cKey) has = true; }
      if (has) continue;
      packedRows.push({ name: cnm, icon: '\u2753', wt: 0, tag: '', unresolved: true });
      unresolved++;
      // Only add to the counts when the LIST supplied them — otherwise these are
      // exactly the names `progress` already counted.
      if (!countsFromProgress) { packedCount++; totalCount++; }
    }
    if (unresolved) {
      // The floor, stated where the numbers are: a total that silently covered
      // rows it could not weigh is the lie this whole pass exists to remove.
    }

    var totalG = baseG + wornG + consG;

    // Drift = closet items THIS TRIP'S RULES keep out of the pack list (a day
    // trip drops Sleep gear, no companion drops Companion gear). The pack's
    // item list is plan ∪ closet, so the category rules are the only way a
    // closet item genuinely lands outside it — and the only drift this card
    // can state truthfully.
    var driftCount = 0;
    var owned = _getOwnedClosetItems();
    for (var d = 0; d < owned.length; d++) {
      var oi = owned[d];
      if (!oi) continue;
      if (!(oi.name || oi.item || '')) continue;
      if (!_isCategoryAllowed(_catOfItem(oi), o.draft || null)) driftCount++;
    }

    var pct = totalCount > 0 ? Math.round((packedCount / totalCount) * 100) : 0;
    // Day-trip state is first class: nothing to carry, so there is no pack to
    // complete and the card says so instead of showing 0%.
    // …and only when there is NOTHING in the checklist. Gating on `baseG`
    // alone let a day trip print "No pack needed for this day trip" — a dash,
    // no fraction, no floor — directly above the very rows the user packed,
    // whenever none of those rows could be weighed. The state is a claim about
    // the LIST, so it has to be answered by the list's own count: a day trip
    // with 15 packed rows has something to carry, and "0%" would be the lie
    // the count was moved onto the checklist to prevent.
    var noPackNeeded = !!o.isDayTrip && baseG === 0 && packedCount === 0;
    // 'empty' = nothing in the checklist: there is no fraction to state, so the
    // card says so instead of "0/0 packed".
    var state = missing.length ? 'missing'
      : noPackNeeded ? 'daytrip'
      : totalCount === 0 ? 'empty'
      : (packedCount >= totalCount) ? 'packed'
      : 'partial';
    // Mockup: green → amber → red as completion drops. An EMPTY checklist is
    // amber (something to do), never red — there is no failure to report.
    var tone = (state === 'packed' || state === 'daytrip') ? 'ok'
      : state === 'empty' ? 'warn'
      : (pct >= 60 ? 'warn' : 'crit');

    var badgeTxt, badgeCls;
    if (state === 'empty') {
      badgeTxt = tt(K + 'badgeEmpty', 'No items yet');
      badgeCls = '';
    } else if (state === 'missing') {
      badgeTxt = fill(tt(K + 'badgeMissing', '&#9888;&#65039; {n} missing'), { n: missing.length });
      badgeCls = 'warning';
    } else if (state === 'daytrip') {
      badgeTxt = tt(K + 'badgeDayTrip', 'Day trip');
      badgeCls = 'success';
    } else if (state === 'packed') {
      badgeTxt = tt(K + 'badgePacked', '&#10003; Packed');
      badgeCls = 'success';
    } else {
      badgeTxt = fill(tt(K + 'badgePartial', '{packed}/{total} packed'), { packed: packedCount, total: totalCount });
      badgeCls = '';
    }

    return {
      state: state, tone: tone, pct: pct,
      badgeTxt: badgeTxt, badgeCls: badgeCls,
      totalCount: totalCount, packedCount: packedCount,
      baseG: baseG, wornG: wornG, consG: consG, totalG: totalG,
      missing: missing, packedRows: packedRows, wornRows: wornRows, consRows: consRows,
      driftCount: driftCount,
      // How many packed rows the app has no weight for. The header states the
      // total as a FLOOR rather than pretending it covered them.
      unresolved: unresolved,
      t: tt, fill: fill
    };
  }

  // Markup for the model above. i18n labels are app-authored (dict + fallback),
  // so they are NOT escaped — several carry HTML entities; every USER-controlled
  // value (item names) is.
  function _buildGearPackSummaryV2Html(m) {
    var K = 'widget.gearpack.v2.';
    var tt = m.t, fill = m.fill;
    var html = '';

    // ── Status pill ──
    // No fraction to state = no number: the day-trip state and an empty
    // checklist both read a dash rather than "0%".
    var pctTxt = (m.state === 'daytrip' || m.state === 'empty') ? '\u2014' : m.pct + '%';
    var line1, line2;
    if (m.state === 'daytrip') {
      line1 = '<b>' + tt(K + 'noPackNeeded', 'No pack needed') + '</b> ' + tt(K + 'forDayTrip', 'for this day trip');
      line2 = fill(tt(K + 'wornConsLine', '{w} worn + consumables'), { w: _fmtWt(m.wornG + m.consG) });
    } else if (m.state === 'empty') {
      line1 = '<b>' + tt(K + 'itemsEmpty', 'No items in your checklist yet') + '</b>';
      line2 = tt(K + 'itemsEmptyHint', 'Add gear in Edit Pack to start packing');
    } else {
      line1 = '<b>' + fill(tt(K + 'itemsLine', '{packed} / {total} items'), { packed: m.packedCount, total: m.totalCount }) + '</b> ' +
        tt(K + 'packedForTrip', 'packed for this trip');
      line2 = m.state === 'missing'
        ? '<span class="gp2-warn">' + fill(tt(K + 'missingLine', '{n} REQUIRED items still need to go in the bag'), { n: m.missing.length }) + '</span>'
        : fill(tt(K + 'totalWeight', '{w} total pack weight'), { w: _fmtWt(m.totalG) }) +
        // A total that covered rows it could not weigh is a FLOOR, and saying so
        // is the difference between a number and a claim.
        (m.unresolved
          ? ' ' + fill(tt(K + 'totalFloor', '({n} with no recorded weight)'), { n: m.unresolved })
          : '');
    }
    html += '<div class="gp2-status gp2-status--' + m.tone + '">' +
      '<div class="gp2-pct gp2-pct--' + m.tone + '">' + pctTxt + '</div>' +
      '<div class="gp2-status-meta">' + line1 + '<br>' + line2 + '</div>' +
      '</div>';

    // ── Weight by role ──
    var tiles = m.state === 'daytrip'
      ? [
          { l: tt(K + 'tWorn', 'Worn'), v: _fmtWt(m.wornG), c: 'green' },
          { l: tt(K + 'tConsum', 'Consum.'), v: _fmtWt(m.consG), c: 'purple' },
          { l: tt(K + 'tTotal', 'Total'), v: _fmtWt(m.totalG), c: 'accent' },
          { l: tt(K + 'tPack', 'Pack'), v: '\u2014', c: 'dim' }
        ]
      : [
          { l: tt(K + 'tTotal', 'Total'), v: _fmtWt(m.totalG), c: 'accent' },
          { l: tt(K + 'tBase', 'Base'), v: _fmtWt(m.baseG), c: 'green' },
          { l: tt(K + 'tWorn', 'Worn'), v: _fmtWt(m.wornG), c: '' },
          { l: tt(K + 'tConsum', 'Consum.'), v: _fmtWt(m.consG), c: 'purple' }
        ];
    html += '<div class="gp2-metrics">';
    for (var ti = 0; ti < tiles.length; ti++) {
      html += '<div class="gp2-tile">' +
        '<span class="gp2-tile-lbl">' + tiles[ti].l + '</span>' +
        '<span class="gp2-tile-val' + (tiles[ti].c ? ' ' + tiles[ti].c : '') + '">' + tiles[ti].v + '</span>' +
        '</div>';
    }
    html += '</div>';

    // ── Item list: REQUIRED-but-missing first, then what is actually packed ──
    var tagOf = function (tag) {
      // `must` is passed by the missing-rows branch below and was NOT handled
      // here, so it fell through to `return ''` and every REQUIRED-but-missing
      // row shipped an EMPTY red pill: a `<span class="gp2-tag must"></span>`
      // styled as a badge by CSS, containing nothing. The tag existed; its
      // label never did.
      if (tag === 'must') return tt(K + 'tagMust', 'REQUIRED');
      if (tag === 'recommended') return tt(K + 'tagRec', 'RECOMMENDED');
      if (tag === 'optional') return tt(K + 'tagOpt', 'OPTIONAL');
      if (tag === 'worn') return tt(K + 'tagWorn', 'WORN');
      if (tag === 'cons') return tt(K + 'tagCons', 'CONS');
      return '';
    };
    var section = function (label, list, missingRows) {
      if (!list.length) return '';
      var out = '<div class="gp2-sec-h' + (missingRows ? ' gp2-sec-h--missing' : '') + '">' + label + ' (' + list.length + ')</div>';
      for (var ri = 0; ri < list.length; ri++) {
        var r = list[ri];
        out += '<div class="gp2-row' + (missingRows ? ' gp2-row--missing' : '') + '">' +
          '<span class="ico" aria-hidden="true">' + r.icon + '</span>' +
          '<span class="name">' + _esc(r.name) + '</span>' +
          (missingRows
            ? (r.must ? '<span class="gp2-tag must">' + tagOf('must') + '</span>' : '') +
              '<span class="meta">' + tt(K + 'notPacked', 'NOT PACKED') + '</span>'
            : (r.tag ? '<span class="gp2-tag ' + r.tag + '">' + tagOf(r.tag) + '</span>' : '') +
              // A row the app has no record of prints a DASH, not "0 g": a zero
              // is a measurement, and this is the absence of one.
              '<span class="wt' + (r.unresolved ? ' wt--unknown' : '') + '">'
              + (r.unresolved ? '\u2014' : _fmtWt(r.wt)) + '</span>') +
          '</div>';
      }
      return out;
    };
    var rows = '' +
      section(tt(K + 'secMissing', 'Missing \u2014 REQUIRED'), m.missing, true) +
      section(tt(K + 'secPacked', 'Packed'), m.packedRows, false) +
      section(tt(K + 'secWorn', 'Worn'), m.wornRows, false) +
      section(tt(K + 'secCons', 'Consumables'), m.consRows, false);
    if (!rows) rows = '<div class="gp2-empty">' + tt(K + 'empty', 'Nothing packed yet \u2014 open Edit Pack to start.') + '</div>';

    // ── Drift ──
    if (m.driftCount > 0) {
      rows += '<div class="gp2-drift">' +
        '<span class="ico" aria-hidden="true">&#9888;&#65039;</span>' +
        '<span><b>' + fill(tt(K + 'drift', "{n} items from your Gear Closet are not in this trip's pack list."), { n: m.driftCount }) + '</b> ' +
        tt(K + 'driftCta', 'Tap "Edit Pack" to review or add them.') + '</span>' +
        '</div>';
    }

    html += '<div class="gp2-rows">' + rows + '</div>';

    // ── Contextual action (mockup: Edit Pack / Add Missing Items / Add to
    // Pack) — the pack-context ⚙️ shortcut is the Gear Optimizer entry, so
    // this row carries only the pack-list action. ──
    var primary, primaryCls;
    if (m.state === 'missing') {
      primary = tt(K + 'actAddMissing', '&#9999;&#65039; Add Missing Items');
      primaryCls = 'gp2-btn-warn';
    } else if (m.state === 'daytrip') {
      primary = tt(K + 'actAdd', '&#9999;&#65039; Add to Pack');
      primaryCls = 'gp2-btn-primary';
    } else {
      primary = tt(K + 'actEdit', '&#9999;&#65039; Edit Pack');
      primaryCls = 'gp2-btn-primary';
    }
    html += '<div class="gp2-actions">' +
      '<button type="button" class="gp2-btn ' + primaryCls + '" data-gp-action="edit-pack">' + primary + '</button>' +
      '</div>';

    return html;
  }

export { _packSummaryModel, _buildPackSummaryHtml, _buildPackSummaryModalHtml, _wirePackSummaryActions, _mountSummaryCategoryCard, _unmountSummaryCategoryCard, _packSummaryText, _packSummaryPrintDocumentHtml, _printPackSummaryModal, _gpSummaryFrame, gpMiniReading, gpMiniPreviewHtml, buildGearPackSummaryV2Model, _buildGearPackSummaryV2Html, _buildDriftReviewHtml, _buildItems, _buildQuickAddBar, _buildQaDetailHtml, _buildBackpackAdvisory, _gpGhostSummaryHtml, _gpGhostDetailsSnapshot, _buildFilterBar, _getGearShortcutsHtml };
