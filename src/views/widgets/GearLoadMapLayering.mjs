/** Worn-in-body view — anatomy layout.
 *
 *  This view answers the two questions the pack view cannot: WHAT is on the
 *  body, and IN WHAT ORDER it goes on. It deliberately mirrors the Gear
 *  Optimizer's anatomy modal (user request: "lets replace with the former"):
 *  body-zone cards for head / torso / legs / feet on the left, the thermal
 *  base → insulation → shell stack on the right.
 *
 *  Two contracts are inherited and must not drift:
 *  - Worn vs in the bag stays visible. The zone cards split chips under the
 *    "Worn" / "In the bag" group labels; the stack does the same. A worn chip
 *    is never counted as carried weight.
 *  - Companion gear is a first-class card, gated exactly like the old figure:
 *    `m.hasPet === true` AND rows whose layer is `dog` / `dog-sleep`.
 *
 *  Chips remain real toggle buttons (`data-row`, `data-zeroweight`,
 *  `aria-pressed`) handled by the widget's one delegated click listener; the
 *  thermal stack repeats a torso chip on purpose, and selection state is
 *  re-asserted on every `[data-row]`.
 */
import { _esc } from '/js/widgets/GearPackCore.mjs';
import { resolveText } from '/js/i18n-bridge.mjs';

function _t(key, fallback, vars) { return resolveText(key, fallback, vars); }

/** Body region for a row, from its layer — the same bucket the old figure used,
 *  minus the hands slot: gloves read as part of the torso card here.
 *
 *  An ACCESSORY sits on the HEAD card, not the torso (user request: match the
 *  anatomy modal, where the buff / beanie chip is called out under "Head &
 *  Neck"). The `hands` slot stays folded into the torso, because the gloves
 *  finish the torso's layering chain rather than forming a body part of their
 *  own on this view. */
var ANA_REGION = {
  head: 'head', accessory: 'head', acc: 'head', hat: 'head', beanie: 'head', cap: 'head',
  active: 'torso', base: 'torso', insulation: 'torso', mid: 'torso', static: 'torso',
  shell: 'torso', outer: 'torso', gloves: 'torso',
  bottom: 'legs', legs: 'legs', trousers: 'legs',
  socks: 'feet', shoes: 'feet', feet: 'feet',
  dog: 'companion', 'dog-sleep': 'companion'
};
function zoneForRow(row) {
  var k = String((row && row.layer) || '').trim().toLowerCase();
  return ANA_REGION[k] || '';
}

/** The LAYER ROLE a chip wears, which is what tints it.
 *
 *  The anatomy modal colour-codes every chip by the job it does — base teal,
 *  mid amber, shell cyan, gloves magenta, accessory violet, bottoms blue, feet
 *  green — so a zone reads as a stack instead of a list (user request: match
 *  that modal; "we are missing … tint colors"). One map from the row's layer
 *  to that role, so the zone chip and the thermal stack below it cannot give
 *  one item two colours. */
var ANA_ROLE = {
  active: 'base', base: 'base',
  insulation: 'mid', mid: 'mid', static: 'mid',
  shell: 'shell', outer: 'shell',
  gloves: 'gloves',
  accessory: 'acc', acc: 'acc', head: 'acc', hat: 'acc', beanie: 'acc', cap: 'acc',
  bottom: 'bottom', legs: 'bottom', trousers: 'bottom',
  socks: 'feet', shoes: 'feet', feet: 'feet'
};
function roleForRow(row) {
  var k = String((row && row.layer) || '').trim().toLowerCase();
  return ANA_ROLE[k] || '';
}

/** The order a person actually dresses in: base, then loft, then the shell,
 *  with the gloves pulled on last. Used only by the torso card, where more than
 *  one role can be present at once. */
var TORSO_ORDER = { base: 0, mid: 1, shell: 2, gloves: 3 };
function torsoRank(row) {
  var role = roleForRow(row);
  return Object.prototype.hasOwnProperty.call(TORSO_ORDER, role) ? TORSO_ORDER[role] : 4;
}
function companionRowsFor(m) {
  if (!m || m.hasPet !== true) return [];
  return (m.rows || []).filter(function (r) { return zoneForRow(r) === 'companion'; });
}

/* One chip's two sentences, built OUTSIDE the attribute: a concatenation inline
 *  in `aria-label` is flagged by audit:attr-escaping even when wrapped in
 *  `_esc`, and a named helper is also the one place the wording lives. */
function anaChipTitle(name, weight, where) {
  return name + ' \u00b7 ' + weight + ' \u00b7 ' + where;
}
function anaChipAria(name, where, weight) {
  return name + ', ' + where + ', ' + weight;
}

