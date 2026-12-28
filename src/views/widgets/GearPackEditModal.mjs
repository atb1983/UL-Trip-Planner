/**
 * GearPackEditModal.mjs — page-level Edit Pack modal host.
 * =============================================================================
 * The modal is a singleton surface shared by every Gear Pack entry point. This
 * module owns its DOM and lifecycle; GearPackWidget remains the one checklist,
 * strategy, recommendation, and persistence engine behind the injected view
 * adapter. Keeping that direction of dependency prevents the card and the
 * right inspector from growing independent checklist implementations.
 *
 * Source-slot ownership is explicit: only `close({ slot })` from the slot that
 * opened the session may tear it down. A normal close re-mounts that source;
 * an owner unmount uses `remount: false` so teardown cannot resurrect a slot
 * that is being removed.
 */

var _stylesInjected = false;

/* The breakdown column's collapse choice (user request: make `.gp-em-side`
 * collapsible/expandable like the Active Trip sidebar). LOCAL-ONLY and per
 * reader, so it is wiped at account boundaries with the other collapse keys
 * (`js/trip-dialed-storage.mjs` + the sign-out wipe in `src/auth/Login.html`).
 *
 * ABSENT MEANS EXPANDED (user request: "leave expanded by default for new
 * users"): the breakdown starts visible beside the checklist, and one press
 * collapses it to the edge tab. Only a press writes the key ('true' collapsed /
 * 'false' expanded), so an explicit choice always wins on the next open and a
 * fresh account starts with the full breakdown visible.
 */
var GP_EM_SIDE_COLLAPSE_KEY = 'td_gp_em_side_collapsed';

function _gpEmSideCollapsed() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(GP_EM_SIDE_COLLAPSE_KEY) === 'true';
  } catch (_) { return false; }
}

function _gpEmSetSideCollapsed(collapsed) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(GP_EM_SIDE_COLLAPSE_KEY, collapsed ? 'true' : 'false');
  } catch (_) { /* best-effort — the visible state already changed */ }
}

/* THE open-row marker for a Gear Pack detail row — one class, one owner.
 *
 * A row is open when, and only when, it carries this class. The Dead Weight list
 * used to carry a SECOND class (`dw-open`) for the same fact: the widget's
 * popover function marked the row it opened with `popover-open` while this
 * module marked the same row `dw-open` beside it, so one row's open state had two
 * names and two writers — and every reader picked one (the highlight read
 * `dw-open`, the reveal and the z-index isolation read `popover-open`), which is
 * exactly how a row can highlight without opening or open without highlighting.
 *
 * The name is the WIDGET's, not this module's: GearPackWidget is where the
 * single writer lives (`_openRowDetailPop` — it adds the class at one site and
 * every close path in the pack removes it), its stylesheet is where the reveal
 * and the `isolation:isolate` rule key on it, and `scripts/audit-hidden-display`
 * reads it as the contract that out-specifies the `[hidden]` baseline. So this
 * module ADOPTS that class instead of inventing a parallel one — the same rule
 * GearPackCore follows with `LAYER_CLS_SUB`: a class the popover machinery owns
 * is shared, never duplicated.
 *
 * CRITICAL: this literal must equal GearPackWidget's. A rename on either side
 * does not throw — it silently leaves rows that open with no highlight, or
 * highlight with no popover. `GearPackEditModal.tests.js` reads BOTH sources and
 * compares them, so the pair fails the suite instead. */
var GP_ROW_OPEN_CLS = 'popover-open';

/* Dead-weight view state, deliberately NOT persisted.
 *
 * `deadWeightFilterUnused` is the "Show unused only" filter the tab's footer
 * owns: it narrows what the LIST shows and nothing else. It is view state of
 * this modal, so it lives here (module-scoped, like the advice card's starter
 * selection) rather than in a `td_*` key — a persisted filter would outlive
 * the review, come back on a list with nothing on screen saying why rows are
 * missing, and add a second owner for a preference nobody asked to keep.
 *
 * `deadWeightFilterActive()` is the READ side the list renderer asks, so the
 * button and the list cannot disagree about whether the filter is on. */
var deadWeightFilterUnused = false;
function deadWeightFilterActive() {
  return deadWeightFilterUnused === true;
}
/* Test seam: hand the shared flag back. Without it one case's press would decide
   the next case's starting state — a suite that passes in one order and fails in
   another is worse than no suite, because it hides a real leak. */
function deadWeightFilterReset() {
  deadWeightFilterUnused = false;
}

/* Row ORDER, same reasoning: it is a view preference of this tab, not a fact
 * about the pack. `deadWeightSortByWeight` puts the heaviest rows first, which
 * is the order that answers "what do I regret carrying?"; the default is the
 * owner's own category order with names A-Z inside each group. */
var deadWeightSortByWeight = false;
function deadWeightSortActive() {
  return deadWeightSortByWeight === true;
}
function deadWeightToggleSort() {
  deadWeightSortByWeight = !deadWeightSortByWeight;
  return deadWeightSortByWeight;
}

// ── The plan's rows are ONE section, LAST ──────────────────────────────────
//
// The checklist paints every Hydration & Nutrition row once, in its own plan
// section after the gear groups (GearPackRender `_planSectionHtml`). This tab
// filed them by taxonomy instead, so one plan read as Companion + Cook &
// Hydration + Essentials and its whole bill could not be seen at a glance (user
// request 2026-11-23: "the hydration and nutrition items should be shown at the
// bottom and under the hydration and nutrition planner's section"). The group
// key is not a category — `catLabel`/`catIcon`/`catRank` know nothing about it,
// so it is labelled, glyphed and sorted here.
var PLAN_DW_GROUP = '__hydnp';
var PLAN_DW_LABEL_KEY = 'widget.gearpack.planSectionTitle';
var PLAN_DW_LABEL_FALLBACK = 'Hydration & Nutrition Planner';
var PLAN_DW_ICON = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 3v6a2 2 0 0 0 4 0V3"></path><path d="M10 9v12"></path><path d="M17 3v18"></path><path d="M17 3c1.6 2 1.6 5 0 7"></path></svg>';

/** The pack owner's grouping, as published on the progress bridge (`planSection`
 *  in GearPackWidget: Core's `GEAR_PACK_PLAN_SECTION*`). This module is a classic
 *  include with no imports, so the bridge is how it reads the SAME id, label and
 *  glyph the checklist and the summary use instead of restating them (user
 *  request 2026-11-23: "one shared grouping"). The constants below are the same
 *  values, kept for a harness with no bridge. */
function _dwPlanSectionMeta() {
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    var meta = bridge && bridge.planSection;
    if (meta && meta.id && meta.icon) return meta;
  } catch (_) { /* no bridge → the constants are the same values */ }
  return null;
}

function _dwPlanIcon() {
  var meta = _dwPlanSectionMeta();
  return meta && meta.icon ? String(meta.icon) : PLAN_DW_ICON;
}

// The row's place in the CHECKLIST's plan section (0 = a meal, 1..N = the
// hydration families in the engine's row order). Asked from the owner through the
// bridge so this tab lists the plan the way the checklist does (user request
// 2026-11-23: "respect the order shown in the gear checklist"); 0 without a
// bridge keeps the pack's own order.
function _dwPlanOrder(item) {
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (bridge && typeof bridge.planSectionOrder === 'function') {
      var rank = Number(bridge.planSectionOrder(item));
      if (isFinite(rank)) return rank;
    }
  } catch (_) { /* no bridge → the pack's own order */ }
  return 0;
}

function _dwPlanLabel(tFn) {
  var meta = _dwPlanSectionMeta();
  var key = (meta && meta.labelKey) || PLAN_DW_LABEL_KEY;
  var fallback = (meta && meta.label) || PLAN_DW_LABEL_FALLBACK;
  return tFn(key, fallback);
}

/** Is this row the Hydration & Nutrition plan's own? The pack's owner answers
 *  (`gearPackIsPlanSectionRow` through the progress bridge) — the same predicate
 *  the checklist and the summary ask — so this tab cannot grow a second opinion
 *  about what the plan wrote. The row's own marks are the fallback for a harness
 *  with no bridge; they are two of the three answers the owner gives. */
function _dwPlanRow(item) {
  var it = item || {};
  var name = String(it.name || it.item || it._name || '').trim();
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (bridge && typeof bridge.isPlanSectionRow === 'function') return bridge.isPlanSectionRow(it) === true;
    if (bridge && typeof bridge.isPlanRow === 'function' && name) return bridge.isPlanRow(name) === true;
  } catch (_) { /* no bridge → the row's own marks below */ }
  return it._derivedHydration === true || it._planSource === true || it._badge === 'auto';
}

/**
 * IS THIS ROW UNUSED IN THIS TRIP?
 *
 * An explicit verdict always wins (`td_gear_used_state[name] === false` is the
 * user saying "this earned nothing"). With no verdict, a HYDRATION & NUTRITION
 * row is UNUSED: food, water and the animals' supplies are the plan's carried
 * load, and they only become used when they are actually consumed — defaulting
 * them to "Used" answered a question nobody had answered yet, and hid the whole
 * consumable load from the review (user report 2026-12-11: "don't make those
 * elements automatically as USED. default should be not used in this case (all
 * the hydration and nutrition) they get USED when we consume them"). Gear keeps
 * the unjudged state it always had: a tent is not dead weight because nobody
 * pressed a button.
 */
function _dwIsUnused(usedKeys, key, item) {
  if (!key) return false;
  if (Object.prototype.hasOwnProperty.call(usedKeys || {}, key)) return usedKeys[key] === false;
  return _dwPlanRow(item);
}

/**
 * independently and with wrong values … perhaps group all the water for the trip
 * into 1 single element").
 *
 * The plan states ONE Water Carry row as the whole load, with the cooking water
 * and the animals' bottles as SHARES of it. This review listed all three as
 * items of their own, so the bag it reviewed counted the shares twice: the total
 * read heavier than the pack, and the reader was asked to judge "Pet Water" as
 * dead weight when the same litres are already inside the row above it.
 *
 * Answers `{ folded, shareItems, anchorKey }`: `folded` maps a share's
 * normalised name to its anchor's name (those rows are NOT items here), and
 * `shareItems` lists what each anchor carries so its row can state them, the way
 * the checklist draws them.
 *
 * The classifier is the OWNER's (`ctx.hydKeyForName` — Core's
 * `gearPackHydrationKeyForName`), because a plan row read back from storage is a
 * NAME with no machine key. With no seam there is no folding: a standalone
 * render never invents a family.
 */
function _dwWaterFolding(items, packedKeys, ctx, norm, packedHas, rowWeight) {
  var out = { folded: {}, shareItems: {}, anchorKey: '' };
  var keyOf = ctx && typeof ctx.hydKeyForName === 'function' ? ctx.hydKeyForName : null;
  if (!keyOf) return out;
  var famOf = function (it) {
    try { return String(keyOf(it && (it.name || it.item || it._name)) || ''); } catch (_) { return ''; }
  };
  var anchor = null;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var nm = it && (it.name || it.item || it._name);
    if (!nm || !packedHas(packedKeys, nm)) continue;
    if (famOf(it) === 'water') { anchor = it; break; }
  }
  if (!anchor) return out;
  var shares = [];
  for (var j = 0; j < items.length; j++) {
    var s = items[j];
    var sn = s && (s.name || s.item || s._name);
    if (!sn || s === anchor || !packedHas(packedKeys, sn)) continue;
    var f = famOf(s);
    if (f === 'cookWater' || f === 'petWater') shares.push(s);
  }
  if (!shares.length) return out;
  /* ONLY WHEN THE CARRIER REALLY CARRIES THEM. A water row states the WHOLE
     load, so folding a share into it adds no grams — its own weight already
     holds them. A row that states LESS than its shares is the drinking water
     beside additional bottles, so folding would delete litres from the review:
     those stay rows of their own. */
  var shareG = 0;
  for (var k = 0; k < shares.length; k++) shareG += Math.max(0, Number(rowWeight(shares[k])) || 0);
  var anchorG = Math.max(0, Number(rowWeight(anchor)) || 0);
  if (anchorG > 0 && anchorG < shareG) return out;
  out.anchorKey = norm(anchor.name || anchor.item || anchor._name || '');
  out.shareItems[out.anchorKey] = shares;
  for (var m = 0; m < shares.length; m++) {
    out.folded[norm(shares[m].name || shares[m].item || shares[m]._name || '')] = true;
  }
  return out;
}

/** One share line under its Water Carry: a note, never a row with its own
 *  verdict. The litres are the anchor's (they are already counted there), so
 *  there is nothing to mark used or unused — the line says what the row holds. */
