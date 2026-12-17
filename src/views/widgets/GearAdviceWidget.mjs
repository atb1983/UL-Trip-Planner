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
 * `_setPackPreApply` FIRST, so the pack's own restore seam always has a map to
 * return to (spec §9.4). The card itself offers NO Undo control — see
 * `_gpaBodyHtml`.
 *
 * The card carries NO strategy selector (spec §9.1d). It states the mode it is
 * answering and names the chip, which renders in this same modal's checklist
 * column — so "one control, one owner" is one screen rather than two surfaces,
 * and the card never needs an "open the pack" link to a surface it is already
 * inside.
 *
 * ONE state overrides all of that: `needsForecast` (spec §9.1g). With no weather
 * plugin or no API key the pack forces `manual`, so neither auto list runs and no
 * row can carry the tier badge — and the card must say THAT rather than caption
 * the strategy the user stored. In that state it names the gate, drops the
 * comparison and the shortcut, and keeps offering its starter categories. The
 * flag is the one fact it cannot read for itself; the MODE it reads itself, so
 * the caption can never go stale behind a host's publish.
 */

import { _esc, _fmtWt, _gearMode, _strategyModeDelta, gearPackChecklistProgress,
  gearPackChecklistMutation, gearPackChecklistBatch, _setPackPreApply,
  _catOrder, _catKey, _catLabel, _isPluginEnabled,
  gearPackPlanRowNames, _readDraft, _getAllClosetItems, _getPackedState, _gk, gearPackLighterSwaps,
  _normGearName, _subCaption, _checklistPresentSet, gearPackDrawnSubjectSet, LAYER_CLS_SUB, _thumb,
  _itemVisual, _accessorySubForName } from '/js/widgets/GearPackCore.mjs';
import { mealPlanBrief } from '/js/services/MealPlanBrief.mjs';
// The day's dark window, from the ONE owner of the rule (GearKit), reached
// through GearPackCore's `_gk` seam — the same bridge every weight read in this
// card already goes through. GearKit.mjs is a CLASSIC include that publishes
// `window.GearKit`; it has no named exports, so importing helpers from it was a
// module-graph error ("doesn't provide an export named readTripDarkWindow").
// This card only RENDERS the verdict — it never parses a sunrise of its own.
import { resolveText } from '/js/i18n-bridge.mjs';
// The activity NAME a swap-risk sentence carries ("not rated for your activity
// (Cycling)"). The four canonical labels and their dict keys have one owner
// already, so the card indexes it rather than keeping a second table.
import { ACTIVITY_LABELS, ACTIVITY_LABEL_KEYS } from '/js/route-ui-helpers.mjs';
import { cardToggleButtonHtml, wireCardToggle } from '/js/card-toggle.mjs';

// A mode has TWO dictionary names, and using the wrong one is a shipped defect,
// not a style choice.
//
//   cta   the strategy popover's own choice label. It is an INSTRUCTION —
//         "Show Recommendations" is what the radio says when you are being
//         offered the list. `ultralight`/`recommended` are not adjectives
//         here, they are the verbs those buttons carry.
//   noun  the same mode as a THING, for a sentence that is about the list
//         rather than offering it.
//
// The card's caption is "Showing {mode}": a statement about what is on screen.
// It was given `cta`, and "Showing" + "Show Recommendations" rendered the
// user-reported "Showing Show Recommendations" (both locales). The two forms
// are separate keys rather than a stripped string, because a substring of a
// translated sentence is not a phrase a translator signed off on — and
// `scripts/audit-pack-mode-copy.mjs` is the gate that holds both of them to it.
var MODE_LABELS = {
  manual: {
    cta: ['widget.gearpack.strategy.manual', 'Manual'],
    noun: ['widget.gearpack.mode.manual', 'Your pack']
  },
  recommended: {
    cta: ['widget.gearpack.strategy.recommended', 'Normal recommendations'],
    noun: ['widget.gearpack.mode.recommended', 'Recommendations']
  },
  ultralight: {
    cta: ['widget.gearpack.strategy.ultralight', 'Ultralight focus'],
    noun: ['widget.gearpack.mode.ultralight', 'Ultralight']
  }
};

function _t(key, fallback, vars) {
  try { return resolveText(key, fallback, vars); } catch (_) { return fallback || key; }
}

/**
 * Which category's items the starter list is showing.
 *
 * Module scope, not per-paint, and the reason is measured rather than tidy: the
 * card repaints on every checklist change, weight edit and click in the modal's
 * main column, so a selection held in the render would snap back to the first
 * category every time the user changed anything. The card is a singleton modal
 * companion, so one variable is the whole lifetime of the selection. It stores
 * the taxonomy's category KEY, not an index — the starters are regrouped and
 * reordered on every recompute, so an index would point at a different category
 * the moment the engine's answer changed.
 */
var _starterSelKey = null;

/**
 * Whether the swaps' FIT warning is open.
 *
 * Module scope for the same measured reason as `_starterSelKey`: the card
 * repaints on every checklist change, so an open state held in the render would
 * slam shut the moment the user ticked something. It is a disclosure, not a
 * write — nothing here is persisted.
 */
// Which swap rows have their "why this may not suit the trip" detail open.
// Keyed by the swap's index in the rendered list, so a repaint keeps the
// explanation the user opened beside the swap it belongs to.

/** The items list's element id, the one every chip points `aria-controls` at. */
function _itemsId() {
  return 'gpa-items';
}

/**
 * What a set of starter rows is worth, stated HONESTLY.
 *
 * A total that silently added the known weights and dropped the unknown ones
 * would be a lie of the exact kind this card exists to avoid: on the trip that
 * produced the report, one of five categories had **no weights at all** and the
 * other four did, so a bare "1.21 kg" would read as the cost of the whole block
 * while covering 9 of 13 items. So the unweighed count is carried alongside and
 * the copy has a separate key for it — a total is never printed without saying
 * how much of it is a floor.
 *
 * @param {Array} items — `{name, wt, …}` rows.
 * @returns {{n: number, knownG: number, unweighed: number}}
 */
function _starterTotals(items) {
  var list = Array.isArray(items) ? items : [];
  var knownG = 0;
  var unweighed = 0;
  for (var i = 0; i < list.length; i++) {
    var g = Number(list[i] && list[i].wt) || 0;
    if (g > 0) knownG += g; else unweighed++;
  }
  return { n: list.length, knownG: knownG, unweighed: unweighed };
}

/**
 * The sentence for a set of starter rows' weight, chosen so it is never
 * nonsense.
 *
 * Three shapes, because the two obvious ones are both false or silly: a total
 * that adds the known weights and drops the unknown ones reads as the cost of
 * everything, and "0 g known" reads as a measurement nobody took. So an
 * all-unweighed set says so, a partly-weighed one says how much is a floor, and
 * only a fully-weighed one states a plain total.
 */
/**
 * The FALLBACKS, one per key.
 *
 * `_t(key, fallback)` falls back whenever the dictionary lacks the key — and the
 * unit sandboxes (and any paint before the dict loads) are exactly that case. The
 * first version passed ONE plural fallback for all six shapes, so a single-item
 * list printed "1 items · 0 g known" in every sandbox with no dictionary while
 * the real app printed the right thing: a fallback that disagrees with its own
 * key is a second, quieter vocabulary. So the fallback lives with the key.
 */
var START_TOTAL_FB = {
  'widget.gearPack.advice.startTotalOne': '{n} item · {wt} known',
  'widget.gearPack.advice.startTotal': '{n} items · {wt} known',
  'widget.gearPack.advice.startTotalPartialOne': '{n} item · {wt} known · {u} unweighed',
  'widget.gearPack.advice.startTotalPartial': '{n} items · {wt} known · {u} unweighed',
  'widget.gearPack.advice.startTotalNoWeightsOne': '{n} item · weights unknown',
  'widget.gearPack.advice.startTotalNoWeights': '{n} items · weights unknown'
};

/** The whole block's total key. */
function _startTotalKey(t) {
  if (t.knownG <= 0) {
    return t.n === 1 ? 'widget.gearPack.advice.startTotalNoWeightsOne'
      : 'widget.gearPack.advice.startTotalNoWeights';
  }
  if (t.unweighed > 0) {
    return t.n === 1 ? 'widget.gearPack.advice.startTotalPartialOne'
      : 'widget.gearPack.advice.startTotalPartial';
  }
  return t.n === 1 ? 'widget.gearPack.advice.startTotalOne' : 'widget.gearPack.advice.startTotal';
}

/**
 * One weight cell. An unknown weight is an em dash, not a blank and not a "0 g":
 * the column stays aligned across rows, and a dash reads as "not known" where a
 * zero would read as "weighs nothing" — which is a different, and false, claim.
 */
