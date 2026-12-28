/**
 * GearPackRender.mjs — Gear Pack pure HTML builders.
 * =============================================================================
 * Extracted from GearPackWidget.mjs (decomposition). Pure markup builders that
 * take data and return HTML strings (pack summary, drift review, item rows,
 * quick-add bar). No window writes, no widget module state — all shared
 * helpers come from GearPackCore.mjs.
 */

'use strict';

import { gearPackPickTier, _gearMode, _gk, _catColor, _catIcon, _catKey, _catLabel, _catOfItem, _catOrder, _checklistSubRank, _countsAs, _rowCountsAs, _derivedHydrationGlyph, _detailPopover, _subDisplayLabel, _esc, _fmtWt, _getGhostPacked, _getUsedState, _getWeightOverrides, _getWornState, _isCarryItem, _isCategoryAllowed, packCapacityL, _itemTempKeys, _itemVisual, _layer, _mustReason, _normGearName, _recChecklistName, _roleCaption, _rowSub, _safeUrl, _strategyModeDelta, _subCaption, _tagChips, _tax, _tempRangeLabel, _thumb, _typicalWeight, _tripActivityKey, _checklistKeyFor, _checklistPresentSet, _packedKeyHas, _packedKeySet, _toggleUsedState, gearPackCheckClosetDrift, gearRowWeight, gearPackRowFit, gearPackIsPlanSectionRow, gearPackPlanSectionPacked, gearPackPlanSectionOrder, gearPackHydrationKeyForName, gearPackPlanMirrorRows, gearPackDrawnSubjectSet, GEAR_PACK_PLAN_SECTION, GEAR_PACK_PLAN_SECTION_LABEL_KEY, GEAR_PACK_PLAN_SECTION_LABEL, GEAR_PACK_PLAN_ICON_SVG } from '/js/widgets/GearPackCore.mjs';
// The collapsible-card switch has ONE owner. This card's ▾ is the same
// `.br-card-toggle` the Briefing and Active Trip cards use — same markup, same
// wiring, same CSS rule — not a third pattern.
import { cardToggleButtonHtml } from '/js/card-toggle.mjs';
import { resolveText } from '/js/i18n-bridge.mjs';

var _gprT = function (k, fb) {
  try {
    if (typeof window !== 'undefined' && window.globalT) {
      var v = window.globalT(k, fb);
      if (v != null && v !== k) return v;
    }
  } catch (_) {}
  return fb != null ? fb : k;
};

function _locSuggestName(name) {
  var n = String(name == null ? '' : name).trim();
  if (!n) return n;
  try {
    var gk = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;
    if (gk && typeof gk.suggestNameKey === 'function') {
      var k = gk.suggestNameKey(n);
      if (k) {
        var v = _gprT(k, n);
        if (v) return v;
      }
    }
  } catch (_) {}
  return n;
}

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
  /* `tip` states the CONSEQUENCE of the class, not just the class (user: "the
     worn/consumable/carry toggle is important for weight calculation but not
     obviously explorable"). The three roles move an item's grams BETWEEN the
     weight card's three buckets, and the pill used to explain itself with
     "click to change" alone — so the control with the largest effect on the
     number above it said the least about what it does. The sentence still opens
     with "Counts As:" (the state, as before) and then names the bucket. ONE
     owner for the wording: the checklist row pill, the recommendation row pill
     and BOTH detail popovers print this string, so no surface can describe the
     weight effect differently from another. */
  if (type === 'worn') {
    var _wornWord = resolveText('widget.gearpack.countsAs.worn', 'Worn');
    var _wornIco = '<span class="gp-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4 4 7l3 3 1-1v10h8V9l1 1 3-3-4-3-2 2h-4z"></path></svg></span>';
    return {
      // `icon` is the glyph alone, so a caller can render the same control with
      // no word (the default Carry state does — see the row's pill).
      cls: ' is-worn', icon: _wornIco, label: _wornIco + ' ' + _wornWord, word: _wornWord,
      tip: resolveText('widget.gearpack.countsAsTip.worn',
        'Counts As: Worn — counts in Worn & Carried, not Packable Base. Click to change.'),
    };
  }
  if (type === 'consumable') {
    var _consWord = resolveText('widget.gearpack.countsAs.consumable', 'Consumable');
    var _consIco = '<span class="gp-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2h4"></path><path d="M12 2v4"></path><path d="M7 7h10l-1 13H8L7 7z"></path><path d="M9 11h6"></path></svg></span>';
    return {
      cls: ' gp-worn-toggle--cons', icon: _consIco, label: _consIco + ' ' + _consWord, word: _consWord,
      tip: resolveText('widget.gearpack.countsAsTip.consumable',
        'Counts As: Consumable — counts in Consumables, not Packable Base. Click to change.'),
    };
  }
  var _carryWord = resolveText('widget.gearpack.countsAs.carry', 'Carry');
  var _carryWordLong = resolveText('widget.gearpack.countsAs.carriedInPack', 'Carried in pack');
  var _carryIco = '<span class="gp-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5a3 3 0 0 1 6 0"></path><rect x="5" y="6" width="14" height="14" rx="3"></rect><path d="M9 13h6"></path></svg></span>';
  return {
    cls: ' gp-worn-toggle--carry', icon: _carryIco, label: _carryIco, word: _carryWordLong,
    tip: resolveText('widget.gearpack.countsAsTip.carry',
      'Counts As: Carried in pack — counts in Packable Base, the weight on your back. Click to change.'),
  };
}

// ── Stroke icons for the shared item-details dialog ─────────────────────────
// The dialog's chrome is DRAWN, not typed. Emoji ignored `currentColor`, so the
// icon could not take the amber of the swap control, the blue of Edit or the
// red of Remove it sat inside, and the same glyph changed shape between
// platforms. These paths are 24×24 stroke geometry shipped through the same
// `ul-ico-svg` vocabulary as the rest of the pack UI. ONE table, because the
// pack, the recommendation row, the quick-add row and the Packed Items Summary
// all open the same dialog.
var _GI_ICONS = {
  close: '<path d="M18 6 6 18"></path><path d="M6 6l12 12"></path>',
  list: '<path d="M8 6h13"></path><path d="M8 12h13"></path><path d="M8 18h13"></path><path d="M3 6h.01"></path><path d="M3 12h.01"></path><path d="M3 18h.01"></path>',
  swap: '<path d="M17 2l4 4-4 4"></path><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><path d="M7 22l-4-4 4-4"></path><path d="M21 13v2a4 4 0 0 1-4 4H3"></path>',
  edit: '<path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>',
  trash: '<path d="M3 6h18"></path><path d="M8 6V4h8v2"></path><path d="M19 6l-1 14H6L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path>',
  thermometer: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"></path>',
  tag: '<path d="M20.6 13.4 12 22l-9-9V4h9l8.6 8.6a1.4 1.4 0 0 1 0 2z"></path><circle cx="7.5" cy="7.5" r="1.5"></circle>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path>',
  box: '<path d="M12 3 3 8l9 5 9-5-9-5z"></path><path d="M3 13l9 5 9-5"></path><path d="M12 8v10"></path>',
  undo: '<path d="M9 14 4 9l5-5"></path><path d="M4 9h10a6 6 0 0 1 0 12h-3"></path>',
  // The two PACK FACTS (see `_packSpecHtml`): a pack body for the capacity, a
  // balance scale for the comfort load — the same subject the shell's weight
  // glyph draws, so the dialog does not invent a third vocabulary for grams.
  pack: '<path d="M21 8l-9-5-9 5v8l9 5 9-5V8z"></path><path d="M3 8l9 5 9-5"></path><path d="M12 13v8"></path>',
  scale: '<path d="M12 3v18"></path><path d="M5 6h14"></path><path d="m5 6-3 6a3 3 0 0 0 6 0L5 6z"></path><path d="m19 6-3 6a3 3 0 0 0 6 0l-3-6z"></path><path d="M8 21h8"></path>'
};
function _giIco(name) {
  var p = _GI_ICONS[name];
  if (!p) return '';
  return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
}

/**
 * The photo well of the item-details dialog.
 *
 * A saved photo fills the well. Without one it used to take `_itemVisual`'s
 * emoji: the platform's 🎒 rendered 33px tall directly above a category badge
 * drawing the SAME subject as a stroke mark, so one dialog stated one category
 * in two icon languages. The well now draws the category's stroke mark large —
 * the same `GearTaxonomy` registry the badge below it reads, so the two cannot
 * describe different subjects.
 */
/**
 * A PACK'S OWN FACTS for the item dialog — capacity (L) and comfort load (kg).
 *
 * The pack's row states grams and its editor states liters; the dialog sat
 * between them saying neither, so a reader could not tell what the pack they
 * were being told to buy actually holds or carries comfortably (user request
 * 2026-12-02: "include the capacity and confort weight if PACK").
 *
 * `GearKit.packSpecFor` is the ONE owner of the numbers: it reads the item's own
 * closet fields when they exist, and falls back to the catalogue row the name
 * came from for a ghost or an unowned recommendation — so a packed placeholder
 * shows the same figures its "+ Add to Closet" dialog would be prefilled with.
 * This function only formats; it derives nothing. Returns '' for a non-pack, so
 * every call site can pass it unconditionally.
 *
 * @param {object} item  the row's item (closet record, ghost or merged row)
 * @param {string} [fallbackName] the display name when `item` is the engine's
 *   recommendation object (which carries `_name`, not `name`)
 * @returns {string} the wrapped `.gid-spec` block, or '' for a non-pack
 */
function _packSpecHtml(item, fallbackName) {
  var gk = (typeof window !== 'undefined') ? window.GearKit : null;
  if (!gk || typeof gk.packSpecFor !== 'function') return '';
  var subject = (item && (item.name || item.item))
    ? item
    : { name: String((item && item._name) || fallbackName || '') };
  var spec = null;
  try { spec = gk.packSpecFor(subject); } catch (_) { spec = null; }
  if (!spec) return '';
  var cells = '';
  if (spec.capacityL != null) {
    cells += '<div class="gid-spec-cell">' +
      '<span class="gid-spec-lbl">' + _giIco('pack') + ' ' + _esc(_gprT('panel.gearCloset.capacityLabel', 'Capacity')) + '</span>' +
      '<span class="gid-spec-val">' + _esc(String(spec.capacityL)) + '<span class="gid-spec-unit"> L</span></span>' +
      '</div>';
  }
  if (spec.comfortWeightG != null && Number(spec.comfortWeightG) > 0) {
    var kg = Math.round((Number(spec.comfortWeightG) / 1000) * 10) / 10;
    cells += '<div class="gid-spec-cell">' +
      '<span class="gid-spec-lbl">' + _giIco('scale') + ' ' + _esc(_gprT('gear.edit.comfortWeight', 'Comfort weight')) + '</span>' +
      '<span class="gid-spec-val">' + _esc(String(kg)) + '<span class="gid-spec-unit"> kg</span></span>' +
      '</div>';
  }
  return cells ? '<div class="gid-spec">' + cells + '</div>' : '';
}

function _popPhotoHtml(item, catKey, opts) {
  var visual = '';
  try { visual = _itemVisual(item, catKey, opts) || ''; } catch (_) { visual = ''; }
  if (/^\s*<img/i.test(visual)) return visual;
  var mark = '';
  try { mark = _catIcon(catKey) || ''; } catch (_) { mark = ''; }
  if (mark) return '<span class="gid-photo-ico" aria-hidden="true">' + mark + '</span>';
  return visual;
}

function _recBadge(reason) {
  // The badge names the TIER, not the Recommended strategy: in Ultralight the
  // same ✨ marks the lightest pick for the layer, and printing "Recommended"
  // there made a switched pack still read like the Recommended mode (user
  // report). Several layers have no UL variant, so an identical row is correct.
  var ultralight = false;
  try { ultralight = _gearMode() === 'ultralight'; } catch (_) { /* no storage → Recommended */ }
  var label = ultralight
    ? resolveText('widget.gearPack.badge.ultralightPick', 'Ultralight pick')
    : resolveText('widget.gearPack.badge.recommended', 'Recommended');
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
/**
 * The derived hydration row's badge — ONE builder for the checklist row and the
 * summary row, because the two print the same fact about the same row.
 *
 * It NAMES the plan the amounts come from instead of saying AUTO (user: "rename
 * the badge from auto to Hydration / nutrition"): the word AUTO described the
 * MECHANISM, and this row's reader wants to know which side card is speaking for
 * it. The tooltip still states that the amounts are plan-calculated and the row
 * itself is packed by the user.
 */
// THE BADGE IS A GLYPH, NOT A SENTENCE (user request 2026-11-23: "replace the
// badge with a stroke svg only"). The words "Hydration / Nutrition" rode on
// every plan row (and again on its popover) in a list whose reader already
// knows the row is the plan's — the section's own fork glyph says the same
// thing in 1em of space, and `aria-label` plus the tooltip still NAME it for a
// screen reader and a hover.
// …and the glyph is the owner's too (`GEAR_PACK_PLAN_ICON_SVG`), so the row badge,
// the summary section head and the checklist's plan band draw the same one.
var PLAN_BADGE_SVG = GEAR_PACK_PLAN_ICON_SVG;

function _hydrationBadgeHtml() {
  return '<span class="gp-badge gp-badge-auto" role="img" aria-label="' +
    _esc(_tR('widget.gearpack.badge.hydration', 'Hydration / Nutrition')) +
    '" title="' +
    _esc(_tR('widget.gearpack.badge.hydrationTip', 'Calculated from your Hydration & Nutrition plan — amounts follow the side card; tick the row to pack it')) +
    '">' + PLAN_BADGE_SVG + '</span>';
}

/**
 * A placeholder the MEAL PLAN added — the same badge treatment as a derived
 * row, with a tooltip that names the plan rather than explaining an amount.
 *
 * A packed meal is still not in the closet, so the purple tint stays; what
 * changes is the sentence: the reader never put this row there by hand, and
 * "NOT IN CLOSET" alone reads as something they forgot to add (user request).
 */
function _planAddedBadgeHtml() {
  return '<span class="gp-badge gp-badge-auto" role="img" aria-label="' +
    _esc(_tR('widget.gearpack.badge.hydration', 'Hydration / Nutrition')) +
    '" title="' +
    _esc(_tR('widget.gearpack.badge.planAddedTip', 'Added by your Hydration & Nutrition plan — it is not in your gear closet yet')) +
    '">' + PLAN_BADGE_SVG + '</span>';
}

// Does this row wear the ✨ mark? THE PICK wears it, and only the pick.
//
// `_badge` alone is a SEVERITY: `OPTIONAL` is a layer the plan wants just in
// case, and `_pick` is the engine's answer to "is this row the item named for
// that layer". Printing the same glyph for both made a compatible alternative
// the reader added state the same claim as the engine's own choice (user: "✨
// still appears on a compatible alternative you added yourself … I added a not
// fit for this trip item so it shouldn't show that emoji at all").
function _wearsRecMark(row) {
  var r = row || {};
  if (r._badge === _tierWord('RECOMMENDED')) return true;
  if (r._badge === _tierWord('OPTIONAL') && r._pick === true) return true;
  // A ROW THE USER PACKED FROM A RECOMMENDATION KEEPS THE ✨ IT WAS PACKED FROM.
  // The gap scan stops naming a layer once the list satisfies it, so an owned
  // pick's recommendation row disappears on the tick and the packed row had no
  // mark at all (user report 2026-12-01: rows added by the autofill carried no
  // badge). The mark now comes from the record written at packing
  // (`td_gear_pack_picks`, read into `_recPick` by the pack's row builder).
  // Manual recommends nothing, so it prints no mark — the same rule that keeps
  // the RECOMMENDED tint off a manual pack.
  // …UNLESS IT WAS PACKED FROM AN OPTIONAL ROW: the list OFFERED that
  // alternative, it did not choose it, so the row wears the Optional chip
  // instead (see `_optionalBadgeHtml`).
  if (r._recPick === true) {
    if (r._recTier === _tierWord('OPTIONAL')) return false;
    try { return _gearMode() !== 'manual'; } catch (_) { return true; }
  }
  return false;
}

/** Reuse / ⚠ fit badges for a CHECKLIST row (optimizer parity).
 *  `gearPackRowFit` answers from the trip's own plan; a bare harness returns
 *  null and the row renders exactly as before. */
function _rowFitBadgeHtml(g, wxCtx, draft) {
  var fit = null;
  try { fit = gearPackRowFit(g, wxCtx, draft); } catch (_) { fit = null; }
  if (!fit || !fit.risk) return '';
  var reuse = '';
  if (fit.reuse) {
    var reuseTitle = _tR('panel.gearOptimizer.reuseBadge', 'reuse') + ' — '
      + _tR('panel.gearOptimizer.riskWhyAct', 'rated for another activity than this trip');
    reuse = '<span class="gp-badge gp-badge-reuse" title="' + _esc(reuseTitle) + '">'
      + _esc(_tR('panel.gearOptimizer.reuseBadge', 'reuse')) + '</span>';
  }
  var why = fit.axes === 'activity'
    ? _tR('panel.gearOptimizer.riskWhyAct', 'rated for another activity than this trip')
    : (fit.axes === 'temp'
      ? _tR('panel.gearOptimizer.riskWhyTemp', 'rated for warmer temperatures than this trip')
      : _tR('panel.gearOptimizer.riskWhyBoth', 'rated for different conditions than this trip'));
  var riskTitle = _tR('panel.gearOptimizer.riskBadgeTitle', 'Risky here — {why}').replace('{why}', why);
  return reuse + '<span class="gp-badge gp-badge-risk" title="' + _esc(riskTitle) + '">&#9888;&#65039;</span>';
}

/** The tier a ROW was applied from, read from the pick record by the row's
 *  own name. The record is the only writer of that fact (`gearPackPickTier`),
 *  so the card cannot paint a tier the pack does not hold — reading a copy of
 *  it on the row object is how the drawn row of an owned pick kept saying
 *  "Optional" while the list had answered the slot with the user's gear. */
function _rowPickTier(g) {
  var nm = (g && (g._name || g.name || g.item)) || '';
  if (!nm) return '';
  try { return String(gearPackPickTier(nm) || ''); } catch (_) { return ''; }
}

/**
 * The tier the ROW states right now, with one stale-record guard: a stored
 * OPTIONAL pick record cannot add its chip to a row the current plan marks
 * RECOMMENDED (a required Shoes row whose catalogue pick was unflagged was
 * stored optional, then kept drawing both Recommended and Optional).
 */
function _rowPickTierCurrent(g) {
  var t = _rowPickTier(g);
  if (t === _tierWord('OPTIONAL') && g && g._badge === _tierWord('RECOMMENDED')) {
    return _tierWord('RECOMMENDED');
  }
  return t;
}

/** The OPTIONAL chip: a compatible alternative, not the list's pick.
 *  Its own word and its own muted treatment, because the ✨ means "the list
 *  chose this row" and an alternative is exactly what it did not choose. */
function _optionalBadgeHtml() {
  var tip = _tR('widget.gearPack.badge.optionalTip',
    'Optional \u2014 a compatible alternative for this layer, not the list\u2019s pick');
  return '<span class="gp-badge gp-badge-optional" title="' + _esc(tip) + '">'
    + _esc(_tR('widget.gearPack.badge.optional', 'Optional')) + '</span>';
}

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
    '"><span class="gop-b-miss-ico" aria-hidden="true"></span> ' + _esc(_tR('widget.gearPack.advice.notInClosetBadge', 'NOT IN CLOSET')) + '</span>';
  // Ghost-packed rows keep the tier their recommendation row carried (persisted
  // with the ghost, so packing a suggested row never strips its badge) PLUS the
  // purple identity — packing must NOT flip a not-owned item to RECOMMENDED
  // (user: "if something is not in closet and we pack it, don't change the badge
  // to recommended"). The tint stays purple (missing).
  if (row._ghost) {
    // The mark means THE PICK, so only a RECOMMENDED row may wear it. An
    // OPTIONAL row is a compatible ALTERNATIVE for the layer — a row the
    // reader added themselves — and wearing the pick's glyph claimed the
    // engine had chosen it (user: "✨ still appears on a compatible
    // alternative you added yourself … I added a not fit for this trip item
    // so it shouldn't show that emoji at all").
    // A GHOST'S TIER IS THE ENGINE'S BY CONSTRUCTION: a placeholder exists only
    // because the user packed a recommendation, so whatever `_badge` it carries
    // is the tier that recommendation had. The rebuilt row cannot carry `_pick`
    // (that flag lives on the live recommendation row, not in the ghost store),
    // so gating on `_pick` alone dropped the ✨ from every OPTIONAL ghost that
    // was rebuilt from storage — the checklist drew it beside the live row while
    // the summary listed the same item bare (user report: "if it is showing that
    // badge in the gear checklist we need to show it here too"). Both surfaces
    // call this one helper, so the rule cannot differ between them again.
    // A PLACEHOLDER THE AUTOFILL WROTE WEARS THE RECOMMENDATION MARK, whatever
    // tier the catalogue flagged it with (user rule 2026-12-02: "if something is
    // added by the autofill option, it should have the recommendation badge").
    // `_recPick` is set from the pick record on every row the list press wrote;
    // the tier itself is still read from the catalogue for other surfaces.
    // OPTIONAL IS ITS OWN BADGE, INDEPENDENT OF THE RECOMMENDATION MARK (user
    // direction 2026-12-02). ✨ says WHO added the row (the autofill list); the
    // OPTIONAL chip says WHAT the catalogue tier is. A row can carry both.
    var optional = row._badge === _tierWord('OPTIONAL')
      || String(row._recTier || '') === _tierWord('OPTIONAL');
    var tiered = row._recPick === true
      || row._must === true
      || optional
      || _wearsRecMark(row);
    // The plan's own rows name their author (user request: "those elements were
    // added by the hydration and nutrition so it should say so instead of Not
    // in closet"). AUTHORSHIP is asked from the pack's own list, not from the
    // ghost marker alone: a placeholder written before the marker existed (or by
    // a writer that did not know it) still belongs to the plan, and the row it
    // drew said NOT IN CLOSET for a row the user never added by hand (user
    // report, twice). `_isPlanOwnedRow` is the one answer both surfaces use.
    if (row._planSource || _isPlanOwnedRow(row)) {
      return {
        html: (tiered ? _recBadge(ghostReason) : '') + (optional ? _optionalBadgeHtml() : '') + _planAddedBadgeHtml(),
        // The purple identity class STAYS (handlers resolve the row through
        // `closest('.gp-item-missing')`), but `gp-item-planadded` replaces its
        // dashed purple frame with the plan's solid one — the same treatment a
        // derived row wears, because it is the same kind of row (user: "should
        // look like [the Food Rations row] … we are missing the correct badge
        // and row border´s color and style").
        cls: ' gp-item-missing gp-item-planadded'
      };
    }
    return {
      html: (tiered ? _recBadge(ghostReason) : '') + (optional ? _optionalBadgeHtml() : '') + notInCloset,
      cls: ' gp-item-missing'
    };
  }
  // A derived row wears its own badge here too, so the summary NAMES the rows the
  // plan calculated instead of listing them bare. Exclusive, exactly as in the
  // checklist row render: these rows never fall through to the tier chain.
  if (row._derivedHydration) {
    return { html: _hydrationBadgeHtml(), cls: '' };
  }
  // ONLY the engine's PICK is badged. `OPTIONAL` is the tier of a compatible
  // alternative for the same layer, and printing the pick's ✨ on it made two
  // different claims look identical — an item the reader added that is not the
  // pick read as the recommendation (user: "I added a not fit for this trip item
  // so it shouldn't show that emoji at all"). No tier → no badge, unchanged.
  // AN OPTIONAL ROW IS AN ALTERNATIVE: its own chip and its own tint, so the
  // two tiers never read the same — in this summary or in the checklist.
  // The tier is the PICK RECORD's (`_recTier`, set by the pack's row builder):
  // a `_badge` of OPTIONAL is the catalogue's severity for a row the plan does
  // not require, which is a different statement.
  var _pickTierNow = _rowPickTierCurrent(row);
  if (_pickTierNow) {
    // The pick record says the AUTOFILL wrote this row, and a row the autofill
    // wrote wears the recommendation mark whatever its catalogue tier (user
    // rule 2026-12-02). Its OPTIONAL tier rides BESIDE that mark, as its own
    // statement — the two are independent (user direction same day). A row the
    // current plan marks RECOMMENDED ignores a stale Optional record (see
    // `_rowPickTierCurrent`).
    var pickOptional = _pickTierNow === _tierWord('OPTIONAL');
    return { html: _recBadge() + (pickOptional ? _optionalBadgeHtml() : ''), cls: ' gp-item-rec' };
  }
  var nonPickOptional = row._badge === _tierWord('OPTIONAL');
  if (_wearsRecMark(row)) {
    return {
      html: _recBadge() + (nonPickOptional ? _optionalBadgeHtml() : ''),
      cls: ' gp-item-rec'
    };
  }
  if (nonPickOptional) {
    return { html: _optionalBadgeHtml(), cls: ' gp-item-optional' };
  }
  return { html: '', cls: '' };
}

/**
 * Can the meal planner still be reached from this app?
 *
 * A row the Hydration & Nutrition plan put on the checklist is EDITED there
 * (user request: "elements from the meal planner should be readonly in the
 * gear checklist so we avoid any issues"). Removing it here left the planner
 * asking for a row nobody could see — and under AUTO it simply came back on
 * the next sync, which is the desync the request is about. The one exception is
 * a disabled plugin: with no planner to open, that row would be stuck on the
 * checklist forever, so the escape hatch (Remove) has to stay.
 *
 * A bare harness with no plugin registry also gets the escape hatch: refusing
 * to render a control is worse than offering one.
 */
/**
 * Is THIS row one a plan wrote?
 *
 * Two sources, one answer: the row object carries `_planSource` when it came
 * from a ghost (a PACKED placeholder) or `_derivedHydration` when the pack
 * calculated it, and the pack's own authorship list answers for an UNPACKED
 * plan row (the planner's meal rows), which has no ghost to carry the marker.
 * The list lives behind the pack's bridge — this module does not read pack
 * storage itself (AGENTS.md §4.3: one owner per key).
 */
/**
 * The plan's rows are not gear, and the pack now says so with a band of their
 * own (user: "visually separate plan-derived rows … perhaps another and
 * separated category?"). A separate TAXONOMY category was rejected on purpose:
 * the category answers "what is this?", and the closet dialog, the optimizer's
 * columns and `audit:gear-parity` all key off it — a plan row IS a Cook &
 * Hydration item. What differs is PROVENANCE, so provenance is what the pack
 * separates: ONE tinted band for the whole list, after the gear sections,
 * naming the plan and the one rule that is actually different (where the
 * amounts live).
 * Every row inside still packs and unpacks on its own tick like any other row.
 *
 * `count` is the number of rows the band carries; zero renders nothing, so a
 * pack with no plan rows gains no newly empty band.
 */
/**
 * May the pack show plan rows at all?
 *
 * The rows come from Hydration & Nutrition, so with that plugin off there is no
 * plan to name and no amounts to follow (user report 2026-11: with the plugin
 * disabled the pack still carried "From your meal plan", two plan rows and a
 * note pointing at a planner the user had switched off). A host with NO seam at
 * all (a sandbox, a partial boot) keeps rendering: "there is no plugin switch"
 * is not "the plugin is off", and guessing would silently empty every pack.
 */
/* How many rows the plan's own band carried on the last `_buildItems` run — the
 * number its pill states. Written by the builder that emits the band, read by the
 * filter bar that sits above it, so the two can never disagree about one list. */
var _lastPlanSectionCount = 0;
function _lastPlanCount() { return _lastPlanSectionCount; }

function _planRowsVisible() {
  try {
    if (typeof window === 'undefined') return true;
    if (typeof window.globalIsPluginEnabled !== 'function') return true;
    return !!window.globalIsPluginEnabled('hydrationNutrition');
  } catch (_) { return true; }
}

/**
 * THE RESUPPLY PLAN, IN THE BAND THAT MIRRORS THE PLAN.
 *
 * The band showed "Water Carry 3.0L — 3.00 kg" and said nothing about the
 * 8.9 L the trip has to gather, so the bag looked whole while the trip was
 * 8.9 L short (user request 2026-12-14: "we need to mention the resupply plan
 * here"). The figures are the scenario engine's — `waterStatement` for the
 * bag and the gather, `resupplySummary` for the food — the same two the panel
 * and the resupply tile state, so no surface can price this trip's stops its
 * own way (AGENTS.md §8).
 *
 * Nothing is drawn when there is no trip plan, no cap, or nothing to gather: a
 * band that fits inside its carry limit has no resupply plan to state.
 */