function anaChip(r, worn, state, fmtKg, place, region) {
  var on = !!(state && state.row === r.name);
  var role = roleForRow(r);
  var w = r.known ? fmtKg(r.weightG) : '\u2014';
  var where = worn ? _t('widget.gearPack.loadmap.wornOnBody', 'worn on body') : place;
  return '<button type="button" class="glmpack-bodychip glm-ana-chip'
    + (role ? ' glm-ana-chip--' + role : '') + (on ? ' is-on' : '') + '"'
    + ' data-row="' + _esc(r.name) + '"'
    + ' data-zeroweight="' + (r.known ? '0' : '1') + '"'
    + ' data-body="' + _esc(region) + '"'
    + ' data-worn="' + (worn ? '1' : '0') + '"'
    + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
    + ' title="' + _esc(anaChipTitle(r.name, w, where)) + '"'
    + ' aria-label="' + _esc(anaChipAria(r.name, where, w)) + '">'
    + '<span class="g">' + _esc(r.name) + '</span>'
    + '<span class="gw">' + _esc(w) + '</span></button>';
}

function chipListHtml(list, worn, state, fmtKg, place, region) {
  return list.map(function (r) {
    return anaChip(r, worn, state, fmtKg, place, region);
  }).join('');
}

/** The torso's chips in DRESSING order, with the layer boundaries drawn: base
 *  ➔ mid ➔ shell, then · before the gloves. Same chain the anatomy modal and
 *  the thermal stack state in words, so "how the clothing is positioned on the
 *  body" is visible in the zone card and not only inferred from the list beside
 *  it (user request). */
function chipListDressedHtml(list, worn, state, fmtKg, place, region) {
  var sorted = list.slice().sort(function (a, b) { return torsoRank(a) - torsoRank(b); });
  var out = '';
  for (var i = 0; i < sorted.length; i++) {
    var role = roleForRow(sorted[i]);
    if (i > 0 && role !== roleForRow(sorted[i - 1])) {
      var isGloves = role === 'gloves';
      out += '<span class="' + (isGloves ? 'glm-ana-dot' : 'glm-ana-sep') + '" aria-hidden="true">'
        + (isGloves ? '\u00b7' : '\u2794') + '</span>';
    }
    out += anaChip(sorted[i], worn, state, fmtKg, place, region);
  }
  return out;
}

/** Worn rows inside one card. The Worn-in-body view only shows what is on the
 *  body/companion, not packed-in-bag duplicates. */
function groupHtml(wornRows, _bagRows, state, fmtKg, place, region, dressed) {
  var out = '';
  if (wornRows.length) {
    out += '<div class="glm-ana-grp"><span class="glm-ana-grp-label">'
      + _esc(_t('widget.gearPack.loadmap.layWornGroup', 'Worn')) + '</span>'
      + '<span class="glm-ana-zone-items">'
      + (dressed
        ? chipListDressedHtml(wornRows, true, state, fmtKg, place, region)
        : chipListHtml(wornRows, true, state, fmtKg, place, region))
      + '</span></div>';
  }
  return out;
}

function sumWeight(rows) {
  var total = 0;
  rows.forEach(function (r) { total += r.weightG || 0; });
  return total;
}

var ZONES = [
  { id: 'head', title: function () { return _t('widget.gearPack.loadmap.zoneHead', 'Head & Neck'); } },
  { id: 'torso', title: function () { return _t('widget.gearPack.loadmap.zoneTorso', 'Torso & Core'); } },
  { id: 'legs', title: function () { return _t('widget.gearPack.loadmap.zoneLegs', 'Lower Body'); } },
  { id: 'feet', title: function () { return _t('widget.gearPack.loadmap.zoneFeet', 'Feet & Trail'); } }
];

function zoneCardHtml(zone, worn, rows, state, fmtKg) {
  var wornRows = worn.filter(function (r) { return zoneForRow(r) === zone.id; });
  var bagRows = rows.filter(function (r) { return zoneForRow(r) === zone.id; });
  if (!wornRows.length) return '';
  var title = zone.title();
  var weightTitle = _t('widget.gearPack.loadmap.zoneWeight', 'Zone weight');
  return '<div class="glm-ana-zone glm-ana-zone--' + zone.id + '">'
    + '<span class="glm-ana-zone-title">' + _esc(title) + '</span>'
    // The torso is the ONE card that can hold all three thermal layers plus
    // gloves, so it is the one card that draws the dressing chain.
    + groupHtml(wornRows, bagRows, state, fmtKg, title, zone.id, zone.id === 'torso')
    + '<span class="glm-ana-zone-wt" title="' + _esc(weightTitle) + '">'
    + _esc(fmtKg(sumWeight(wornRows))) + '</span></div>';
}

