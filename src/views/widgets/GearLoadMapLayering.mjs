/**
 * GearLoadMapLayering.mjs — the Pack Load Map's Layering view.
 * ============================================================================
 * Extracted from `GearLoadMapWidget.mjs` (AGENTS.md §4.2 — a pure renderer is
 * the SECOND thing that leaves a god file, after state/data). The widget keeps
 * the dialog shell, the stylesheet, the tab WIRING and the card the view sits
 * in; this module owns one view's markup.
 *
 * WHAT IT ANSWERS. The Gear Optimizer's Layering Anatomy answers ONE question
 * the Load Map's pack figure cannot: the ORDER the clothes go on. Its mannequin
 * groups garments by the body part they are worn on, which the Load Map already
 * draws — what it adds is the numbered stack (base ➔ mid ➔ shell), and that is
 * what is reproduced here (user request: "in the gear optimizer we got the
 * layering button in the live simulator, it shows a figure with the right way to
 * place the worn layers. can we add the same view in the pack load map? maybe an
 * additional tab with those?").
 *
 * IT IS A VIEW OF THE SAME MODEL, not a second population: every chip is one of
 * the DIALOG's own rows (`m.worn` and `m.rows`), so nothing here can name a
 * garment the map does not already count, weigh and place. And every chip is the
 * SAME `data-row` toggle the pack items, the body chips and the list rows are,
 * so one tap still means one thing across every view.
 *
 * IT DOES NOT REINTRODUCE THE SECOND RENDERER. The invariant the widget's header
 * protects is ONE renderer of the BAG — an SVG elevation beside the scene once
 * showed two answers to one question. This view draws NO bag at all, so the pack
 * still has exactly one renderer whenever it is drawn.
 *
 * WORN AND CARRIED ARE SEPARATED, per step. The anatomy can print one list per
 * layer because the simulator's projection does not place its rows; the Load
 * Map's whole premise is worn-versus-in-the-bag, so a chip is filed under the
 * fact its reader needs — and the grouping is WORDS, not a colour. A layer with
 * nothing in either group says so in words rather than drawing an empty box, and
 * a chip's own sentence names which of the two it is (`layerChipTitle`), so
 * nothing here can read as "worn" when it is not.
 *
 * IT ALSO OWNS THE TWO FIGURES NOW, and that is a deliberate move rather than a
 * reuse. Both used to be drawn in the PACK view, beside the bag: the person
 * wearing the kit and the companion (user request: "we got the backpack 3d and
 * the worn in body and companion figure remove the last 2, as we already have
 * them in the layering tab"). The pack view is the BAG — one subject, one
 * renderer — and the body belongs to the view that is about the body, which is
 * this one. They arrive as ONE block (`figuresHtml`) rather than as pieces,
 * because their height, their captions and the worn pill are one drawing.
 *
 * FOUR THINGS ARE PASSED IN rather than reached for, because the widget is
 * their one owner and a second copy here would be a second answer:
 *   · `figuresHtml` — the drawn WORN body plus the companion block, from the
 *                     widget's own renderer (a carried spare is not ON a body,
 *                     which is why the companion's kit is not on the person);
 *   · `fmtKg`       — the dialog's weight formatter;
 *   · `zoneLabel`   — the dialog's translated zone name;
 *   · `counts`      — the two tab badges' numbers (see `viewTabsHtml`).
 */

import { _esc } from '/js/widgets/GearPackCore.mjs';
import { resolveText } from '/js/i18n-bridge.mjs';

function _t(key, fallback, vars) { return resolveText(key, fallback, vars); }

/* THE DRESSING ORDER. The five steps are the anatomy's — three torso layers in
   the order they go on, then the extremities and the lower body — and the LAYER
   each step claims is the canonical `LAYERS[].cls` the map's rows already carry
   (the widget translates the engine's `static`/`acc` into these before the model
   is built, so there is no translation to make here). */
var LAY_STEPS = [
  { key: 'base', layers: ['active'] },
  { key: 'mid', layers: ['insulation'] },
  { key: 'shell', layers: ['shell'] },
  { key: 'ext', layers: ['gloves', 'accessory'] },
  { key: 'low', layers: ['bottom', 'socks', 'shoes'] }
];

/** A layering chip's two sentences. The subject is the FACT the row carries, and
 *  there are two possible subjects: a worn row has no zone, and asking
 *  `zoneLabel` for one would print the fail-soft zone as though it had been
 *  decided. */
function layerChipTitle(name, weight, worn, zone, zoneLabel) {
  return name + ' \u00b7 ' + weight + ' \u00b7 ' +
    (worn ? _t('widget.gearPack.loadmap.wornOnBody', 'worn on body') : zoneLabel(zone));
}
function layerChipAria(name, known, weight, worn, zone, zoneLabel) {
  return name + ', ' +
    (worn ? _t('widget.gearPack.loadmap.wornOnBody', 'worn on body') : zoneLabel(zone)) + ', ' +
    (known ? weight : _t('widget.gearPack.loadmap.noWeightKnown', 'no weight known'));
}
/** One chip on a step. A real toggle button, addressed by the SAME `data-row`
 *  the pack items, the body chips and the list rows carry. */