function _planResupplyLinesHtml(t) {
  var tr = typeof t === 'function' ? t : function (_k, fb) { return fb; };
  var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
  if (!hsc || typeof hsc.tripPlanResult !== 'function') return '';
  var res = null;
  try { res = hsc.tripPlanResult(); } catch (_) { res = null; }
  if (!res) return '';
  var out = '';
  var fill = function (key, fallback, pack, gather) {
    return tr(key, fallback).split('{pack}').join(String(pack)).split('{gather}').join(String(gather));
  };
  var water = null;
  try { if (typeof hsc.waterStatement === 'function') water = hsc.waterStatement(res); } catch (_) { water = null; }
  // THE GATHER IS THE RESUPPLY BLOCK'S FIGURE (user report 2026-12-14: this line
  // said "gather 4.1 L" while the resupply block said 8.9 L for the same trip).
  // `waterStatement` prices the bag and the remainder from the plan record, and
  // a record stepped on an earlier trip can leave the remainder short of what
  // the stops must actually supply. `resupplySummary` is the engine's answer to
  // "what has to be picked up between stops" and is the one the block prints,
  // so the two surfaces state one figure. The bag's own ceiling still comes
  // from `waterStatement` (it is the split that knows the cap).
  var rsWater = null;
  try { if (typeof hsc.resupplySummary === 'function') rsWater = hsc.resupplySummary(res); } catch (_) { rsWater = null; }
  var waterGather = (rsWater && Number(rsWater.waterToGatherL) > 0)
    ? Number(rsWater.waterToGatherL)
    : (water ? Number(water.gatherL) : 0);
  if (water && waterGather > 0) {
    var packL = Math.round((Number(water.packL) || 0) * 100) / 100;
    var gatherL = Math.round(waterGather * 100) / 100;
    out += '<div class="gp-plan-mirror-resupply" data-gp-plan-resupply="water" role="note">'
      + _esc(fill('widget.gearpack.planResupplyWater',
        'Resupply: pack {pack} L of water · gather {gather} L on the way', packL, gatherL))
      + '</div>';
  }
  var rs = null;
  try { if (typeof hsc.resupplySummary === 'function') rs = hsc.resupplySummary(res); } catch (_) { rs = null; }
  if (rs && Number(rs.foodToGatherKg) > 0) {
    var capKg = Math.round((Number(rs.foodCarryCapacityKg) || 0) * 100) / 100;
    var needKg = Math.round((Number(rs.foodToGatherKg) || 0) * 100) / 100;
    out += '<div class="gp-plan-mirror-resupply" data-gp-plan-resupply="food" role="note">'
      + _esc(fill('widget.gearpack.planResupplyFood',
        'Resupply: pack {pack} kg of food · gather {gather} kg on the way', capKg, needKg))
      + '</div>';
  }
  return out;
}

function _planSectionHtml(foodRows, foodN, tr, hydRows, hydN, totalG) {
  var t = tr || function (_k, fb) { return fb; };
  var count = (Number(foodN) || 0) + (Number(hydN) || 0);
  if (!count || (!foodRows && !hydRows)) return '';
  // The band IS the plan's, so it goes with the plan's plugin — and the rows it
  // carries go with it, since the caller nests every plan-owned row inside it.
  if (!_planRowsVisible()) return '';
  // THE SECTION IS ONE ROW, SO IT COUNTS AS ONE (user report 2026-12-11: "it
  // says 4 but this row should count as 1"). The figure used to name the plan's
  // LINES, which is a fact about the card behind it, not about the pack: the
  // reader ticks one checkbox and the bag gains one row. What the lines are is
  // still stated where it belongs — each block's own count (Meals 1,
  // Hydration & essentials 3).
  // …AND THE META STATES THE WHOLE BAND ONCE (user request 2026-12-11: "how
  // can we simplify and remove duplicated data?"): one row, its two block
  // counts and its carried weight, derived here from the rows the band drew —
  // instead of a "1 row" pill plus a count chip on each block head, three
  // statements of one shape. The blocks keep their labels; their counts live
  // in this line.
  // (`opts.t` is the flat lookup — no vars argument — so the three figures are
  // substituted here, once, and the sentence stays translatable as a whole.)
  var countTxt = t('widget.gearpack.planSectionMeta', '{meals} meals · {essentials} essentials · {wt}')
    .split('{meals}').join(String(Number(foodN) || 0))
    .split('{essentials}').join(String(Number(hydN) || 0))
    .split('{wt}').join(_fmtWt(Math.max(0, Number(totalG) || 0)));
  var countAria = t('widget.gearpack.planSectionCountOneAria', 'One row comes from your plan');
  // The planner's own two blocks, in its own order: what you eat, then what you
  // drink. The checklist section is a MIRROR of that card, not a second plan —
  // same rows, same amounts, same split (user request 2026-11-22).
  // The block states its LABEL only: its count is in the head line above, and
  // printing it twice made two chips about one block.
  function _block(labelKey, labelFallback, rowsHtml, n) {
    if (!n || !rowsHtml) return '';
    return '<div class="gp-plan-block" data-gp-plan-block="1">' +
      '<div class="gp-plan-block-h">' +
        '<span class="gp-plan-block-label">' + _esc(t(labelKey, labelFallback)) + '</span>' +
      '</div>' + rowsHtml + '</div>';
  }
  // A READ-ONLY MIRROR OF THE PLAN, not a second packing list (user request
  // 2026-12-12: "here we just show a mirror of the hydration and nutrition on
  // this trip's rows. but DO NOT create gear checklist rows … it doesn't count
  // when we pack all or unpack. remove the checkbox as well").
  //
  // So this band owns NO checklist control: no section checkbox, no per-row tick,
  // no popover. What the plan states for this trip is printed once, in the
  // planner card's own two blocks, and the amounts live in the planner. Nothing
  // here is a checklist row, so nothing here is counted, filtered, packed or
  // unpacked with the gear. The band itself is collapsible (UI-only) and its
  // open/closed state is persisted locally.
  var collapseKey = 'td_gp_plan_mirror_collapsed';
  var collapsed = false;
  try { collapsed = !!(window && window.localStorage && window.localStorage.getItem(collapseKey) === '1'); } catch (_) {}
  var bodyId = 'gp-plan-mirror-body';
  return '<div class="gp-plan-mirror" data-gp-sub-plan="1"' + (collapsed ? ' data-gp-collapsed="1"' : '') + '>' +
    '<button type="button" class="gp-plan-mirror-h gp-plan-mirror-toggle" data-gp-plan-toggle="1" aria-expanded="' + (collapsed ? 'false' : 'true') + '" aria-controls="' + bodyId + '" aria-label="' + _esc(t('widget.gearpack.planSectionTitle', 'Hydration & Nutrition Planner')) + '">' +
      '<span class="gp-plan-mirror-ico" aria-hidden="true">' + GEAR_PACK_PLAN_ICON_SVG + '</span>' +
      '<span class="gp-plan-mirror-label">' + _esc(t('widget.gearpack.planSectionTitle', 'Hydration & Nutrition Planner')) + '</span>' +
      '<span class="gp-plan-mirror-count" aria-label="' + _esc(countAria) + '">' + _esc(countTxt) + '</span>' +
      '<span class="gp-plan-mirror-chev" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><polyline points="6 9 12 15 18 9"></polyline></svg></span>' +
    '</button>' +
    '<div class="gp-plan-mirror-body" id="' + bodyId + '"' + (collapsed ? ' hidden' : '') + '>' +
      _block('widget.gearpack.planSecMeals', 'Meals', foodRows, foodN) +
      _block('widget.gearpack.planSecPack', 'Hydration & essentials', hydRows, hydN) +
      _planResupplyLinesHtml(t) +
      '<div class="gp-plan-mirror-note">'
        + _esc(t('widget.gearpack.planMirrorNote', 'Read-only: these rows come from your Hydration & Nutrition plan. Change the amounts there.'))
      + '</div>' +
    '</div>' +
  '</div>';
}

/**
 * ONE line of the plan mirror: what the plan states, with no control of its own.
 *
 * A gear row carries a tick, a popover and pack actions because the pack owns
 * it. These rows are the PLAN's, so the line is name, the family glyph, the
 * amount the bag will hold, and the restock note — nothing to tick (user request
 * 2026-12-12: "remove the checkbox as well as it is no longer needed").
 */
function _planMirrorRowHtml(entry) {
  if (!entry) return '';
  var name = String(entry.name || '').trim();
  if (!name) return '';
  var grams = Math.max(0, Number(entry.grams) || 0);
  // HOW MANY of it the plan picked (user report 2026-12-16: the mirrored
  // "Baked oat flapjack" row weighed 480 g for 4 servings but never said x4).
  // Same rule and wording as the checklist row: a single serving prints
  // nothing, a count > 1 prints the × n chip beside the name.
  var qty = Math.round(Number(entry.qty) || 0);
  var qtyHtml = qty > 1
    ? ' <span class="gp-qty" title="' + _esc(_gprT('widget.gearpack.qtyChipTip', 'This row carries {n} servings — change the amount in the meal planner').replace('{n}', String(qty)))
      + '" aria-label="' + _esc(_gprT('widget.gearpack.qtyChipAria', '{n} servings').replace('{n}', String(qty))) + '">&times;&nbsp;' + qty + '</span>'
    : '';
  var note = entry.gather ? String(entry.gather) : '';
  var noteUnit = String(entry.gatherUnit || 'L');
  // THE PLAN'S OWN ICON WHEN IT HAS ONE (the meal's 🍳, the tabs' 🧂, the
  // animals' 🦴), because that is the mark the planner card shows for the same
  // row. Only a row the plan states without an icon falls back to the family
  // stroke glyph — so a mirror line always carries a mark, never a blank.
  var ownIcon = String(entry.icon || '').trim() || _planMealIconFromLibrary(name);
  var glyph = ownIcon ? _esc(ownIcon) : (entry.glyph || PLAN_MIRROR_GLYPHS.meal);
  return '<div class="gp-plan-mirror-row" data-gp-plan-row="' + _esc(name) + '"'
    + (entry.hydKey ? ' data-gp-plan-hyd="' + _esc(entry.hydKey) + '"' : '') + '>'
    + '<span class="gp-plan-mirror-row-ico" aria-hidden="true">' + glyph + '</span>'
    + '<span class="gp-plan-mirror-row-body">'
      + '<span class="gp-plan-mirror-row-name">' + _esc(name) + qtyHtml + '</span>'
      + (note
        // AMBER, BECAUSE IT IS WORK STILL TO DO (user request 2026-12-12: "it
        // should be tinted yellow"). The neutral note states a fact ("Part of
        // Water Carry"); this one says part of the load is NOT in the bag yet,
        // which is the same message the panel tints on its own gather chip.
        ? '<span class="gp-plan-mirror-row-note gp-plan-mirror-row-note--gather">'
          + _esc(_gprT('widget.gearpack.planGatherNote', 'Gather during the trip · {n} {u}')
            .replace('{n}', note).replace('{u}', noteUnit)) + '</span>'
        : '')
    + '</span>'
    + (grams > 0 ? '<span class="gp-plan-mirror-row-wt">' + _esc(_fmtWt(grams)) + '</span>' : '')
    + '</div>';
}
/** Is this row the Hydration & Nutrition plan's? Core answers
 *  (`gearPackIsPlanSectionRow`: the row's marks, the plan's own write record and
 *  its packed placeholder, plus the hydration name families), so this module,
 *  the Dead Weight review and the summary cannot disagree about which rows make
 *  up the plan's section. */
function _isPlanOwnedRow(g) {
  if (!g) return false;
  return gearPackIsPlanSectionRow(g);
}

/**
 * The glyph the plan wrote for this row (a planner meal's emoji), or ''.
 *
 * Asked from the pack's owner through the bridge — this module does not read
 * pack storage itself. Empty when the plan recorded none, so the caller's visual
 * falls back to its normal chain.
 */
function _planRowIcon(g) {
  if (!g) return '';
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (bridge && typeof bridge.planRowIcon === 'function') {
      return String(bridge.planRowIcon(g._name || g.name || g.item) || '');
    }
  } catch (_) { /* no bridge → no glyph */ }
  return '';
}

/**
 * How many servings the plan stated for this row (0 when it said nothing or
 * picked one).
 *
 * The pack keeps ONE row per pick whose weight is servings × grams, so the
 * count is the only thing that tells a meal picked twice from a meal picked
 * once. Asked from the owner through the bridge, like the glyph above — this
 * module never reads pack storage itself.
 */
function _planRowQty(g) {
  if (!g) return 0;
  // A meal row the pack DERIVED (the planner has not synced it into the
  // checklist yet) states its own count; the bridge only knows rows the plan
  // wrote. The row is still one pick weighing servings × grams, so the count is
  // what separates one from two.
  var own = Math.round(Number(g._planQty) || 0);
  if (own > 1) return own;
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (bridge && typeof bridge.planRowQty === 'function') {
      var n = Math.round(Number(bridge.planRowQty(g._name || g.name || g.item)) || 0);
      return n > 1 ? n : 0;
    }
  } catch (_) { /* no bridge → no count */ }
  return 0;
}

/**
 * The part of a plan row that is PICKED UP on the way (`{ g, u }`), or null.
 *
 * A capped row states the litres the bag holds (`Water Carry 3.0L`) and the
 * amount the next resupply stop supplies (`gather 2.2 L`). The checklist is
 * where the bag is packed, so it has to state both halves — asked from the
 * owner through the bridge, like the glyph and the count above.
 */
/**
 * One informational LINE under Water Carry: the cooking water or the animals'
 * bottles, which ride in the same bag rather than being rows of their own.
 *
 * It is a note, not a control: no checkbox, no pack action, no popover — the
 * amount is the plan's and the only place to change it is the planner's own
 * row (user request 2026-12-09: "they don't need to be packed or anything. it
 * is just an indication for the user to know").
 */
// The two marks the mirror can draw. Stroke only, so the line inherits its
// colour from the band and no platform emoji decides how a plan row looks.
// ONE MARK PER FAMILY, and the family is the plan's own key — a tablet is not
// water and a dog's food is not water (user report 2026-12-12: the Electrolyte
// Tabs and the Pet Food rows both wore the water drop because every row with a
// `hydKey` was drawn with it).
var PLAN_MIRROR_GLYPHS = {
  meal: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 11h16"></path><path d="M6 11a6 6 0 0 0 12 0"></path><path d="M5 20h14"></path></svg>',
  water: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5c3.2 3.6 5 6.4 5 8.9a5 5 0 0 1-10 0c0-2.5 1.8-5.3 5-8.9z"></path></svg>',
  // A tablet: a capsule split by its seam.
  tab: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="8" width="18" height="8" rx="4"></rect><path d="M12 8v8"></path></svg>',
  // A paw: the animals' rows, so a dog's food never reads as the walker's water.
  pet: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="7" cy="8" r="1.6"></circle><circle cx="12" cy="6" r="1.6"></circle><circle cx="17" cy="8" r="1.6"></circle><path d="M8 15a4 4 0 0 1 8 0c0 3-2 5-4 5s-4-2-4-5z"></path></svg>'
};

/**
 * A meal's own mark, from the library the planner reads.
 *
 * A plan row written before the icon travelled with it (or a mirror entry
 * derived without the row's own glyph) states only the meal's NAME, so the
 * mirror drew every meal with the same bowl. The meal library is the owner of
 * each meal's emoji, so read it by the name the row states — English or
 * Spanish — instead of inventing a second mark here.
 */
function _planMealIconFromLibrary(name) {
  var nm = String(name || '').trim();
  if (!nm) return '';
  var lib = [];
  try {
    var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
    if (M && typeof M.listLibrary === 'function') lib = M.listLibrary() || [];
  } catch (_) { lib = []; }
  var want = _normGearName(nm);
  if (!want) return '';
  for (var i = 0; i < lib.length; i++) {
    var m = lib[i] || {};
    var ico = String(m.icon || m.emoji || '').trim();
    if (!ico) continue;
    var names = [m.name, m.en && m.en.name, m.es && m.es.name];
    for (var j = 0; j < names.length; j++) {
      if (names[j] && _normGearName(names[j]) === want) return ico;
    }
  }
  return '';
}

/** The mark a plan row wears, from the plan's own family key. */
function _planMirrorGlyph(hydKey) {
  var k = String(hydKey || '');
  if (k === 'electrolytes' || k === 'tabs') return PLAN_MIRROR_GLYPHS.tab;
  if (k === 'petFood' || k === 'petWater') return PLAN_MIRROR_GLYPHS.pet;
  if (k === 'water' || k === 'cookWater') return PLAN_MIRROR_GLYPHS.water;
  return PLAN_MIRROR_GLYPHS.meal;
}

function _planShareLineHtml(kind, entry) {
  var isCook = kind === 'cook';
  var label = isCook
    ? _gprT('widget.gearpack.cookShareLine', 'Cooking & soaking water')
    : _gprT('widget.gearpack.petShareLine', 'Pet water');
  var tip = isCook
    ? _gprT('widget.gearpack.cookShareTip', 'Part of Water Carry — the plan carries this water for the meals, so there is nothing to pack separately')
    : _gprT('widget.gearpack.petShareTip', 'Part of Water Carry — the plan carries this water for the animals, so there is nothing to pack separately');
  var grams = Math.max(0, Number(entry && entry.grams) || 0);
  var litres = grams / 1000;
  var amount = litres > 0 ? (litres.toFixed(2) + ' L') : '';
  var shareAriaText = label + (amount ? ' ' + amount : '') + ' — ' + tip;
  // A NOTE inside the mirror, not a checklist row: no `gp-item` classes, so no
  // tick, no pack action and no counting anywhere (user request 2026-12-12).
  return '<div class="gp-plan-mirror-share" data-gp-plan-share="' + _esc(kind)
    + '" role="note" title="' + _esc(tip)
    + '" aria-label="' + _esc(shareAriaText) + '">'
    + '<span class="gp-plan-mirror-row-ico" aria-hidden="true">' + PLAN_MIRROR_GLYPHS.water + '</span>'
    + '<span class="gp-plan-mirror-row-body">'
      + '<span class="gp-plan-mirror-row-name">' + _esc(label) + '</span>'
      + '<span class="gp-plan-mirror-row-note">' + _esc(_gprT('widget.gearpack.partOfWaterCarry', 'Part of Water Carry')) + '</span>'
    + '</span>'
    + (amount ? '<span class="gp-plan-mirror-row-wt">' + _esc(amount) + '</span>' : '')
    + '</div>';
}

function _planRowGather(g) {
  if (!g) return null;
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (bridge && typeof bridge.planRowGather === 'function') {
      var gv = bridge.planRowGather(g._name || g.name || g.item);
      if (gv && gv.g) return { g: String(gv.g), u: String(gv.u || 'L') };
    }
  } catch (_) { /* no bridge → no gather */ }
  return null;
}

/**
 * The COUNT a derived row states in its own name (`Electrolyte Tabs x2`), or 0.
 *
 * A derived row's amount IS its name — the planner rewrites both together — so
 * the count is readable without a second field, and the rows that state a
 * MEASURE rather than a count (Water Carry 1.0L, Pet Food 0.13kg) answer 0: a
 * litre is not a serving, and a stepper labelled "one more" over it would be a
 * control with no honest step.
 */
function _derivedRowQty(g) {
  if (!g || !g._derivedHydration) return 0;
  var m = /\s+x\s*(\d+)\s*$/i.exec(String(g._name || g.name || g.item || ''));
  var n = m ? Math.round(Number(m[1]) || 0) : 0;
  return n > 0 ? n : 0;
}

/**
 * The BASE of a plan row's name — the row without the amount it states.
 *
 * A derived row carries its amount in the NAME (`Water Carry 2.8L`,
 * `Electrolyte Tabs x2`), so two spellings of one base are two answers to one
 * question. That is how every water change used to leave a second row on the
 * checklist (user report), and why the plan band has to compare bases rather
 * than names.
 */
function _planNameBase(name) {
  var n = String(name || '').trim();
  if (!n) return '';
  n = n.replace(/\s+x\s*\d+$/i, '')
    .replace(/\s+\d+(?:\.\d+)?(?:L|kg)$/i, '')
    .trim();
  return _normGearName(n);
}

