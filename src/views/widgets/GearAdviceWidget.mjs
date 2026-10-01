/**
 * GearAdviceWidget.mjs — the Pack advice card.
 * =============================================================================
 * This card is a COMPANION of the Gear Checklist modal (`GearPackEditModal`):
 * it is painted into `[data-gp-em-advice]` in the modal's side column by
 * GearPackWidget's companion refresh, in the Edit Pack segment only. It is NOT
 * a registry widget — no `td_widget_visibility` entry, no mini state — and its
 * dock is the one the Category Distribution card used to hold; that card now
 * lives in the 🎒 Packed Items Summary.
 *
 * It READS, it never computes (plan §5): the mode is `_gearMode`'s, the
 * checklist pair is `gearPackChecklistProgress`'s, and the mode comparison is
 * `_strategyModeDelta`'s — the engine call the strategy chip's own delta
 * already renders, promoted from a chip to a card. It WRITES only through
 * `gearPackChecklistMutation`, and the one bulk write captures
 * `_setPackPreApply` FIRST so the one-shot `_restorePackPreApply` Undo is
 * available (spec §9.4 — the recovery moved off the popover, which no longer
 * writes at all).
 *
 * The card carries NO strategy selector (spec §9.1d). It states the mode it is
 * answering and names the chip, which renders in this same modal's checklist
 * column — so "one control, one owner" is one screen rather than two surfaces,
 * and the card never needs an "open the pack" link to a surface it is already
 * inside.
 */

import { _esc, _fmtWt, _gearMode, _strategyModeDelta, gearPackChecklistProgress,
  gearPackChecklistMutation, _setPackPreApply, _hasPackPreApply,
  _restorePackPreApply, _catOrder, _catKey, _catLabel } from '/js/widgets/GearPackCore.mjs';
import { resolveText } from '/js/i18n-bridge.mjs';
import { cardToggleButtonHtml, wireCardToggle } from '/js/card-toggle.mjs';

// The mode's own label comes from the dict keys the strategy popover already
// renders, so the card and the chip can never name the same mode differently.
var MODE_LABEL = {
  manual: ['widget.gearpack.strategy.manual', 'Your pack'],
  recommended: ['widget.gearpack.strategy.recommended', 'Show Recommendations'],
  ultralight: ['widget.gearpack.strategy.ultralight', 'Show Ultralight']
};

function _t(key, fallback, vars) {
  try { return resolveText(key, fallback, vars); } catch (_) { return fallback || key; }
}

/**
 * How many of a starter category's items its chip PREVIEWS before it counts the
 * rest, and the cap is a measurement rather than a guess.
 *
 * `_detectMissingMandatory` on a cold, wet night with a full closet answers
 * **17 rows**, and they are not spread thin: **Clothing holds 8** on its own
 * (measured — `.freebuff/probe-starter-counts.mjs`). An uncapped preview
 * therefore turns the empty pack's card into a 17-line list inside the modal's
 * narrow side column, on the one screen whose job is to say "start here" in one
 * glance. The chip is the affordance; the preview is the answer to "with WHAT".
 *
 * The overflow is STATED, never silently dropped: the count badge and the
 * `…and {n} more` line are both derived from the same `items` array the press
 * writes, so a preview that stops at four cannot claim the press adds four.
 */
var PREVIEW_ITEM_CAP = 4;

/** The chip's preview list's element id, for `aria-describedby`. */
function _previewId(idx) {
  return 'gpa-prev-' + (Number(idx) || 0);
}

/**
 * The engine's starter rows, grouped into ONE chip per category.
 *
 * The rows are the pack's OWN — the host publishes what it already computed for
 * its "still need" CTAs (in manual, the closet-universe set that switching to
 * Recommended would list), and the names are already resolved through the pack's
 * one resolver, so a starter can never add a ghost for gear the user owns under
 * another name. This function only GROUPS them, and it groups them in the
 * taxonomy's own order with the taxonomy's own label: a second ordering or a
 * hand-written category list here is a second vocabulary, which is the class of
 * bug this repo keeps measuring.
 *
 * @param {Array} rows — `{name, cat, wt, must, rec}` from the host.
 * @returns {Array} ordered `{key, cat, label, items: [...]}` groups.
 */