function _wtCellHtml(wt) {
  var g = Number(wt) || 0;
  return '<span class="gpa-item-wt' + (g > 0 ? '' : ' gpa-item-wt--none') + '">'
    + (g > 0 ? _esc(_fmtWt(g)) : '\u2014') + '</span>';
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
 * @param {Array} rows — `{name, cat, wt, must, rec, why, trigger}` from the host.
 * @returns {Array} ordered `{key, cat, label, items: [...]}` groups.
 */
/**
 * The order ONE category's rows are listed in.
 *
 * The list used to arrive in whatever order the engine emitted its layers,
 * which put a "just in case" optional extra beside the base kit and left the
 * reader to work out which rows mattered. The rank is built from the engine's
 * OWN severity — the REQUIRED tier first, then a row it never tiered, then the
 * OPTIONAL extra — and inside a tier the rows this trip's FORECAST added lead,
 * because those are the ones the weather put on the list. Nothing here decides
 * a tier; it only sorts by the one the row already carries.
 *
 * `Array.prototype.sort` is stable, so rows of equal rank keep the engine's own
 * order rather than a new, arbitrary one. Applied where the list is RENDERED
 * (`_starterItemsHtml`), so the hosted path and a model handed straight to the
 * renderer cannot disagree about the order.
 */
function _starterRank(it) {
  var row = it || {};
  // RECOMMENDED goes LAST. `rec` is checked FIRST, because the badge below is
  // the same mark for `must || rec` — a row that the engine both requires and
  // recommends is still a recommendation, and ranking it by `must` floated it to
  // the top of the list, which is where the reader lost the trip's own rows
  // (user report: "shows recommended on top of the list instead of the bottom").
  var tier = row.rec === true ? 2 : (row.must === true ? 0 : 1);
  return tier * 2 + (row.trigger === 'weather' ? 0 : 1);
}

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
    // THE ROW'S OWN SUBCATEGORY, carried so the write files the item where the
    // advice row already shows it. The starter write used to pass the CATEGORY
    // only, so the add had no filing for the row and the checklist re-derived
    // one from the name: "UL Windbreaker" — a Clothing › Shell item — landed
    // under Accessory › Detail (user report: "when adding the items they are
    // showing in the incorrect category"). `_subCaption` is the same owner the
    // pack rows, the popovers and the ghost repair read, so an owned row keeps
    // its real filing; the layer token is only the fallback for a catalog gap
    // row that has no subcategory of its own.
    var rowSub = '';
    try { rowSub = _subCaption(row) || ''; } catch (_) { rowSub = ''; }
    if (!rowSub) {
      var rowLayerCls = (row._layer && row._layer.cls) || '';
      rowSub = (rowLayerCls && LAYER_CLS_SUB[rowLayerCls]) ? LAYER_CLS_SUB[rowLayerCls] : '';
    }
    byKey[key].items.push({
      // STABLE ID, minted here. The renderer sorts a COPY (rank is a reading
      // order), and each row now has its own press — so the attribute carries
      // an id this build minted rather than a position in whatever order the
      // card happens to paint.
      id: byKey[key].items.length,
      // The row's glyph (user report: "emoji is missing"). `_thumb` is the same
      // owner the pack rows and the detail popovers resolve a glyph through, so
      // a starter row and the checklist row it becomes cannot disagree; a
      // catalog gap row carries its own `_thumb`, which wins.
      icon: row._thumb || row.icon || row.thumb || _thumb(row),
      name: row.name,
      sub: rowSub,
      wt: Number(row.wt) || 0,
      must: row.must === true,
      rec: row.rec === true,
      // A fact about the CLOSET, carried from the source row: the pack decides
      // it (`_closetMatch` absent), and the card only reports it — the badge
      // beside the name and the warning on the (+) press both read this.
      notInCloset: row.notInCloset === true,
      // The row's OWN sentence, written by the code that produced its tier, and
      // the engine's token for WHY the layer was required. Neither is composed
      // here: the card explains the row, it does not re-derive it. The trigger is
      // carried AS the engine wrote it — one field with one meaning, interpreted
      // in the one place that renders it.
      why: typeof row.why === 'string' ? row.why : '',
      trigger: typeof row.trigger === 'string' ? row.trigger : ''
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
 * @param {{starters?: Array, onSetMode?: Function, needsForecast?: boolean}}
 *   [ctx] — what the HOST hands the card: the starter rows the mount already
 *   computed, the one callback that changes the mode, and whether the two auto
 *   strategies are shut out for want of a forecast. All are optional, so a card
 *   rendered without them offers what it cannot honour.
 *
 *   `needsForecast` is the ONE thing the card cannot read for itself — it is the
 *   host's weather/key state. The mode is NOT passed in: the card reads the
 *   stored strategy directly (the same seam it always did), because a mode
 *   published by the HOST is only as fresh as the host's own publish, and a
 *   stale one left the caption arguing for the mode the user had just left
 *   (measured — the mode-switch group in `GearPackWidget.tests.js`).
 * @returns {{mode: string, needsForecast: boolean,
 *   progress: {packed: number, total: number},
 *   packable: (null|{total: number, remaining: number}),
 *   delta: (null|{dropped: Array, added: Array, dwG: number, identical: boolean}),
 *   starters: Array, canSwitchMode: boolean}}
 */
function gearPackAdviceModel(ctx) {
  var host = ctx || {};
  // The mode the card ANSWERS is the host's when the host publishes it, and the
  // fallback is the stored strategy. Reading storage alone was the lie: the pack
  // forces `manual` whenever the auto lists have no forecast to answer, so the
  // stored `recommended` stayed on the caption of a card describing a manual
  // pack (measured: the caption named the STORED strategy while the list held
  // no recommendation rows at all; the string it printed was "Showing Show
  // Recommendations", which is the second half of why `MODE_LABELS` exists).
  var needsForecast = host.needsForecast === true;
  var mode = 'manual';
  try { mode = _gearMode() || 'recommended'; } catch (_) {}
  // A gated pack IS a manual pack — the host forces it (see `_publishForecastGap`
  // in GearPackWidget) — so the card answers the mode that is really running
  // rather than the stored one it cannot honour. Read from `needsForecast` and
  // not from a host-published mode, so this is fresh by construction: nothing to
  // go stale between the mode write and the repaint that follows it.
  if (needsForecast) mode = 'manual';
  var progress = { packed: 0, total: 0, pct: 0 };
  if (host.progress && typeof host.progress === 'object') progress = host.progress;
  else { try { progress = gearPackChecklistProgress() || progress; } catch (_) {} }
  // …and the numbers of the SUBJECT the card's own bulk write acts on. The
  // progress above is the pack's UNIVERSE (what the trip asks for, the ghosts
  // and the checklist); "Pack them all" packs the checklist ∪ the plan-derived
  // rows, which can be one fewer. Stating the universe beside a button that
  // acts on the subject is how the card promised 22 items and the footer said
  // 21 remaining (user report). `null` when the pack does not publish the
  // count — the sentence then keeps its old number rather than inventing one.
  var packable = null;
  if (host.packable !== undefined) packable = host.packable;
  else {
    try {
      var packBridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      if (packBridge && typeof packBridge.packableCount === 'function') packable = packBridge.packableCount();
    } catch (_) { packable = null; }
  }
  // `_strategyModeDelta` is self-sufficient: with no weather context and no
  // draft it reads both itself, so the card states the engine's comparison
  // rather than a second one computed here. An unknown mode gets no delta —
  // a comparison the engine never answered is not a result to render. Neither
  // does a GATED pack: the comparison is between two auto lists, and neither of
  // them is the list on screen, so rendering it would state a trade the user
  // cannot make while the key is missing.
  // …and neither does a MANUAL pack. `_strategyModeDelta('ultralight')` compares
  // RECOMMENDED with ULTRALIGHT — two lists the user is not holding — so on a
  // manual pack it printed a trade about somebody else's list while the rows that
  // DO answer "what this trip asks for that you lack" sat underneath it. That is
  // the reported symptom: switching Recommendations → Manual left the card
  // looking unchanged, advising a swap the manual pack cannot make (user report:
  // "if I switch from recommendations to manual, the pack advice is not updated,
  // or at least it doesn't seem to recommend me anything"). The starters are the
  // manual mode's advice; see the `m.mode === 'manual'` branch in `_gpaBodyHtml`.
  var delta = null;
  if (!needsForecast && mode !== 'manual' && MODE_LABELS[mode]) {
    // ONE WEATHER CONTEXT. The delta used to let Core re-read the forecast for
    // itself while the checklist was built from the host's `wxCtx`, so the card
    // could advertise `severeOnly` storm rows a calm trip's list never carries
    // (user report: the advice named UL Storm Pants/Boots over a list that had
    // none of them). The host hands its own context through, so both surfaces
    // answer one forecast.
    try { delta = _strategyModeDelta('ultralight', host.weather || null, host.draft || null); } catch (_) { delta = null; }
  }
  // ── MEALS: has the Hydration & Nutrition planner been used for this trip? ──
  // The pack's food comes FROM that planner: no picks means the checklist is
  // carrying the engine's baseline ration, and the card said nothing about it,
  // so an unplanned trip and a dialed one looked the same here (user request:
  // "if the user hasn't added meals or hydration using the … planner the pack
  // advice should mention it").
  //
  // `null` when the question cannot be answered — the plugin is off, or the
  // planner's bridges are not loaded — and the card then says NOTHING. An
  // unmeasured plan must never be reported as an empty one.
  var meals = null;
  try {
    // The catalogue id, not a legacy pair: 'nutrition' and 'hydration' are not
    // plugin ids in this app, so asking for them answered "off" forever.
    if (_isPluginEnabled('hydrationNutrition')) {
      var brief = null;
      try { brief = mealPlanBrief(_readDraft() || {}); } catch (_) { brief = null; }
      if (brief) {
        var planRows = 0;
        try { planRows = gearPackPlanRowNames().length; } catch (_) { planRows = 0; }
        // Either half counts as USE: picks in the planner, or rows it already
        // wrote onto this checklist. A planner the user has touched is not a
        // step still to be taken.
        meals = { planned: !!brief.hasPicks || planRows > 0, servings: brief.servings };
      }
    }
  } catch (_) { meals = null; }
  // ── SWAPS: the half of the card that is about the pack the user HOLDS ──
  // The starters can only ever say what is MISSING, and on a checklist the plan
  // already filled that list is empty — so the card's whole answer to a 4-item
  // pack was "pack them all", and a MANUAL pack (which the optimizer fills with
  // nothing) read as "no advice" (user report: "it seems to wait for me to pack
  // stuff before giving me advice … in manual mode it is not suggesting
  // anything"). A swap is advice about a row that is already there.
  var swaps = [];
  try { swaps = gearPackLighterSwaps() || []; } catch (_) { swaps = []; }
  // ── THE DARK WINDOW'S ROW IS A STARTER ───────────────────────────────────
  // A pre-dawn start (or a finish after dark) asks for one thing this trip
  // otherwise never lists: a lamp. It is INJECTED into the grouped rows rather
  // than painted as a block beside them (see `_withDarkLampRow`), so the chip,
  // the caption, the bulk press and the row press all describe one list.
  var starterGroups = _groupStarters(host.starters);
  try { starterGroups = _withDarkLampRow(starterGroups, mode); } catch (_) { /* the clock is best-effort */ }
  return {
    mode: mode,
    needsForecast: needsForecast,
    swaps: swaps,
    progress: progress,
    meals: meals,
    // {total, remaining} of what the card's bulk write covers, or null.
    packable: packable,
    delta: delta,
    starters: starterGroups,
    // Whether those rows were really published. `false` means the list is
    // UNKNOWN, not empty — the manual branch states its completion claim only
    // over a list that was computed and came back empty.
    startersKnown: host.startersKnown !== false,
    // The shortcut exists only where the host can honour it: it writes through
    // the SAME pair the strategy chip writes through, so the card is a shortcut
    // to the chip's answer, never a second writer for the mode. A gated pack is
    // never offered it — the chip beside it already states that the switch needs
    // a forecast, and a control that cannot change the list is not a control.
    canSwitchMode: !needsForecast && typeof host.onSetMode === 'function' && mode !== 'ultralight'
  };
}

function _modeNoun(mode) {
  var key = (MODE_LABELS[mode] || MODE_LABELS.manual).noun;
  return _t(key[0], key[1]);
}

// ── Rows ────────────────────────────────────────────────────────────────────
// The engine hands the comparison as two LISTS (dropped / added), not as
// pairs: pairing them would be the card inventing a claim the engine never
// made. Each row states its own name and weight, and the tier vocabulary is
// the engine's own words for what the lists mean.
//
// The ONE pairing the card does state is the one the OWNER stated: a swap row
// carries `to` — the pick its slot moves to — so a drop reads as a replacement
// rather than as "you go without a shell". It is reported, never inferred: a
// row without `to` simply has no such note.
function _rowHtml(kind, row, act) {
  var it = row || {};
  var wt = Number(it.wt) || 0;
  // A SWAP states BOTH halves as two stacked lines — the row it replaces on top,
  // the pick taking its place below — instead of a sentence. The "swapped for
  // <name>" note is gone (user report: "we do not need the word swapped for … we
  // are showing 150 g but we do not know if 150 g is lighter or heavier than the
  // old element, or it is just the weight of the new item"): the tag beside it
  // already said Swap, so the words only repeated the tag, and ONE weight under
  // two names could not say whose it was. Each line carries its own name and its
  // own weight, and the saving between them is the third column — the same shape
  // the per-row swaps block uses, so the card has ONE idea of what a swap looks
  // like. The arrow is CSS (`.gpa-swap-new .gpa-to`), not a word to translate.
  if (kind === 'swap') {
    var fromWt = Number(it.fromWt) || 0;
    var saved = (fromWt > 0 && wt > 0) ? (fromWt - wt) : 0;
    return '<li class="gpa-row gpa-row--swap gpa-row--tagged">'
      + '<span class="gpa-tag gpa-tag--swap">'
      + _esc(_t('widget.gearPack.advice.deltaSwapTag', 'Swap')) + '</span>'
      + '<span class="gpa-swap-lines"' + (it.to ? ' data-gpa-open-swap-from="' + _esc(it.to) + '" role="button" tabindex="0" title="' + _esc(_t('widget.gearPack.advice.openSwapPicker', 'Open swap picker')) + '" aria-label="' + _esc(_t('widget.gearPack.advice.openSwapPickerAria', 'Open swap picker for {from}', { from: it.to })) + '"' : '') + '>'
      + (it.to
        ? '<span class="gpa-swap-line gpa-swap-old"><span class="gpa-name">' + _esc(it.to) + '</span>'
          + (fromWt > 0 ? '<span class="gpa-wt gpa-wt--before">' + _esc(_fmtWt(fromWt)) + '</span>' : '')
          + '</span>'
        : '')
      + '<span class="gpa-swap-line gpa-swap-new"><span class="gpa-to">' + _esc(it.name || '') + '</span>'
      + (wt > 0 ? '<span class="gpa-wt">' + _esc(_fmtWt(wt)) + '</span>' : '')
      + '</span></span>'
      + (saved > 0 ? '<span class="gpa-save">\u2212' + _esc(_fmtWt(saved)) + '</span>' : '')
      + '</li>';
  }
  // The DROP side of a trade the OWNER stated: this row leaves and the named pick
  // takes its place. Named once, behind the arrow that says so, instead of the
  // retired phrase — a drop is not a swap, so it keeps its tag and takes no
  // second weight line.
  var to = (kind === 'drop' && it.to)
    ? '<span class="gpa-to gpa-to--arrow">' + _esc(it.to) + '</span>'
    : '';
  return '<li class="gpa-row"><span class="gpa-tag gpa-tag--' + kind + '">'
    // The chip's own words for the two lists (`widget.gearPack.delta.drops`
    // / `.adds`): the card promotes that comparison, so it must not describe
    // the same lists with a vocabulary of its own. A replacement is neither of
    // those — it is one rule moving one slot — so it has its own word.
    + _esc(kind === 'swap' ? _t('widget.gearPack.advice.deltaSwapTag', 'Swap')
      : (kind === 'drop' ? _t('widget.gearPack.delta.drops', 'Drops')
        : _t('widget.gearPack.delta.adds', 'Adds')))
    + '</span><span class="gpa-name">' + _esc(it.name || '') + '</span>'
    + to
    + (wt > 0 ? '<span class="gpa-wt">' + _esc(_fmtWt(wt)) + '</span>' : '')
    // `act` is the row's OWN press, when the block has one to offer — appended
    // last so the weight keeps the edge it shares with every other row.
    + (act || '')
    + '</li>';
}

/**
 * The names the checklist HOLDS, normalized — any tick state. A trade row is
 * only news if the press would change it, and "change" is measured against this
 * set, never against a second idea of what the pack contains.
 */
function _packPresentSet() {
  var out = {};
  var addName = function (name) {
    var key = _normGearName(name);
    if (key) out[key] = true;
  };
  try {
    var chk = _getPackedState() || {};
    var present = _checklistPresentSet(chk);
    for (var k in present) {
      if (Object.prototype.hasOwnProperty.call(present, k)) addName(k);
    }
  } catch (_) { /* no checklist readable: nothing is filtered */ }
  // …AND the rows the checklist actually DRAWS. The auto modes render the
  // engine's picks for this trip beside the user's own entries, so a row can be
  // on screen — tickable, wearing the pack's own ✨ badge — without a checklist
  // key of its own. A map-only presence test then offered "adds UL Storm Pants"
  // under a checklist that already showed UL Storm Pants (user report 2026-11).
  // `gearPackDrawnSubjectSet()` is the publisher's own list of what it drew and
  // answers null before any pack has drawn — then the map is the only truthful
  // answer, never a list narrowed to nothing.
  try {
    var drawn = gearPackDrawnSubjectSet();
    if (drawn) {
      for (var d in drawn) {
        if (Object.prototype.hasOwnProperty.call(drawn, d)) addName(d);
      }
    }
  } catch (_) { /* no drawn subject yet: the checklist map stands alone */ }
  return out;
}

/**
 * The rows the delta block will PRINT, and the net they add up to.
 *
 * Filtered against the checklist (a "drops" row the pack never held describes
 * the other list; an "adds" row it already holds changes nothing), then paired
 * one-for-one with the drop that opens its slot:
 *   - a drop that NAMES its replacement (`row.to`) IS that pair, because the
 *     owner stated it, so it is read rather than re-inferred;
 *   - otherwise the slot key (`category::layer`) pairs them.
 * The pool is the rows being dropped, NEVER the catalog trade: the pack trade
 * (`delta.swap`) and the catalog trade name different rows, so pairing its
 * additions against the catalog drops matched nothing and every incoming item
 * was printed a SECOND time as an "adds" row beside the drop that already said
 * "swapped for" it (user report: "drops Trail Pants / Shorts swapped for UL
 * Storm Pants ... adds UL Storm Pants").
 *
 * `netShown` is the sum of exactly those rows: the only weight the block may
 * state, because it is the one the reader can re-derive from the screen.
 */
function _deltaRows(delta, present) {
  var trade = {
    dropped: Array.isArray(delta.dropped) ? delta.dropped : [],
    added: Array.isArray(delta.added) ? delta.added : []
  };
  var swap = (delta.swap && typeof delta.swap === 'object') ? delta.swap : null;
  var swapped = {
    dropped: swap && Array.isArray(swap.dropped) ? swap.dropped : [],
    added: swap && Array.isArray(swap.added) ? swap.added : []
  };
  // A PRESENT `swap` IS THE ANSWER, even when it is empty. The owner computes it
  // against the pack, so `{dropped: [], added: []}` means "switching changes
  // nothing this checklist holds" — not "fall back to the catalog trade". That
  // fallback re-advertised catalog picks the pack cannot hold (the reported
  // "offers UL Storm Pants, then updates my checklist to Ultralight" card). The
  // trade remains the fallback for a delta built without one.
  var useSwap = !!(delta.swap && typeof delta.swap === 'object');
  var rows = {
    dropped: (useSwap ? swapped.dropped : trade.dropped).slice(),
    added: (useSwap ? swapped.added : trade.added).slice()
  };
  var held = present || {};
  // Presence gates what CHANGES THIS CHECKLIST; it must not gate what the
  // TRADE IS. Pair from the full trade, so an empty pack still reads as a swap
  // ("Trail Pants → UL Storm Pants") instead of a list of additions.

  var slotKey = function (row) {
    var r = row || {};
    var cat = '';
    try { cat = _catKey(r.cat || '') || String(r.cat || ''); } catch (_) { cat = String(r.cat || ''); }
    var layer = String(r.layer || '');
    return (cat && layer) ? (cat + '::' + layer) : '';
  };
  var pool = rows.dropped.slice();
  var addPairs = [];
  var pairedNames = {};
  var i, pi;
  for (i = 0; i < rows.added.length; i++) {
    var toRow = rows.added[i] || {};
    var toName = _normGearName(toRow.name);
    // Already in the pack: the trade to this row has happened, so it is not a
    // row the press would change.
    if (toName && held[toName] === true) continue;
    var fromRow = null;
    for (pi = 0; toName && pi < pool.length; pi++) {
      if (_normGearName(pool[pi] && pool[pi].to) === toName) { fromRow = pool[pi]; pool.splice(pi, 1); break; }
    }
    if (!fromRow) {
      var sk = slotKey(toRow);
      if (sk) {
        for (pi = 0; pi < pool.length; pi++) {
          if (slotKey(pool[pi]) === sk) { fromRow = pool[pi]; pool.splice(pi, 1); break; }
        }
      }
    }
    if (fromRow) pairedNames[_normGearName(fromRow.name)] = true;
    addPairs.push({ to: toRow, from: fromRow });
  }
  var dropped = rows.dropped.filter(function (row) {
    var nm = row && row.name;
    if (!nm) return true;
    var key = _normGearName(nm);
    // A PAIR IS A SWAP even when the pack does not hold the outgoing row yet:
    // the trade is what the mode changes about the plan, and that is exactly
    // what an empty pack is deciding whether to adopt.
    if (pairedNames[key] === true) return false;
    return held[key] === true;
  });
  var swapCount = 0;
  for (i = 0; i < addPairs.length; i++) if (addPairs[i].from) swapCount++;
  var netShown = 0;
  for (i = 0; i < dropped.length; i++) netShown -= Math.abs(Number(dropped[i] && dropped[i].wt) || 0);
  for (i = 0; i < addPairs.length; i++) {
    var inWt = Math.abs(Number(addPairs[i].to && addPairs[i].to.wt) || 0);
    netShown += addPairs[i].from
      ? (inWt - Math.abs(Number(addPairs[i].from.wt) || 0))
      : inWt;
  }
  var added = rows.added.filter(function (row) {
    var nm = row && row.name;
    return !nm || held[_normGearName(nm)] !== true;
  });
  return { dropped: dropped, added: added, addPairs: addPairs, swapCount: swapCount, netShown: netShown };
}

/**
 * The press that adds ONE row, for the rows the bulk write refuses.
 *
 * An "adds" row names an item this pack does not carry, and the block offers no
 * BULK write over a list that only adds weight — so the row sat there with
 * nothing to press (user report: "how can I swap or add them? there is not +
 * button"). The bulk refusal is right: the list as a whole would make the pack
 * heavier. The row on its own is still the reader's decision, so it carries the
 * same icon-only 44px press the swap rows use, and one write.
 */
function _gpaAddBtnHtml(row, idx) {
  var nm = String((row && row.name) || '');
  var aria = _t('widget.gearPack.advice.addAria', 'Add {name} to checklist', { name: nm });
  return '<button type="button" class="gpa-btn gpa-btn--ghost gpa-btn--mini gpa-add-ico" data-gpa-add="' + idx
    + '" title="' + _esc(aria) + '" aria-label="' + _esc(aria) + '">+</button>';
}

function _deltaBlockHtml(m, delta) {
  // THE ROWS THE BUTTON WILL WRITE, not the catalog rows the engine compared.
  // `delta.dropped`/`.added` are the mode-to-mode TRADE: catalog entries the
  // other mode offers and this one does not. The press writes the same trade in
  // the PACK's own rows (`delta.swap`), and the two differ whenever the pack
  // holds its own item in that slot — which is the ordinary case, and was the
  // measure: the card listed a catalog pick the pack never carried while the
  // press replaced the user's own row. So when the owner answered a pack trade,
  // the rows follow it. The trade stays the fallback (a delta handed over
  // without one), and the HEADLINE stays the plan comparison on purpose: `dwG`
  // is the whole-plan figure, and re-deriving it from these rows would state a
  // saving the missing layers, not the swaps, account for.
  // THE BLOCK STATES WHAT IT PRINTS. `_deltaRows` filters the trade to this
  // checklist and pairs it one-for-one; `dwG` is the NET OF THOSE ROWS, not the
  // plan-to-plan `delta.dwG`. That figure counts layers this pack never touches,
  // so it could not be re-derived from the rows and sat over a list that
  // contradicted it (user report: rows summing to +30 g under "saves 710 g").
  var shown = _deltaRows(delta, _packPresentSet());
  var dropped = shown.dropped;
  var added = shown.added;
  var addPairs = shown.addPairs;
  var swapCount = shown.swapCount;
  var dwG = shown.netShown;
  var i;
  // `dwG` is (ultralight − current): a NEGATIVE number is the saving, and a
  // positive one is an honest addition rather than a saving dressed up.
  //
  // The headline is MODE-RELATIVE, and that is the part that was a lie: once
  // the card has switched (through its own shortcut or the chip), "Switching to
  // Ultralight would save 180 g" sat on a card already answering Ultralight —
  // describing a switch that had already happened. Same comparison, two words:
  // in Ultralight it is what Ultralight does to the pack the user is holding.
  var isUl = m.mode === 'ultralight';
  // A mode whose list is HEAVIER is not a mode to recommend, and the card used
  // to say "Switching to Ultralight would add 240 g" beside a button offering
  // to do exactly that (user report: "in recommended mode it is even
  // recommending heavier elements!"). The comparison is still worth stating —
  // it is the reason NOT to switch — so it is stated as a conclusion, with no
  // write offered, and the swaps above it are where the pack really loses
  // weight.
  if (dwG > 0 && !dropped.length && !addPairs.length) {
    return '<div class="gpa-block">'
      + '<div class="gpa-headline">' + _esc(_t(
        isUl ? 'widget.gearPack.advice.deltaAlreadyLightest' : 'widget.gearPack.advice.deltaUltraHeavier',
        isUl ? 'You are already on the lighter list' : 'Ultralight has no lighter pick for this trip')) + '</div>'
      + '<p class="gpa-note">' + _esc(_t(
        isUl ? 'widget.gearPack.advice.deltaAlreadyLightestHint' : 'widget.gearPack.advice.deltaUltraHeavierHint',
        isUl
          ? 'The other list would add {wt}, so this pack stays as it is.'
          // No "the swaps above" here: this sentence renders in every mode and
          // with or without a swaps block, so it pointed at a block that may not
          // exist (AGENTS.md §5.6: a sentence about the app is a claim).
          : 'Its list would add {wt}, so your picks stay.',
        { wt: _fmtWt(dwG) })) + '</p>'
      + '</div>';
  }
  // THE MODE-DELTA BLOCK IS GONE, and its copy with it (user request, 2026-11-13:
  // the switch lives in the pack's own mode chip and in the modal's mode control
  // beside this card). The rows, the headline and the two mode-dependent actions
  // used to be built here and then thrown away by a bare `return ''` — free on screen,
  // but not to `audit:pack-mode-copy`, which measures what the card RESOLVES: every
  // recommended cell resolved "Switching to Ultralight…" while the card printed none
  // of it, so the gate demanded a switch shortcut over a comparison nobody could see
  // (4 × `cta-missing`). Building copy that cannot be printed is not advice; the two
  // conclusions ABOVE this point still render, and they are the ones with a reader.
  return '';
}

/**
 * The SWAPS block: rows the pack already answers, each with the lighter closet
 * item that does the same job.
 *
 * Every number is the OWNER's — the row's weight and the alternative's come
 * from `gearPackLighterSwaps` (which reads the pack and the closet), so a
 * "saves 180 g" here is the arithmetic the write below actually performs. The
 * card does not decide what is substitutable for what; the layer rule does.
 *
 * The press REPLACES one row with the other through the pack's own checklist
 * mutation, so a swap is one write and one Undo, not a remove the user has to
 * remember to add back.
 */
/**
 * THE PER-ROW SWAPS THE MODE'S OWN TRADE DOES NOT ALREADY COVER.
 *
 * The card carried two swap blocks that computed their advice independently: the
 * row-by-row "Lighter swaps" scan (`gearPackLighterSwaps`) and the mode delta's
 * own trade. They answered the same slot twice and disagreed — the delta said
 * "UL Windbreaker → UL Softshell" while the row scan offered "UL Windbreaker →
 * Cycling Beanie" (user report: "two separated blocks with swaps with different
 * styles and suggestions. they all should work together").
 *
 * The delta is the STRATEGY's answer and outranks a local scan: any row it
 * already replaces is dropped from the per-row list, and any candidate it
 * already brings in is not offered again. What survives is genuinely extra —
 * rows the engine's layer picker has no opinion about.
 */
/** The pairs the reader has ALREADY decided: "from>to", normalized.
 *
 *  A swap the reader applied must not be offered again (user report
 *  2026-12-13: "if the user swap the item, the packadvice suggestion row about
 *  the swapping should be removed"). The scan `gearPackLighterSwaps` is a
 *  question about the pack the user HOLDS, and it answers it again on every
 *  paint — so after the \u21C4 press the card kept drawing the row it had just
 *  acted on, which reads as a press that did nothing. The decision is recorded
 *  here at the press and filtered out of every later paint of this session. */
var _appliedSwapPairs = Object.create(null);

function _swapPairKey(s) {
  var a = _normGearName((s && s.name) || '');
  var b = _normGearName((s && s.to) || '');
  return a && b ? (a + '>' + b) : '';
}

/** Record a pair as decided, so no later paint offers it again. */
function _markSwapApplied(s) {
  var k = _swapPairKey(s);
  if (k) _appliedSwapPairs[k] = true;
}

function _liveSwaps(m) {
  var list = (m && Array.isArray(m.swaps)) ? m.swaps : [];
  var dropped = {}, added = {};
  var delta = m && m.delta;
  if (delta) {
    var trade = (delta.swap && typeof delta.swap === 'object') ? delta.swap : delta;
    var drops = Array.isArray(trade.dropped) ? trade.dropped : [];
    var adds = Array.isArray(trade.added) ? trade.added : [];
    for (var i = 0; i < drops.length; i++) if (drops[i] && drops[i].name) dropped[_pairNorm(drops[i].name)] = true;
    for (var j = 0; j < adds.length; j++) if (adds[j] && adds[j].name) added[_pairNorm(adds[j].name)] = true;
  }
  var out = [];
  for (var k = 0; k < list.length; k++) {
    var s = list[k] || {};
    if (!s.name || !s.to) continue;
    if (dropped[_pairNorm(s.name)]) continue;
    if (added[_pairNorm(s.to)]) continue;
    if (_appliedSwapPairs[_swapPairKey(s)]) continue;
    out.push(s);
  }
  return out;
}

function _pairNorm(n) { return String(n || '').trim().toLowerCase(); }

/**
 * WHY one swap may not suit the trip, in the user's own terms.
 *
 * Every fact comes from `swap.risk` (Core's `GearKit.matchAxes` verdict against
 * this trip's band × activity): the card words it, it never decides it. The
 * shape is the user's request — "it is lighter but it is not best for
 * temperature, or best for your activity" — with the actual reading named, so
 * "not best for temperature" is checkable against the item instead of a mood.
 */
/**
 * The coldest temperature the candidate is rated for, in °C.
 *
 * `risk.itemTemp` arrives as the band list the engine stores ("12–15°C ·
 * 15–18°C · >20°C"). Printed verbatim that list makes the reader assemble the
 * answer: the number that decides whether this swap is safe for THIS trip is
 * the lowest one. A range that states only an upper bound ("<5°C") has no
 * floor and a list with no numbers has nothing to quote — both fall back to the
 * bands exactly as the engine gave them, so the card never invents coverage.
 */
function _swapFloorC(itemTemp) {
  var s = String(itemTemp || '');
  if (!s || s.indexOf('<') >= 0) return null;
  var nums = s.match(/[\u2212\-]?\d+(?:\.\d+)?/g) || [];
  var lo = Infinity;
  for (var i = 0; i < nums.length; i++) {
    var n = parseFloat(String(nums[i]).replace('\u2212', '-'));
    if (!isNaN(n) && n < lo) lo = n;
  }
  return isFinite(lo) ? lo : null;
}

function _swapWhyText(risk) {
  var r = risk || {};
  var trip = String(r.tripTemp || '--');
  var item = String(r.itemTemp || '--');
  var actKey = String(r.actKey || '');
  var act = ACTIVITY_LABELS[actKey] || actKey || '--';
  if (actKey && ACTIVITY_LABEL_KEYS[actKey]) act = _t(ACTIVITY_LABEL_KEYS[actKey], act);
  var floorC = _swapFloorC(r.itemTemp);
  if (floorC != null) {
    var floorTxt = String(Math.round(floorC * 10) / 10);
    if (r.temp && r.act) {
      return _t('widget.gearPack.advice.swapWarnBothFloor',
        'Lighter, but it only works down to {floor} °C (this trip runs {trip}) — and it is not an {act} pick either.',
        { floor: floorTxt, trip: trip, act: act });
    }
    if (r.temp) {
      return _t('widget.gearPack.advice.swapWarnTempFloor',
        'Lighter, but it only works down to {floor} °C and this trip runs {trip} — it will not keep you warm.',
        { floor: floorTxt, trip: trip });
    }
  }
  if (r.temp && r.act) {
    return _t('widget.gearPack.advice.swapWarnBoth',
      'Lighter, but not rated for the temperature this trip needs ({trip}) or your activity ({act}) — its range is {item}.',
      { trip: trip, act: act, item: item });
  }
  if (r.temp) {
    return _t('widget.gearPack.advice.swapWarnTemp',
      'Lighter, but not rated for the temperature this trip needs ({trip}) — its range is {item}.',
      { trip: trip, item: item });
  }
  return _t('widget.gearPack.advice.swapWarnAct',
    'Lighter, but not rated for your activity ({act}).', { act: act });
}

/**
 * Does THIS swap carry a fit risk worth stating? `swap.risk` is Core's
 * `GearKit.matchAxes` verdict against the trip's band × activity.
 */
function _swapRiskOf(s) {
  if (!s || !s.risk) return null;
  return (s.risk.temp || s.risk.act) ? s.risk : null;
}

// The reason opens in a DIALOG (user request 2026-11-20: "remove [the warning
// button] and show the info in a dialog tapping on [the warn row]"). The shell
// owns the modal; this card only states what goes in it.
/** The closet record for the item a swap brings IN, or null.
 *
 *  The dialog states the pick's own picture and facts, so it has to find the
 *  item the row names — the swap carries names and grams, not a record. The
 *  lookup is a READ of the one closet list every surface reads; a name the
 *  closet does not hold (a catalogue pick) answers null and the dialog falls
 *  back to the name's own glyph. */
function _closetItemByName(name) {
  var nm = String(name || '').trim();
  if (!nm) return null;
  try {
    var list = _getAllClosetItems() || [];
    var want = _normGearName(nm);
    for (var i = 0; i < list.length; i++) {
      var it = list[i] || {};
      if (_normGearName(it.name || it.item) === want) return it;
    }
  } catch (_) { /* no closet seam — the glyph fallback still draws the row */ }
  return null;
}

/** One item's facts, as the dialog states them: category, subcategory, weight,
 *  brand — the few things that make a name checkable against the closet, and
 *  nothing more (user request 2026-12-13: "some more info about the swapping
 *  items … but not too much"). */
function _swapFacts(item, fallbackWt) {
  var wt = Number(fallbackWt) || 0;
  if (!(wt > 0) && item) wt = Number(item.weight) || 0;
  var facts = [];
  var catKey = '';
  try { catKey = _catKey((item && (item.category || item.cat)) || '') || ''; } catch (_) { catKey = ''; }
  if (catKey) {
    var catLbl = '';
    try { catLbl = _catLabel(catKey) || ''; } catch (_) { catLbl = ''; }
    if (catLbl) facts.push(catLbl);
  }
  var sub = '';
  try { sub = _subCaption(item) || ''; } catch (_) { sub = ''; }
  if (sub) facts.push(sub);
  if (wt > 0) facts.push(_fmtWt(wt));
  if (item && item.brand) facts.push(String(item.brand));
  return { wt: wt, text: facts.join(' \u00B7 ') };
}

/** The item's own visual: its photo when it has one, else its emoji/glyph. */
function _swapVisual(item, name, catKey) {
  var it = item || { name: name, category: catKey || '' };
  try {
    return _itemVisual(it, catKey || '', { cls: 'gpa-sd-vis-img' });
  } catch (_) {
    return _thumb(it);
  }
}

/** The shared modal CSS for the single-pair dialog and the full Ultralight
 *  swap list, so the two surfaces keep one visual language. */
function _swapDialogCss() {
  return '<style>'
    + '.gpa-sd{display:flex;flex-direction:column;gap:10px;padding:4px 2px;}'
    + '.gpa-sd-pair{display:flex;flex-direction:column;gap:10px;padding:10px;border-radius:12px;background:rgba(255,255,255,0.025);border:1px solid rgba(255,255,255,0.07);}'
    + '.gpa-sd-item{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);}'
    + '.gpa-sd-item--to{background:rgba(16,185,129,0.07);border-color:rgba(16,185,129,0.28);}'
    + '.gpa-sd-vis{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:10px;overflow:hidden;background:rgba(255,255,255,0.06);font-size:24px;line-height:1;}'
    + '.gpa-sd-vis-img{width:100%;height:100%;object-fit:cover;display:block;}'
    + '.gpa-sd-id{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px;}'
    + '.gpa-sd-k{font-size:10px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:var(--text-tertiary,#94a3b8);}'
    + '.gpa-sd-name{font-size:13px;font-weight:700;line-height:1.3;color:var(--text-primary,#f8fafc);}'
    + '.gpa-sd-facts{font-size:11.5px;line-height:1.35;color:var(--text-secondary,#cbd5e1);}'
    + '.gpa-sd-arrow{align-self:center;color:var(--text-tertiary,#94a3b8);font-size:14px;line-height:1;}'
    + '.gpa-sd-save{align-self:flex-start;display:inline-flex;padding:3px 9px;border-radius:999px;background:rgba(16,185,129,0.14);color:var(--success,#34d399);font-size:11px;font-weight:700;white-space:nowrap;}'
    + '.gpa-sd-why{margin:0;padding:12px 14px;border-radius:10px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.22);color:var(--text-primary,#f8fafc);font-size:13px;line-height:1.5;font-weight:500;}'
    + '.gpa-sd-total{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:rgba(16,185,129,0.10);border:1px solid rgba(16,185,129,0.24);}'
    + '.gpa-sd-total .gpa-sd-save{align-self:center;}'
    /* Compact side-by-side layout for the full Ultralight swap list. */
    + '.gpa-sd--list{gap:6px;}'
    + '.gpa-sd--list .gpa-sd-pair{display:flex;flex-direction:row;align-items:center;gap:8px;padding:8px 10px;}'
    + '.gpa-sd--list .gpa-sd-item{flex:1 1 0;min-width:0;padding:0;border:0;background:transparent;gap:8px;border-radius:0;}'
    + '.gpa-sd--list .gpa-sd-item--to{background:transparent;border:0;}'
    + '.gpa-sd--list .gpa-sd-vis{width:34px;height:34px;font-size:18px;border-radius:8px;}'
    + '.gpa-sd--list .gpa-sd-k{display:none;}'
    + '.gpa-sd--list .gpa-sd-name{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.gpa-sd--list .gpa-sd-facts{font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.gpa-sd--list .gpa-sd-arrow{flex:0 0 auto;font-size:13px;color:var(--text-tertiary,#94a3b8);}'
    + '.gpa-sd--list .gpa-sd-save{flex:0 0 auto;align-self:center;margin-left:auto;min-width:72px;justify-content:center;text-align:center;}'
    + '.gpa-sd--list .gpa-sd-total{padding:8px 10px;}'
    + '@media (max-width:520px){.gpa-sd--list .gpa-sd-pair{flex-wrap:wrap;}.gpa-sd--list .gpa-sd-item{flex:1 1 40%;}.gpa-sd--list .gpa-sd-save{margin-left:auto;}}'
    + '@media (max-width:380px){.gpa-sd-item{flex-wrap:wrap;}}'
    + '</style>';
}

/** One slot key for pairing a Recommended drop with its Ultralight pick. */
function _ultraSwapSlotKey(row) {
  var r = row || {};
  var cat = '';
  try { cat = _catKey(r.cat || '') || String(r.cat || ''); } catch (_) { cat = String(r.cat || ''); }
  var layer = String(r.layer || '');
  if (!cat || !layer) return '';
  var key = cat + '::' + layer;
  if (cat === 'Clothing' && layer === 'acc') {
    var sub = '';
    try { sub = _accessorySubForName(r.name) || ''; } catch (_) { sub = ''; }
    if (sub) key += '::' + sub;
  }
  return key;
}

/** Pair the delta's drops with its additions by slot, keep leftovers honest,
 *  and state the net saving the chip priced. Every drop/add is included, so
 *  the rows always add up to the headline number. */
function _ultraSwapPairs(delta) {
  var drops = Array.isArray(delta && delta.dropped) ? delta.dropped.slice() : [];
  var adds = Array.isArray(delta && delta.added) ? delta.added.slice() : [];
  var dropKeys = drops.map(_ultraSwapSlotKey);
  var used = {};
  var pairs = [];
  var i, d;
  for (i = 0; i < adds.length; i++) {
    var add = adds[i] || {};
    var addKey = _ultraSwapSlotKey(add);
    var matched = -1;
    if (addKey) {
      for (d = 0; d < drops.length; d++) {
        if (used[d] || !dropKeys[d]) continue;
        if (dropKeys[d] === addKey) { matched = d; break; }
      }
    }
    if (matched !== -1) {
      used[matched] = true;
      pairs.push({ from: drops[matched], to: add });
    } else {
      pairs.push({ from: null, to: add });
    }
  }
  for (d = 0; d < drops.length; d++) {
    if (!used[d]) pairs.push({ from: drops[d], to: null });
  }
  var total = 0;
  for (i = 0; i < pairs.length; i++) {
    var fromWt = Math.abs(Number(pairs[i].from && pairs[i].from.wt) || 0);
    var toWt = Math.abs(Number(pairs[i].to && pairs[i].to.wt) || 0);
    pairs[i].saveG = fromWt - toWt;
    total += pairs[i].saveG;
  }
  pairs.sort(function (a, b) { return Math.abs(b.saveG) - Math.abs(a.saveG); });
  var deltaG = Number(delta && delta.dwG);
  // delta.dwG is (ultralight - recommended); a saving is its negation.
  var savingG = isFinite(deltaG) ? -deltaG : total;
  return { pairs: pairs, savingG: savingG };
}

/** The full Ultralight comparison: every swap behind the chip's saving, in the
 *  same pair-card language as "Swap in detail". */
function openGearAdviceUltraSwapsDialog(delta) {
  if (!delta) return false;
  var model = _ultraSwapPairs(delta);
  if (!model.pairs.length && !(Math.abs(model.savingG) > 0)) return false;
  var totalTxt = model.savingG > 0
    ? _t('widget.gearPack.advice.swapWhySave', 'Saves {wt}', { wt: _fmtWt(model.savingG) })
    : (model.savingG < 0
      ? _t('widget.gearPack.advice.swapDetailHeavier', 'Adds {wt}', { wt: _fmtWt(Math.abs(model.savingG)) })
      : '');
  var html = '<div class="gpa-sd gpa-sd--list" data-gpa-ultra-swaps="1">'
    + _swapDialogCss();
  if (totalTxt) {
    html += '<div class="gpa-sd-total" data-gpa-ultra-total="' + Math.round(model.savingG) + '">'
      + '<span class="gpa-sd-k">' + _esc(_t('widget.gearPack.advice.ultraSwapsTotal', 'Total saving')) + '</span>'
      + '<span class="gpa-sd-save">' + _esc(totalTxt) + '</span></div>';
  }
  for (var i = 0; i < model.pairs.length; i++) {
    var pair = model.pairs[i];
    var from = pair.from || null;
    var to = pair.to || null;
    var fromName = String((from && from.name) || '');
    var toName = String((to && to.name) || '');
    var fromItem = fromName ? _closetItemByName(fromName) : null;
    var toItem = toName ? _closetItemByName(toName) : null;
    var fromCat = '';
    try {
      fromCat = _catKey((fromItem && (fromItem.category || fromItem.cat)) || (from && from.cat) || '') || '';
    } catch (_) { fromCat = ''; }
    var toCat = '';
    try {
      toCat = _catKey((toItem && (toItem.category || toItem.cat)) || (to && to.cat) || '') || '';
    } catch (_) { toCat = ''; }
    var fromRef = fromItem || (from ? { name: fromName, category: fromCat, weight: from.wt } : null);
    var toRef = toItem || (to ? { name: toName, category: toCat, weight: to.wt } : null);
    var fromFacts = from ? _swapFacts(fromRef, from.wt) : { wt: 0, text: '' };
    var toFacts = to ? _swapFacts(toRef, to.wt) : { wt: 0, text: '' };
    var saveG = Number(pair.saveG) || 0;
    var saveTxt = saveG > 0
      ? _t('widget.gearPack.advice.swapWhySave', 'Saves {wt}', { wt: _fmtWt(saveG) })
      : (saveG < 0
        ? _t('widget.gearPack.advice.swapDetailHeavier', 'Adds {wt}', { wt: _fmtWt(Math.abs(saveG)) })
        : '');
    html += '<div class="gpa-sd-pair" data-gpa-ultra-pair="' + i + '">';
    if (from) {
      html += '<div class="gpa-sd-item">'
        + '<span class="gpa-sd-vis" aria-hidden="true">' + _swapVisual(fromItem, fromName, fromCat) + '</span>'
        + '<div class="gpa-sd-id">'
        + '<span class="gpa-sd-k">' + _esc(_t('widget.gearPack.advice.swapDetailNow', 'In your pack now')) + '</span>'
        + '<span class="gpa-sd-name">' + _esc(fromName) + '</span>'
        + (fromFacts.text ? '<span class="gpa-sd-facts">' + _esc(fromFacts.text) + '</span>' : '')
        + '</div></div>';
    }
    if (from && to) html += '<span class="gpa-sd-arrow" aria-hidden="true">\u2192</span>';
    if (to) {
      html += '<div class="gpa-sd-item gpa-sd-item--to">'
        + '<span class="gpa-sd-vis" aria-hidden="true">' + _swapVisual(toItem, toName, toCat) + '</span>'
        + '<div class="gpa-sd-id">'
        + '<span class="gpa-sd-k">' + _esc(_t('widget.gearPack.advice.swapDetailNext', 'Takes its place')) + '</span>'
        + '<span class="gpa-sd-name">' + _esc(toName) + '</span>'
        + (toFacts.text ? '<span class="gpa-sd-facts">' + _esc(toFacts.text) + '</span>' : '')
        + '</div></div>';
    }
    if (saveTxt) html += '<span class="gpa-sd-save">' + _esc(saveTxt) + '</span>';
    html += '</div>';
  }
  html += '</div>';
  var title = _t('widget.gearPack.delta.title', 'Ultralight vs Recommended');
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
      window.globalShowSharedModal({
        id: 'gpa-ultra-swaps',
        icon: '\u21C4',
        title: title,
        bodyHtml: html
      });
      return true;
    }
  } catch (_) { /* no modal seam — the optimizer comparison remains the fallback */ }
  return false;
}

/** The pair, in one dialog: what the row trades for what, each with its own
 *  picture and facts, and one OK (user request 2026-12-13: tapping the swap row
 *  "should be a similar dialog … including their images or emojis … add an OK
 *  CTA"). The picker press this row used to be is kept as a secondary action, so
 *  "choose an alternative" does not disappear behind an explanation. */
function _openSwapDetailDialog(swap, risk) {
  if (!swap || !swap.to) return false;
  var title = _t('widget.gearPack.advice.swapDetailTitle', 'Swap in detail');
  var fromItem = _closetItemByName(swap.name);
  var toItem = _closetItemByName(swap.to);
  var fromFacts = _swapFacts(fromItem, swap.wt);
  var toFacts = _swapFacts(toItem, swap.toWt);
  var fromCat = '';
  try { fromCat = _catKey((fromItem && (fromItem.category || fromItem.cat)) || '') || ''; } catch (_) { fromCat = ''; }
  var toCat = '';
  try { toCat = _catKey((toItem && (toItem.category || toItem.cat)) || swap.cat || '') || ''; } catch (_) { toCat = ''; }
  var saved = (fromFacts.wt > 0 && toFacts.wt > 0) ? (fromFacts.wt - toFacts.wt) : Number(swap.savesG) || 0;
  var saveTxt = saved > 0
    ? _t('widget.gearPack.advice.swapWhySave', 'Saves {wt}', { wt: _fmtWt(saved) })
    : (saved < 0 ? _t('widget.gearPack.advice.swapDetailHeavier', 'Adds {wt}', { wt: _fmtWt(Math.abs(saved)) }) : '');
  var body = '<div class="gpa-sd">'
    + _swapDialogCss()
    + '<div class="gpa-sd-item">'
    + '<span class="gpa-sd-vis" aria-hidden="true">' + _swapVisual(fromItem, swap.name, fromCat) + '</span>'
    + '<div class="gpa-sd-id">'
    + '<span class="gpa-sd-k">' + _esc(_t('widget.gearPack.advice.swapDetailNow', 'In your pack now')) + '</span>'
    + '<span class="gpa-sd-name">' + _esc(swap.name) + '</span>'
    + (fromFacts.text ? '<span class="gpa-sd-facts">' + _esc(fromFacts.text) + '</span>' : '')
    + '</div></div>'
    + '<span class="gpa-sd-arrow" aria-hidden="true">\u2193</span>'
    + '<div class="gpa-sd-item gpa-sd-item--to">'
    + '<span class="gpa-sd-vis" aria-hidden="true">' + _swapVisual(toItem, swap.to, toCat) + '</span>'
    + '<div class="gpa-sd-id">'
    + '<span class="gpa-sd-k">' + _esc(_t('widget.gearPack.advice.swapDetailNext', 'Takes its place')) + '</span>'
    + '<span class="gpa-sd-name">' + _esc(swap.to) + '</span>'
    + (toFacts.text ? '<span class="gpa-sd-facts">' + _esc(toFacts.text) + '</span>' : '')
    + '</div></div>'
    + (saveTxt ? '<span class="gpa-sd-save">' + _esc(saveTxt) + '</span>' : '')
    + (risk ? '<p class="gpa-sd-why">' + _esc(_swapWhyText(risk)) + '</p>' : '')
    + '</div>';
  // NO FOOTER (user request 2026-12-13: "remove" the footer bar). The dialog
  // only states the pair, so the header's ✕, Escape and a backdrop press are its
  // way out — a bar of buttons under two rows was chrome on a read-only panel.
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
      window.globalShowSharedModal({
        id: 'gpa-swap-detail',
        icon: '\u21C4',
        title: title,
        bodyHtml: body
      });
      return true;
    }
  } catch (_) { /* no modal seam — the caller falls back to the picker */ }
  return false;
}

