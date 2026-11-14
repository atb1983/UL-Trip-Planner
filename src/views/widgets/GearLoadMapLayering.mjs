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
 *  minus the hands slot: gloves read as part of the torso card here. */
var ANA_REGION = {
  head: 'head', accessory: 'torso', acc: 'torso', hat: 'head',
  active: 'torso', base: 'torso', insulation: 'torso', mid: 'torso',
  shell: 'torso', outer: 'torso', gloves: 'torso',
  bottom: 'legs', legs: 'legs', trousers: 'legs',
  socks: 'feet', shoes: 'feet', feet: 'feet',
  dog: 'companion', 'dog-sleep': 'companion'
};
function zoneForRow(row) {
  var k = String((row && row.layer) || '').trim().toLowerCase();
  return ANA_REGION[k] || '';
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
  var w = r.known ? fmtKg(r.weightG) : '\u2014';
  var where = worn ? _t('widget.gearPack.loadmap.wornOnBody', 'worn on body') : place;
  return '<button type="button" class="glmpack-bodychip glm-ana-chip' + (on ? ' is-on' : '') + '"'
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

/** Worn and bag rows inside one card, each under its own label so the two
 *  populations never blur into one weight. */
function groupHtml(wornRows, bagRows, state, fmtKg, place, region) {
  var out = '';
  if (wornRows.length) {
    out += '<div class="glm-ana-grp"><span class="glm-ana-grp-label">'
      + _esc(_t('widget.gearPack.loadmap.layWornGroup', 'Worn')) + '</span>'
      + '<span class="glm-ana-zone-items">'
      + chipListHtml(wornRows, true, state, fmtKg, place, region)
      + '</span></div>';
  }
  if (bagRows.length) {
    out += '<div class="glm-ana-grp"><span class="glm-ana-grp-label">'
      + _esc(_t('widget.gearPack.loadmap.layBagGroup', 'In the bag')) + '</span>'
      + '<span class="glm-ana-zone-items">'
      + chipListHtml(bagRows, false, state, fmtKg, place, region)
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
  if (!wornRows.length && !bagRows.length) return '';
  var title = zone.title();
  var weightTitle = _t('widget.gearPack.loadmap.zoneWeight', 'Zone weight');
  return '<div class="glm-ana-zone glm-ana-zone--' + zone.id + '">'
    + '<span class="glm-ana-zone-title">' + _esc(title) + '</span>'
    + groupHtml(wornRows, bagRows, state, fmtKg, title, zone.id)
    + '<span class="glm-ana-zone-wt" title="' + _esc(weightTitle) + '">'
    + _esc(fmtKg(sumWeight(wornRows.concat(bagRows)))) + '</span></div>';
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
  var body = (wornRows.length || bagRows.length)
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