function _groupStarters(rows) {
  var list = Array.isArray(rows) ? rows : [];
  var order = null;
  try { order = _catOrder(); } catch (_) {}
  var byKey = {};
  var keys = [];
  for (var i = 0; i < list.length; i++) {
    var row = list[i];
    if (!row || !row.name) continue;
    var cat = String(row.cat || '').trim() || 'Other';
    var key;
    try { key = _catKey(cat); } catch (_) { key = cat; }
    if (!byKey[key]) {
      var label = cat;
      try { label = _catLabel(cat) || cat; } catch (_) {}
      byKey[key] = { key: key, cat: cat, label: label, items: [] };
      keys.push(key);
    }
    byKey[key].items.push({
      name: row.name,
      wt: Number(row.wt) || 0,
      must: row.must === true,
      rec: row.rec === true
    });
  }
  keys.sort(function (a, b) {
    var ak = order && order[a] != null ? order[a] : 99;
    var bk = order && order[b] != null ? order[b] : 99;
    return ak - bk || (a < b ? -1 : (a > b ? 1 : 0));
  });
  var out = [];
  for (var k = 0; k < keys.length; k++) out.push(byKey[keys[k]]);
  return out;
}

/**
 * The card's whole state, read from the owners. No arithmetic of its own.
 *
 * @param {{starters?: Array, onSetMode?: Function}} [ctx] — what the HOST hands
 *   the card: the starter rows the mount already computed, and the one callback
 *   that changes the mode. Both are optional, so a card rendered without them
 *   offers neither (a control that cannot work is not offered).
 * @returns {{mode: string, progress: {packed: number, total: number},
 *   delta: (null|{dropped: Array, added: Array, dwG: number, identical: boolean}),
 *   canUndo: boolean, starters: Array, canSwitchMode: boolean}}
 */
function gearPackAdviceModel(ctx) {
  var host = ctx || {};
  var mode = 'manual';
  try { mode = _gearMode() || 'manual'; } catch (_) {}
  var progress = { packed: 0, total: 0, pct: 0 };
  try { progress = gearPackChecklistProgress() || progress; } catch (_) {}
  // `_strategyModeDelta` is self-sufficient: with no weather context and no
  // draft it reads both itself, so the card states the engine's comparison
  // rather than a second one computed here. An unknown mode gets no delta —
  // a comparison the engine never answered is not a result to render.
  var delta = null;
  if (MODE_LABEL[mode]) {
    try { delta = _strategyModeDelta('ultralight'); } catch (_) { delta = null; }
  }
  var canUndo = false;
  try { canUndo = _hasPackPreApply() === true; } catch (_) {}
  return {
    mode: mode,
    progress: progress,
    delta: delta,
    canUndo: canUndo,
    starters: _groupStarters(host.starters),
    // The shortcut exists only where the host can honour it: it writes through
    // the SAME pair the strategy chip writes through, so the card is a shortcut
    // to the chip's answer, never a second writer for the mode.
    canSwitchMode: typeof host.onSetMode === 'function' && mode !== 'ultralight'
  };
}

function _modeLabel(mode) {
  var key = MODE_LABEL[mode] || MODE_LABEL.manual;
  return _t(key[0], key[1]);
}

// ── Rows ────────────────────────────────────────────────────────────────────
// The engine hands the comparison as two LISTS (dropped / added), not as
// pairs: pairing them would be the card inventing a claim the engine never
// made. Each row states its own name and weight, and the tier vocabulary is
// the engine's own words for what the lists mean.
function _rowHtml(kind, row) {
  var it = row || {};
  var wt = Number(it.wt) || 0;
  return '<li class="gpa-row"><span class="gpa-tag gpa-tag--' + kind + '">'
    // The chip's own words for these two lists (`widget.gearPack.delta.drops`
    // / `.adds`): the card promotes that comparison, so it must not describe
    // the same lists with a vocabulary of its own.
    + _esc(kind === 'drop' ? _t('widget.gearPack.delta.drops', 'Drops')
      : _t('widget.gearPack.delta.adds', 'Adds'))
    + '</span><span class="gpa-name">' + _esc(it.name || '') + '</span>'
    + (wt > 0 ? '<span class="gpa-wt">' + _esc(_fmtWt(wt)) + '</span>' : '')
    + '</li>';
}