function _openSwapWhyDialog(swap, risk) {
  if (!swap || !risk) return false;
  var title = _t('widget.gearPack.advice.swapWhyAria', 'Why this swap may not suit this trip');
  var save = Number(swap.savesG) > 0
    ? _t('widget.gearPack.advice.swapWhySave', 'Saves {wt}', { wt: _fmtWt(swap.savesG) })
    : '';
  // THE PICK ITSELF: its picture and the few facts that make the warning
  // checkable (user request 2026-12-13: "add the stroke svg or image of the item
  // and a little bit of info"). Read from the closet when the item is owned; a
  // catalogue pick answers the name's own glyph and the swap's own fields.
  var toItem = _closetItemByName(swap.to);
  var toWt = Number(swap.toWt);
  if (!(toWt > 0) && toItem) toWt = Number(toItem.weight) || 0;
  var catKey = '';
  try { catKey = _catKey((toItem && toItem.category) || swap.cat || '') || ''; } catch (_) { catKey = ''; }
  var facts = [];
  if (catKey) {
    var catLbl = '';
    try { catLbl = _catLabel(catKey) || ''; } catch (_) { catLbl = ''; }
    if (catLbl) facts.push(catLbl);
  }
  var sub = '';
  try { sub = _subCaption(toItem) || ''; } catch (_) { sub = ''; }
  if (sub) facts.push(sub);
  if (toWt > 0) facts.push(_fmtWt(toWt));
  if (toItem && toItem.brand) facts.push(String(toItem.brand));
  var vis = '';
  try {
    vis = _itemVisual(toItem || { name: swap.to, category: catKey }, catKey, { cls: 'gpa-why-vis-img' });
  } catch (_) {
    vis = _thumb(toItem || { name: swap.to, category: catKey });
  }
  var replaces = _t('widget.gearPack.advice.swapWhyReplaces', 'Replaces {from}', { from: swap.name });
  var body = '<div class="gpa-why">'
    + '<style>'
    + '.gpa-why{display:flex;flex-direction:column;gap:12px;padding:4px 2px;}'
    + '.gpa-why-card{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);}'
    + '.gpa-why-vis{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:10px;overflow:hidden;background:rgba(255,255,255,0.06);font-size:24px;line-height:1;}'
    + '.gpa-why-vis-img{width:100%;height:100%;object-fit:cover;display:block;}'
    + '.gpa-why-id{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px;}'
    + '.gpa-why-name{font-size:13px;font-weight:700;line-height:1.3;color:var(--text-primary,#f8fafc);}'
    + '.gpa-why-facts{font-size:11.5px;line-height:1.35;color:var(--text-secondary,#cbd5e1);}'
    + '.gpa-why-save{flex:0 0 auto;display:inline-flex;align-items:center;padding:3px 9px;border-radius:999px;background:rgba(16,185,129,0.14);color:var(--success,#34d399);font-size:11px;font-weight:700;white-space:nowrap;}'
    + '.gpa-why-body{margin:0;padding:12px 14px;border-radius:10px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.22);color:var(--text-primary,#f8fafc);font-size:14px;line-height:1.55;font-weight:500;}'
    + '.gpa-why-body::before{content:"";display:block;width:28px;height:3px;border-radius:999px;background:rgba(245,158,11,0.7);margin-bottom:10px;}'
    + '.gpa-why-from{margin:0;font-size:11.5px;line-height:1.4;color:var(--text-tertiary,#94a3b8);}'
    + '@media (max-width:380px){.gpa-why-card{flex-wrap:wrap;}.gpa-why-save{margin-left:60px;}}'
    + '</style>'
    + '<div class="gpa-why-card">'
    + '<span class="gpa-why-vis" aria-hidden="true">' + vis + '</span>'
    + '<div class="gpa-why-id">'
    + '<span class="gpa-why-name">' + _esc(swap.to) + '</span>'
    + (facts.length ? '<span class="gpa-why-facts">' + _esc(facts.join(' \u00B7 ')) + '</span>' : '')
    + '</div>'
    + (save ? '<span class="gpa-why-save">' + _esc(save) + '</span>' : '')
    + '</div>'
    + '<p class="gpa-why-body">' + _esc(_swapWhyText(risk)) + '</p>'
    + '<p class="gpa-why-from">' + _esc(replaces) + '</p>'
    + '</div>';
  // ONE WAY OUT, NAMED (user request 2026-12-13: "add an OK cta or
  // something"). The dialog only EXPLAINS, so its foot is the close itself —
  // the same `close-modal` action the header ✕ and Escape already use.
  var okLabel = _t('widget.gearPack.advice.swapWhyOk', 'OK');
  var footerHtml = '<div class="smc-actions" style="display:flex;gap:8px;justify-content:flex-end;">'
    + '<button type="button" class="btn-ok smc-btn smc-btn-primary" data-action="close-modal">'
    + _esc(okLabel) + '</button></div>';
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
      window.globalShowSharedModal({
        id: 'gpa-swap-why',
        icon: '\u26A0\uFE0F',
        title: title,
        bodyHtml: body,
        footerHtml: footerHtml,
        hideDefaultFooter: true
      });
      return true;
    }
  } catch (_) { /* no modal seam — the caller states it another way */ }
  return false;
}