function _dwWaterShareLineHtml(item, opts) {
  var o = opts || {};
  var name = String((item && (item.name || item.item || item._name)) || '');
  var wt = Math.max(0, Number(o.rowWeight ? o.rowWeight(item) : 0) || 0);
  var anchor = String(o.anchorName || '');
  var aria = o.tFormat
    ? o.tFormat('widget.gearpack.modal.deadweight.waterShareAria',
      'Part of {anchor} — carried in the same bag, nothing to decide separately', { anchor: anchor })
    : (name + ' — part of ' + anchor);
  return '<div class="gp-em-dw-share" role="note" data-gp-dw-share="' + escapeHtml(name) + '"'
    + ' aria-label="' + escapeHtml(aria) + '" title="' + escapeHtml(aria) + '">'
    + '<span class="gp-em-dw-share-name">' + escapeHtml(name) + '</span>'
    + '<span class="gp-em-dw-share-tag">' + escapeHtml(o.t ? o.t('widget.gearpack.modal.deadweight.waterShareTag', 'Included') : 'Included') + '</span>'
    + '<span class="gp-em-dw-share-wt">' + escapeHtml(o.fmtWt ? o.fmtWt(wt) : (wt + ' g')) + '</span>'
    + '</div>';
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function injectGearPackEditModalStyles(doc) {
  doc = doc || (typeof document !== 'undefined' ? document : null);
  if (_stylesInjected || !doc || !doc.head || !doc.createElement) return false;
  _stylesInjected = true;
  var style = doc.createElement('style');
  style.id = 'gp-edit-modal-styles';
  style.textContent =
    '.gp-em{position:fixed;inset:0;z-index:9990;display:flex;flex-direction:column;background:linear-gradient(180deg,rgba(10,16,30,0.985),rgba(8,12,24,0.995));color:var(--text-primary,#f8fafc);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;animation:gp-em-in 0.18s ease;}@keyframes gp-em-in{from{opacity:0}to{opacity:1}} ' +
    // THE HEAD IS TWO ROWS (user request: "this needs to be in 2 rows"). Row 1
    // is chrome — title, the destination buttons and close — and row 2 is the
    // whole pack flow strip. `flex-wrap` in the BASE rule is what makes that
    // true at every width: it used to wrap only inside the ≤900px query, so on
    // a desktop the strip's `flex-basis:100%` was squeezed into row 1 and the
    // four stages rendered as a sliver. Explicit `order` keeps the two rows
    // independent of DOM order (the strip is emitted right after the title).
    '.gp-em-head{display:flex;flex-wrap:wrap;align-items:center;column-gap:12px;row-gap:10px;padding:16px 22px;border-bottom:1px solid rgba(255,255,255,0.10);background:rgba(15,23,42,0.9);} ' +
    '.gp-em-title{display:flex;align-items:center;gap:10px;min-width:0;order:1;font-family:var(--font-display,Sora,sans-serif);font-weight:850;font-size:16px;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-primary,#f8fafc);} ' +
    // THE PURPOSE LINE (user request 2026-11-12: "to the right, add a new label
    // component a bit of text about what the gear checklist is about"). It is a
    // CHIP beside the title and INSIDE the title element, so it inherits the
    // head's own wrapping and never competes with the action cluster for DOM
    // order (`order` on a fifth head child would have had to renumber every
    // other item, on both the desktop and the ≤900px layouts). The title is
    // uppercase display type; the chip resets case, size and family so it reads
    // as a note about the surface rather than a second heading.
    '.gp-em-sub{display:inline-flex;align-items:center;min-width:0;padding:3px 8px;border:1px solid rgba(148,163,184,0.28);border-radius:999px;background:rgba(148,163,184,0.10);font-family:Inter,system-ui,sans-serif;font-size:10px;font-weight:700;font-style:normal;letter-spacing:0;text-transform:none;color:var(--text-secondary,#94a3b8);line-height:1.3;white-space:normal;} ' +
    '.gp-em-ico,.gp-em-seg-ico,.gp-em-dw-state-ico,.gp-em-foot-status-ico,.gp-em-foot-ico{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;line-height:1;} ' +
    '.gp-em-ico{font-size:20px;color:#7dd3fc;filter:drop-shadow(0 0 10px rgba(6,182,212,0.6));} ' +
    '.gp-em-seg-ico{font-size:13px;margin-right:6px;} .gp-em-dw-state-ico{font-size:12px;margin-right:4px;} ' +
    // The dead-weight OK CTA draws its checkmark with `stroke="currentColor"`,
    // so it needs a size and an INHERITED colour. It was an emoji (U+2714
    // U+FE0F), which the platform's colour font draws in its own palette and
    // no CSS `color` can reach.
    // `margin-right:0` because `.gw-confirm-btn` is a flex row with its own 8px
    // gap: the `.gp-em-dw-state-ico` margin belongs to the toggle button (4px
    // gap) and both applied here, so the OK's checkmark sat 12px off its label
    // while every other CTA's sat 8px off.
    '.gp-em-foot .gw-confirm-ico .gp-em-dw-state-ico{font-size:15px;margin-right:0;color:currentColor;display:inline-flex;align-items:center;justify-content:center;} .gp-em-foot-status-ico{font-size:14px;margin-right:5px;color:var(--accent,#06b6d4);} .gp-em-foot-ico{font-size:13px;margin-right:5px;} ' +
    // The header's compact action cluster: 2 destination buttons (Gear Closet ·
    // Gear Optimizer), a separator, then the 2 reports this footer used to hold
    // (Pack Load Map · Summary) — all four live in one place for both tabs,
    // replacing the static "Toggles save to your pack instantly." note, which
    // now rides along VISUALLY HIDDEN so the dialog's aria-describedby contract
    // (`#gp-em-help`) is unchanged.
    '.gp-em-head-actions{order:2;margin-left:auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap;} ' +
    /* SUMMARY MODE (user request: "we need a summary mode where we hide the
       gp-em-foot") — the footer is the pack's WRITE surface (Pack All / Unpack
       All / Update gear), so a read-only review does not render it at all rather
       than leaving it disabled: a control that cannot act is a promise this
       dialog has no way to keep. The header's two REPORT buttons are dropped by
       the caller's own builder (`_gpEditHeadActionsHtml`), which is where the
       note explaining them lives. */
    /* SUMMARY KEEPS ITS FOOTER (user request: "in summary tab … the footer
       should have the export pdf option too"). The rule here used to hide it
       outright, from when the footer was only the checklist's write surface;
       the REVIEW footer this tab renders writes nothing — a progress line, Done
       and the Load Map export — so the read-only guard no longer applies. The
       `:empty` case stays hidden: a dialog whose host paints no review footer
       must not show an empty bar. */
    '.gp-em--summary .gp-em-foot:empty{display:none;} ' +
    '.gp-em-head-btn{display:inline-flex;align-items:center;gap:5px;margin:0;min-height:44px;padding:0 10px;flex:0 0 auto;border:1px solid rgba(255,255,255,0.14);border-radius:9px;background:rgba(255,255,255,0.05);color:var(--text-secondary,#cbd5e1);font-family:inherit;font-size:11.5px;font-weight:700;line-height:1;white-space:nowrap;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;} ' +
    '.gp-em-head-btn:hover{background:rgba(255,255,255,0.11);border-color:rgba(255,255,255,0.28);color:var(--text-primary,#f8fafc);} .gp-em-head-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} .gp-em-head-btn:disabled,.gp-em-head-btn[aria-disabled="true"]{opacity:0.45;cursor:not-allowed;} ' +
    '.gp-em-head-ico{font-size:12.5px;line-height:1;flex:0 0 auto;} .gp-em-head-sep{width:1px;align-self:center;min-height:20px;background:rgba(255,255,255,0.18);} ' +
    '.gp-em-head-help{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;} ' +
    // ── THE PACK FLOW STRIP ───────────────────────────────────────────────
    // The dialog's views, in the order the trip uses them. Same shape as the
    // meals panel's journey: a numbered chip per stage with a meta line, the
    // current one lit, locked ones dimmed but focusable so their reason is
    // readable. It rides its own full-width row under the title.
    '.gp-em-journey{order:4;flex:1 0 100%;min-width:0;margin:2px 0 0;overflow-x:auto;scrollbar-width:none;} .gp-em-journey::-webkit-scrollbar{display:none;} ' +
    '.gp-em-journey-list{display:flex;align-items:stretch;gap:6px;margin:0;padding:0;list-style:none;} ' +
    '.gp-em-jstep{flex:1 1 0;min-width:126px;} ' +
    '.gp-em-jstep-btn{position:relative;display:flex;align-items:center;gap:7px;width:100%;min-height:44px;margin:0;padding:6px 9px;border:1px solid rgba(255,255,255,0.10);border-radius:11px;background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);font:inherit;text-align:left;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;} ' +
    'button.gp-em-jstep-btn:hover{background:rgba(56,189,248,0.10);border-color:rgba(56,189,248,0.34);color:#e0f2fe;} ' +
    '.gp-em-jstep-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    // THE SELECTED STAGE IS LIT (user request: "if a tab is selected (active) we
    // need to highlight it"). The border alone was a 0.42-alpha hairline on a
    // dark head, indistinguishable from a hover; the accent inset bar plus the
    // lift make the current step readable at a glance without touching the
    // strip's layout.
    '.gp-em-jstep.is-current .gp-em-jstep-btn{border-color:rgba(56,189,248,0.75);background:linear-gradient(135deg,rgba(56,189,248,0.26),rgba(167,139,250,0.16));color:#f0f9ff;box-shadow:inset 3px 0 0 var(--accent,#38bdf8),0 4px 14px rgba(56,189,248,0.18);} ' +
    '.gp-em-jstep-btn[aria-disabled="true"]{opacity:0.5;cursor:not-allowed;} ' +
    '.gp-em-jstep-btn[aria-disabled="true"]:hover{background:rgba(255,255,255,0.04);border-color:rgba(255,255,255,0.10);color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-jstep-no{flex:0 0 auto;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);font:850 10px/1 Sora,Inter,sans-serif;font-variant-numeric:tabular-nums;} ' +
    '.gp-em-jstep.is-current .gp-em-jstep-no{border-color:rgba(56,189,248,0.55);background:rgba(56,189,248,0.22);color:#e0f2fe;} ' +
    // A finished stage: tick beside the label, green number, and the label
    // tinted — the same "done" language as the journey band and the confirm
    // status chip. The tick is display:none until the stage is marked done, so
    // the markup carries it from first paint and `updateTabs` only flips the
    // `data-gp-em-done` attribute the selectors below read.
    '.gp-em-jstep-mark{display:none;margin-inline-start:4px;font:850 10px/1 Sora,Inter,sans-serif;color:var(--success,#10b981);} ' +
    '.gp-em-jstep[data-gp-em-done="1"] .gp-em-jstep-mark{display:inline;} ' +
    '.gp-em-jstep[data-gp-em-done="1"] .gp-em-jstep-lbl{color:#6ee7b7;} ' +
    '.gp-em-jstep[data-gp-em-done="1"] .gp-em-jstep-no{border-color:rgba(16,185,129,0.5);background:rgba(16,185,129,0.16);color:#6ee7b7;} ' +
    '.gp-em-jstep-copy{display:flex;flex-direction:column;gap:1px;min-width:0;} ' +
    '.gp-em-jstep-lbl{display:flex;align-items:center;gap:4px;font:800 11px/1.2 Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);white-space:nowrap;} ' +
    '.gp-em-jstep-ico{font-size:11px;line-height:1;} ' +
    '.gp-em-jstep-meta{font:700 9.5px/1.3 Inter,system-ui,sans-serif;color:var(--text-tertiary,#64748b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;} ' +
    '.gp-em-jstep.is-current .gp-em-jstep-meta{color:#bae6fd;} ' +
    // …AND IT STAYS LIT WHILE DONE. The done rules above paint the number green
    // and the label mint, so a stage that is both CURRENT and DONE read as
    // "finished, not selected" — the highlight was there, the selection was not.
    // Equal specificity, declared later, so the current stage wins.
    '.gp-em-jstep.is-current .gp-em-jstep-lbl{color:#f0f9ff;} ' +
    '.gp-em-jstep.is-current .gp-em-jstep-no{border-color:rgba(56,189,248,0.9);background:rgba(56,189,248,0.9);color:#04202b;} ' +
    '@media (prefers-reduced-motion:reduce){.gp-em-jstep-btn{transition:none;}} ' +
    '.gp-em-seg{display:inline-flex;align-items:center;gap:4px;margin-left:14px;padding:3px;border-radius:11px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.10);flex-wrap:wrap;} ' +
    '.gp-em-seg-btn{margin:0;width:auto;min-height:44px;flex:0 0 auto;border:1px solid transparent;background:transparent;color:var(--text-tertiary,#94a3b8);font:inherit;font-size:10px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;padding:6px 12px;border-radius:8px;cursor:pointer;transition:all 0.15s ease;white-space:nowrap;} ' +
    '.gp-em-seg-btn:hover{color:var(--text-primary,#f8fafc);background:rgba(255,255,255,0.06);} .gp-em-seg-btn.active{background:rgba(6,182,212,0.16);border-color:rgba(6,182,212,0.4);color:#7dd3fc;} .gp-em-seg-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    // A LOCKED segment is styled through [aria-disabled] rather than :disabled,
// because it is no longer native-disabled: it stays focusable so the reason
// can be announced (aria-describedby → .sr-only region). opacity+not-allowed
// keep it reading as unavailable. `:disabled` is kept for a build that still
// emits it, so the two expressions cannot disagree on how locked looks.
'.gp-em-seg-btn[aria-disabled="true"]{opacity:0.45;cursor:not-allowed;} .gp-em-seg-btn[aria-disabled="true"]:hover{color:var(--text-tertiary,#94a3b8);background:transparent;} ' +
    '.gp-em-seg-btn[aria-disabled="true"]:focus-visible{outline:2px solid var(--text-tertiary,#94a3b8);outline-offset:2px;opacity:0.7;} ' +
    '.gp-em-seg-btn:disabled{opacity:0.45;cursor:not-allowed;} .gp-em-seg-btn:disabled:hover{color:var(--text-tertiary,#94a3b8);background:transparent;} ' +
    /* Sits above the flow strip and the action cluster on purpose: it is the one
       control that must never be covered by a sibling, and a covered close
       button is indistinguishable from a broken one. */
    '.gp-em-close{ position:relative; z-index:3; order:3; font-family:inherit;margin:0;width:auto;min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);font-size:16px;line-height:1;border-radius:10px;padding:8px 12px;cursor:pointer;transition:background 0.2s ease,border-color 0.2s ease;} ' +
    '.gp-em-close:hover{background:rgba(255,255,255,0.12);border-color:rgba(255,255,255,0.28);} .gp-em-close:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    '.gp-em-body{flex:1;min-height:0;padding:18px 22px;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;--td-side-drawer-width-min:360px;--td-side-drawer-width-max:360px;--td-side-drawer-rail-width:54px;} ' +
    '@media (min-width:901px){.gp-em-body.td-side-drawer-layout--right{display:grid;grid-template-columns:minmax(0,1fr) var(--td-side-drawer-width-max,360px);gap:18px;align-items:start;}.gp-em-body.td-side-drawer-layout--right.td-side-drawer-layout--collapsed{grid-template-columns:minmax(0,1fr) var(--td-side-drawer-rail-width,54px);}.gp-em-body .td-side-drawer-main{grid-column:1;grid-row:1;}.gp-em-body .gp-em-side{grid-column:2;grid-row:1;position:static;top:auto;max-height:none;overflow:visible;align-self:start;}.gp-em-body .gp-em-side.td-side-drawer--collapsed{height:auto;min-height:120px;}.gp-em-body.td-side-drawer-layout--collapsed .gp-em-side .td-side-drawer__top{flex-direction:column;align-items:center;gap:8px;width:100%;}.gp-em-body.td-side-drawer-layout--collapsed .gp-em-side .td-side-drawer__actions{flex-direction:column;}.gp-em-body.td-side-drawer-layout--collapsed .gp-em-side .td-side-drawer__title{writing-mode:vertical-rl;transform:rotate(180deg);font-size:11px;line-height:1.1;letter-spacing:0.4px;white-space:nowrap;}} ' +
    // Ghost debug disclosure (GearPackWidget `_gpGhostDebugNode`): a reconciliation
    // surface with 32px+ summary hit area, never a pack control.
    '.gp-ghost-debug{margin:10px 4px 4px;border-top:1px dashed rgba(255,255,255,0.14);padding-top:8px;font-size:11px;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-ghost-debug-sum{cursor:pointer;display:flex;align-items:center;min-height:32px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;} ' +
    '.gp-ghost-debug-sum:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.gp-ghost-debug-hint{margin:4px 0 6px;line-height:1.4;} ' +
    '.gp-ghost-debug-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px;} ' +
    '.gp-ghost-debug-row{display:flex;justify-content:space-between;gap:8px;padding:4px 6px;border-radius:6px;background:rgba(255,255,255,0.04);} ' +
    '.gp-ghost-debug-name{overflow-wrap:anywhere;} ' +
    '.gp-ghost-debug-meta{opacity:0.8;white-space:nowrap;} ' +
    '.gp-em-main{border-radius:16px;border:1px solid rgba(255,255,255,0.10);background:rgba(15,23,42,0.6);padding:4px;} ' +
    // ONE FRAME, NOT TWO. The panel is the stage host, so it carries the frame
    // for the stages that paint their own content (Dead Weight, Summary). The
    // checklist and pack-map stages mount the pack CARD into it, and the card
    // already draws its own border/background/radius — so the panel stood 4px
    // outside it as a second rounded box (user report: `#gp-em-panel` and
    // `at-card widget gp-card` both have a border, "we only need 1 (the later)").
    // Scoped with :has(> .gp-card) so the card's own frame is the only one, and
    // the frameless stages keep theirs. Browsers without :has() simply keep the
    // old double frame — no layout break.
    '#gp-em-panel:has(> .gp-card) { border:0; background:transparent; border-radius:0; padding:0; } ' +
    // The Summary stage embeds the pack-summary dialog's own markup. Those rules
    // describe a viewport modal (fixed height, its own scroll body, its own
    // shadow), so inside this canvas the shell is neutralised and the modal body
    // keeps the only scroll — otherwise the stage would scroll twice.
    '.gp-em-main .pack-summary-modal{position:static;width:auto;max-width:none;height:auto;max-height:none;overflow:visible;border:0;border-radius:0;box-shadow:none;background:transparent;animation:none;} ' +
    '.gp-em-main .pack-summary-modal .summary-modal-body{overflow:visible;max-height:none;flex:0 1 auto;padding:12px 4px;} ' +
    '.gp-em-load-error{margin:12px;padding:14px;border:1px solid rgba(248,113,113,0.45);border-radius:10px;background:rgba(239,68,68,0.10);color:#fecaca;font-size:12px;line-height:1.5;} ' +
    '.gp-em-side{display:flex;flex-direction:column;gap:14px;} ' +
    // Canonical right-side SideDrawer skin. The shared component owns the
    // drawer grid, collapse rail, vertical title and body disclosure.
    '.gp-em-side .td-side-drawer__top{padding:2px 2px 10px;border-bottom:1px solid rgba(255,255,255,0.10);} ' +
    '.gp-em-side .td-side-drawer__title{font-family:Sora,sans-serif;font-size:12px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-primary,#f8fafc);} ' +
    '.gp-em-side .td-side-drawer__body{display:flex;flex-direction:column;gap:14px;min-width:0;} ' +
    '.gp-em-side-collapse,.gp-em-side-expand{position:relative;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;min-width:32px;min-height:32px;margin:0;padding:0;border:1px solid rgba(255,255,255,0.12);border-radius:8px;background:rgba(24,33,54,0.85);color:var(--text-secondary,#94a3b8);font-family:inherit;font-size:14px;font-weight:700;line-height:1;cursor:pointer;transition:background 0.15s,color 0.15s;} ' +
    '.gp-em-side-expand{gap:4px;width:auto;padding:0 10px;font-size:11px;} ' +
    '.gp-em-side-collapse::after,.gp-em-side-expand::after{content:"";position:absolute;inset:-6px;} ' +
    '.gp-em-side-collapse-arrow,.gp-em-side-expand-arrow{display:inline-block;line-height:1;} ' +
    '.gp-em-side-collapse:hover,.gp-em-side-expand:hover{background:rgba(30,41,59,0.98);color:var(--text-primary,#f8fafc);} ' +
    '.gp-em-side-collapse:focus-visible,.gp-em-side-expand:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    '.gp-em--side-collapsed .gp-em-side-collapse{display:none;} ' +
    '.gp-em-side-expand[hidden]{display:none;} ' +
    // How to Pack and Summary do not show a side column at all, so their
    // expand tab must not appear either — it would open nothing.
    '.gp-em[data-gp-em-mode="packmap"] .gp-em-side-expand,.gp-em[data-gp-em-mode="summary"] .gp-em-side-expand{display:none;} ' +
    // How to Pack and Summary are REPORTS, not the writer: the load map is the
    // whole answer to "where does this go", and the summary already states the
    // pack's weights, so the weight/advisory column beside them described the
    // checklist the user is no longer looking at (user request: "summary tab do
    // not show the class=gp-em-side"). Dropping the column also collapses the
    // grid, so the report gets the full width instead of leaving an empty 360px
    // track behind. Keyed on the root's mode attribute, the same fact the stage
    // strip sets, so no second "is this the summary" predicate exists.
    '.gp-em[data-gp-em-mode="packmap"] .gp-em-side{display:none;} ' +
    '.gp-em[data-gp-em-mode="summary"] .gp-em-side{display:none;} ' +
    '.gp-em[data-gp-em-mode="packmap"] .gp-em-body{grid-template-columns:minmax(0,1fr);} ' +
    '.gp-em[data-gp-em-mode="summary"] .gp-em-body{grid-template-columns:minmax(0,1fr);} ' +
    '.gp-em-foot{display:flex;align-items:stretch;justify-content:stretch;gap:10px;padding:8px 16px;border-top:1px solid rgba(255,255,255,0.10);background:rgba(15,23,42,0.95);} ' +
    /* THE LOAD MAP'S EXPORT, in the pack's one action row (user request: move the
       export PDF to `.gp-em-foot`). The pill itself is the map's own
       `.glm-export` — that sheet is mounted with the map — so only the footer's
       touch floor and alignment are stated here. */
    '.gp-em-foot .gp-em-foot-export{flex:0 0 auto;align-self:center;display:flex;} .gp-em-foot .gp-em-foot-export .glm-export{min-height:44px;margin-left:0;align-self:center;display:inline-flex;align-items:center;justify-content:center;padding:0 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.04);color:var(--text-primary,#f8fafc);font:inherit;font-size:12px;font-weight:700;line-height:1;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease,color 0.15s ease;} .gp-em-foot .gp-em-foot-export .glm-export:hover:not(:disabled){background:rgba(255,255,255,0.08);border-color:rgba(255,255,255,0.22);} .gp-em-foot .gp-em-foot-export .glm-export:disabled{opacity:0.45;cursor:not-allowed;} .gp-em-foot .gw-progress-card.gp-em-foot--review{grid-template-columns:minmax(140px,1fr) auto auto;} ' +
    // COMPACT FOOTER (2026-11): one row, not three stacked bands. The status
    // and track share the left cell, the two bulk writes sit beside them, and
    // Confirm owns the right edge. The 44px control floor stays on every
    // button; what shrinks is the padding and the space BETWEEN bands.
    // THE BAR TAKES THE FREE WIDTH (user report: "if width is available in the
    // container, we should let it grow"). The status+track cell was capped by a
    // fraction (0.45fr) while the confirm cell asked for the LARGER fraction
    // (1.25fr) and then sized its button to `fit-content` — so the confirm
    // column sat mostly empty and the progress bar stayed short beside it. The
    // CTA column now sizes to its own button and the status/track cell absorbs
    // everything left over, which is where a progress bar belongs.
    '.gp-em-side .gw-progress-card{display:none;} .gp-em-foot .gw-progress-card{margin-top:0;flex:1;min-width:0;display:grid;grid-template-columns:minmax(84px,1fr) auto auto minmax(180px,auto);align-items:center;gap:8px;padding:6px 10px;} '
    // THE CTAs SIT AT THE RIGHT EDGE (user request 2026-12-12: "the CTAs should
    // all be justify right"). The confirm track holds a 180px floor while the
    // button inside it is content-sized, so the button started at the track's
    // left edge and left a gap against the right one — a CTA that is not flush
    // with the edge it is anchored to. Every trailing cell now ends where the
    // card ends.
    + '.gp-em-foot .gw-progress-card>.gw-pp-actions,.gp-em-foot .gw-progress-card>.gp-em-foot-export,.gp-em-foot .gw-progress-card>.gw-confirm-wrap{justify-self:end;align-self:center;} ' +
    '.gp-em-foot .gw-pp-col{min-width:0;display:flex;flex-direction:column;gap:4px;} .gp-em-foot .gw-pp-track{height:5px;width:100%;} .gp-em-foot .gw-pp-status{font-size:11px;} .gp-em-foot .gw-confirm-wrap{margin-top:0;padding-top:0;border-top:none;flex:0 0 auto;min-width:0;max-width:100%;width:fit-content;} .gp-em-foot .gw-confirm-subtext{display:none;} .gp-em-foot .gw-confirm-btn{min-height:44px;white-space:normal;padding:8px 14px;max-width:100%;width:fit-content;flex:0 0 auto;} .gp-em-foot .gw-confirm-lbl{white-space:nowrap;overflow-wrap:normal;word-break:normal;} .gp-em-foot .gw-pack-btn{min-height:44px;} ' +
    '.gp-em-foot .gw-pack-btn.is-applying{cursor:progress;opacity:.85;} .gp-em-foot .gw-pack-btn.is-applying::before{content:"";display:inline-block;width:11px;height:11px;margin-right:6px;border-radius:50%;border:2px solid currentColor;border-top-color:transparent;animation:gp-em-spin 0.8s linear infinite;} @keyframes gp-em-spin{to{transform:rotate(360deg);}} @media (prefers-reduced-motion:reduce){.gp-em-foot .gw-pack-btn.is-applying::before{animation:none;}} ' +
    /* THE ACTIONS ROW IS ONE ROW, and always was meant to be: `.gw-pp-actions` had
       NO base rule at all, so its four buttons were inline-blocks that wrapped the
       moment their labels stopped fitting — which is why the footer changed shape
       as the counts grew. Now an explicit nowrap flex row with four EQUAL columns,
       so the group reads as one control rather than a ragged list.
       `min-width:0` is load-bearing: without it a flex item refuses to shrink below
       its content, so the row still overflows instead of fitting. */
    '.gp-em-foot .gw-pp-actions{display:flex;flex-wrap:nowrap;align-items:stretch;justify-content:flex-end;gap:8px;width:auto;flex:0 0 auto;} ' +
    '.gp-em-foot .gw-pp-actions .gw-pack-btn{flex:0 1 auto;min-width:0;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:4px 8px;} ' +
    /* The LABEL is its own box so it can ellipsis. On a flex button the bare text
       node becomes an anonymous flex item and `text-overflow` never applies to it,
       so without this span the guard below is silently inert and the row overflows
       the modal instead of truncating. */
    '.gp-em-foot .gw-pack-text{display:inline-flex;align-items:center;justify-content:center;min-width:0;max-width:100%;line-height:1.1;} ' +
    '.gp-em-foot .gw-pack-lbl{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-width:0;max-width:100%;text-align:center;line-height:1.15;white-space:nowrap;} ' +
    /* Stay on 1 line when space is available; responsive rules handle tighter widths. */
    // The count is part of the label's own flex row, not an inline chip with a
    // margin: that margin could push it past the CTA's rounded edge, and the
    // badge's taller line-height sat it a little off the label's centre.
    '.gp-em-foot .gw-pack-lbl .gw-pp-badge{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;box-sizing:border-box;height:1.65em;min-height:0;margin-left:0;padding:0 5px;line-height:1;vertical-align:middle;} ' +
    /* Tabular figures plus a width floor: the badge is a COUNT, and letting it
       change the button width as the number changes makes the whole row twitch
       while you pack. */
    '.gp-em-foot .gw-pp-badge{flex:none;font-variant-numeric:tabular-nums;min-width:1.6em;text-align:center;line-height:1.1;} ' +
    // Dead weight tab: this footer is a row of three SHORT controls, not a
    // progress card with a CTA hung off it — so every one of them is sized to
    // its own label and the row is right-aligned.
    //
    // `.gw-confirm-btn { width:100% }` + `.gw-confirm-wrap { flex:1 1 auto }` is
    // what the CHECKLIST footer wants (one lone CTA that owns the row), and here
    // it made a two-word "OK" stretch the whole width beside two other buttons:
    // a button 500px wide to say "OK" is a control that misstates how much
    // saying it will do. `width:auto` with a `0 0 auto` wrap is the content
    // width; the ≤600px rule below still goes full-width, where a full-width
    // touch target is the right answer on a phone.
    // ONE ROW AT EVERY WIDTH (user request): the footer is a single centered
    // line. The action pair yields — and scrolls below 400px — instead of
    // wrapping the OK onto a second line; Export and OK stay content-sized at
    // the trailing edge. The high-specificity selectors below also survive the
    // ≤600px phone block, which stacks the other footers.
    '.gp-em-foot .gw-progress-card.gp-em-foot--ack{display:flex;flex-direction:row;align-items:center;justify-content:flex-end;flex-wrap:nowrap;gap:8px;row-gap:0;} '
    + '.gp-em-foot .gw-progress-card.gp-em-foot--ack .gp-em-dw-acts{align-items:center;width:auto;min-width:0;flex:1 1 auto;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;} '
    + '.gp-em-foot .gw-progress-card.gp-em-foot--ack .gp-em-dw-acts .gw-pack-btn{flex:0 0 auto;} '
    + '.gp-em-foot .gw-progress-card.gp-em-foot--ack .gp-em-foot-export,.gp-em-foot .gw-progress-card.gp-em-foot--ack .gp-em-foot-export .glm-export{width:auto;flex:0 0 auto;} '
    + '.gp-em-foot .gw-progress-card.gp-em-foot--ack .gw-confirm-wrap{width:fit-content;flex:0 0 auto;min-width:0;} '
    + '.gp-em-foot .gw-progress-card.gp-em-foot--ack .gw-confirm-btn{width:fit-content;} '
    + '.gp-em-foot--ack .gw-confirm-wrap{flex:0 0 auto;min-width:0;width:fit-content;} .gp-em-foot--ack .gw-confirm-btn{width:fit-content;} ' +
    /* The review steps (How to Pack · Summary) keep the progress card and one short
       Done button, so the confirm column does not need its 200px hold for a CTA
       caption — letting it shrink keeps the progress line the wide element. */
    '.gp-em-foot--review .gw-confirm-wrap{min-width:0;} ' +
    /* THE DEAD-WEIGHT LIST IS A LIST, NOT A DECK OF CARDS: it runs to two dozen
   rows in five groups, and every gap between them was height the reader had to
   scroll past to reach the next group (user request 2026-11-23: "reduce wasted
   height"). The 6px gaps and 12px frame were chosen for a three-row card. The
   ROW's touch target is untouched — it is the 44px verdict pill inside it,
   which keeps its `min-height`; only the padding and the gaps around it
   shrink. */
    '.gp-em-dw{display:flex;flex-direction:column;gap:6px;padding:8px 10px;} .gp-em-dw-scope{font-size:10px;line-height:1.2;margin:0;color:var(--text-tertiary,#94a3b8);} ' +
    // ROW HEIGHT IS THE CONTROL, NOT THE PADDING. The verdict pill is a 44px
    // touch target (AGENTS §5.2), so 8px of row padding above and below it was
    // 16px of empty space around a 14px line — measured at 62px per row. 2px
    // vertical padding leaves the row at 48px with every target unchanged
    // (measured), which is 14px back per row on a list that runs to seventeen.
    '.gp-em-dw-row{display:flex;align-items:center;gap:6px;padding:0 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.03);} .gp-em-dw-ico{font-size:15px;line-height:1;flex:0 0 auto;} .gp-em-dw-ico img{display:block;width:17px;height:17px;object-fit:cover;border-radius:4px;} .gp-em-dw-label{flex:1;min-width:0;display:flex;align-items:center;gap:6px;} .gp-em-dw-label>.gp-badge{flex:0 0 auto;} .gp-em-dw-name{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-weight:750;} .gp-em-dw-wt{font-size:10.5px;font-weight:700;color:var(--text-tertiary,#94a3b8);flex:0 0 auto;} ' +
    // The next-trip TIP is the one line here that asks for an ACTION, so it is
    // toned like a hint (accent, left rule) rather than like the amber summary
    // bar directly above it: two amber blocks in a row would read as the same
    // statement twice, which is what happened while it had no rule at all and
    // landed as bare body text between two styled boxes. Text only — the words
    // ARE the instruction, so there is nothing for an icon to add.
    '.gp-em-dw-tip{padding:9px 11px;border-radius:10px;border:1px solid rgba(6,182,212,0.28);border-left:3px solid rgba(6,182,212,0.55);background:rgba(6,182,212,0.07);color:var(--text-secondary,#cbd5e1);font-size:10.5px;font-weight:700;line-height:1.45;} ' +
    '.gp-em-dw-sort{margin:0 0 0 auto;padding:3px 8px;border-radius:6px;font:inherit;font-size:9.5px;font-weight:800;cursor:pointer;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.05);color:var(--text-secondary,#cbd5e1);} ' +
    '.gp-em-dw-sort[aria-pressed="true"]{border-color:rgba(6,182,212,0.5);background:rgba(6,182,212,0.12);color:#67e8f9;} ' +
    '.gp-em-dw-sort:hover{filter:brightness(1.2);} ' +
    '.gp-em-dw-sort:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    '@media (max-width:720px),(pointer:coarse){.gp-em-dw-sort{min-height:44px;padding:6px 12px;}} ' +
    '.gp-em-dw-toggle{margin:0;width:auto;min-height:44px;display:inline-flex;align-items:center;gap:4px;flex:0 0 auto;padding:0 10px;border-radius:8px;border:1px solid rgba(16,185,129,0.4);background:rgba(16,185,129,0.12);color:#6ee7b7;font:inherit;font-size:9px;font-weight:800;cursor:pointer;transition:all 0.15s ease;} .gp-em-dw-toggle.unused{border-color:rgba(239,68,68,0.45);background:rgba(239,68,68,0.12);color:#fca5a5;} .gp-em-dw-toggle:hover{filter:brightness(1.15);} .gp-em-dw-tag{flex:0 0 auto;font-size:9px;font-weight:800;padding:3px 8px;border-radius:99px;} .gp-em-dw-tag.used{color:#6ee7b7;background:rgba(16,185,129,0.12);} .gp-em-dw-tag.unused{color:#fca5a5;background:rgba(239,68,68,0.12);} .gp-em-dw-tag{display:inline-flex;align-items:center;gap:4px;} .gp-em-dw-empty{font-size:11px;color:var(--text-tertiary,#94a3b8);padding:16px 12px;text-align:center;} ' +
    // The note door and its editor. The door keeps the toggle's box (44px) so
    // the row's two controls share one baseline, and it is QUIETER than the
    // verdict: marking used/unused is the decision, the note explains it.
    // A WATER CARRY'S SHARES (the cooking water, the animals' bottles): a note
    // under the row that holds them, indented to read as "inside", at the muted
    // weight of a caption so it is never mistaken for a second item with its own
    // verdict. See `_dwWaterFolding`.
    '.gp-em-dw-share{display:flex;align-items:center;gap:6px;margin:0 10px;padding:2px 8px 2px 26px;border-radius:8px;background:rgba(148,163,184,0.06);font-size:10.5px;line-height:1.35;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-dw-share-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;} ' +
    '.gp-em-dw-share-tag{flex:0 0 auto;font-size:8.5px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-tertiary,#94a3b8);opacity:0.8;} ' +
    '.gp-em-dw-share-wt{margin:0 0 0 auto;flex:0 0 auto;font-variant-numeric:tabular-nums;font-weight:700;} ' +
    '.gp-em-dw-note-btn{margin:0;width:auto;min-height:44px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;padding:4px 10px;border-radius:8px;border:1px dashed rgba(148,163,184,0.45);background:transparent;color:var(--text-secondary,#94a3b8);font:inherit;font-size:9px;font-weight:800;cursor:pointer;transition:color 0.15s ease,border-color 0.15s ease,background 0.15s ease;} ' +
    '.gp-em-dw-note-btn:hover{color:#e0f2fe;border-color:rgba(56,189,248,0.55);} ' +
    '.gp-em-dw-note-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    '.gp-em-dw-note-btn[aria-expanded="true"]{color:#e0f2fe;border-style:solid;border-color:rgba(56,189,248,0.55);background:rgba(56,189,248,0.10);} ' +
    '.gp-em-dw-note-panel{display:flex;flex-direction:column;gap:7px;margin:2px 0 9px;padding:9px 11px;border-radius:10px;border:1px solid rgba(56,189,248,0.28);background:rgba(56,189,248,0.06);} ' +
    '.gp-em-dw-note-panel[hidden]{display:none;} ' +
    '.gp-em-dw-note-input{width:100%;box-sizing:border-box;resize:vertical;min-height:56px;margin:0;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:rgba(0,0,0,0.25);color:var(--text-primary,#f8fafc);font:inherit;font-size:11.5px;line-height:1.35;} ' +
    '.gp-em-dw-note-input:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;} ' +
    '.gp-em-dw-note-acts{display:flex;align-items:center;gap:8px;flex-wrap:wrap;} ' +
    '.gp-em-dw-note-save,.gp-em-dw-note-cancel{margin:0;width:auto;min-height:44px;padding:0 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);font:inherit;font-size:10.5px;font-weight:800;cursor:pointer;} ' +
    '.gp-em-dw-note-save{border-color:rgba(16,185,129,0.5);background:rgba(16,185,129,0.14);color:#6ee7b7;} ' +
    '.gp-em-dw-note-save:hover{filter:brightness(1.12);} ' +
    '.gp-em-dw-note-cancel{color:var(--text-secondary,#94a3b8);} ' +
    '.gp-em-dw-note-save:focus-visible,.gp-em-dw-note-cancel:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    '.gp-em-dw-group{display:flex;flex-direction:column;gap:4px;} ' +
    '.gp-em-dw-group-hd{display:flex;align-items:center;gap:7px;margin:0;padding:0 2px;line-height:1.15;font-size:10px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-dw-group-ico{font-size:13px;line-height:1;flex:0 0 auto;} ' +
    '.gp-em-dw-group-name{color:var(--text-secondary,#cbd5e1);} ' +
    '.gp-em-dw-group-meta{margin-left:auto;font-weight:700;letter-spacing:0.2px;text-transform:none;} ' +
    '.gp-em-dw-group-dead{color:#fca5a5;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.32);border-radius:99px;padding:2px 7px;letter-spacing:0.2px;text-transform:none;} ' +
    '.gp-em-dw-group-rows{display:flex;flex-direction:column;gap:3px;} ' +
    '.gp-em-dw-row{position:relative;cursor:pointer;} ' +
    // The plan's lines are MIRRORS of its one row: readable, indented under the
    // section, and carrying no control of their own.
    '.gp-em-dw-row--mirror{cursor:default;padding-left:22px;background:transparent;border-color:rgba(255,255,255,0.04);} ' +
    '.gp-em-dw-mirror-state{flex:0 0 auto;font-size:10px;font-weight:800;letter-spacing:0.2px;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-dw-mirror-state.is-unused{color:#fca5a5;} ' +
    '.gp-em-dw-plan-toggle{margin-left:auto;flex:0 0 auto;} ' +
    '.gp-em-dw-row:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    /* ── The dead-weight companion card ─────────────────────────────────────
       Same surface language as its siblings (a `.gc-card` with a collapsible
       head), sized for the side column. The bars are the point: the reader is
       asking "which CATEGORY is my dead weight in", and a number per category
       answers it without reading a row. Widths are percentages of the DEAD
       weight, so the pills always add up to the headline above the list. */
    /* The dead-weight tab's own action group. It stays its OWN class rather than
       `.gw-pp-actions`: that class belongs to the progress-card column
       (`.gw-pp-col`) this footer deliberately does not render, where
       `width:100%` means "the column" — while this group is a SIBLING of the OK
       and needs `flex:1 1 auto` to own what the OK leaves. The layout differs;
       the BEHAVIOUR must not. The three narrow-width rules that decide how four
       action buttons survive a small screen — the ≤600 sizing, the ≤560 glyph
       drop and the ≤400 scroll — name BOTH selectors rather than sharing one
       class, so the two rows cannot drift apart the way they had: at 600px this
       row used to fold into a four-tall column (297px of footer) while the
       checklist's row stayed one line (178px). */
    // The group OWNS the width the OK leaves — `flex:1 1 auto`, not a
    // content-width `0 1 auto` button strip hugging the right edge with the
    // rest of the row empty (user request: "expand the buttons so they take
    // the available width"). This is the card's whole reason to be a card: the
    // four controls ARE the tab's actions, so the row they sit on belongs to
    // them.
    //
    // The buttons divide that width evenly (`1 1 0`, equal basis) rather than
    // each keeping its label's width, so the four read as one group of peers
    // instead of one long control plus three short ones. Basis `0` keeps the
    // property the `0 1 auto` group was chosen for: an item with a zero basis
    // and `min-width:0` can always narrow, so a footer too tight for four
    // labels still lets them wrap their labels (`.gw-pack-lbl` wraps) and
    // never runs the group under the OK beside it — the row itself wraps as a
    // last resort. The OK keeps `0 0 auto`: it is the one control that must
    // never be the thing that gives way.
    /* THE CONFIRM STAGE's view — a state, the list's standing, and what the
       gate does. It offers no second write: confirming has ONE control, the
       footer's button, and this stage points at it. */
    '.gp-em-cf{display:flex;flex-direction:column;gap:10px;padding:14px 16px;} ' +
    '.gp-em-cf-head{display:flex;align-items:baseline;gap:10px;} ' +
    '.gp-em-cf-state{font:800 13px/1.25 Sora,Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);} ' +
    '.gp-em-cf.is-done .gp-em-cf-state{color:#6ee7b7;} ' +
    '.gp-em-cf-pct{margin-left:auto;font:800 12px/1 Sora,Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-cf-lead{margin:0;font-size:12px;line-height:1.5;color:var(--text-secondary,#cbd5e1);} ' +
    '.gp-em-cf-track{height:5px;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden;} ' +
    '.gp-em-cf-fill{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,rgba(6,182,212,0.9),rgba(16,185,129,0.9));} ' +
    '.gp-em-cf.is-done .gp-em-cf-fill{background:rgba(16,185,129,0.9);} ' +
    '.gp-em-cf-note{margin:0;padding:9px 11px;border-radius:10px;border:1px solid rgba(245,158,11,0.35);background:rgba(245,158,11,0.09);font-size:11px;font-weight:700;line-height:1.45;color:#fcd34d;} ' +
    '.gp-em-cf-h{margin:4px 0 0;font-size:10px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-cf-list{margin:0;padding:0 0 0 16px;display:flex;flex-direction:column;gap:6px;font-size:11.5px;line-height:1.45;color:var(--text-secondary,#cbd5e1);} ' +
    '.gp-em-cf-hint{margin:0;font-size:11px;font-weight:700;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-dw-acts{display:flex;gap:8px;min-width:0;flex:1 1 auto;} ' +
    '.gp-em-dw-acts .gw-pack-btn{flex:1 1 0;min-width:0;justify-content:center;} ' +
    '.gp-em-dw-acts .gw-pack-btn[aria-pressed="true"]{background:rgba(6,182,212,0.15);border-color:rgba(6,182,212,0.55);color:#67e8f9;} ' +
    '.gp-em-dwc-card{display:flex;flex-direction:column;} ' +
    '.gp-em-dwc-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,0.07);} ' +
    // `gap`, not the space in the markup: this is a FLEX container, and a
    // whitespace-only text node between two flex items is dropped, not
    // rendered — so "⚖️ Dead Weight Breakdown" arrived as "⚖️Dead Weight
    // Breakdown". The modal's own title and every other icon+label row in this
    // stylesheet space them with a gap for the same reason.
    '.gp-em-dwc-title{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:800;color:#fff;} ' +
    '.gp-em-dwc-body{display:flex;flex-direction:column;gap:9px;padding:11px 12px;} ' +
    '.gp-em-dwc-bars{display:flex;flex-direction:column;gap:6px;} ' +
    '.gp-em-dwc-row{display:flex;align-items:center;gap:7px;font-size:10.5px;} ' +
    '.gp-em-dwc-ico{font-size:12px;width:15px;flex:0 0 15px;text-align:center;} ' +
    '.gp-em-dwc-name{flex:1;min-width:0;color:#cbd5e1;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;} ' +
    // The one place the totals are stated. Amber, like the dead-weight family,
    // and it sits directly under the card's head so the number and the bars it
    // divides read as one block.
    '.gp-em-dwc-sum{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;} ' +
    '.gp-em-dwc-total{font-size:12.5px;font-weight:850;color:#fbbf24;} ' +
    '.gp-em-dwc-count{font-size:10.5px;font-weight:700;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-dwc-bar{width:52px;height:6px;flex:0 0 52px;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden;} ' +
    '.gp-em-dwc-fill{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#f59e0b,#ef4444);} ' +
    '.gp-em-dwc-wt{font-family:var(--font-mono,monospace);font-size:10px;font-weight:700;color:#fca5a5;white-space:nowrap;} ' +
    '.gp-em-dwc-pct{font-size:9.5px;font-weight:800;color:var(--text-tertiary,#94a3b8);min-width:30px;text-align:right;} ' +
    '.gp-em-dwc-insight{margin:0;font-size:10px;line-height:1.45;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-dwc-scope{margin:0;font-size:9.5px;color:var(--text-tertiary,#94a3b8);} ' +
    '.gp-em-dwc-acts{display:flex;} ' +
    '.gp-em-dwc-btn{width:100%;min-height:44px;padding:8px 10px;border-radius:8px;font:inherit;font-size:10px;font-weight:800;cursor:pointer;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.12);color:#67e8f9;} ' +
    '.gp-em-dwc-btn:hover{filter:brightness(1.15);} ' +
    '.gp-em-dwc-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;} ' +
    '.gp-em-dwc-btn[disabled],.gp-em-dwc-btn[aria-disabled="true"]{opacity:0.5;cursor:not-allowed;} ' +

    // The open-row rules are keyed on the ONE class the popover machinery owns
    // (`GP_ROW_OPEN_CLS`). The Dead Weight rows are not `.gp-item`, so the
    // widget's own `.gp-item.<open> .gp-detail-pop` reveal rule does not reach
    // them — these three rules are the same contract stated for this row shape.
    // The `[hidden]` companion must stay beside the reveal: the reveal is what
    // makes a stale `hidden` shell reappear, and a hidden shell that stays
    // hidden is how a row once toggled a class and painted nothing.
    '.gp-em-dw-row.' + GP_ROW_OPEN_CLS + '{border-color:rgba(6,182,212,0.45);background:rgba(6,182,212,0.07);} ' +
    '.gp-em-dw-row .gp-detail-pop{position:absolute;right:4px;top:calc(100% - 6px);width:320px;max-width:min(320px,calc(100vw - 24px));z-index:1000;} ' +
    '.gp-em-dw-row.' + GP_ROW_OPEN_CLS + ' .gp-detail-pop{display:block;} ' +
    '.gp-em-dw-row.' + GP_ROW_OPEN_CLS + ' .gp-detail-pop[hidden]{display:none;} ' +

    '@media (max-width:900px){.gp-em-body{grid-template-columns:1fr;padding:14px;}.gp-em-side-collapse{left:0;top:8px;}.gp-em-head{padding:12px 14px;gap:10px;flex-wrap:wrap;}.gp-em-head-actions{order:4;flex-basis:100%;margin-left:0;justify-content:flex-start;}.gp-em-title{order:1;flex:1;min-width:0;}.gp-em-close{order:2;}.gp-em-journey{order:5;flex-basis:100%;margin-left:0;}.gp-em-seg{order:3;flex-basis:100%;margin-left:0;}.gp-em-foot{padding:10px 14px;}} ' +
    /* Between 600 and 768px the CHECKLIST card lays its row out so tightly that
       its own action row is starved. The CTA holds its content width (299px of nowrap label,
       `flex:0 0 auto`), the column beside it is `flex:1` with a zero basis, and
       a zero basis on a shrinkable item takes no share of an overflow — so
       nothing yields and the four buttons are left with whatever remains:
       measured at 640px, 267px for four controls, i.e. 61px each, 7-9 wrapped
       lines and an ELLIPSISED label (the one outcome this footer is not allowed
       to produce). The squeeze reaches further than it looks: at 700px the same
       buttons get 76px and nine wrapped lines, and Unpack All still ellipsises.
       Stacking the card at 768px gives the row the full card width instead,
       which is where this footer stops trading label integrity for one row.
       The ack card is deliberately EXCLUDED: its OK is 82px, so its own row
       still has 484px at 640px and needs no help — and stretching it would
       undo the content-sized OK the tests pin for this footer. The ≤600 block below
       still covers both cards, as it always did. */
    /* ONE ROW, EVEN WHEN IT HAS TO SHRINK (user request: "make the first
       component with the progressbar width flexible, so if have width the ctas
       could be shown in 1 single line"). The progress column used to force the
       card to stack at 768px; now it yields instead — its 64px floor is a
       visible track, and the actions/confirm keep a row of their own rather
       than three wrapped lines. The ≤600px rule below still stacks on phones. */
    // Same split as the base rule (the bar takes the free width, the CTA sizes
    // to its button) — the fractions here were the narrow-screen copy of it.
    '@media (max-width:768px){.gp-em-foot .gw-progress-card:not(.gp-em-foot--ack){display:grid;grid-template-columns:minmax(56px,1fr) auto auto minmax(160px,auto);align-items:center;gap:8px;}} ' +
    '@media (max-width:600px){.gp-em-foot{flex-direction:column;gap:10px;}.gp-em-foot .gw-progress-card{width:100%;flex-direction:column;align-items:stretch;gap:10px;}.gp-em-foot .gp-em-foot-export,.gp-em-foot .gp-em-foot-export .glm-export{width:100%;}.gp-em-foot .gw-confirm-wrap{width:100%;min-width:0;}.gp-em-foot .gw-confirm-btn{width:100%;}.gp-em-foot .gw-pp-actions,.gp-em-foot .gp-em-dw-acts{width:100%;gap:6px;}.gp-em-foot .gw-pp-actions .gw-pack-btn,.gp-em-foot .gp-em-dw-acts .gw-pack-btn{flex:1 1 0;font-family:inherit;padding:0 6px;font-size:11.5px;gap:4px;}} /* Below this the four labels stop fitting BESIDE their glyphs, and the glyph is the right thing to lose: it is aria-hidden decoration while the label is the accessible name. Dropping it keeps all four controls on one row AND readable; truncating \u201cUnpack All\u201d to \u201cUn\u2026\u201d instead would make the button lie about what it does. Measured at 414px: with the glyph, all four labels ellipsised; without it, none. BOTH action rows take this rule: the dead-weight row has longer labels still (\u201cShow unused only\u201d, \u201cMark all as used\u201d), so the glyph is even less affordable beside them. */ @media (max-width:560px){.gp-em-foot .gw-pp-actions .gw-pack-btn .gp-em-foot-ico,.gp-em-foot .gp-em-dw-acts .gw-pack-btn .gp-em-foot-ico{display:none;}.gp-em-foot .gw-pp-actions .gw-pack-btn,.gp-em-foot .gp-em-dw-acts .gw-pack-btn{padding:0 4px;font-size:11px;gap:3px;}} /* At the narrowest phones even glyph-less labels stop fitting: four labels plus two count badges need ~300px and a 320px viewport leaves 252px. Ellipsis there would read \u201cUn\u2026\u201d, i.e. the button lying about what it does \u2014 so below 400px the row SCROLLS instead, still one line, each control keeping its whole label. A scrollable action row is the honest answer; a truncated label is not. BOTH action rows take this rule too: below 400px the dead-weight row keeps its four labels (the longest pair included) in the same way the checklist row does — by keeping their whole text and scrolling. */ @media (max-width:400px){.gp-em-foot .gw-pp-actions,.gp-em-foot .gp-em-dw-acts{overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none;-ms-overflow-style:none;padding-bottom:1px;}.gp-em-foot .gw-pp-actions::-webkit-scrollbar,.gp-em-foot .gp-em-dw-acts::-webkit-scrollbar{display:none;}.gp-em-foot .gw-pp-actions .gw-pack-btn,.gp-em-foot .gp-em-dw-acts .gw-pack-btn{flex:0 0 auto;padding:0 8px;}} ';
  // ONE ROW WHEN THE FOOTER HAS THE ROOM (user request 2026-11-13: "if width is
  // available try to place the CTAs in 1 row"). The layout answered the WINDOW,
  // but this card is often embedded in a narrow panel: a 480px editor on a wide
  // screen stacked its three groups while a cramped 700px window still kept them
  // side by side. These rules measure the FOOTER (`container-type`), so three
  // groups sit on one line from 430px of real width; below that the phone rules
  // above still stack them, which is the honest answer at 320px.
  //
  // Appended AFTER the viewport blocks on purpose: container rules and media
  // queries carry no specificity, so the last one wins.
  style.textContent += ' .gp-em-foot{container-type:inline-size;} '
    + '@container (min-width:430px){'
    + '.gp-em-foot .gw-progress-card{width:auto;grid-template-columns:minmax(0,1fr) auto auto minmax(170px,auto);gap:8px;padding:6px 10px;} '
    + '.gp-em-foot .gw-pp-actions,.gp-em-foot .gp-em-dw-acts{width:auto;} '
    + '.gp-em-foot .gw-confirm-wrap{width:fit-content;min-width:0;} '
    + '.gp-em-foot .gw-confirm-btn{width:fit-content;} '
    + '.gp-em-foot .gw-pp-status{overflow-wrap:anywhere;} '
    + '} '
    + '@container (min-width:620px){'
    + '.gp-em-foot .gw-progress-card{grid-template-columns:minmax(90px,1fr) auto auto minmax(200px,auto);} '
    + '} '
    // THE REVIEW FOOTER IS THREE CELLS, NOT FOUR.
    //
    // Its card holds exactly three children — the progress column and the two
    // CTAs — while the shared footer grid reserves four tracks. The empty fourth
    // track kept its width (`minmax(180px,auto)` / `minmax(200px,auto)`), so
    // Export and Done stopped short of the right edge and the progress bar never
    // took the room they left (user request 2026-11-23: "justify the ctas to the
    // right (let the progress bar grow the available width)"). Appended after the
    // media and container blocks because those carry no specificity either, and
    // written with the card's own class so it outranks the shared four-track rule
    // at every width.
    + '.gp-em-foot .gw-progress-card.gp-em-foot--review{display:grid;grid-template-columns:minmax(0,1fr) auto auto;} '
    + '.gp-em-foot .gw-progress-card.gp-em-foot--review .gw-pp-col{min-width:0;width:100%;} '
    + '.gp-em-foot .gw-progress-card.gp-em-foot--review .gp-em-foot-export,.gp-em-foot .gw-progress-card.gp-em-foot--review .gw-confirm-wrap{justify-self:end;}';
  try { doc.head.appendChild(style); } catch (_) {}
  return true;
}

/* ── The dead-weight numbers, ONCE ─────────────────────────────────────────
 *
 * The list (`renderGearPackDeadWeight`) and its companion card are the same
 * question asked twice — "how much of this pack did not get used, and where".
 * Two passes over the rows meant two answers: the companion's category pills
 * could add up to a different total than the headline above the list, which is
 * the one number the reader checks the pills against.
 *
 * Pure: it reads the view model and the caller's seams (packed / used /
 * weight / category / order) and returns figures. Both renderers paint it, so
 * there is nothing to keep in step but the markup.
 *
 * The unused count is SPLIT by whether a closet record exists for the row: a
 * placeholder (`_ghost`) can be flagged but cannot be tagged, because there is
 * no closet row to write the tag to.
 *
 * @returns {{deadG:number, unusedCount:number, closetUnused:number,
 *   placeholderUnused:number, packTotalG:number, pct:number,
 *   groups:Array<{key:string,label:string,icon:string,n:number,unused:number,deadG:number,pct:number}>,
 *   worst:Array<{name:string,wt:number}>,
 *   unused:Array<{name:string,wt:number,catKey:string,item:Object}>}}
 */
function deadWeightSummary(vm, context) {
  var ctx = context || {};
  vm = vm || {};
  var items = Array.isArray(vm.items) ? vm.items : [];
  var packedKeys = vm.packedKeys || {};
  var usedKeys = vm.usedKeys || {};
  var norm = ctx.norm || function (value) { return String(value || '').toLowerCase(); };
  var packedHas = ctx.packedHas || function (keys, name) { return !!(keys && keys[norm(name)]); };
  var catOfItem = ctx.catOfItem || function (item) { return (item && item.category) || ''; };
  var catLabel = ctx.catLabel || function (c) { return String(c || ''); };
  var catIcon = ctx.catIcon || function () { return ''; };
  // A key → RANK lookup (the host passes Core's `_catRank`). Unranked categories
  // fall to `undefined`, which the sort below reads as "last, stable".
  var catRank = ctx.catRank || function () { return undefined; };
  // WHETHER A FLAGGED ROW HAS A CLOSET RECORD AT ALL. A packed placeholder
  // (`_ghost`) is on the list but not in the closet, so "tag it in your closet"
  // is a write with nothing to write to. The owner may hand over the precise
  // question (`ctx.inCloset`); the flags the pack itself carries are the
  // fallback, because they state the same fact `gearTagLowUtilization` acts on.
  var inCloset = typeof ctx.inCloset === 'function' ? ctx.inCloset : function (item) {
    return !(item && (item._ghost === true || item.notInCloset === true));
  };
  // CAN THIS ROW BE MARKED WORN? A CONSUMABLE cannot — water and food are eaten,
  // not worn — so the dead-weight hint may not offer it (user request: "in this
  // case we cannot mark it worn so remove that part of the sentence"). The owner
  // hands over the real answer (Core's `_countsAs`, the resolver the row's own
  // toggle uses); the item's own declaration is the fallback so a standalone
  // call still refuses to offer "Worn" on a consumable.
  var canWear = typeof ctx.canWear === 'function'
    ? function (item) { return ctx.canWear(item) !== false; }
    : function (item) {
      var t = String((item && (item.weightType || item.countsAs)) || '').toLowerCase();
      return !(t === 'consumable' || (item && item._derivedHydration === true));
    };
  var rowWeight = typeof ctx.rowWeight === 'function'
    ? function (item) { return Number(ctx.rowWeight(item)) || 0; }
    : function (item) { return Number((item && (item.weight || item.weightG)) || 0) || 0; };

  /* The trip's water is one element here too — see `_dwWaterFolding`. */
  var waterFolding = _dwWaterFolding(items, packedKeys, ctx, norm, packedHas, rowWeight);
  var deadG = 0;
  var packTotalG = 0;
  var unusedCount = 0;
  var closetUnused = 0;
  var placeholderUnused = 0;
  var byCat = {};
  var worst = [];
  // The rows themselves, for callers that need the list (the PDF export) rather
  // than only its figures. This is the ONE unused-row rule: both the summary and
  // the export read the same loop, so they cannot disagree about what is dead.
  var unused = [];
  for (var i = 0; i < items.length; i++) {
    var item = items[i] || {};
    var name = item.name || item.item || item._name || '';
    if (!name || !packedHas(packedKeys, name)) continue;
    var key = norm(name);
    /* A SHARE OF WATER CARRY IS NOT AN ITEM: its litres are already inside the
       anchor row, so counting it here is what made this review's total heavier
       than the pack (see `_dwWaterFolding`). */
    if (key && waterFolding.folded[key]) continue;
    var wt = rowWeight(item);
    packTotalG += wt;
    var isUnused = _dwIsUnused(usedKeys, key, item);
    var catKey = _dwPlanRow(item) ? PLAN_DW_GROUP : (catOfItem(item) || '');
    var g = byCat[catKey];
    if (!g) { g = byCat[catKey] = { key: catKey, n: 0, unused: 0, deadG: 0 }; }
    g.n++;
    if (!isUnused) continue;
    deadG += wt;
    unusedCount++;
    // …split by what a closet tag could reach (see `inCloset`).
    if (inCloset(item)) closetUnused++;
    else placeholderUnused++;
    g.unused++;
    g.deadG += wt;
    // Heaviest first: the rows that cost the most are the ones worth deciding
    // about, and the companion's insight line names them.
    worst.push({ name: name, wt: wt, wornable: canWear(item) });
    unused.push({ name: name, wt: wt, catKey: catKey, item: item });
  }
  var groups = [];
  for (var ck in byCat) {
    if (Object.prototype.hasOwnProperty.call(byCat, ck)) groups.push(byCat[ck]);
  }
  // The OWNER's category order first, then anything it does not rank, by name
  // so the order is still stable — the same rule the list uses, so the pills
  // and the groups read in the same sequence.
  groups.sort(function (a, b) {
    // The plan's rows are the LAST section whatever the taxonomy ranks: they are
    // a mirror of the planner card, read after the gear.
    var ap = a.key === PLAN_DW_GROUP ? 1 : 0;
    var bp = b.key === PLAN_DW_GROUP ? 1 : 0;
    if (ap !== bp) return ap - bp;
    var oa = catRank(a.key);
    var ob = catRank(b.key);
    var oaN = typeof oa === 'number' && isFinite(oa) ? oa : Number.MAX_SAFE_INTEGER;
    var obN = typeof ob === 'number' && isFinite(ob) ? ob : Number.MAX_SAFE_INTEGER;
    if (oaN !== obN) return oaN - obN;
    return String(a.key).localeCompare(String(b.key));
  });
  for (var gi = 0; gi < groups.length; gi++) {
    var giPlan = groups[gi].key === PLAN_DW_GROUP;
    groups[gi].label = giPlan
      ? (ctx.t ? _dwPlanLabel(ctx.t) : ((_dwPlanSectionMeta() || {}).label || PLAN_DW_LABEL_FALLBACK))
      : (catLabel(groups[gi].key) || String(groups[gi].key));
    groups[gi].icon = giPlan ? _dwPlanIcon() : catIcon(groups[gi].key);
    // Share of the DEAD weight, not of the pack: a pill is a slice of the
    // problem, so it answers "how much of the 180 g is this category".
    groups[gi].pct = deadG > 0 ? Math.round((groups[gi].deadG / deadG) * 100) : 0;
  }
  worst.sort(function (a, b) { return b.wt - a.wt; });
  // The heaviest category that CARRIES dead weight — the companion's one-line
  // verdict. Taken from the already-sorted groups (owner's order, so the
  // heaviest is found by comparing grams, never by re-ranking categories here).
  var worstCategory = null;
  for (var wi = 0; wi < groups.length; wi++) {
    var wg = groups[wi];
    if (!wg.unused) continue;
    if (!worstCategory || wg.deadG > worstCategory.deadG) worstCategory = wg;
  }
  // `totalText` is the "how do I say the total" RULE, and it belongs with the
  // numbers: the list used to own it as a local string, which is why the copy
  // could differ between the two surfaces painting the same figures. "None" is
  // only true when NOTHING is flagged — three items the seam weighs at 0 g are
  // flagged, and reading "Dead weight: None · 3 items unused" states the
  // opposite of what is on screen.
  var t = ctx.t || function (_key, fallback) { return fallback; };
  var tFormat = ctx.tFormat || function (key, fallback, vars) {
    var value = t(key, fallback);
    Object.keys(vars || {}).forEach(function (name) { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  };
  var fmtWt = ctx.fmtWt || function (value) { return String(value || 0) + ' g'; };
  var totalText = unusedCount === 0
    ? t('widget.gearpack.modal.deadweight.none', 'None')
    : (deadG > 0
      ? fmtWt(deadG)
      : tFormat('widget.gearpack.modal.deadweight.noWeight', '{n} marked, no recorded weight', { n: unusedCount }));
  return {
    deadG: deadG,
    unusedCount: unusedCount,
    closetUnused: closetUnused,
    placeholderUnused: placeholderUnused,
    packTotalG: packTotalG,
    pct: packTotalG > 0 && deadG > 0 ? Math.round((deadG / packTotalG) * 100) : 0,
    totalText: totalText,
    groups: groups,
    worst: worst,
    unused: unused,
    worstCategory: worstCategory
  };
}

/* The toast body for "tag the closet", in ONE place.
 *
 * Two callers print it (this card and the trip summary's card) and it says two
 * things, because the action does two things' worth of reporting: how many rows
 * were tagged, and how many flagged rows could NOT be. The second number is the
 * one that used to be invisible — a packed placeholder has no closet row to tag,
 * so a toast reading "3 items tagged" answered a question nobody asked while
 * three of the user's own flags went unmentioned.
 *
 * `t`/`tFormat` are passed in because this module has no imports by design; the
 * trip summary's card resolves the same two keys through its own bridge, so the
 * SENTENCE is shared even though the lookups are not.
 */
function closetTagToastBody(t, tFormat, res) {
  var tagged = Number(res && res.tagged) || 0;
  var skipped = Number(res && res.notInCloset) || 0;
  // …and a third kind of row the press cannot reach, for a DIFFERENT reason: a
  // Water Carry / Electrolyte Tabs row is calculated by the Hydration &
  // Nutrition plan and has no closet record to tag. Telling that user to "add
  // it to your closet" is advice they cannot follow — you do not add drinking
  // water to a gear closet — so the reason is named (user request: "we should
  // show a toast saying why we cannot do this for a water row coming from the
  // meal planner").
  var planRows = Number(res && res.planDerived) || 0;
  // NOTHING TAGGED IS NOT "0 items tagged": when the press only met
  // placeholders, the number that matters is the one it skipped, and the clause
  // below states it WITH the reason (user request: "if we need to show it we need
  // to explain in the toast how many elements were not updated and why").
  var body = tagged > 0
    ? tFormat('widget.tripStats.closetUpdatedBody',
      '{n} items tagged with "low-utilization" for future trip planning.', { n: tagged })
    : t('widget.tripStats.closetTagNothing', 'No closet items were tagged.');
  if (skipped > 0) {
    body += ' ' + tFormat('widget.tripStats.closetTagSkipped',
      '{n} flagged item(s) are not in your closet and were skipped — add them there to track them.', { n: skipped });
  }
  if (planRows > 0) {
    body += ' ' + tFormat('widget.tripStats.closetTagPlan',
      '{n} row(s) come from your Hydration & Nutrition plan — plan-calculated water and food cannot be tagged in your closet.', { n: planRows });
  }
  return body;
}

/* ── The dead-weight COMPANION card ────────────────────────────────────────
 *
 * The side column's answer to "what does this tab want me to look at". In the
 * Dead Weight tab the weight-breakdown card stood there answering a different
 * question — how heavy the pack is — while the tab is about how much of that
 * weight never got used. So the host hides that card for this mode and mounts
 * this one instead (see `GearPackWidget._refreshEditModalCompanion`, which owns
 * the per-mode policy; this module owns the markup).
 *
 * It is a `.gc-card` like its siblings, with the shared collapsible switch, so
 * it collapses and repaints exactly as they do.
 */
function renderGearPackDeadWeightCompanion(sideEl, context) {
  if (!sideEl || typeof sideEl.innerHTML === 'undefined') return false;
  var ctx = context || {};
  var vm = typeof ctx.viewModel === 'function' ? ctx.viewModel() : ctx.viewModel;
  vm = vm || {};
  var esc = ctx.esc || escapeHtml;
  var t = ctx.t || function (_key, fallback) { return fallback; };
  var tFormat = ctx.tFormat || function (key, fallback, vars) {
    var value = t(key, fallback);
    Object.keys(vars || {}).forEach(function (name) { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  };
  var fmtWt = ctx.fmtWt || function (value) { return String(value || 0) + ' g'; };
  var icon = ctx.icon || function () { return ''; };
  var live = vm.live === true;
  var sum = deadWeightSummary(vm, ctx);

  // The head is the TITLE and the collapse switch, nothing else. This card used
  // to print the totals here as well as above its own bars — and the list above
  // the canvas printed them a third time, which is three copies of one sentence
  // in two panels.
  var head = '';

  var bars = '';
  for (var gi = 0; gi < sum.groups.length; gi++) {
    var g = sum.groups[gi];
    if (!g.unused) continue;
    bars += '<div class="gp-em-dwc-row">' +
      '<span class="gp-em-dwc-ico" aria-hidden="true">' + g.icon + '</span>' +
      '<span class="gp-em-dwc-name">' + esc(g.label) + '</span>' +
      '<span class="gp-em-dwc-bar" aria-hidden="true"><span class="gp-em-dwc-fill" style="width:' + (g.pct > 100 ? 100 : g.pct) + '%"></span></span>' +
      '<span class="gp-em-dwc-wt">' + esc(fmtWt(g.deadG)) + '</span>' +
      '<span class="gp-em-dwc-pct">' + esc(g.pct + '%') + '</span>' +
      '</div>';
  }
  // The TOTALS live here now, not above the list. They used to be the list's
  // header, which meant the tab stated the same two numbers twice — once in the
  // canvas and once in the card — and the copy had drifted into saying them
  // differently (the header carried a scale icon and an amber band; the card
  // had bars and a verdict). One place says them: the card that answers this
  // tab's question. The keys are the SAME ones the header used, so both
  // locales were already carrying this sentence.
  var totalLine = '<div class="gp-em-dwc-sum">' +
    '<span class="gp-em-dwc-total">' + esc(tFormat('widget.gearpack.modal.deadweight.total',
      'Dead weight: {wt}', { wt: sum.totalText })) + '</span>' +
    '<span class="gp-em-dwc-count">' + esc(tFormat(
      sum.unusedCount === 1 ? 'widget.gearpack.modal.deadweight.countOne' : 'widget.gearpack.modal.deadweight.countMany',
      sum.unusedCount === 1 ? '{n} item unused' : '{n} items unused', { n: sum.unusedCount })) +
    (sum.pct ? esc(tFormat('widget.gearpack.modal.deadweight.pct', ' ({pct}% of pack)', { pct: sum.pct })) : '') +
    '</span></div>';

  var body = totalLine + (bars
    ? '<div class="gp-em-dwc-bars">' + bars + '</div>'
    : '<div class="gp-em-dw-empty">' + esc(t('widget.gearpack.modal.deadweight.companionNone',
      'Nothing unused — every packed item earned its weight.')) + '</div>');

  // The insight names the HEAVIEST rows, because "these 3 items saved 180 g" is
  // only actionable when it says which three.
  // The insight names the WORST category, not a list of items: this card sits
  // beside a list that already names every row, so its job is to say which
  // category the grams are in — "540 g is in Clothing" is the decision; the row
  // names below are the detail.
  var insight = '';
  if (sum.unusedCount > 0 && sum.deadG > 0 && sum.worstCategory) {
    insight = '<p class="gp-em-dwc-insight">' + esc(tFormat('widget.gearpack.modal.deadweight.companionInsight',
      '{wt} of it is in {cat}, carried for nothing.',
      { wt: fmtWt(sum.worstCategory.deadG), cat: sum.worstCategory.label })) + '</p>';
  }

  // The one action: carry the verdict into the closet, so it outlives the trip.
  // The WRITE is the host's (`context.onTagCloset` → GearPackCore's
  // `gearTagLowUtilization`, the same owner the trip summary's card calls) —
  // this module never touches the closet itself.
  var actions = '';
  // A CLOSET TAG NEEDS A CLOSET ROW (user request: "if something was marked as
  // unused but it is not in our closet we shouldn't show the update gear
  // closet"). A placeholder is packed but absent from the closet, so the press
  // has nothing to write for it. While SOMETHING flagged can be tagged the press
  // stays, and its toast names the rows it skipped and why (see
  // `closetTagToastBody`); when every flagged row is a placeholder there is no
  // control to offer — a button that cannot act is not offered (AGENTS.md §5.2) —
  // so the card states why instead.
  if (sum.unusedCount > 0 && sum.closetUnused === 0) {
    actions = '<p class="gp-em-dwc-scope">' + esc(tFormat(
      'widget.gearpack.modal.deadweight.companionNoCloset',
      'Nothing to tag — {n} unused item(s) are not in your gear closet. Add them there to track them.',
      { n: sum.unusedCount })) + '</p>';
  } else if (sum.unusedCount > 0) {
    actions = '<div class="gp-em-dwc-acts">' +
      '<button type="button" class="gp-em-dwc-btn" data-gp-dwc-tag-closet' + (live ? '' : ' disabled aria-disabled="true"') + '>' +
        '🏷️ ' + esc(t('widget.tripStats.updateCloset', 'Update Gear Closet (Tag Low Utilization)')) +
      '</button></div>';
    if (!live) {
      actions += '<p class="gp-em-dwc-scope">' + esc(t('widget.gearpack.modal.deadweight.companionLocked',
        'Tagging the closet unlocks once the trip is live.')) + '</p>';
    }
  }

  // The collapsible switch is the SHARED one, and this module has no imports by
  // design — so the host hands over both halves of it (`toggleButtonHtml` for
  // the markup, `wireToggle` for the behaviour) rather than this file growing a
  // second copy of a control four other cards already share.
  var toggleHtml = typeof ctx.toggleButtonHtml === 'function'
    ? ctx.toggleButtonHtml({
      ariaLabel: t('widget.gearpack.modal.deadweight.companionCollapse', 'Collapse the dead-weight breakdown')
    })
    : '';
  sideEl.innerHTML = '<div class="gc-card gp-em-dwc-card" data-gp-dwc-card>' +
    '<div class="gp-em-dwc-head"><span class="gp-em-dwc-title"><span class="gp-em-ico" aria-hidden="true">⚖️</span> ' +
      esc(t('widget.gearpack.modal.deadweight.companionTitle', 'Dead Weight Breakdown')) + '</span>' +
      toggleHtml +
    '</div>' +
    '<div class="gp-em-dwc-body">' + head + body + insight + actions + '</div>' +
  '</div>';
  // …and it collapses under its OWN key, so it can never take a sibling with it.
  if (typeof ctx.wireToggle === 'function') {
    try { ctx.wireToggle(sideEl, { card: '[data-gp-dwc-card]', key: 'td_gp_dwc_expanded', keep: '.gp-em-dwc-head' }); }
    catch (_) { /* a stub dock never breaks the modal */ }
  }
  var tagBtn = typeof sideEl.querySelector === 'function' ? sideEl.querySelector('[data-gp-dwc-tag-closet]') : null;
  if (tagBtn && tagBtn.addEventListener && typeof ctx.onTagCloset === 'function') {
    tagBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      var res = { tagged: 0, notInCloset: 0, planDerived: 0 };
      try {
        var raw = ctx.onTagCloset() || {};
        res.tagged = Number(raw.tagged) || 0;
        res.notInCloset = Number(raw.notInCloset) || 0;
        res.planDerived = Number(raw.planDerived) || 0;
      } catch (_) {}
      var n = res.tagged;
      tagBtn.textContent = '✓ ' + esc(n > 0
        ? tFormat('widget.tripStats.taggedCount', '{n} Items Tagged in Closet', { n: n })
        : t('widget.tripStats.alreadyTagged', 'Already Tagged in Closet'));
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        try {
          window.globalShowToast('🏷️ ' + t('widget.tripStats.closetUpdated', 'Gear Closet Updated'),
            closetTagToastBody(t, tFormat, res));
        } catch (_) {}
      }
    });
  }
  return true;
}

function renderGearPackDeadWeight(mainEl, context) {
  if (!mainEl || !context) return;
  var vm = typeof context.viewModel === 'function' ? context.viewModel() : context;
  vm = vm || {};
  var items = Array.isArray(vm.items) ? vm.items.slice() : [];
  var packedKeys = vm.packedKeys || {};
  var usedKeys = vm.usedKeys || {};
  var live = vm.live === true;
  var esc = context.esc || escapeHtml;
  var fmtWt = context.fmtWt || function (value) { return String(value || 0) + ' g'; };
  var catIcon = context.catIcon || function () { return ''; };
  // The row's OWN visual — photo → emoji → name/category thumb — from the
  // owner (GearPackCore._itemVisual, handed down because this modal module is
  // dependency-free). Absent → the category glyph, as before.
  var itemVisual = typeof context.itemVisual === 'function' ? context.itemVisual : null;
  var catOfItem = context.catOfItem || function (item) { return item && item.category || ''; };
  var norm = context.norm || function (value) { return String(value || '').toLowerCase(); };
  var packedHas = context.packedHas || function (keys, name) { return !!(keys && keys[norm(name)]); };
  var t = context.t || function (_key, fallback) { return fallback; };
  var tFormat = context.tFormat || function (key, fallback, vars) {
    var value = t(key, fallback);
    Object.keys(vars || {}).forEach(function (name) { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  };
  var icon = context.icon || function () { return ''; };
  var catLabel = context.catLabel || function (c) { return String(c || ''); };
  // Key → RANK lookup, as in `deadWeightSummary` above.
  var catRank = context.catRank || function () { return undefined; };
  // Where a row sits in the CHECKLIST's subcategory sequence (Core's
  // `_checklistSubRank`), so a category's rows read in the same order here as
  // they do on the tab beside this one.
  var rowSubRank = typeof context.rowSubRank === 'function' ? context.rowSubRank : function () { return 0; };
  // Rows are GROUPED BY CATEGORY, in the pack's own category order. A flat
  // list of 17 near-identical rows buried the one thing a reader is looking
  // for ("which of these did I not need?"), and the categories were already on
  // every row as an icon with no grouping to disambiguate them — three 🧥 rows
  // in a row looked like three copies of one item. A header carries the name,
  // the count and that group's own dead-weight grams, so the summary is
  // readable before any row is read.
  //
  // Category order and label come from the OWNER (GearPackCore's _catOrder /
  // _catLabel) via the caller, never re-derived here: a second category
  // ordering is how two surfaces end up listing the same bag in different
  // orders.
  var groups = [];
  var groupBy = {};
  var deadG = 0;
  var unusedCount = 0;
  var groupRows = function (catKey) {
    return { key: catKey, rows: '', rowList: [], shown: false, wt: 0, deadW: 0, n: 0, unused: 0 };
  };
  // "Show unused only" narrows the LIST, not the totals: the headline keeps
  // stating the whole pack's dead weight (that is what the companion card's
  // bars add up to), while the rows on screen are the ones the filter selected.
  // Filtering the figures too would make the two disagree the moment it is on.
  var filterUnused = typeof context.filterUnused === 'function'
    ? context.filterUnused() === true
    : deadWeightFilterActive();
  var sortByWeight = deadWeightSortByWeight === true;
  var rowEntries = [];
  // Per-paint counter for the note editor's ids. Derived from the render, not
  // from the item name: two rows can normalize to one name, and an id built
  // from the name would then point the label at the other row's field.
  var rowSeq = 0;
  /* The cooking water and the animals' bottles ride INSIDE Water Carry (see
     `_dwWaterFolding`): one element carries the whole load and states what is in
     it, instead of three rows that read as three separate waters (user report
     2026-12-11: "shows here independently and with wrong values"). */
  var rowWeight = typeof context.rowWeight === 'function'
    ? function (it) { return Number(context.rowWeight(it)) || 0; }
    : function (it) { return Number((it && (it.weight || it.weightG)) || 0) || 0; };
  var waterFolding = _dwWaterFolding(items, packedKeys, context, norm, packedHas, rowWeight);
  // The plan's one row: its lines (mirrors), their names (for the one verdict
  // write) and their total, collected as the loop reads them.
  var planMirrors = [];
  var planNames = [];
  var planWt = 0;
  var planDeadW = 0;
  var planUnused = 0;
  for (var i = 0; i < items.length; i++) {
    var item = items[i] || {};
    var name = item.name || item.item || item._name || '';
    if (!name || !packedHas(packedKeys, name)) continue;
    var nameKey = norm(name);
    // A share is not a row here — its litres are inside the anchor above it.
    if (nameKey && waterFolding.folded[nameKey]) continue;
    var isUnused = _dwIsUnused(usedKeys, nameKey, item);
    // THE weight seam, passed in by the caller. This site used
    // `Number(item.weight || item.weightG) || 0`, which ignores both the user's
    // typed override and the engine estimate — so a weightless owned row
    // showed 0 g here while Packed Items Summary showed its estimate for the
    // same row. The caller owns the seam (it imports GearPackCore); a local
    // fallback keeps the module renderable standalone.
    var wt = typeof context.rowWeight === 'function'
      ? Number(context.rowWeight(item)) || 0
      : Number(item.weight || item.weightG) || 0;
    if (isUnused) { deadG += wt; unusedCount++; }
    var label = isUnused ? t('widget.gearpack.modal.deadweight.unused', 'Unused') : t('widget.gearpack.modal.deadweight.used', 'Used');
    var stateIcon = icon(isUnused ? 'svgX' : 'svgCheck', 'gp-em-dw-state-ico');
    var title = isUnused ? t('widget.gearpack.modal.deadweight.markUsed', 'Mark as used') : t('widget.gearpack.modal.deadweight.markUnused', 'Mark as unused');
    // THE VERDICT IS SHARED (DeadWeightAudit.mjs). The archived trip's "Packed
    // gear review" asks the same question of the same kind of row, and it had
    // its own wording, its own `aria-pressed` direction and its own state class
    // — so a fix landed on one list and the other kept the old answer. Both
    // surfaces now render THIS control; the shell around it (groups, sort,
    // filter, totals, reasons) stays with its owner.
    //
    // The module is read at call time through its documented bridge, and the
    // fallback below is byte-for-byte the old markup, for a bare sandbox load
    // that has not injected the shared file.
    var verdictAudit = (typeof window !== 'undefined') ? window.DeadWeightAudit : null;
    var toggle = (verdictAudit && typeof verdictAudit.verdict === 'function')
      ? verdictAudit.verdict({
        base: 'gp-em-dw',
        unused: isUnused,
        editable: live === true,
        toggleAttrs: 'data-gp-dw-toggle="1" data-gp-dw-name="' + esc(name) + '"',
        label: label,
        title: title,
        iconHtml: stateIcon,
        // The pressed tint is `.unused` on the button; the TAG needs an explicit
        // `.used` too, because its styles are driven by the state class.
        toggleStateClass: { used: '', unused: 'unused' },
        tagStateClass: { used: 'used', unused: 'unused' }
      })
      : (live
        ? '<button type="button" class="gp-em-dw-toggle' + (isUnused ? ' unused' : '') + '" data-gp-dw-toggle="1" data-gp-dw-name="' + esc(name) + '" aria-pressed="' + (isUnused ? 'false' : 'true') + '" title="' + esc(title) + '">' + stateIcon + esc(label) + '</button>'
        : '<span class="gp-em-dw-tag ' + (isUnused ? 'unused' : 'used') + '">' + stateIcon + esc(label) + '</span>');
    // A NOTE FOR WHAT DIDN'T EARN ITS WEIGHT (user request: "adding notes to a
    // non used element (it should update the item's note)"). Offered only on an
    // UNUSED row, only while the audit is editable, and only when the row has a
    // closet record to write to: `rowNote` answers `null` for the placeholders
    // this tab also lists, so the control never appears where saving would have
    // nowhere to land.
    var noteNow = typeof context.rowNote === 'function' ? context.rowNote(item) : null;
    var noteControl = '';
    var notePanel = '';
    if (isUnused && live && noteNow !== null && noteNow !== undefined) {
      rowSeq += 1;
      var noteId = 'gp-em-dw-note-' + rowSeq;
      noteControl = '<button type="button" class="gp-em-dw-note-btn" data-gp-dw-note="' + esc(name) + '"'
        + ' aria-expanded="false" aria-controls="' + noteId + '"'
        + ' title="' + esc(tFormat('widget.gearpack.modal.deadweight.noteTitle', 'Add a note for {name}', { name: name })) + '">'
        + esc(t('widget.gearpack.modal.deadweight.note', 'Note')) + '</button>';
      // The field is prefilled with the item's OWN note, because saving REPLACES
      // it: the user edits their words rather than writing into a void and
      // wondering whether the old text survived.
      notePanel = '<div class="gp-em-dw-note-panel" id="' + noteId + '" data-gp-dw-note-panel="' + esc(name) + '" hidden>'
        + '<label class="sr-only" for="' + noteId + '-input">'
          + esc(tFormat('widget.gearpack.modal.deadweight.noteAria', 'Note for {name}', { name: name })) + '</label>'
        + '<textarea class="gp-em-dw-note-input" id="' + noteId + '-input" rows="2" data-gp-dw-note-input="1"'
          + ' placeholder="' + esc(t('widget.gearpack.modal.deadweight.notePlaceholder', 'Why didn\u2019t you use it? This updates the item\u2019s note.')) + '">'
          + esc(String(noteNow)) + '</textarea>'
        + '<div class="gp-em-dw-note-acts">'
          + '<button type="button" class="gp-em-dw-note-save" data-gp-dw-note-save="' + esc(name) + '">'
            + esc(t('widget.gearpack.modal.deadweight.noteSave', 'Save note')) + '</button>'
          + '<button type="button" class="gp-em-dw-note-cancel" data-gp-dw-note-cancel="1">'
            + esc(t('widget.gearpack.modal.deadweight.noteCancel', 'Cancel')) + '</button>'
        + '</div></div>';
    }
    // Clicking a row opens the SHARED gear-item detail popover
    // (GearItemDetail, the same dialog the pack rows and the optimizer show),
    // so a dead-weight review can answer "what exactly is this?" without
    // leaving the tab. The row is a real `role="button"` with `aria-expanded`
    // rather than a div with a click handler, so Enter/Space work and the
    // toggle state is announced.
    var detail = typeof context.detailHtml === 'function' ? context.detailHtml(item) : '';
    // The row's OWN badges, from the owner that decides them for the checklist
    // rows and the Packed Items Summary. A packed placeholder is dead weight the
    // reader has never even bought, so this tab is where the NOT-IN-CLOSET fact
    // matters most — but it is still the owner's call, not a second rule here.
    var badges = '';
    if (typeof context.rowBadges === 'function') {
      try {
        var badgeModel = context.rowBadges(item) || {};
        if (badgeModel && typeof badgeModel.html === 'string' && badgeModel.html) badges = badgeModel.html;
      } catch (_) {}
    }
    var rowOpen = '<div class="gp-em-dw-row" role="button" tabindex="0" aria-expanded="false"'
      + ' data-gp-dw-row="' + esc(name) + '"'
      + ' aria-label="' + esc(tFormat('widget.gearpack.modal.deadweight.rowAria', 'Show details for {name}', { name: name })) + '"'
      + '>' + detail;
    var rowHtml = rowOpen
      + '<span class="gp-em-dw-ico" aria-hidden="true">'
        + (itemVisual ? itemVisual(item, catOfItem(item), { cls: 'gp-em-dw-img' }) : catIcon(catOfItem(item)))
        + '</span>'
      // The name and its badges travel together in ONE growing cluster, so the
      // badge reads as a property OF THE ITEM rather than as a column of its own
      // on the right: with `flex:1` on the name, the name absorbed the whole
      // leftover width and pushed every badge away from the words it belongs to.
      // The cluster grows instead, the name inside it shrinks first
      // (`0 1 auto` + the ellipsis it already had), and the badge
      // (`flex-shrink:0`) is the last thing standing.
      + '<span class="gp-em-dw-label"><span class="gp-em-dw-name">' + esc(name) + '</span>' + badges + '</span>'
      + '<span class="gp-em-dw-wt">' + fmtWt(wt) + '</span>' + toggle + noteControl + '</div>'
      // The editor is a SIBLING of the row, never inside it: a row is
      // `role="button"`, and a text field nested in a control is both invalid
      // and unreachable — the row's own click would fire on every keystroke's
      // container.
      + notePanel;
    var planRow = _dwPlanRow(item);
    // THE WATER'S SHARES TRAVEL WITH THE ROW THAT CARRIES THEM: they are
    // rendered INSIDE this entry's own html, so the group's sort can never
    // separate them from the row they belong to. They are notes (`role="note"`),
    // not rows: no verdict button, no note editor, and no grams of their own in
    // any total (see `_dwWaterFolding`). The plan's mirrors carry them too — the
    // cooking and pet water are shares of the plan's own Water Carry.
    var shareHtml = '';
    if (nameKey && waterFolding.shareItems[nameKey] && waterFolding.shareItems[nameKey].length) {
      var shareListP = waterFolding.shareItems[nameKey];
      for (var ship = 0; ship < shareListP.length; ship++) {
        shareHtml += _dwWaterShareLineHtml(shareListP[ship], {
          rowWeight: rowWeight, fmtWt: fmtWt, t: t, tFormat: tFormat, anchorName: name
        });
      }
    }
    // THE PLAN IS ONE ROW (user request 2026-12-11: "hydratation and nutrition is
    // a group with only 1 row"). Its meals and waters are lines of ONE carried
    // thing — the checklist packs them from one section key and the summary
    // counts them once — so the review lists them as informative MIRRORS under
    // the section's own row instead of asking the reader to judge six verdicts
    // for one pack. The mirrors keep their own name, grams and water notes (that
    // is the "informative" half) and carry no control of their own.
    if (planRow) {
      var mirrorState = isUnused
        ? t('widget.gearpack.modal.deadweight.unused', 'Unused')
        : t('widget.gearpack.modal.deadweight.used', 'Used');
      planMirrors.push('<div class="gp-em-dw-row gp-em-dw-row--mirror" data-gp-dw-mirror="' + esc(name) + '"'
        + ' data-gp-dw-mirror-name="' + esc(name) + '">'
        + '<span class="gp-em-dw-ico" aria-hidden="true">'
          + (itemVisual ? itemVisual(item, catOfItem(item), { cls: 'gp-em-dw-img' }) : catIcon(catOfItem(item)))
        + '</span>'
        + '<span class="gp-em-dw-label"><span class="gp-em-dw-name">' + esc(name) + '</span></span>'
        + '<span class="gp-em-dw-wt">' + fmtWt(wt) + '</span>'
        + '<span class="gp-em-dw-mirror-state' + (isUnused ? ' is-unused' : '') + '">' + esc(mirrorState) + '</span>'
        + '</div>' + shareHtml);
      planNames.push(name);
      planWt += wt;
      if (isUnused) { planUnused++; planDeadW += wt; }
      continue;
    }
    var catKey = catOfItem(item) || '';
    var g = groupBy[catKey];
    if (!g) { g = groupBy[catKey] = groupRows(catKey); groups.push(g); }
    // Every row is collected first and ordered per group afterwards, so the
    // sort is a statement about ORDER rather than a second rendering path.
    g.rowList.push({
      html: rowHtml + shareHtml, wt: wt, unused: isUnused, name: name,
      // The checklist's plan order leads inside the plan section; every other
      // group keeps the subcategory order it has always had (all-zero rank).
      planOrder: planRow ? _dwPlanOrder(item) : 0,
      sub: rowSubRank(item)
    });
    g.wt += wt;
    g.n++;
    if (isUnused) { g.unused++; g.deadW += wt; }
  }
  // THE PLAN'S ONE ROW, with its lines inside it as mirrors. `n` stays 1 — that
  // is the count the reader is meant to see — while the grams are every line's,
  // because the load is real even when the row is one.
  if (planMirrors.length) {
    var pg = groupRows(PLAN_DW_GROUP);
    pg.n = 1;
    pg.wt = planWt;
    pg.unused = planUnused;
    pg.deadW = planDeadW;
    pg.rows = planMirrors.join('');
    pg.planNames = planNames.slice();
    groups.push(pg);
  }
  for (var rgi = 0; rgi < groups.length; rgi++) {
    var rg = groups[rgi];
    // The rows are ordered the way the CHECKLIST paints them: by canonical
    // subcategory, in the taxonomy's `subs` order (`rowSubRank`, Core's own
    // ranking of the same buckets GearPackRender builds). NOT alphabetically —
    // an A–Z pass is what once made this tab list "Ankle Socks, Down Parka"
    // where the checklist lists "Down Parka, Ankle Socks" — and not in raw
    // view-model order either, which is how one category read
    // "Socks · Shell · Static · Bottoms · Active Layer" here while the
    // checklist read "Active Layer · Static · Shell · Bottoms · Socks". The
    // sort is STABLE (ties keep the pack's own order), so rows inside one
    // subcategory stay in the sequence the checklist lists them in.
    rg.rowList.sort(function (a, b) {
      if (a.planOrder !== b.planOrder) return a.planOrder - b.planOrder;
      return a.sub - b.sub;
    });
    for (var rli = 0; rli < rg.rowList.length; rli++) {
      if (filterUnused && !rg.rowList[rli].unused) continue;
      rg.rows += rg.rowList[rli].html;
    }
    // The plan's mirrors are informative, so the filter hides the whole section
    // when no line is unused — otherwise a "show unused only" list would print
    // the plan's used meals as if they were findings.
    if (filterUnused && rg.key === PLAN_DW_GROUP && !rg.unused) rg.rows = '';
    rg.shown = rg.rows ? true : false;
  }
  // The owner's category order first, then anything it does not rank (a
  // recommendation's own category), alphabetically so it is still stable.
  // Rank 0 is a REAL rank, so the unranked default keys on "no number came
  // back", not on falsiness — `oa || 999` sent the top-ranked category
  // (Backpack, rank -1) to the BOTTOM of the list. `catRank` is asked for a
  // NUMBER; handing it the whole map is what made every group compare equal and
  // fall to the alphabetical tiebreak, which listed this tab's categories in a
  // different order from the checklist and the summary.
  groups.sort(function (a, b) {
    // The plan's rows are the LAST section whatever the taxonomy ranks: they are
    // a mirror of the planner card, read after the gear.
    var ap = a.key === PLAN_DW_GROUP ? 1 : 0;
    var bp = b.key === PLAN_DW_GROUP ? 1 : 0;
    if (ap !== bp) return ap - bp;
    var oa = catRank(a.key);
    var ob = catRank(b.key);
    var oaN = typeof oa === 'number' && isFinite(oa) ? oa : Number.MAX_SAFE_INTEGER;
    var obN = typeof ob === 'number' && isFinite(ob) ? ob : Number.MAX_SAFE_INTEGER;
    if (oaN !== obN) return oaN - obN;
    return String(a.key).localeCompare(String(b.key));
  });
  // BY WEIGHT: no groups at all.
  //
  // Weight does not respect categories — a 1800 g shelter beside a 90 g
  // essential is the whole point of the order — so keeping the category sections
  // around it printed the answer in the wrong sequence, twenty rows of headers
  // and count badges between the reader and the two rows that matter. One flat
  // list, heaviest first, in the same row markup (the popover, the toggle and
  // the badges are per-row facts and do not change).
  var rows = '';
  if (sortByWeight) {
    var flat = [];
    for (var fgi = 0; fgi < groups.length; fgi++) flat = flat.concat(groups[fgi].rowList);
    // The unused flag does NOT lead here: this order answers "what do I regret
    // carrying?", and that is a question about weight. A cleared item simply
    // stops being heavy, which is the honest consequence.
    flat.sort(function (a, b) {
      if (b.wt !== a.wt) return b.wt - a.wt;
      return String(a.name).localeCompare(String(b.name));
    });
    var flatRows = '';
    for (var fi2 = 0; fi2 < flat.length; fi2++) {
      if (filterUnused && !flat[fi2].unused) continue;
      flatRows += flat[fi2].html;
    }
    if (flatRows) rows = '<div class="gp-em-dw-group-rows">' + flatRows + '</div>';
  }
  for (var gi = 0; gi < groups.length && !sortByWeight; gi++) {
    var grp = groups[gi];
    // With the filter on, a group whose rows are all used has nothing to show —
    // an empty "Clothing (4 items)" header over no rows is the filtered list
    // describing a pack the reader cannot see.
    if (filterUnused && !grp.rows) continue;
    var gPlan = grp.key === PLAN_DW_GROUP;
    var gLabel = gPlan
      ? _dwPlanLabel(t)
      : (catLabel(grp.key) || String(grp.key || t('widget.gearpack.modal.deadweight.uncategorized', 'Other')));
    rows += '<section class="gp-em-dw-group">'
      + '<h4 class="gp-em-dw-group-hd">'
        + '<span class="gp-em-dw-group-ico" aria-hidden="true">' + (gPlan ? _dwPlanIcon() : catIcon(grp.key)) + '</span>'
        + '<span class="gp-em-dw-group-name">' + esc(gLabel) + '</span>'
        + '<span class="gp-em-dw-group-meta">'
          // The plan is ONE row, not six items: its meta states the count the
          // reader acts on, and its grams are still the whole carried load.
          + esc(gPlan
            ? tFormat('widget.gearpack.modal.deadweight.groupMetaOneRow', '1 row · {wt}', { wt: fmtWt(grp.wt) })
            : tFormat('widget.gearpack.modal.deadweight.groupMeta', '{n} items · {wt}', { n: grp.n, wt: fmtWt(grp.wt) }))
        + '</span>'
        + (grp.unused > 0
          ? '<span class="gp-em-dw-group-dead">' + esc(tFormat('widget.gearpack.modal.deadweight.groupDead', '{wt} dead', { wt: fmtWt(grp.deadW || 0) })) + '</span>'
          : '')
        // THE PLAN'S ONE VERDICT: one press marks every line of the section,
        // because the section is what was packed. The lines below stay readable
        // per item, but nobody has to judge six of them for one pack.
        + ((gPlan && live && grp.planNames && grp.planNames.length)
          ? '<button type="button" class="gp-em-dw-toggle gp-em-dw-plan-toggle' + (grp.unused > 0 ? ' unused' : '') + '"'
            + ' data-gp-dw-plan-toggle="1"'
            + ' data-gp-dw-plan-names="' + esc(JSON.stringify(grp.planNames)) + '"'
            + ' data-gp-dw-plan-unused="' + (grp.unused > 0 ? '1' : '0') + '"'
            + ' aria-pressed="' + (grp.unused > 0 ? 'false' : 'true') + '"'
            + ' title="' + esc(grp.unused > 0
              ? t('widget.gearpack.modal.deadweight.markPlanUsed', 'Mark the whole plan as used')
              : t('widget.gearpack.modal.deadweight.markPlanUnused', 'Mark the whole plan as unused')) + '">'
            + icon(grp.unused > 0 ? 'svgX' : 'svgCheck', 'gp-em-dw-state-ico')
            + esc(grp.unused > 0
              ? t('widget.gearpack.modal.deadweight.unused', 'Unused')
              : t('widget.gearpack.modal.deadweight.used', 'Used'))
          + '</button>'
          : '')
      + '</h4>'
      + '<div class="gp-em-dw-group-rows">' + grp.rows + '</div>'
      + '</section>';
  }
  // Next-trip tip: when items are unused, suggest dropping them next time.
  var nextTripTip = '';
  if (unusedCount > 0 && deadG > 0) {
    nextTripTip = '<div class="gp-em-dw-tip">' + esc(tFormat('widget.gearpack.modal.deadweight.nextTripTip', 'These {n} items saved {wt}. Consider leaving them behind for similar conditions.', { n: unusedCount, wt: fmtWt(deadG) })) + '</div>';
  }
  // NO header bar. The totals and the percentage are the CARD's now (see
  // `renderGearPackDeadWeightCompanion`), so the canvas opens straight onto the
  // scope note and the rows — one statement of the figures, not two drifting
  // ones, and the list's first line is a row the reader can act on.
  var html = '<div class="gp-em-dw"><div class="gp-em-dw-scope">' + esc(live ? t('widget.gearpack.modal.deadweight.scope', 'Only packed items can be marked as dead weight.') : t('widget.gearpack.modal.deadweight.scopeLocked', 'Only packed items can be marked as dead weight. Used/unused flags unlock once the trip is live.')) + '</div>'    // ORDER is a control, so it is a real button with a pressed state rather
    // than a second sort nobody can reach. It switches LAYOUT, not just
    // sequence: the checklist's own category order (grouped, rows as the
    // checklist has them) or one flat list by weight (no groups at all).
    + '<button type="button" class="gp-em-dw-sort" data-gp-dw-sort aria-pressed="' + (sortByWeight ? 'true' : 'false') + '" title="'
      + esc(sortByWeight
        ? t('widget.gearpack.modal.deadweight.sortByCategory', 'Sort by category')
        : t('widget.gearpack.modal.deadweight.sortByWeight', 'Sort by weight'))
      + '">' + esc(sortByWeight
        ? t('widget.gearpack.modal.deadweight.sortByCategory', 'Sort by category')
        : t('widget.gearpack.modal.deadweight.sortByWeight', 'Sort by weight')) + '</button>'
  + nextTripTip + (rows || '<div class="gp-em-dw-empty">' + esc(filterUnused && unusedCount > 0
    // The filter emptied the view, which is not the same as having nothing to
    // report: the headline above still counts every unused row in the pack.
    ? t('widget.gearpack.modal.deadweight.noneUnused', 'Nothing marked unused — turn the filter off to see the whole pack.')
    : t('widget.gearpack.modal.deadweight.empty', 'Nothing packed yet — pack items in Edit Pack mode to track dead weight.')) + '</div>') + '</div>';
  mainEl.innerHTML = html;
  // The order control, bound here rather than through the view adapter: it
  // changes THIS render and nothing else, so it must not travel as host state.
  if (mainEl.querySelector) {
    var sortBtn = mainEl.querySelector('[data-gp-dw-sort]');
    if (sortBtn && sortBtn.addEventListener) {
      sortBtn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        deadWeightToggleSort();
        if (typeof context.onRerender === 'function') {
          try { context.onRerender(); } catch (_) {}
        } else {
          renderGearPackDeadWeight(mainEl, context);
        }
      });
    }
  }
  // Row expansion: one row open at a time. Clicking the row (or Enter/Space on
  // it) toggles the SHARED GearItemDetail popover the caller rendered into the
  // row; clicking the Used/Unused button does NOT — the button stops
  // propagation, so marking an item never also opens its details, and a
  // keyboard user arrowing along the rows cannot trigger a mark by accident.
  if (mainEl.querySelectorAll) {
    var rowsEl = mainEl.querySelectorAll('[data-gp-dw-row]') || [];
    // This module's OWN affordance, read back off the row instead of tracked
    // beside it: `aria-expanded` is markup this module renders (see `rowOpen`),
    // so syncing it is this module's job — and reading it from the one open-row
    // class means the announcement cannot drift from what is painted. The CLASS
    // is not this module's to write; see `flip`.
    var syncRowOpenAria = function () {
      for (var ai = 0; ai < rowsEl.length; ai++) {
        if (!rowsEl[ai] || !rowsEl[ai].setAttribute) continue;
        var isOpen = !!(rowsEl[ai].classList && rowsEl[ai].classList.contains(GP_ROW_OPEN_CLS));
        rowsEl[ai].setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      }
    };
    // STANDALONE ONLY (see `flip`): the very transition the widget performs when
    // it is mounted, stated on the same single class.
    var setRowOpenLocal = function (row, open) {
      if (!row) return;
      // The shell ships `hidden`, and the class alone cannot reveal it — the
      // reveal rule's `[hidden]` companion keeps a hidden shell hidden. So the
      // attribute moves WITH the class, or the row toggles a name and paints
      // nothing (the user report this list's tap was fixed for).
      var pop = row.querySelector ? row.querySelector('.gp-detail-pop') : null;
      if (pop) pop.hidden = !open;
      if (row.classList) row.classList.toggle(GP_ROW_OPEN_CLS, open);
    };
    for (var ri = 0; ri < rowsEl.length; ri++) {
      (function (row) {
        if (!row || typeof row.addEventListener !== 'function') return;
        var flip = function (event) {
          if (event && event.target && event.target.closest
            && (event.target.closest('[data-gp-dw-toggle]') || event.target.closest('[data-gp-dw-note]'))) return;
          if (event && event.stopPropagation) event.stopPropagation();
          // A row's OPEN STATE has ONE owner, and it is not this module.
          // `onRowDetails` is the widget's own row-popover function
          // (`_openRowDetailPop`): it reveals the shared GearItemDetail shell,
          // marks the row with `GP_ROW_OPEN_CLS`, positions the shell against
          // the box that actually clips it, lifts that box, and closes every
          // other open row. So this handler delegates the whole transition and
          // then READS the state back — it writes no row class and no shell,
          // which is what makes the ownership single.
          //
          // It used to ADD `dw-open` beside the class the host had just
          // written. One row then carried two names for one fact, written by
          // two modules, with the highlight keyed on one and the reveal on the
          // other — the shape where a row highlights without opening.
          //
          // Standalone (this module's unit tests mount it with no host; in the
          // app `_renderEditModalDeadWeightForHost` always supplies one) there
          // is no machinery to delegate to, so the module performs the SAME
          // transition on the SAME class. One representation either way, and
          // there is never a second class to keep in step.
          var host = typeof context.onRowDetails === 'function' ? context.onRowDetails : null;
          if (host) {
            host(row);
          } else {
            var willOpen = !(row.classList && row.classList.contains(GP_ROW_OPEN_CLS));
            for (var ci = 0; ci < rowsEl.length; ci++) {
              if (rowsEl[ci] !== row) setRowOpenLocal(rowsEl[ci], false);
            }
            setRowOpenLocal(row, willOpen);
          }
          syncRowOpenAria();
        };
        row.addEventListener('click', flip);
        // role="button" owes the keyboard the same affordance a mouse gets.
        row.addEventListener('keydown', function (event) {
          if (!event) return;
          if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
          if (event.preventDefault) event.preventDefault();
          flip(event);
        });
      }(rowsEl[ri]));
    }
  }
  if (live && mainEl.querySelectorAll && typeof context.onToggle === 'function') {
    var buttons = mainEl.querySelectorAll('[data-gp-dw-toggle]') || [];
    for (var bi = 0; bi < buttons.length; bi++) {
      (function (button) {
        button.addEventListener('click', function (event) {
          if (event && event.stopPropagation) event.stopPropagation();
          var name = button.getAttribute('data-gp-dw-name') || '';
          context.onToggle(name, mainEl);
        });
      }(buttons[bi]));
    }
  }
  // THE PLAN'S ONE VERDICT writes every line of the section in a single pass
  // (`onTogglePlanMany`), so one press is one write and ONE toast — never six
  // announcements over the same action.
  if (live && mainEl.querySelectorAll && typeof context.onTogglePlanMany === 'function') {
    var planButtons = mainEl.querySelectorAll('[data-gp-dw-plan-toggle]') || [];
    for (var pbi = 0; pbi < planButtons.length; pbi++) {
      (function (button) {
        button.addEventListener('click', function (event) {
          if (event && event.stopPropagation) event.stopPropagation();
          var names = [];
          try { names = JSON.parse(button.getAttribute('data-gp-dw-plan-names') || '[]') || []; } catch (_) { names = []; }
          var markUnused = button.getAttribute('data-gp-dw-plan-unused') !== '1';
          context.onTogglePlanMany(names, markUnused);
        });
      }(planButtons[pbi]));
    }
  }
  // ── The note editor ──────────────────────────────────────────────────────
  // One panel open at a time, opened from the row's own Note control. The
  // control carries `aria-expanded`/`aria-controls`; focus moves INTO the field
  // on open and back to the control on close, so a keyboard user is never left
  // at the top of the dialog after dismissing it. Cancel restores the field to
  // what the item actually holds (`defaultValue` is the parsed initial value),
  // so an abandoned edit cannot be mistaken for a saved note.
  if (mainEl.querySelectorAll) {
    var noteBtns = mainEl.querySelectorAll('[data-gp-dw-note]') || [];
    var notePanels = mainEl.querySelectorAll('[data-gp-dw-note-panel]') || [];
    var closeOtherNotes = function (keepPanel) {
      for (var pi = 0; pi < notePanels.length; pi++) {
        var panel = notePanels[pi];
        if (!panel || panel === keepPanel) continue;
        if (panel.hidden === false) panel.hidden = true;
        if (panel.setAttribute) panel.setAttribute('aria-hidden', 'true');
      }
      for (var qi = 0; qi < noteBtns.length; qi++) {
        var b = noteBtns[qi];
        if (!b || !b.getAttribute) continue;
        if (keepPanel && b.getAttribute('aria-controls') === keepPanel.id) continue;
        if (b.setAttribute) b.setAttribute('aria-expanded', 'false');
      }
    };
    var panelOf = function (el) {
      if (!el) return null;
      if (typeof el.closest === 'function') {
        var viaClosest = el.closest('[data-gp-dw-note-panel]');
        if (viaClosest) return viaClosest;
      }
      return null;
    };
    for (var nbi = 0; nbi < noteBtns.length; nbi++) {
      (function (btn) {
        if (!btn || typeof btn.addEventListener !== 'function') return;
        btn.addEventListener('click', function (event) {
          if (event && event.stopPropagation) event.stopPropagation();
          var panelId = btn.getAttribute ? (btn.getAttribute('aria-controls') || '') : '';
          var panel = panelId && mainEl.querySelector ? mainEl.querySelector('#' + panelId) : null;
          if (!panel) return;
          var opening = panel.hidden !== false;
          closeOtherNotes(opening ? panel : null);
          panel.hidden = !opening;
          if (panel.setAttribute) panel.setAttribute('aria-hidden', opening ? 'false' : 'true');
          if (btn.setAttribute) btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
          var input = panel.querySelector ? panel.querySelector('[data-gp-dw-note-input]') : null;
          if (!opening) {
            if (input) input.value = input.defaultValue;
            return;
          }
          if (input && typeof input.focus === 'function') {
            try { input.focus(); } catch (_) {}
            try { input.setSelectionRange(input.value.length, input.value.length); } catch (_) {}
          }
        });
      }(noteBtns[nbi]));
    }
    var noteSaves = mainEl.querySelectorAll('[data-gp-dw-note-save]') || [];
    for (var nsi = 0; nsi < noteSaves.length; nsi++) {
      (function (saveBtn) {
        if (!saveBtn || typeof saveBtn.addEventListener !== 'function') return;
        saveBtn.addEventListener('click', function (event) {
          if (event && event.stopPropagation) event.stopPropagation();
          var name = saveBtn.getAttribute ? (saveBtn.getAttribute('data-gp-dw-note-save') || '') : '';
          var panel = panelOf(saveBtn);
          var input = panel && panel.querySelector ? panel.querySelector('[data-gp-dw-note-input]') : null;
          var value = input ? String(input.value || '') : '';
          var ok = false;
          if (typeof context.onSaveNote === 'function') {
            try { ok = context.onSaveNote(name, value) === true; } catch (_) { ok = false; }
          }
          // A REFUSED SAVE KEEPS THE EDITOR OPEN, with the user's text in it —
          // the host has already said why (no closet record, no store). Closing
          // it would throw their words away for a failure they cannot see.
          if (!ok) return;
          if (typeof context.onRerender === 'function') {
            try { context.onRerender(); } catch (_) {}
          } else {
            renderGearPackDeadWeight(mainEl, context);
          }
        });
      }(noteSaves[nsi]));
    }
    var noteCancels = mainEl.querySelectorAll('[data-gp-dw-note-cancel]') || [];
    for (var nci = 0; nci < noteCancels.length; nci++) {
      (function (cancelBtn) {
        if (!cancelBtn || typeof cancelBtn.addEventListener !== 'function') return;
        cancelBtn.addEventListener('click', function (event) {
          if (event && event.stopPropagation) event.stopPropagation();
          var panel = panelOf(cancelBtn);
          if (!panel) return;
          var input = panel.querySelector ? panel.querySelector('[data-gp-dw-note-input]') : null;
          if (input) input.value = input.defaultValue;
          panel.hidden = true;
          if (panel.setAttribute) panel.setAttribute('aria-hidden', 'true');
          var opener = (panel.id && mainEl.querySelector)
            ? mainEl.querySelector('[data-gp-dw-note][aria-controls="' + panel.id + '"]') : null;
          if (opener && opener.setAttribute) {
            opener.setAttribute('aria-expanded', 'false');
            try { opener.focus(); } catch (_) {}
          }
        });
      }(noteCancels[nci]));
    }
    var noteInputs = mainEl.querySelectorAll('[data-gp-dw-note-input]') || [];
    for (var nii = 0; nii < noteInputs.length; nii++) {
      (function (input) {
        if (!input || typeof input.addEventListener !== 'function') return;
        input.addEventListener('keydown', function (event) {
          if (!event || event.key !== 'Escape') return;
          var panel = panelOf(input);
          var cancel = panel && panel.querySelector ? panel.querySelector('[data-gp-dw-note-cancel]') : null;
          if (event.preventDefault) event.preventDefault();
          if (cancel && typeof cancel.click === 'function') cancel.click();
        });
      }(noteInputs[nii]));
    }
  }
}

function discoverVisiblePackNames(footEl, norm, resolveName) {
  var names = [];
  var seen = {};
  var resolve = typeof resolveName === 'function' ? resolveName : function (n) { return n; };
  try {
    var host = footEl && footEl.parentNode;
    // The argument may be the FOOTER (the caller that owns it) or the modal's
    // main column itself — the pack's shared Pack All owner discovers the same
    // rows from the other side, and two lookups for one list is one lookup too
    // many.
    var main = (footEl && footEl.getAttribute && footEl.getAttribute('data-gp-em-main') !== null)
      ? footEl
      : (host && host.querySelector ? host.querySelector('[data-gp-em-main]') : null);
    if (!main || !main.querySelectorAll) return names;
    // BOTH row shapes are list rows, and both are packable by clicking their
    // checkbox (`data-gp-cb-pack` on a "not in closet" row, `data-gp-cb` on an
    // owned one). Reading only the owned shape left the footer's fraction, its
    // Pack All badge and its Pack All target describing a list the user could
    // see rows missing from — the footer is a CAPTION for the list it sits
    // under, and it was captioning a subset (user request: "we should take into
    // account the Not in closet. we can pack and unpack them as normal").
    var rows = main.querySelectorAll('[data-gp-item], [data-gp-missing]');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.getAttribute) continue;
      // Read the row's stated CHECKLIST KEY first: a recommendation row that
      // matched an owned item states that item's name there, and the footer
      // must count the name its checkbox would pack.
      var raw = row.getAttribute('data-gp-key') || row.getAttribute('data-gp-item') || row.getAttribute('data-gp-missing') || '';
      // A "not in closet" row with a closet match packs the OWNED name, so the
      // footer must count the same name the checkbox would pack — otherwise the
      // count and the pack disagree. `resolveName` is the caller's single rule
      // for that (GearPackWidget._resolvePackNameForRow).
      var name = resolve(raw);
      var key = norm(name);
      if (!name || !key || seen[key]) continue;
      seen[key] = true;
      names.push(name);
    }
  } catch (_) {}
  return names;
}

/*
 * THE CONFIRM STAGE'S VIEW.
 *
 * The gate used to ride the flow strip as a status chip with no view behind it,
 * which read as a step that could not be walked into. It is a real fifth stage
 * now, so it has a page: where the pack stands, whether it is already locked in,
 * and what the act does.
 *
 * NO SECOND WRITE. Confirming has one control — the footer's button, which
 * writes through the host's `onConfirm` seam. This stage states the gate and
 * points at that control instead of shipping a duplicate that could be wired
 * differently.
 */
function renderGearPackConfirm(mainEl, context) {
  if (!mainEl || typeof mainEl.innerHTML === 'undefined') return false;
  var ctx = context || {};
  var esc = ctx.esc || escapeHtml;
  var t = ctx.t || function (_key, fallback) { return fallback; };
  var tFormat = ctx.tFormat || function (key, fallback, vars) {
    var value = t(key, fallback);
    Object.keys(vars || {}).forEach(function (name) { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  };
  var progress = typeof ctx.progress === 'function' ? (ctx.progress() || {}) : (ctx.progress || {});
  var packed = Number(progress.packed) || 0;
  var total = Number(progress.total) || 0;
  var confirmed = ctx.confirmed === true;
  var unpacked = Math.max(0, total - packed);
  var pct = total > 0 ? Math.round((packed / total) * 100) : 0;
  var lead = confirmed
    ? t('widget.gearpack.confirm.leadDone', 'Confirmed — this is the bag the trip starts with.')
    : tFormat('widget.gearpack.confirm.leadPending',
      'Nothing is locked in yet: {packed} of {total} rows are packed. Confirming takes this list exactly as it stands.',
      { packed: packed, total: total });
  var html = '<div class="gp-em-cf' + (confirmed ? ' is-done' : '') + '">'
    + '<div class="gp-em-cf-head">'
      + '<span class="gp-em-cf-state">' + esc(confirmed
        ? t('widget.gearpack.confirm.doneTitle', 'Pack confirmed')
        : t('widget.gearpack.confirm.title', 'Confirm the pack')) + '</span>'
      + (total > 0 ? '<span class="gp-em-cf-pct" aria-hidden="true">' + pct + '%</span>' : '')
    + '</div>'
    + '<p class="gp-em-cf-lead">' + esc(lead) + '</p>'
    + (total > 0 ? '<div class="gp-em-cf-track" aria-hidden="true"><span class="gp-em-cf-fill" style="width:' + pct + '%"></span></div>' : '')
    + (total === 0
      ? '<p class="gp-em-cf-note">' + esc(t('widget.gearpack.confirm.empty',
        'The checklist is empty. The pack is optional, so an empty one confirms like any other.')) + '</p>'
      : (unpacked > 0
        ? '<p class="gp-em-cf-note">' + esc(tFormat('widget.gearpack.confirm.unpacked',
          '{n} rows are still unpacked — confirming keeps the list exactly as it stands.', { n: unpacked })) + '</p>'
        : ''))
    + '<h4 class="gp-em-cf-h">' + esc(t('widget.gearpack.confirm.what', 'What confirming does')) + '</h4>'
    + '<ul class="gp-em-cf-list">'
      + '<li>' + esc(t('widget.gearpack.confirm.bulletLock',
        'Locks the checklist so the trip starts from this exact pack.')) + '</li>'
      + '<li>' + esc(t('widget.gearpack.confirm.bulletStart',
        'Unlocks Start Trip and the dead-weight review.')) + '</li>'
      + '<li>' + esc(t('widget.gearpack.confirm.bulletChange',
        'Changing the pack afterwards clears the confirmation, so it always names the bag you last agreed to.')) + '</li>'
    + '</ul>'
    + '<p class="gp-em-cf-hint">' + esc(t('widget.gearpack.confirm.cta',
      'Confirm with the button below.')) + '</p>'
    + '</div>';
  mainEl.innerHTML = html;
  return true;
}

/**
 * THE PACK'S COUNTS, AS THE EDIT LIST SHOWS THEM — one answer for every
 * caption about the pack.
 *
 * `progress` is the gear UNIVERSE (the plan ∪ the closet ∪ ghost-packed) and is
 * legitimately bigger than the list on screen, so these numbers are scoped to
 * the rows the list actually draws; with no rows drawn they fall back to the
 * universe rather than claiming "0 of 0".
 *
 * The scoping is deliberate (user report: "it is counting the whole gear
 * closet … it needs to count the gear checklist elements displayed there"), but
 * it only works if EVERY surface uses it: the journey strip's Edit caption read
 * the universe straight from the store while this footer read the rows, so one
 * dialog stated "29 of 31 packed" above "29 of 29 Packed (100%)" (user report
 * 2026-11-21: "they don't agree"). The strip and the footer now ask here.
 */
function packListCounts(el, context) {
  context = context || {};
  var progress = typeof context.progress === 'function' ? (context.progress() || {}) : (context.progress || {});
  var packedCount = Number(progress.packed) || 0;
  var totalCount = Number(progress.total) || 0;
  var packedKeys = typeof context.packedKeys === 'function' ? (context.packedKeys() || {}) : (context.packedKeys || {});
  var norm = context.norm || function (value) { return String(value == null ? '' : value).toLowerCase(); };
  var packedHas = context.packedHas || function (keys, name) {
    var key = norm(name);
    return !!(keys && key && keys[key]);
  };
  var visibleNames = discoverVisiblePackNames(el, norm, context.resolvePackName);
  // THE PLAN'S LINES ARE ONE ROW (user instruction 2026-12-11: "the hydration
  // and nutrition section is the whole ROW … the subrows we show for
  // informative purposes only"). The list draws every line, so counting the
  // drawn names counted seven rows for the one thing the user packed: the footer
  // read "6 of 41" over a band whose own head states "1 row from the plan".
  // The lines collapse here exactly as they do in the progress bridge — ONE
  // counted row, packed from the section's own key, never from a single line's
  // leftover tick.
  var planIsRow = function (name) {
    try {
      if (typeof context.isPlanRow === 'function') return context.isPlanRow(name) === true;
      var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      if (bridge && typeof bridge.isPlanRow === 'function') return bridge.isPlanRow(name) === true;
    } catch (_) { /* not a plan line */ }
    return false;
  };
  // THE SECTION THE LIST DRAWS IS THE ROW, read from the DOM rather than only
  // from the plan-row store: the lines under `[data-gp-sub-plan]` are the plan's
  // own rows whatever `td_gear_plan_rows` happens to remember (a derived row
  // written by the sync, or by an older build, is not in that list), and the
  // section's own tick is their one verdict. Without this the footer counted
  // every line: "5 of 40 Packed" over a band whose head states "1 row from the
  // plan" (user report 2026-12-11).
  // …and it is found through the same door `discoverVisiblePackNames` uses: the
  // argument is the FOOTER, so the list is the modal main column beside it.
  var planHost = null;
  try {
    planHost = (el && el.getAttribute && el.getAttribute('data-gp-em-main') !== null)
      ? el
      : (el && el.parentNode && el.parentNode.querySelector
        ? el.parentNode.querySelector('[data-gp-em-main]') : null);
  } catch (_) { planHost = null; }
  var planSectionEl = (planHost && planHost.querySelector) ? planHost.querySelector('[data-gp-sub-plan]') : null;
  var planDrawnNames = {};
  if (planSectionEl && planSectionEl.querySelectorAll) {
    var planDrawnRows = planSectionEl.querySelectorAll('[data-gp-item], [data-gp-missing]') || [];
    for (var pdi = 0; pdi < planDrawnRows.length; pdi++) {
      var pdName = planDrawnRows[pdi] && planDrawnRows[pdi].getAttribute
        ? String(planDrawnRows[pdi].getAttribute('data-gp-item') || '')
        : '';
      if (pdName) planDrawnNames[norm(pdName)] = true;
    }
  }
  var planLines = 0;
  var planLinesPacked = 0;
  var visiblePacked = 0;
  var visibleTotal = 0;
  for (var vi = 0; vi < visibleNames.length; vi++) {
    if (planDrawnNames[norm(visibleNames[vi])] || planIsRow(visibleNames[vi])) {
      planLines++;
      if (packedHas(packedKeys, visibleNames[vi])) planLinesPacked++;
      continue;
    }
    visibleTotal++;
    if (packedHas(packedKeys, visibleNames[vi])) visiblePacked++;
  }
  // THE PLAN ADDS NO ROW TO THIS FRACTION (user request 2026-12-12: "the
  // hydration and nutrition section cannot be counted as part of the total! and
  // it cannot be packed!"). Its lines are excluded above and nothing stands in
  // for them — the old rule folded them into ONE counted row, which is what made
  // the Edit Pack stage read "34 of 38" after Pack All.
  // `visibleNames` stays the FULL drawn list: Pack All must still reach every
  // line, the collapse is about what the footer COUNTS.
  var listScoped = visibleTotal > 0;
  var packed = listScoped ? visiblePacked : packedCount;
  var total = listScoped ? visibleTotal : totalCount;
  return {
    packed: packed,
    total: total,
    pct: total > 0 ? Math.round((packed / total) * 100) : 0,
    // The universe's own figures, for the controls whose action reaches past
    // the rows on screen (Unpack All clears the whole pack).
    packedCount: packedCount,
    totalCount: totalCount,
    visibleNames: visibleNames,
    visiblePacked: visiblePacked,
    listScoped: listScoped,
    toPack: Math.max(0, total - packed)
  };
}

// Footer control glyphs are STROKE SVG, not emoji (user request 2026-12-12:
// "replace emojis with stroke svgs. you can use tint as well"). An emoji is a
// font's opinion: the platform draws it in its own colours, so no CSS `color`
// reaches it and a white glyph on the green confirm CTA is impossible. These
// are inline, single-coloured, and each family carries its own tint — pack a
// cyan, unpack an amber, the status the pack blue, the review controls violet.
//
// They live at MODULE scope, above every caller: the dead-weight footer returns
// early, so a helper declared after that return does not exist for it.
var FOOT_SVG = 'viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor"'
  + ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
var FOOT_GLYPHS = {
  // The pack itself — the mark the closet and the rail already use.
  bag: '<path d="M8 7V5a4 4 0 0 1 8 0v2"></path><rect x="5" y="7" width="14" height="13" rx="3"></rect><path d="M9 12h6"></path><path d="M9 16h4"></path>',
  // Put everything in / take everything out: the arrow moves, the tray stays.
  pack: '<path d="M12 3v10"></path><path d="m8 9.5 4 4 4-4"></path><path d="M4 15.5V20h16v-4.5"></path>',
  unpack: '<path d="M12 14V4"></path><path d="m8 7.5 4-4 4 4"></path><path d="M4 15.5V20h16v-4.5"></path>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"></rect><path d="M8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5"></path>',
  search: '<circle cx="11" cy="11" r="6.5"></circle><path d="m16 16 4.5 4.5"></path>'
};
// The tint per glyph family. '' means "inherit the control's own colour", which
// is what the confirm CTA needs: its glyph sits on green and must stay white,
// not be painted a family colour over it.
var FOOT_TINTS = { bag: '#7dd3fc', pack: '#38bdf8', unpack: '#fbbf24', search: '#c4b5fd', lock: '' };
var footSvg = function (name) {
  var body = FOOT_GLYPHS[name];
  if (!body) return '';
  return '<svg ' + FOOT_SVG + '>' + body + '</svg>';
};
// Every footer glyph gets the SAME wrapper, so the sizing class, the colour and
// the decorative hiding are one decision rather than five. `aria-hidden`
// because the label beside it already says what the control does; a glyph read
// out as "backpack" in front of "Pack All" is noise, not a name.
var footIco = function (name) {
  var body = footSvg(name);
  if (!body) return '';
  var tint = FOOT_TINTS[name] || '';
  return '<span class="gp-em-foot-ico" aria-hidden="true"'
    + (tint ? ' style="color:' + tint + '"' : '') + '>' + body + '</span>';
};
// The status line's own wrapper: same glyph rule, one class the CSS owns.
var footStatusIco = function (name) {
  return '<span class="gp-em-foot-status-ico" aria-hidden="true"'
    + ' style="color:' + (FOOT_TINTS[name] || 'currentColor') + '">' + footSvg(name) + '</span>';
};

function renderGearPackEditFooter(footEl, context) {
  // The suite evaluates this function in isolation, so its icon lookup has to
  // live inside it as well as at module scope.
  var _ico = function (name, fallback) {
    try {
      var kit = (typeof window !== 'undefined' && window.UL_ICONS) || {};
      return kit[name] || fallback || '';
    } catch (_) { return fallback || ''; }
  };
  if (!footEl || !context) return false;
  context = context || {};
  // ONE count for every caption about this pack (see `packListCounts`): the
  // status line, its percentage, the Pack All badge and the journey strip's Edit
  // caption all read it, so one press cannot leave two numbers on screen.
  // `progress.pct` is deliberately NOT read either: the percentage is recomputed
  // from the numbers the footer displays, so it cannot drift from them.
  var scope = packListCounts(footEl, context);
  var packedCount = scope.packedCount;
  var totalCount = scope.totalCount;
  var hasChecklist = totalCount > 0;
  var visibleNames = scope.visibleNames;
  // ── The footer is a CAPTION for the list it sits under, so it counts that
  // list. ────────────────────────────────────────────────────────────────────
  // `progress` is the gear UNIVERSE (the plan ∪ the closet ∪ ghost-packed), and
  // the universe is legitimately bigger than the checklist on screen: a user
  // with 67 items owns far more than any one trip packs. So the fraction was
  // stating a fact about the closet while sitting directly under a list that
  // read "everything here is packed" — the footer contradicted itself, with
  // "Pack All 0" beside "19 of 67 Packed (28%)" and a bar stuck at 28%
  // (user report: "it is counting the whole gear closet. no, it needs to
  // count the gear checklist elements displayed there").
  //
  // `visibleNames` is already discovered here for Pack All, which is why that
  // badge was the one telling the truth. The fraction now uses the same set,
  // so every number in the footer describes the same collection. When nothing
  // is rendered (an empty or not-yet-mounted list) it falls back to the
  // universe rather than claiming "0 of 0".
  var shownPacked = scope.packed;
  var shownTotal = scope.total;
  var shownPct = scope.pct;
  var toPackN = scope.toPack;
  // Unpack All stays on the CHECKLIST's packed count, deliberately: its action
  // is `state = {}` — it clears the whole pack, including rows a filter is
  // currently hiding. Badging it with the visible count would understate what
  // the button is about to do, which is the same class of lie in the other
  // direction.
  var toUnpackN = packedCount;
  // Keep the list-scoped caption consistent with the real packed count when the
  // visible-name scan misses a packed row (e.g. a plan/ghost row name mismatch):
  // never show "0 of 41" beside an "Unpack All 1" action.
  if (packedCount > shownPacked && shownTotal > 0) {
    shownPacked = Math.min(packedCount, shownTotal);
    shownPct = shownTotal > 0 ? Math.round((shownPacked / shownTotal) * 100) : 0;
    toPackN = Math.max(0, shownTotal - shownPacked);
  }
  var packDisabled = !hasChecklist && visibleNames.length === 0;
  var unpackDisabled = packedCount <= 0;
  // The two reports (Summary / Pack Load Map) moved to the header action
  // cluster, which keeps the SAME gate there — an empty pack opens a dialog
  // with nothing in it, a dead end rather than an empty state worth offering.
  // The wrapper's disabled affordance therefore covers only the two bulk
  // writes this row still owns.
  var actionsDisabled = packDisabled && unpackDisabled;
  var esc = context.esc || escapeHtml;
  var t = context.t || function (_key, fallback) { return fallback; };
  var tFormat = context.tFormat || function (key, fallback, vars) {
    var value = t(key, fallback);
    Object.keys(vars || {}).forEach(function (name) { value = value.split('{' + name + '}').join(String(vars[name])); });
    return value;
  };
  // THE DISABLED AFFORDANCE is declared HERE, above the dead-weight branch, so
  // both footers share one: a control that cannot act greys out and says why,
  // whether it is in the checklist footer or the report pair this tab now
  // offers. Declared below instead would be visible to the branch but not
  // initialised — `var` hoists the name, not the value — and the title would
  // have rendered as the word "undefined".
  var emptyHint = t('widget.gearWeight.actionsEmptyHint', 'Add gear in Edit Pack to pack a list first');
  var disabledAttrs = function (disabled) {
    return disabled
      ? ' disabled aria-disabled="true" title="' + esc(emptyHint) + '"'
      : '';
  };
  // ONE `bind` for the footer's controls, declared above the dead-weight early
  // return: the footer repaints per tab, so the listeners must be re-attached by
  // the renderer that just built the markup. (The two report controls — Summary /
  // Pack Load Map — MOVED to the header action cluster, which has its own ONE
  // delegated listener in the host.)
  function bind(selector, handler) {
    var button = footEl.querySelector(selector);
    if (!button || !button.addEventListener) return;
    button.addEventListener('click', function (event) {
      if (event && event.stopPropagation) event.stopPropagation();
      try { handler(button, event); } catch (_) {}
    });
  }
  // Paint-first busy state for the two BULK footer presses (Pack All / Unpack
  // All): show a spinner + label, give the browser a frame, then do the write.
  function setFootBusy(btn, busy, label) {
    if (!btn) return;
    try {
      if (busy) {
        if (btn._gpFootBusy) return;
        btn._gpFootBusy = true;
        try { btn._gpPrevFootDisabled = !!btn.disabled; btn.disabled = true; } catch (_) {}
        try { if (typeof btn.innerHTML === 'string') btn._gpPrevFootHtml = btn.innerHTML; } catch (_) {}
        try { if (typeof btn.textContent === 'string' && label) btn.textContent = label; } catch (_) {}
        try {
          if (btn.classList) { btn.classList.add('gp-busy-btn'); btn.classList.add('is-applying'); }
          if (btn.setAttribute) { btn.setAttribute('aria-busy', 'true'); btn.setAttribute('aria-disabled', 'true'); }
        } catch (_) {}
      } else if (btn._gpFootBusy) {
        btn._gpFootBusy = false;
        try { btn.disabled = !!btn._gpPrevFootDisabled; delete btn._gpPrevFootDisabled; } catch (_) {}
        try { if (typeof btn._gpPrevFootHtml === 'string') { btn.innerHTML = btn._gpPrevFootHtml; delete btn._gpPrevFootHtml; } } catch (_) {}
        try {
          if (btn.classList) { btn.classList.remove('gp-busy-btn'); btn.classList.remove('is-applying'); }
          if (btn.removeAttribute) { btn.removeAttribute('aria-busy'); btn.removeAttribute('aria-disabled'); }
        } catch (_) {}
      }
    } catch (_) {}
  }
  function afterFootPaint(fn) {
    var w = (typeof window !== 'undefined') ? window : null;
    if (!w || typeof w.requestAnimationFrame !== 'function') { fn(); return; }
    try {
      w.requestAnimationFrame(function () {
        try { w.requestAnimationFrame(fn); } catch (_) { fn(); }
      });
    } catch (_) { fn(); }
  }
  // ── ONE EXPORT PILL, THREE SUBJECTS ──────────────────────────────────────
  // How to Pack prints the Load Map, Summary prints the trip summary, and Dead
  // Weight prints its unused list. The attribute on the pill is the action, so a
  // later footer repaint cannot swap the subject. The document assembly belongs
  // to the host (`PrintExport`/`GearLoadMap`); this module only names the action.
  var exportControlHtml = function (disabled, opts) {
    opts = opts || {};
    var deadWeight = opts.deadWeight === true;
    var tripSummary = opts.tripSummary === true;
    var aria = tripSummary
      ? t('widget.gearpack.modal.summary.exportPdfAria', 'Export the trip summary as a PDF')
      : (deadWeight
        ? t('widget.gearpack.modal.deadweight.exportPdfAria', 'Export the dead weight list as a PDF')
        : t('widget.gearPack.loadmap.exportPdfAria', 'Export the pack load map as a PDF'));
    return '<div class="gp-em-foot-export"><button type="button" class="glm-export" data-glm-export-pdf="1"' +
      (deadWeight ? ' data-gp-dw-export="1"' : (tripSummary ? ' data-gp-summary-export="1"' : '')) +
      (disabled ? ' disabled aria-disabled="true"' : '') +
      ' aria-label="' + esc(aria) + '" title="' + esc(aria) + '">' +
      esc(t('widget.gearPack.loadmap.exportPdf', 'Export PDF')) + '</button></div>';
  };
  var wireExportControl = function () {
    bind('[data-glm-export-pdf]', function () {
      var btn = footEl.querySelector('[data-glm-export-pdf]');
      if (btn && btn.disabled) return;
      if (btn && typeof btn.getAttribute === 'function'
          && btn.getAttribute('data-gp-summary-export') === '1') {
        if (typeof context.onExportTripSummary === 'function') context.onExportTripSummary();
        return;
      }
      if (btn && typeof btn.getAttribute === 'function'
          && btn.getAttribute('data-gp-dw-export') === '1') {
        if (typeof context.onExportDeadWeight === 'function') context.onExportDeadWeight();
        return;
      }
      try {
        if (typeof window !== 'undefined' && window.GearLoadMap
          && typeof window.GearLoadMap.exportPdf === 'function') window.GearLoadMap.exportPdf();
      } catch (_) { /* no print host — stay put */ }
    });
  };
  // ── The DEAD WEIGHT tab is not the checklist, so it does not caption it. ──
  // `progress`, the bar and Pack All / Unpack All / Summary all describe the
  // checklist, and in this tab the list on screen is the deadweight review
  // instead — so the footer was captioning one list while sitting under another,
  // and its three bulk actions packed/unpacked rows the user was not looking at
  // (user report: with Dead weight selected, the footer "should be hidden").
  //
  // So the tab owns its own footer: THREE controls about THIS tab, and the green
  // confirm CTA. The two reports (Summary / Pack Load Map) are no longer here at
  // all — they moved to the header action cluster, where they sit beside Gear
  // Closet / Gear Optimizer and are therefore available in EVERY tab without
  // being re-rendered per tab (user request: 2 buttons · separator · 2 buttons
  // where the header note used to be). They remain read-only by contract: neither
  // opens with a refresh() underneath it, so a dialog repaints nothing behind
  // itself. The green confirm CTA stays,
  // because it is a statement about the PACK (already confirmed / not yet), not
  // about the list in the tab — and it is the only way out of a state the user
  // can see. It is relabelled to a plain acknowledgement because its counts
  // ("20 of 68 Packed") are the very numbers the rest of this footer just
  // stopped claiming, and a button that explains itself with figures the tab
  // no longer shows is the same contradiction one element smaller.
  var isDeadWeightTab = String(context.mode || '').trim().toLowerCase() === 'deadweight';
  if (isDeadWeightTab) {
    var dwCtaLbl = t('widget.gearpack.modal.deadweight.ok', 'OK');
    // The checkmark is INLINE SVG, not ✔️ (U+2714 U+FE0F). An emoji is drawn by
    // the platform's COLOUR font and IGNORES `color`, so no CSS could ever make
    // it white on the green CTA — it stayed the platform's own green-on-white
    // glyph and vanished into the button. `stroke="currentColor"` inherits
    // `.gw-confirm-btn { color:#fff }`, which is the same reasoning the whole
    // UL_ICONS set is built on (see src/utils/UiKit.html).
    var dwIco = (context.icon || function () { return ''; })('svgCheck', 'gp-em-dw-state-ico');
    // FOUR controls: the three about THIS tab and, last, the green OK. The bare OK
    // this footer started with could only leave; a review you cannot narrow or
    // clear is a report, and the one job of this tab is deciding what you did
    // not need.
    //   Show unused only — narrows the list to what is actually flagged, so the
    //     decision is made against those rows instead of the whole pack.
    //   Mark all as used — clears every flag in one press. The WRITE is the
    //     host's (`context.onMarkAllUsed` → the used-state owner), because this
    //     module does not touch that map.
    //   OK — the acknowledgement, unchanged.
    // `footIco` is module scope, so this footer draws the same stroke glyphs as
    // the checklist's — each inside the same `aria-hidden` wrapper, because the
    // glyph is decoration beside a real label.
    var dwFilterOn = deadWeightFilterUnused === true;
    var dwFilterLbl = dwFilterOn
      ? t('widget.gearpack.modal.deadweight.showAll', 'Show all items')
      : t('widget.gearpack.modal.deadweight.showUnusedOnly', 'Show unused only');
    var dwMarkAllLbl = t('widget.gearpack.modal.deadweight.markAllUsed', 'Mark all as used');
    // The tab has a document of its own: its unused rows. An export with no
    // rows is not a report, so the control is disabled unless the host says
    // there is something to list (older callers fall back to the visible count).
    var dwHasUnused = shownTotal > 0;
    if (typeof context.hasDeadWeight === 'function') {
      try { dwHasUnused = context.hasDeadWeight() === true; } catch (_) { dwHasUnused = false; }
    }
    footEl.innerHTML = '<div class="gw-progress-card gp-em-foot--ack">' +
      '<div class="gp-em-dw-acts">' +
        '<button type="button" class="gw-pack-btn' + (dwFilterOn ? ' gw-pack-btn--write' : '') + '" data-gp-dw-filter' +
          ' aria-pressed="' + (dwFilterOn ? 'true' : 'false') + '" title="' + esc(dwFilterLbl) + '">' +
          footIco('search') + '<span class="gw-pack-lbl">' + esc(dwFilterLbl) + '</span></button>' +
        '<button type="button" class="gw-pack-btn gw-pack-btn--reverse" data-gp-dw-mark-all' +
          ' title="' + esc(dwMarkAllLbl) + '">' +
          footIco('check') + '<span class="gw-pack-lbl">' + esc(dwMarkAllLbl) + '</span></button>' +
      '</div>' +
      exportControlHtml(!dwHasUnused, { deadWeight: true }) +
      '<div class="gw-confirm-wrap">' +
        '<button type="button" class="gw-confirm-btn dialed" data-gw-confirm>' +
          '<span class="gw-confirm-ico">' + dwIco + '</span>' +
          '<span class="gw-confirm-lbl">' + esc(dwCtaLbl) + '</span>' +
        '</button>' +
      '</div>' +
    '</div>';
    if (!footEl.querySelector) return true;
    var dwConfirm = footEl.querySelector('[data-gw-confirm]');
    if (dwConfirm && dwConfirm.addEventListener) {
      dwConfirm.addEventListener('click', function (event) {
        if (event && event.stopPropagation) event.stopPropagation();
        // The ack is the SAME control as the checklist's confirm, but NOT the
        // same act: this tab reviews what earned nothing, so its exit may not
        // re-run the confirm gesture. That gesture re-writes "packed complete"
        // and toasts "All recommended gear is packed — you're ready to start!"
        // over a list of things the user never used (user report: "it seems
        // when we click here we confirm the gear pack again … it should just
        // say gear updated"). A host that offers `onAcknowledge` gets exactly
        // that; one that does not keeps the old wiring, so the control always
        // leaves the dialog. No empty-pack gate either way: the pack is
        // optional.
        if (typeof context.onAcknowledge === 'function') context.onAcknowledge();
        else if (typeof context.onConfirm === 'function') context.onConfirm();
        if (typeof context.refresh === 'function') {
          try { context.refresh(); } catch (_) {}
        }
      });
    }
    // The filter is VIEW state, held here on purpose: it belongs to this tab and
    // dies with the modal, exactly like the advice card's starter selection.
    // Persisting it would mean a new `td_*` key — a second owner for a
    // preference nobody asked to keep — and a list that comes back filtered
    // after a reload with nothing on screen saying why.
    var dwFilterBtn = footEl.querySelector('[data-gp-dw-filter]');
    if (dwFilterBtn && dwFilterBtn.addEventListener) {
      dwFilterBtn.addEventListener('click', function (event) {
        if (event && event.stopPropagation) event.stopPropagation();
        deadWeightFilterUnused = !deadWeightFilterUnused;
        if (typeof context.onListChange === 'function') {
          try { context.onListChange('filter'); } catch (_) {}
        }
        // Re-render THIS footer, so the pressed state is its own truth rather
        // than a second flag kept in step with it.
        renderGearPackEditFooter(footEl, context);
      });
    }
    var dwMarkAllBtn = footEl.querySelector('[data-gp-dw-mark-all]');
    if (dwMarkAllBtn && dwMarkAllBtn.addEventListener && typeof context.onMarkAllUsed === 'function') {
      dwMarkAllBtn.addEventListener('click', function (event) {
        if (event && event.stopPropagation) event.stopPropagation();
        var n = 0;
        try { n = Number(context.onMarkAllUsed()) || 0; } catch (_) { n = 0; }
        if (n > 0 && typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          try {
            window.globalShowToast('✅ ' + t('widget.gearpack.modal.deadweight.markedAllUsed', 'All items marked used'),
              tFormat('widget.gearpack.modal.deadweight.markedAllUsedHint', '{n} unused item(s) cleared.', { n: n }));
          } catch (_) {}
        }
        // One repaint for the WHOLE tab's reaction to a write: the flags are
        // gone from the used-state map, so the list, the companion's bars and
        // the headline are all stale now.
        if (typeof context.onListChange === 'function') {
          try { context.onListChange('markAllUsed'); } catch (_) {}
        }
      });
    }
    // The reports live in the header cluster now; their handlers are the host's
    // `onAction` contract (GearPackWidget), not a footer bind. The export is the
    // exception (user request: Dead Weight shows it too): it is a PRINT, not a
    // report about this tab, so it belongs beside the tab's own controls.
    wireExportControl();
    return true;
  }
  // An empty CHECKLIST is not an empty LIST. In an auto mode the list on screen
  // is the recommendation set, so "No items in your checklist yet" sat under six
  // packable rows with every bulk action disabled (user report, switching manual
  // → "Show Recommendations": the progress card "is not updated"). The packable
  // count is already computed above from the VISIBLE rows, so the status line
  // states what is actually on screen; the checklist is honestly empty either way
  // — this says both, where the old line said one and hid the other.
  var progressStatus = footStatusIco('bag') + (hasChecklist
    ? esc(tFormat('widget.gearpack.modal.progress', '{packed} of {total} Packed ({pct}%)', { packed: shownPacked, total: shownTotal, pct: shownPct }))
    : (visibleNames.length > 0
      ? esc(tFormat('widget.gearpack.modal.progressEmptyList', 'Nothing packed yet \u2014 {n} items listed', { n: visibleNames.length }))
      : esc(t('widget.gearWeight.emptyChecklist', 'No items in your checklist yet'))));
  // ── The REVIEW tabs (How to Pack · Summary) get a footer of their own ────
  // Both draw a review of the checklist, not the checklist: the map paints the
  // bag and the summary reports it, so under either one the three checklist
  // writes would be captioning a list that is not on screen. But a step with no
  // footer reads as a dead end (user request: the pack footer belongs to EVERY
  // step, and for How to Pack "a Done button should be enough"). So these tabs
  // state the pack's progress from the OWNER's seam (the rows this footer used
  // to count are not drawn here) and offer the one thing they can do: go back
  // to the list.
  var reviewMode = String(context.mode || '').trim().toLowerCase();
  if (reviewMode === 'packmap' || reviewMode === 'summary') {
    var reviewProgress = {};
    try {
      reviewProgress = (typeof context.progress === 'function' ? context.progress() : context.progress) || {};
    } catch (_) { reviewProgress = {}; }
    var reviewPacked = Number(reviewProgress.packed) || 0;
    var reviewTotal = Number(reviewProgress.total) || 0;
    var reviewPct = reviewTotal > 0 ? Math.round((reviewPacked / reviewTotal) * 100) : 0;
    var reviewStatus = reviewTotal > 0
      ? tFormat('widget.gearpack.modal.progress', '{packed} of {total} Packed ({pct}%)', { packed: reviewPacked, total: reviewTotal, pct: reviewPct })
      : t('widget.gearWeight.emptyChecklist', 'No items in your checklist yet');
    var doneLbl = t('widget.gearpack.modal.done', 'Done');
    var doneTitle = t('widget.gearpack.modal.doneTitle', 'Close the checklist');
    // ONE resolved label, escaped once, in a variable. The value was already
    // escaped inline (`esc(doneLbl + ' — ' + doneTitle)`), but that shape gives a
    // reviewer and the `audit:attr-escaping` gate nothing to check: the escape
    // closes around an expression, so the boundary between the two strings is
    // invisible. Resolving it first keeps the same bytes with an escape that can
    // be verified.
    var doneAria = doneLbl + ' \u2014 ' + doneTitle;
    /* Each review step exports its OWN subject (user request): How to Pack
       draws the map, Summary reports the pack, and Dead Weight lists what was
       never used. Disabled on an empty checklist for the reason the map's own
       control is: a document of nothing is not an export. */
    var reviewHasRows = reviewPacked > 0;
    if (reviewMode === 'summary' && typeof context.hasTripSummary === 'function') {
      try { reviewHasRows = context.hasTripSummary() === true; } catch (_) { reviewHasRows = false; }
    }
    var exportHtml = reviewMode === 'summary'
      ? exportControlHtml(!reviewHasRows, { tripSummary: true })
      : exportControlHtml(reviewTotal <= 0);
    footEl.innerHTML = '<div class="gw-progress-card gp-em-foot--review">' +
      '<div class="gw-pp-col">' +
        '<div class="gw-pp-top"><span class="gw-pp-status">' + footStatusIco('bag') + esc(reviewStatus) + '</span></div>' +
        '<div class="gw-pp-track"><div class="gw-pp-fill' + (reviewPacked === 0 ? ' warn' : '') + '" style="width:' + reviewPct + '%;"></div></div>' +
      '</div>' +
      exportHtml +
      '<div class="gw-confirm-wrap">' +
        '<button type="button" class="gw-confirm-btn dialed" data-gp-em-done aria-label="' + esc(doneAria) + '" title="' + esc(doneTitle) + '">' +
          '<span class="gw-confirm-lbl">' + esc(doneLbl) + '</span>' +
        '</button>' +
      '</div>' +
    '</div>';
    if (!footEl.querySelector) return true;
    bind('[data-gp-em-done]', function () {
      if (typeof context.onDone === 'function') context.onDone();
    });
    wireExportControl();
    return true;
  }
  var confirmState = typeof context.confirmState === 'function'
    ? (context.confirmState() || {})
    : (context.confirmState || {});
  var packedComplete = !!confirmState.packedComplete;
  var ctaIco, ctaLbl, ctaCls;
  if (packedComplete && packedCount > 0) {
    ctaIco = 'lock';
    // A confirmed pack's footer CTA says what pressing it leaves you with —
    // the checklist is done, the modal closes — so it reads "Done" (user
    // request). The gear CARD keeps its own "Update gear" action for the same
    // key: there the button OPENS this dialog, which is a different promise.
    ctaLbl = t('widget.gearpack.modal.confirmedDone', 'Done');
    ctaCls = ' dialed';
  } else {
    // Confirming an EMPTY pack is legitimate — the gear pack is optional
    // (user request: "we can confirm gear with 0 items, this is optional, not
    // mandatory, remove the 1 element must be packed validation"). No amber
    // "must pack first" state: a bare checklist states the ACTION without a
    // vacant pair, any other count states (packed/total), both the normal
    // green confirm treatment.
    ctaIco = 'check';
    ctaLbl = hasChecklist
      ? tFormat('widget.gearpack.modal.confirmCount', 'Confirm gear packed ({packed}/{total})', { packed: Math.max(shownPacked, packedCount), total: shownTotal })
      : t('widget.gearWeight.confirmBare', 'Confirm gear packed');
    ctaCls = ' dialed';
  }
  footEl.innerHTML = '<div class="gw-progress-card">' +
    '<div class="gw-pp-col">' +
      '<div class="gw-pp-top"><span class="gw-pp-status">' + progressStatus + '</span></div>' +
      '<div class="gw-pp-track"><div class="gw-pp-fill' + (shownPacked === 0 ? ' warn' : '') + '" style="width:' + shownPct + '%;"></div></div>' +
    '</div>' +
    '<div class="gw-pp-actions' + (actionsDisabled ? ' is-disabled' : '') + '"' +
      (actionsDisabled ? ' title="' + esc(emptyHint) + '"' : '') + '>' +
      '<button type="button" class="gw-pack-btn gw-pack-btn--write" data-gw-pack-all' + disabledAttrs(packDisabled) + (packDisabled ? '' : ' title="' + esc(tFormat('widget.gearpack.modal.packAllTitle', 'Pack all {n} remaining', { n: toPackN })) + '"') + '>' + footIco('pack') + '<span class="gw-pack-text"><span class="gw-pack-lbl">' + esc(t('widget.gearpack.modal.packAll', 'Pack All')) + ' <span class="gw-pp-badge" aria-hidden="true">' + toPackN + '</span></span></span></button>' +
      '<button type="button" class="gw-pack-btn gw-pack-btn--reverse" data-gw-unpack-all' + disabledAttrs(unpackDisabled) + (unpackDisabled ? '' : ' title="' + esc(tFormat('widget.gearpack.modal.unpackAllTitle', 'Unpack all {n} packed', { n: toUnpackN })) + '"') + '>' + footIco('unpack') + '<span class="gw-pack-text"><span class="gw-pack-lbl">' + esc(t('widget.gearpack.modal.unpackAll', 'Unpack All')) + ' <span class="gw-pp-badge" aria-hidden="true">' + toUnpackN + '</span></span></span></button>' +
    '</div>' +
    exportControlHtml(shownTotal <= 0) +
    '<div class="gw-confirm-wrap">' +
      '<button type="button" class="gw-confirm-btn' + ctaCls + '" data-gw-confirm>' +
        // `ctaIco` was computed (✓ / 🔒) and then dropped when this button was
        // rebuilt, so the confirm CTA was the one footer control with no glyph —
        // the strip of four read three icons and a gap (found 2026-12-02 while
        // auditing the footer's emoji set).
        footIco(ctaIco) +
        '<span class="gw-confirm-lbl">' + ctaLbl + '</span>' +
      '</button>' +
      '<div class="gw-confirm-subtext">' + esc(t('widget.gearpack.modal.confirmHint', 'Locks in your checklist and unlocks Start Trip.')) + '</div>' +
    '</div>' +
  '</div>';
  if (!footEl.querySelector) return true;
  function refresh() {
    if (typeof context.refresh === 'function') {
      try { context.refresh(); } catch (_) {}
    }
  }
  // Is this name one of the PLAN's rows? Asked through the host's own predicate
  // first, then the progress bridge — the same two doors `packListCounts` uses.
  function isPlanLineName(name) {
    try {
      if (typeof context.isPlanRow === 'function') return context.isPlanRow(name) === true;
      var planBridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      if (planBridge && typeof planBridge.isPlanRow === 'function') return planBridge.isPlanRow(name) === true;
    } catch (_) { /* not a plan line */ }
    return false;
  }
  bind('[data-gw-pack-all]', function (btn) {
    if (btn && btn._gpFootBusy) return;
    // …AND PACK ALL NEVER TOUCHES THE PLAN (user request 2026-12-12). The plan's
    // rows are a mirror of the planner card, so a bulk press must not turn them
    // into checklist rows — the same rule the single row follows: there is
    // nothing here to tick.
    var toPack = [];
    for (var pn = 0; pn < visibleNames.length; pn++) {
      if (isPlanLineName(visibleNames[pn])) continue;
      toPack.push(visibleNames[pn]);
    }
    setFootBusy(btn, true, t('widget.gearpack.packingAll', 'Packing\u2026'));
    afterFootPaint(function () {
      try {
        // A host that repainted the list in place returns `true` and refreshes the
        // footer/side column itself; only an unhandled press repaints the canvas.
        var handled = false;
        if (typeof context.onPackAll === 'function') handled = context.onPackAll(toPack) === true;
        if (!handled) refresh();
      } finally {
        setFootBusy(btn, false);
      }
    });
  });
  bind('[data-gw-unpack-all]', function (btn) {
    if (btn && btn._gpFootBusy) return;
    setFootBusy(btn, true, t('widget.gearpack.unpackingAll', 'Unpacking\u2026'));
    afterFootPaint(function () {
      try {
        // A host that repainted the list in place returns `true` and refreshes the
        // footer/side column itself; only an unhandled press repaints the canvas.
        var handled = false;
        if (typeof context.onUnpackAll === 'function') handled = context.onUnpackAll() === true;
        if (!handled) refresh();
      } finally {
        setFootBusy(btn, false);
      }
    });
  });
  bind('[data-gw-confirm]', function () {
    // No empty-pack gate: the pack is optional, so an empty checklist confirms
    // through the same path as a full one (user request — the "1 element must
    // be packed" validation is removed).
    if (typeof context.onConfirm === 'function') context.onConfirm();
    refresh();
  });
  wireExportControl();
  return true;
}

function createGearPackEditModalController(adapter) {
  adapter = adapter || {};
  var session = null;
  var host = null;
  var main = null;
  var mode = 'edit';
  var focusTrap = null;
  var escHandler = null;
  var backgroundState = null;
  var scrollState = null;

  function call(name, args, fallback) {
    if (typeof adapter[name] !== 'function') return fallback;
    try { return adapter[name].apply(null, args || []); } catch (_) { return fallback; }
  }

  function inertBackground() {
    if (typeof document === 'undefined' || !document.body) return;
    var children = document.body.children || [];
    var states = [];
    for (var i = 0; i < children.length; i++) {
      var node = children[i];
      if (!node || node === host || !node.setAttribute) continue;
      var hadInert = !!(node.getAttribute && node.getAttribute('inert') !== null);
      var hadAria = !!(node.getAttribute && node.getAttribute('aria-hidden') !== null);
      states.push({
        node: node,
        inert: !!(node.inert || hadInert),
        inertValue: hadInert ? node.getAttribute('inert') : '',
        ariaHidden: hadAria,
        ariaHiddenValue: hadAria ? node.getAttribute('aria-hidden') : ''
      });
      try {
        node.inert = true;
        node.setAttribute('inert', '');
        node.setAttribute('aria-hidden', 'true');
      } catch (_) {}
    }
    backgroundState = states;
  }

  function restoreBackground() {
    var states = backgroundState || [];
    for (var i = 0; i < states.length; i++) {
      var state = states[i];
      var node = state && state.node;
      if (!node) continue;
      try {
        if (state.inert) {
          node.inert = true;
          node.setAttribute('inert', state.inertValue || '');
        } else {
          node.inert = false;
          if (node.removeAttribute) node.removeAttribute('inert');
        }
        if (state.ariaHidden) node.setAttribute('aria-hidden', state.ariaHiddenValue || '');
        else if (node.removeAttribute) node.removeAttribute('aria-hidden');
      } catch (_) {}
    }
    backgroundState = null;
  }

  function lockScroll() {
    if (typeof document === 'undefined' || !document.body) return;
    var bodyStyle = document.body.style;
    var root = document.documentElement;
    var rootStyle = root && root.style;
    scrollState = {
      body: bodyStyle || null,
      bodyOverflow: bodyStyle ? bodyStyle.overflow : null,
      root: rootStyle || null,
      rootOverflow: rootStyle ? rootStyle.overflow : null
    };
    try { if (bodyStyle) bodyStyle.overflow = 'hidden'; } catch (_) {}
    try { if (rootStyle) rootStyle.overflow = 'hidden'; } catch (_) {}
  }

  function restoreScroll() {
    var state = scrollState;
    if (!state) return;
    try { if (state.body) state.body.overflow = state.bodyOverflow || ''; } catch (_) {}
    try { if (state.root) state.root.overflow = state.rootOverflow || ''; } catch (_) {}
    scrollState = null;
  }

  function view() {
    return {
      setMode: setMode,
      refresh: refresh,
      close: close,
      element: function () { return host; },
      main: function () { return main; },
      mode: function () { return mode; }
    };
  }

  function updateTabs(state) {
    if (!host || !host.querySelectorAll) return;
    var tabs = host.querySelectorAll('[data-gp-em-mode]') || [];
    for (var i = 0; i < tabs.length; i++) {
      var tab = tabs[i];
      var tabMode = tab.getAttribute && tab.getAttribute('data-gp-em-mode');
      var available = !!(state && state[tabMode] === true);
      var selected = tabMode === mode;
      if (tab.classList) {
        if (selected) tab.classList.add('active');
        else tab.classList.remove('active');
        // THE STEP, NOT JUST THE BUTTON. The strip's highlight CSS is keyed on
        // `.gp-em-jstep.is-current` (the list item), which the first paint writes
        // once; every later switch happens HERE. Marking only the button left the
        // lit border on whatever stage the dialog opened on (user report: "if a
        // tab is selected (active) we need to highlight it").
        var stepItem = tab.parentNode;
        if (stepItem && stepItem.classList) {
          if (selected) stepItem.classList.add('is-current');
          else stepItem.classList.remove('is-current');
        }
      }
      if (tab.setAttribute) {
        // A FLOW STAGE, not a tab: the current stage is `aria-current="step"`,
        // and no stage claims `aria-selected` (there is no tablist any more —
        // the strip is a nav/list of stages). Roving tabindex stays, because
        // arrow-key movement over the stages is how a locked one gets focused
        // and its reason read.
        if (selected) {
          tab.setAttribute('aria-current', 'step');
          if (tab.classList) tab.classList.add('is-current');
        } else {
          if (tab.removeAttribute) tab.removeAttribute('aria-current');
          if (tab.classList) tab.classList.remove('is-current');
        }
        tab.setAttribute('tabindex', selected ? '0' : '-1');
        tab.setAttribute('aria-disabled', available ? 'false' : 'true');
        // Done is repainted here so the tick keeps up with the pack as it is
        // filled, not only at mount. The stage's `li` carries the attribute the
        // CSS reads; the button echoes it so a control styled on its own still
        // shows the state.
        // `settled` is the host's "this stage is finished even while it is the
        // one on screen" flag — a CONFIRMED pack's Edit stage (see the host's
        // `_gpEditSegState`); `touched` is the same allowance earned by a TAP
        // (user request: "if tap here we mark it as done"). Everything else
        // keeps the rule that a stage is ticked once it is behind the user.
        var tabDone = !!(state && state.done && state.done[tabMode] === true)
          && (tabMode !== mode || !!(state.settled && state.settled[tabMode] === true)
            || !!(state.touched && state.touched[tabMode] === true));
        tab.setAttribute('data-gp-em-done', tabDone ? '1' : 'false');
        var tabItem = tab.parentNode;
        if (tabItem && tabItem.setAttribute) tabItem.setAttribute('data-gp-em-done', tabDone ? '1' : 'false');
      }
      if (available) {
        if (tab.removeAttribute) tab.removeAttribute('title');
        if (tab.removeAttribute) tab.removeAttribute('data-gp-em-locked');
        if (tab.removeAttribute) tab.removeAttribute('aria-describedby');
        var openRegion = host.querySelector ? host.querySelector('#gp-em-locked-' + tabMode) : null;
        if (openRegion && 'textContent' in openRegion) openRegion.textContent = '';
      } else {
        var locked = call('lockedTitle', [tabMode], '');
        if (tab.setAttribute && locked) {
          tab.setAttribute('title', locked);
          // Mirror the reason into the live region `aria-describedby` points
          // at, so focus on a locked tab ANNOUNCES what would unlock it. The
          // element is NOT native-disabled: that would drop it from the
          // accessibility tree and make the reason unreadable by any path.
          //
          // Set here as well as in the markup because a tab can BECOME locked
          // after the first paint (the trip starts, the checklist completes),
          // and updateTabs is what sees that. Markup-only would leave a tab that
          // locked at runtime with a reason nothing points at.
          tab.setAttribute('data-gp-em-locked', locked);
          tab.setAttribute('aria-describedby', 'gp-em-locked-' + tabMode);
          var region = host.querySelector ? host.querySelector('#gp-em-locked-' + tabMode) : null;
          if (region && 'textContent' in region) region.textContent = locked;
        }
      }
    }
    if (main && main.setAttribute) {
      main.setAttribute('id', 'gp-em-panel');
      if (main.removeAttribute) main.removeAttribute('role');
      main.setAttribute('aria-labelledby', 'gp-em-tab-' + mode);
    }
  }

  // THE STAGE CAPTIONS ARE LIVE EVEN THOUGH THE STRIP IS NOT. The strip is
  // painted once and `updateTabs` can only flip attributes on the controls it
  // already holds, so a stage caption froze at open: the Edit Pack stage went on
  // reading "0 of 18 packed" while the user filled the checklist beside it
  // (user report: "I packed everything but here it shows a stale data"). The
  // HOST owns the copy; this writes only the TEXT of the spans it rendered, so
  // focus, the tick state and the rest of the strip survive a refresh.
  function updateStepMeta() {
    if (!host || !host.querySelectorAll) return;
    var meta = call('journeyMeta', [session], null);
    if (!meta || typeof meta !== 'object') return;
    var spans = host.querySelectorAll('[data-gp-em-meta]') || [];
    for (var i = 0; i < spans.length; i++) {
      var span = spans[i];
      var key = span && span.getAttribute ? span.getAttribute('data-gp-em-meta') : '';
      if (!key || meta[key] == null) continue;
      if ('textContent' in span) span.textContent = String(meta[key]);
    }
  }

  function refresh() {
    if (!session || !host) return;
    renderHeadActions();
    // A checklist toggle reaches here through the host's list-change channel,
    // which is why the caption follows the pack without repainting the strip.
    updateStepMeta();
    call('onContentChange', [session, view()], null);
    // …AND AGAIN AFTER THE FOOTER, because the footer is where the LIST-SCOPED
    // count is computed (`packListCounts` discovers the rows on screen). The
    // order above asked for the caption before that number existed, so the mount
    // frame painted whatever the host had left over — on a fresh open, the
    // pack's whole UNIVERSE (user report 2026-11-22: the Edit Pack stage read
    // "27 of 35 packed" over a checklist whose every row was unticked). The
    // second pass reads the count the footer just published, so one refresh
    // leaves one fraction on screen.
    updateStepMeta();
  }

  // Repaint the header action cluster from the SAME provider that built it at
  // mount, so its disabled state follows the pack (an empty pack greys the two
  // reports out) and the row repaint never leaves stale buttons. Focus is handed
  // back when it was inside the cluster: swapping innerHTML drops the focused
  // node to <body>, which would strand a keyboard user mid-interaction.
  function renderHeadActions() {
    if (!session || !host || !host.querySelector) return;
    var el = host.querySelector('[data-gp-em-actions]');
    if (!el) return;
    var copy = call('header', [session], {}) || {};
    var wasFocused = false;
    try {
      wasFocused = !!(typeof document !== 'undefined' && document.activeElement
        && el.contains && el.contains(document.activeElement));
    } catch (_) { /* hostile host — skip the focus restore */ }
    el.innerHTML = (copy.actionsHtml || '') +
      '<span class="gp-em-head-help" id="gp-em-help">' + (copy.noteHtml || '') + '</span>';
    if (wasFocused) {
      var again = el.querySelector ? el.querySelector('[data-gp-em-act]') : null;
      if (again && again.focus) { try { again.focus(); } catch (_) {} }
    }
  }

  function setMode(requested, opts) {
    if (!session || !host) return false;
    var current = mode;
    var next = call('normalizeMode', [requested, current], requested || current);
    var state = call('modeState', [], null);
    if (!state || state[next] !== true) {
      next = state && state[current] === true ? current : (state && state.def) || next;
    }
    if (!state || state[next] !== true) return false;
    mode = next;
    // BEFORE ANY REPAINT, both halves of "done" are recorded: the stage the user
    // TAPPED (`activate` — the tap itself is the declaration, so the tick can
    // land on the stage on screen), and the stage being left (a visit is still
    // evidence for stages the flow carried the user through). The hooks run
    // before the state is re-read below, so an earned tick paints in the same
    // frame. Both are optional: a host without them is untouched.
    if (opts && opts.activate === true) call('stageEnter', [session, mode], null);
    if (current !== mode) call('stageLeave', [session, current, mode], null);
    state = call('modeState', [], null) || state;
    // The stage is on the root element so mode-dependent CHROME can be a style
    // rule rather than a branch in every renderer (How to Pack hides the side
    // column this way).
    if (host && host.setAttribute) host.setAttribute('data-gp-em-mode', mode);
    updateTabs(state);
    call('renderMode', [session, mode, main, view()], null);
    refresh();
    return true;
  }

  function onHostClick(e) {
    if (!e || !e.target) return;
    // THE STRIP BUTTON, not any `[data-gp-em-mode]`. The dialog ROOT carries that
    // attribute too (mode-dependent chrome keys off it), so the broad selector
    // made every click on the dialog background count as a tap on the current
    // stage — which now means something: it declares that stage done.
    var seg = e.target.closest ? e.target.closest('.gp-em-jstep-btn[data-gp-em-mode]') : null;
    // Refuses a LOCKED segment without treating the click as a backdrop close:
    // the segment is focusable now (so its reason can be announced), so this
    // path is live where native `disabled` used to make it inert.
    if (seg && seg.getAttribute && seg.getAttribute('aria-disabled') === 'true') {
      if (e.stopPropagation) e.stopPropagation();
      return;
    }
    if (seg) {
      if (e.stopPropagation) e.stopPropagation();
      // A tap on a stage is an explicit "this stage is done" (user request).
      setMode(seg.getAttribute('data-gp-em-mode') || 'edit', { activate: true });
      return;
    }
    if (e.target.closest && e.target.closest('[data-gp-em-close]')) {
      if (e.stopPropagation) e.stopPropagation();
      close();
      return;
    }
    if (e.target.classList && e.target.classList.contains('gp-em')) {
      close();
    }
  }

  function onHostKeydown(e) {
    if (!e || !host || !host.querySelectorAll) return;
    var target = e.target && e.target.closest ? e.target.closest('[data-gp-em-mode]') : null;
    if (!target) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    var tabs = host.querySelectorAll('[data-gp-em-mode]') || [];
    if (!tabs.length) return;
    // Roving moves over ALL segments, LOCKED included: arrowing onto a locked
    // tab is how its "unlocks once you confirm the pack" reason gets read. It
    // only moves FOCUS there — activation is a separate decision, so a locked
    // tab is never selected. (Previously the set was filtered to enabled tabs,
    // so the arrow keys skipped exactly the tabs that needed explaining.)
    var current = -1;
    for (var i = 0; i < tabs.length; i++) if (tabs[i] === target) { current = i; break; }
    if (current === -1) current = 0;
    var next = current;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    else if (e.key === 'ArrowRight') next = (current + 1) % tabs.length;
    else next = (current - 1 + tabs.length) % tabs.length;
    if (e.preventDefault) e.preventDefault();
    var nextTab = tabs[next];
    if (!nextTab) return;
    // FOCUS FIRST, unconditionally: that is what announces a locked tab.
    if (nextTab.focus) { try { nextTab.focus(); } catch (_) {} }
    // Activation only onto an available segment.
    if (nextTab.getAttribute && nextTab.getAttribute('aria-disabled') === 'true') return;
    // Keyboard activation is the same declaration as a tap.
    setMode(nextTab.getAttribute('data-gp-em-mode'), { activate: true });
  }

  function mount(current) {
    if (typeof document === 'undefined' || !document.body || !document.createElement) return false;
    call('beforeMount', [current], null);
    var copy = call('header', [current], {});
    copy = copy || {};
    var _mt = function (k, f) { try { return (window.globalT && window.globalT(k, f)) || f; } catch (_) { return f; } };
    var element = document.createElement('div');
    element.className = 'gp-em';
    // Sidebar collapse labels. Localized through `_mt` so the two buttons and
    // the tab read in the user's language; each is used as BOTH the accessible
    // name and the tooltip, so the two can never disagree.
    var sideCollapseLabel = _mt('widget.gearpack.modal.collapseBreakdown', 'Collapse pack breakdown');
    var sideExpandLabel = _mt('widget.gearpack.modal.expandBreakdown', 'Expand pack breakdown');
    var sideTabLabel = _mt('widget.gearpack.modal.breakdownTab', 'Breakdown');
    element.setAttribute('role', 'dialog');
    element.setAttribute('aria-modal', 'true');
    element.setAttribute('aria-label', copy.title || 'Gear Checklist');
    element.setAttribute('aria-describedby', 'gp-em-help');
    element.innerHTML =
      '<div class="gp-em-head">' +
        '<div class="gp-em-title">' + (copy.titleHtml || '') + (copy.subtitleHtml || '') + '</div>' +
        (copy.segmentsHtml || '') +
        '<div class="gp-em-head-actions" data-gp-em-actions>' +
          (copy.actionsHtml || '') +
          '<span class="gp-em-head-help" id="gp-em-help">' + (copy.noteHtml || '') + '</span>' +
        '</div>' +
        '<button type="button" class="gp-em-close" data-gp-em-close aria-label="' + escapeHtml(copy.closeLabel || _mt('widget.gearpack.modal.close', 'Close edit pack')) + '">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>' + '</button>' +
      '</div>' +
      '<div class="gp-em-body td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--open">' +
        '<div class="gp-em-main td-side-drawer-main" data-gp-em-main></div>' +
        '<aside class="gp-em-side td-side-drawer" id="gp-em-side" aria-label="' + escapeHtml(copy.breakdownLabel || _mt('widget.gearpack.modal.breakdown', 'Pack breakdown')) + '">' +
          '<div class="td-side-drawer__top">' +
            '<div class="td-side-drawer__title-wrap"><span class="td-side-drawer__title">' + escapeHtml(copy.breakdownLabel || _mt('widget.gearpack.modal.breakdown', 'Pack breakdown')) + '</span></div>' +
            '<div class="td-side-drawer__actions">' +
              '<button type="button" class="gp-em-side-collapse" data-gp-em-side-collapse data-td-side-drawer="collapse" aria-expanded="true"'
                + ' aria-controls="gp-em-side" aria-label="' + escapeHtml(sideCollapseLabel) + '"'
                + ' title="' + escapeHtml(sideCollapseLabel) + '">'
                + '<span class="gp-em-side-collapse-arrow" aria-hidden="true">\u203A</span>'
              + '</button>' +
              '<button type="button" class="gp-em-side-expand td-side-drawer__reveal" data-gp-em-side-expand data-td-side-drawer="expand" aria-controls="gp-em-side"'
                + ' aria-label="' + escapeHtml(sideExpandLabel) + '" title="' + escapeHtml(sideExpandLabel) + '" hidden>'
                + '<span class="gp-em-side-expand-arrow" aria-hidden="true">\u2039</span>'
                + ' <span>' + escapeHtml(sideTabLabel) + '</span>'
              + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="td-side-drawer__body" id="gp-em-side-body">' +
            '<div data-gp-em-weight></div><div data-gp-em-dwc></div><div data-gp-em-advisory></div><div data-gp-em-advice></div>' +
          '</div>' +
        '</aside>' +
      '</div>' +
      '<footer class="gp-em-foot"></footer>';
    try { document.body.appendChild(element); } catch (_) { return false; }
    host = element;
    // ── Breakdown column collapse ────────────────────────────────────────
    // State lives on the dialog ROOT, so switching stages (which only rewrites
    // `data-gp-em-mode`) cannot lose it. The chevron and the edge tab are the
    // only controls: native buttons, so Enter/Space work without a key handler,
    // and both name the region they control. Writes happen only on a press,
    // which is what keeps "absent" meaning "expanded" for the next reader.
    var applySideCollapsed = function (collapsed) {
      try {
        if (element.classList) {
          if (collapsed) element.classList.add('gp-em--side-collapsed');
          else element.classList.remove('gp-em--side-collapsed');
        }
        var layout = element.querySelector ? element.querySelector('.gp-em-body') : null;
        if (layout && layout.classList && typeof layout.classList.toggle === 'function') {
          layout.classList.toggle('td-side-drawer-layout--collapsed', collapsed);
          layout.classList.toggle('td-side-drawer-layout--open', !collapsed);
        }
        var drawer = element.querySelector ? element.querySelector('#gp-em-side') : null;
        if (drawer && drawer.classList && typeof drawer.classList.toggle === 'function') {
          drawer.classList.toggle('td-side-drawer--collapsed', collapsed);
        }
        var drawerBody = element.querySelector ? element.querySelector('#gp-em-side-body') : null;
        if (drawerBody) drawerBody.hidden = !!collapsed;
        var collapseBtn = element.querySelector ? element.querySelector('[data-gp-em-side-collapse]') : null;
        var expandBtn = element.querySelector ? element.querySelector('[data-gp-em-side-expand]') : null;
        if (collapseBtn) collapseBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        if (expandBtn) expandBtn.hidden = !collapsed;
      } catch (_) { /* best-effort — chrome must not break the modal */ }
    };
    var wireSideCollapse = function () {
      try {
        var collapseBtn = element.querySelector ? element.querySelector('[data-gp-em-side-collapse]') : null;
        var expandBtn = element.querySelector ? element.querySelector('[data-gp-em-side-expand]') : null;
        if (collapseBtn && typeof collapseBtn.addEventListener === 'function'
          && collapseBtn.getAttribute('data-gp-em-side-wired') !== 'true') {
          collapseBtn.addEventListener('click', function (e) {
            if (e && e.stopPropagation) e.stopPropagation();
            applySideCollapsed(true);
            _gpEmSetSideCollapsed(true);
          });
          collapseBtn.setAttribute('data-gp-em-side-wired', 'true');
        }
        if (expandBtn && typeof expandBtn.addEventListener === 'function'
          && expandBtn.getAttribute('data-gp-em-side-wired') !== 'true') {
          expandBtn.addEventListener('click', function (e) {
            if (e && e.stopPropagation) e.stopPropagation();
            applySideCollapsed(false);
            _gpEmSetSideCollapsed(false);
          });
          expandBtn.setAttribute('data-gp-em-side-wired', 'true');
        }
      } catch (_) { /* best-effort */ }
    };
    applySideCollapsed(_gpEmSideCollapsed());
    wireSideCollapse();
    // The mode is read ONCE here, before the body renders, so every consumer
    // (header, companions, footer) is asked with the same answer.
    var isSummary = !!(session && session.summary);
    if (isSummary) {
      try { element.classList.add('gp-em--summary'); } catch (_) { /* non-fatal */ }
    }
    main = element.querySelector ? element.querySelector('[data-gp-em-main]') : null;
    var state = call('modeState', [], null);
    mode = state && state.def ? state.def : 'edit';
    // A closed pack opens on the read-only tab: "Edit Pack" is the writer's
    // surface, and defaulting to it would put the user on a tab whose actions
    // this mode removes.
    if (isSummary) mode = 'summary';
    lockScroll();
    inertBackground();
    focusTrap = call('createFocusTrap', [element], null);
    if (focusTrap && typeof focusTrap.activate === 'function') {
      try { focusTrap.activate(); } catch (_) {}
    }
    if (element.addEventListener) {
      element.addEventListener('click', onHostClick);
      element.addEventListener('keydown', onHostKeydown);
    }
    // THE CLOSE CONTROL CLOSES DIRECTLY, IN THE CAPTURE PHASE. The delegated
    // handler above is a bubble listener on the overlay, so any ancestor that
    // stops propagation — the focus trap and the shell both listen around this
    // dialog — can leave a ✕ that highlights, takes focus, and does nothing
    // (user report: "the X button is no longer closing the gear checklist").
    // Capture on the button itself fires before every one of those, so the one
    // control the user reaches for when the dialog is in their way cannot be
    // swallowed.
    var closeButton = element.querySelector ? element.querySelector('[data-gp-em-close]') : null;
    if (closeButton && closeButton.addEventListener) {
      closeButton.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        close();
      }, true);
    }
    // ONE delegated listener for the header action cluster. Delegated (not one
    // handler per button) so the repaint below can replace the cluster's innerHTML
    // — including its disabled state — without re-binding anything.
    var headActions = element.querySelector ? element.querySelector('[data-gp-em-actions]') : null;
    if (headActions && headActions.addEventListener) {
      headActions.addEventListener('click', function (e) {
        var btn = e && e.target && e.target.closest ? e.target.closest('[data-gp-em-act]') : null;
        if (!btn) return;
        if (btn.disabled === true || (btn.getAttribute && btn.getAttribute('aria-disabled') === 'true')) return;
        if (e.stopPropagation) e.stopPropagation();
        call('onAction', [session, btn.getAttribute('data-gp-em-act')], null);
      });
    }
    if (main && main.addEventListener) main.addEventListener('click', function () { refresh(); });
    escHandler = function (e) {
      if (session && e && e.key === 'Escape') {
        if (e.stopPropagation) e.stopPropagation();
        close();
      }
    };
    try { document.addEventListener('keydown', escHandler, true); } catch (_) {}
    setMode(mode);
    if (closeButton && closeButton.focus) {
      try { closeButton.focus(); } catch (_) {}
    }
    call('afterMount', [current, view()], null);
    return true;
  }

  function open(next) {
    next = next || {};
    if (!next.slot) return false;
    if (session) {
      if (next.slot === main && mode === 'summary') return setMode('edit');
      return call('reroute', [session, next], true) !== false;
    }
    session = {
      slot: next.slot,
      props: next.props || {},
      opener: next.opener || null,
      // Read-only review of a CLOSED pack: the dialog opens on the summary tab,
      // with the write footer removed and (through the caller's header builder)
      // the two report doors gone.
      summary: next.summary === true
    };
    if (!mount(session)) {
      session = null;
      return false;
    }
    return true;
  }

  function teardown(current, options) {
    call('beforeClose', [current, view(), options], null);
    if (escHandler && typeof document !== 'undefined') {
      try { document.removeEventListener('keydown', escHandler, true); } catch (_) {}
    }
    escHandler = null;
    if (focusTrap && typeof focusTrap.deactivate === 'function') {
      try { focusTrap.deactivate(); } catch (_) {}
    }
    focusTrap = null;
    if (host && host.parentNode) {
      try { host.parentNode.removeChild(host); } catch (_) {}
    }
    host = null;
    main = null;
    mode = 'edit';
    restoreBackground();
    restoreScroll();
    call('afterClose', [current, options], null);
    if (!options || options.remount !== false) {
      var target = current && (current.opener || (current.props && current.props.opener));
      if (target && target.focus && target.isConnected !== false) {
        try { target.focus(); } catch (_) {}
      }
    }
  }

  function close(options) {
    var current = session;
    if (!current) return false;
    if (options && options.slot && options.slot !== current.slot) return false;
    session = null;
    teardown(current, options || {});
    return true;
  }

  function clear() {
    session = null;
  }

  return {
    open: open,
    close: close,
    clear: clear,
    isOpen: function () { return !!session; },
    session: function () { return session; },
    element: function () { return host; },
    main: function () { return main; },
    mode: function () { return mode; },
    ownsSlot: function (slot) { return !!session && session.slot === slot; },
    setMode: setMode,
    refresh: refresh
  };
}

export { createGearPackEditModalController, injectGearPackEditModalStyles, renderGearPackDeadWeight, renderGearPackDeadWeightCompanion, renderGearPackConfirm, deadWeightSummary, closetTagToastBody, deadWeightFilterActive, deadWeightFilterReset, deadWeightSortActive, deadWeightToggleSort, renderGearPackEditFooter, discoverVisiblePackNames, packListCounts };