function _deltaBlockHtml(m, delta) {
  var dropped = Array.isArray(delta.dropped) ? delta.dropped : [];
  var added = Array.isArray(delta.added) ? delta.added : [];
  var dwG = Number(delta.dwG) || 0;
  // `dwG` is (ultralight − current): a NEGATIVE number is the saving, and a
  // positive one is an honest addition rather than a saving dressed up.
  //
  // The headline is MODE-RELATIVE, and that is the part that was a lie: once
  // the card has switched (through its own shortcut or the chip), "Switching to
  // Ultralight would save 180 g" sat on a card already answering Ultralight —
  // describing a switch that had already happened. Same comparison, two words:
  // in Ultralight it is what Ultralight does to the pack the user is holding.
  var isUl = m.mode === 'ultralight';
  var headline = dwG < 0
    ? (isUl
      ? _t('widget.gearPack.advice.deltaSavesHere', 'Ultralight saves {wt} on this pack', { wt: _fmtWt(Math.abs(dwG)) })
      : _t('widget.gearPack.advice.deltaSaves', 'Switching to Ultralight would save {wt}', { wt: _fmtWt(Math.abs(dwG)) }))
    : (isUl
      ? _t('widget.gearPack.advice.deltaAddsHere', 'Ultralight adds {wt} to this pack', { wt: _fmtWt(dwG) })
      : _t('widget.gearPack.advice.deltaAdds', 'Switching to Ultralight would add {wt}', { wt: _fmtWt(dwG) }));
  var rows = '';
  var i;
  for (i = 0; i < dropped.length; i++) rows += _rowHtml('drop', dropped[i]);
  for (i = 0; i < added.length; i++) rows += _rowHtml('add', added[i]);
  var rebuild = m.mode === 'ultralight'
    ? '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.rebuildNote',
      'This replaces your checklist — {n} items would be dropped.', { n: dropped.length })) + '</p>'
    : '';
  // The bulk write is offered ONLY in the mode it describes: applying
  // Ultralight's plan while the chip says Recommended would leave the card
  // describing one list and the pack holding another, and the card may not
  // change the mode itself (spec §9.1d).
  var actions = m.mode === 'ultralight'
    ? '<div class="gpa-acts"><button type="button" class="gpa-btn gpa-btn--primary" data-gpa-apply>'
      + _esc(_t('widget.gearPack.advice.applyAll', 'Add all to checklist')) + '</button></div>'
    // The shortcut the card used to punt to the chip (user request: "here we
    // need a shortcut that enables the ultralight"). It is offered only when the
    // host handed over `onSetMode`, and it writes through the chip's own pair —
    // so the chip, the list, the footer and this card cannot disagree about the
    // mode. It says what it does: re-lists the pack, packs nothing.
    : (m.canSwitchMode
      ? '<div class="gpa-acts"><button type="button" class="gpa-btn gpa-btn--ghost" data-gpa-mode="ultralight">'
        + _esc(_t('widget.gearPack.advice.ulSwitch', 'Switch to Ultralight')) + '</button></div>'
        + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.ulSwitchHint',
          'Re-lists this pack one lightest pick per layer. Nothing is packed for you.')) + '</p>'
      : '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.changeChip',
        'Ultralight itself is set with the Strategy chip above the checklist.')) + '</p>');
  return '<div class="gpa-block">'
    + '<div class="gpa-headline">' + _esc(headline) + '</div>'
    + (rows ? '<ul class="gpa-rows">' + rows + '</ul>' : '')
    + rebuild + actions + '</div>';
}

function _stateNote(mode) {
  if (mode === 'manual') {
    return _t('widget.gearPack.advice.manualNote', 'You picked every item yourself, so these are the only trades left.');
  }
  if (mode === 'recommended') {
    return _t('widget.gearPack.advice.recommendedNote', 'Showing recommendations does not change your pack — it lists what the engine suggests.');
  }
  return '';
}

/**
 * The card's markup. Pure: it renders the model it is handed.
 *
 * @param {object} [model] — `gearPackAdviceModel()` output (read on demand).
 */