function _swapsHtml(m) {
  var list = _liveSwaps(m);
  if (!list.length) return '';
  var rows = '';
  var total = 0;
  for (var i = 0; i < list.length; i++) {
    var s = list[i] || {};
    if (!s.name || !s.to) continue;
    var save = Number(s.savesG) || 0;
    total += save;
    var aria = _t('widget.gearPack.advice.swapAria', 'Swap {from} for {to}', { from: s.name, to: s.to });
    // TWO STACKED LINES (user request: "lets have 2 rows, on the top the old
    // item, and below the new item and a delta and swap button to the right").
    // Line 1 is the item leaving the pack, line 2 the one taking its place, so
    // the row reads as a before/after instead of a sentence that has to be
    // parsed left to right. Each line carries its OWN weight at its right edge —
    // the pair is no longer two numbers crammed across a shared cell — and the
    // saving plus the press sit in their own columns to the right of both.
    // A swap that may not suit the trip is MARKED ON ITS OWN ROW, with its
    // reason behind a disclosure beside it (user request 2026-11-18: "instead
    // of having a separated component … highlight that specific item and then
    // show in a dialog or expanded the explanation"). The old separate summary
    // made the reader match a reason back to a row by name; here the warning is
    // the row — a tinted left edge, a ⚠ toggle, and the sentence underneath.
    var risk = _swapRiskOf(s);
    var whyLabel = _t('widget.gearPack.advice.swapWhyAria', 'Why this swap may not suit this trip');
    // THE WARN ROW IS THE TRIGGER (user request 2026-11-20). Its inner controls
    // keep their own presses — the lines open the picker, \u21C4 applies the
    // swap — and the row itself opens the explanation in a dialog.
    rows += '<li class="gpa-row gpa-row--swap' + (risk ? ' gpa-row--warn' : '') + '"'
      + (risk
        ? ' data-gpa-swap-why="' + i + '" tabindex="0" aria-haspopup="dialog" title="' + _esc(whyLabel) + '"'
        : '') + '>'
      // THE TINT GETS A MARK (user request 2026-12-13: "add a little small top
      // left corner warning stroke svg … as this item is flagged with a yellow
      // tint because it is risky"). A tint alone is colour-only communication;
      // the corner stroke says WHAT the tint means. Decorative for screen
      // readers — the row's own title and the dialog carry the words.
      + (risk
        ? '<span class="gpa-warn-corner" aria-hidden="true">'
          + '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'
          + '<path d="M8 1.9 15 14.1H1z"/><path d="M8 6.3v3.3"/><path d="M8 12.1v.05"/>'
          + '</svg></span>'
        : '')
      // ON A RISKY ROW THE LINES ARE NOT A PICKER PRESS. The row is the dialog
      // trigger, and its lines cover the name and the replacement — the text a
      // reader actually taps — so a nested picker press swallowed every one of
      // those taps and the reason never opened (user report 2026-11-21:
      // "tapping here doesn't show the dialog"). A risky row therefore has ONE
      // press: the row itself, plus the \u21C4 apply button. A safe row keeps the
      // picker press, which is its only way into the picker.
      + '<span class="gpa-swap-lines"' + (risk ? ''
        : ' data-gpa-open-swap="' + i + '" role="button" tabindex="0" title="' + _esc(_t('widget.gearPack.advice.openSwapDetail', 'Open swap details')) + '" aria-label="' + _esc(_t('widget.gearPack.advice.openSwapDetailAria', 'Open swap details for {from}', { from: s.name })) + '"') + '>'
      + '<span class="gpa-swap-line gpa-swap-old">'
      + '<span class="gpa-name">' + _esc(s.name) + '</span>'
      + (Number(s.wt) > 0 ? '<span class="gpa-wt gpa-wt--before">' + _esc(_fmtWt(s.wt)) + '</span>' : '')
      + '</span>'
      + '<span class="gpa-swap-line gpa-swap-new">'
      + '<span class="gpa-to">' + _esc(s.to) + '</span>'
      + (Number(s.toWt) > 0 ? '<span class="gpa-wt">' + _esc(_fmtWt(s.toWt)) + '</span>' : '')
      + '</span>'
      + '</span>'
      + (save > 0 ? '<span class="gpa-save">\u2212' + _esc(_fmtWt(save)) + '</span>' : '')
      // An ICON-ONLY press: the row already says what it swaps, so a word would
      // only repeat it. The pair it acts on is in the accessible name, and the
      // glyph is pinned to the 44px target the rest of the card uses.
      + '<button type="button" class="gpa-btn gpa-btn--ghost gpa-btn--mini gpa-swap-ico" data-gpa-swap="' + i
      + '" title="' + _esc(aria) + '" aria-label="' + _esc(aria) + '">'
      + '\u21C4</button>'
      + '</li>';
  }
  if (!rows) return '';
  return '<div class="gpa-block gpa-swaps">'
    + '<div class="gpa-headline">' + _esc(_t('widget.gearPack.advice.swapTitle', 'Lighter swaps')) + '</div>'
    + '<ul class="gpa-rows">' + rows + '</ul>'
    + '<p class="gpa-note gpa-note--total">' + _esc(_t('widget.gearPack.advice.swapTotal',
      'Save {wt} by swapping {n}', {
        wt: _fmtWt(total),
        n: list.length,
        nOne: list.length === 1 ? 1 : 0
      })) + '</p>'
    + '</div>';
}