var STACK_ROWS = [
  {
    layer: 'active', cls: 'base',
    titleKey: 'widget.gearPack.loadmap.layBase', titleFallback: 'Base layer',
    roleKey: 'panel.gearOptimizer.moistureWicking', roleFallback: 'Moisture Wicking'
  },
  {
    layer: 'insulation', cls: 'mid',
    titleKey: 'widget.gearPack.loadmap.layMid', titleFallback: 'Mid layer',
    roleKey: 'panel.gearOptimizer.thermalLoft', roleFallback: 'Thermal Loft'
  },
  {
    layer: 'shell', cls: 'shell',
    titleKey: 'widget.gearPack.loadmap.layShell', titleFallback: 'Shell layer',
    roleKey: 'panel.gearOptimizer.weatherBarrier', roleFallback: 'Weather Barrier'
  }
];

function stackRowHtml(n, meta, worn, rows, state, fmtKg) {
  var wornRows = worn.filter(function (r) { return r.layer === meta.layer; });
  var bagRows = rows.filter(function (r) { return r.layer === meta.layer; });
  var title = _t(meta.titleKey, meta.titleFallback);
  var role = _t(meta.roleKey, meta.roleFallback);
  var body = wornRows.length
    ? groupHtml(wornRows, bagRows, state, fmtKg, _t('widget.gearPack.loadmap.layBagGroup', 'In the bag'), 'torso')
    : '<p class="glm-ana-empty">' + _esc(_t('widget.gearPack.loadmap.layNone', 'Nothing from this pack in this layer.')) + '</p>';
  return '<div class="glm-ana-layer-row glm-ana-layer-row--' + meta.cls + '">'
    + '<span class="glm-ana-ord" aria-hidden="true">' + n + '</span>'
    + '<div class="glm-ana-layer-text">'
    + '<span class="glm-ana-layer-head">'
    + '<span class="glm-ana-layer-title">' + _esc(title) + '</span>'
    + '<span class="glm-ana-role">' + _esc(role) + '</span>'
    + '</span>'
    + body
    + '</div></div>';
}

function companionCardHtml(m, state, fmtKg) {
  var rows = companionRowsFor(m);
  if (!rows.length) return '';
  var title = _t('widget.gearPack.loadmap.companionFig', 'Companion');
  var note = _t('widget.gearPack.loadmap.companionNote', 'gear for your dog \u2014 packed in the bag');
  var weightTitle = _t('widget.gearPack.loadmap.zoneWeight', 'Zone weight');
  return '<div class="glm-ana-zone glm-ana-zone--companion">'
    + '<span class="glm-ana-zone-title">' + _esc(title) + '</span>'
    + '<span class="glm-ana-zone-note">' + _esc(note) + '</span>'
    + '<span class="glm-ana-zone-items">'
    + chipListHtml(rows, false, state, fmtKg, note, 'companion')
    + '</span>'
    + '<span class="glm-ana-zone-wt" title="' + _esc(weightTitle) + '">'
    + _esc(fmtKg(sumWeight(rows))) + '</span></div>';
}

export function layeringViewHtml(m, state, opts) {
  var o = opts || {};
  var fmtKg = o.fmtKg;
  var worn = (m && m.worn) || [];
  var rows = (m && m.rows) || [];
  var companion = companionRowsFor(m);
  var hasClothing = worn.some(zoneForRow) || rows.some(zoneForRow);
  var zones = ZONES.map(function (z) {
    return zoneCardHtml(z, worn, rows, state, fmtKg);
  }).join('');
  var hasLeft = !!(worn.length || companion.length);
  var left = hasLeft
    ? '<div class="glm-lay-fig glm-ana-fig"><div class="glm-ana-zones">' + zones + '</div>'
      + companionCardHtml(m, state, fmtKg) + '</div>'
    : '';
  var note = hasClothing
    ? _t('widget.gearPack.loadmap.layNote', 'Dress in this order \u2014 each layer goes over the one before it.')
    : _t('widget.gearPack.loadmap.layEmpty',
      'No clothing packed or worn yet \u2014 pack a base layer, a mid layer or a shell and this shows the order they go on.');
  var stack = hasClothing
    ? '<div class="glm-ana-stack">' + STACK_ROWS.map(function (meta, i) {
      return stackRowHtml(i + 1, meta, worn, rows, state, fmtKg);
    }).join('') + '</div>'
    : '';
  return '<div class="glm-lay glm-lay--ana' + (hasLeft ? '' : ' glm-lay--stack-only') + '">'
    + left
    + '<div class="glm-lay-main"><p class="glm-lay-note">' + _esc(note) + '</p>'
    + stack + '</div></div>';
}

function viewTabBtn(id, current, label, n, ariaText) {
  return '<button type="button" class="glm-mode glm-viewtab' + (id === current ? ' is-on' : '') + '"' +
    ' data-view-tab="' + id + '" aria-pressed="' + (id === current) + '"' +
    ' aria-label="' + _esc(ariaText) + '">' + _esc(label) +
    '<b class="glm-viewtab-n">' + _esc(String(n)) + '</b></button>';
}

/** The two view tabs, each with the badge the view already counts. */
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