/**
 * The STARTERS block — one chip per category, only while nothing is packed.
 *
 * An empty pack is the one state where the user needs to be told where to start
 * (user request: "if nothing is packed, based on the weather conditions and the
 * recommendations we could suggest some subcategories and categories so the user
 * could start with — i.e. your backpack"). The chips read like the closet's own
 * empty-row chips (`✚ <category>`), because they answer the same question in the
 * same place; the difference is that a chip here adds the engine's rows for that
 * category in one click.
 *
 * The chip carries an INDEX, not the category name: the rows the index resolves
 * to are already in this render's model, so nothing user-shaped is interpolated
 * into an attribute and a taxonomy rename cannot leave the card pointing at a
 * row that no longer exists.
 *
 * The chip also carries a PREVIEW — the names of the items its press would add,
 * read from the SAME `group.items` array `applyGearPackAdviceStarters` writes, so
 * a preview cannot name a different item than the press adds. The count badge
 * alone was a NUMBER where the user had been asked to make a decision: "3" does
 * not say whether one of the three is the 1.4 kg shelter they already own.
 */
function _starterPreviewHtml(group, idx) {
  var items = (group && Array.isArray(group.items)) ? group.items : [];
  if (!items.length) return '';
  var shown = items.length > PREVIEW_ITEM_CAP ? items.slice(0, PREVIEW_ITEM_CAP) : items;
  var rows = '';
  for (var i = 0; i < shown.length; i++) {
    var it = shown[i] || {};
    var wt = Number(it.wt) || 0;
    rows += '<li class="gpa-preview-item"><span class="gpa-preview-name">'
      + _esc(it.name || '') + '</span>'
      + (wt > 0 ? '<span class="gpa-preview-wt">' + _esc(_fmtWt(wt)) + '</span>' : '')
      + '</li>';
  }
  if (items.length > shown.length) {
    rows += '<li class="gpa-preview-more">' + _esc(_t('widget.gearPack.advice.previewMore',
      '…and {n} more', { n: items.length - shown.length })) + '</li>';
  }
  return '<ul class="gpa-preview" id="' + _esc(_previewId(idx)) + '">' + rows + '</ul>';
}

function _startersHtml(m) {
  var groups = m.starters || [];
  if (!groups.length) return '';
  var chips = '';
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    var action = _t('widget.gearPack.advice.addCategory', 'Add {n} {cat} for this trip',
      { n: g.items.length, cat: g.label });
    // The chip's NAME stays "Add 2 Clothing for this trip" (a verb and a count);
    // the item list is its DESCRIPTION, so an AT user is told what a press does
    // before doing it, and the visual preview is not announced twice.
    var preview = _starterPreviewHtml(g, i);
    chips += '<div class="gpa-starter">'
      + '<button type="button" class="gpa-chip" data-gpa-starter="' + i + '"'
      + ' title="' + _esc(action) + '" aria-label="' + _esc(action) + '"'
      + (preview ? ' aria-describedby="' + _esc(_previewId(i)) + '"' : '') + '>'
      + '\u271A ' + _esc(g.label)
      + ' <span class="gpa-chip-n" aria-hidden="true">' + g.items.length + '</span></button>'
      + preview
      + '</div>';
  }
  return '<div class="gpa-block gpa-starters">'
    + '<div class="gpa-headline">' + _esc(_t('widget.gearPack.advice.startTitle', 'Start with a category')) + '</div>'
    + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.startHint',
      'Nothing is packed yet. These are the items this trip asks for — add one category to begin.')) + '</p>'
    + '<div class="gpa-chips">' + chips + '</div>'
    + '</div>';
}