function _stateNote(mode) {
  if (mode === 'manual') {
    return _t('widget.gearPack.advice.manualNote', 'You picked every item yourself, so these are the only suggestions left.');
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
/**
 * What a starter row says BESIDE its name: why the trip asks for it.
 *
 * The block used to be name + grams and nothing else, so a "just in case"
 * optional layer and a piece of mandatory kit read identically, and the reason
 * the engine put the row on the list — the cold ladder, the forecast, a night
 * out — was nowhere on the card (user report: "show other recommendations that
 * are not already in the checklist … or maybe show some optional elements for
 * safety reasons, or maybe just show what extra recommendations were added to
 * the checklist due to weather triggers i.e. we added a rain shell because the
 * rainy probability during the trip was 48%").
 *
 * Every part of it is engine data, already in both locales or already written by
 * the owner that produced the row:
 *   • the TIER badge is the engine's own word (`tagRec`), and it is the FIRST
 *     thing on the row — a badge after the name was read as a footnote to a
 *     sentence that already stated the same tier twice (user report: "do not use
 *     Optional and recommend, they both are saying the same thing … keep the
 *     Recommended badge in amber only");
 *   • the FORECAST tag is the plan's own trigger for that layer, not a guess made
 *     from the sentence below it;
 *   • the sentence is the row's OWN `_reason`, written where the row was built.
 *
 * Nothing is composed here — the card explains a row, it does not re-derive one.
 *
 * @param {object} it — one group item.
 * @returns {string} the markup, or '' for a row with nothing to add.
 */
function _starterMetaHtml(it) {
  var row = it || {};
  // ONE tier badge. `must` and `rec` are both advice — the card never lists
  // something this trip does not ask for — so they share the RECOMMENDED word
  // instead of printing OPTIONAL beside a sentence that says "Recommended".
  var tiered = row.must === true || row.rec === true;
  var forecast = row.trigger === 'weather';
  // The tier mark is no longer a WORD in this cell: it is the checklist's own
  // \u2728 badge, printed beside the name inside `.gpa-item-main` (see
  // `_starterItemsHtml`). What stays here is the row's own trigger.
  if (!forecast) return '';
  var meta = '';
  if (forecast) {
    meta += '<span class="gpa-item-fc">' + _esc(_t('widget.gearPack.advice.forecastTag', 'Forecast')) + '</span>';
  }
  return '<span class="gpa-item-meta">' + meta + '</span>';
}

/**
 * The row's OWN reason, without the tier word it opens with.
 *
 * The engine writes `<Tier> · <sentence>` ("Recommended · Breathable layer for
 * the moving day", "Required · You need to wear this"). The tier is what the
 * badge states, so the sentence is shown without it: side by side they said the
 * same thing twice, in two vocabularies.
 */
function _starterWhyText(row) {
  var why = typeof (row && row.why) === 'string' ? row.why : '';
  var cut = why.indexOf(' · ');
  return cut > 0 ? why.slice(cut + 3) : why;
}

function _starterItemsHtml(group, groupIdx) {
  // A COPY, ranked: the order rows are LISTED in is a render decision (the
  // engine's own order carries no claim the user can see), and the group's array
  // is also what the write consumes — so ranking in place would silently reorder
  // what a press adds.
  var items = (group && Array.isArray(group.items)) ? group.items.slice() : [];
  if (!items.length) return '';
  items.sort(function (a, b) { return _starterRank(a) - _starterRank(b); });
  // EVERY item, not a capped preview. The cap was measured against a block that
  // showed all five categories at once: 13 rows rendered as **five
  // content-width columns** that wrapped into three ragged rows, with five
  // different left borders, in **307px** of a 360px side column (measured —
  // `.freebuff/gp-starters-measure.cjs`). The list is now ONE category at a
  // time and full width, so every row has the whole column and nothing is hidden
  // behind an "and N more".
  var rows = '';
  // The ✨ badge names the TIER (the plan's pick), not the Recommended strategy.
  // In Ultralight it says so — otherwise a switched pack's advice list still
  // read like the Recommended mode (user report).
  var tierLabel = _gearMode() === 'ultralight'
    ? _t('widget.gearPack.badge.ultralightPick', 'Ultralight pick')
    : _t('widget.gearpack.v2.tagRec', 'Recommended');
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var name = String(it.name || '');
    var whyText = _starterWhyText(it);
    // ONLY a recommended row wears this mark. The old RECOMMENDED word was
    // printed for `must` rows too, so a required layer led the list wearing the
    // recommendation badge — which is exactly the report ("shows recommended on
    // top of the list instead of the bottom"). Requirement is what the ranking
    // and the row's own reason state; the badge means one thing.
    var recommended = it.rec === true;
    // ONE ROW, ONE PRESS (user request: "allow me to add those elements
    // individually too"). Same writer as the category press, scoped to this
    // row, so a mixed category no longer forces a category-wide add. The index
    // PAIR is the model's own (group + the item's stamped `id`) — never a
    // position in this sorted copy, or the press would resolve a different row
    // than the one under the reader's finger.
    var addOne = _t('widget.gearPack.advice.addOne', 'Add {name}', { name: name });
    // A text attribute is TEXT: escape AT the concat site. A pre-escaped local
    // reads to the audit gate as an unescaped value, and the next writer who
    // reuses it would be right not to trust it.
    var addBtn = '<button type="button" class="gpa-item-add" data-gpa-starter-item="'
      + groupIdx + ':' + (it.id == null ? i : it.id) + '"'
      + ' title="' + _esc(addOne) + '" aria-label="' + _esc(addOne) + '">&#xFF0B;</button>';
    rows += '<li class="gpa-item">'
      // Rank is the reading order: the badge first (what the row is), then the
      // name with its reason underneath, then the weight as a gutter at the
      // right edge so the grams line up down the column.
      // The glyph sits AFTER the tier badge and before the name: the badge is
      // the row's first statement (the pinned reading order), and the picture
      // belongs with the name it illustrates.
      + _starterMetaHtml(it)
      + '<span class="gpa-item-ico" aria-hidden="true">' + _esc(String(it.icon || '\uD83C\uDF92')) + '</span>'
      + '<span class="gpa-item-main">'
        // `title` on a NAME is the one thing that makes the ellipsis readable. A
        // gear name is USER DATA — the closet holds whatever was typed, and the
        // Spanish catalogue is longer — so a clipped name must never be the only
        // place that text exists. (Measured: 0 of 13 clipped at 360px with the
        // default catalogue, which is exactly why this looked fine until it did
        // not.)
        // The recommendation mark is the checklist's own \u2728 badge, sitting
        // at the RIGHT of the name (user request: "the badge recommended could
        // be just <span class="gp-badge gp-badge-rec gp-badge-ico">\u2728</span>
        // and place it to the right of the item name as we do in the gear
        // checklist items"). One class set, one look, both surfaces.
        + '<span class="gpa-item-name-line">'
        + '<span class="gpa-item-name" title="' + _esc(name) + '">' + _esc(name) + '</span>'
        + (recommended
          ? '<span class="gp-badge gp-badge-rec gp-badge-ico" role="img" aria-label="'
            + _esc(tierLabel) + '" title="'
            + _esc(tierLabel) + '">\u2728</span>'
          : '')
        // NOT IN YOUR CLOSET, in the checklist's own purple identity and its
        // compact icon form: the word would eat the name at a 360px column, and
        // the optimizer's matrix already answers "which badge is this?" with
        // this glyph + tooltip. Recommended rows and unowned rows are different
        // facts (tier vs ownership), so both can show (user request: the row is
        // not in the closet "which is fine" — but say so).
        + (it.notInCloset === true
          ? '<span class="gp-badge gp-badge-missing gp-badge-ico" role="img" aria-label="'
            + _esc(_t('widget.gearPack.advice.notInClosetBadge', 'NOT IN CLOSET')) + '" title="'
            + _esc(_t('widget.gearPack.advice.notInClosetTitle',
              'Not in your gear closet \u2014 adding it creates a placeholder you can save to the closet'))
            + '"><span class="gop-b-miss-ico" aria-hidden="true"></span></span>'
          : '')
        + '</span>'
        + (whyText ? '<span class="gpa-item-why">' + _esc(whyText) + '</span>' : '')
      + '</span>'
      + _wtCellHtml(it.wt)
      + addBtn
      + '</li>';
  }
  return '<ul class="gpa-items" id="' + _esc(_itemsId()) + '">' + rows + '</ul>';
}

/**
 * The starter block: a compact chip row, then ONE category's items.
 *
 * The chip used to be a WRITE — "Add 2 Clothing for this trip" — with the names
 * printed underneath as a preview of what the press would do. Two problems, and
 * they are the same problem:
 *
 *   1. A press wrote EVERY row in the category at once, from a control whose
 *      label was a count. On the reported trip the block held 5 categories and
 *      13 rows, and two of the five chips existed to carry a single item.
 *   2. Five previews in one `flex-wrap` row is masonry, not a list — measured
 *      column widths of 138 / 109 / 160 / 126 px across three ragged rows.
 *
 * So the chip now SELECTS and the list's own button WRITES. One writer, stated
 * where it is pressed, and the list is bounded by what the user chose to open
 * rather than by a cap somebody else picked for them.
 *
 * The block is NOT an empty-pack affordance. It used to be gated on
 * a packed count of zero, so ticking ONE item deleted the only list that says
 * trip still asks for and replaced it with a mode comparison (user report:
 * "after I add an item … the pack advice card just says Nothing worth swapping
 * … but before there were many more options or suggestions to add"). The list
 * is self-limiting — `strategyMissing` shrinks as rows are added — so it stays
 * for as long as there is something left to add, and only its copy changes.
 *
 * @param {object} m — the advice model.
 * @param {{packed?: boolean, primary?: boolean}} [opts] — `packed` swaps the
 *   hint for the non-empty wording; `primary: false` gives the write the ghost
 *   treatment, used when the card ALSO carries the Ultralight Replace (one
 *   "this is the write" button per card).
 */
function _startersHtml(m, opts) {
  opts = opts || {};
  var groups = m.starters || [];
  if (!groups.length) return '';
  var sel = null;
  for (var k = 0; k < groups.length; k++) {
    if (groups[k] && groups[k].key === _starterSelKey) { sel = groups[k]; break; }
  }
  if (!sel) {
    // The default selection is the BIGGEST category, not the first one. The
    // groups arrive in taxonomy order, so "first" is Backpack — a single daypack
    // — and the block's whole job is to say "start HERE". Measured on the
    // reported trip: first-by-order opened a ONE-row list, largest opens four.
    // Ties keep taxonomy order, so the default is stable rather than arbitrary.
    sel = groups[0];
    for (var b = 1; b < groups.length; b++) {
      if (groups[b].items.length > sel.items.length) sel = groups[b];
    }
  }

  var chips = '';
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    var on = g === sel;
    var t = _starterTotals(g.items);
    var chipName = _t(t.n === 1 ? 'widget.gearPack.advice.showCategoryOne'
      : 'widget.gearPack.advice.showCategory',
    t.n === 1 ? 'Show the {n} {cat} item' : 'Show the {n} {cat} items',
    { n: t.n, cat: g.label });
    chips += '<button type="button" class="gpa-chip" data-gpa-starter="' + i + '"'
      + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
      + ' aria-controls="' + _esc(_itemsId()) + '"'
      + ' title="' + _esc(chipName) + '" aria-label="' + _esc(chipName) + '">'
      + '\u271A ' + _esc(g.label)
      + ' <span class="gpa-chip-n">' + t.n + '</span>'
      // The chip carries the category's weight, so choosing is a comparison
      // rather than a guess. Omitted, not zeroed, when nothing is weighed.
      + (t.knownG > 0 ? ' <span class="gpa-chip-wt">' + _esc(_fmtWt(t.knownG)) + '</span>' : '')
      + '</button>';
  }

  var every = [];
  for (var j = 0; j < groups.length; j++) {
    var gi = groups[j].items;
    for (var q = 0; q < gi.length; q++) every.push(gi[q]);
  }
  var all = _starterTotals(every);
  var totalKey = _startTotalKey(all);
  var blockTotal = _t(totalKey, START_TOTAL_FB[totalKey],
    { n: all.n, wt: _fmtWt(all.knownG), u: all.unweighed });

  // ONE STATEMENT PER FACT. The selected chip already names the category, its
  // item count and its weight, so a caption above the rows repeated it verbatim
  // and the footer repeated it a third time (user report: "Essentials 1 item ·
  // 60 g is repeated twice and then 1 item · 60 g known"). The footer earns its
  // place only when it sums MORE than one category, or when it has to disclose
  // unweighed items the chip's known-weight figure cannot.
  var showTotal = groups.length > 1 || all.unweighed > 0;
  var selIdx = groups.indexOf(sel);

  return '<div class="gpa-block gpa-starters">'
    + '<div class="gpa-headline">' + _esc(_t('widget.gearPack.advice.startTitle', 'Start with a category')) + '</div>'
    // The empty-pack sentence is a claim about the pack, and on a pack holding
    // three items it is simply false. `packed` swaps it rather than stacking it.
    + '<p class="gpa-note">' + _esc(opts.packed
      ? _t('widget.gearPack.advice.startHintSome',
        'These are the items this trip asks for that are not in your pack yet — pick a category to see them.')
      : _t('widget.gearPack.advice.startHint',
        'Nothing is packed yet. These are the items this trip asks for — pick a category to see them.')) + '</p>'
    + '<div class="gpa-chips" role="group" aria-label="' + _esc(_t('widget.gearPack.advice.pickCategory',
      'Categories this trip asks for')) + '">' + chips + '</div>'
    + '<div class="gpa-items-wrap" aria-live="polite">'
    + _starterItemsHtml(sel, selIdx)
    + '</div>'
    + (showTotal ? '<p class="gpa-note gpa-note--total">' + _esc(blockTotal) + '</p>' : '')
    + '</div>';
}

/**
 * The head's mode caption — ONE function for the two places that paint it (the
 * fresh build and the in-place body patch). Two expressions of the same sentence
 * is how a caption drifts from the card it captions; the strategy popover had
 * the same shape of bug.
 *
 * With no forecast there is no auto list to name, so the caption states the FACT
 * instead of the stored mode — the same words the chip's own disabled radio
 * shows (`widget.gearpack.strategy.needsForecast`), because the two surfaces are
 * describing one condition and must not invent two names for it.
 */
function _captionText(m) {
  if (m && m.needsForecast) return _t('widget.gearpack.strategy.needsForecast', 'Needs a forecast');
  // MANUAL states NOTHING. "Showing Your pack" described the strategy chip
  // sitting beside this card — it repeated the control the user had just
  // pressed and told them nothing about the list (user request: "remove
  // <span class=\"gpa-mode\">Showing Your pack</span>. it is not needed here").
  // The two AUTO modes keep their caption: there the caption names a list the
  // user did not choose item by item.
  var mode = m && m.mode;
  if (mode !== 'recommended' && mode !== 'ultralight') return '';
  return _t('widget.gearPack.advice.showing', 'Showing {mode}', { mode: _modeNoun(mode) });
}

/**
 * What the card says where a comparison would have gone, and why it is not the
 * hero's count restated: a gated pack is not an empty one, so the copy names the
 * MISSING KEY rather than the missing gear.
 */
function _forecastNeededHtml() {
  return '<div class="gpa-empty">'
    + '<div class="gpa-empty-t">' + _esc(_t('widget.gearpack.strategy.needsForecast', 'Needs a forecast')) + '</div>'
    + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.needsForecastHint',
      'Add a weather key to get a suggested list for this trip. Until then the pack holds only what you put in it.')) + '</p>'
    + '</div>';
}

function _gpaHeadHtml(m) {
  var cap = _captionText(m);
  return '<div class="gpa-head">'
    + '<span class="gpa-title">' + _esc(_t('widget.gearPack.advice.title', 'Pack advice')) + '</span>'
    // Rendered only when it states something the card's own controls do not.
    + (cap ? '<span class="gpa-mode">' + _esc(cap) + '</span>' : '')
    + cardToggleButtonHtml({
      ariaLabel: _t('widget.gearPack.advice.toggleAria', 'Collapse or expand the pack advice'),
      title: _t('widget.gearPack.advice.toggleTitle', 'Collapse/Expand')
    })
    + '</div>';
}

/**
 * The card's BODY — the one part of it that is genuinely re-rendered on update.
 *
 * Split out of `buildGearPackAdviceHtml` so the panel can replace the body's
 * CONTENTS while leaving the CARD node in place: `.gc-card` is the element that
 * carries the sheen sweep, the hover lift and the user's collapsed state, and a
 * node that is destroyed and recreated restarts all of them. The head's two
 * strings are static, so the head is not part of the update at all beyond its
 * mode caption.
 */
/**
 * The card's bulk write as MARKUP — one owner for the label, the accessible
 * name and the hook.
 *
 * Two states offer this press: the complete-list state (something is packed and
 * nothing is left to add) and the empty-pack state that still has a list to pack
 * (`_emptyPackReadyHtml`). They are two different sentences around one write, so
 * the button itself is built here — a second copy of the markup is how the two
 * would end up describing the same write differently, or one of them silently
 * losing `data-gpa-pack-all` and becoming an inert control.
 *
 * @param {{primary?: boolean}} [opts] `primary:false` hands the rank to another
 *   control on the card (the Ultralight trade owns it when it applies).
 * @returns {string} the action row markup.
 */
function _packAllButtonHtml(opts) {
  var o = opts || {};
  return '<div class="gpa-acts"><button type="button" class="'
    + (o.primary === false ? 'gpa-btn gpa-btn--ghost' : 'gpa-btn gpa-btn--primary')
    + '" data-gpa-pack-all aria-label="' + _esc(_t('widget.gearPack.advice.packAllTip',
      'Pack every item on this checklist')) + '" title="' + _esc(_t('widget.gearPack.advice.packAllTip',
      'Pack every item on this checklist')) + '">'
    + _esc(_t('widget.gearPack.advice.packAll', 'Pack them all')) + '</button></div>';
}

/**
 * The COMPLETE-list state: the engine found nothing this trip asks for that the
 * checklist cannot answer.
 *
 * The card had no words for this. With no starter rows it fell through to the
 * same "Nothing worth swapping" box a MANUAL pack gets — a different fact
 * (a manual pack has no recommendation list to be missing) rendered as the same
 * sentence, so the one screen where the user's next move is obvious read as a
 * dead end. An auto mode with an empty list means every recommendation IS on
 * the checklist (user: "all recommendations were added to your checklist, you
 * can pack them all").
 *
 * ONLY the all-packed half is still printed. "Nothing left to add" — the
 * headline, its note and the bulk write under it — is gone by request ("hide
 * this, it is not really that useful"): it announced that the trip's list was
 * covered on the one screen where the checklist beside the card already shows
 * every row, and the card's own swaps/meals lines carry whatever is left to say.
 * The bulk write keeps its other home, the unticked-checklist state
 * (`_emptyPackReadyHtml`), where it is the card's only action.
 *
 * @param {object} m — the advice model.
 * @param {{primary?: boolean}} [opts]
 * @returns {string} the markup, or '' when this is not the state.
 */
function _allAddedHtml(m, opts) {
  if (!m || m.mode === 'manual' || m.needsForecast) return '';
  // A card that is OFFERING a swap is not done talking. Every row can be ticked
  // and there still be a change worth making, and the completion printed under
  // the swap rows contradicted them (user report: "if we are showing lighter
  // swaps, we don't need to show that nothing left to pack"). The swaps block
  // above already carries the card's message, so this says nothing.
  if (opts && opts.haveSwaps) return '';
  if ((m.starters || []).length) return '';
  // An empty pack is the EMPTY state's business, not this one's — "pack them
  // all" over nothing packed is a suggestion, not the completion it claims.
  var packedNow = Number((m.progress || {}).packed) || 0;
  if (packedNow <= 0) return '';
  // NOTHING LEFT TO PACK is a different state from nothing left to ADD, and the
  // card printed both as one: "Nothing left to add — every item this trip asks
  // for is already on your checklist" sat above "Pack them all", a button with
  // not one row to change (user report: "if packed all elements here shouldn't
  // see the pack them all button"). The bulk write's own counts answer this —
  // the same `packable` subject its press acts on, so the button disappears
  // exactly when the press would be a no-op.
  var remainingAfter = _packableRemaining(m);
  if (remainingAfter !== null && remainingAfter <= 0) {
    return '<div class="gpa-block gpa-done">'
      // Mode-NEUTRAL for the same reason the line below is: this renders under
      // Recommended and Ultralight alike.
      + '<div class="gpa-headline">' + _esc(_t('widget.gearPack.advice.allPackedTitle',
        'Nothing left to pack')) + '</div>'
      + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.allPackedHint',
        'Every item this trip asks for is on your checklist and ticked off.')) + '</p>'
      + '</div>';
  }
  // Nothing left to ADD is not said. Being told the list is covered was the
  // reported noise — the checklist beside the card already shows every row —
  // and the state carries no write of its own once the list is covered.
  void opts;
  return '';
}


/**
 * How many rows the card's bulk write would still change, or `null` when the
 * pack does not publish that count.
 *
 * `packable` is the bulk write's OWN subject (`packableCount` on the pack
 * bridge): the checklist ∪ the plan-derived rows, which is exactly what
 * "Pack them all" packs. The pack's `progress` is a wider universe, so it is
 * only the fallback — used when the bridge is absent, where packed-of-total is
 * still the best answer available.
 *
 * @param {object} m — the advice model.
 * @returns {number|null}
 */
/**
 * Open the Hydration & Nutrition planner — the FULL modal, not its sidebar
 * panel: the meal list, the batches and the targets are all in that view.
 *
 * `globalOpenWidgetFullPanel('HydrationTracker')` is the canonical route the
 * hydration card's own expand control uses (the shell resolves the Full variant
 * from the base widget id). The panel opener is the pre-load fallback, so a
 * press during boot still lands on the same subject rather than doing nothing.
 *
 * @returns {boolean} true when a surface was opened.
 */