function _planRowsEditableElsewhere() {
  try {
    if (typeof window === 'undefined') return false;
    if (typeof window.globalIsPluginEnabled !== 'function') return false;
    return !!window.globalIsPluginEnabled('hydrationNutrition');
  } catch (_) { return false; }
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

  function _summaryItemVisual(item, catKey, name) {
    // The canonical resolver (GearPackCore._itemVisual) owns this order now;
    // this is its `gop-c-img` class, so the optimizer's stylesheet keeps
    // sizing the image without a second copy of the rule.
    //
    // A PLAN-DERIVED row has no closet entry, so its own icon is either absent
    // or the category's — which made water, electrolyte tabs and three meals all
    // answer the kitchen's 🍳 (user report: "some of the emojis are missing and
    // it is showing generic emojis"). The row NAMES its subject, so read it
    // before falling back to the category.
    var nm = String(name || (item && (item.name || item.item)) || '');
    var own = (item && (item.icon || item.emoji)) || '';
    var catGlyph = '';
    try { catGlyph = _catIcon(catKey) || ''; } catch (_) { catGlyph = ''; }
    if (!own || own === catGlyph) {
      if (/water|fluid|bottle/i.test(nm)) return '<span class="gop-c-img" aria-hidden="true">\uD83D\uDCA7</span>';
      if (/electrolyte|salt|tab/i.test(nm)) return '<span class="gop-c-img" aria-hidden="true">\uD83E\uDDC2</span>';
      // PLAN MEALS all fell through to the kitchen's 🍳 (user report: "some of
      // the emojis are missing and it is showing generic emojis" — three
      // different meals, one wok). A meal's NAME says what it is, so read it:
      // breakfast-shaped, snack-shaped, then cooked-dish-shaped, in that order
      // (overnight oats is breakfast before it is a bowl).
      if (/oat|porridge|pudding|granola|muesli|yogurt|cereal/i.test(nm)) return '<span class="gop-c-img" aria-hidden="true">\uD83E\uDD63</span>';
      if (/bar\b|snack|jerky|nut|trail mix|chocolate|biscuit|cookie/i.test(nm)) return '<span class="gop-c-img" aria-hidden="true">\uD83C\uDF6B</span>';
      if (/meal|dinner|lunch|breakfast|rice|pasta|noodle|soup|stew|curry/i.test(nm)) return '<span class="gop-c-img" aria-hidden="true">\uD83C\uDF72</span>';
      if (catKey === 'Food') return '<span class="gop-c-img" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 3v6a2 2 0 0 0 4 0V3"></path><path d="M10 9v12"></path><path d="M17 3v18"></path><path d="M17 3c1.6 2 1.6 5 0 7"></path></svg></span>';
    }
    return _itemVisual(item, catKey, { cls: 'gop-c-img' });
  }

  // ── The plan's rows are THEIR OWN summary section, LAST ─────────────────
  //
  // The Packed Items Summary filed every row by taxonomy, so one Hydration &
  // Nutrition plan read as Essentials (a meal), Companion (the pets' water and
  // food) and Cook & Hydration (Water Carry) — three unrelated categories, and
  // the section the checklist and the dead-weight review both give those rows
  // had no home here (user request 2026-11-23: "hydratation and nutrition
  // elements should be in its own sections at the bottom (under others
  // section)").
  //
  // The bucket is SYNTHETIC: a row keeps its real `cat`, so the thumbnail and the
  // subcategory caption still describe the item itself; only the grouping (and
  // its label, glyph and colour) is the plan's.
  var PLAN_SUMMARY_CAT = GEAR_PACK_PLAN_SECTION;
  function _summaryCatIsPlan(ck) { return ck === PLAN_SUMMARY_CAT; }
  function _summaryCatLabel(ck) {
    return _summaryCatIsPlan(ck)
      ? _tR(GEAR_PACK_PLAN_SECTION_LABEL_KEY, GEAR_PACK_PLAN_SECTION_LABEL)
      : _catLabel(ck);
  }
  function _summaryCatIcon(ck) {
    return _summaryCatIsPlan(ck) ? PLAN_BADGE_SVG : _catIcon(ck);
  }
  function _summaryCatColor(ck) {
    return _summaryCatIsPlan(ck) ? '#38bdf8' : _catColor(ck);
  }
  /** The bucket a summary row belongs to. The pack's owner answers what the plan
   *  wrote (`_isPlanOwnedRow` → `gearPackChecklistProgress.isPlanRow`), and a
   *  derived row carries its own flag, so no second opinion is grown here. */
  function _summaryCatFor(it) {
    if (!it) return _catOfItem(it);
    try { if (gearPackIsPlanSectionRow(it)) return PLAN_SUMMARY_CAT; } catch (_) { /* the row is the user's */ }
    return _catOfItem(it);
  }

  function _packSummaryModel(filtered, packed) {
    /* THE SUMMARY LISTS ROWS, NOT LIST ENTRIES.
     *
     * A caller's `filtered` is what THAT surface happens to hold — the closet, the
     * trip, the ghosts — and the plan's own rows are none of those: the engine
     * re-derives Water Carry, Electrolyte Tabs, Pet Water and Pet Food on every
     * render and the checklist draws them as EXTRA rows. The summary was built
     * from the caller's list alone, so the plan section it had just been given
     * listed the plan's meal (a real checklist row) and NOTHING else — "1 item"
     * over a pack carrying three litres of water (user report 2026-11-23:
     * "missing the water and pet elements").
     *
     * The pack publishes the rows it drew that are packed and absent from a
     * caller's list (`gearPackPackedExtraRows`, GearPackCore) — ask it here, at the
     * ONE seam every summary host goes through, rather than teaching each caller
     * a second way to build a pack. It dedupes by normalized name, so a host that
     * already holds the rows adds nothing.
     */
    var rowsIn = Array.isArray(filtered) ? filtered : [];
    try {
      var g = (typeof window !== 'undefined') ? window
        : ((typeof globalThis !== 'undefined') ? globalThis : null);
      if (g && typeof g.gearPackPackedExtraRows === 'function') {
        var published = g.gearPackPackedExtraRows(rowsIn);
        if (published && published.length) rowsIn = rowsIn.concat(published);
      }
    } catch (_) { /* the caller's list is already the answer */ }
    filtered = rowsIn;
    var wornState = _getWornState();
    var wo = _getWeightOverrides();
    var packedKeys = _packedKeySet(packed);
    /* THE DEAD-WEIGHT FLAGS, read through the SAME normalisation the summary
       rows are keyed on. `td_gear_used_state` is the pack's used/unused map
       (GearPackCore's single owner), and its keys are whatever the row was
       called when it was toggled \u2014 an emoji suffix or a case variant would
       miss a raw `used[name]` lookup, which is exactly the bug the Trip
       Summary's card documents at its own `isUnused` seam. So the map is
       re-keyed through `_normGearName` once here, and both the total and the
       per-row flag below ask that one map.

       The semantics are the pack's, not this modal's: an entry that is
       STRICTLY `false` is dead weight, `true` is used, and an item with NO
       entry has simply not been decided \u2014 it is not dead weight, it is
       unjudged, and counting it would report the whole pack as dead the first
       time a reader opened this dialog. */
    var usedState = _getUsedState() || {};
    var usedByKey = {};
    for (var uk in usedState) {
      if (Object.prototype.hasOwnProperty.call(usedState, uk)) usedByKey[_normGearName(uk)] = usedState[uk];
    }
    var byCat = {};
    var packedWt = 0, wornWt = 0, consWt = 0, count = 0;
    var unusedWt = 0, unusedCount = 0, flaggedCount = 0;
    /* THE WATER BREAKDOWN IS A LINE UNDER WATER CARRY HERE TOO (user report
       2026-12-10: the summary listed "Cook & soak water 1.8L" and "Pet Water
       0.8L" as two rows of their own while the checklist drew the same plan as
       ONE Water Carry row with two lines under it). One bag holds the person's
       water, the meals' water and the animals' bottles, so the two shares are a
       breakdown of the row that carries them — not items with a weight of their
       own beside it, which is how the summary counted 2.6 kg of a 3.0 kg carry.

       The anchor is the WATER row: without one packed there is nothing to state
       a breakdown under, and the two rows are listed as themselves (the shape
       every surface had before). `hydWinner` also settles WHICH spelling of a
       plan row is the plan's: a derived row bakes its amount into its name, so a
       stale "Water Carry 2.6L" from an earlier step can sit beside the current
       "Water Carry 3.0L", and the summary would have listed both. The LAST
       spelling wins — the same rule `gearPackCollapsePlanSpellings` applies to
       the trip's own list. */
    var HYDR_FAMILY = { water: true, cookWater: true, petWater: true };
    var _hydKeyOf = function (nm) {
      try { return gearPackHydrationKeyForName(nm) || ''; } catch (_) { return ''; }
    };
    var hydWinner = {};
    for (var hi = 0; hi < filtered.length; hi++) {
      var hit = filtered[hi];
      var hnm = hit && (hit._name || hit.name || hit.item);
      if (!hnm) continue;
      var hk0 = _hydKeyOf(hnm);
      if (HYDR_FAMILY[hk0]) hydWinner[hk0] = hnm;
    }
    // Fold only when the carrier is actually in this pack.
    var waterAnchor = hydWinner.water && _packedKeyHas(packedKeys, hydWinner.water) ? hydWinner.water : '';
    var waterEntry = null;
    var waterShares = [];
    for (var i = 0; i < filtered.length; i++) {
      var it = filtered[i];
      var name = it && (it._name || it.name || it.item);
      if (!it || !name || !_packedKeyHas(packedKeys, name)) continue;
      var hydKey = _hydKeyOf(name);
      // A second spelling of a family already stated is the same row under an
      // old amount — never a second row beside it.
      if (HYDR_FAMILY[hydKey] && hydWinner[hydKey] && hydWinner[hydKey] !== name) continue;
      if (waterAnchor && (hydKey === 'cookWater' || hydKey === 'petWater')) {
        waterShares.push({ kind: hydKey === 'cookWater' ? 'cook' : 'pet', grams: gearRowWeight(it) });
        continue;
      }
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
      /* The flag is read from the map built above, on the normalised name. A row
         the reader never decided carries no entry at all, so it is neither used
         nor unused \u2014 see the comment at the map. */
      var usedFlag = usedByKey[_normGearName(name)];
      var isUnused = usedFlag === false;
      if (usedFlag === true || isUnused) flaggedCount++;
      if (isUnused) { unusedWt += wt; unusedCount++; }
      var cat = _catOfItem(it);
      // The row's REAL category is kept on the row (`cat`) for its visual and
      // caption; the plan's rows are BUCKETED together so the summary paints
      // them once, at the bottom.
      var bucket = _summaryCatFor(it);
      if (!byCat[bucket]) byCat[bucket] = [];
      var entry = { item: it, name: name, wt: wt, role: role, cat: cat, unused: isUnused };
      byCat[bucket].push(entry);
      if (waterAnchor && hydKey === 'water') waterEntry = entry;
    }
    // THE PLAN'S OWN MIRROR STATES A SHARE EVEN WHEN NO ROW DOES (user request
    // 2026-12-11: "here we are missing the water carry -> pet water so we
    // match"). The pets' water is no longer a checklist row — its litres ride in
    // the Water Carry — so folding shares from ROWS alone left the summary
    // without the line the checklist draws under the same carry. The mirror
    // (`td_gear_plan_rows`, the plan's own statement of what it carries) is
    // where a share lives once its row is gone; a share a row already supplied
    // is never counted twice.
    if (waterEntry) {
      var shareKinds = {};
      for (var sk = 0; sk < waterShares.length; sk++) shareKinds[waterShares[sk].kind] = true;
      var planMirror = [];
      try { planMirror = gearPackPlanMirrorRows() || []; } catch (_) { planMirror = []; }
      for (var mi = 0; mi < planMirror.length; mi++) {
        var mRow = planMirror[mi] || {};
        var mKey = _hydKeyOf(mRow.name);
        if (mKey !== 'cookWater' && mKey !== 'petWater') continue;
        var mKind = mKey === 'cookWater' ? 'cook' : 'pet';
        if (shareKinds[mKind]) continue;
        var mGrams = Math.max(0, Number(mRow.grams) || 0);
        if (!(mGrams > 0)) continue;
        shareKinds[mKind] = true;
        waterShares.push({ kind: mKind, grams: mGrams });
      }
    }
    // Attach the breakdown to the row that carries it, in the checklist's own
    // order (the meals' water, then the animals'). The weights above already
    // count them: they are the water the carry row states.
    if (waterEntry && waterShares.length) {
      waterEntry.shares = waterShares.sort(function (a, b) {
        return (a.kind === 'cook' ? 0 : 1) - (b.kind === 'cook' ? 0 : 1);
      });
    }
    /* The rows inside each category are ordered the way the CHECKLIST paints
       them — by canonical subcategory, in the taxonomy's `subs` order. This
       model used to keep the order the pack happened to be walked in, so the
       summary listed a category's rows in closet order while the checklist one
       tab over listed the same rows grouped by subcategory: two orders for one
       bag (user report: the order of the categories and subcategories should be
       the same). The rank is Core's, beside the bucketing it mirrors; the sort
       is STABLE, so rows inside one subcategory keep the pack's own order. */
    for (var ck in byCat) {
      if (!Object.prototype.hasOwnProperty.call(byCat, ck)) continue;
      // …AND THE PLAN'S OWN SECTION keeps the CHECKLIST's plan order (user
      // request 2026-11-23: "respect the order shown in the gear checklist"):
      // the plan's meals first, then the hydration families in the engine's row
      // order. Sorted by subcategory alone the pets' water led the people's.
      var _planBucket = ck === PLAN_SUMMARY_CAT;
      byCat[ck].sort(function (a, b) {
        if (_planBucket) {
          var oa = gearPackPlanSectionOrder(a.item);
          var ob = gearPackPlanSectionOrder(b.item);
          if (oa !== ob) return oa - ob;
        }
        return _checklistSubRank(a.item) - _checklistSubRank(b.item);
      });
    }
    return {
      byCat: byCat, packedWt: packedWt, wornWt: wornWt, consWt: consWt, count: count,
      unusedWt: unusedWt, unusedCount: unusedCount, flaggedCount: flaggedCount
    };
  }

  /** The plan's water breakdown in the summary — the LINE shape, not a row.
   *
   * Same facts as the checklist's line under Water Carry (`_planShareLineHtml`),
   * because the two surfaces describe one bag: the family glyph, what the line
   * is, that it is part of the carry above it, and how much of it the bag holds.
   * It carries NO role badge and NO weight of its own — the water it accounts
   * for is already inside the carry row above, and a second weight beside it was
   * how the summary counted 2.6 kg of a 3.0 kg carry (user report 2026-12-10:
   * "the former should have 1 packed row with the water carry and then 2 more
   * lines with the cooking water and the pet water"). */
  function _packSummaryShareLinesHtml(shares) {
    var base = _esc(_tR('widget.gearpack.partOfWaterCarry', 'Part of Water Carry'));
    var html = '';
    for (var i = 0; i < shares.length; i++) {
      var s = shares[i] || {};
      var isCook = s.kind === 'cook';
      var label = isCook
        ? _tR('widget.gearpack.cookShareLine', 'Cooking & soaking water')
        : _tR('widget.gearpack.petShareLine', 'Pet water');
      var tip = isCook
        ? _tR('widget.gearpack.cookShareTip', 'Part of Water Carry — the plan carries this water for the meals, so there is nothing to pack separately')
        : _tR('widget.gearpack.petShareTip', 'Part of Water Carry — the plan carries this water for the animals, so there is nothing to pack separately');
      var grams = Math.max(0, Number(s.grams) || 0);
      var amount = grams > 0 ? (grams / 1000).toFixed(2) + ' L' : '';
      var shareAriaText = label + (amount ? ' ' + amount : '') + ' — ' + tip;
      html += '<div class="summary-item-row summary-item-share" role="note" title="' + _esc(tip)
        + '" aria-label="' + _esc(shareAriaText) + '">'
        + '<div class="sum-item-left"><span class="summary-item-visual" aria-hidden="true">' + _esc(_derivedHydrationGlyph(isCook ? 'cookWater' : 'petWater')) + '</span>'
        + '<div><span class="summary-item-name">' + _esc(label) + '</span> <span class="summary-item-meta">(' + base + ')</span></div></div>'
        + (amount ? '<span class="summary-item-share-amt">' + _esc(amount) + '</span>' : '')
        + '</div>';
    }
    return html;
  }

  function _packSummarySectionsHtml(model) {
    var order = _catOrder();
    var cats = Object.keys(model.byCat).sort(function (a, b) {
      // The plan's section is the LAST one, under every gear category (including
      // Other), whatever the taxonomy ranks.
      var ap = _summaryCatIsPlan(a) ? 1 : 0;
      var bp = _summaryCatIsPlan(b) ? 1 : 0;
      if (ap !== bp) return ap - bp;
      return (order[a] != null ? order[a] : 99) - (order[b] != null ? order[b] : 99);
    });
    var html = '';
    for (var c = 0; c < cats.length; c++) {
      var ck = cats[c];
      var list = model.byCat[ck];
      html += '<div class="summary-cat-section">' +
        '<div class="summary-cat-head"><span>' + _summaryCatIcon(ck) + ' ' + _esc(_summaryCatLabel(ck)) + '</span>' +
        '<span style="font-size:10px; color:var(--text-secondary,#94a3b8); font-family:var(--font-mono, monospace);">' + list.length + ' ' + _esc(_tR(list.length === 1 ? 'panel.gearOptimizer.item' : 'panel.gearOptimizer.items', list.length === 1 ? 'item' : 'items')) + '</span></div>' +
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
        // inline copy of the same values. A row that carried its own inline
        // `color:#fff` was correct on the dark modal and untouchable by the app's
        // `@media print` block, which re-themes these two classes for a white
        // sheet — one list, one vocabulary, whatever renders it.
        // The caption is OPTIONAL: a plan-derived row carries no subcategory, so
        // the empty parentheses rendered as "()" beside a name with no second
        // fact to state (user report: "some of the emojis are missing" beside
        // `Water Filter ()`).
        var subCap = _subCaption(row.item);
        // HOW MANY of it the plan picked, stated here too: the summary is the
        // list the PDF prints and the reader checks off, so a row of two
        // servings that reads exactly like one is a list that hides half the
        // food (user request: "show the × n count in the pack summary and the
        // exported trip PDF too"). Same resolver as the checklist row.
        var rowQty = _isPlanOwnedRow(row.item) ? _planRowQty(row.item) : 0;
        var rowQtyHtml = rowQty > 1
          ? ' <span style="display:inline-flex;align-items:center;margin-left:4px;padding:0 5px;border-radius:6px;background:rgba(148,163,184,0.16);color:var(--text-secondary,#94a3b8);font:800 10px/1.7 Sora,Inter,sans-serif;font-variant-numeric:tabular-nums;" aria-label="' + _esc(_tR('widget.gearpack.qtyChipAria', '{n} servings').replace('{n}', String(rowQty))) + '">&times;&nbsp;' + rowQty + '</span>'
          : '';
        html += '<div class="summary-item-row"><div class="sum-item-left">' +
          '<span class="summary-item-visual" aria-hidden="true">' + _summaryItemVisual(row.item, row.cat, row.name) + '</span>' +
          '<div><span class="summary-item-name">' + _esc(row.name) + '</span> ' + rowQtyHtml +
          (subCap ? '<span class="summary-item-meta">(' + _esc(_subDisplayLabel(subCap)) + ')</span>' : '') + (rowBadges.html ? ' ' + rowBadges.html : '') + '</div></div>' +
          '<div style="display:flex; align-items:center; gap:8px;">' +
          '<span class="sum-role-badge role-' + row.role + '">' + _esc(_roleLabel(row.role)) + '</span>' +
          /* THE ROW'S OWN VERDICT, beside its class. A dead-weight TOTAL with no
             way to see WHICH rows it counts is a number the reader has to go
             elsewhere to explain \u2014 and the elsewhere is a different tab. The
             chip reuses `role-unused` on the badge the row already has, so the
             two read as one column (`carried` \u00b7 `Unused`) rather than as a
             second design. Only flagged rows carry it: an undecided row shows
             nothing, because it is not dead weight. */
          (row.unused
            ? '<span class="sum-role-badge role-unused">' + _esc(_tR('widget.gearpack.modal.deadweight.unused', 'Unused')) + '</span>'
            : '') +
          '<span style="font-family:var(--font-mono, monospace); font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8); min-width:45px; text-align:right;">' + _esc(_fmtWt(row.wt)) + '</span></div></div>';
        // The water's breakdown, directly under the row that carries it.
        if (row.shares && row.shares.length) html += _packSummaryShareLinesHtml(row.shares);
      }
      html += '</div></div>';
    }
    return html + _packSummaryDistributionHtml(model, cats);
  }

  /* The CATEGORY DISTRIBUTION, as one more section of the list it summarises.
   *
   * It was a separate widget in its own dock beside the scroll body: its own
   * card, its own head, its own collapse switch, its own model read. Four costs,
   * all of them paid twice: the card and the sections it sat next to described
   * the same pack, the dock was a sibling of the body so the distribution could
   * not be part of the thing it distributes, and the card's percentages came
   * from `gearRowWeight` while the sections above them came from
   * `gearRowWeight` TOO — two computations of one figure that could only ever
   * agree by luck.
   *
   * Now: the same `model.byCat` the sections above were built from, so the
   * percentages are arithmetic over the numbers already on screen. Same
   * `.summary-cat-section` chrome as everything else in the body, at the bottom,
   * where a summary of a list belongs.
   */
  function _packSummaryDistributionHtml(model, cats) {
    var totalWt = (model.packedWt || 0) + (model.wornWt || 0) + (model.consWt || 0);
    if (!totalWt || !cats || !cats.length) return '';
    var segs = '';
    var rows = '';
    var shown = 0;
    for (var i = 0; i < cats.length; i++) {
      var ck = cats[i];
      var list = (model.byCat && model.byCat[ck]) || [];
      if (!list.length) continue;
      var catWt = 0;
      for (var r = 0; r < list.length; r++) catWt += Number(list[r].wt) || 0;
      if (catWt <= 0) continue;
      var pct = Math.round((catWt / totalWt) * 100);
      var color = _summaryCatColor(ck);
      shown += list.length;
      segs += '<span class="summary-dist-seg" style="width:' + pct + '%;background:' + _esc(color) + ';"></span>';
      rows += '<div class="summary-dist-row" data-gp-dist-cat="' + _esc(ck) + '">' +
        '<span class="summary-dist-name"><span class="summary-dist-dot" style="background:' + _esc(color) + ';"></span>'
        + _summaryCatIcon(ck) + ' ' + _esc(_summaryCatLabel(ck)) + '</span>' +
        '<span class="summary-dist-count">' + list.length + '</span>' +
        '<span class="summary-dist-wt">' + _esc(_fmtWt(catWt)) + '</span>' +
        '<span class="summary-dist-pct">' + pct + '%</span>' +
        '</div>';
    }
    if (!rows) return '';
    return '<div class="summary-cat-section summary-cat-dist">' +
      '<div class="summary-cat-head">' +
        '<span>&#128202; ' + _esc(_tR('widget.gearPack.summary.distributionTitle', 'Category Distribution')) + '</span>' +
        '<span class="summary-dist-total">' + shown + ' ' + _esc(_tR('panel.gearOptimizer.items', 'items')) + '</span>' +
      '</div>' +
      '<div class="summary-cat-items">' +
        '<div class="summary-dist-bar" aria-hidden="true">' + segs + '</div>' +
        rows +
      '</div></div>';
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
        var _q = _isPlanOwnedRow(list[r].item) ? _planRowQty(list[r].item) : 0;
        lines.push('[x] ' + list[r].name + (_q > 1 ? ' x' + _q : '') +
          ' (' + _roleLabel(list[r].role) + ', ' + _fmtWt(list[r].wt) + ')');
      }
    }
    var total = (m.packedWt || 0) + (m.wornWt || 0) + (m.consWt || 0);
    lines.push('');
    lines.push('Total: ' + _fmtWt(total));
    return lines.join('\n');
  }

  // Wire the shared summary's Export action inside `root`. Bound by delegated
  // click on the modal itself, so a surface that re-renders its markup (or
  // teleports the overlay to <body>) never needs re-binding. `gear` supplies the
  // rows to export: the caller passes the SAME list it handed
  // `_buildPackSummaryModalHtml`, so the document cannot describe a pack the
  // modal didn't.
  function _wirePackSummaryActions(root, opts) {
    if (!root || typeof root.addEventListener !== 'function') return;
    opts = opts || {};
    root.addEventListener('click', function (e) {
      var t = e && e.target;
      if (!t || typeof t.closest !== 'function') return;
      if (!t.closest('[data-gp-summary-pdf]')) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      var gear = typeof opts.gear === 'function' ? opts.gear() : opts.gear;
      if (!Array.isArray(gear)) gear = [];
      // The summary modal orders each category's rows by canonical subcategory
      // rank (Core's `_checklistSubRank`); the PDF groups by category but used
      // to keep the pack-walk order, so the two disagreed. Re-order here so the
      // export matches what the summary showed (user report: PDF not in summary order).
      try {
        var _byCat2 = {};
        var _catOrder2 = [];
        for (var _gi2 = 0; _gi2 < gear.length; _gi2++) {
          var _gIt2 = gear[_gi2];
          if (!_gIt2) continue;
          var _gCat2 = _catOfItem(_gIt2) || 'Other';
          if (!_byCat2[_gCat2]) { _byCat2[_gCat2] = _catOrder2.length; _catOrder2.push(_gCat2); }
        }
        // Stable in-place sort: category first-appearance order, then subcategory rank.
        gear.sort(function (a, b) {
          if (!a || !b) return 0;
          var ca = _catOfItem(a) || 'Other';
          var cb = _catOfItem(b) || 'Other';
          var ia = Object.prototype.hasOwnProperty.call(_byCat2, ca) ? _byCat2[ca] : 9999;
          var ib = Object.prototype.hasOwnProperty.call(_byCat2, cb) ? _byCat2[cb] : 9999;
          if (ia !== ib) return ia - ib;
          return _checklistSubRank(a) - _checklistSubRank(b);
        });
      } catch (_) { /* keep original order on failure */ }
      // The DOCUMENT is PrintExport's (`buildGearPageHtml`/`openGearPdf`) — the
      // same renderer the gear pack panel's export and the composed trip pack use —
      // reached through its bridge so this module imports neither the builder nor
      // the Load Map. `loadMap: true` asks the map for its own payload (its
      // renderer, its stylesheet) and an empty pack adds no page at all.
      // WHICH ROWS ARE DEAD WEIGHT, resolved HERE because this module is the one
      // that owns the pack's used-state read (`_getUsedState` through Core's
      // seam). The document is PrintExport's and knows neither the store nor the
      // rule, so it is handed the verdict rather than reading a key it does not
      // own (user report: "the export PDF seems to be missing the dead weight
      // section"). Strictly `false` is unused, exactly as the summary counts it.
      var deadNames = [];
      try {
        var dwUsed = _getUsedState() || {};
        for (var dwI = 0; dwI < gear.length; dwI++) {
          var dwRow = gear[dwI];
          if (!dwRow) continue;
          var dwName = dwRow.name || (dwRow.item && dwRow.item.name) || dwRow._name || '';
          if (!dwName) continue;
          if (dwUsed[_normGearName(dwName)] === false) deadNames.push(dwName);
        }
      } catch (_) { deadNames = []; }
      var opened = false;
      try {
        if (typeof window !== 'undefined' && window.PrintExport && typeof window.PrintExport.openGearPdf === 'function') {
          opened = window.PrintExport.openGearPdf(gear, {
            loadMap: true,
            deadWeight: { names: deadNames }
          });
        }
      } catch (_) { /* an export that cannot open must not take the modal down with it */ }
      if (!opened && typeof window !== 'undefined' && typeof window.print === 'function') {
        try { window.print(); } catch (_) {}
      }
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        try { window.globalShowToast(_tR('widget.gearpack.pdfHint', '🖨️ Use the print dialog to save as PDF.'), 'info'); } catch (_) {}
      }
    });
  }

  // Canonical packed-items modal body. The Gear Checklist and Gear Weight
  // surfaces both call this one builder; the optimizer owns the same
  // `.pack-summary-modal` view for its simulator data, so there is no second
  // checklist summary design to keep in sync.
  /**
   * THE PLAN'S OWN BAND, inside the pack summary (user request 2026-12-12: "in
   * the summary, mention the hydration and nutrition group's data and
   * consumable weight").
   *
   * It is the SAME band the checklist draws (`_planSectionHtml`), built from the
   * trip's plan, so the summary cannot describe the plan a second way: the group
   * counts, the rows with their amounts and the one row's worth of weight.
   */
  function _packSummaryPlanHtml(planRows) {
    if (!planRows || !planRows.length) return '';
    var foodRows = '';
    var foodN = 0;
    var hydRows = '';
    var hydN = 0;
    var totalG = 0;
    for (var i = 0; i < planRows.length; i++) {
      var row = planRows[i] || {};
      var name = String(row.name || '').trim();
      if (!name) continue;
      var hydKey = '';
      try { hydKey = gearPackHydrationKeyForName(name) || ''; } catch (_) { hydKey = ''; }
      var grams = Math.max(0, Math.round(Number(row.grams) || 0));
      var entry = {
        name: name,
        icon: String(row.icon || ''),
        grams: grams,
        qty: Math.round(Number(row.qty) || 0),
        hydKey: hydKey,
        glyph: _planMirrorGlyph(hydKey)
      };
      totalG += grams;
      if (hydKey) { hydRows += _planMirrorRowHtml(entry); hydN++; }
      else { foodRows += _planMirrorRowHtml(entry); foodN++; }
    }
    return _planSectionHtml(foodRows, foodN, _tR, hydRows, hydN, totalG);
  }

  function _buildPackSummaryModalHtml(filtered, packed, opts) {
    opts = opts || {};
    var model = _packSummaryModel(filtered || [], packed || {});
    // THE PLAN'S CONSUMABLES COUNT IN THIS SUMMARY TOO: its food and water are
    // carried weight that burns off, and they are read from the trip rather than
    // stored on the checklist (user request 2026-12-12).
    var planRows = [];
    try { planRows = gearPackPlanMirrorRows() || []; } catch (_) { planRows = []; }
    var planG = 0;
    for (var pri = 0; pri < planRows.length; pri++) {
      planG += Math.max(0, Math.round(Number(planRows[pri] && planRows[pri].grams) || 0));
    }
    var totalWt = model.packedWt + model.wornWt + model.consWt + planG;
    var title = opts.title || (globalThis.globalT ? globalThis.globalT('widget.gearpack.summary.title', 'Packed Items Summary') : 'Packed Items Summary');
    var closeAttr = opts.closeAttr || 'data-gp-summary-close';
    var strategy = opts.strategyLabel ? '<span class="summary-strategy-badge">' + _esc(opts.strategyLabel) + '</span>' : '';
    var metrics = '<div class="summary-metrics-ribbon">' +
      '<div class="summary-metric-box"><span class="sum-metric-lbl">🎒 ' + _esc(_tR('widget.gearpack.summary.inBag', 'In Bag')) + '</span><span class="sum-metric-val">' + _esc(_fmtWt(model.packedWt)) + '</span></div>' +
      '<div class="summary-metric-box"><span class="sum-metric-lbl">👕 ' + _esc(_tR('widget.gearpack.summary.worn', 'Worn')) + '</span><span class="sum-metric-val">' + _esc(_fmtWt(model.wornWt)) + '</span></div>' +
      '<div class="summary-metric-box"><span class="sum-metric-lbl">💧 ' + _esc(_tR('widget.gearpack.summary.consumed', 'Consumed')) + '</span><span class="sum-metric-val">' + _esc(_fmtWt(model.consWt + planG)) + '</span></div>' +
      /* THE DEAD WEIGHT IS PART OF WHAT THE PACK WEIGHED, so the ribbon states
         it \u2014 user request: "include the dead weight in the summary … add if the
         user has an item marked as USED or NOT USED".

         IT APPEARS ONLY ONCE THE READER HAS DECIDED SOMETHING
         (`flaggedCount > 0`), which is exactly what that request asks for and
         also what keeps the box honest: with no flags at all the dialog has no
         opinion about utilization, and a `Dead weight: 0 g` on every pack a
         reader opens reads as a finding rather than as an untouched default.
         Once a single row is marked, the box is a fact \u2014 including `None`,
         which is a real result: every flagged item earned its weight.

         It sits BEFORE the Total box on purpose. The print re-theme styles
         `.summary-metric-box:last-child` as the summary's accent, and Total is
         the figure that job belongs to \u2014 appended after it, this box would
         silently inherit it. */
      (model.flaggedCount > 0
        ? '<div class="summary-metric-box" title="' + _esc(_tR('widget.gearpack.modal.deadweight.scope', 'Only packed items can be marked as dead weight.')) + '">' +
            '<span class="sum-metric-lbl">⚖️ ' + _esc(_tR('widget.gearpack.summary.deadWeight', 'Dead weight')) + '</span>' +
            '<span class="sum-metric-val">' + _esc(model.unusedCount > 0 ? _fmtWt(model.unusedWt) : _tR('widget.gearpack.modal.deadweight.none', 'None')) + '</span>' +
          '</div>'
        : '') +
      '<div class="summary-metric-box" style="background:rgba(34,211,238,0.1); border-color:rgba(34,211,238,0.3);"><span class="sum-metric-lbl" style="color:var(--accent,#22d3ee);">⚖️ ' + _esc(_tR('widget.gearpack.summary.total', 'Total')) + '</span><span class="sum-metric-val" style="color:var(--accent,#22d3ee);">' + _esc(_fmtWt(totalWt)) + '</span></div>' +
      '</div>';
    var summaryPlanHtml = _packSummaryPlanHtml(planRows);
    var body = (model.count ? _packSummarySectionsHtml(model) : '') + summaryPlanHtml;
    if (!body) body = '<div class="summary-empty">' + _tR('widget.gearPack.loadmap.empty', 'Nothing packed yet — mark items in the checklist and this fills in.') + '</div>';
    // `embedded` = the summary is PAINTED INSIDE another surface (the gear
    // checklist's Summary stage). That surface already owns the title, the
    // strategy and the close control, so this header band would be a second
    // heading over the same view (user request: "hide this if we are showing it
    // in the gear checklist full panel"). The root also drops its dialog role:
    // nesting an `aria-modal` inside the checklist's own dialog would announce
    // two modals for one screen. Metrics, sections and distribution are intact.
    if (opts.embedded === true) {
      return '<div class="pack-summary-modal">' + metrics +
        '<div class="summary-modal-body">' + body + '</div></div>';
    }
    // The distribution is the LAST section of the body (see
    // `_packSummaryDistributionHtml`), so there is no dock here any more: it used
    // to be a sibling of the scroll body, a separately-mounted widget in its own
    // card — which meant it sat ABOVE the footer, outside the list it
    // distributed, and re-derived the percentages the sections beside it had
    // already computed.
    return '<div class="pack-summary-modal" role="dialog" aria-modal="true" aria-label="' + _esc(title) + '">' +
      '<div class="summary-modal-header"><div class="summary-modal-title"><span>🎒 ' + _esc(title) + '</span>' + strategy + '</div>' +
      '<button type="button" class="gop-mcp-close" ' + closeAttr + ' aria-label="' + _esc(_gprT('common.close', 'Close')) + '">✕</button></div>' +
      metrics + '<div class="summary-modal-body">' + body + '</div>' +
      // Footer actions. An export is NOT optional chrome here — a pack summary you
      // cannot take off the device is half a feature, and this modal is the one a
      // user opens mid-trail to read what they are carrying (user report: the
      // Active Trip summary offered only "Done").
      //
      // EXPORT PDF REPLACES the Copy Checklist control (user request), and it is
      // not the withdrawn print path returning: that one re-themed THIS dark modal
      // for paper and lost the placeholder rows on the way. The document is
      // PrintExport's own, rendered from the rows the caller handed this modal — so
      // the page states the pack the user is looking at, ghosts included, on paper
      // that was never the modal. It carries the Pack Load Map as a second page:
      // the list says WHAT is packed and the map says WHERE it goes. The Gear
      // Optimizer's own simulator summary keeps its separate Print / PDF, which
      // renders from its own rows.
      '<div class="summary-modal-footer"><div style="display:flex; gap:8px;">' +
        '<button type="button" class="gop-mcp-btn" data-gp-summary-pdf style="max-width:140px;" aria-label="' + _esc(_tR('widget.gearpack.exportPdfAria', 'Export this pack list as a PDF')) + '">📄 ' + _tR('widget.gearpack.exportPdf', 'Export PDF') + '</button>' +
      '</div>' +
      '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" ' + closeAttr + ' style="max-width:100px;">' + _tR('widget.gearpack.done', 'Done') + '</button></div></div>';
  }

  // ── The Category Distribution ────────────────────────────────────────────
  // It is a SECTION of the summary now (`_packSummaryDistributionHtml`, above):
  // part of the scroll body, in the same chrome as the sections it summarises,
  // built from the same model. There is no dock to mount a widget into and no
  // mount seam to keep idempotent, because there is nothing second about it any
  // more — which is also why `_mountSummaryCategoryCard` /
  // `_unmountSummaryCategoryCard` are gone rather than left for a caller that
  // no longer exists.

  // Legacy body export retained for callers that only need the shared body;
  // checklist and weight surfaces use _buildPackSummaryModalHtml above.
  function _buildPackSummaryHtml(filtered, packed) {
    var model = _packSummaryModel(filtered || [], packed || {});
    // THE PLAN'S BAND IS PART OF EVERY SUMMARY BODY, including this lighter
    // refresh path (user request 2026-12-12: "in the summary, mention the
    // hydration and nutrition group's data and consumable weight").
    var refreshPlanRows = [];
    try { refreshPlanRows = gearPackPlanMirrorRows() || []; } catch (_) { refreshPlanRows = []; }
    var refreshBody = (model.count ? _packSummarySectionsHtml(model) : '') + _packSummaryPlanHtml(refreshPlanRows);
    if (!refreshBody) refreshBody = '<div class="summary-empty">' + _tR('widget.gearPack.loadmap.empty', 'Nothing packed yet — mark items in the checklist and this fills in.') + '</div>';
    return '<div class="summary-modal-body">' + refreshBody + '</div>';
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

  // A RUNNING trip adds the STATIC insulation layer for the stop, not for the
  // run: while moving the body makes its own heat, so the fleece exists only
  // for a rest break in the cold or an emergency. State that in the item
  // details whenever the trip's activity is running and the row is that layer.
  function _runStaticNoteHtml(item) {
    var act = 'any';
    try { act = _tripActivityKey ? _tripActivityKey() : 'any'; } catch (_) { act = 'any'; }
    if (act !== 'running') return '';
    var lyr = null;
    try { lyr = _layer(item || {}); } catch (_) { lyr = null; }
    if (!lyr || lyr.cls !== 'insulation') return '';
    return '<div class="gid-meta-row gid-meta-row--plain gp-run-stop-note"><span class="gid-meta-left">' +
      _giIco('alert') + ' ' + _esc(_gprT('widget.gearpack.runStaticNote',
        "Added only if you plan to stop for a while so you don't get cold, or as an emergency.")) +
      '</span></div>';
  }

  function _activityChipHtml(item) {
    var raw = item && (item.bestForActivity != null ? item.bestForActivity : (item.bestForActivities != null ? item.bestForActivities : item.activities));
    var arr = Array.isArray(raw) ? raw : (raw ? String(raw).split(',') : []);
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var v = String(arr[i] || '').trim().toLowerCase();
      if (v && out.indexOf(v) === -1) out.push(v);
    }
    if (!out.length || (out.length === 1 && out[0] === 'any')) {
      return '<span class="dh-act">🌟 ' + _esc(_gprT('widget.gearpack.activity.any', 'Any activity')) + '</span>';
    }
    var labels = {
      walk: '🚶 ' + _gprT('widget.gearpack.activity.walk', 'Walking'),
      hiking: '🏔️ ' + _gprT('widget.gearpack.activity.hiking', 'Hiking'),
      cycling: '🚴 ' + _gprT('widget.gearpack.activity.cycling', 'Cycling'),
      running: '🏃 ' + _gprT('widget.gearpack.activity.running', 'Running')
    };
    var parts = [];
    for (var j = 0; j < out.length; j++) {
      if (out[j] === 'any') continue;
      parts.push(labels[out[j]] || _esc(out[j]));
    }
    if (!parts.length) parts.push('🌟 ' + _esc(_gprT('widget.gearpack.activity.any', 'Any activity')));
    return '<span class="dh-act">' + parts.join(' · ') + '</span>';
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
      '<span class="dh-temp-lbl">' + _giIco('thermometer') + ' ' + lbl + '</span>';
  }

  /**
   * Quick-add result row → hidden item-details popover.
   * Same _detailPopover body as the pack rows so the QA row opens the
   * EXISTING details view — never a second markup source. Actions land the
   * candidate through the shared data-gp-qa-add / data-gp-qa-swap handlers
   * (unpacked parity with the row's ＋ Add / Swap controls); Full Details
   * reuses data-gp-detail-full.
   * @param {object} item closet candidate (name/category/weight/bestFor*)
   * @param {{name:string, cat:string, sub:string, wt:number, collision?:object, readOnly?:boolean}} opts
   *   `readOnly` drops the action row AND the Full Details button: the Dead
   *   Weight list hands this same builder its own packed rows, and a row that
   *   is ALREADY on the checklist cannot offer "+ Add to Pack" (user report:
   *   "clicking on an item shows the + add to pack button — we need to hide
   *   it. hide the full details buttons too"). Quick-add keeps both.
   * @returns {string} hidden `.gp-detail-pop` shell (revealed by a row click)
   */
  // Canonical SUBCATEGORY tint (user request 2026-11-25): a subcategory badge
  // borrows its category's hue and takes its own shade of it
  // (GearTaxonomy.subColor), the same shade the gear closet's group bands use.
  // The row caption AND its vertical strip paint that shade; `--gp-layer-color`
  // stays on the row for the derived / plan-added row borders, which follow the
  // LAYER role.
  function _subTint(catKey, sub, fallback) {
    var tx = (typeof window !== 'undefined') ? window.GearTaxonomy : null;
    try {
      if (tx && typeof tx.subColor === 'function') return tx.subColor(catKey, sub) || fallback;
    } catch (_) { /* bridge absent — keep the caller's colour */ }
    return fallback;
  }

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
    var mSubClr = _subTint(mCatKey, mSub, lyr && lyr.color);
    var readOnly = opts.readOnly === true;
    // The row's Counts-As: worn / carry / consumable — stated in its own detail
    // popover so the reader knows how the item counts toward the pack before
    // they open the full editor (user request: "item detail popover should show
    // the item type: worn / carry / consumable"). The same resolver the row
    // uses is asked here, so the popover and the row's toggle never disagree.
    var mCountsAs = _countsAs(mName, it);
    var mCountsAsPill = countsAsPill(mCountsAs);
    return '<div class="gp-detail-pop detail-hover gid-pop" hidden>' +
      _detailPopover({
        name: mName,
        badgeHtml: '',
        closeHtml: '<button type="button" class="dh-close gp-dp-close" data-gp-detail-close aria-label="' + ((typeof _gprT === 'function' && _gprT('widget.gearpack.closeDetails', 'Close details')) || ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.gearpack.closeDetails', 'Close details')) || 'Close details')) + '">' + _giIco('close') + '</button>',
        photoHtml: _popPhotoHtml(it, mCatKey),
        url: it.url,
        tagsHtml: gHasRealTags ? _tagChips(it, mSub) : '',
        tempHtml: _tempChipHtml(it),
        specHtml: _packSpecHtml(it, mName),
        metaHtml:
          '<div class="gid-tax">' +
            '<span class="gid-badge gid-badge-cat" style="color:' + _esc(mCatClr) + ';background:' + _hexA(mCatClr, 0.12) + ';border-color:' + _hexA(mCatClr, 0.35) + ';">' + mCatIco + ' ' + _esc(mCatLbl) + '</span>' +
            (mSub ? '<span class="gid-badge gid-badge-sub" style="color:' + _esc(mSubClr) + ';background:' + _hexA(mSubClr, 0.10) + ';border-color:' + _hexA(mSubClr, 0.30) + ';">' + _giIco('box') + ' ' + _esc(_subDisplayLabel(mSub)) + '</span>' : '') +
          '</div>' +
          // Counts-As pill — worn / carry / consumable — the same vocabulary the
          // pack row's toggle cycles through, asked from the same resolver so the
          // two cannot disagree about one item.
          '<div class="gid-tax">' +
            '<span class="gid-badge gid-badge-counts-as' + mCountsAsPill.cls + '">' + mCountsAsPill.label + '</span>' +
          '</div>' +
          '<div class="gid-meta-row"><span class="gid-meta-left">' + _activityChipHtml(it) + '</span>' +
            '<span class="gid-wt">' + wtStr + '</span>' +
          '</div>' +
          (it.brand ? '<div class="gid-meta-row gid-meta-row--plain"><span class="gid-meta-left">' + _giIco('tag') + ' ' + _esc(it.brand) + '</span></div>' : '') +
          // OWNED rows only, for the same reason as the pack-row popover: a
          // ghost IS a packed NOT-IN-CLOSET placeholder, so a row that says NOT
          // IN CLOSET would have contradicted itself one tap later — "NOT IN
          // CLOSET" on the row and "In your closet" inside its own details.
          // Quick-add rows keep the badge: their subject is a closet candidate
          // by construction.
          // A PLAN-DERIVED row (Water Carry / Electrolyte Tabs) has no closet
          // record either: the plan calculates it, so "In your closet" beside
          // "Calculated from your Hydration & Nutrition plan" contradicted
          // itself one line later — and it is the exact row the closet tagger
          // cannot tag.
          '<div class="gp-dp-foot">' + ((it._ghost || it._derivedHydration) ? '' : '<span class="gid-closet"><span class="gid-closet-ico" aria-hidden="true"></span> ' + _esc(_gprT('panel.gearOptimizer.inYourCloset', 'In your closet')) + '</span>') + '</div>',
        fullHtml: readOnly
          ? ''
          : '<button type="button" class="dh-detail-btn" data-gp-detail-full="' + _esc(mName) + '">' + _giIco('list') + ' ' + _esc(_gprT('panel.gearOptimizer.fullDetails', 'Full Details')) + '</button>',
        actionsHtml: readOnly
          ? ''
          : (hasCollision
            ? '<button type="button" class="swap gp-dpa gp-dpa-swap" data-gp-qa-swap="' + _esc(colName) + '" data-gp-qa-swap-new="' + _esc(mName) + '" data-gp-qa-cat="' + mCatAttr + '" data-gp-qa-wt="' + mWt + '" title="' + _esc(_gprT('widget.gearpack.swapOutTitle', 'Swap out {name} ({delta})').replace('{name}', colName).replace('{delta}', deltaLabel)) + '">' + _giIco('swap') + ' ' + _esc(_gprT('widget.gearpack.swap', 'Swap')) + '</button>'
            : '')
          + '<button type="button" class="add gp-dpa gp-dpa-add" data-gp-qa-add="' + _esc(mName) + '" data-gp-qa-cat="' + mCatAttr + '" data-gp-qa-wt="' + mWt + '" data-gp-qa-sub="' + mSubAttr + '">&#xFF0B; Add to Pack</button>'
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
   * @param {string} activeFilter
 *
 * "ALL CATEGORIES" IS THE SUM OF THE TABS BESIDE IT (user report 2026-12-13:
 * "all categories got the wrong badge counter number — I think it is taking into
 * account hydration and nutrition rows"). It was handed the list's total, which
 * added the H&N plan band (six mirror rows of the planner card): the strip then
 * read "All 25" over tabs that summed to 19, and the six rows behind the gap had
 * no pill to explain them since the band's own pill was removed (2026-12-12) —
 * they are the planner's plan, not a gear category. The band states its rows in
 * its own header; the strip counts gear.
 */

function _buildFilterBar(categorized, rowCounts, activeFilter) {
    activeFilter = activeFilter || 'all';
    var barOrder = _catOrder();
    var catNames = Object.keys(categorized || {}).sort(function (a, b) {
      var ak = _catKey(a);
      var bk = _catKey(b);
      return (barOrder[ak] != null ? barOrder[ak] : 99) - (barOrder[bk] != null ? barOrder[bk] : 99);
    });
    var countFor = function (cat) {
      if (rowCounts && Object.prototype.hasOwnProperty.call(rowCounts, cat)) return rowCounts[cat];
      return (categorized[cat] || []).length;
    };
    // The per-category counts FIRST, because the All tab is their sum: one
    // number, one collection — the tabs the reader can press.
    var totalCount = 0;
    var tabCounts = [];
    for (var t = 0; t < catNames.length; t++) {
      var tc = Number(countFor(catNames[t])) || 0;
      tabCounts.push(tc);
      totalCount += tc;
    }
    // "All Categories" is COPY, not a category key (user report 2026-11-27:
    // on a Spanish screen it was the only English word left in the strip — the
    // category tabs had already been translated around it).
    var tabsHtml = '<button type="button" class="cat-tab' + (activeFilter === 'all' ? ' active' : '') + '" data-gp-filter-cat="all">'
      + _esc(_tR('widget.gearpack.allCategories', 'All Categories'))
      + ' <span class="tab-count" id="countAll">' + totalCount + '</span></button>';
    for (var i = 0; i < catNames.length; i++) {
      var cn = catNames[i];
      var count = tabCounts[i];
      var icon = _catIcon(cn);
      var label = _catLabel(cn);
      var isActive = activeFilter === cn || activeFilter === _catKey(cn);
      tabsHtml += '<button type="button" class="cat-tab' + (isActive ? ' active' : '') + '" data-gp-filter-cat="' + _esc(cn) + '">' + icon + ' ' + _esc(label) + ' <span class="tab-count">' + count + '</span></button>';
    }
    // THE PLAN'S OWN PILL IS GONE (user request 2026-12-12: remove the
    // "Hydration & Nutrition Planner" filter tab). The band is a read-only
    // mirror of the planner card, not a category of the checklist, so a filter
    // that isolated it only hid gear from the reader.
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
  // THE TARGET IS THE SELECTED BACKPACK'S, not a constant (user request
  // 2026-11-25: "this should be based on the selected backpack, and not in a
  // hardcoded value"). Two facts the pack itself states, in order of authority:
  //   1. its COMFORT LOAD (`comfortWeightG`) — the maker's own figure for what
  //      this pack carries well;
  //   2. else its SIZE at 100 g of base weight per litre, the ratio the 4.5 kg
  //      ultralight figure has always implied (45 L → 4.5 kg), so a 30 L pack
  //      measures against 3.0 kg and a 60 L pack against 6.0 kg.
  // With no backpack packed there is no pack to derive from, and the canonical
  // ultralight constant is the honest fallback (it is the trip's target, not a
  // claim about a pack nobody selected).
  function _bpTargetG(bp) {
    var packG = Number(bp && bp.comfortWeightG);
    if (bp && bp.comfortWeightG != null && isFinite(packG) && packG > 0) return Math.round(packG);
    var capL = packCapacityL(bp);
    if (capL != null && capL > 0) return Math.round(capL * 100);
    var GLC = (typeof window !== 'undefined') ? window.GearLogicCore : null;
    return (GLC && GLC.UL_BASE_TARGET_GRAMS) || 4500;
  }

  // Advisory copy carries the target as `{target}`: the number comes from the
  // pack, so it cannot be baked into the dictionary string (the old strings
  // said "4.5 kg" in both locales and overrode the computed fallback).
  function _bpTargetText(key, fallback, targetKg) {
    var s = _tR(key, fallback);
    return String(s == null ? '' : s).split('{target}').join(String(targetKg));
  }

  function _baseWeightAdvice(items, packed, targetGIn) {
    var GLC = (typeof window !== 'undefined') ? window.GearLogicCore : null;
    // The caller passes the NUMBER it derived from the selected pack; a direct
    // reader (or an older call) still gets the no-pack fallback.
    var targetG = (typeof targetGIn === 'number' && targetGIn > 0) ? targetGIn : _bpTargetG(null);
    var targetKg = (targetG / 1000).toFixed(1);
    var list = [];
    var src = items || [];
    for (var i = 0; i < src.length; i++) {
      var it = src[i];
      if (!it) continue;
      // The row goes through WHOLE (name normalised onto the field the summary
      // reads). It used to be rebuilt here as a 5-field literal —
      // `{name, weight, weightType, isWorn, isConsumable}` — which silently
      // dropped `category`, `subcategory`, `layer` and `_layer`. Those four are
      // the ONLY evidence the pack's classifier has for a row that states no
      // `weightType`: a Clothing `Static` (insulation) item filed under
      // `Clothing 🧥>Static` reaches the summary with nothing but a name and is
      // therefore classified by name alone. That projection is the mechanical
      // reason this surface could not see a worn garment as worn.
      list.push(Object.assign({}, it, {
        name: it._name || it.name || it.item || ''
      }));
    }
    var s = (GLC && typeof GLC.computePackWeightSummary === 'function')
      ? GLC.computePackWeightSummary(list, packed || {}, { resolveCountsAs: _rowCountsAs })
      : { carryWt: 0, carryCount: 0, packedCount: 0 };
    var out = { chip: '', carryG: s.carryWt || 0, targetG: targetG, kind: 'none' };
    if (!s.packedCount) {
      out.kind = 'empty';
      out.chip = '<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#128161;</span>' +
        '<span>' + _esc(_bpTargetText('widget.gearPack.advisory.selectToCalculate',
          'Select items in the checklist to calculate your Base Pack Weight against the {target} kg target.', targetKg)) + '</span></div>';
      return out;
    }
    if (!s.carryWt) {
      // A ZERO has two causes and the card may not guess which one it is. Carry
      // rows packed but weighing nothing is NOT "only worn / consumable gear
      // packed" — that sentence was printed over a list of twelve packed carry
      // placeholders, which is exactly the case this branch separates (user
      // report: "but I did add carry elements").
      out.kind = 'noWeight';
      out.chip = s.carryCount > 0
        ? '<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#128161;</span>' +
          '<span><b>' + _esc(_tR('widget.gearPack.advisory.carryNoWeight',
            'Carry items packed, none with a weight yet.')) + '</b> ' +
          _esc(_bpTargetText('widget.gearPack.advisory.carryNoWeightHint',
            'Add a weight to the checked rows and your base weight appears against the {target} kg target.', targetKg)) + '</span></div>'
        : '<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#128161;</span>' +
          '<span><b>' + _esc(_tR('widget.gearPack.advisory.onlyWorn', 'Only worn / consumable gear packed.')) + '</b> ' +
          _esc(_bpTargetText('widget.gearPack.advisory.addCarry', 'Add carry items to evaluate base weight against the {target} kg target.', targetKg)) + '</span></div>';
      return out;
    }
    // NO OVER-TARGET SENTENCE (user request 2026-11-29: "hide this one, it is
    // not necessary"). The card's own caption already states the load and the
    // target as two numbers in one line ("Base Pack Weight 6.8 of 4.5 kg"), so a
    // chip saying that a bigger number is bigger repeated the caption — while
    // being the loudest thing in a dock whose subject is the checklist below it.
    // `kind` still reports the verdict, so nothing downstream has to re-measure.
    if (s.carryWt > targetG) out.kind = 'over';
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
  function _modeDeltaChip(delta, tripStarted) {
    if (!delta) return '';
    var _gm = '';
    try { _gm = String(_gearMode() || '').toLowerCase().trim(); } catch (_) { _gm = ''; }
    if (_gm === 'manual') return '';
    if (delta.identical) {
      return '<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#129718;</span>' +
        '<span><b>' + _esc(_tR('widget.gearPack.delta.sameTitle', 'Ultralight changes nothing here')) + '</b> — ' +
        _esc(_tR('widget.gearPack.delta.sameBody', 'for this trip both plans name the same gear, so the lighter mode costs you no kit.')) +
        '</span></div>';
    }
    // NET WEIGHT ONLY (user request 2026-11: "here just say the net weight. we
    // don't need the details about the items dropped in this case"). The chip
    // used to spell out both lists, per-item weights and a row-count
    // parenthetical — a paragraph in a narrow column for the one number the mode
    // actually bought. The rows it named are a tap away in the plan itself.
    var net = delta.dwG;
    var netPlain = net === 0
      ? _tR('widget.gearPack.delta.netZero', 'same weight')
      : (net < 0 ? '−' : '+') + _fmtWt(Math.abs(net));
    var netTxt = _esc(netPlain);
    // THE CHIP IS THE DOOR (user request: "combine [Compare both lists] with
    // [Ultralight vs Recommended — Net: …] so the latter is tappable and shows
    // the dialog"). The chip states a number that is a CLAIM about a trade, so
    // the control that can show that trade is the number itself — one
    // affordance, in the card that carries the figure, instead of a second
    // button two blocks away in another card.
    //
    // A real <button>, not a div with a handler: as a div the number had no
    // keyboard or screen-reader entry point at all. The host owns the click
    // (`[data-gp-compare]` in GearPackWidget) because it also owns the handoff
    // — closing this pack dialog before the inspector opens above it.
    var compareAria = _tR('widget.gearPack.delta.compareAria',
      'Compare both plans item by item — Ultralight is {wt} versus Recommended.')
      .replace('{wt}', netPlain);
    // NO PHASE LOCK ON THE DOOR (user report 2026-12-13: the CTA said "Switch to
    // Ultralight mode and save 454 g" and could not be pressed — it carried
    // `disabled` because the trip had started). Reading a comparison is never a
    // write, so the door stays open; `tripStarted` is kept in the signature
    // because the caller still passes it.
    return '<button type="button" class="gp-bp-chip gp-bp-chip--ok gp-bp-chip--btn" data-gp-compare' +
      ' aria-haspopup="dialog"' +
      ' aria-label="' + _esc(compareAria) + '"' +
      ' title="' + _esc(compareAria) + '">' +
      '<span class="ic" aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 4c-5 0-9 3-11 8l-2 5 5-2c5-2 8-6 8-11z"></path><path d="M7 17 4 20"></path><path d="M10 14h4"></path></svg>' + '</span>' +
      '<span><b>' + _esc(_tR('widget.gearPack.delta.title', 'Ultralight vs Recommended')) + '</b> — ' +
      _esc(_tR('widget.gearPack.delta.net', 'Net:')) + ' <b>' + netTxt + '</b>' +
      '</span><span class="right" aria-hidden="true">→</span></button>';
  }

  // In Recommended mode, surface the same comparison as an opportunity:
  // "you can save X switching to Ultralight" plus a CTA to switch.
  // Hidden in manual mode — strategy comparison is irrelevant when the user
  // manages their own checklist.
  function _modeDeltaSwitchChip(delta, tripStarted) {
    if (!delta) return '';
    var _gm = '';
    try { _gm = String(_gearMode() || '').toLowerCase().trim(); } catch (_) { _gm = ''; }
    if (_gm === 'manual') return '';
    if (delta.identical) {
      return '<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#129718;</span>' +
        '<span><b>' + _esc(_tR('widget.gearPack.delta.sameTitle', 'Ultralight changes nothing here')) + '</b> — ' +
        _esc(_tR('widget.gearPack.delta.sameBody', 'for this trip both plans name the same gear, so the lighter mode costs you no kit.')) +
        '</span></div>';
    }
    var net = Number(delta.dwG) || 0;
    if (net >= 0) {
      // No saving (same weight or heavier): show comparison but no switch CTA.
      return _modeDeltaChip(delta, tripStarted);
    }
    var savePlain = _fmtWt(Math.abs(net));
    var msg = _tR('widget.gearPack.delta.saveBySwitching',
      'You can save {wt} by switching to Ultralight mode.').replace('{wt}', savePlain);
    var cta = _tR('widget.gearPack.delta.switchToUltralight', 'Switch to Ultralight');
    var compareAria = _tR('widget.gearPack.delta.compareAria',
      'Compare both plans item by item — Ultralight is {wt} versus Recommended.')
      .replace('{wt}', '−' + savePlain);
    var switchAria = _tR('widget.gearPack.delta.switchAria',
      'Switch to Ultralight mode and save {wt}.').replace('{wt}', savePlain);
    // THE CTA IS NOT LOCKED BY THE TRIP'S PHASE (user report 2026-12-13: this
    // button "doesnt work" — it was `disabled` with `aria-disabled="true"` while
    // its own name promised to save 454 g). A started trip freezes the pack
    // against AUTOMATIC re-plans; an explicit press by the reader is the same act
    // the autofill menu already allows during a trip (2026-11-30, "dont lock
    // this anymore"), and a control that advertises an action must not refuse it.
    return '<div class="gp-bp-chip gp-bp-chip--ok gp-bp-chip--switch" data-gp-switch-ultralight-chip="1">' +
      '<span class="ic" aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20 4c-5 0-9 3-11 8l-2 5 5-2c5-2 8-6 8-11z"></path><path d="M7 17 4 20"></path><path d="M10 14h4"></path></svg>' + '</span>' +
      '<span class="gp-bp-chip-content">' +
      '<span class="gp-bp-chip-text"><b>' + _esc(_tR('widget.gearPack.delta.title', 'Ultralight vs Recommended')) + '</b> — ' + _esc(msg) + '</span>' +
      '<span class="gp-bp-chip-actions">' +
      '<button type="button" class="gpa-btn gpa-btn--ghost gpa-btn--mini" data-gp-compare aria-haspopup="dialog" aria-label="' + _esc(compareAria) + '" title="' + _esc(compareAria) + '">' +
      _esc(_tR('widget.gearPack.delta.compareCta', 'Compare')) + '</button>' +
      '<button type="button" class="gpa-btn gpa-btn--primary gpa-btn--mini" data-gp-switch-mode="ultralight" aria-label="' + _esc(switchAria) + '" title="' + _esc(switchAria) + '">' +
      _esc(cta) + '</button></span></span></div>';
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
      // A PLAN-DERIVED placeholder is not something the reader forgot: the meal
      // planner authored it on purpose (user request: "don't count as ghost
      // Hydration and nutrition elements coming from the meal planner", and
      // again: "hidratatio & nutrition rows shouldn't show or be part of the
      // ghosts items"). AUTHORSHIP is asked from the pack's own list, not from
      // the entry's marker: a placeholder written before the marker existed —
      // or by a writer that did not know — still belongs to the plan, and this
      // card was offering to "add to closet" a row whose amount the plan
      // computes.
      if ((ghostMap[gk] || {}).src === 'plan') continue;
      if (_isPlanOwnedRow({ _name: String(gk) })) continue;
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
    var warnKey = n === 1 ? 'widget.gearpack.ghost.warnOne' : 'widget.gearpack.ghost.warnMany';
    var warnFallback = n === 1 ? '1 packed item not in your gear closet yet.' : '{n} packed items not in your gear closet yet.';
    var warnText = _gprT(warnKey, warnFallback).replace('{n}', String(n));
    return '<div class="gw-ghost-warn" data-gp-ghost-warn="1">' +
      '<span class="gw-ghost-ico" aria-hidden="true">&#9888;&#65039;</span>' +
      '<span class="gw-ghost-txt" role="status"><strong>' + _esc(warnText) + '</strong></span>' +
      '<button type="button" class="gw-ghost-view" data-gp-ghost-view>' + _esc(_gprT('widget.gearpack.ghost.viewAll', 'View all')) + '</button>' +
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
    var savedLbl = t ? (t('widget.gearpack.ghostSaved', 'Saved') || 'Saved') : 'Saved';
    var rows = items.map(function (g) {
      var gName = g && g.name ? g.name : '';
      // ✓ Saved REPLACES the action once the row is in the closet: a session
      // confirmation from this modal's own add (the host merges it via
      // `saved`), or an owned twin. It is a STATUS — text + checkmark, never
      // color alone — and it shows even when canCreate is withheld (GP-8):
      // reporting a resolved row is not an offer to create it.
      var act = (g && g.saved)
        ? '<span class="gw-ghost-item-saved"><span aria-hidden="true">✓</span> ' + _esc(savedLbl) + '</span>'
        : ((canCreate && gName)
          ? '<button type="button" class="gp-dpa gp-dpa-add gw-ghost-item-act" data-gp-action="open-gear-closet"'
            + ' data-gp-add-closet-name="' + _esc(gName) + '"'
            + ' data-gp-add-closet-cat="' + _esc((g && g.cat) || '') + '"'
            + ' data-gp-add-closet-wt="' + (Number(g && g.wt) || 0) + '"'
            // Interpolated HERE, not by the resolver: the pack's `t` is the
            // two-argument `_tGp`, so passing `{name}` through it would print
            // the placeholder literally.
            + ' aria-label="' + _esc(String(t
              ? t('widget.gearpack.addToClosetAria', 'Add {name} to your gear closet')
              : 'Add {name} to your gear closet').split('{name}').join(gName)) + '"'
            + '>' + _esc(addLbl) + '</button>'
          : '');
      // The row's CATEGORY GLYPH (user report: "missing emojis" — the modal
      // listed name · category · weight with no icon anywhere, so it read as a
      // poorer list than the pack rows it came from, which all lead with one).
      // It is the SAME `_catIcon` every pack/closet row draws, so a
      // "Water Filter" can never wear a different mark here than in the pack.
      // Decorative by design: the category NAME sits beside it, so the glyph is
      // never the only thing saying what the item is (aria-hidden). Rendered
      // only when the row HAS a category — a bare 📦 beside no category word
      // would be an icon claiming a fact the row does not state.
      var gIco = '';
      if (g && g.cat) {
        try { gIco = _catIcon(g.cat) || ''; } catch (_) { gIco = ''; }
      }
      // NOT `_esc(gIco)`: the mark is app-owned markup from the icon registry
      // (`_catIcon` → a stroke SVG), not user text, so escaping it printed the
      // tag source. Only the user-controlled fields beside it are escaped.
      return '<li class="gw-ghost-item">' +
        (gIco ? '<span class="gw-ghost-item-ico" aria-hidden="true">' + gIco + '</span>' : '') +
        '<span class="gw-ghost-item-name">' + _esc(gName) + '</span>' +
        (g && g.cat ? '<span class="gw-ghost-item-cat">' + _esc(g.cat) + '</span>' : '') +
        '<span class="gw-ghost-item-wt">' + (g && g.wt ? _fmtWt(g.wt) : '--') + '</span>' +
        act +
      '</li>';
    }).join('');
    return '<div class="gw-ghost-modal" role="dialog" aria-modal="true" aria-labelledby="gp-ghost-title">' +
      '<div class="gw-ghost-head"><strong id="gp-ghost-title">' + _esc(_gprT('widget.gearpack.ghost.title', 'Not in your gear closet')) + '</strong>' +
        '<button type="button" class="gw-ghost-close" data-gp-ghost-close aria-label="' + _esc(_gprT('common.close', 'Close')) + '">&#10005;</button></div>' +
      '<p class="gw-ghost-sub">' + _esc(_gprT('widget.gearpack.ghost.sub', 'These items were packed for speed and exist only in this pack — add them to your gear closet when you get a chance.')) + '</p>' +
      '<ul class="gw-ghost-list">' + rows + '</ul>' +
    '</div>';
  }

  function _gpGhostDetailsCount() { return _gpGhostDetails.length; }

  // `opts.mode` re-aims the card at the tab it stands in. The Edit Pack modal's
  // side column renders in all three segments, and the DEAD WEIGHT segment asks
  // a different question than the other two: not "how heavy is this pack" and
  // certainly not "is it inside the 4.5 kg UL target" — the tab is an AUDIT of
  // weight that earned nothing. Carrying the Base Pack Weight verdict and the
  // ultralight delta over into it was reported as noise, correctly: a 1.23 kg
  // pack is already 3 kg under the target, so the caption and the strategy chip
  // could only ever say "fine" while the rows above listed five things never
  // used. In `deadweight` the caption instead weighs the pack AFTER the flagged
  // rows are dealt with — the one number that changes with a decision on this
  // tab — and the chips name the row worth deciding about. The NOT-IN-CLOSET
  // warning stays in every mode: it is exactly why the tag-to-closet action
  // beside it skips rows, so it is more relevant here than anywhere else.
  function _buildBackpackAdvisory(filtered, packed, opts) {
    var deadMode = !!(opts && opts.mode === 'deadweight');
    // COMPACT is what the Edit Pack dock asks for: the Weight Breakdown card
    // directly above it already states the pack, its capacity, the carried
    // weight and the target, so this card contributes only what that one
    // cannot — a verdict (over target / comfort load / capacity, the mode
    // delta, a ghost warning). No caption, no restatement of the pack, and no
    // card at all when there is nothing to say.
    var compact = !!(opts && opts.compact);
    var dead = (opts && opts.dead) || null;
    var bp = null;
    var bpWt = 0;
    var carriedG = 0;
    var otherPacked = 0;
    // ONE ROW PER ITEM. The list can carry the same item twice — a plan row and
    // its placeholder, a closet row and its ghost, two decorated spellings — and
    // every sum in this card added both copies (user report 2026-12-10: "17.66 kg
    // planned … why?", against a trip whose Weight Breakdown totals 12.95 kg).
    // The first row wins: it is the one the list draws first, and the copies
    // describe the same physical item.
    var _seenRows = {};
    var _uniqueRows = [];
    for (var uf = 0; uf < (filtered || []).length; uf++) {
      var uIt = filtered[uf];
      if (!uIt) continue;
      var uNm = uIt._name || uIt.name || uIt.item || '';
      var uKey = _normGearName(uNm);
      if (uKey && _seenRows[uKey]) continue;
      if (uKey) _seenRows[uKey] = true;
      _uniqueRows.push(uIt);
    }
    if (_uniqueRows.length !== (filtered || []).length) filtered = _uniqueRows;
    for (var i = 0; i < (filtered || []).length; i++) {
      var it = filtered[i];
      if (!it) continue;
      var nm = it._name || it.name || it.item || '';
      if (!packed || !_packedKeyHas(_packedKeySet(packed), nm)) continue;
      // THE SAME classifier the rows render their Counts-As pill through, and
      // the same one `_baseWeightAdvice` buckets the weights with below. This
      // used to open `td_gear_worn_state` itself and OR the raw entry with
      // `_wtType(it)` — which is close, but not the same question: it read the
      // map by its OWN key rather than through `_checklistKeyFor`, and it never
      // asked the LAYER, so a worn garment with no stored choice and no
      // `weightType` was counted into `carriedG` — the number this card's
      // capacity line and its "what's in the pack" roll-up are computed from.
      // Three copies of one question, three answers.
      var wt = gearRowWeight(it);
      if (wt <= 0) continue;
      // Identify the backpack via the shared _isCarryItem (explicit flag or
      // carry-layer classification — ONE source with the missing scan) BEFORE
      // the worn skip. A backpack IS worn, so asking "is this worn" first and
      // skipping on yes dropped the pack itself out of this card whenever the
      // classifier filed it under the worn layer (a hip belt named "Running
      // Belt 1 L" filed as Backpack) — the load was then never compared to the
      // pack's size at all.
      if (_isCarryItem(it)) {
        bp = it;
        bpWt = wt;
        continue; // its weight counts below with the rest of the carried set
      }
      var itType = _rowCountsAs(nm, it);
      if (itType === 'worn') continue; // worn — not in the pack
      if (itType !== 'consumable') {
        carriedG += wt;
        otherPacked++;
      }
    }
    // The size the pack STATES — stored field, comfort load, or its own name
    // (packCapacityL). A name-only pack used to answer null here, so the whole
    // capacity verdict was skipped for it (see packCapacityL).
    var capacityL = packCapacityL(bp);
    var comfortG = (bp && bp.comfortWeightG != null && !isNaN(Number(bp.comfortWeightG))) ? Number(bp.comfortWeightG) : null;
    var load = _baseWeightAdvice(filtered, packed, _bpTargetG(bp));
    // COMPACT drops the two informational chips (`empty`, `noWeight`): the
    // Weight Breakdown beside this card already states the load and the target,
    // so there is nothing here to add until there is a verdict.
    if (compact && (load.kind === 'empty' || load.kind === 'noWeight')) load.chip = '';
    // The mode delta: compare Ultralight vs Recommended for this trip.
    // In Ultralight mode the chip is the comparison door (what did this mode buy?).
    // In Recommended mode it offers the saving and a CTA to switch to Ultralight.
    var modeNow = '';
    try { modeNow = String(_gearMode() || '').toLowerCase().trim(); } catch (_) { modeNow = ''; }
    var tripStarted = !!(opts && opts.tripStarted);
    var delta = null;
    try {
      delta = _strategyModeDelta('ultralight', null, null);
    } catch (_) { delta = null; }
    var deltaChip = '';
    if (delta) {
      if (modeNow === 'ultralight') deltaChip = _modeDeltaChip(delta, tripStarted);
      else if (modeNow === 'recommended') deltaChip = _modeDeltaSwitchChip(delta, tripStarted);
    }
    // The NOT-IN-CLOSET warning is part of this card now, so a pack with only
    // ghost items and no backpack still gets its card rendered.
    var ghostRow = _ghostWarnRow(filtered, packed);
    // The dead-weight branch draws from the host's OWN summary of this tab (the
    // same view model and the same `deadWeightSummary` the companion card and
    // the list read), so the caption's arithmetic cannot disagree with the
    // bars beside it. A host that could not supply those figures renders
    // nothing here rather than the pack-weight verdict this tab stopped asking
    // about — an empty slot is honest, a wrong card is not.
    if (deadMode) {
      // No figures: only the ghost warning can still stand, on its own.
      if (!dead) { if (!ghostRow) return ''; }
      else if (!ghostRow && !(Number(dead.count) || Number(dead.g))) return '';
    } else if ((!bp || capacityL == null) && !load.chip && !deltaChip && !ghostRow) {
      return '';
    }

    var chips = [];
    // The pack-weight verdict and the strategy delta answer "how heavy / which
    // plan" — a different question from this tab's, so neither chip crosses over.
    if (!deadMode) {
      if (load.chip) chips.push(load.chip);
      if (deltaChip) chips.push(deltaChip);
    }
    var capLeft = '';
    var capRight = '';
    if (deadMode) {
      // A host that could not read this tab's figures still shows the ghost
      // warning (that row comes from the pack itself), but no caption —
      // "0 g" over a pack of twelve rows would be a false number, and a blank
      // slot is the honest answer to a figure nobody has.
      if (dead) {
        var dwDeadG = Math.max(0, Number(dead.g) || 0);
        var dwPackG = Math.max(0, Number(dead.packG) || 0);
        var dwAfterG = Math.max(0, dwPackG - dwDeadG);
        var dwCount = Math.max(0, Number(dead.count) || 0);
        var dwWorstG = Math.max(0, Number(dead.worstG) || 0);
        capLeft = _esc(_tR('widget.gearPack.advisory.dwCaption', 'Pack after cleanup'));
        // The saving is only stated when there IS one: "−0 g" reads as a broken
        // control rather than as "nothing flagged".
        capRight = '<b>' + _fmtWt(dwAfterG) + '</b>' +
          (dwDeadG > 0 ? ' · −' + _fmtWt(dwDeadG) : '');
        if (dwDeadG > 0 && dwWorstG > 0 && dead.worstName) {
          // The heaviest flagged row, not the category the companion already
          // breaks down — this is the one decision the tab is asking for.
          //
          // …BUT ONLY THE EXITS THAT EXIST. A CONSUMABLE cannot be marked worn
          // — water and food are eaten, not worn — so offering "mark it Worn"
          // for the plan's Water Carry promised a control that is not on the
          // row (user request: "in this case we cannot mark it worn so remove
          // that part of the sentence"). The host answers whether this row can
          // be worn; absent answer keeps the old sentence.
          var worstHint = dead.worstWornable === false
            ? _tR('widget.gearPack.advisory.dwWorstHintNoWorn', 'Untick it and it leaves the pack.')
            : _tR('widget.gearPack.advisory.dwWorstHint', 'Untick it or mark it Worn and it leaves the pack.');
          chips.push('<div class="gp-bp-chip gp-bp-chip--amber"><span class="ic">&#9878;&#65039;</span>' +
            '<span><b>' + _esc(_tR('widget.gearPack.advisory.dwWorst', 'Heaviest unused:')) + '</b> ' +
            '<em>' + _esc(String(dead.worstName)) + '</em> (' + _fmtWt(dwWorstG) + '). ' +
            _esc(worstHint) + '</span></div>');
        } else if (dwCount > 0) {
          // Flagged but weightless: the total cannot move, and saying so is the
          // only way the reader can tell a broken sum from a 0 g record.
          chips.push('<div class="gp-bp-chip gp-bp-chip--warn"><span class="ic">&#9888;&#65039;</span>' +
            '<span><b>' + _esc(_tR('widget.gearPack.advisory.dwNoWeight', '{n} flagged, no recorded weight').replace('{n}', String(dwCount))) + '</b> ' +
            _esc(_tR('widget.gearPack.advisory.dwNoWeightHint', 'Flagged rows with no recorded weight cannot add to the dead-weight total — set their weights in the closet.')) + '</span></div>');
        }
      }
    } else if (bp && capacityL != null) {
      var totalG = carriedG + bpWt; // the pack itself is carried too
      // THE TRIP'S LOAD, NOT JUST WHAT IS TICKED — counted ONCE, by one owner
      // (user report 2026-12-10: "17.66 kg planned will not fit … why?" — the
      // Weight Breakdown beside this card totals 12.95 kg for the same trip).
      // The figure was a second, private sum over every drawn row the classifier
      // called `carry`, so a row the weight card books as WORN or CONSUMABLE was
      // added again here, and a row the list carried twice (a plan row and its
      // placeholder, a closet row and its ghost) was counted twice.
      //
      // It is now the SHARED summary (`GearLogicCore.computePackWeightSummary`)
      // over the list as if every row were packed, deduped by name — the same
      // arithmetic the Weight Breakdown prints — plus the food and water the trip
      // eats and drinks (`consWt`), because those ride in the bag too. `totalG`
      // stays the packed figure the caption reports; the VERDICT uses the larger
      // of the two and says which one it is.
      var potentialG = totalG;
      var unpackedRows = 0;
      try {
        var GLCp = (typeof window !== 'undefined') ? window.GearLogicCore : null;
        // ONLY THE TRIP'S OWN ROWS ARE "PLANNED" (user report 2026-12-13: the
        // chip said "17.31 kg planned" over a trip whose Weight Breakdown
        // totals 2.44 kg). `filtered` is the pack's UNIVERSE — the plan unioned
        // with the WHOLE closet — because that is what the list may draw from.
        // In a manual pack the list holds only the rows the user added, so this
        // sum marked every closet item as packed and weighed the closet, not
        // the trip. The DRAWN subject is what the list actually holds (the same
        // publication the badge and the counts read), so a row outside it is
        // not part of this pack and adds nothing here.
        var drawnSet = null;
        try { drawnSet = (typeof gearPackDrawnSubjectSet === 'function') ? gearPackDrawnSubjectSet() : null; } catch (_) { drawnSet = null; }
        var allList = [];
        var allPacked = {};
        var seenP = {};
        for (var pi = 0; pi < (filtered || []).length; pi++) {
          var pIt = filtered[pi];
          if (!pIt) continue;
          var pNm = pIt._name || pIt.name || pIt.item || '';
          if (!pNm) continue;
          var pKey = _normGearName(pNm);
          if (pKey && seenP[pKey]) continue;   // one row per item
          if (pKey) seenP[pKey] = true;
          if (drawnSet && pKey && !drawnSet[pKey]) continue;   // not this trip's row
          allList.push(Object.assign({}, pIt, { name: pNm }));
          allPacked[pNm] = true;
          if (!_packedKeyHas(_packedKeySet(packed), pNm)) unpackedRows++;
        }
        if (GLCp && typeof GLCp.computePackWeightSummary === 'function' && allList.length) {
          var psAll = GLCp.computePackWeightSummary(allList, allPacked, { resolveCountsAs: _rowCountsAs });
          var plannedCarry = (Number(psAll.carryWt) || 0) + (Number(psAll.consWt) || 0);
          if (plannedCarry > 0) potentialG = Math.max(totalG, plannedCarry);
        }
      } catch (_) { potentialG = totalG; }
      var planned = unpackedRows > 0;
      var loadG = potentialG;
      var capG = capacityL * 1000;
      var utilizationPct = capG > 0 ? (loadG / capG) * 100 : 0;
      var bpName = _esc(bp._name || bp.name || bp.item || 'Backpack');
      var capLabel = bpName + ' · ' + capacityL + ' L';
      capLeft = capLabel;
      capRight = '<b>' + Math.round(utilizationPct) + '%</b> used · ' + _fmtWt(totalG) + ' carried';
      // Nothing else packed yet — the fit advice is premature; show a neutral
      // "how it works" chip instead of a misleading 'comfy' or 'over-load'
      // call. The Base Pack Weight chip above already says the same thing in
      // that state, so it is not repeated.
      //
      // KEYED ON THE VERDICT, NOT ON THE CHIP (user request 2026-11-29: the
      // over-target sentence was hidden, and this chip must not take its place).
      // The gate read `!load.chip`, which was only ever false here because that
      // sentence existed — so removing it invited "pack your gear and this will
      // flag" onto a pack that is already packed and over its target.
      if (otherPacked === 0) {
        if (load.kind !== 'over' && !load.chip && !compact) {
          chips.push('<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#128230;</span>' +
            '<span><b>' + capLabel + '</b> — pack your gear and this will flag when your kit is nearly full or over your comfort load.</span></div>');
        }
      } else {
        // ONE VERDICT, NOT TWO (user report 2026-12-10: the comfort-load chip
        // and the capacity chip said the same thing in two red boxes — "should
        // be combined"). A pack is judged against the TIGHTER of its stated
        // limits, and when both are exceeded the reader gets one sentence, one
        // figure and one fix instead of two claims about the same bag.
        var overComfort = comfortG != null && loadG > comfortG;
        var overCap = loadG > capG;
        var overG = comfortG != null ? loadG - comfortG : 0;
        // "This does not fit" outranks "you could save 300 g by switching
        // modes": the red verdict goes ABOVE the strategy chip.
        var pushRedFirst = function (html) {
          for (var si = 0; si < chips.length; si++) {
            if (chips[si].indexOf('gp-bp-chip--switch') !== -1) { chips.splice(si, 0, html); return; }
          }
          chips.push(html);
        };
        if (overComfort && comfortG != null && overCap) {
          var bothAria = _tR('widget.gearPack.advisory.overCapacityFixAria',
            'Open your gear closet to choose a bigger backpack for this load');
          pushRedFirst('<div class="gp-bp-chip gp-bp-chip--red"><span class="ic">&#9888;&#65039;</span>' +
            '<span><b>' + _esc(_tR('widget.gearPack.advisory.overCapacity', 'Over capacity')) + '</b> — ' +
            _esc(_tR(planned
              ? 'widget.gearPack.advisory.overCapacityPlanHint'
              : 'widget.gearPack.advisory.overCapacityHint',
              planned
                ? '{load} planned will not fit a {cap} L pack — this trip needs a bigger backpack.'
                : '{load} carried will not fit a {cap} L pack — this trip needs a bigger backpack.')
              .split('{load}').join(_fmtWt(loadG))
              .split('{cap}').join(String(capacityL))) +
            _esc(_tR('widget.gearPack.advisory.overComfortToo',
              ', which is {over} over its ~{comfort} recommended load')
              .split('{over}').join(_fmtWt(overG))
              .split('{comfort}').join(_fmtWt(comfortG))) +
            '<span class="gp-bp-chip-actions"><button type="button" class="gpa-btn gpa-btn--primary gpa-btn--mini" data-gp-bp-fix="carry" aria-label="' +
            _esc(bothAria) + '" title="' + _esc(bothAria) + '">' +
            _esc(_tR('widget.gearPack.advisory.overCapacityFix', 'Find a bigger pack')) + '</button></span></span>' +
            '<span class="right">+' + _fmtWt(Math.max(overG, loadG - capG)) + '</span></div>');
        } else if (overComfort && comfortG != null) {
          chips.push('<div class="gp-bp-chip gp-bp-chip--red"><span class="ic">&#127947;&#65039;</span>' +
            '<span><b>Over comfort load</b> — ' + _fmtWt(loadG) + (planned ? ' planned' : ' carried')
            + ' exceeds your pack\'s ~' + _fmtWt(comfortG) + ' recommended load.</span>' +
            '<span class="right">+' + _fmtWt(overG) + '</span></div>');
        }
        // The LOAD does not fit the pack at all — a different verdict from
        // "nearly full" (a 1 L hip pack carrying 2.31 kg is not 95% full, it
        // is impossible), and the one this card used to stay silent about
        // whenever the pack was name-only (user report 2026-11-20: "this
        // backpack cannot carry that much").
        // A red verdict was already pushed (the combined one, or the comfort
        // call): the capacity branch and the amber "nearly full" note would only
        // repeat it — one pack, one verdict.
        var verdictPushed = !!(overComfort && comfortG != null);
        if (overCap && !verdictPushed) {
          // THE FIX IS ON THE VERDICT: a red call with no control leaves the
          // reader to find the backpack aisle themselves. The press opens the
          // Gear Closet, where a pack is chosen (user request 2026-11-20: "a
          // 'fix' CTA would be nice").
          var fixAria = _tR('widget.gearPack.advisory.overCapacityFixAria',
            'Open your gear closet to choose a bigger backpack for this load');
          var overCapHtml = '<div class="gp-bp-chip gp-bp-chip--red"><span class="ic">&#9888;&#65039;</span>' +
            '<span><b>' + _esc(_tR('widget.gearPack.advisory.overCapacity', 'Over capacity')) + '</b> — ' +
            _esc(_tR(planned
              ? 'widget.gearPack.advisory.overCapacityPlanHint'
              : 'widget.gearPack.advisory.overCapacityHint',
              planned
                ? '{load} planned will not fit a {cap} L pack — this trip needs a bigger backpack.'
                : '{load} carried will not fit a {cap} L pack — this trip needs a bigger backpack.')
              .split('{load}').join(_fmtWt(loadG))
              .split('{cap}').join(String(capacityL))) +
            '<span class="gp-bp-chip-actions"><button type="button" class="gpa-btn gpa-btn--primary gpa-btn--mini" data-gp-bp-fix="carry" aria-label="' +
            _esc(fixAria) + '" title="' + _esc(fixAria) + '">' +
            _esc(_tR('widget.gearPack.advisory.overCapacityFix', 'Find a bigger pack')) + '</button></span></span>' +
            '<span class="right">+' + _fmtWt(loadG - capG) + '</span></div>';
          // ABOVE THE STRATEGY CHIP. "This does not fit" outranks "you could
          // save 300 g by switching modes": the switch is an optimisation, the
          // capacity call is the reason the pack has to change.
          var switchAt = -1;
          for (var si = 0; si < chips.length; si++) {
            if (chips[si].indexOf('gp-bp-chip--switch') !== -1) { switchAt = si; break; }
          }
          if (switchAt >= 0) chips.splice(switchAt, 0, overCapHtml);
          else chips.push(overCapHtml);
        } else if (!verdictPushed && comfortG == null && utilizationPct > 90) {
          // A PACK THAT STATES ITS COMFORT LOAD IS JUDGED BY IT, not by a
          // weight-to-litres ratio (user report 2026-12-13: an 18 L pack with a
          // 5 kg comfort load was told "Nearly full — 96% of capacity used").
          // Litres are SPACE; this ratio says a litre holds a kilogram, which
          // is true of water and of nothing a rucksack holds. With a stated
          // comfort load the verdict above already answers "does it fit", and
          // the amber note only ever repeated it in a scale that does not
          // exist.
          chips.push('<div class="gp-bp-chip gp-bp-chip--amber"><span class="ic">&#127777;&#65039;</span>' +
            '<span><b>Nearly full</b> — ~' + Math.round(utilizationPct) + '% of capacity used. Dense gear may need strapping outside.</span>' +
            '<span class="right">' + Math.round(utilizationPct) + '%</span></div>');
        } else if (!verdictPushed && utilizationPct > 0 && loadG < capG * 0.2) {
          var suggestedL = Math.max(10, capacityL - 5);
          chips.push('<div class="gp-bp-chip gp-bp-chip--info"><span class="ic">&#129718;</span>' +
            '<span><b>Consider a smaller pack</b> — only ' + _fmtWt(loadG) + ' for a ' + capacityL + ' L pack. A ' + suggestedL + ' L daypack may suit this trip.</span></div>');
        }
        if (chips.length === (load.chip ? 1 : 0) && !compact) {
          chips.push('<div class="gp-bp-chip gp-bp-chip--ok"><span class="ic">&#128230;</span>' +
            '<span><b>All in, comfy</b> — ' + _fmtWt(totalG) + ' carried is inside ' + _esc(capLabel) + '.</span></div>');
        }
      }
    } else {
      // No packed backpack to measure against: the caption states the load the
      // advice is about — the Base Pack Weight against its UL target. NOT the
      // dead-weight branch above: that one has already stated its own caption.
      capLeft = _esc(_tR('widget.gearPack.advisory.baseWeight', 'Base Pack Weight'));
      capRight = '<b>' + _fmtWt(load.carryG) + '</b> ' + _esc(_bpTargetText('widget.gearPack.advisory.ofTarget', 'of the {target} kg target', (load.targetG / 1000).toFixed(1)));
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
    if (compact) {
      var verdicts = chips.join('') + ghostRow;
      return verdicts ? '<div class="gp-bp-verdicts">' + verdicts + '</div>' : '';
    }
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

  /**
   * A RECOMMENDATION THIS TRIP REMOVED — stated in the section it belongs to.
   *
   * The ✕ records the row in `td_gear_pack_excluded`, so the engine's own
   * requirement vanished from the list with no trace: the Sleep group read
   * "bag, pad, top, accessories" beside an EMPTY "✚ Bottoms" chip, as though an
   * overnight at 0 °C required no sleep bottom (user report 2026-12-10). The
   * decision is the user's, so it stays — but it is a fact about the pack, not
   * an absence, and it gets a row that says so with the way back.
   *
   * NOT a pack row: no checkbox, no weight, not in Pack All and not in any
   * counter (`_buildItems` only buckets the markup; the counts come from the
   * `missingItems` list this row was split out of).
   */
  function _removedRecRowHtml(row, sub) {
    var nm = String((row && (row._name || row.name || row.item)) || '');
    if (!nm) return '';
    var disp = _locSuggestName(nm);
    var note = _gprT('widget.gearpack.removedRec', 'Removed from this trip');
    var undo = _gprT('widget.gearpack.removedRecUndo', 'Undo');
    var undoAria = _gprT('widget.gearpack.removedRecUndoAria', 'Bring back {name}').replace('{name}', disp);
    var subTxt = sub ? _subDisplayLabel(sub) : '';
    var layerColor = (row && row._layer && row._layer.color) || 'var(--text-tertiary)';
    return '<div class="gp-item gp-item-removed" data-gp-removed-rec="' + _esc(nm) + '" style="--gp-layer-color:' + _esc(layerColor) + ';">' +
      '<span class="gp-item-removed-ico" aria-hidden="true">' + _giIco('undo') + '</span>' +
      '<span class="gp-item-removed-main">' +
        '<span class="gp-name"><span class="gp-name-txt">' + _esc(disp) + '</span></span>' +
        '<span class="gp-item-removed-note">' + _esc(note) + (subTxt ? ' \u00b7 ' + _esc(subTxt) : '') + '</span>' +
      '</span>' +
      '<button type="button" class="gp-removed-undo" data-gp-restore-rec="' + _esc(nm) + '" title="' + _esc(undoAria) + '" aria-label="' + _esc(undoAria) + '">' + _giIco('undo') + ' ' + _esc(undo) + '</button>' +
    '</div>';
  }

  function _buildItems(categorized, packed, wxCtx, missingItems, draft, isManual, activeFilter, opts) {
    // GP-6/GP-8: `opts` carries the closet hand-off's two runtime facts — the
    // i18n resolver for the `+ Add to Closet` copy, and whether creation is
    // allowed at all. Both default to today's behaviour when absent, so a
    // direct model/HTML call keeps rendering the action.
    opts = opts || {};
    var _tt = opts.t || function (_k, fb) { return fb; };
    // Rows this trip removed, split out by the caller BEFORE it dropped them:
    // they are drawn as a stated decision in their own subcategory (see
    // `_removedRecRowHtml`), never as pack rows.
    var _removedRecs = Array.isArray(opts.removedItems) ? opts.removedItems : [];
    var packedKeys = _packedKeySet(packed);
    var wornState = _getWornState();
    var html = '';
    var listOrder = _catOrder();
    var catNames = Object.keys(categorized).sort(function (a, b) {
      var ak = _catKey(a);
      var bk = _catKey(b);
      return (listOrder[ak] != null ? listOrder[ak] : 99) - (listOrder[bk] != null ? listOrder[bk] : 99);
    });
    // ── TWIN CHECK: a ghost whose name this list re-derives is a duplicate ──
    // The plan-derived rows (Water Carry / Food Rations / Electrolyte Tabs)
    // join `categorized` AFTER `_mergeGhostRows` runs, so the merge's own twin
    // check can never match them — a stale stored placeholder for one of those
    // names renders beside the derived row as a second, NOT-IN-CLOSET copy
    // (user report: Pack All duplicated the three derived rows). The set is
    // built across ALL groups because a stale ghost can sit in a different
    // category than its derived twin (an older payload's 'Clothing' seed), and
    // the ghost — never the derived row — is the one dropped: the derived row
    // is the plan-calculated one, with the right sub, layer and badge.
    var _derivedKeys = {};
    // …and the BASES the derived rows own, for the check below that is about
    // AMOUNTS rather than names: a plan row the checklist carries at another
    // amount ("Water Carry 1.0L" beside the plan's 0.4L) used to render beside
    // the derived row, so the band printed two Water Carry lines and grew one
    // more per change (user report). The derived row is the plan's current
    // answer, so it wins.
    var _derivedBases = {};
    for (var dci = 0; dci < catNames.length; dci++) {
      var dRows = categorized[catNames[dci]] || [];
      for (var dcj = 0; dcj < dRows.length; dcj++) {
        var dRow = dRows[dcj];
        if (!dRow || !dRow._derivedHydration) continue;
        var dKey = _normGearName(dRow._name || dRow.name || dRow.item || '');
        if (dKey) _derivedKeys[dKey] = true;
        var dB = _planNameBase(dRow._name || dRow.name || dRow.item || '');
        if (dB) _derivedBases[dB] = true;
      }
    }
    // One plan row per base, across ALL groups: two spellings of one base are
    // one row with a stale amount, never two rows.
    var _planBaseSeen = {};
    // ONE SECTION FOR THE PLAN (user request 2026-11-22). The plan's rows used
    // to be filed into the gear groups by their taxonomy — Water Carry and the
    // tabs under Cook & Hydration, the pets' rows under Companion — so one plan
    // was scattered across the checklist and the reader saw "From your meal
    // plan" in three different places. They now render in ONE section AFTER the
    // gear groups, in the planner card's own two blocks (meals, then hydration &
    // essentials), and no gear group carries or counts a plan row.
    // The plan's rows are collected as DATA, never as checklist rows: the
    // mirror is printed after the gear groups from these records (user request
    // 2026-12-12: "DO NOT create gear checklist rows").
    var planFoodList = [];
    var planHydList = [];
    var planFoodRows = '';
    var planFoodN = 0;
    var planFoodG = 0;
    var planHydRows = '';
    var planHydG = 0;
    var planHydN = 0;
    // Both lists carry their card rank, so the sort below always reads the
    // plan's own order rather than the checklist's category walk.
    var _planDrawnBases = {};
    var _planMirrorSeen = {};

    for (var ci = 0; ci < catNames.length; ci++) {
      var cn = catNames[ci];
      if (!_isCategoryAllowed(cn, draft)) continue;
      var items = categorized[cn] || [];
      if (items.length) {
        var _noTwin = [];
        for (var nti = 0; nti < items.length; nti++) {
          var ntRow = items[nti];
          var ntName = ntRow && (ntRow._name || ntRow.name || ntRow.item || '');
          if (ntRow && ntRow._ghost && _derivedKeys[_normGearName(ntName)]) continue;
          if (ntRow && _isPlanOwnedRow(ntRow)) {
            var ntBase = _planNameBase(ntName);
            // A derived row owns its base: a checklist twin at another amount
            // is the leftover of an older amount, not a second row.
            if (ntBase && !ntRow._derivedHydration && _derivedBases[ntBase]) continue;
            if (ntBase && _planBaseSeen[ntBase]) continue;
            if (ntBase) _planBaseSeen[ntBase] = true;
          }
          _noTwin.push(ntRow);
        }
        // Only a filtered copy when something was actually dropped, so the
        // common case keeps the same array (and identity) it always had.
        if (_noTwin.length !== items.length) items = _noTwin;
      }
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

      // The group's OWN statement is about gear only: a plan row renders in the
      // plan section above, so counting it here printed "2 packed · 2 left" over
      // a group whose body holds none of those rows (user report: the checklist
      // said a Cook & Hydration figure and showed no such rows).
      var gearItems = [];
      for (var gfi = 0; gfi < items.length; gfi++) {
        if (!items[gfi]) continue;
        if (items[gfi]._derivedHydration || _isPlanOwnedRow(items[gfi])) continue;
        gearItems.push(items[gfi]);
      }
      var catPacked = 0;
      var reqUnpacked = 0;
      for (var cii = 0; cii < gearItems.length; cii++) {
        // Nothing is auto-packed (user rule): a row counts toward the category
        // total only when the user actually packed it.
        if (_packedKeyHas(packedKeys, gearItems[cii]._name)) catPacked++;
        else if (gearItems[cii]._badge === _tierWord('RECOMMENDED') || gearItems[cii]._must === true) reqUnpacked++;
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
      var allDone = (gearItems.length + catMissing.length) > 0 && catPacked === gearItems.length && recPending === 0;
      var totalDisplayCount = gearItems.length + catMissing.length;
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
      // A sub that merely REPEATS the category is not a subcategory: an add-chip
      // carrying it filters the quick-add to a target nothing else lists and
      // finds nothing (the "Other" group did exactly that — `subs('Other')`
      // answers ['Other']). With no real sub left the group falls through to the
      // CATEGORY chip, which filters by category and finds rows.
      if (canonSubs.length) {
        var _realSubs = canonSubs.filter(function (s) {
          var k = String(s == null ? '' : s).trim().toLowerCase();
          return k && k !== String(cn == null ? '' : cn).trim().toLowerCase();
        });
        if (!_realSubs.length) canonSubs = [];
        else canonSubs = _realSubs;
      }
      var subBuckets = {};
      var flatRows = '';
      var gcountHtml = '';
      if (totalDisplayCount === 0) {
        gcountHtml = '<span class="gp-gcount">0 ' + _gprT('widget.gearpack.items', 'items') + '</span>';
      } else if (leftCount > 0) {
        gcountHtml = '<span class="gp-gcount' + ((reqUnpacked > 0 || catPacked === 0) ? ' is-red' : '') + '">' + _gprT('widget.gearpack.leftOnly', '{left} left').replace('{left}', String(leftCount)) + '</span>';
      }
      html += '<div class="gp-group" data-gp-cat="' + _esc(cn) + '"' + (isCatVisible ? '' : ' style="display:none;"') + '>' +
        '<div class="gp-group-h" data-gp-toggle="' + _esc(cn) + '">' +            '<span class="gp-glabel"><span class="gp-gi">' + _catIcon(cn) + '</span>' + _esc(catLabel) +
            gcountHtml + '</span>' +
          '<div class="gp-gright">' +
            (totalDisplayCount > 0 ? '<button type="button" class="gp-pack-btn" data-gp-pack-cat="' + _esc(cn) + '">' + '<span aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3 3 8l9 5 9-5-9-5z"></path><path d="M3 13l9 5 9-5"></path><path d="M12 8v10"></path></svg>' + '</span> ' + _esc(_gprT(allDone ? 'widget.gearpack.unpackAll' : 'widget.gearpack.packAll', allDone ? 'Unpack all' : 'Pack all')) + '</button>' : '') +
            // A real button, not `span role="button"` with no tabindex: the audit
            // found the add control unreachable from the Tab key.
            '<button type="button" class="gp-add-icon" data-gp-focus-qa title="' + _esc(_gprT('widget.gearpack.addItem','Add item')) + '" aria-label="' + _esc(_gprT('widget.gearpack.addItemTo','Add item to {name}').replace('{name}', catLabel)) + '"><span aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg>' + '</span></button>' +
            // A REAL DISCLOSURE CONTROL (user request 2026-11-29: "keep improving
            // the gear checklist"). The header collapses a category on click, but
            // only with a mouse: the chevron was a decorative span, so nothing was
            // focusable and nothing announced the state. The chevron is the button
            // now — the header keeps its click for the pointer path — and the
            // handler mirrors the state into `aria-expanded`.
            '<button type="button" class="gp-chevron gp-chevron-btn gp-chev-open" aria-expanded="true" aria-label="' + _esc(_gprT('widget.gearpack.toggleCatAria', 'Show or hide {name}').replace('{name}', catLabel)) + '">&#9654;</button>' +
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
        var mDispName = match ? (match.name || match.item || m._name) : _locSuggestName(m._name);
        // The tooltip used to carry its OWN question: a boolean "is this a
        // worn-layer row" that the pill did not consult, and it had no third
        // state at all — so it said "Carried in pack" about a freeze-dried meal
        // that the pill was about to call something else. The tooltip now states
        // the ROLE the pill shows, from the same one answer.
        var mWt = match ? Number(match.weight || 0) : _typicalWeight(m);
        // The row's CHECKLIST KEY: the matched owned item's name when there is
        // one, the recommendation's own name otherwise. The row STATES it
        // (`data-gp-key`) and already displays it as its name, so the key the
        // checkbox writes is the key the user reads — packing a "you already
        // own this" row no longer packs an invisible recommendation name.
        var mPackKey = match ? (match.name || match.item || m._name) : m._name;
        var _wo = _getWeightOverrides();
        var _mWoKey = _checklistKeyFor(_wo, mPackKey);
        if (_wo && _mWoKey && _wo[_mWoKey] != null) mWt = Number(_wo[_mWoKey]) || 0;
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
        var mTypeLabel = mRowCountsAs === 'worn'
          ? resolveText('widget.gearpack.closetMiss.wornOnBody', 'Worn on body')
          : mRowCountsAs === 'consumable'
            ? resolveText('widget.gearpack.closetMiss.eatenOnTrip', 'Eaten on the trip')
            : resolveText('widget.gearpack.closetMiss.carriedInPack', 'Carried in pack');
        var mTitle = match
          ? resolveText('widget.gearpack.closetMiss.inClosetNotPacked', 'In your gear closet — not packed. Click Pack to add it.')
          : resolveText('widget.gearpack.closetMiss.notFound', 'Not found in your gear closet. Click to add.') + ' (' + mTypeLabel
            + (mWt ? ' · ~' + _fmtWt(mWt) + ' ' + resolveText('widget.gearpack.closetMiss.typical', 'typical') : '') + ')';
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
            ? '<span class="gp-badge gp-badge-missing" title="' + _esc(m._reason) + '"><span class="gop-b-miss-ico" aria-hidden="true"></span> ' + _esc(_tR('widget.gearPack.advice.notInClosetBadge', 'NOT IN CLOSET')) + '</span>'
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
        // The section decides the caption: `_rowSub` sections by ROLE, so the
        // caption is resolved WITH that section and the two cannot disagree.
        var mSub = _rowSub(match || m, true, canonSubs);
        var mSubTxt = _roleCaption(match || m, m._layer, mSub);
        // Tier row class is exclusive: owned recs tint amber (gp-item-rec),
        // unowned tint purple (gp-item-missing) — never both, or the later
        // CSS rule would win and paint an owned row purple.
        // Popover category chrome (user: item details lacked badges/icons/
        // color grading): the recommendation's OWN category icon + label in
        // the canonical category color, and the subcategory caption in the
        // layer color (same palette as the row's layer strip).
        var mCatKey = m._displayCategory || _catOfItem(match || m);
        var mCatLbl = _catLabel(mCatKey);
        var mCatIco = _catIcon(mCatKey);
        var mCatClr = _catColor(mCatKey);
        // Canonical sub token, NOT the caption: the caption may read 'Sleep pad
        // · Insulation', which names no subcategory and would answer the flat
        // category colour for every sub.
        var mSubClr = _subTint(mCatKey, mSub, m._layer && m._layer.color);
        // The caption under the item name is the SAME subcategory the detail
        // badge states, so it wears the same canonical shade (user request
        // 2026-11-26: "are we using the canonical subcategory tint colors?").
        // Without a stored subcategory the caption is a LAYER label, so the
        // layer colour is the honest tint for it.
        var mCaptionClr = String(mSub || '').trim() ? mSubClr : ((m._layer && m._layer.color) || '');
        // The row CLASS keeps its identity contract: an unowned
        // recommendation is ALWAYS `.gp-item-missing` (purple tint + the
        // pulse + the closest() target the Add-to-Closet flow resolves),
        // while an owned match carries the tint of the tier it states — red
        // for REQUIRED, amber for RECOMMENDED.
        //
        // …AND it carries `is-worn`, from the SAME `mRowCountsAs` the pill
        // above already rendered. It used not to: `mIsWorn` was computed and
        // then read only inside the `title` string, so a recommendation row
        // whose Counts-As is Worn never looked worn — no `.is-worn` class, no
        // `.gp-item.is-worn .gp-weight` underline, nothing that says the
        // weight is on your body and not in the sack. Owned rows have carried
        // it for ever (`isWorn` on the checklist row below), so the omission
        // read as a category rule rather than a gap: a Clothing `Static`
        // (insulation) recommendation is exactly the row that renders as
        // NOT-IN-CLOSET, so it was the layer the user reported as "never worn"
        // — its own pill said Worn while the row said nothing at all.
        // `mIsWorn` is no longer dead: it is the class, the one answer.
        var mRowHtml = '<div class="gp-item' + (match ? ' gp-item-rec' : ' gp-item-missing') + (mIsWorn ? ' is-worn' : '') + '" data-gp-missing="' + _esc(m._name) + '" data-gp-key="' + _esc(mPackKey) + '" data-gp-missing-cat="' + _esc(_catOfItem(match || m)) + '" title="' + _esc(mTitle) + '" style="--gp-layer-color:' + m._layer.color + ';--gp-sub-color:' + mCaptionClr + '">' +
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
          // They sit on the ROW, not on the strip: the strip and the caption
          // are SIBLINGS, and a custom property inherits DOWN a subtree only,
          // so a property set on the strip is out of scope for the caption
          // beside it. On the row both reach it. The caption AND the vertical
          // strip paint `--gp-sub-color`; the derived / plan-added row borders
          // read `--gp-layer-color`.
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
          '<div class="gp-cb" role="checkbox" aria-checked="false" tabindex="0" data-gp-cb-pack="1" aria-label="' + _esc(_gprT('widget.gearpack.packAria', 'Pack {name}').replace('{name}', String(match ? (match.name || match.item) : mDispName))) + ' — ' + _esc(m._reason) + '"></div>' +
          '<div class="gp-info">' +
          // The FIT mark belongs on this row too, not only on the checklist row
          // (:2524). A warning that "this is rated for warmer weather than the
          // trip" is only useful BEFORE the item is packed: it used to appear the
          // moment packing moved the row into the checklist, so the reader learned
          // the beanie was wrong for the trip after committing to it (user report:
          // "why this is showing the risky here badge only when I pack it?").
          // Owned matches only — an unowned suggestion is the engine's own pick.
            '<span class="gp-name"><span class="gp-name-txt">' + _esc(mDispName) + '</span> ' + badgeHtml + (match ? _rowFitBadgeHtml(match, wxCtx, draft) : '') + '</span>' +
            '<span class="gp-sub">' + _esc(_subDisplayLabel(mSubTxt)) + '</span>' +
          '</div>' +
          '<span class="gp-worn-toggle' + mPill.cls + '" data-gp-worn="' + _esc(wornRowKey) + '"' + (!match ? ' data-gp-worn-simple="1"' : '') + ' title="' + _esc(mPill.tip) + '">' + mPill.label + '</span>' +
           '<span class="gp-weight" data-gp-wt-name="' + _esc(mPackKey) + '" data-gp-wt="' + (Number(mWt || 0)) + '">' + (mWt ? (match ? _fmtWt(mWt) : '~' + _fmtWt(mWt)) : '--') + '</span>' +
          '<div class="gp-detail-pop detail-hover gid-pop" hidden>' +
            _detailPopover({
              name: mDispName,
              badgeHtml: badgeHtml,
              closeHtml: '<button type="button" class="dh-close gp-dp-close" data-gp-detail-close aria-label="' + ((typeof _gprT === 'function' && _gprT('widget.gearpack.closeDetails', 'Close details')) || ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.gearpack.closeDetails', 'Close details')) || 'Close details')) + '">' + _giIco('close') + '</button>',
              photoHtml: match ? _popPhotoHtml(match, mCatKey) : _popPhotoHtml(m, mCatKey),
              url: match && match.url,
              // Subcategory moved OUT of the unowned tags row into the
              // colored meta line — it previously rendered twice (tags chip
              // + meta, user: "item details repeats the subcategory").
              tagsHtml: match ? _tagChips(match, _gprT('widget.gearpack.inCloset', 'In closet')) : '<span class="dh-tag">' + _esc(_gprT('widget.gearpack.recommendation', 'Recommendation')) + '</span>',
              tempHtml: _tempChipHtml(match ? match : m),
              // A PACK states what it holds (liters + comfort load), read from
              // the engine's one owner so the row, the ghost and the create
              // dialog cannot disagree about it.
              specHtml: _packSpecHtml(match || m, mDispName),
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
                  (mSubTxt ? '<span class="gid-badge gid-badge-sub" style="color:' + _esc(mSubClr) + ';background:' + _hexA(mSubClr, 0.10) + ';border-color:' + _hexA(mSubClr, 0.30) + ';">' + _giIco('box') + ' ' + _esc(_subDisplayLabel(mSubTxt)) + '</span>' : '') +
                  // Counts-As pill (user request: the item detail was missing the
                  // WORN / CARRY / CONSUMABLE label). It answers the SAME fact the
                  // row's own toggle answers — `mRowCountsAs` above, already
                  // resolved through the one resolver — so the popover can never
                  // describe a different role than the row it opens from. The
                  // vocabulary is `countsAsPill`, the same owner the row pill and
                  // the optimizer popover use, so the three cannot drift; the
                  // `.gid-badge-counts-as` classes it emits are already styled in
                  // the shared popover stylesheet.
                  '<span class="gid-badge gid-badge-counts-as' + mPill.cls + '" title="' + _esc(mPill.tip) + '">' + mPill.label + '</span>' +
                '</div>' +
                '<div class="gid-meta-row"><span class="gid-meta-left">' + _activityChipHtml(match || m) + '</span>' +
                  (mWt ? '<span class="gid-wt">' + (match ? _fmtWt(mWt) : '~' + _fmtWt(mWt)) + '</span>' : '') +
                '</div>' +
                _runStaticNoteHtml(match || m) +
                '<div class="gid-meta-row gid-meta-row--plain"><span class="gid-meta-left">&#9888;&#65039; ' + _esc(m._reason || _gprT('widget.gearpack.autoFlagged', 'Auto-flagged')) + '</span></div>' +
                // A recommendation the user already OWNS (closet match) gets
                // the same green in-your-closet badge as owned rows; truly
                // unowned rows keep the purple NOT-IN-CLOSET badge instead.
                '<div class="gp-dp-foot">' +
                  (match ? '<span class="gid-closet"><span class="gid-closet-ico" aria-hidden="true"></span> ' + _esc(_gprT('panel.gearOptimizer.inYourCloset', 'In your closet')) + '</span>' : '') +
                '</div>',
              actionsHtml:
                // The swap opens the item THIS row shows. A recommendation the
                // closet answers is displayed as the owned item (`match`), so
                // the trigger carries that item's name — the catalog name opened
                // the drawer on a 0 g item the user never sees (user report
                // 2026-11-24: "here it should say the same item I'm trying to
                // swap"). An unmatched recommendation still names the catalog
                // pick, which is exactly what its row says.
                '<button type="button" class="swap gp-dpa gp-dpa-swap" data-gp-missing-swap="' + _esc(match ? (match.name || match.item) : m._name) + '">' + _giIco('swap') + ' ' + _esc(_gprT('widget.gearpack.swap', 'Swap')) + '</button>' +
                (match ? '<button type="button" class="pack gp-dpa gp-dpa-pack" data-gp-pack="' + _esc(match.name || match.item) + '" data-gp-pack-cat="' + _esc(match.category || 'Clothing') + '" data-gp-pack-wt="' + (Number(match.weight || 0)) + '">&#128229; Pack</button>' : (opts.canCreateCloset === false ? '' : '<button type="button" class="add gp-dpa gp-dpa-add" data-gp-action="open-gear-closet">' + _esc(_tt('widget.gearpack.addToCloset', '+ Add to Closet')) + '</button>')) +
                // A RECOMMENDATION IS REMOVABLE TOO (user request 2026-11-30,
                // with the DOM of a recommended Backpack row: "allow me to remove
                // recommended items … from the gear checklist"). Its details
                // offered Swap and Pack only, so a row the engine keeps choosing
                // had no way off the list. The name is the RECOMMENDATION's own
                // (`m._name`, the key the row was drawn from and the one the pack
                // filters removed rows by) — never the closet match the row may be
                // displaying, or the removal would record a different item.
                '<button type="button" class="unpin gp-dpa gp-dpa-remove" data-gp-delete="' + _esc(m._name) + '">' + _giIco('trash') + ' ' + _esc(_gprT('widget.gearpack.remove', 'Remove')) + '</button>'
            }) +
          '</div>' +
        '</div>';
        if (mSub) {
          if (!subBuckets[mSub]) subBuckets[mSub] = { rows: [], missingN: 0, itemsN: 0 };
          // The row joins ONE list per subcategory, keyed by its NAME. It used to
          // be appended to a `missing` string and, once packed, to an `items`
          // string that rendered after it — so ticking a row physically moved it
          // down its section and unticking moved it back (user report: "this is
          // changing the order when I pack and unpack … when we have multiple
          // items for the same subcategory"). A name is a key packing cannot
          // change, so the position is stable in both directions.
          subBuckets[mSub].rows.push({
            k: _normGearName(match ? (match.name || match.item || m._name) : m._name) || _esc(m._name),
            html: mRowHtml,
            missing: !match,
            disp: _normGearName(String(mDispName || m._name || ''))
          });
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
        // — nothing is auto-packed, and a plan row is packed and unpacked with
        // the same tick as gear the user owns (user rule: "we allow to pack and
        // unpack hydration & nutrition items as normal items").
        // A GHOST IS PACKED BY DEFINITION — `_mergeGhostRows` only hands over
        // entries the checklist has not unticked (user report: "Pack all seems
        // to work but doesn't mark the checkboxes as green" — the bulk write
        // registers the placeholder and the row kept drawing an empty tick).
        // Does a PLAN own this row, and what glyph did it write? Asked once: the
        // badge, the frame, the thumbnail and the TICK all state the same row.
        // Hoisted above `isPacked`: whether a ghost means "packed" depends on
        // who wrote it (see the tick below).
        var planOwned = _isPlanOwnedRow(g);
        // A PLAN LINE IS NOT A GEAR ROW (user request 2026-12-11: "we don´t need
        // those checkboxes for those. only the big one. don´t treat the rows after
        // the hydration and nutrition … as normal gear checklist rows … they
        // don´t require that green or pinky red border"). Every row the plan
        // states — a meal the planner picked, the water/electrolyte/pet rows the
        // engine derives, the simulator's mirrored picks — is a read-only LINE:
        // no tick (the section's checkbox packs them all), no layer strip or
        // coloured edge (they are not gear), no Consumable toggle and no weight
        // picker (the planner states both, and this view edits neither).
        var planLineRow = !!(planOwned || g._derivedHydration || g._derivedPlanMeal || g._sandboxRow);
        // A Hydration & Nutrition row is NEVER packed by its own presence. A
        // plan-added placeholder is written so the row EXISTS on the list, not
        // so it counts as in the bag — the ghost used to imply `packed`, which
        // is why a plan meal arrived green-ticked without the user touching it
        // (user request: "do not auto mark as packed automatically those
        // hydration & nutrition items … also allow me to pack and unpack
        // manualy"). The checklist is the only statement that counts for a
        // plan row; every other ghost keeps "a ghost IS a packed placeholder".
        // …and a ghost only implies the tick when the CHECKLIST has not spoken.
        // An adviser add writes the row with its placeholder identity and an
        // explicit `false` (user report: "when adding to the gear checklist do
        // not pack them automatically"), and this fallback read that identity as
        // "in the bag": the row drew a green tick over the checklist's own
        // `false`. A ghost with NO checklist entry is still packed — that is the
        // bulk write's shape, which registers the placeholder for a row it has
        // just ticked.
        var ghostCkKey = _checklistKeyFor(packed, g._name);
        var ghostCkStated = !!ghostCkKey && Object.prototype.hasOwnProperty.call(packed, ghostCkKey);
        // …AND THE PLACEHOLDER IS REGISTERED. `td_gear_packed_missing` is the
        // ghost map a packing write records into (`_setGhostPacked`), so it — not
        // the absence of a checklist key — is what says "a press put this row in
        // the bag". Reading the absence made every re-derived recommendation
        // ghost arrive ticked: after Clear all items the list emptied and one
        // NOT-IN-CLOSET recommendation came back GREEN, over a list that states
        // nothing is packed (user report 2026-12-13: "I clicked on clear all
        // elements of the gear checklist. but this one remains").
        var ghostRegistered = false;
        try { ghostRegistered = _packedKeyHas(_packedKeySet(_getGhostPacked()), g._name); } catch (_) { ghostRegistered = false; }
        // A DERIVED ROW IS TICKED BY ITS SYNC ID, NOT ONLY ITS NAME (user
        // report 2026-12-03: "we have this packed and in our gear checklist
        // but however here it shows [unticked]" — the card read "6/11 packed"
        // while four of those six rows drew no tick). The checklist stores a
        // plan row under its `hyd:water` / `meal:…` key, and the COUNT reads
        // that key (`gearPackChecklistProgress`), while this row tested only
        // its NAME: one press, two answers. The row's own `data-sync-id` is
        // the same key, so ask for it ONCE and let the markup print it.
        var rowSyncId = g._derivedPlanMeal ? ('meal:' + String(g._mealId || g._name || '')) : (g._derivedHydration ? ('hyd:' + String(g._hydKey || '')) : '');
        // A PLAN LINE IS TICKED BY THE SECTION IT MIRRORS, never by its own key
        // (user instruction 2026-12-11: the H&N band "is the whole ROW … we show
        // the subrows for informative purposes only"). One press packs the
        // section, one key states it, and every line draws the same strike — so
        // a partial write can no longer show a half-struck band beside a counter
        // that counted the lines as rows (user report: "only some elements were
        // strikethrough").
        var isPacked = planLineRow
          ? gearPackPlanSectionPacked({ checklist: packed })
          : ((!!rowSyncId && _packedKeyHas(packedKeys, rowSyncId))
            || _packedKeyHas(packedKeys, g._name)
            || (g._ghost === true && !planOwned && !ghostCkStated && ghostRegistered));
        var wtStr = (g.weight != null) ? _fmtWt(Number(g.weight)) : '--';
        // Three-tier badges (user spec): red REQUIRED / yellow RECOMMENDED /
        // purple NOT IN CLOSET — the row tint + border matches the badge.
        // Manual mode recommends nothing (optimizer parity: the matrix shows
        // no rec badges on owned picks either), so the yellow RECOMMENDED
        // badge + its row tint are suppressed there.
        var badgeHtml = '';
        var tierCls = '';
        // Does a PLAN own this row, and what glyph did it write? Asked once: the
        // badge, the frame and the thumbnail all state the same row.
        var planIco = (planOwned && !g.icon) ? _planRowIcon(g) : '';
        // …and a DERIVED hydration row states its own glyph from the engine key
        // even when the plan recorded none for it: without this it fell through
        // to the CATEGORY glyph, so the pack drew 🍳 (Cook & Hydration) on the
        // row the planner draws as 💧 (user report: "the gear checklist's emoji
        // is wrong, the meal planner's row is the correct one (water drop)").
        // The row and its detail popover both read `planIco`, so they agree.
        // The glyph table itself belongs to the pack's owner
        // (`_derivedHydrationGlyph`), because the dead-weight tab and its popover
        // resolve their visual through Core too — a second copy here is how the
        // same row would draw 💧 on the checklist and 🍳 one tab over.
        if (!planIco && !g.icon && g._derivedHydration) {
          planIco = _derivedHydrationGlyph(g._hydKey);
        }
        // …AND A STORED PLAN ROW DRAWS ITS FAMILY GLYPH TOO. `_hydKey` is a mark
        // only a row the pack CALCULATED this paint carries; a plan row read
        // back from `td_gear_checklist` has its amount in its NAME and no key,
        // so it fell through to the CATEGORY glyph — 🍳 on Electrolyte Tabs and
        // on Pet Water, while the planner draws 🧂 and 🐕 for the same rows
        // (user report 2026-11-30: the two rows added by the plan had no badge
        // and no glyph of their own). The family is in the name.
        if (!planIco && !g.icon && planOwned && !g._derivedHydration) {
          planIco = _derivedHydrationGlyph(gearPackHydrationKeyForName(g._name || g.name || g.item));
        }
        // …and HOW MANY of it the plan picked. A meal chosen twice is one row
        // weighing two servings, which the weight alone cannot say (user
        // request: "I was expecting to see Trail mix & jerky x 2"). The count
        // rides beside the name, where the other facts about the row live.
        var planQty = planOwned ? _planRowQty(g) : 0;
        // A COUNT-shaped derived row states its number in its own name
        // ("Electrolyte Tabs x2"): the checklist states an amount and never edits
        // one — no plan row carries a stepper any more (user request: "do not allow
        // to change units from the gear checklist (remove those - and + buttons)"),
        // so the weight cell below must not promise one.
        var derivedQty = planOwned ? _derivedRowQty(g) : 0;
        if (planQty < derivedQty) planQty = derivedQty;
        // …and NO STEPPER ON THE ROW (user request: "do not allow to change units
        // from the gear checklist (remove those - and + buttons)"). The checklist
        // is where the bag is packed, not where the plan is edited: its × n is a
        // STATEMENT of the amount, and the one control that changes it is the
        // planner's own pack row (`hnp-pack-adj-btn`). A press here could not rename
        // the row in place either — a derived row carries its amount in its NAME,
        // and a meal row would give one number two writers.
        var planQtyTip = _tt('widget.gearpack.qtyChipTip', 'This row carries {n} servings — change the amount in the meal planner').replace('{n}', String(planQty));
        var planQtyAria = _tt('widget.gearpack.qtyChipAria', '{n} servings').replace('{n}', String(planQty));
        var planQtyChip = '<span class="gp-qty" title="' + _esc(planQtyTip) + '" aria-label="' + _esc(planQtyAria) + '">&times;&nbsp;' + planQty + '</span>';
        // THE CHIP IS FOR A PLAN MEAL, whose name is only the item's: a meal
        // picked twice weighs two servings and nothing else on the row says so
        // ("Trail mix & jerky × 2"). A derived row already states its count in
        // its OWN NAME ("Electrolyte Tabs x2"), so a chip beside it said the same
        // number twice (user report: "we are repeating the x2 twice").
        var planQtyHtml = (!g._derivedHydration && planQty > 0) ? planQtyChip : '';
        // …AND WHAT THE NEXT STOP SUPPLIES (user request 2026-12-09: the
        // checklist carried "Water Carry 6.7L" while the planner said "pack 3 L
        // · gather 7.7 L"). The row now carries the packed figure, so the
        // gathered half rides beside the name rather than only in the planner.
        var planGather = planOwned ? _planRowGather(g) : null;
        var gatherHtml = '';
        if (planGather) {
          // "Gather during the trip", not a bare "gather 7.7 L" (user request
          // 2026-12-10): the old chip read as an instruction to go and do it
          // now, and the amount alone did not say when.
          var gatherTxt = _tt('widget.gearpack.gatherChip', 'Gather during the trip · {n} {unit}')
            .replace('{n}', planGather.g).split('{unit}').join(planGather.u);
          var gatherTip = _tt('widget.gearpack.gatherChipTip',
            'The bag carries what one leg can — pick up {n} {unit} at the next resupply stop')
            .replace('{n}', planGather.g).split('{unit}').join(planGather.u);
          gatherHtml = '<span class="gp-gather" title="' + _esc(gatherTip)
            + '" aria-label="' + _esc(gatherTip) + '">' + _esc(gatherTxt) + '</span>';
        }
        if (g._derivedHydration) {
          badgeHtml = _hydrationBadgeHtml();
          // `gp-item-auto` is the derived-row selector in the DOM (alongside
          // `data-gp-derived-hydration`). Its CSS rule draws a solid border in
          // the row's own --gp-layer-color (user request: derived rows were the
          // only rows with no border); the cyan badge above stays the mark that
          // the row is plan-calculated rather than owned gear.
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
        // A PLAN's row that is NOT a placeholder (a meal still unticked, so no
        // ghost was ever written) states its author too. It read as an ordinary
        // closet-less row with no badge at all, which is how a planner meal
        // looked like something the user had added by hand.
        else if (planOwned) {
          badgeHtml = _planAddedBadgeHtml();
          tierCls = ' gp-item-planadded';
        }
        // ONLY the engine's PICK is badged — see `_packedRowBadges`. An
        // OPTIONAL row is the compatible alternative for a layer, so it reaches
        // this chain and leaves it bare: the reader put it there, the engine did
        // not pick it, and the same ✨ on both made one glyph say two things.
        // AN OPTIONAL ROW IS AN ALTERNATIVE, NOT THE PICK — its own chip, and
        // its own tint, so the two tiers cannot read the same.
        else if (_rowPickTierCurrent(g)) {
          // ✨ says the AUTOFILL wrote the row; OPTIONAL says what its catalogue
          // tier is. Two statements, so an optional pick wears both (user
          // direction 2026-12-02). A required layer whose current plan badge is
          // RECOMMENDED never wears Optional from a stale record (see
          // `_rowPickTierCurrent`).
          badgeHtml = _recBadge()
            + (_rowPickTierCurrent(g) === _tierWord('OPTIONAL') ? _optionalBadgeHtml() : '');
          tierCls = ' gp-item-rec';
        }
        else if (_wearsRecMark(g)) {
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
        // Read the row's SECTION first: `_rowSub` sections by ROLE, so the
        // caption resolved with it cannot state a filing the row is not
        // standing under.
        var gSub = _rowSub(g, false, canonSubs);
        var subTxt = _roleCaption(g, lyr, gSub);
        var gDispName = _locSuggestName(g._name);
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
        // ONE CONTROL, ONE WORD AT A TIME (user request 2026-11-29: simplify the
        // checklist). Carry is the default for most rows, so printing the word on
        // every one of them was the loudest text in the list saying the least —
        // the two states that actually MOVE grams keep their word, and the
        // default keeps the same button, its glyph and its accessible name (the
        // tooltip that explains the weight effect). The control itself is not
        // hidden: it is the only way to reclassify a row from here.
        var countsAsFace = (countsAsType === 'carry') ? countsAsP.icon : countsAsP.label;
        // A REAL BUTTON: this was a `<span data-gp-worn>` — clickable, but with no
        // role, no tabindex and no key handling, so the control that decides which
        // WEIGHT BUCKET a row counts in was unreachable from a keyboard.
        var wornBtnHtml =
          '<button type="button" class="gp-worn-toggle' + countsAsP.cls + '" data-gp-worn="' + _esc(g._name) + '" title="' + _esc(countsAsP.tip) + '" aria-label="' + _esc(countsAsP.tip) + '">' +
            countsAsFace +
          '</button>';

        // Popover category chrome (user: item details lacked badges/icons/
        // color grading): category icon + label in the canonical category
        // color, and the subcategory in the canonical subcategory shade
        // (GearTaxonomy.subColor) — the row caption paints the same shade via
        // --gp-sub-color. Real item tags stay in the tags row; the subcategory is
        // NO LONGER the no-tags fallback chip (it would repeat the meta line).
        var gCatKey = _catOfItem(g);
        var gCatLbl = _catLabel(gCatKey);
        var gCatIco = _catIcon(gCatKey);
        var gCatClr = _catColor(gCatKey);
        var gSubClr = _subTint(gCatKey, gSub, lyr && lyr.color);
        // Same contract as the recommendation row above: the caption is a
        // subcategory name, so it wears the canonical subcategory shade; a row
        // captioned by a LAYER label keeps that layer's colour instead.
        var gCaptionClr = String(gSub || '').trim() ? gSubClr : ((lyr && lyr.color) || '');
        var gHasRealTags = (Array.isArray(g.tags) && g.tags.length > 0)
          || (typeof g.tags === 'string' && String(g.tags).trim() !== '');
        var gSyncId = rowSyncId;
        var gRowHtml = '<div class="gp-item' + tierCls + (planLineRow ? ' gp-item--plan' : '') + (isPacked ? ' gp-checked' : '') + (isWorn ? ' is-worn' : '') + '" data-gp-item="' + _esc(g._name) + '"' + (g._sandboxRow ? ' data-gp-plan-sim="1"' : '') + (g._derivedHydration ? ' data-gp-derived-hydration="1"' : '') + (g._derivedPlanMeal ? ' data-gp-plan-meal="1"' : '') + (gSyncId ? ' data-sync-id="' + _esc(gSyncId) + '"' : '') + (planLineRow ? ' data-gp-counts-as="consumable"' : '') + ' style="--gp-layer-color:' + lyr.color + ';--gp-sub-color:' + gCaptionClr + '">' +
          // Both colours travel as custom properties (see the missing-item row
          // above): the strip and the caption paint `--gp-sub-color`, the
          // derived / plan-added row borders read `--gp-layer-color` — no
          // hand-written per-layer rule that can drift from LAYERS.
          (planLineRow ? '' : '<span class="gp-layer-strip" data-gp-layer="' + lyr.cls + '"></span>') +
          // ONE owner for "what does this item look like": `_itemVisual`
          // resolves photo → emoji/icon → category glyph, and accepts every
          // photo key the closet stores (photo/imgUrl/imageUrl/image) rather
          // than `photo` alone. The row hand-rolled its own <img> from
          // `g.photo` only, so an item whose picture lived under another key —
          // or which had an emoji and no photo — showed the 🎒 category glyph
          // on a row the user owns (user report). The popover below now reads
          // the SAME resolution, so a row and its own detail card cannot show
          // two different pictures of one item.
          '<span class="gp-thumb">' + _itemVisual(g, gCatKey, { cls: 'gp-item-visual', icon: planIco }) + '</span>' +
          // Named, like its sibling two blocks up (the recommendation row
          // `data-gp-cb-pack`): a `role="checkbox"` with no accessible name is an
          // unnamed control to a screen reader, and this row shipped one on
          // every pack item.
          // THE NAME STATES THE ACTION THE PRESS TAKES (checked row → "Unpack"):
          // a checkbox announced as "Pack X" while it is already ticked asked a
          // screen-reader user for the opposite of what the press does.
          // A MIRRORED ROW HAS NO TICK. `_sandboxRow` marks a plan row read from
          // the SCENARIO's own bucket (the dashboard's picks), so the band states
          // the same plan the Hydration & Nutrition card does. It is a mirror,
          // not a packing instruction — a simulation never becomes a checklist
          // row (AGENTS.md §8) — so the control a tick would write through is not
          // drawn at all, and the row says where its amount comes from.
          (planLineRow
            // NO BOX AT ALL (user request 2026-12-11): an empty mirror square was
            // still read as a checkbox. The section's one tick is the control.
            ? ''
            : '<div class="gp-cb" role="checkbox" aria-checked="' + (isPacked ? 'true' : 'false') + '" tabindex="0" data-gp-cb="" aria-label="' + _esc((isPacked
              ? _gprT('widget.gearpack.unpackAria', 'Unpack {name}')
              : _gprT('widget.gearpack.packAria', 'Pack {name}')).replace('{name}', String(gDispName == null ? '' : gDispName))) + '">' +
              (isPacked ? '<span class="gp-cb-check">&#10003;</span>' : '') +
            '</div>') +
          '<div class="gp-info">' +
            // THE BAND ALREADY SAYS THESE ROWS ARE THE PLAN'S (user request
            // 2026-12-11: "how can we simplify and remove duplicated data?"):
            // the per-line fork glyph repeated the section head's own icon on
            // every meal. `planLineRow` is the row's plan-line truth, so the
            // badge goes with the band rather than with a stored mark that a
            // row written by the plan may not carry.
            '<span class="gp-name"><span class="gp-name-txt">' + _esc(gDispName) + '</span> ' + ((planLineRow || planOwned || g._derivedHydration) ? '' : badgeHtml) + _rowFitBadgeHtml(g, wxCtx, draft) + planQtyHtml + gatherHtml + '</span>' +
            '<span class="gp-sub">' + _esc(_subDisplayLabel(subTxt)) + '</span>' +
          '</div>' +
          (planLineRow ? '' : wornBtnHtml) +
          // A plan-derived row's WEIGHT is the amount baked into its NAME ("Water
          // Carry 2.8L"), and the planner rewrites both together. Offering the
          // inline weight picker here let a hand set 3000 g on a row still called
          // "2.8L" — and the next plan sync renamed it back to the plan's figure,
          // silently discarding the edit. The cell states the plan's number and
          // names the planner as the place that changes it: no plan row carries a
          // stepper any more, so the cell must never promise one.
          (planLineRow
            // NOT FOCUSABLE, NOT A CONTROL (user request 2026-12-11: "make the
            // subrows inert"). The line states the plan's figure; the sentence
            // that names its owner rides on the text itself, so a tab stop here
            // only put a "control" in the keyboard path that does nothing.
            ? '<span class="gp-weight gp-weight--plan" title="' + _esc(_tt('widget.gearpack.planWeightTipPlanner', 'Set by your Hydration & Nutrition plan — change the amount in the meal planner')) + '" aria-label="' + _esc(_tt('widget.gearpack.planWeightTipPlanner', 'Set by your Hydration & Nutrition plan — change the amount in the meal planner')) + '">' + wtStr + '</span>'
            // A REAL BUTTON (user request 2026-11-29: the audit found the weight
            // picker was a `<span>` — mouse-only). Styled as the same dashed
            // figure, so the row looks unchanged.
            : '<button type="button" class="gp-weight" data-gp-wt-name="' + _esc(g._name) + '" data-gp-wt="' + (Number(g.weight) || 0) + '" aria-label="' + _esc(_tt('widget.gearpack.editWeightAria', 'Edit the weight of {name}').replace('{name}', String(gDispName == null ? '' : gDispName))) + '">' + wtStr + '</button>') +
          '<div class="gp-detail-pop detail-hover gid-pop' + (planLineRow ? ' gp-detail-pop--plan' : '') + '" hidden>' +
            _detailPopover({
              name: gDispName,
              // ONE DETAIL HOST FOR A PLAN LINE (user request 2026-12-11): the
              // card repeated the row's own name, category, face and a static
              // “Any temp” bar — 40 stacked gradient stops per meal — plus a
              // pack spec and actions that a plan row does not have (its amount
              // belongs to the meal planner). What is left is the facts the row
              // does not print: the canonical category/sub badges, the counts-as
              // role and the weight. Same shell, so the open/close behaviour and
              // focus handling are the ones already tested.
              // The popover is the ONE place a plan row names the plan that set
              // its amount (the row itself no longer carries the glyph — the
              // band's head already says whose band it is), so this badge stays.
              badgeHtml: badgeHtml,
              closeHtml: '<button type="button" class="dh-close gp-dp-close" data-gp-detail-close aria-label="' + ((typeof _gprT === 'function' && _gprT('widget.gearpack.closeDetails', 'Close details')) || ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.gearpack.closeDetails', 'Close details')) || 'Close details')) + '">' + _giIco('close') + '</button>',
              photoHtml: planLineRow ? '' : _popPhotoHtml(g, gCatKey, { icon: planIco }),
              url: planLineRow ? '' : g.url,
              tagsHtml: (!planLineRow && gHasRealTags) ? _tagChips(g, subTxt) : '',
              tempHtml: planLineRow ? '' : _tempChipHtml(g),
              // A ghost (packed, not in the closet) resolves its pack spec from
              // the catalogue row the name came from — the same figures its
              // "+ Add to Closet" dialog is prefilled with.
              specHtml: planLineRow ? '' : _packSpecHtml(g, gDispName),
              // Category + subcategory BADGES (same treatment as the
              // optimizer popover): category in the canonical category
              // color, sub in the layer strip color + its icon. Weight
              // moves to the RIGHT in the bigger display font; brand stays
              // left. Owned rows close with the green in-your-closet badge.
              metaHtml:
                '<div class="gid-tax">' +
                  '<span class="gid-badge gid-badge-cat" style="color:' + _esc(gCatClr) + ';background:' + _hexA(gCatClr, 0.12) + ';border-color:' + _hexA(gCatClr, 0.35) + ';">' + gCatIco + ' ' + _esc(gCatLbl) + '</span>' +
                  (subTxt ? '<span class="gid-badge gid-badge-sub" style="color:' + _esc(gSubClr) + ';background:' + _hexA(gSubClr, 0.10) + ';border-color:' + _hexA(gSubClr, 0.30) + ';">' + _giIco('box') + ' ' + _esc(_subDisplayLabel(subTxt)) + '</span>' : '') +
                  // Counts-As pill (user request: the item detail was missing the
                  // WORN / CARRY / CONSUMABLE label). `countsAsType` is the SAME
                  // resolver the row's own pill uses two blocks up, so the popover
                  // cannot describe a different role than the row it opens from,
                  // and `countsAsPill` is the single owner of the three words.
                  '<span class="gid-badge gid-badge-counts-as' + countsAsP.cls + '" title="' + _esc(countsAsP.tip) + '">' + countsAsP.label + '</span>' +
                '</div>' +
                // THE FACTS BAND USES THE PANEL'S WIDTH (user request 2026-12-13:
                // "improve and reorder the layout a bit, make better use of the
                // space"). Three boxed rows stacked the weight at the bottom of
                // a tall card; the weight is the number the reader came for, so
                // it rides the activity row, and the brand is one quiet caption
                // under it instead of a box of its own.
                '<div class="gid-meta-row"><span class="gid-meta-left">' + _activityChipHtml(g) + '</span>' +
                  '<span class="gid-wt">' + wtStr + '</span>' +
                '</div>' +
                _runStaticNoteHtml(g) +
                (g.brand ? '<div class="gid-meta-row gid-meta-row--plain"><span class="gid-meta-left">' + _giIco('tag') + ' ' + _esc(g.brand) + '</span></div>' : '') +
                // OWNED rows only. A ghost IS a packed NOT-IN-CLOSET
                // placeholder, so this line contradicted the NOT IN CLOSET badge
                // printed directly above it in the same popover — measured on
                // the built app, every packed placeholder read "NOT IN CLOSET"
                // and "In your closet" at once. The sibling sites already guard
                // this (the recommendation row on `match`, the quick-add row
                // because its subject IS a closet candidate); this copy was the
                // one that never got the guard.
                // A DERIVED Hydration & Nutrition row comes from the plan, not
                // from the closet, so it has no closet record to claim (user
                // request: hide "In your closet" on a plan-derived row).
                '<div class="gp-dp-foot">' +
                ((g._ghost || g._derivedHydration) ? '' : '<span class="gid-closet"><span class="gid-closet-ico" aria-hidden="true"></span> ' + _esc(_gprT('panel.gearOptimizer.inYourCloset', 'In your closet')) + '</span>') +
                // MUST items explain WHY (user: "if an item is a must we need
                // to add to the item details the reason"). Ghost-packed
                // essentials carry _must; owned rows carry the rules badge.
                ((g._badge === _tierWord('RECOMMENDED') || g._must === true) ? '<span class="dh-reason">' + _giIco('alert') + ' ' + _esc(_mustReason(g, wxCtx)) + '</span>' : '') +
                '</div>',
              // A PLAN-added row has no closet record behind it to swap and
              // nothing this pack owns to show in Full Details: both buttons
              // opened surfaces about an item that does not exist yet (user
              // request: "in the items details don't show the SWAP or full
              // details buttons"). Remove and Add to Closet stay.
              // AUTHORSHIP for the actions too, not just the badge: these two
              // read `_planSource` alone, so a plan row whose ghost predates the
              // marker (or was written without it) offered Swap and Full Details
              // on a closet record that does not exist. A DERIVED row is the
              // same case: its amount and name are owned by the meal planner, so
              // the gear item dialog has nothing to open (user request: hide Full
              // Details on a Hydration & Nutrition row).
              // Checklist popover: no "Full Details" CTA here (user request 2026-12-13)
              // — the popover already shows the details and the row actions; the
              // extra jump is noise in the gear checklist context.
              fullHtml: '',
              actionsHtml:
                // ONE rule for a Hydration & Nutrition row: NO actions. Every
                // button here was wrong for one — Swap asked the closet for a
                // substitute of a row the plan computes (and the next sync
                // renamed the choice away); ✏️ Edit opened a dialog whose save
                // could not change the row; "+ Add to Closet" offered to own a
                // name whose amount the planner owns; the "Set in the meal
                // planner" note only restated that. The plan row's OWN controls
                // are the tick and the −/+ steppers, and the full plan lives in
                // the panel (user request: "dont show those options if its a
                // hidratation & nutrition item"). Authorship is asked through
                // `_isPlanOwnedRow` — `_planSource` alone missed rows written
                // before that marker existed. The Remove fallback stays for the
                // one case with no planner to send the reader to.
                ((planLineRow || planOwned || _isPlanOwnedRow(g))
                  ? (_planRowsEditableElsewhere()
                    ? ''
                    : '<button type="button" class="unpin gp-dpa gp-dpa-remove" data-gp-delete="' + _esc(g._name) + '">' + _giIco('trash') + ' ' + _esc(_gprT('widget.gearpack.removeFromList', 'Remove from list')) + '</button>')
                  // A row the USER packs: Swap asks the closet for a
                  // substitute; a ghost (packed NOT-IN-CLOSET placeholder) has
                  // no closet record, so it is promoted instead of edited
                  // (user review: "when a new closet item is created from a
                  // ghost via '+ Add to Closet', reuse the ghost name and delete
                  // the ghost map entry immediately"); an owned row is edited;
                  // Remove takes it out of the pack.
                  : '<button type="button" class="swap gp-dpa gp-dpa-swap" data-gp-swap="' + _esc(g._name) + '">' + _giIco('swap') + ' ' + _esc(_gprT('widget.gearpack.swap', 'Swap')) + '</button>' +
                    (g._ghost
                      ? (opts.canCreateCloset === false
                        ? ''
                        : '<button type="button" class="add gp-dpa gp-dpa-add" data-gp-action="open-gear-closet">' + _esc(_tt('widget.gearpack.addToCloset', '+ Add to Closet')) + '</button>')
                      : '<button type="button" class="edit gp-dpa gp-dpa-edit" data-gp-edit="' + _esc(g._name) + '">' + _giIco('edit') + ' ' + _esc(_gprT('common.edit', 'Edit')) + '</button>') +
                    '<button type="button" class="unpin gp-dpa gp-dpa-remove" data-gp-delete="' + _esc(g._name) + '">' + _giIco('trash') + ' ' + _esc(_gprT('widget.gearpack.removeFromList', 'Remove from list')) + '</button>')
            }) +
          '</div>' +
        '</div>';
        // Every row with a canonical sub buckets into its gp-sub-sec — the
        // plan-derived rows (Water Carry, Food Rations, Electrolyte Tabs)
        // included. They used to be forced flat, which left them sitting
        // OUTSIDE any section while the empty-sub chip row below still offered
        // "✚ Hydration" / "✚ Food" for the very subs those rows name: the group
        // read as both populated and empty at once (user report: inconsistent
        // Water Carry / Food / Electrolyte rows). Their subcategory already
        // carries the section (_rowSub matches the caption token first), so
        // they land beside their siblings and the chip row drops their subs.
        // Provenance beats the subcategory: a row the Hydration & Nutrition
        // plan wrote goes into the plan band, so the gear sections hold only
        // gear. Its sub still counts as POPULATED, otherwise the empty-sub chip
        // row below would offer "✚ Hydration" for a sub this band visibly
        // fills — the exact "populated and empty at once" contradiction the
        // earlier bucketing fix removed, reintroduced in the other direction.
        // A ROW THE PLAN OWNS IS NOT A ROW OF THE LIST (user request
        // 2026-12-12: "DO NOT create gear checklist rows … this section doesn't
        // count as part of the gear checklist total … it doesn't count when we
        // pack all or unpack"). The band is drawn from the plan mirror below,
        // so a plan row still stored by an earlier build draws NOTHING here.
        if (planOwned || g._derivedHydration) {
          // (unreachable for new packs: `syncPlanRows` no longer writes these)
          // Into the ONE plan section, never into this gear group. Derived rows
          // (Water Carry, tabs, the pets' rows) mirror the card's "Hydration &
          // essentials" block; every other plan row is a meal or a snack.
          //
          // …WHICH BLOCK, though? This asked `_derivedHydration` alone — a mark
          // only a row CALCULATED this paint carries — so a plan row that came
          // from STORAGE (the planner's write, a ghost, a leftover) landed under
          // "Meals" even when it was Electrolyte Tabs or Pet Water (user report
          // 2026-11-30: "why the 2 last rows were added to the gear checklist"
          // over two hydration rows listed as meals). `gearPackPlanSectionOrder`
          // is the plan's OWN row order — 0 is a meal, 1..N are the hydration
          // families — which is the split the planner card itself draws.
          // A RECORD, never a drawn row: this is the PLAN's statement for the
          // trip, so it enters the mirror band as data and carries no tick, no
          // weight of its own and no place in the totals (user request
          // 2026-12-12). `syncPlanRows` no longer writes these into the
          // checklist, but a row a planner pass derived this paint is the same
          // statement, so both feed the band.
          var planName = String(g._name || g.name || g.item || '');
          var planGrams = Math.round(Number(g.weight != null ? g.weight : (g.wt != null ? g.wt : g.grams)) || 0);
          var planGather = _planRowGather(g);
          var planHydKey = '';
          try { planHydKey = gearPackHydrationKeyForName(planName) || ''; } catch (_) { planHydKey = ''; }
          var planRank = gearPackPlanSectionOrder(g);
          var planEntry = {
            rank: planHydKey ? (planRank || 99) : 0,
            name: planName,
            // The planner card's own mark for this row, so the mirror and the
            // card show the same icon (user report 2026-12-12: the mirror rows
            // had no icon of their own). A derived meal row carries its own
            // icon (mealPlanRows / the trip gate's plan); reading only the
            // pack's recorded icon left every meal on the generic bowl.
            icon: String(g.icon || g.emoji || '').trim() || _planRowIcon(g) || '',
            grams: planGrams,
            qty: _planRowQty(g),
            gather: planGather ? planGather.g : '',
            gatherUnit: planGather ? planGather.u : 'L',
            hydKey: planHydKey,
            glyph: _planMirrorGlyph(planHydKey)
          };
          // A KEY IS NOT A NAME (user report 2026-12-12: the band's first row read
          // "bakedoatflapjack", with no amount and no meal mark). An older build
          // stored the plan's rows by their normalized key; the plan states a
          // readable name, so a key-shaped row draws nothing here and the
          // mirror's own row for that meal stands in its place.
          if (planName && planName !== _normGearName(planName)) {
            if (planHydKey) planHydList.push(planEntry);
            else planFoodList.push(planEntry);
            var planBaseSeen2 = '';
            try { planBaseSeen2 = _planNameBase(planName) || _normGearName(planName); } catch (_) { planBaseSeen2 = _normGearName(planName); }
            if (planBaseSeen2) _planDrawnBases[planBaseSeen2] = true;
          }
        } else if (gSub) {
          if (!subBuckets[gSub]) subBuckets[gSub] = { rows: [], missingN: 0, itemsN: 0 };
          subBuckets[gSub].rows.push({ k: _normGearName(g._name) || _esc(g._name), html: gRowHtml, missing: false, disp: _normGearName(String(gDispName || g._name || '')) });
          subBuckets[gSub].itemsN++;
        } else {
          flatRows += gRowHtml;
        }
      }

      // Removed-recommendation placeholder rows intentionally not rendered
      // (toast undo already provides recovery; user request 2026-12-13).

      // Render the canonical subcategory sections in taxonomy order. Rows
      // inside a section are ordered by NAME (see the emit below), not by
      // recommendation-vs-owned: that split moved a row the moment it was packed.
      // The "+ Add gear" chip row renders at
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
          if (bucket && bucket.rows && bucket.rows.length) {
            // Dedupe: a missing rec and an owned item can represent the same
            // thing under different names (e.g. "Buff / Neck Gaiter" vs "Braga
            // de cuello"). Keep non-missing over missing; drop missing rows whose
            // normalized display name matches an owned row.
            var _ownedKeys = {};
            var _ownedDisps = {};
            for (var _di = 0; _di < bucket.rows.length; _di++) {
              var _dr = bucket.rows[_di];
              if (!_dr || _dr.missing) continue;
              if (_dr.k) _ownedKeys[_dr.k] = true;
              if (_dr.disp) _ownedDisps[_dr.disp] = true;
            }
            var _seenKeys = {};
            var _seenDisps = {};
            var _deduped = [];
            for (var _dj = 0; _dj < bucket.rows.length; _dj++) {
              var _dr2 = bucket.rows[_dj];
              if (!_dr2) continue;
              if (_dr2.missing && _dr2.disp && _ownedDisps[_dr2.disp]) continue;
              if (_dr2.missing && _dr2.k && _ownedKeys[_dr2.k]) continue;
              if (_dr2.k && _seenKeys[_dr2.k]) {
                // same key: prefer non-missing
                if (!_dr2.missing) {
                  for (var _dk = 0; _dk < _deduped.length; _dk++) {
                    if (_deduped[_dk].k === _dr2.k) {
                      var _oldK = _deduped[_dk];
                      if (_oldK.disp && _oldK.disp !== _dr2.disp) delete _seenDisps[_oldK.disp];
                      _deduped[_dk] = _dr2;
                      if (_dr2.disp) _seenDisps[_dr2.disp] = true;
                      break;
                    }
                  }
                }
                continue;
              }
              if (_dr2.disp && _seenDisps[_dr2.disp]) {
                // same display name: prefer non-missing
                if (!_dr2.missing) {
                  for (var _dk2 = 0; _dk2 < _deduped.length; _dk2++) {
                    if (_deduped[_dk2].disp === _dr2.disp) {
                      var _oldD = _deduped[_dk2];
                      if (_oldD.k && _oldD.k !== _dr2.k) delete _seenKeys[_oldD.k];
                      _deduped[_dk2] = _dr2;
                      if (_dr2.k) _seenKeys[_dr2.k] = true;
                      break;
                    }
                  }
                }
                continue;
              }
              if (_dr2.k) _seenKeys[_dr2.k] = true;
              if (_dr2.disp) _seenDisps[_dr2.disp] = true;
              _deduped.push(_dr2);
            }
            // ONE order for a subcategory, independent of packed state: the rows
            // are sorted by name rather than "recommendations first, owned after",
            // because that split is exactly what let a packed row jump position.
            // `sort` is stable, so two rows that normalize to one name keep the
            // order they were pushed in.
            var ordered = _deduped.slice().sort(function (a, b) {
              return String(a.k).localeCompare(String(b.k));
            });
            html += '<div class="gp-sub-sec" data-gp-sub="' + _esc(sLabel) + '">' +
              ordered.map(function (r) { return r.html; }).join('') +
            '</div>';
          } else {
            // Only empty subcategories need an add chip. Populated ones are
            // already visible above, so listing them again makes the row
            // look like a duplicate category index.
            // The ATTRIBUTE stays the canonical token (it names what will be
            // added); only what the reader sees is translated.
            addChips += '<button type="button" class="gp-sub-chip" data-gp-add-sub="' + _esc(sLabel) + '" title="' + _esc(_gprT('widget.gearpack.addGearTo','Add gear to {name}').replace('{name}', _subDisplayLabel(sLabel))) + '" aria-label="' + _esc(_gprT('widget.gearpack.addGearTo','Add gear to {name}').replace('{name}', _subDisplayLabel(sLabel))) + '">&#10010; ' + _esc(_subDisplayLabel(sLabel)) + '</button>';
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
          ' title="' + _esc(_gprT('widget.gearpack.addGearTo','Add gear to {name}').replace('{name}', catLabel)) + '"' +
          ' aria-label="' + _esc(_gprT('widget.gearpack.addGearTo','Add gear to {name}').replace('{name}', catLabel)) + '">&#10010; ' + _esc(_gprT('widget.gearpack.addGear','Add gear')) + '</button>' +
        '</div>';
      }
      html += flatRows;
      html += '</div></div>';
    }
    // The plan section is ONE block AFTER the gear groups (user request
    // 2026-11-22: "put the Hydration & Nutrition Planner section last in that
    // gear checklist, usually after the other sections") — the checklist's own
    // mirror of the planner card, read once you have seen the gear. A category
    // filter hides it with the groups it does not match, exactly as the
    // per-group band did.
    //
    // …and the PLAN's own filter shows it ALONE: its pill names a provenance,
    // not a category, so no gear group belongs under it (user request
    // 2026-11-23: "include the hydratation and nutrition pill too (last)").
    // What the pill states is what the band carries — and a band the plan's
    // plugin has stood down carries nothing, so the pill does not exist either.
    // THE BAND READS IN THE PLANNER CARD'S ORDER (user request 2026-12-08:
    // "order this rows in the same order as we have it in the hydration and
    // nutrition on this trip card"). Rows were appended while the checklist
    // walked its CATEGORIES, so the pets' rows (Companion) landed above Water
    // Carry and the tabs (Cook & Hydration) and the band listed a different
    // order than the card it mirrors. `gearPackPlanSectionOrder` is the plan's
    // own family order; ties keep checklist order (the sort is stable).
    // THE BAND IS READ FROM THE PLAN (user request 2026-12-12). `td_gear_plan_rows`
    // is what the planner writes for THIS trip, so a fresh trip states its plan
    // with no checklist row created for it — and a stored plan row an earlier
    // build left behind is no longer the source of what the band says.
    (function () {
      var mirror = [];
      try { mirror = gearPackPlanMirrorRows() || []; } catch (_) { mirror = []; }
      for (var mi = 0; mi < mirror.length; mi++) {
        var mr = mirror[mi] || {};
        var mName = String(mr.name || '').trim();
        if (!mName) continue;
        var mBase = '';
        try { mBase = _planNameBase(mName) || _normGearName(mName); } catch (_) { mBase = _normGearName(mName); }
        // One row per base: a base this paint already drew is not restated,
        // and two spellings of one base are one row with a stale amount.
        if (mBase && (_planDrawnBases[mBase] || _planMirrorSeen[mBase])) continue;
        if (mBase) _planMirrorSeen[mBase] = true;
        var mHydKey = '';
        try { mHydKey = gearPackHydrationKeyForName(mName) || ''; } catch (_) { mHydKey = ''; }
        var mRank = 0;
        try { mRank = gearPackPlanSectionOrder(mName) || 0; } catch (_) { mRank = 0; }
        var mEntry = {
          rank: mHydKey ? (mRank || 99) : 0,
          name: mName,
          icon: String(mr.icon || ''),
          grams: Math.round(Number(mr.grams) || 0),
          qty: Math.round(Number(mr.qty) || 0),
          gather: mr.gather ? String(mr.gather) : '',
          gatherUnit: mr.gatherUnit || 'L',
          hydKey: mHydKey,
          glyph: _planMirrorGlyph(mHydKey)
        };
        if (mHydKey) planHydList.push(mEntry);
        else planFoodList.push(mEntry);
      }
    })();
    // ONE ROW PER PLAN FAMILY (user report 2026-12-12: the band listed "Water
    // Carry 3.0L" AND "watercarry35l", "Electrolyte Tabs x6" AND
    // "electrolytetabsx6", "Pet Food 0.13kg" AND "petfood013kg"). A derived row
    // carries the plan's readable name; the stored mirror can also hold a slug
    // written from a normalized key. Same family → ONE row, and the readable
    // spelling wins, so a plan never shows twice and a slug never replaces it.
    (function () {
      var _readablePlanName = function (row) {
        var n = String((row && row.name) || '');
        if (!n || !/\s/.test(n)) return false;
        return n !== _normGearName(n);
      };
      var _seenFam = {};
      var _kept = [];
      for (var _pi = 0; _pi < planHydList.length; _pi++) {
        var _row = planHydList[_pi];
        var _fam = String(_row.hydKey || '') || ('n:' + _normGearName(_row.name));
        var _at = _seenFam[_fam];
        if (_at == null) { _seenFam[_fam] = _kept.length; _kept.push(_row); continue; }
        var _prev = _kept[_at];
        // The readable twin wins; between two readable rows the first stays
        // (a plan row derived this paint is the current statement).
        if (!_readablePlanName(_prev) && _readablePlanName(_row)) {
          if (!Number(_prev.grams) && Number(_row.grams)) _row.grams = Number(_row.grams);
          if (!Number(_prev.qty) && Number(_row.qty)) _row.qty = Number(_row.qty);
          _kept[_at] = _row;
        } else if (!Number(_prev.grams) && Number(_row.grams)) {
          _prev.grams = Number(_row.grams);
          if (!Number(_prev.qty) && Number(_row.qty)) _prev.qty = Number(_row.qty);
        }
      }
      planHydList = _kept;
    })();
    planHydList.sort(function (a, b) { return a.rank - b.rank; });
    planFoodList.sort(function (a, b) { return a.rank - b.rank; });
    // THE WATER SHARES ARE LINES UNDER WATER CARRY, NOT ROWS (user request
    // 2026-12-09: "add 2 more lines, 1 if we carry water for cooking and soak
    // wet and another if we carry water for the pet — those are sub rows from
    // the total water carry row. so they don't need to be packed or anything.
    // it is just an indication"). One bag holds the person's water, the meals'
    // water and the animals' bottles, so the two shares read as what makes up
    // the row above them: no checkbox, no pack action, nothing to tick.
    (function () {
      var wAt = -1;
      var shares = { cookWater: null, petWater: null };
      for (var wi2 = 0; wi2 < planHydList.length; wi2++) {
        var hk = String(planHydList[wi2].hydKey || '');
        if (hk === 'water' && wAt === -1) wAt = wi2;
        if (hk === 'cookWater' || hk === 'petWater') shares[hk] = planHydList[wi2];
      }
      if (wAt === -1 || (!shares.cookWater && !shares.petWater)) return;
      // The main row should show TOTAL water carry (drinking + cook/soak + pet),
      // matching the Hydration & Nutrition plan's Water Carry figure.
      var waterEntry = planHydList[wAt] || {};
      var extraL = 0;
      var extraG = 0;
      function _shareL(entry) {
        if (!entry) return 0;
        var g = Math.max(0, Number(entry.grams) || 0);
        if (g > 0) return g / 1000;
        var m = String(entry.name || '').match(/(\d+(?:\.\d+)?)\s*L\b/i);
        return m ? Number(m[1]) || 0 : 0;
      }
      if (shares.cookWater) { extraL += _shareL(shares.cookWater); extraG += Math.max(0, Number(shares.cookWater.grams) || 0); }
      if (shares.petWater) { extraL += _shareL(shares.petWater); extraG += Math.max(0, Number(shares.petWater.grams) || 0); }
      if (extraL > 0) {
        var baseL = _shareL(waterEntry);
        var totalL = Math.round((baseL + extraL) * 10) / 10;
        var totalG = Math.round((Math.max(0, Number(waterEntry.grams) || 0) + extraG));
        var baseName = String(waterEntry.name || 'Water Carry').replace(/\s+\d+(?:\.\d+)?\s*L\s*$/i, '').trim() || 'Water Carry';
        planHydList[wAt] = Object.assign({}, waterEntry, {
          name: baseName + ' ' + totalL.toFixed(1) + 'L',
          grams: totalG > 0 ? totalG : waterEntry.grams
        });
      }
      var lines = (shares.cookWater ? _planShareLineHtml('cook', shares.cookWater) : '')
        + (shares.petWater ? _planShareLineHtml('pet', shares.petWater) : '');
      // The two shares are the breakdown of the carry above them, so they are
      // printed with it and are NOT lines of the plan's own count or weight.
      planHydList[wAt].shareLines = lines;
      var kept = [];
      for (var ki = 0; ki < planHydList.length; ki++) {
        var shareRow = (planHydList[ki] === shares.cookWater || planHydList[ki] === shares.petWater);
        if (shareRow) continue;
        kept.push(planHydList[ki]);
      }
      planHydList = kept;
    })();
    for (var phl = 0; phl < planHydList.length; phl++) {
      var hydEntry = planHydList[phl];
      planHydN++;
      planHydG += Number(hydEntry.grams) || 0;
      var hydRowHtml = _planMirrorRowHtml(hydEntry);
      planHydRows += hydEntry.shareLines
        ? ('<div class="gp-plan-mirror-group">' + hydRowHtml + hydEntry.shareLines + '</div>')
        : hydRowHtml;
    }
    for (var pfl = 0; pfl < planFoodList.length; pfl++) {
      planFoodRows += _planMirrorRowHtml(planFoodList[pfl]);
      planFoodN++;
      planFoodG += Number(planFoodList[pfl].grams) || 0;
    }
    _lastPlanSectionCount = _planRowsVisible() ? (planFoodN + planHydN) : 0;
    var planHtml = _planSectionHtml(planFoodRows, planFoodN, _tt, planHydRows, planHydN, planFoodG + planHydG);
    if (activeFilter === GEAR_PACK_PLAN_SECTION) {
      return planHtml || '<div class="gp-empty">No weather-relevant gear found. Add gear in the Gear Closet.</div>';
    }
    if (!(activeFilter && activeFilter !== 'all')) {
      html += planHtml;
    }
    return html || '<div class="gp-empty">No weather-relevant gear found. Add gear in the Gear Closet.</div>';
  }

  function _buildQuickAddBar() {
    // The search component (.gp-qa-wrap) IS the field: it owns the border and
    // background, and everything inside it — icon, context chip, input,
    // embedded clear — travels together as one control. The context chip is
    // INSIDE that box (user request: "integrate with the search bar those
    // class=gp-qa-pill"), so an active category filter reads as part of the
    // query it narrows instead of a button parked beside the search. The Gear
    // Closet / Gear Optimizer panel shortcuts moved up to the strategy bar
    // (_getGearShortcutsHtml — user request).
    return '<div class="gp-quick-add-bar">' +
      '<div class="gp-qa-wrap">' +
        // Two paths in one bar (user: "it is a search and you can also add
        // elements to your gear pack directly without gear closet"): type to
        // SEARCH your closet, or type a NEW name to pack it directly as a
        // not-in-closet placeholder — the placeholder says both.
        '<span class="gp-qa-icon" aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>' + '</span>' +
        // Context chip, INSIDE the field: when the search opens from a
        // sub-chip or a group ✕, a clearable chip shows the destination
        // category (+ sub) and filters the results to it; clicking it (or its
        // ✕) clears back to the unfiltered search. Filled by _renderQaPill.
        '<button type="button" class="gp-qa-pill" data-gp-qa-pill-clear hidden aria-label="' + _esc(_gprT('widget.gearpack.clearCategoryFilter', 'Clear category filter')) + '"></button>' +
        '<input type="text" class="gp-qa-input search-input-canonical" placeholder="' + _esc(_gprT('widget.gearpack.searchPlaceholder', 'Search gear closet, or type to add new\u2026')) + '" autocomplete="off" aria-label="' + _esc(_gprT('widget.gearpack.searchAria', 'Search gear closet, or type to add a new item to your checklist')) + '" />' +
        // Embedded clear ✕: absolutely positioned over the input's reserved
        // right padding (the canonical input reserves 40px), so it travels
        // with the search component instead of sitting between bar items.
        '<button type="button" class="gp-qa-clear" hidden aria-label="' + _esc(_gprT('common.clearSearch', 'Clear search')) + '">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>' + '</button>' +
      '</div>' +
      // Trip-fit toggle (user request): the search field's OWN trailing pill —
      // the same control group, not a separate button beside it (user request:
      // "integrate as pills the for this trip button … it feels more
      // integrated"). Permanent and never removable. ON (default) filters
      // results to the trip's activity × best-for temperature band via
      // GearKit.matchForBandActivity; OFF shows the whole closet. State lives in
      // the widget (td_gear_qa_relevance); this builder only ships the shell the
      // mount paints.
      '<button type="button" class="gp-qa-rel" data-gp-qa-rel aria-pressed="true" title="' + _esc(_gprT('widget.gearpack.forThisTripHint', 'Only gear that fits this trip’s activity and temperature')) + '" aria-label="' + _esc(_gprT('widget.gearpack.forThisTripAria', 'For this trip — only gear that fits this trip’s activity and temperature')) + '"><span class="gp-ui-ico" aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1.5"></circle></svg>' + '</span> ' + _esc(_gprT('widget.gearpack.forThisTrip', 'For this trip')) + '</button>' +
      '<div class="gp-qa-results" hidden>' +
        '<div class="gp-qa-empty" hidden>' + _esc(_gprT('widget.gearpack.noMatchingCloset', 'No matching items in your gear closet.')) + '</div>' +
      '</div>' +
      // The bar's CLOSE: right-justified, ends the search outright. The embedded
      // clear ✕ sits inside the field and only empties it (focus stays, so the
      // dropdown can re-open); this one is the way OUT of the search — dismiss
      // the results, drop the query, release focus (user request: "we need an X
      // button (justify right) so we can close the search"). Shown while the
      // field is focused or the results are open, so it is not permanent chrome.
      '<button type="button" class="gp-qa-close" data-gp-qa-close aria-label="' + _esc(_gprT('widget.gearpack.closeSearch', 'Close search')) + '" title="' + _esc(_gprT('widget.gearpack.closeSearch', 'Close search')) + '">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>' + '</button>' +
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
      html += '<button type="button" class="gp-qa-panel" data-gp-action="open-gear-closet" title="' + _esc(_gprT('widget.gearpack.openGearCloset', 'Open your full Gear Closet')) + '" aria-label="' + _esc(_gprT('widget.gearpack.openGearCloset', 'Open your full Gear Closet')) + '"><span aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3 3 8l9 5 9-5-9-5z"></path><path d="M3 13l9 5 9-5"></path><path d="M12 8v10"></path></svg>' + '</span></button>';
    }
    if (optimizerOn) {
      html += '<button type="button" class="gp-qa-panel" data-gp-action="open-gear-optimizer" title="' + _esc(_gprT('widget.gearpack.openGearOptimizer', 'Open the full Gear Optimizer matrix')) + '" aria-label="' + _esc(_gprT('widget.gearpack.openGearOptimizer', 'Open the full Gear Optimizer matrix')) + '"><span aria-hidden="true">' + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"></path><path d="M19.4 15a1 1 0 0 0 .2 1.1l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1 1 0 0 0-1.1-.2 1 1 0 0 0-.6.9V20a2 2 0 1 1-4 0v-.2a1 1 0 0 0-.7-.9 1 1 0 0 0-1.1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1 1 0 0 0 .2-1.1 1 1 0 0 0-.9-.6H4a2 2 0 1 1 0-4h.2a1 1 0 0 0 .9-.7 1 1 0 0 0-.2-1.1l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1 1 0 0 0 1.1.2h.1a1 1 0 0 0 .6-.9V4a2 2 0 1 1 4 0v.2a1 1 0 0 0 .6.9 1 1 0 0 0 1.1-.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1 1 0 0 0-.2 1.1v.1a1 1 0 0 0 .9.6H20a2 2 0 1 1 0 4h-.2a1 1 0 0 0-.9.6z"></path></svg>' + '</span></button>';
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
    var ico = o.icon;
    if (!ico || ico === '&#127754;' || ico === '\uD83C\uDF0A') {
      var icons = (typeof window !== 'undefined' && window.UL_ICONS) || {};
      ico = icons.svgBox || icons.svgArchive || '';
    } else if (typeof ico === 'string' && !/<svg[\s>]/i.test(ico)) {
      // Replace unexpected emoji/text glyphs with a tinted stroke SVG.
      var icons2 = (typeof window !== 'undefined' && window.UL_ICONS) || {};
      ico = icons2.svgBox || icons2.svgArchive || '';
    }
    var icoWarn = reading.noteCls && /gp-mini-note--warn/.test(reading.noteCls) ? ' gp-mini-note--warn' : '';
    return '<div class="widget-mini-preview gearpack-mini" data-gp-mini="1">' +
        '<div class="gp-mini-row">' +
          '<span class="mp-ico' + icoWarn + '" aria-hidden="true">' + ico + '</span>' +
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
  // `showEditBtn` controls the header Edit Pack button; v2 omits it because
  // the Gear checklist shortcut already opens the edit modal.
  function _gpSummaryFrame(metaTxt, metaCls, totalCount, packedCount, t, mini, showEditBtn) {
    mini = mini || {};
    showEditBtn = showEditBtn !== false; // default true
    return '<div class="w-h"><span class="w-emoji" aria-hidden="true">🎒</span>' +
        '<span class="w-title" id="gp-widget-title">Gear Pack</span>' +
        /* NO badge when there is no text for it. The v2 card passes none: its
           status is stated ONCE, in the confirmation block below, and a header
           badge repeating the same count beside it is the duplication that block
           replaced (user request). The v1 card still passes its own badge. */
        (metaTxt ? '<span class="w-meta' + metaCls + '">' + metaTxt + '</span>' : '') +
        (showEditBtn ? '<span class="widget-actions"><button type="button" class="gp-summary-edit-btn" data-gp-action="edit-pack" aria-label="' + _esc(_gprT('widget.gearpack.editPackListAria', 'Edit pack list')) + '">&#9999;&#65039; ' + _esc(_gprT('widget.gearpack.editPack', 'Edit Pack')) + '</button></span>' : '') +
      '</div>' +
      // Mini version (data-widget-state="mini") — the collapsed reading, shown
      // when the card is collapsed in a secondary-grid slot (the AT canvas
      // collapses secondary-grid widgets via setWidgetState('mini')). The
      // interactive checklist carries .w-h + .widget-mini-preview, so the
      // registry preserves them; this summary card has NEITHER, so without
      // this block EVERY child would be hidden and the card would vanish
      // from the canvas (user report: gear pack missing on the active trip).
      gpMiniPreviewHtml({
        t: t, total: totalCount, packed: packedCount,
        confirmNeeded: !!mini.confirmNeeded,
        recommendedMissing: mini.recommendedMissing
      });
  }

  // ── Gear Pack v2 (trip-specific status card) ─────────────────────────────
  //
  // Trip-specific pack STATUS card, rendered ONLY into the Active Trip's
  // #slot-gearpack-at while the trip is live (the gate lives in
  // GearPackWidget._mountGearPackSummary — every other surface keeps v1).
  //
  // It answers three questions and nothing else (user request: "we only want to
  // know if the user has confirmed the gear pack, how many items, and a short
  // cut to the pack load map, the summary, the layouring anatomy, also to the
  // gear closet and to the gear optimizer… all of those panels should open un
  // full screen"):
  //
  //   1. is the pack CONFIRMED,
  //   2. how many items it holds,
  //   3. six shortcuts, each opening its destination FULL SCREEN.
  //
  // What it used to carry — a completion percentage, four weight tiles, the
  // role-grouped item rows, the REQUIRED-missing section, the closet-drift
  // sentence and the contextual action button — is stated ONCE, in the surface
  // that owns it: the Packed Items Summary dialog (the `Summary` shortcut) draws
  // the rows and their weights, the Pack Load Map draws the arrangement, and the
  // header's Edit Pack button owns the pre-deploy confirmation. Re-stating them
  // here made this card a SECOND renderer of the same pack, which is how its
  // percentage, its rows and its fraction could all describe a different list
  // from the surfaces the reader opened next.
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
    var allItems = o.allItems || [];
    var packed = o.packed || {};

    // ── How many items, and how many of them are packed ─────────────────────
    // Use the canonical checklist progress when available — same source the
    // mini preview, v1 card, and Gear Weight confirm read — so no two surfaces
    // can state a different fraction for the same pack.
    var totalCount = 0, packedCount = 0;
    var prog = o.progress;
    if (prog && typeof prog.total === 'number') {
      totalCount = Number(prog.total) || 0;
      packedCount = Number(prog.packed) || 0;
    } else {
      var packedKeys = _packedKeySet(packed);
      var presentKeys = _checklistPresentSet(packed);
      var resolved = null;
      for (var pk in presentKeys) {
        if (!Object.prototype.hasOwnProperty.call(presentKeys, pk)) continue;
        totalCount++;
        if (_packedKeyHas(packedKeys, pk)) packedCount++;
        if (!resolved) resolved = {};
        resolved[pk] = true;
      }
      for (var ck in packedKeys) {
        if (!Object.prototype.hasOwnProperty.call(packedKeys, ck)) continue;
        if (resolved && resolved[ck] === true) continue;
        packedCount++;
        totalCount++;
      }
    }

    // NO badge and no state label. The header used to carry a second statement
    // of this pack's status ("⚠️ 5 missing", "✓ Packed", "Day trip") beside the
    // confirmation block that already answers it — and a badge that can
    // disagree with the block under it is exactly the duplication the
    // simplification removed (user request: "we only want to know if the user
    // has confirmed the gear pack, how many items, and a short cut to…"). What
    // is left is the pair the confirmation block states, so the count below is
    // the ONLY thing this model reports about the pack's contents.
    return {
      totalCount: totalCount, packedCount: packedCount,
      // The CHECKLIST's confirm state, handed down by the caller from
      // `_readConfirmState().packedComplete` — the same flag the mini preview,
      // the Edit Pack CTA and the Gear Weight card's
      // `Confirm gear packed (x/y)` button read, so a card that claims
      // "confirmed" can never disagree with the surface that asked.
      confirmed: o.confirmed === true,
      t: tt, fill: fill
    };
  }

  // Markup for the model above. i18n labels are app-authored (dict + fallback),
  // so they are NOT escaped for HTML — several carry entities. The ONE value
  // that lands in an ATTRIBUTE is escaped, because a text attribute is text and
  // never markup (AGENTS 3.6): an unescaped `&` or `"` in a translated label
  // would terminate the attribute and corrupt whatever follows it.
  function _buildGearPackSummaryV2Html(m) {
    var K = 'widget.gearpack.v2.';
    var tt = m.t, fill = m.fill;
    var html = '';

    // ── 1. Is the pack confirmed, and how many items does it hold? ──
    var empty = !m.totalCount;
    var confirmed = m.confirmed === true;
    var stateTxt, countTxt;
    if (empty) {
      stateTxt = tt(K + 'itemsEmpty', 'No items in your checklist yet');
      countTxt = tt(K + 'itemsEmptyHint', 'Add gear in Edit Pack to start packing');
    } else {
      stateTxt = confirmed
        ? tt(K + 'confirmYes', 'Gear pack confirmed')
        : tt(K + 'confirmNo', 'Gear pack not confirmed');
      countTxt = '<b>' + fill(tt(K + 'itemsLine', '{packed} / {total} items'), {
        packed: m.packedCount, total: m.totalCount
      }) + '</b> ' + tt(K + 'packedForTrip', 'packed for this trip');
    }
    // The block is a BUTTON, not a div (user request: "clicking here should
    // open the gear checklist pack modal panel"). It states the CHECKLIST's own
    // confirm state, so pressing it opens the surface that owns that state —
    // the same destination as the `checklist` shortcut below, reached through
    // the same `data-gp2-open` vocabulary and the card's ONE delegated
    // dispatcher, so no second implementation of "open the checklist" exists.
    // A native button brings the keyboard activation (Enter/Space) and the
    // focus ring; its visible two-line text (state + count) is the accessible
    // name, and the title states where the press leads.
    var _gp2Svg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
    var confirmIco = empty
      ? (_gp2Svg + '<path d="M9 6h11"></path><path d="M9 12h11"></path><path d="M9 18h11"></path><path d="M4 6h.01"></path><path d="M4 12h.01"></path><path d="M4 18h.01"></path></svg>')
      : (confirmed
        ? (_gp2Svg + '<circle cx="12" cy="12" r="9"></circle><path d="m8.5 12.5 2.5 2.5 4.5-5"></path></svg>')
        : (_gp2Svg + '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>'));
    html += '<button type="button" class="gp2-confirm gp2-confirm--' +
        (empty ? 'empty' : (confirmed ? 'ok' : 'pending')) + '"' +
        ' data-gp2-open="checklist"' +
        ' title="' + _esc(tt(K + 'confirmOpen', 'Open the gear checklist')) + '">' +
      '<span class="gp2-confirm-ico" aria-hidden="true">' +
        confirmIco + '</span>' +
      '<span class="gp2-confirm-txt">' +
        '<span class="gp2-confirm-state">' + stateTxt + '</span>' +
        '<span class="gp2-confirm-count">' + countTxt + '</span>' +
      '</span>' +
    '</button>';

    // ── 2. The six destinations, one button each ──
    // `data-gp2-open` is the card's own vocabulary; the widget's ONE delegated
    // dispatcher (`_handleCardShortcut`) resolves each value onto the seam that
    // already owns that destination, so no surface gains a second
    // implementation of "open the closet" or "open the map". Every one of them
    // opens FULL SCREEN, which is why the row is a set of large buttons rather
    // than a list of text links. The checklist comes FIRST (user request): it is
    // the destination that edits the pack, so it leads the row.
    var _scSvg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
    var shortcuts = [
      { open: 'checklist', tint: 'var(--success, #10b981)', ico: _scSvg + '<path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>', k: 'scChecklist', fb: 'Gear checklist' },
      { open: 'loadmap', tint: 'var(--accent, #06b6d4)', ico: _scSvg + '<path d="M4 10a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"></path><path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"></path><path d="M4 12h16"></path></svg>', k: 'scLoadMap', fb: 'How to Pack' },
      { open: 'summary', tint: '#a855f7', ico: _scSvg + '<path d="M3 3v18h18"></path><rect x="7" y="13" width="3" height="5"></rect><rect x="12" y="9" width="3" height="9"></rect><rect x="17" y="5" width="3" height="13"></rect></svg>', k: 'scSummary', fb: 'View summary' },
      { open: 'layering', tint: 'var(--warning, #f59e0b)', ico: _scSvg + '<path d="M20.5 6.5 16 4.5a4 4 0 0 1-8 0l-4.5 2a2 2 0 0 0-1 2.5l.6 2.4a1 1 0 0 0 1 .8H6v6.3A2.5 2.5 0 0 0 8.5 21h7a2.5 2.5 0 0 0 2.5-2.5v-6.3h1.9a1 1 0 0 0 1-.8l.6-2.4a2 2 0 0 0-1-2.5z"></path><path d="M8 4.5v4"></path><path d="M16 4.5v4"></path></svg>', k: 'scLayering', fb: 'Layering anatomy' },
      { open: 'closet', tint: 'var(--accent, #06b6d4)', ico: _scSvg + '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path><path d="m3.3 7 8.7 5 8.7-5"></path><path d="M12 22V12"></path></svg>', k: 'scCloset', fb: 'Gear Closet' },
      { open: 'optimizer', tint: '#94a3b8', ico: _scSvg + '<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>', k: 'scOptimizer', fb: 'Gear Optimizer' }
    ];
    html += '<div class="gp2-shortcuts" role="group" aria-label="' +
      _esc(tt(K + 'shortcutsLabel', 'Gear pack shortcuts')) + '">';
    for (var si = 0; si < shortcuts.length; si++) {
      var sc = shortcuts[si];
      html += '<button type="button" class="gp2-sc" data-gp2-open="' + sc.open + '">' +
        '<span class="gp2-sc-ico" aria-hidden="true" style="color:' + sc.tint + ';">' + sc.ico + '</span>' +
        '<span class="gp2-sc-lbl">' + tt(K + sc.k, sc.fb) + '</span>' +
      '</button>';
    }
    html += '</div>';

    return html;
  }

export { _recBadge, _packedRowBadges, _packSummaryModel, _buildPackSummaryHtml, _buildPackSummaryModalHtml, _wirePackSummaryActions, _packSummaryText, _gpSummaryFrame, gpMiniReading, gpMiniPreviewHtml, buildGearPackSummaryV2Model, _buildGearPackSummaryV2Html, _buildDriftReviewHtml, _buildItems, _buildQuickAddBar, _buildQaDetailHtml, _buildBackpackAdvisory, _bpTargetG, _gpGhostSummaryHtml, _gpGhostDetailsSnapshot, _buildFilterBar, _lastPlanCount, _getGearShortcutsHtml, _hexA, _hydrationBadgeHtml, LAYER_ICOS, _tempChipHtml, _locSuggestName };