function buildGearPackAdviceHtml(model) {
  var m = model || gearPackAdviceModel();
  var modeLabel = _modeLabel(m.mode);
  var head = '<div class="gpa-head">'
    + '<span class="gpa-title">' + _esc(_t('widget.gearPack.advice.title', 'Pack advice')) + '</span>'
    + '<span class="gpa-mode">' + _esc(_t('widget.gearPack.advice.showing', 'Showing {mode}', { mode: modeLabel })) + '</span>'
    + cardToggleButtonHtml({
      ariaLabel: _t('widget.gearPack.advice.toggleAria', 'Collapse or expand the pack advice'),
      title: _t('widget.gearPack.advice.toggleTitle', 'Collapse/Expand')
    })
    + '</div>';

  var body;
  var packed = Number((m.progress || {}).packed) || 0;
  if (packed <= 0) {
    // The empty state is its OWN copy, not the hero's count restated: the card
    // must never repeat "1/16 packed" (plan §5). With starter chips the copy has
    // to CHANGE, not merely join: "tick items off and this card will suggest
    // swaps" reads as a dead end on the one screen where nothing is packed.
    var starters = _startersHtml(m);
    body = starters || ('<div class="gpa-empty">'
      + '<div class="gpa-empty-t">' + _esc(_t('widget.gearPack.advice.emptyTitle', 'Nothing packed yet')) + '</div>'
      + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.emptyHint',
        'Once you tick items off, this card will suggest swaps that save weight.')) + '</p>'
      + '</div>');
  } else if (!m.delta || m.delta.identical) {
    body = '<div class="gpa-empty">'
      + '<div class="gpa-empty-t">' + _esc(_t('widget.gearPack.advice.setTitle', 'Nothing worth swapping')) + '</div>'
      + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.setHint',
        'Your pack is already the lightest option for these conditions.')) + '</p>'
      + '</div>';
  } else {
    var note = _stateNote(m.mode);
    body = (note ? '<p class="gpa-note">' + _esc(note) + '</p>' : '') + _deltaBlockHtml(m, m.delta);
  }

  // The recovery is the card's, and it is persistent rather than a one-render
  // acknowledgement (spec §9.4). It states what the control does, not when
  // something happened — the snapshot outlives this render.
  // Not a live region: this is a persistent control, not an event. `role="status"`
  // would re-announce "Undo … Undo" on every repaint of a card that repaints on
  // each checklist tick.
  var undo = m.canUndo
    ? '<div class="gpa-undo"><span class="gpa-undo-lbl">'
      + _esc(_t('widget.gearPack.advice.undoLabel', 'Undo the last pack change'))
      + '</span><button type="button" class="gpa-btn" data-gpa-undo aria-label="'
      + _esc(_t('widget.gearPack.advice.undoAria', 'Undo the last pack change')) + '">\u21BA '
      + _esc(_t('widget.gearPack.advice.undo', 'Undo')) + '</button></div>'
    : '';

  return '<div class="gc-card gpa-card" data-gp-advice-card>' + head
    + '<div class="gpa-body">' + body + undo + '</div></div>';
}

/**
 * The card's ONE bulk write. It applies the CURRENT mode's plan: the dropped
 * rows leave the checklist and the added rows join it, through the single
 * writer. Only Ultralight reaches this — see `_deltaBlockHtml`.
 *
 * @returns {boolean} true when a write was attempted.
 */
function applyGearPackAdvice(model) {
  var m = model || gearPackAdviceModel();
  var delta = m.delta;
  if (!delta || delta.identical || m.mode !== 'ultralight') return false;
  // Snapshot BEFORE the first write: this is a bulk write that DROPS items, so
  // the one-shot restore is the only recovery from a mis-tap (spec §9.4).
  try { _setPackPreApply(); } catch (_) {}
  var dropped = Array.isArray(delta.dropped) ? delta.dropped : [];
  var added = Array.isArray(delta.added) ? delta.added : [];
  var i;
  for (i = 0; i < dropped.length; i++) {
    try { gearPackChecklistMutation('remove', { name: (dropped[i] || {}).name }); } catch (_) {}
  }
  for (i = 0; i < added.length; i++) {
    var add = added[i] || {};
    try {
      gearPackChecklistMutation('add', { name: add.name, category: add.cat, weight: add.wt });
    } catch (_) {}
  }
  return true;
}

/**
 * Add ONE category's starter rows to the checklist — the chip's single write.
 *
 * Snapshot FIRST, exactly like the card's bulk apply: a starter can add several
 * rows at once, so the one-shot restore is the recovery from a mis-tap and the
 * Undo must exist before the first write, not after it.
 *
 * @param {object} group — one `_groupStarters` entry.
 * @returns {boolean} true when at least one row was written.
 */