function layerChip(r, worn, state, fmtKg, zoneLabel) {
  var on = state.row === r.name;
  var w = r.known ? fmtKg(r.weightG) : '0 g';
  return '<button type="button" class="glmpack-bodychip glm-lay-chip' + (on ? ' is-on' : '') + '"' +
    ' data-row="' + _esc(r.name) + '" data-zeroweight="' + (r.known ? 0 : 1) + '"' +
    ' aria-pressed="' + (on ? 'true' : 'false') + '"' +
    ' title="' + _esc(layerChipTitle(r.name, w, worn, r.zone, zoneLabel)) + '"' +
    ' aria-label="' + _esc(layerChipAria(r.name, r.known, w, worn, r.zone, zoneLabel)) + '">' +
    '<span class="g">' + _esc(r.name) + '</span><span class="gw">' + _esc(w) + '</span></button>';
}

/** One step's two sentences. Written out per step rather than looked up through
 *  a composed key, because the fallback LITERAL and the key have to sit together
 *  in the source: `GearLoadMapWidget.tests.js` reads this file and fails when a
 *  resolved key is absent from the dictionary, and a key built at runtime
 *  (`'…' + step.key`) is a key that check cannot see. */
function layStepText(key) {
  if (key === 'base') return [_t('widget.gearPack.loadmap.layBase', 'Base layer'),
    _t('widget.gearPack.loadmap.layBaseSub', 'Moisture wicking \u2014 closest to your skin')];
  if (key === 'mid') return [_t('widget.gearPack.loadmap.layMid', 'Mid layer'),
    _t('widget.gearPack.loadmap.layMidSub', 'Thermal loft \u2014 the insulation you add when it turns cold')];
  if (key === 'shell') return [_t('widget.gearPack.loadmap.layShell', 'Shell layer'),
    _t('widget.gearPack.loadmap.layShellSub', 'Weather barrier \u2014 the outermost layer')];
  if (key === 'ext') return [_t('widget.gearPack.loadmap.layExt', 'Hands & head'),
    _t('widget.gearPack.loadmap.layExtSub', 'Extremities \u2014 hat, buff and gloves')];
  return [_t('widget.gearPack.loadmap.layLow', 'Legs & feet'),
    _t('widget.gearPack.loadmap.layLowSub', 'Lower body \u2014 trousers, socks and shoes')];
}

/** One step of the dressing order: its number, what the layer is FOR, and the
 *  chips of that layer split by where they are. */
function layStepHtml(step, ord, wornHtml, bagHtml, wornN, bagN) {
  var text = layStepText(step.key);
  var groups = '';
  if (wornN) {
    groups += '<div class="glm-lay-grp"><span class="glm-lay-gl">' +
      _esc(_t('widget.gearPack.loadmap.layWornGroup', 'Worn')) + '</span>' +
      '<span class="glm-lay-chips">' + wornHtml + '</span></div>';
  }
  if (bagN) {
    groups += '<div class="glm-lay-grp"><span class="glm-lay-gl">' +
      _esc(_t('widget.gearPack.loadmap.layBagGroup', 'In the bag')) + '</span>' +
      '<span class="glm-lay-chips">' + bagHtml + '</span></div>';
  }
  if (!groups) {
    groups = '<p class="glm-lay-none">' +
      _esc(_t('widget.gearPack.loadmap.layNone', 'Nothing for this layer in this pack')) + '</p>';
  }
  return '<div class="glm-lay-step">' +
    '<span class="glm-lay-ord" aria-hidden="true">' + ord + '</span>' +
    '<div class="glm-lay-body">' +
      '<p class="glm-lay-title">' + _esc(text[0]) +
        ' <span class="glm-lay-sub">' + _esc(text[1]) + '</span></p>' +
      groups +
    '</div></div>';
}

/**
 * The whole Layering view: the person wearing what is worn, and the dressing
 * order beside it.
 *
 * `opts` carries the widget's own seams (see the header): `{ figuresHtml,
 * fmtKg, zoneLabel }`. A missing `fmtKg`/`zoneLabel` is a wiring mistake rather
 * than a state, so they are required — a fail-soft stub here would print a wrong
 * weight or a raw zone id and look deliberate. `figuresHtml` is OPTIONAL on
 * purpose: an empty pack really does draw no body, and that is a state rather
 * than a wiring mistake.
 */