function _openMealsPlanner() {
  // The gear checklist edit modal is a fixed overlay (z-index 9990); a panel
  // opened behind it is invisible. Close it first so the meals planner (full
  // screen) can take over (user report: plan-meals button painted behind the
  // gear checklist modal).
  try { if (typeof window !== 'undefined' && typeof window.closeGearPackEditModal === 'function') window.closeGearPackEditModal(); } catch (_) {}
  try {
    if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
      if (window.globalOpenWidgetFullPanel('HydrationTracker')) return true;
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      if (window.globalShowPanel('hydration-and-nutrition')) return true;
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && window.globalRightInspector &&
        typeof window.globalRightInspector.mountPanel === 'function') {
      window.globalRightInspector.mountPanel('hydration-and-nutrition');
      return true;
    }
  } catch (_) { /* the sidebar button is the other way in */ }
  return false;
}

/**
 * The MEALS step, when the planner holds nothing for this trip.
 *
 * The pack's food rows are the planner's answer: with no picks the checklist
 * carries a baseline ration, which is a fact the card can state and the reason
 * a weight comparison against a packed trip does not exist yet. Silence was the
 * defect — an unplanned trip read exactly like a dialed one.
 *
 * It carries ONE control, and the control OPENS the owner (AGENTS §4.3): the
 * card does not write meal rows itself, so there is no second writer of the
 * plan's rows here.
 *
 * @param {object} m — the advice model (`meals` is null when unknown).
 * @returns {string} the markup, or '' when the plan is not a step to take.
 */
function _mealsNudgeHtml(m) {
  if (!m || !m.meals || m.meals.planned) return '';
  var cta = _t('widget.gearPack.advice.mealsCta', 'Plan meals & water');
  var aria = _t('widget.gearPack.advice.mealsCtaAria',
    'Open the Hydration and Nutrition planner to pick meals and water for this trip');
  return '<div class="gpa-block gpa-meals-nudge">'
    + '<div class="gpa-headline">' + _esc(_t('widget.gearPack.advice.mealsNoneTitle',
      'No meals planned yet')) + '</div>'
    + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.mealsNoneHint',
      'Nothing is picked in the Hydration & Nutrition planner, so this pack carries the baseline ration. Pick your meals there and their rows — and their real weight — land on this checklist.')) + '</p>'
    + '<div class="gpa-acts"><button type="button" class="gpa-btn gpa-btn--ghost" data-gpa-plan-meals'
    + ' aria-label="' + _esc(aria) + '" title="' + _esc(aria) + '">'
    + '<span aria-hidden="true">\uD83C\uDF71</span> ' + _esc(cta) + '</button></div>'
    + '</div>';
}

function _packableRemaining(m) {
  if (!m) return null;
  var packable = m.packable;
  if (packable && packable.remaining != null && isFinite(Number(packable.remaining))) {
    return Math.max(0, Number(packable.remaining));
  }
  var progress = m.progress || {};
  var total = Number(progress.total);
  var packed = Number(progress.packed);
  if (!isFinite(total) || !isFinite(packed) || total <= 0) return null;
  return Math.max(0, total - packed);
}

/**
 * Does the pack already hold a light?
 *
 * Asked of the CHECKLIST's own keys through the shared layer classifier, so
 * "Headlamp", "Nitecore NU25 Headlamp" and a torch someone typed in all answer
 * the same way — a name test here would miss the two the user actually owns.
 * A pack that cannot be read answers "not there", which only ever costs a
 * redundant line of advice.
 */
function _packHasLight() {
  try {
    var GK = _gk();
    if (!GK) return false;
    var state = _getPackedState() || {};
    for (var k in state) {
      if (!Object.prototype.hasOwnProperty.call(state, k)) continue;
      if (GK.layerFor({ name: k }, 'Essentials') === 'light') return true;
    }
  } catch (_) { /* unreadable pack: fall through to the advice */ }
  return false;
}

/** `05:30` from minutes since midnight, through the engine's own formatter. */
function _hhmm(min) {
  try { return _gk().minutesToHhmm(min); } catch (_) { return ''; }
}

/**
 * The dark-window sentence (user request): this trip sets off before first light
 * or finishes after last light, so the one thing a day pack still has to carry
 * is a lamp.
 *
 * It is ADVICE, stated beside the pack rather than folded into the requirement
 * set: the shape's own answer ("a day trip comes home before dark") is the
 * engine's, and this is the exception the clock proves. It disappears the
 * moment the pack holds a light — the advice is done at that point — and it
 * says nothing at all when the trip's clock or the day's sun times are unknown
 * (a date-only start, no forecast), because "we could not tell" is not "it is
 * dark".
 *
 * Returns '' when there is nothing to say, so the one caller (`_darkLampRow`)
 * needs no second copy of these conditions.
 */
function _darkLightCopy() {
  var dark = null;
  try { dark = _gk().readTripDarkWindow(); } catch (_) { dark = null; }
  if (!dark || dark.dark !== true) return '';
  if (_packHasLight()) return '';
  if (dark.startsDark && dark.endsDark) {
    return _t('widget.gearPack.advice.darkBoth',
      'You start and finish in the dark ({start} – {end}) — carry a headlamp.')
      .replace('{start}', _hhmm(dark.startMin))
      .replace('{end}', _hhmm(dark.endMin));
  }
  if (dark.startsDark) {
    return _t('widget.gearPack.advice.darkStart',
      'You start before first light ({time}) — carry a headlamp.')
      .replace('{time}', _hhmm(dark.startMin));
  }
  return _t('widget.gearPack.advice.darkEnd',
    'You finish after dark ({time}) — carry a headlamp.')
    .replace('{time}', _hhmm(dark.endMin));
}

/**
 * The dark window's ROW, as a starter item (user request: "integrate this
 * recommendation with the gpa-block gpa-starters … in this case we are
 * recommending headlamp, so let's add it to the starter group -> Essentials").
 *
 * It used to be a block of its own with a second "Add Headlamp" button: two
 * lists of things to add, one of them a list of one, and a lamp that never
 * appeared where the Essentials rows actually are. As a ROW it joins the list it
 * belongs to, so the chip count, the category caption, the reliability of the
 * bulk press and the row's own ＋ all describe one list — and the row is written
 * by the card's existing starter writer, so there is still one write per press
 * and no second writer of the checklist.
 *
 * `rec` is true: a lamp the clock asks for is a recommendation, not a tier the
 * engine required (which is why the row wears ✨ and ranks below the base kit).
 * The weight is GearKit's estimate for the role, the same figure the old button
 * wrote.
 */
/**
 * Does the CLOSET already hold a light?
 *
 * The lamp row is COMPOSED here, not scanned out of the closet, so it is the one
 * starter whose closet fact has no `_closetMatch` to read. Asked once, in the
 * vocabulary the rest of the app uses for a lighting source — the same one the
 * Active Trip score uses to decide whether a lamp is packed. A false NOT IN
 * CLOSET claim about gear the user owns is the one thing this badge must never
 * do, so the answer is read, never assumed.
 */
// THE ONE LIGHT VOCABULARY. A lamp is named a headlamp, a frontal, a torch…
// and the list that must not grow a second lamp row needs the same reading the
// closet badge uses ("Light Gloves / Liners" is NOT a light — the taxonomy's
// keyword classifier answers 'light' for it, which is why this is a name
// vocabulary and not a layer lookup).
var LIGHT_NAME_RE = /headlamp|frontal|flashlight|torch|lantern|\blamp\b/i;

function _isLightName(name) {
  var n = String(name == null ? '' : name);
  return !!n && LIGHT_NAME_RE.test(n);
}

/** Is this a lighting item by name? Exported so a surface that injects the
 *  lamp into its own list can ask "is one already here?" in the same words
 *  (the pack, see `gearPackDarkLampRow`). */
function gearPackIsLightName(name) {
  return _isLightName(name);
}

function _ownsLight() {
  var items = [];
  try { items = _getAllClosetItems() || []; } catch (_) { items = []; }
  for (var i = 0; i < items.length; i++) {
    var n = String((items[i] && (items[i].name || items[i].item)) || '');
    if (_isLightName(n)) return true;
  }
  return false;
}

function _darkLampRow() {
  var copy = _darkLightCopy();
  if (!copy) return null;
  return {
    name: _t('widget.gearPack.advice.headlampRow', 'Headlamp'),
    icon: '\uD83D\uDD26',
    // The BARE taxonomy token, the shape `_subCaption` yields for an
    // `Essentials>Headlamp` row, so the write files it where the checklist and
    // the popovers already file a lamp.
    sub: 'Headlamp',
    wt: 60,
    must: false,
    rec: true,
    // The dark window is a fact about the CLOCK, silence about the closet — so
    // the row wears NOT IN CLOSET only when no owned item is a light (user
    // request: the lamp row "is missing the not in closet badge if indeed the
    // headlamp is not in the closet"). Carried like every other starter's, so
    // the badge and the (+) press read one flag.
    notInCloset: !_ownsLight(),
    why: copy,
    trigger: ''
  };
}

/**
 * The starter groups with the dark window's row folded into Essentials.
 *
 * Injected at the MODEL, not painted beside it: every consumer of `m.starters`
 * (the chips' counts, the category caption, "Add these N items", the row press)
 * then sees the same list, which is the whole point of grouping the rows here.
 * The group is created when the list has none (a pack that already covers the
 * engine's rows still lacks a lamp), and a list that already names a lamp does
 * not get a second row.
 */
/** The dark window's lamp row, for the surfaces that draw the checklist
 *  themselves: an AUTO strategy puts it IN the list (see `_withDarkLampRow`),
 *  and the pack asks for the same row rather than composing a second one.
 *  A named function (not an aliased export) keeps this module runnable under
 *  the harness that strips ESM keywords.
 */
function gearPackDarkLampRow() {
  return _darkLampRow();
}

function _withDarkLampRow(groups, mode) {
  var list = Array.isArray(groups) ? groups : [];
  // IN AN AUTO STRATEGY THE CHECKLIST OWNS THE LAMP (user report 2026-11-29:
  // "this shouldn't [be] recommended as a separated element if the user is
  // using the recommendation mode. it should be added to the gear checklist
  // list directly"). Recommended and Ultralight DRAW a list; the clock's lamp is
  // one of its rows there — injected into the pack's own Essentials group by the
  // host (`gearPackDarkLampRow`), so it is ticked and packed with everything
  // else instead of being offered again here with its own ＋. MANUAL keeps the
  // suggestion: nothing enters a list the user owns without their press.
  if (mode && mode !== 'manual') return list;
  var row = _darkLampRow();
  if (!row) return list;
  var key = 'essentials';
  try { key = _catKey('Essentials') || key; } catch (_) { /* taxonomy absent */ }
  var label = 'Essentials';
  try { label = _catLabel('Essentials') || label; } catch (_) { /* taxonomy absent */ }
  var out = [];
  var placed = false;
  for (var i = 0; i < list.length; i++) {
    var g = list[i];
    if (!g || String(g.key) !== String(key)) { if (g) out.push(g); continue; }
    placed = true;
    var items = Array.isArray(g.items) ? g.items.slice() : [];
    var dup = false;
    for (var d = 0; d < items.length; d++) {
      if (_normGearName(items[d] && items[d].name) === _normGearName(row.name)) { dup = true; break; }
    }
    if (!dup) {
      items.push(Object.assign({}, row, { id: items.length }));
      out.push(Object.assign({}, g, { items: items }));
    } else {
      out.push(g);
    }
  }
  if (!placed) {
    out.push({ key: key, cat: 'Essentials', label: label,
      items: [Object.assign({}, row, { id: 0 })] });
  }
  // The taxonomy's own order, the same rank `_groupStarters` sorted by.
  var order = null;
  try { order = _catOrder(); } catch (_) { order = null; }
  if (order) {
    out.sort(function (a, b) {
      var ak = order[a && a.key] != null ? order[a.key] : 99;
      var bk = order[b && b.key] != null ? order[b.key] : 99;
      return ak - bk;
    });
  }
  return out;
}

function _gpaBodyHtml(m) {
  // Advice about the rows that are ALREADY there, offered in every un-gated
  // mode: it is a fact about this pack, not about a strategy.
  var swaps = (m && m.needsForecast) ? '' : _swapsHtml(m);
  var body;
  var packed = Number((m.progress || {}).packed) || 0;
  // The delta's OWN write (Ultralight's Replace) only exists when there is a
  // comparison to act on; while it is on the card the starter write steps back
  // to the ghost treatment, so the card never shows two "this is the write"
  // buttons. Both are real writes — the rule is about rank, not about which one
  // is legitimate.
  var deltaApplies = !!(m.delta && !m.delta.identical && m.mode === 'ultralight');
  var starterOpts = { packed: packed > 0, primary: !deltaApplies };
  // The starter block is composed with every non-empty branch below, because
  // "what this trip still asks for" does not stop being true the moment the
  // first item is packed (see `_startersHtml`). It is empty only when the pack
  // already holds everything the engine asked for.
  var starters = _startersHtml(m, starterOpts);
  // The complete-list state COMPOSES with the two branches below rather than
  // replacing one of them: "nothing left to add" and "no trade to offer" are
  // two different answers to two different questions, and the second is the
  // engine's own comparison, not something this block may swallow. It cannot
  // coincide with `starters` — it only renders when the list is empty — so the
  // two never stack.
  // `haveSwaps` is the markup actually being printed, not the raw list: when the
  // scan yields no block there is nothing to contradict, and the completion is
  // the card's only remaining sentence.
  var allAdded = _allAddedHtml(m, { primary: !deltaApplies, haveSwaps: !!swaps });

  if (packed <= 0) {
    // The empty state is its OWN copy, not the hero's count restated: the card
    // must never repeat "1/16 packed" (plan §5). With starter chips the copy has
    // to CHANGE, not merely join: "tick items off and this card will suggest
    // swaps" reads as a dead end on the one screen where nothing is packed.
    //
    // A GATED pack gets NO list at all (user request 2026-11-12: "if need a
    // forecast don't show all those recommendations"). Every starter chip, row
    // and total is a claim the engine derived FROM a forecast; without one the
    // card was printing a full category catalogue, an add-all write and a
    // "2.21 kg known" figure under the caption "Needs a forecast". The gate now
    // silences the list in BOTH branches — an empty pack is not an exception,
    // because the list itself is what has no basis.
    //
    // With NO starters the card used to fall straight to the dead-end copy. That
    // was the wrong answer for the state it actually describes (user report:
    // "the pack advice is when it should start showing suggestions … there is
    // almost nothing in my gear checklist added"): the engine has no rows to add
    // because the checklist ALREADY answers this trip. The plain empty state is
    // kept when there is nothing to describe and nothing to pack.
    // NOTHING PACKED AND NOTHING TO ADD: THE CARD SAYS NOTHING (user request
    // 2026-11-30: hide "Nothing packed yet — the pack advice shows once you add
    // gear to this trip"). That sentence restated the state the reader is
    // looking at and advertised a card they were already in, so the body is
    // left empty in this one branch and the card renders as its head alone
    // (see `buildGearPackAdviceHtml`). A GATED pack still names the missing
    // forecast, because that IS something the reader can act on.
    body = m.needsForecast ? _forecastNeededHtml() : (starters || '');
    // …and the SWAPS. This branch rendered the starters and stopped, so a pack
    // whose rows are all still UNTICKED showed no swap at all — the advice
    // appeared only after the first tick (user report: "it should detect that I
    // already have in my checklist a heavier pack and suggest a swap, right? it
    // only does that if I mark the heavier pack as 'packed'"). A swap is a fact
    // about the rows on the LIST, not about which of them are in the bag:
    // `gearPackLighterSwaps` asks presence and reports the tick state
    // separately (`present` / `packed`), and an unticked row is exactly the row
    // the user can still change before packing it. What the block is NOT for is
    // an EMPTY list — no rows means no scan, so the block is empty and the
    // plain empty states below stay untouched.
    body += swaps;
    // …and the MODE COMPARISON, for the same reason and by the same rule: an
    // unticked checklist is still a list, and "Switching to Ultralight would
    // add 770 g" is a fact about the rows ON it, not about which of them are
    // already in the bag (user report: "this only shows after I packed an
    // item … it should show even before (if detecting elements in the gear
    // checklist and those are unpacked)"). `_deltaRows` filters against
    // PRESENCE — any tick state — so an unpacked row is exactly the row this
    // block is about, and the press it offers writes the same list either way.
    if (m.delta && !m.delta.identical) body += _deltaBlockHtml(m, m.delta);
  } else if (m.needsForecast) {
    // The delta, the mode note and the two mode-dependent actions are all
    // statements about an auto list. With no forecast the pack answers none of
    // them, so the card states the one thing that is true instead of a trade the
    // user cannot make. This is also where the "Switch to Ultralight" shortcut
    // and the bulk Apply go quiet — they are inside `_deltaBlockHtml`, which this
    // branch does not reach, and the starters are silenced in the empty branch
    // above for the same reason: with no forecast there is no list to print, on
    // an empty pack as much as a full one.
    body = _forecastNeededHtml();
  } else if (m.mode === 'manual') {
    // MANUAL states what the pack is MISSING, and nothing about a mode trade it
    // cannot make (see the model: no delta here). With starters on the card that
    // is the whole body — the note names why they are the only advice left. With
    // none, the trip's list is already answered, which is worth saying instead of
    // falling through to the auto comparison's "Nothing worth swapping".
    // THE CLAIM NEEDS A LIST THAT WAS COMPUTED. An empty starter list from a
    // host that never published one is "unknown", not "nothing to add" — and
    // the card printed the completion over a pack holding almost nothing, which
    // then listed twenty missing items the moment an unrelated row was ticked
    // (user report). `startersKnown === false` therefore says nothing at all.
    body = starters || (m.startersKnown === false ? '' : ('<div class="gpa-block gpa-done">'
      + '<div class="gpa-headline">' + _esc(_t('widget.gearPack.advice.manualCoveredTitle',
        'Nothing else this trip asks for')) + '</div>'
      + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.manualCoveredHint',
        'Everything this trip asks for is already on your checklist \u2014 tick items off as you pack them.')) + '</p>'
      + '</div>'));
    // …and the SWAPS, in the mode that had no advice at all. A manual pack is
    // built by the user, so "what is missing" is often nothing while "what could
    // be lighter" is not (user report: manual mode suggested nothing).
    body += swaps;
    if (starters) body += '<p class="gpa-note">' + _esc(_stateNote('manual')) + '</p>';
  } else if (!m.delta || m.delta.identical) {
    // The engine's comparison is between the two AUTO lists. "No change" means
    // they agree for these conditions — it is NOT a statement about the pack the
    // user is holding, and the copy used to make one ("Your pack is already the
    // lightest option for these conditions"), which is how a manual pack holding
    // three items read as "the lightest option" the moment ONE of them was
    // ticked. `_strategyModeDelta`'s own note already says what the honest
    // report is: the two modes agree here.
    // …and when the trip's list is COVERED and there is nothing else to say, the
    // card stays quiet: printing this box in place of the hidden completion line
    // would be the same dead end in older words.
    // (`!m.delta` on purpose: when the engine DID compare the two lists, its
    // verdict is information — "they pick the same items" — and only the
    // completion line is noise. With no comparison at all there is nothing left
    // to say once the list is covered.)
    // A visible Lighter swaps list also falsifies "Nothing worth swapping", the
    // same way it falsified the completion above — the box is not printed under
    // rows that contradict it.
    var covered = !m.delta && !starters && !allAdded;
    body = starters + swaps + allAdded + (covered ? '' : ('<div class="gpa-empty">'
      + '<div class="gpa-empty-t">' + _esc(_t('widget.gearPack.advice.setTitle', 'Nothing worth swapping')) + '</div>'
      + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.setHint',
        'Recommendations and Ultralight pick the same items for these conditions, so there is no trade to offer.')) + '</p>'
      + '</div>'));
  } else {
    var note = _stateNote(m.mode);
    body = starters + swaps + allAdded + (note ? '<p class="gpa-note">' + _esc(note) + '</p>' : '') + _deltaBlockHtml(m, m.delta);
  }

  // NO Undo control. It was a one-shot restore of the pre-write checklist, and
  // it did not hold up in use: the snapshot is captured by any of the card's
  // writes, so a press could restore a map that was not the change the reader
  // had just made, and the card went on offering it after the state it described
  // had moved on (user report: "remove the Undo … it is not working as
  // expected"). The snapshot seam itself stays — the pack's own strategy apply
  // still captures and restores through it — but this card no longer surfaces a
  // control for it.

  // The meals step rides BELOW the pack's own news: it is adjacent advice, not a
  // replacement for what this card already answered about the pack.
  // The dark window's lamp is a STARTER row now (see `_withDarkLampRow`), so this
  // body paints no block of its own for it.
  var out = body + _mealsNudgeHtml(m);
  // A CARD BODY IS NEVER BLANK — NOT EVEN THE SILENT ONE (user report
  // 2026-12-13: "I cannot expand this, or at least it should show an empty
  // state"). Several branches are deliberately quiet: `covered` (nothing left
  // to say once the list is complete), a manual pack whose starters were never
  // published, a delta block with no rows this pack can act on, and the
  // empty-pack branch that used to paint NOTHING at all (user request
  // 2026-11-30, so the card did not restate "nothing packed yet"). That last one
  // left the card as its head alone, and the head still carried the
  // collapse/expand switch — a control with nothing to open, which reads as a
  // broken card. The quiet state says the one true thing instead, which is also
  // what makes the switch do something.
  if (!out) {
    out = '<div class="gpa-empty">'
      + '<div class="gpa-empty-t">' + _esc(_t('widget.gearPack.advice.quietTitle',
        'Nothing to advise right now')) + '</div>'
      + '<p class="gpa-note">' + _esc(_t('widget.gearPack.advice.quietHint',
        'No swap, addition or trade applies to this pack for these conditions. Tick items off as you pack them.')) + '</p>'
      + '</div>';
  }
  return out;
}