function applyGearPackAdviceStarters(group) {
  var items = group && Array.isArray(group.items) ? group.items : [];
  if (!items.length) return false;
  try { _setPackPreApply(); } catch (_) {}
  var wrote = 0;
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!it || !it.name) continue;
    try {
      gearPackChecklistMutation('add', {
        name: it.name,
        category: group.cat,
        weight: it.wt,
        must: it.must,
        rec: it.rec
      });
      wrote++;
    } catch (_) {}
  }
  return wrote > 0;
}

/**
 * Paint the card into its dock and wire its controls. Called by
 * GearPackWidget's modal companion refresh on every checklist change (the dock
 * is rewritten each time, so the toggle is re-wired rather than bound once).
 *
 * @param {Element} hostEl — the `[data-gp-em-advice]` dock.
 * @param {{refresh?: Function}} [ctx] — the host's repaint, run after a write.
 * @returns {boolean} true when the card was painted.
 */
function mountGearPackAdvice(hostEl, ctx) {
  if (!hostEl) return false;
  ctx = ctx || {};
  var repaint = function () {
    if (typeof ctx.refresh === 'function') { try { ctx.refresh(); } catch (_) {} }
  };
  var model = gearPackAdviceModel({ starters: ctx.starters, onSetMode: ctx.onSetMode });
  hostEl.innerHTML = buildGearPackAdviceHtml(model);
  // The shared collapsible switch, under the card's OWN key (a missing key
  // means expanded) — the same control and the same contract as the backpack
  // advisory beside it, so neither card can collapse the other.
  try {
    wireCardToggle(hostEl, {
      card: '[data-gp-advice-card]',
      key: 'td_pack_advice_expanded',
      keep: '.gpa-head'
    });
  } catch (_) { /* a stub dock without a DOM never breaks the modal */ }
  var applyBtn = hostEl.querySelector ? hostEl.querySelector('[data-gpa-apply]') : null;
  if (applyBtn && applyBtn.addEventListener) {
    applyBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      applyGearPackAdvice(model);
      repaint();
    });
  }
  var undoBtn = hostEl.querySelector ? hostEl.querySelector('[data-gpa-undo]') : null;
  if (undoBtn && undoBtn.addEventListener) {
    undoBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      // One-shot inside the owner: a second press cannot replay a stale map.
      try { _restorePackPreApply(); } catch (_) {}
      repaint();
    });
  }
  // Starter chips. The index resolves against THIS render's grouped rows, so a
  // chip cannot name a row the card did not render (no category name is
  // interpolated into an attribute).
  var starterChips = hostEl.querySelectorAll ? hostEl.querySelectorAll('[data-gpa-starter]') : [];
  for (var si = 0; si < starterChips.length; si++) {
    (function (chip) {
      chip.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var idx = parseInt(chip.getAttribute('data-gpa-starter') || '', 10);
        var group = (idx >= 0 && model.starters[idx]) ? model.starters[idx] : null;
        if (!group) return;
        applyGearPackAdviceStarters(group);
        repaint();
      });
    }(starterChips[si]));
  }
  // The Ultralight shortcut: one call to the host's owner of the mode. The host
  // re-renders the list, and the list's own mount re-renders this card + the
  // footer — so the card does NOT repaint itself here (a second repaint would
  // rebuild the same card twice for one press).
  var modeBtn = hostEl.querySelector ? hostEl.querySelector('[data-gpa-mode]') : null;
  if (modeBtn && modeBtn.addEventListener && typeof ctx.onSetMode === 'function') {
    modeBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      // No try/catch: the host OWNS the mode and already reports its own
      // failures. A swallowed call here is how a shortcut that does nothing
      // looks identical to one that worked (the card's write path keeps its
      // guard because `gearPackChecklistMutation` is per-row and best-effort).
      ctx.onSetMode(modeBtn.getAttribute('data-gpa-mode') || 'ultralight');
    });
  }
  return true;
}

export {
  mountGearPackAdvice, buildGearPackAdviceHtml, gearPackAdviceModel,
  applyGearPackAdvice, applyGearPackAdviceStarters, PREVIEW_ITEM_CAP
};