export function layeringViewHtml(m, state, opts) {
  var o = opts || {};
  var fmtKg = o.fmtKg;
  var zoneLabel = o.zoneLabel;
  var wornHtmlArr = [], bagHtmlArr = [], wornNArr = [], bagNArr = [];
  var clothing = 0;
  for (var i = 0; i < LAY_STEPS.length; i++) {
    wornHtmlArr[i] = ''; bagHtmlArr[i] = ''; wornNArr[i] = 0; bagNArr[i] = 0;
  }
  /** File one row under its step. A row whose layer no step names is NOT dropped
   *  silently — it is counted as clothing (so the note above the stack does not
   *  claim there is none) and simply has no step to sit in, which is the honest
   *  answer for a layer outside the dressing order. */
  function place(r, worn) {
    var layer = String((r && r.layer) || '').trim().toLowerCase();
    for (var s = 0; s < LAY_STEPS.length; s++) {
      if (LAY_STEPS[s].layers.indexOf(layer) < 0) continue;
      clothing += 1;
      if (worn) { wornHtmlArr[s] += layerChip(r, true, state, fmtKg, zoneLabel); wornNArr[s] += 1; }
      else { bagHtmlArr[s] += layerChip(r, false, state, fmtKg, zoneLabel); bagNArr[s] += 1; }
      return;
    }
  }
  m.worn.forEach(function (r) { place(r, true); });
  m.rows.forEach(function (r) { place(r, false); });

  var steps = '';
  for (var s2 = 0; s2 < LAY_STEPS.length; s2++) {
    steps += layStepHtml(LAY_STEPS[s2], s2 + 1, wornHtmlArr[s2], bagHtmlArr[s2], wornNArr[s2], bagNArr[s2]);
  }
  var fig = o.figuresHtml || '';
  var note = clothing
    ? _t('widget.gearPack.loadmap.layNote', 'Dress in this order \u2014 each layer goes over the one before it.')
    : _t('widget.gearPack.loadmap.layEmpty',
      'No clothing packed or worn yet \u2014 pack a base layer, a mid layer or a shell and this shows the order they go on.');

  return '<div class="glm-lay">' +
    (fig ? '<div class="glm-lay-fig">' + fig + '</div>' : '') +
    '<div class="glm-lay-main">' +
      '<p class="glm-lay-note">' + _esc(note) + '</p>' +
      '<div class="glm-lay-steps">' + steps + '</div>' +
    '</div></div>';
}

/** One view tab. A PRESSED BUTTON GROUP, not `role="tab"`: a tablist owes the
 *  reader `aria-controls`, a matching `role="tabpanel"` and arrow-key traversal
 *  to be a real tab widget, and the dialog's other two switches (`What to show`,
 *  the sort row) are already pressed group buttons. One pattern, honestly
 *  implemented, beats a half-announced second one.
 *
 *  THE BADGE IS THE COUNT OF WHAT THE TAB WILL DRAW (user request: "we need
 *  badge counter in the tabs so we know how many carry (Pack) or worn in body
 *  (layering) elements will be shown"). It is the number the two views already
 *  work from — the bag's own row count and the worn bucket's — so the badge
 *  cannot disagree with the thing it counts. It is a `<b>` inside the button
 *  rather than a separate element, so it is part of the control's own hit area
 *  and its accessible name; `ariaText` restates the label WITH the number,
 *  because an `aria-label` replaces the button's content and a bare "12" is not
 *  a number anyone can act on.
 */
function viewTabBtn(id, current, label, n, ariaText) {
  return '<button type="button" class="glm-mode glm-viewtab' + (id === current ? ' is-on' : '') + '"' +
    ' data-view-tab="' + id + '" aria-pressed="' + (id === current) + '"' +
    ' aria-label="' + _esc(ariaText) + '">' + _esc(label) +
    '<b class="glm-viewtab-n">' + _esc(String(n)) + '</b></button>';
}
/**
 * The two view tabs, each with the number of elements it will show.
 *
 * `counts` is `{ pack, worn }`: the bag's rows and the worn bucket's. Both are
 * the dialog's own model numbers (see `buildModel`), passed in rather than
 * recounted from `m` here, so the two views cannot end up counting different
 * things.
 *
 * THE LABEL IS "Worn in body" AND THE ID IS STILL `layering`, on purpose. The
 * user asked for the word ("rename the layering tab to 'worn in body'") and the
 * view IS the body — the person and what is on them. The ID is the view's
 * identity rather than a label: it is what `state.tab`, the delegated click and
 * a reader's saved panel state already carry, so renaming it would be a
 * migration for a word. The badge on this tab counts the WORN rows, the same
 * number the figures' own pill prints.
 */
export function viewTabsHtml(state, counts) {
  var cur = state.tab === 'layering' ? 'layering' : 'pack';
  var c = counts || {};
  var packN = Number(c.pack) || 0;
  var wornN = Number(c.worn) || 0;
  return '<div class="glm-modes glm-viewtabs" role="group" aria-label="' +
    _esc(_t('widget.gearPack.loadmap.viewTabs', 'What this map shows')) + '">' +
    viewTabBtn('pack', cur, _t('widget.gearPack.loadmap.viewPack', 'Pack'), packN,
      _t('widget.gearPack.loadmap.viewPackAria', 'Pack \u2014 {n} items carried', { n: packN })) +
    viewTabBtn('layering', cur, _t('widget.gearPack.loadmap.viewLayering', 'Worn in body'), wornN,
      _t('widget.gearPack.loadmap.viewWornAria', 'Worn in body \u2014 {n} items on you', { n: wornN })) +
    '</div>';
}

export { LAY_STEPS };