function buildGearPackAdviceHtml(model) {
  var m = model || gearPackAdviceModel();
  // A CARD ALWAYS HAS A BODY. It used to be omitted for the one branch that
  // deliberately said nothing, which left a head with a collapse switch and
  // nothing to open (user report 2026-12-13). `_gpaBodyHtml` now answers with
  // the quiet empty state instead, so the card can always be expanded.
  var body = _gpaBodyHtml(m);
  return '<div class="gc-card gpa-card" data-gp-advice-card>' + _gpaHeadHtml(m)
    + (body ? '<div class="gpa-body">' + body + '</div>' : '') + '</div>';
}

/**
 * The card's ONE bulk write — "Replace my checklist".
 *
 * It replaces the checklist with what ULTRALIGHT would pack, which is NOT the
 * same thing as the rows printed above the button. Those rows are the engine's
 * mode-to-mode TRADE (`GearPackCore._strategyModeDelta`'s `dropped`/`added`:
 * the catalog entries the other mode offers and this one does not), and the
 * write used to send them straight to the checklist — so on the ordinary case,
 * where the trade names catalog rows this pack does not carry, every remove and
 * every add was a no-op: the button did nothing at all while the card said
 * "This replaces your checklist — 1 item would be dropped" (user report: "the
 * replace button doesn't work").
 *
 * So the write asks the owner for the same trade in this pack's own rows
 * (`delta.swap`: the packed row each dropped catalog slot would replace, plus
 * the added picks nothing carried covers — computed by LAYER, and scoped to the
 * layers this trade actually moves) and applies that. The trade stays on screen as the preview it is; the
 * pre-apply snapshot still precedes the first write; and the toast states what
 * the press ACTUALLY changed, because a destructive write that reports nothing
 * is how a broken control looks identical to a working one.
 *
 * @returns {boolean} true when the checklist changed.
 */
function applyGearPackAdvice(model, opts) {
  var o = opts || {};
  var m = model || gearPackAdviceModel();
  var delta = m.delta;
  // The bulk write belongs to the mode it describes — with ONE exception: a press
  // that is switching TO that mode in the same gesture (the card's single button;
  // see `_gpaWireControls`). The rows on screen ARE that mode's trade against this
  // pack, and recomputing them after the switch would find a pack already on the
  // target mode with nothing left to write, so here the write follows the switch.
  var target = o.toMode || m.mode;
  if (!delta || delta.identical || target !== 'ultralight') return false;
  // The pack-relative swap when the owner computed one; the trade is the
  // fallback for a caller that hands over a delta without it (an older shape,
  // or a hand-built model in a test).
  var plan = delta.swap && typeof delta.swap === 'object'
    ? delta.swap
    : { dropped: delta.dropped, added: delta.added };
  var dropped = Array.isArray(plan.dropped) ? plan.dropped : [];
  var added = Array.isArray(plan.added) ? plan.added : [];
  if (!dropped.length && !added.length) {
    // Nothing to write is a real answer, and it is reported rather than
    // silently repainted: this pack already IS what this mode would pack.
    if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
      try {
        window.globalShowToast(
          _t('widget.gearPack.advice.replaceNoop', '🎒 Nothing to change'),
          _t('widget.gearPack.advice.replaceNoopHint', 'Your checklist already matches what Ultralight would pack.')
        );
      } catch (_) {}
    }
    return false;
  }
  // Snapshot BEFORE the first write: this is a bulk write that DROPS items, so
  // the one-shot restore is the only recovery from a mis-tap (spec §9.4).
  try { _setPackPreApply(); } catch (_) {}
  var i, changed = 0;
  for (i = 0; i < dropped.length; i++) {
    try {
      if (gearPackChecklistMutation('remove', { name: (dropped[i] || {}).name }).changed) changed++;
    } catch (_) {}
  }
  for (i = 0; i < added.length; i++) {
    var add = added[i] || {};
    try {
      if (gearPackChecklistMutation('add', { name: add.name, category: add.cat, weight: add.wt }).changed) changed++;
    } catch (_) {}
  }
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    try {
      window.globalShowToast(
        _t('widget.gearPack.advice.replaced', '🎒 Checklist replaced'),
        // No "Undo is below": the card carries no Undo control (see
        // `_gpaBodyHtml`), and a hint promising one the reader cannot find is
        // the same defect as a button that does nothing.
        _t('widget.gearPack.advice.replacedHint', '{d} dropped · {a} added',
          { d: dropped.length, a: added.length })
      );
    } catch (_) {}
  }
  return changed > 0;
}

/**
 * Add ONE category's starter rows to the checklist — the chip's single write.
 *
 * Snapshot FIRST, exactly like the card's bulk apply: a starter can add several
 * rows at once, so the pre-apply map must exist before the first write, not
 * after it — the pack's own restore seam reads it, never this card.
 *
 * @param {object} group — one `_groupStarters` entry.
 * @returns {boolean} true when at least one row was written.
 */
/**
 * Apply ONE lighter swap: replace the row the pack carries with the lighter
 * closet item for the same layer.
 *
 * It is a REPLACE, not an add: leaving the heavier row behind would make the
 * card's "−180 g" a claim about a pack that then weighs 180 g more. The Undo
 * snapshot is taken first, exactly like the card's other writes.
 *
 * @param {{name: string, to: string, cat?: string, toWt?: number, savesG?: number}} swap
 * @returns {boolean} true when the checklist changed.
 */
// AFTER A SWAP, POINT AT THE ROW THAT CHANGED (user request 2026-12-13:
// "highlight or glow the swapped row for a few seconds, also scroll to that item
// in case the element is not visible in the scroll view list").
//
// The row belongs to the PACK's list — the canvas on the Active Trip or the Edit
// Pack modal — never to this card, so it is found in the document and the
// VISIBLE copy wins: a row inside a closed modal must not take the scroll from
// the list on screen. The pack repaints through its own list-changed channel,
// which lands a tick after this write, so the first lookup can still read the
// old list — hence the short retries, and never a touch on a row not found.
// `.gp-swapped` is the pack's own glow class, declared beside `.gp-added`.
function _flashSwappedPackRow(name) {
  var target = String(name || '');
  if (!target) return false;
  var attempt = 0;
  var tryFind = function () {
    attempt += 1;
    try {
      if (typeof document === 'undefined' || !document.querySelectorAll) return false;
      var rows = document.querySelectorAll('[data-gp-item]');
      var hit = null;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r || typeof r.getAttribute !== 'function') continue;
        if (r.getAttribute('data-gp-item') !== target) continue;
        hit = r;
        var visible = false;
        try {
          visible = r.offsetParent !== null
            || (typeof r.getClientRects === 'function' && r.getClientRects().length > 0);
        } catch (_) { visible = true; }
        if (visible) break;
      }
      if (!hit) {
        if (attempt < 4) setTimeout(tryFind, 120 * attempt);
        return false;
      }
      if (typeof hit.scrollIntoView === 'function') {
        try { hit.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) { hit.scrollIntoView(); }
      }
      if (hit.classList) {
        // Restart cleanly when two swaps land back to back.
        hit.classList.remove('gp-swapped');
        void hit.offsetWidth;
        hit.classList.add('gp-swapped');
        setTimeout(function () { try { hit.classList.remove('gp-swapped'); } catch (_) {} }, 2400);
      }
      return true;
    } catch (_) { return false; }
  };
  return tryFind();
}

function applyGearPackAdviceSwap(swap) {
  var s = swap || {};
  if (!s.name || !s.to) return false;
  // The press IS the decision: this pair is answered, whatever the write
  // reports. Marked before the write so a paint that lands mid-write cannot
  // draw the row the reader just acted on.
  _markSwapApplied(s);
  try { _setPackPreApply(); } catch (_) {}
  // ONE WRITE, and it is the pack's own REPLACE. This was remove-then-add, and
  // the two halves did not act on the same list: `remove` splices
  // `_planGearItems()` while `add` writes the trip's own record
  // (`_planListForMutation`), so the row leaving the pack was deleted from a
  // COPY — the heavier item stayed, the lighter one landed beside it, and the
  // card's “−120 g” described a pack that had just grown by 130 g (user report:
  // "this doesn't swap it adds the new item without removing the old one").
  // `swap` renames the plan row IN PLACE and moves the checklist slot, ghost,
  // worn state and weight override with it, so the pair is one decision.
  var res = null;
  try {
    res = gearPackChecklistMutation('swap', {
      sourceName: s.name,
      targetName: s.to,
      category: s.cat,
      weight: s.toWt,
      // THE REPLACEMENT IS NOT PACKED FOR THE READER (user request 2026-12-13:
      // "when swapping items do not pack them automatically, just add them to
      // the gear checklist"). It takes the source's SLOT — one row leaves, one
      // arrives — and the tick stays the reader's statement, so the new row is
      // drawn unticked and ready to pack.
      unpacked: true
    });
  } catch (_) { res = null; }
  var changed = !!(res && res.changed);
  if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    try {
      window.globalShowToast(
        _t('widget.gearPack.advice.swapDone', '\uD83C\uDF92 Swapped'),
        _t('widget.gearPack.advice.swapDoneHint', '{from} \u2192 {to} \u00b7 {wt} saved', {
          from: s.name, to: s.to, wt: _fmtWt(Number(s.savesG) || 0)
        })
      );
    } catch (_) {}
  }
  return changed;
}

/**
 * Add ONE row of the mode's trade that this pack does not carry.
 *
 * The block refuses a BULK write over a list whose rows only add weight, and
 * that refusal is the honest one — but each row is still a decision the reader
 * may want to make (user report: "how can I swap or add them? there is not +
 * button"). One row, one write, snapshot first, and the toast says what landed
 * so a silent no-op cannot look like a success.
 *
 * @param {{name: string, cat?: string, sub?: string, wt?: number, notInCloset?: boolean}} row
 * @returns {boolean} true when the checklist changed.
 */
function applyGearPackAdviceAdd(row) {
  var r = row || {};
  if (!r.name) return false;
  try { _setPackPreApply(); } catch (_) {}
  var res = null;
  try {
    res = gearPackChecklistMutation('add', {
      name: r.name,
      category: r.cat,
      // The layer the row was listed under. Without it the add falls back to a
      // name-derived layer — the same defect the starter writer documents.
      sub: r.sub || '',
      weight: r.wt,
      // ADDING IS NOT PACKING, exactly as in the starter writer: the press puts
      // the row on the list, and the tick stays the reader's statement.
      unpacked: true,
      // The row's closet fact travels with it, so the checklist row keeps the
      // NOT IN CLOSET badge the advice row wore.
      ghost: r.notInCloset === true
    });
  } catch (_) { res = null; }
  var changed = !!(res && res.changed);
  if (changed && typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
    try {
      window.globalShowToast(
        _t('widget.gearPack.advice.addedTitle', '\uD83C\uDF92 Added to checklist'),
        _t('widget.gearPack.advice.addedHint',
          '{name} is on the list \u2014 tick it when you pack it.', { name: r.name })
      );
    } catch (_) {}
  }
  return changed;
}

function applyGearPackAdviceStarters(group) {
  var items = group && Array.isArray(group.items) ? group.items : [];
  if (!items.length) return false;
  try { _setPackPreApply(); } catch (_) {}
  var wrote = 0;
  var placeholders = [];
  // One batch for all starter rows: one checklist write and one announcement.
  gearPackChecklistBatch(function () {
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.name) continue;
      try {
        gearPackChecklistMutation('add', {
          name: it.name,
          category: group.cat,
          // The subcategory the row was listed under. Omitting it was the whole
          // defect: the add fell back to a name-derived layer, so a Clothing ›
          // Shell jacket was filed as Accessory › Detail.
          sub: it.sub || '',
          weight: it.wt,
          must: it.must,
          rec: it.rec,
          // ADDING IS NOT PACKING (user report: "when adding to the gear
          // checklist do not pack them automatically"). `add` ticks the row by
          // default, so the press that writes a suggestion used to put it in the
          // bag as well — the reader then had to UNtick a row they had only asked
          // to see on the list. The tick is the reader's statement; this write only
          // states that the row belongs on the trip.
          unpacked: true,
          // THE ROW'S CLOSET FACT, written where the row is written. Without it
          // the press created an ordinary checklist row: the advice row had worn
          // the purple NOT IN CLOSET badge, and the row it became wore nothing
          // while its own details claimed "In your closet" (user report: items
          // added from the pack adviser lose the badge). `ghost` is the pack's own
          // placeholder identity — the same flag its recommendation checkbox and
          // quick-add write — so the checklist row keeps the badge, its details
          // stop claiming membership, and the weight card warns about it.
          ghost: it.notInCloset === true
        });
        wrote++;
        // The row is not in the closet, so the row that just landed on the
        // checklist is a PLACEHOLDER — a fact the user must hear now, not discover
        // in the pack (user request: "we need to have the not in closet badge. also
        // when we add it to the gear checklist we should say so").
        if (it.notInCloset === true) placeholders.push(String(it.name));
      } catch (_) {}
    }
  });
  // Same warning vocabulary as the pack's own ghost add, so the two surfaces
  // cannot describe the same write two different ways.
  if (wrote > 0 && placeholders.length && typeof window !== 'undefined' && window.globalShowToast) {
    try {
      window.globalShowToast(
        _t('widget.gearPack.advice.placeholderTitle',
          '\u26A0 Added to checklist \u2014 not in your closet'),
        {
          message: placeholders.length === 1
            ? _t('widget.gearPack.advice.placeholderOne',
              '{name} isn\u2019t in your gear closet. It is on the checklist as a placeholder \u2014 add it there to make it real.',
              { name: placeholders[0] })
            : _t('widget.gearPack.advice.placeholderMany',
              '{n} of these aren\u2019t in your gear closet. They are on the checklist as placeholders \u2014 add them there to make them real.',
              { n: placeholders.length }),
          variant: 'warn'
        }
      );
    } catch (_) {}
  }
  return wrote > 0;
}

/**
 * Pack every item on the checklist — the complete-list state's single write.
 *
 * It delegates to the pack's OWN bulk Pack All seam
 * (`window.gearPackChecklistProgress.packAll`) — the same owner the Edit Pack
 * footer writes through — so there is one write with three callers rather than
 * a second path that could disagree about which rows a "pack them all" covers.
 *
 * WHY the delegation and not a direct `gearPackChecklistMutation('packAll')`:
 * called with no `names`, that mutation takes its no-names branch, which unions
 * the WHOLE owned gear closet (`_gearUniverse`) rather than the trip's list. The
 * user report was exactly that — "this packs the whole gear closet! instead of
 * the elements added to the gear checklist" — and it shipped behind a doc
 * comment claiming this function "goes through the SAME packAll the Edit Pack
 * footer's bulk write uses". The bridge answers the checklist ∪ the plan-derived
 * rows the pack card lists, and returns `null` rather than falling through to
 * that branch, so an empty target can never widen into the closet.
 *
 * The snapshot is taken FIRST, exactly like the card's other bulk writes: this
 * is the one write that can move dozens of rows, and the one-shot Undo has to
 * exist before the first of them.
 *
 * @returns {number} how many rows the write added.
 */
function packAllGearFromAdvice() {
  try { _setPackPreApply(); } catch (_) {}
  // Pack through the pack's ONE bulk owner: `gearPackChecklistProgress.packAll`,
  // the property the pack widget installs for exactly this caller and the write
  // the Edit Pack footer and the planner's tick pair use. Calling the mutation
  // directly with NO names takes its no-names branch, which packs the whole
  // owned closet rather than the trip's list (user report: "this packs the whole
  // gear closet! instead of the elements added to the gear checklist"). The
  // bridge is the count seam AND this one bulk write — not a second mutation
  // entry point.
  var n = 0;
  try {
    var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    var result = (bridge && typeof bridge.packAll === 'function') ? bridge.packAll() : null;
    n = (result && Number(result.count)) || 0;
  } catch (_) { n = 0; }
  try {
    if (window.globalShowToast) {
      // The footer's own words and count, so the two surfaces cannot describe
      // the same write with two vocabularies.
      window.globalShowToast(
        _t('widget.gearpack.modal.packAll', 'Pack All'),
        n > 0
          ? _t('widget.gearpack.modal.packedItems', '{n} checklist item(s) packed.', { n: n })
          : _t('widget.gearpack.modal.noItems', 'No items in your checklist yet.')
      );
    }
  } catch (_) {}
  return n;
}

/**
 * The card node inside its dock, or null.
 *
 * The guard asks the DOM rather than only a memo: the dock is emptied outright
 * when the panel leaves the Edit Pack segment, so a cached signature must never
 * be able to skip the only paint a fresh dock can get. Requiring
 * `querySelectorAll` on the card is what keeps a stub dock (the unit harness)
 * from "patching" a non-DOM.
 */
function _gpaCard(hostEl) {
  try {
    if (!hostEl || typeof hostEl.querySelector !== 'function') return null;
    var card = hostEl.querySelector('[data-gp-advice-card]');
    if (!card || typeof card.querySelector !== 'function' || typeof card.querySelectorAll !== 'function') return null;
    return card;
  } catch (_) { return null; }
}

/**
 * Bind the card's controls, rooted at `rootEl`.
 *
 * Bound per PAINT rather than once, because the body's controls are fresh nodes
 * after a body re-render. The toggle is NOT here: the card and its head survive
 * every update, so `wireCardToggle` binds it exactly once (a second binding
 * would toggle the card twice per click).
 */
function _gpaWireControls(rootEl, model, selfRepaint, repaint, ctx) {
  if (!rootEl) return;
  var applyBtn = rootEl.querySelector ? rootEl.querySelector('[data-gpa-apply]') : null;
  if (applyBtn && applyBtn.addEventListener) {
    applyBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      applyGearPackAdvice(model);
      repaint();
    });
  }
  // Starter chips SELECT; the list's own button WRITES. The chip used to be the
  // write, which meant a control labelled with a COUNT silently added every row
  // in the category; the two are now different controls with different claims.
  //
  // `selfRepaint`, NOT the host's `repaint`: which category is on screen is the
  // card's OWN state, and its only effect is the card's own picture. Routing it
  // through `ctx.refresh()` made the chip a no-op on any host that does not
  // supply a refresh — measured in a browser, where pressing a chip changed
  // nothing at all. The host is still told after a WRITE, because that one
  // really did change the list.
  var starterChips = rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-gpa-starter]') : [];
  for (var si = 0; si < starterChips.length; si++) {
    (function (chip) {
      chip.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var idx = parseInt(chip.getAttribute('data-gpa-starter') || '', 10);
        var group = (idx >= 0 && model.starters[idx]) ? model.starters[idx] : null;
        if (!group) return;
        // Remember the CATEGORY, not the index: the starters are regrouped on
        // every recompute, so an index would select a different category the
        // moment the engine's answer changed.
        _starterSelKey = group.key;
        if (typeof selfRepaint === 'function') selfRepaint(); else repaint();
      });
    }(starterChips[si]));
  }
  // Per-row starter adds (`data-gpa-starter-item`) are the writes for this list.
  // …and ONE ROW at a time. Bound for every row the paint drew, so there is
  // never a control here that writes a row the user cannot see.
  var starterItems = rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-gpa-starter-item]') : [];
  for (var ri = 0; ri < starterItems.length; ri++) {
    (function (btn) {
      btn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var raw = String(btn.getAttribute('data-gpa-starter-item') || '');
        var pair = raw.split(':');
        var gi = parseInt(pair[0], 10);
        var ii = parseInt(pair[1], 10);
        var group = (gi >= 0 && model.starters[gi]) ? model.starters[gi] : null;
        if (!group || !Array.isArray(group.items)) return;
        var item = null;
        for (var k = 0; k < group.items.length; k++) {
          if (group.items[k] && group.items[k].id === ii) { item = group.items[k]; break; }
        }
        if (!item) return;
        applyGearPackAdviceStarters({ key: group.key, cat: group.cat, label: group.label, items: [item] });
        // The CATEGORY stays open: adding one row of a seven-row list is the
        // start of that list, not the end of it.
        repaint();
      });
    }(starterItems[ri]));
  }
  // The dark window's lamp has no control of its own: it is a STARTER row (see
  // `_darkLampRow`), so the `[data-gpa-starter-item]` press above writes it
  // through the same starter writer as every other row on this card.
  // One press per swap row — the pack's own replace write, snapshot first, like
  // every other write this card makes.
  var swapBtns = rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-gpa-swap]') : [];
  for (var swi = 0; swi < swapBtns.length; swi++) {
    (function (btn) {
      btn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var idx = parseInt(btn.getAttribute('data-gpa-swap') || '', 10);
        // THE RENDERED LIST, not the model's raw scan: `_swapsHtml` prints
        // `_liveSwaps(m)` (the rows the mode's own trade does not already
        // cover), so indexing `model.swaps` resolved a pair one row away from
        // the one under the reader's finger whenever the two lists differed.
        var live = _liveSwaps(model);
        var swap = (idx >= 0 && live[idx]) ? live[idx] : null;
        if (!swap) return;
        applyGearPackAdviceSwap(swap);
        repaint();
        // Point at the row the press changed: the pack list is long and the
        // replacement keeps the row's own slot, so the reader needs to see which
        // row now carries the new item.
        _flashSwappedPackRow(swap.to);
      });
    }(swapBtns[swi]));
  }
  // A TAPPED WARN ROW OPENS THE REASON IN A DIALOG (user request 2026-11-20):
  // the row is the trigger, and its inner controls (the picker lines, the \u21C4
  // swap press) keep their own actions by stopping propagation themselves.
  // Resolved from the RENDERED list at press time, exactly like `[data-gpa-swap]`.
  var whyRows = rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-gpa-swap-why]') : [];
  for (var wri = 0; wri < whyRows.length; wri++) {
    (function (rowEl) {
      var openWhy = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var idx = parseInt(rowEl.getAttribute('data-gpa-swap-why') || '', 10);
        var live = _liveSwaps(model);
        var swap = (idx >= 0 && live[idx]) ? live[idx] : null;
        var risk = swap ? _swapRiskOf(swap) : null;
        if (!swap || !risk) return;
        if (_openSwapWhyDialog(swap, risk)) return;
        // No modal seam (partial boot / a host without the shell): state the
        // reason where the reader already is rather than swallowing the press.
        try {
          if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
            window.globalShowToast(_swapWhyText(risk), 'warn');
          }
        } catch (_) {}
      };
      rowEl.addEventListener('click', function (ev) {
        // A press on an inner control is that control's press, not the row's.
        var t = ev && ev.target;
        try {
          if (t && typeof t.closest === 'function'
              && (t.closest('[data-gpa-open-swap]') || t.closest('[data-gpa-swap]') || t.closest('button'))) return;
        } catch (_) {}
        openWhy(ev);
      });
      rowEl.addEventListener('keydown', function (ev) {
        // Only the ROW's own focus opens it; the inner picker keeps Enter/Space.
        if (ev && ev.target && ev.target !== rowEl) return;
        var k = ev && (ev.key || ev.keyCode);
        if (k === 'Enter' || k === ' ' || k === 'Spacebar' || k === 13 || k === 32) {
          if (ev.preventDefault) ev.preventDefault();
          openWhy(ev);
        }
      });
    }(whyRows[wri]));
  }
  // Tapping the swap suggestion (the before/after lines) opens the PAIR in a
  // dialog — both items with their own picture and facts — and the dialog's
  // "choose another" press opens the swap picker for the item being replaced
  // (user request 2026-12-13: the row "should be a similar dialog" to the why
  // one, with "some more info about the swapping items", plus an OK). This is
  // distinct from the explicit swap/apply button, which applies the suggested
  // replacement directly.
  function _openSwapSuggestion(swap, ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (!swap || !swap.name) return;
    if (typeof ctx.onOpenSwap === 'function') {
      ctx.onOpenSwap(swap);
      return;
    }
    // No picker available: fall back to applying the suggested swap.
    applyGearPackAdviceSwap(swap);
    repaint();
    _flashSwappedPackRow(swap.to);
  }
  var swapOpenEls = rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-gpa-open-swap]') : [];
  for (var soi = 0; soi < swapOpenEls.length; soi++) {
    (function (el) {
      var fire = function (ev) {
        var idx = parseInt(el.getAttribute('data-gpa-open-swap') || '', 10);
        var live = _liveSwaps(model);
        var row = (idx >= 0 && live[idx]) ? live[idx] : null;
        // The dialog first; the picker is its secondary press, and the fallback
        // when no modal seam is present.
        if (row && _openSwapDetailDialog(row, _swapRiskOf(row))) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (ev && ev.preventDefault) ev.preventDefault();
          return;
        }
        var swap = (idx >= 0 && live[idx]) ? live[idx] : null;
        _openSwapSuggestion(swap, ev);
      };
      el.addEventListener('click', fire);
      el.addEventListener('keydown', function (ev) {
        if (!ev) return;
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
          ev.preventDefault();
          fire(ev);
        }
      });
    }(swapOpenEls[soi]));
  }
  var swapFromEls = rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-gpa-open-swap-from]') : [];
  for (var sfi = 0; sfi < swapFromEls.length; sfi++) {
    (function (el) {
      var fire = function (ev) {
        var fromName = String(el.getAttribute('data-gpa-open-swap-from') || '');
        if (!fromName) return;
        _openSwapSuggestion({ name: fromName }, ev);
      };
      el.addEventListener('click', fire);
      el.addEventListener('keydown', function (ev) {
        if (!ev) return;
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
          ev.preventDefault();
          fire(ev);
        }
      });
    }(swapFromEls[sfi]));
  }
  // ONE ADD at a time, for a trade the block will not write as a list. Resolved
  // against the SAME rows the markup printed (`_deltaRows` over this checklist),
  // so the index cannot point one row away from the press under the finger.
  var addBtns = rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-gpa-add]') : [];
  for (var adi = 0; adi < addBtns.length; adi++) {
    (function (btn) {
      btn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var idx = parseInt(btn.getAttribute('data-gpa-add') || '', 10);
        var shown = _deltaRows(model && model.delta, _packPresentSet());
        var pair = (idx >= 0 && shown.addPairs[idx]) ? shown.addPairs[idx] : null;
        // A PAIRED row is a swap, and the swap row has its own press: adding
        // its incoming half alone would leave the outgoing row in the pack.
        if (!pair || pair.from) return;
        applyGearPackAdviceAdd(pair.to);
        repaint();
      });
    }(addBtns[adi]));
  }
  var packAllBtn = rootEl.querySelector ? rootEl.querySelector('[data-gpa-pack-all]') : null;
  if (packAllBtn && packAllBtn.addEventListener) {
    packAllBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      packAllGearFromAdvice();
      repaint();
    });
  }
  // The meals step OPENS the planner; it writes nothing, so there is no repaint
  // to schedule and no model to recompute here.
  var mealsBtn = rootEl.querySelector ? rootEl.querySelector('[data-gpa-plan-meals]') : null;
  if (mealsBtn && mealsBtn.addEventListener) {
    mealsBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      _openMealsPlanner();
    });
  }
  // The Ultralight switch: the host's owner of the mode, then the rows this card
  // just printed. The host re-renders the list, the list's own mount re-renders
  // this card + the footer — so the card does NOT repaint itself here (a second
  // repaint would rebuild the same card twice for one press).
  // The comparison door is no longer wired here: it is the pack advisory's
  // mode-delta chip (`[data-gp-compare]`, wired by GearPackWidget with the
  // handoff this card used to duplicate).
  var modeBtn = rootEl.querySelector ? rootEl.querySelector('[data-gpa-mode]') : null;
  if (modeBtn && modeBtn.addEventListener && typeof ctx.onSetMode === 'function') {
    modeBtn.addEventListener('click', function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();
      var next = modeBtn.getAttribute('data-gpa-mode') || 'ultralight';
      // No try/catch: the host OWNS the mode and already reports its own
      // failures. A swallowed call here is how a shortcut that does nothing
      // looks identical to one that worked (the card's write path keeps its
      // guard because `gearPackChecklistMutation` is per-row and best-effort).
      var switched = ctx.onSetMode(next);
      // …and the WRITE, which is what makes this one press instead of two. It is
      // `model`, never a recomputed model: after the switch the pack IS the target
      // mode, so its delta is empty and there would be nothing left to write.
      // A host that refused the switch (`false`) gets no write either — the rows on
      // screen describe a mode the pack is not in.
      if (switched !== false) applyGearPackAdvice(model, { toMode: next });
    });
  }
}

/**
 * Paint the card into its dock and wire its controls.
 *
 * This is called by GearPackWidget's modal companion refresh on every checklist
 * change, by the modal's own `refresh()` (a click anywhere in the checklist
 * column reaches it) and by the footer — i.e. far more often than the card's
 * CONTENT moves. So it updates in place:
 *
 *   1. SAME RENDER → return. The rendered body string IS the signature (the
 *      card is a pure function of the model), so "did anything change" is exact
 *      rather than a guess at a second, hand-kept model summary.
 *   2. SAME CARD → rewrite the body's contents and the head's mode caption. The
 *      `.gc-card` node — the one carrying the sheen sweep, the hover lift and
 *      the user's collapsed state — is never replaced, and the toggle keeps its
 *      single binding.
 *   3. NO CARD → build, toggling and all.
 *
 * @param {Element} hostEl — the `[data-gp-em-advice]` dock.
 * @param {{refresh?: Function, starters?: Array, onSetMode?: Function,
 *   needsForecast?: boolean}} [ctx]
 * @returns {boolean} true when the card is in place.
 */
function mountGearPackAdvice(hostEl, ctx) {
  if (!hostEl) return false;
  ctx = ctx || {};
  var repaint = function () {
    if (typeof ctx.refresh === 'function') { try { ctx.refresh(); } catch (_) {} }
  };
  // The card repainting ITSELF, from the SAME model. Only the selection changed,
  // so the model is not re-derived \u2014 `_startersHtml` reads the module-level
  // selection, not the model \u2014 and the head's caption cannot move, so the whole
  // card is left alone and only the body's contents are rewritten.
  var selfRepaint = function () {
    try {
      var bodyEl = hostEl.querySelector('.gpa-body');
      if (!bodyEl) return;
      var fresh = _gpaBodyHtml(model);
      if (hostEl._gpaBody === fresh) return;
      bodyEl.innerHTML = fresh;
      hostEl._gpaBody = fresh;
      _gpaWireControls(bodyEl, model, selfRepaint, repaint, ctx);
    } catch (_) { /* a stub dock without a DOM never breaks the modal */ }
  };
  var model = gearPackAdviceModel({
    starters: ctx.starters,
    onSetMode: ctx.onSetMode,
    needsForecast: ctx.needsForecast,
    progress: ctx.progress,
    packable: ctx.packable
  });
  var modeText = _captionText(model);
  // Whether the head states a caption AT ALL — the one thing that changes the
  // head's own MARKUP. Its text changing is a patch (`modeEl.textContent`), so an
  // auto → auto switch still keeps the card node; only manual ↔ auto (a caption
  // appearing or disappearing) is a new head.
  var modeShape = modeText ? 'shown' : 'none';
  var bodyHtml = _gpaBodyHtml(model);
  var card = _gpaCard(hostEl);

  // The BODY is patched in place, so the card node (and its collapse state)
  // survives an update.
  if (card && hostEl._gpaModeShape === modeShape) {
    var bodyEl = card.querySelector('.gpa-body');
    if (bodyEl) {
      if (hostEl._gpaBody !== bodyHtml) {
        bodyEl.innerHTML = bodyHtml;
        hostEl._gpaBody = bodyHtml;
        _gpaWireControls(bodyEl, model, selfRepaint, repaint, ctx);
      }
      var modeEl = card.querySelector('.gpa-mode');
      if (modeEl && hostEl._gpaMode !== modeText) {
        modeEl.textContent = modeText;
        hostEl._gpaMode = modeText;
      }
      return true;
    }
  }

  hostEl.innerHTML = buildGearPackAdviceHtml(model);
  hostEl._gpaBody = bodyHtml;
  hostEl._gpaMode = modeText;
  hostEl._gpaModeShape = modeShape;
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
  _gpaWireControls(hostEl, model, selfRepaint, repaint, ctx);
  return true;
}

/**
 * Empty the dock and drop the render memo with it. The memo is only a cache of
 * "this dock currently shows X", and keeping it across an emptied dock would let
 * a remount skip its first paint — the card guard also asks the DOM, so it
 * recovers either way, but the cache must not outlive its content.
 */
function unmountGearPackAdvice(hostEl) {
  if (!hostEl) return;
  hostEl._gpaBody = null;
  hostEl._gpaMode = null;
  hostEl._gpaModeShape = null;
  hostEl._gpaModeShape = null;
  hostEl.innerHTML = '';
}

// Panel-native alias used by the Edit Pack panel controller. The standalone
// name stays exported for existing callers and audits.
function renderGearPackAdviceSection(hostEl, ctx) {
  return mountGearPackAdvice(hostEl, ctx);
}

export {
  mountGearPackAdvice, renderGearPackAdviceSection, unmountGearPackAdvice, buildGearPackAdviceHtml, gearPackAdviceModel,
  applyGearPackAdvice, applyGearPackAdviceStarters, applyGearPackAdviceSwap,
  gearPackDarkLampRow, gearPackIsLightName, openGearAdviceUltraSwapsDialog
};
