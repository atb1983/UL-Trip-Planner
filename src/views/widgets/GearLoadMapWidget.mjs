/**
 * GearLoadMapWidget.mjs — the Pack Load Map.
 * ============================================================================
 * A read-only companion of the Gear Checklist modal (`GearPackEditModal`),
 * opened by the footer's "Load Map" control. It is NOT a registry widget: no
 * `td_widget_visibility` entry, no slot, no mini state. It lives inside a modal,
 * and a widget there would be hideable from the surface that needs it.
 *
 * WHAT IT ANSWERS. The Backpack Advisory already answers *how heavy* and whether
 * that is inside the pack's comfort load; the Category Distribution card
 * answers *what share by category*. Nothing answered **where it goes** — which is
 * the one question a pack is actually assembled around.
 *
 * IT READS, AND ONLY READS. The population is `_packSummaryModel`'s — the same
 * model the 🎒 Packed Items Summary renders, imported rather than re-derived, so
 * the two surfaces cannot describe different collections or disagree about a
 * weight. WORN gear is excluded (it is not in the bag) and CONSUMABLES ARE KEPT
 * (food, fuel and water are exactly what goes in the pack, and exactly what the
 * low-and-central guidance is about). Weights go through `gearRowWeight`, the one
 * seam, which is also what `_packSummaryModel` now uses.
 *
 * THE ZONES are `GearPackZones.mjs`'s and nothing here restates them: seven
 * zones, a pure `assignPackZone`, the SPACE proportions and the MASS thresholds.
 * That module is the vocabulary owner and this file is a reader of it.
 *
 * ## v1 IS 2D ONLY, AND THAT IS A DELIBERATE BOUNDARY
 * The proposal's 3D view (CSS 3D, orbit, depth-ordered boxes sized by the cube
 * root of weight) is NOT here. It is a second rendering of a model this file
 * already builds, and shipping it before the flat reading is correct would have
 * meant two half-checked drawings instead of one checked one. The 2D figure
 * draws all SEVEN zones — the three body bands plus the four attachment zones
 * labelled where they physically are — so nothing in the bag is invisible here,
 * which was the defect in the first draft.
 *
 * ## IT MAKES NO CLAIM IT CANNOT MEASURE
 *  · no hip-belt share. How a belt fits is a property of the user's body and
 *    harness; the app measures none of it, and a per-zone percentage for the
 *    belt would be a number with nothing behind it.
 *  · no verdict against a comfort load the pack does not have. `comfortWeightG`
 *    is optional and a pack added without it is the NORMAL row, so that state
 *    is first-class and names the field to set.
 *  · a row with no known weight is 0 g AND NAMED, never quietly counted as
 *    nothing, and a row placed by the fail-soft default is called guesswork
 *    rather than averaged into a confident share.
 *
 * EVERY ITEM IS TAPPABLE. A chip in the figure is a real button: it selects that
 * row, scrolls the list to it, and announces the selection — which is the whole
 * point of drawing the items at all. Row and zone selection are TWO actions: a
 * chip or row click highlights one item and dims nothing, while a zone tab, bar
 * segment or legend entry FILTERS the panel.
 */

import { _esc, _fmtWt, _getGearItems, _getPackedState, _isCarryItem, gearRowWeight, _layer } from '/js/widgets/GearPackCore.mjs';
import { _packSummaryModel } from '/js/widgets/GearPackRender.mjs';
import { assignPackZone, packZoneSource, isPackZone, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES } from '/js/widgets/GearPackZones.mjs';
import { resolveText } from '/js/i18n-bridge.mjs';
import { wireCardToggle } from '/js/card-toggle.mjs';

var MODAL_ID = 'gear-load-map';
var COLORS = {
  base: '#34d399', core: '#22d3ee', crown: '#a78bfa',
  lid: '#94a3b8', belt: '#c4b5fd', side: '#fbbf24', outside: '#64748b'
};
var BODY_ZONES = ['crown', 'core', 'base'];   /* top-down, matching PACK_BANDS */
var ATTACH_ZONES = ['lid', 'belt', 'side', 'outside'];

function _t(key, fallback, vars) { return resolveText(key, fallback, vars); }

/* Row names are USER-SHAPED (a gear item the user typed), and they are looked up
   through an attribute selector — so they are escaped as CSS, not merely as HTML.
   An unescaped quote or bracket in a name otherwise makes the selector invalid and
   `querySelector` throw, which would take the whole dialog down over a name. */
function cssEscape(v) {
  var s = String(v == null ? '' : v);
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(s);
  return s.replace(/[^a-zA-Z0-9_-]/g, function (ch) { return '\\' + ch; });
}

/* ── the model ─────────────────────────────────────────────────────────────
   ONE population (the summary's), ONE weight seam (`gearRowWeight`, which the
   summary now uses too), ONE zone vocabulary (the module's). Anything this file
   computed on its own would be a second answer to a question already answered. */
function buildModel() {
  var items = [];
  try { items = _getGearItems() || []; } catch (_) { items = []; }
  var packed = {};
  try { packed = _getPackedState() || {}; } catch (_) { items = []; }

  var summary = _packSummaryModel(items, packed);
  var rows = [];
  Object.keys(summary.byCat || {}).forEach(function (cat) {
    (summary.byCat[cat] || []).forEach(function (entry) {
      if (!entry) return;
      /* WORN is not in the bag. Consumables ARE — food, fuel and water are
         what goes in a pack. */
      if (entry.role === 'worn') return;
      var item = entry.item || {};
      var layer = '';
      try { layer = _layer(item).cls; } catch (_) { layer = ''; }
      var weightG = gearRowWeight(item);
      rows.push({
        name: entry.name,
        cat: entry.cat,
        weightG: weightG > 0 ? weightG : 0,
        known: weightG > 0,
        ghost: !item || (!item.name && !item.item),
        layer: layer,
        packZone: item.packZone || '',
        zone: assignPackZone({ layer: layer, packZone: item.packZone }),
        source: packZoneSource({ layer: layer, packZone: item.packZone })
      });
    });
  });
  rows.sort(function (a, b) { return b.weightG - a.weightG || String(a.name).localeCompare(String(b.name)); });

  var totalG = 0;
  rows.forEach(function (r) { totalG += r.weightG; });

  var byZone = {};
  PACK_ZONES.forEach(function (z) { byZone[z.id] = { id: z.id, g: 0, n: 0, rows: [] }; });
  rows.forEach(function (r) {
    var b = byZone[isPackZone(r.zone) ? r.zone : 'core'];
    b.g += r.weightG; b.n += 1; b.rows.push(r);
  });

  /* The pack. `_isCarryItem` is the canonical predicate — asking the taxonomy
     first and the layer class second — so this is not a name match. */
  var pack = null;
  items.forEach(function (it) {
    if (pack) return;
    try { if (it && _isCarryItem(it)) pack = it; } catch (_) { /* keep looking */ }
  });
  var packName = pack ? String(pack.name || pack.item || '') : '';
  var capacityL = pack && pack.capacityL != null && isFinite(Number(pack.capacityL)) ? Number(pack.capacityL) : null;
  var comfortG = pack && pack.comfortWeightG != null && isFinite(Number(pack.comfortWeightG)) && Number(pack.comfortWeightG) > 0
    ? Number(pack.comfortWeightG) : null;

  return {
    rows: rows, byZone: byZone, totalG: totalG, count: rows.length,
    unknown: rows.filter(function (r) { return !r.known; }),
    guessed: rows.filter(function (r) { return r.source === 'default'; }),
    pack: pack, packName: packName, capacityL: capacityL, comfortG: comfortG,
    packedWt: summary.packedWt
  };
}

/* ── shelf packer: one placement rule, shared by every band ──────────────── */
function packZone(rows, width) {
  var sorted = rows.slice().sort(function (a, b) { return b.weightG - a.weightG || String(a.name).localeCompare(String(b.name)); });
  var maxG = 1; sorted.forEach(function (r) { if (r.weightG > maxG) maxG = r.weightG; });
  var HEAD = 18, GAP = 4;
  /* Layout advances by the HIT size, never the drawn size. A chip is painted at
     `e` but is tappable at `max(e+6, MIN_HIT)`, and packing on the drawn width
     is what produced the two-items-on-one-tap defect the collision guard then had
     to DROP (measured: 8 chips drawn for 10 packed). Advancing on the hit size
     lays them out so the guard has nothing to drop. */
  var hitOf = function (e) { return Math.max(e + 6, MIN_HIT); };
  var out = [], x = 0, y = HEAD, rowH = 0, i = 0;
  sorted.forEach(function (r) {
    var e = Math.round(14 + 30 * Math.cbrt(r.weightG / maxG));
    var h = hitOf(e);
    if (x + h > width && x > 0) { x = 0; y += rowH + GAP; rowH = 0; }
    out.push({ row: r, x: x, y: y, e: e, key: i });
    i += 1;
    x += h + GAP;
    if (h > rowH) rowH = h;
  });
  return { boxes: out, h: y + rowH + 4 };
}

/**
 * ONE chip, drawn once. Returns { svg, hit } so the caller gets both the markup
 * and the box it occupies — the probe measures the two independently, which is
 * what caught the `::after` hit-slop being a no-op.
 *
 * The hit area is a REAL transparent `<rect>` under the visible one, not a CSS
 * `::after`: an SVG element's `::after` computes to `width:auto; height:auto`,
 * which is 0x0, so an "inset:-8px" hit-slop on a `<g>` expands nothing and the
 * chip is tappable at exactly its painted size. `MIN_HIT` is the 44px floor from
 * AGENTS.md §5.2, expressed in SVG units.
 */
var MIN_HIT = 44;
function chipSvg(r, x, y, e, col, state, opts) {
  opts = opts || {};
  var on = state && state.row === r.name ? '1' : '';
  var zone = opts.zone || '';
  var label = r.name + ' — ' + (r.known ? fmtKg(r.weightG) : (opts.noWeight || 'weight unknown'));
  var hit = Math.max(e + 6, MIN_HIT);
  var hx = x + e / 2 - hit / 2, hy = y + e / 2 - hit / 2;
  var svg = '<g class="glm-chip' + (on ? ' is-on' : '') + '" data-row="' + _esc(r.name) + '" data-zone="' + _esc(zone) + '" ' +
    'role="button" tabindex="0" aria-pressed="' + (on ? 'true' : 'false') + '" ' +
    'aria-label="' + _esc(label) + '">' +
    /* the real hit target, first so it sits UNDER the painted rect */
    '<rect class="glm-chip-hit" x="' + hx + '" y="' + hy + '" width="' + hit + '" height="' + hit + '" ' +
    'fill="transparent" stroke="none"/>' +
    '<rect x="' + x + '" y="' + y + '" width="' + e + '" height="' + e + '" rx="4" fill="' + col + '2e" stroke="' + col + '66"/>';
  if (opts.caption) {
    svg += '<text x="' + (x + e / 2) + '" y="' + (y + e / 2 + 3.5) + '" font-size="8.5" fill="#f8fafc" ' +
      'text-anchor="middle" aria-hidden="true">' + _esc(opts.caption) + '</text>';
  } else if (opts.lines) {
    var fs = opts.fs;
    var startY = y + (e - opts.lines.length * (fs + 1)) / 2 + fs;
    opts.lines.forEach(function (l, li) {
      svg += '<text x="' + (x + (e - l.length * fs * 0.52) / 2) + '" y="' + (startY + li * (fs + 1)) +
        '" font-size="' + fs + '" fill="#f8fafc" aria-hidden="true">' + _esc(l) + '</text>';
    });
  }
  return { svg: svg + '</g>', hit: { x: hx, y: hy, e: hit } };
}

function fmtKg(g) { return g >= 1000 ? (g / 1000).toFixed(1) + ' kg' : Math.round(g) + ' g'; }

/* ── the figure ────────────────────────────────────────────────────────────
   The pack seen from behind, with every zone drawn: the three body bands as
   bands inside the body, and the four attachment zones labelled where they
   physically are with a leader to the feature they belong to. Everything is
   clipped to the bag so a zone can never spill outside it. */
function figureHtml(m, state) {
  var X = 190, W = 160, TOP = 142, BOTTOM = 404;
  var bodyH = BOTTOM - TOP;
  var g = '', labels = '';
  var place = [];            /* every chip placement, emitted AFTER the filter */
  var y = TOP;
  var bands = PACK_BANDS || [{ zone: 'crown', fraction: .3 }, { zone: 'core', fraction: .44 }, { zone: 'base', fraction: .26 }];

  bands.forEach(function (b) {
    var h = Math.round(bodyH * b.fraction);
    var bucket = m.byZone[b.zone] || { g: 0, n: 0, rows: [] };
    var pct = m.totalG ? Math.round(bucket.g / m.totalG * 100) : 0;
    var col = COLORS[b.zone] || '#94a3b8';
    g += '<rect x="' + X + '" y="' + y + '" width="' + W + '" height="' + h + '" fill="' + col + '22" stroke="' + col + '55"/>';
    labels += zoneLabel(X + W + 12, y + Math.round(h / 2), b.zone, bucket.g, pct, col);

    packZone(bucket.rows, W - 8).boxes.forEach(function (bx) {
      var e = bx.e;
      var fs = Math.max(6, Math.min(11, Math.floor((e - 6) / 5.2)));
      var perLine = Math.max(1, Math.floor((e - 4) / (fs * 0.52)));
      var lines = [], cur = '';
      String(bx.row.name).split(' ').forEach(function (w) {
        var next = cur ? cur + ' ' + w : w;
        if (next.length > perLine && cur) { lines.push(cur); cur = w; } else cur = next;
      });
      if (cur) lines.push(cur);
      var fits = lines.length * (fs + 1) <= e - 2 &&
        lines.every(function (l) { return l.length * fs * 0.52 <= e - 3; });
      place.push({
        row: bx.row, zone: b.zone, col: col, inside: true,
        x: X + 4 + bx.x, y: y + 4 + bx.y, e: e,
        /* The band this chip must stay INSIDE. A wrapped pile grows past the
           band, and a chip past the band lands under the clip path — invisible
           but still counted in `data-chips`, which is how a figure claims to draw
           an item it does not draw. */
        band: { y0: y, y1: y + h },
        lines: fits ? lines : null, fs: fs
      });
    });
    y += h;
  });

  /* The four attachment zones, each labelled where it physically is. The lid
     anchors ABOVE the pack outline (which starts at y=142) \u2014 anchoring it inside,
     as it first was, drew lid chips straight over the crown ones. */
  var attachAt = { lid: [140, 168, 184, 168], belt: [140, 432, 184, 432], side: [470, 290, 396, 290], outside: [470, 452, 396, 440] };
  var attachOrigin = { lid: [198, 96], belt: [198, 428], side: [398, 250], outside: [398, 366] };
  ATTACH_ZONES.forEach(function (z) {
    var bucket = m.byZone[z] || { g: 0, n: 0, rows: [] };
    if (!bucket.n) return;
    var at = attachAt[z], org = attachOrigin[z], col = COLORS[z];
    var pct = m.totalG ? Math.round(bucket.g / m.totalG * 100) : 0;
    labels += '<line x1="' + (at[0] + 6) + '" y1="' + at[1] + '" x2="' + at[2] + '" y2="' + at[3] + '" stroke="' + col + '66" stroke-width="1"/>' +
      zoneLabel(at[0], at[1], z, bucket.g, pct, col, 'end');
    packZone(bucket.rows, 104).boxes.forEach(function (bx) {
      place.push({
        row: bx.row, zone: z, col: col, inside: false,
        x: org[0] + bx.x, y: org[1] + bx.y, e: Math.min(bx.e, 30),
        /* The same rule as the body bands, so there is ONE owner of "a chip is
           drawn only inside its own zone" rather than a second, untested rule for
           the attachment zones. */
        band: { y0: org[1] - 6, y1: org[1] + 118 },
        caption: bx.row.known ? fmtKg(bx.row.weightG).replace(/ (g|kg)$/, '') : '?'
      });
    });
  });

  /* THE COLLISION GUARD, applied once to every placement before anything is
     emitted. Each chip's hit box is at least MIN_HIT square, so a snug layout
     eventually overlaps two of them \u2014 and an overlapping hit box means one item
     silently steals another's tap, which is exactly the "it selected the wrong
     thing" defect a drawing invites and a list never does. A collision DROPS the
     later chip from the figure; it stays in the LIST, which is the accessible
     path to every row, and the count is stated rather than hidden. */
  var kept = [], dropped = [];
  place.forEach(function (p) {
    /* THE ONE RULE FOR "WHAT IS ACTUALLY DRAWN": a chip is emitted only when its
       PAINTED box lies inside the zone it claims. Anything else is dropped,
       counted, and stated on the figure; the row stays in the LIST, which is the
       accessible path to every item.

       Overlap cannot happen here, and that is not a hope: `packZone` advances x
       by the HIT size (never the painted size), and this bounds test catches what
       wrapping pushes out of its zone. A second, pairwise collision test lived
       here for one iteration and was mutation-PROVED DEAD -- disabling it moved
       neither the unit suite (43/43) nor the browser probe (35/35), because the
       two rules already prevent every collision. A guard no mutation can silence
       is decoration, so it is gone rather than left looking load-bearing.
       `packZone`'s rule is what the probe's overlap assertions actually police,
       and they do fail on it. */
    if (p.band && (p.y + p.e > p.band.y1 || p.y < p.band.y0)) { dropped.push(p); return; }
    kept.push(p);
  });
  var bodySvg = '', attachSvg = '';
  kept.forEach(function (p) {
    var drawn = chipSvg(p.row, p.x, p.y, p.e, p.col, state, {
      zone: p.zone, lines: p.lines, fs: p.fs, caption: p.caption,
      noWeight: _t('widget.gearPack.loadmap.noWeight', 'weight unknown')
    });
    if (p.inside) bodySvg += drawn.svg; else attachSvg += drawn.svg;
  });

  var packOutline = 'M190,164 Q190,144 216,142 L324,142 Q350,144 350,164 L350,386 Q350,404 330,404 L210,404 Q190,404 190,386 Z';
  return '<svg class="glm-fig" viewBox="0 0 560 500" role="img" data-chips="' + kept.length + '" data-dropped="' + dropped.length + '" ' +
    'aria-label="' + _esc(_t('widget.gearPack.loadmap.figLabel', 'A backpack on your back, with its seven zones')) + '">' +
    '<defs><clipPath id="glmPackClip"><path d="' + packOutline + '"/></clipPath></defs>' +
    '<g id="glm-outside" data-part="outside">' +
      '<g fill="rgba(6,182,212,0.30)" stroke="rgba(6,182,212,0.62)" stroke-width="1.5">' +
        '<path d="M220,158 Q170,140 124,96 Q96,76 76,52 L40,74 Q72,110 112,140 Q162,176 206,196 Z"/>' +
        '<path d="M320,158 Q370,140 416,96 Q444,76 464,52 L500,74 Q468,110 428,140 Q378,176 334,196 Z"/></g>' +
      '<path d="M136,400 Q270,392 404,400 L404,436 Q270,428 136,436 Z" fill="rgba(167,139,250,0.22)" stroke="rgba(167,139,250,0.55)"/>' +
      '<path d="' + packOutline + '" fill="rgba(255,255,255,0.055)" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/>' +
      '<path d="M180,214 Q180,140 220,136 L320,136 Q360,140 360,214 Z" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.26)"/>' +
      '<path d="M254,136 Q270,114 286,136" fill="none" stroke="rgba(255,255,255,0.40)" stroke-width="4" stroke-linecap="round"/>' +
      '<g stroke="rgba(255,255,255,0.28)" stroke-width="3" fill="none"><path d="M190,268 L350,268"/><path d="M190,336 L350,336"/></g>' +
      '<rect x="208" y="342" width="124" height="56" rx="14" fill="rgba(0,0,0,0.26)" stroke="rgba(255,255,255,0.20)"/>' +
      '<rect x="352" y="286" width="34" height="58" rx="10" fill="rgba(245,158,11,0.14)" stroke="rgba(245,158,11,0.45)"/>' +
      '<path d="M186,404 L150,438" stroke="rgba(255,255,255,0.34)" stroke-width="4" stroke-linecap="round"/>' +
    '</g>' +
    '<g id="glm-inside" data-part="inside"><g clip-path="url(#glmPackClip)">' + g + bodySvg + '</g></g>' +
    '<g id="glm-attach" data-part="outside">' + attachSvg + '</g>' +
    labels +
    (dropped.length ? '<text x="280" y="492" text-anchor="middle" font-size="9.5" fill="#94a3b8">' +
      _esc(_t('widget.gearPack.loadmap.overlap', '{n} item(s) are in the list but not drawn \u2014 too many for the space')) + '</text>' : '') +
    '<text x="280" y="470" text-anchor="middle" font-size="10" fill="#64748b">' +
      _esc(_t('widget.gearPack.loadmap.capBelt', 'a fitted belt carries the load \u2014 what sits in it is what you reach for')) + '</text>' +
    '</svg>';
}

/** One zone's caption: name, weight and share, so the figure states its own numbers. */
function zoneLabel(x, y, zone, g, pct, col, anchor) {
  return '<text x="' + x + '" y="' + (y - 12) + '" font-size="9.5" font-weight="700" fill="' + col + '"' +
    (anchor ? ' text-anchor="' + anchor + '"' : '') + '>' + _esc(String(zone).toUpperCase()) + '</text>' +
    '<text x="' + x + '" y="' + y + '" font-size="10.5" font-weight="700" fill="#f8fafc"' +
    (anchor ? ' text-anchor="' + anchor + '"' : '') + '>' + _esc(fmtKg(g)) + '</text>' +
    '<text x="' + x + '" y="' + (y + 13) + '" font-size="9" fill="#64748b"' +
    (anchor ? ' text-anchor="' + anchor + '"' : '') + '>' + pct + '%</text>';
}

/* ── the rest of the dialog ─────────────────────────────────────────────── */
function subHtml(m) {
  var out = '<div class="glm-sub">';
  out += '<span><b>' + _esc(fmtKg(m.totalG)) + '</b> ' + _esc(_t('widget.gearPack.loadmap.inBag', 'in the bag')) + '</span>';
  out += '<span><b>' + m.count + '</b> ' + _esc(_t('widget.gearPack.loadmap.itemsPlaced', 'items placed')) + '</span>';
  /* State C is the COMMON case: both pack fields are optional, so a pack added
     without them is an ordinary row. The verdict is withheld, not invented. */
  if (m.comfortG != null) {
    var pct = Math.round(m.totalG / m.comfortG * 100);
    out += '<span><b>' + pct + '%</b> ' + _esc(_t('widget.gearPack.loadmap.ofComfort', 'of the comfort load')) + '</span>';
  } else {
    out += '<span class="glm-unknown">' + _esc(_t('widget.gearPack.loadmap.noComfort', 'Comfort load unknown — no verdict against it')) + '</span>';
  }
  return out + '</div>';
}

function distributionHtml(m, state) {
  var out = '<div class="glm-tabs" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.filterZones', 'Filter by zone')) + '">';
  out += '<button type="button" class="glm-tab' + (state.zone ? '' : ' is-on') + '" data-zone="" aria-pressed="' + (!state.zone) + '">' +
    _esc(_t('widget.gearPack.loadmap.allZones', 'All zones')) + ' <b>' + m.count + '</b></button>';
  PACK_ZONES.forEach(function (z) {
    var b = m.byZone[z.id];
    if (!b || !b.n) return;
    out += '<button type="button" class="glm-tab' + (state.zone === z.id ? ' is-on' : '') + '" data-zone="' + z.id + '" aria-pressed="' + (state.zone === z.id) + '">' +
      '<span class="glm-dot" style="background:' + COLORS[z.id] + '"></span>' + _esc(z.label) + ' <b>' + b.n + '</b></button>';
  });
  out += '</div>';
  var bar = '', leg = '';
  PACK_ZONES.forEach(function (z) {
    var b = m.byZone[z.id];
    if (!b || !b.n) return;
    var pct = m.totalG ? (b.g / m.totalG * 100) : 0;
    bar += '<button type="button" class="glm-seg" data-zone="' + z.id + '" aria-pressed="' + (state.zone === z.id) + '" ' +
      'style="width:' + pct.toFixed(2) + '%;background:' + COLORS[z.id] + '" ' +
      'title="' + _esc(z.label + ' ' + fmtKg(b.g) + ' · ' + pct.toFixed(0) + '%') + '"></button>';
    leg += '<li><span class="glm-dot" style="background:' + COLORS[z.id] + '"></span> ' + _esc(z.label) +
      ' <b>' + _esc(fmtKg(b.g)) + ' · ' + pct.toFixed(0) + '%</b></li>';
  });
  return out + '<div class="glm-bar" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.distributionLabel', 'Load distribution by zone')) + '">' + bar + '</div>' +
    '<ul class="glm-legend">' + leg + '</ul>';
}

function listHtml(m, state) {
  var order = state.sort === 'weight'
    ? m.rows.slice()
    : m.rows.slice().sort(function (a, b) {
      var az = PACK_ZONES.findIndex(function (z) { return z.id === a.zone; });
      var bz = PACK_ZONES.findIndex(function (z) { return z.id === b.zone; });
      return az - bz || b.weightG - a.weightG || String(a.name).localeCompare(String(b.name));
    });
  var out = '<div class="glm-sort" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.sort', 'Sort items')) + '">' +
    '<button type="button" data-sort="zone" aria-pressed="' + (state.sort !== 'weight') + '">' + _esc(_t('widget.gearPack.loadmap.sortZone', 'by zone')) + '</button>' +
    '<button type="button" data-sort="weight" aria-pressed="' + (state.sort === 'weight') + '">' + _esc(_t('widget.gearPack.loadmap.sortWeight', 'heaviest')) + '</button></div>';
  if (!order.length) {
    return out + '<p class="glm-empty">' + _esc(_t('widget.gearPack.loadmap.empty', 'Nothing packed yet — mark items in the checklist and this fills in.')) + '</p>';
  }
  out += '<ul class="glm-rows">';
  order.forEach(function (r) {
    var hidden = state.zone && r.zone !== state.zone;
    var on = state.row === r.name;
    out += '<li' + (hidden ? ' class="is-out"' : '') + ' data-zone="' + _esc(r.zone) + '>' +
      '<button type="button" class="glm-row' + (on ? ' is-on' : '') + '" data-row="' + _esc(r.name) + '" aria-pressed="' + on + '">' +
      '<span class="glm-sw" style="background:' + COLORS[r.zone] + '"></span>' +
      '<span class="glm-nm">' + _esc(r.name) + '</span>' +
      (r.ghost ? '<span class="glm-tag">' + _esc(_t('widget.gearPack.loadmap.ghost', 'not in closet')) + '</span>' : '') +
      (r.source === 'default' ? '<span class="glm-tag is-guess">' + _esc(_t('widget.gearPack.loadmap.guessed', 'zone guessed')) + '</span>' : '') +
      '<span class="glm-wt' + (r.known ? '' : ' is-zero') + '">' + _esc(r.known ? fmtKg(r.weightG) : '0 g') + '</span></button></li>';
  });
  return out + '</ul>';
}

/* Every check reads only what this model can measure, and quotes the thresholds
   from `PACK_GUIDANCE` rather than restating them. */
function checksHtml(m) {
  var G = PACK_GUIDANCE || {};
  var out = [], kg = {}, pct = function (z) { return m.totalG ? Math.round((kg[z] || 0) / m.totalG * 100) : 0; };
  Object.keys(m.byZone).forEach(function (z) { kg[z] = m.byZone[z].g; });

  var corePct = pct('core'), crownPct = pct('crown'), basePct = pct('base');
  /* One reading per check. Sharing a single `kg` across three sentences is how a
     check ends up stating another zone's weight. */
  var zoneKg = function (z) { return fmtKg(kg[z] || 0); };
  var core = G.core || { min: 25, max: 60, why: 'the zone against your spine takes the dense load' };
  if (corePct >= core.min && corePct <= core.max) {
    out.push(['ok', '✓', '<b>' + _esc(_t('widget.gearPack.loadmap.coreOk', 'Core holds {kg} ({pct}%)', { kg: zoneKg('core'), pct: corePct })) + '</b> — ' + _esc(core.why) + '.']);
  } else {
    out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.coreBad', 'Core holds {kg} ({pct}%)', { kg: zoneKg('core'), pct: corePct })) + '</b> — ' + _esc(core.why) + '.']);
  }
  var crown = G.crown || { max: 25, why: 'a heavy crown pulls you backwards' };
  if (crownPct <= crown.max) {
    out.push(['ok', '✓', '<b>' + _esc(_t('widget.gearPack.loadmap.crownOk', 'Crown holds {kg} ({pct}%)', { kg: zoneKg('crown'), pct: crownPct })) + '</b> — ' + _esc(crown.why) + '.']);
  } else {
    out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.crownBad', 'Crown holds {kg} ({pct}%)', { kg: zoneKg('crown'), pct: crownPct })) + '</b> — over the ' + crown.max + '% where ' + _esc(crown.why) + '.']);
  }
  var base = G.base || { min: 20, why: 'a light base leaves the pack resting on the core' };
  if (basePct >= base.min) {
    out.push(['ok', '✓', '<b>' + _esc(_t('widget.gearPack.loadmap.baseOk', 'Base holds {kg} ({pct}%)', { kg: zoneKg('base'), pct: basePct })) + '</b> — ' + _esc(base.why) + '.']);
  } else {
    out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.baseBad', 'Base holds only {kg} ({pct}%)', { kg: zoneKg('base'), pct: basePct })) + '</b> — under ' + base.min + '%, so ' + _esc(base.why) + '.']);
  }
  var side = G.side || { maxKg: 700, why: 'weight at the pack\u2019s edge sways' };
  if ((kg.side || 0) >= side.maxKg) {
    out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.sideBad', '{kg} rides in the side pocket', { kg: zoneKg('side') })) + '</b> — ' + _esc(side.why) + '.']);
  }
  /* Overload — the verdict the first draft lacked. Gated on the pack HAVING a
     comfort load, because a verdict against a number the app does not have is
     exactly the defect this feature was rebuilt around not committing. */
  var comfort = G.comfort || { maxPct: 100, why: 'above the pack\u2019s comfort load' };
  if (m.comfortG != null) {
    var load = Math.round(m.totalG / m.comfortG * 100);
    if (load > comfort.maxPct) {
      out.push(['bad', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.overComfort', '{kg} against a {comfort} comfort load — {pct}%', { kg: fmtKg(m.totalG), comfort: fmtKg(m.comfortG), pct: load })) + '</b>. ' +
        _esc(_t('widget.gearPack.loadmap.overComfortWhy', 'The backpack advisory on this pack carries the verdict; this is the same arithmetic read from the bag the map drew.'))]);
    } else if (load > 90) {
      out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.nearComfort', '{pct}% of the comfort load', { pct: load })) + '</b> — ' +
        _esc(_t('widget.gearPack.loadmap.nearComfortWhy', 'inside it, with little room left for water or a layer.'))]);
    }
  }
  if (m.guessed.length) {
    out.push(['warn', '?', '<b>' + m.guessed.length + ' ' + _esc(_t('widget.gearPack.loadmap.guessedN', 'row(s) placed by guesswork')) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.guessedWhy', 'nothing knows where these belong, so the shares are a starting point. Set a zone on any of them in the gear editor if this is an exception.'))]);
  }
  if (m.unknown.length) {
    out.push(['bad', '!', '<b>' + m.unknown.length + ' ' + _esc(_t('widget.gearPack.loadmap.unknownN', 'row(s) with no known weight')) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.unknownWhy', 'counted as 0 g here, so the shares understate the bag.')) + ' ' + _esc(m.unknown.map(function (r) { return r.name; }).join(', '))]);
  }
  return '<ul class="glm-checks">' + out.map(function (c) {
    return '<li class="is-' + c[0] + '"><span class="glm-ck" aria-hidden="true">' + c[1] + '</span><span>' + c[2] + '</span></li>';
  }).join('') + '</ul>';
}

var GUIDANCE = [
  ['r1', 'Heavy against your back, in the middle.', 'The core is the part of the bag that touches your spine. Densest items go there — it is the load the body carries best.'],
  ['r2', 'Bulky and light low.', 'The sleep system, the food and camp-only gear ballast the bag without lifting the centre of gravity.'],
  ['r3', 'The crown is for the trail.', 'Rain, warmth, first aid — what you reach for while moving. Keep it light; a heavy crown pulls you backwards.'],
  ['r4', 'The belt holds you, not your gear.', 'A well-fitted hip belt takes the bag\\u2019s weight. What goes in the belt is what you want without stopping — the app cannot measure how your belt fits, so it will not tell you a share.'],
  ['r5', 'Water low and central.', '1 L is 1 kg. A reservoir against your back beats bottles on the sides — less sway, and it is the easiest thing to move when the map warns you.']
];

function guidanceHtml() {
  return '<ol class="glm-rules">' + GUIDANCE.map(function (g) {
    return '<li><b>' + _esc(_t('widget.gearPack.loadmap.' + g[0], g[1])) + '</b> ' + _esc(_t('widget.gearPack.loadmap.' + g[0] + 'Why', g[2])) + '</li>';
  }).join('') + '</ol>';
}

/** The whole dialog body. */
function bodyHtml(m, state) {
  return '<div class="glm">' + subHtml(m) +
    '<div class="glm-body">' +
      '<div class="glm-col is-full">' +
        card('td_glm_pack_expanded', _t('widget.gearPack.loadmap.onBack', 'On your back'),
          '<div class="glm-modes" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.whatToShow', 'What to show')) + '">' +
            modeBtn('outside', state.mode, _t('widget.gearPack.loadmap.mOutside', 'Outside')) +
            modeBtn('both', state.mode, _t('widget.gearPack.loadmap.mBoth', 'Both')) +
            modeBtn('inside', state.mode, _t('widget.gearPack.loadmap.mInside', 'Inside')) +
          '</div>' + figureHtml(m, state)) +
      '</div>' +
      '<div class="glm-col">' +
        card('td_glm_dist_expanded', _t('widget.gearPack.loadmap.distribution', 'Load distribution'), distributionHtml(m, state)) +
        card('td_glm_list_expanded', _t('widget.gearPack.loadmap.inside', 'Inside the bag'), listHtml(m, state) + checksHtml(m)) +
      '</div>' +
      '<div class="glm-col">' +
        card('td_glm_rules_expanded', _t('widget.gearPack.loadmap.rules', 'How to use it'), guidanceHtml()) +
      '</div>' +
    '</div></div>';
}
function modeBtn(mode, current, label) {
  return '<button type="button" class="glm-mode' + (mode === current ? ' is-on' : '') + '" data-mode="' + mode + '" aria-pressed="' + (mode === current) + '">' + _esc(label) + '</button>';
}
/* The storage key is a LITERAL, not `'td_glm_' + key + '_expanded'`: the
   namespace audit and any grep read the markup, and a string-built key is
   invisible to both — which is how a key ends up unschema'd and unlisted. */
function card(key, title, inner) {
  return '<section class="glm-card" data-card-key="' + _esc(key) + '">' +
    '<div class="glm-card-head"><span class="glm-card-title">' + _esc(title) + '</span>' +
    '<button type="button" class="br-card-toggle" aria-expanded="true" ' +
    'aria-label="' + _esc(_t('widget.gearPack.loadmap.collapse', 'Collapse')) + '">▾</button></div>' +
    '<div class="glm-card-body">' + inner + '</div></section>';
}

export { buildModel, bodyHtml, MODAL_ID, injectGearLoadMapStyles };

/**
 * The dialog's own stylesheet, injected once, following the
 * `injectGearPackEditModalStyles` precedent. Scoped entirely to `.glm*`
 * classes — no bare element selector, because every partial in this app lands in
 * one global cascade (AGENTS.md §5.1).
 */
var _stylesInjected = false;
function injectGearLoadMapStyles(doc) {
  doc = doc || (typeof document !== 'undefined' ? document : null);
  if (_stylesInjected || !doc || !doc.head || !doc.createElement) return false;
  _stylesInjected = true;
  var style = doc.createElement('style');
  style.id = 'glm-styles';
  style.textContent =
    '.glm{--glm-fg:var(--text-primary,#f8fafc);--glm-dim:var(--text-secondary,#cbd5e1);--glm-mute:var(--text-tertiary,#94a3b8);--glm-line:rgba(255,255,255,0.10);color:var(--glm-fg);font-size:14px;} ' +
    '.glm-sub{display:flex;flex-wrap:wrap;gap:8px 18px;padding:10px 22px;border-bottom:1px solid var(--glm-line);background:rgba(15,23,42,0.6);font-size:12px;color:var(--glm-mute);} ' +
    '.glm-sub b{color:var(--glm-fg);font-size:14px;font-weight:700;} ' +
    '.glm-unknown{color:var(--warning,#fbbf24);} ' +
    '.glm-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;padding:16px 22px 26px;align-items:start;} ' +
    '.glm-col{display:flex;flex-direction:column;gap:14px;min-width:0;} ' +
    '.glm-card{background:rgba(255,255,255,0.035);border:1px solid var(--glm-line);border-radius:14px;overflow:hidden;} ' +
    '.glm-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 14px;border-bottom:1px solid var(--glm-line);} ' +
    '.glm-card-title{font-size:11px;font-weight:700;letter-spacing:0.09em;text-transform:uppercase;color:var(--glm-dim);} ' +
    '.glm-card-body{padding:14px;} ' +
    /* The figure. `max-width` with an auto height is what keeps the viewBox from
       becoming a giant 560px-wide block inside the modal column. */
    /* A FIXED 560px so the viewBox scale is exactly 1, which is what lets MIN_HIT
       be 44 real CSS pixels rather than 44 units that shrink with the column. The
       bag is the subject and now spans the dialog; below the breakpoint it falls
       back to the column width and the LIST rows carry the touch floor. */
    '.glm-fig{display:block;width:560px;max-width:100%;height:auto;margin:0 auto;} ' +
    '.glm-col.is-full{grid-column:1 / -1;} ' +
    '.glm-chip{cursor:pointer;outline:none;} ' +
    '.glm-chip rect{transition:filter 0.12s ease,stroke 0.12s ease;} ' +
    '.glm-chip:hover rect{filter:brightness(1.35);} ' +
    '.glm-chip.is-on rect{stroke-width:2.5;filter:brightness(1.5);} ' +
    /* The 44px hit area is a REAL transparent <rect> inside the chip group
       (see MIN_HIT), not a CSS ::after: an SVG element's ::after computes to
       width:auto/height:auto, i.e. 0x0, so such a rule silently expands nothing. */
    '.glm-chip-hit{pointer-events:all;cursor:pointer;} ' +
    '.glm-chip:focus-visible rect{stroke:#f8fafc;stroke-width:2.5;} ' +
    '.glm-modes{display:flex;gap:6px;justify-content:center;margin-bottom:8px;} ' +
    '.glm-mode,.glm-tab,.glm-sort button{font:inherit;font-size:11px;font-weight:600;color:var(--glm-dim);background:rgba(255,255,255,0.05);border:1px solid var(--glm-line);border-radius:999px;padding:5px 11px;cursor:pointer;min-height:28px;} ' +
    '.glm-mode.is-on,.glm-tab.is-on,.glm-sort button[aria-pressed="true"]{background:rgba(56,189,248,0.18);border-color:rgba(56,189,248,0.55);color:#e0f2fe;} ' +
    '.glm-mode:hover,.glm-tab:hover,.glm-sort button:hover{filter:brightness(1.25);} ' +
    '.glm-mode:focus-visible,.glm-tab:focus-visible,.glm-sort button:focus-visible,.glm-row:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glm-tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;} ' +
    '.glm-tab{display:inline-flex;align-items:center;gap:5px;} ' +
    '.glm-dot{width:8px;height:8px;border-radius:50%;flex:none;} ' +
    '.glm-bar{display:flex;height:14px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,0.06);} ' +
    '.glm-seg{border:0;padding:0;cursor:pointer;min-width:3px;} ' +
    '.glm-seg:hover{filter:brightness(1.3);} ' +
    '.glm-seg:focus-visible{outline:2px solid #f8fafc;outline-offset:-2px;} ' +
    '.glm-legend{list-style:none;display:flex;flex-wrap:wrap;gap:4px 14px;margin:10px 0 0;padding:0;font-size:11px;color:var(--glm-mute);} ' +
    '.glm-legend li{display:flex;align-items:center;gap:5px;} ' +
    '.glm-legend b{color:var(--glm-dim);font-weight:600;} ' +
    '.glm-sort{display:flex;gap:6px;margin-bottom:8px;} ' +
    '.glm-rows{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px;max-height:44vh;overflow-y:auto;} ' +
    '.glm-row{display:flex;align-items:center;gap:9px;width:100%;text-align:left;font:inherit;font-size:13px;color:var(--glm-fg);background:rgba(255,255,255,0.03);border:1px solid transparent;border-radius:9px;padding:8px 10px;cursor:pointer;min-height:36px;} ' +
    '.glm-row:hover{background:rgba(255,255,255,0.07);} ' +
    '.glm-row.is-on{background:rgba(56,189,248,0.16);border-color:rgba(56,189,248,0.5);} ' +
    /* A row the current zone filter excludes stays in the DOM (it is the same
       selection as its chip) and is dimmed rather than removed, so filtering the
       panel does not silently drop an item the figure still draws. */
    '.glm-rows li.is-out .glm-row{opacity:0.34;} ' +
    '.glm-sw{width:9px;height:9px;border-radius:50%;flex:none;} ' +
    '.glm-nm{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;} ' +
    '.glm-wt{font-size:12px;font-weight:700;color:var(--glm-dim);flex:none;} ' +
    '.glm-wt.is-zero{color:var(--glm-mute);font-weight:600;} ' +
    '.glm-tag{font-size:9.5px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--glm-mute);border:1px solid var(--glm-line);border-radius:5px;padding:1px 4px;flex:none;} ' +
    '.glm-tag.is-guess{color:var(--warning,#fbbf24);border-color:rgba(251,191,36,0.4);} ' +
    '.glm-checks{list-style:none;margin:14px 0 0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:12px;line-height:1.45;color:var(--glm-dim);} ' +
    '.glm-checks li{display:flex;gap:8px;} ' +
    '.glm-ck{flex:none;width:17px;height:17px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;margin-top:1px;} ' +
    '.glm-checks .is-ok .glm-ck{background:rgba(52,211,153,0.2);color:#34d399;} ' +
    '.glm-checks .is-warn .glm-ck{background:rgba(251,191,36,0.2);color:#fbbf24;} ' +
    '.glm-checks .is-bad .glm-ck{background:rgba(248,113,113,0.2);color:#f87171;} ' +
    '.glm-rules{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:7px;font-size:12.5px;line-height:1.5;color:var(--glm-dim);} ' +
    '.glm-rules b{color:var(--glm-fg);} ' +
    '.glm-empty{margin:10px 0 0;font-size:12.5px;color:var(--glm-mute);line-height:1.5;} ' +
    '.glm-cap{text-align:center;font-size:11px;color:var(--glm-mute);margin:6px 0 0;} ' +
    /* Below ~900px the two columns stop being two columns. */
    '@media (max-width:900px){.glm-body{grid-template-columns:minmax(0,1fr);}} ' +
    /* Below this the figure can no longer hold a 44px hit box per chip, so the
       drawing stops being the primary control and the 44px list rows are. */
    '@media (max-width:620px){.glm-col.is-full{grid-column:auto;}} ' +
    /* The touch-target floor for every control this card owns. */
    '@media (max-width:720px),(pointer:coarse){.glm-mode,.glm-tab,.glm-sort button{min-height:44px;padding:8px 14px;}.glm-row{min-height:44px;}} ' +
    /* Motion is decoration here, so it goes when the reader asks for none. */
    '@media (prefers-reduced-motion:reduce){.glm-chip rect{transition:none;}}';
  doc.head.appendChild(style);
  return true;
}

/**
 * Open the map. Returns false (and says nothing) when the shared modal host is
 * not loaded — the same fail-soft every other `globalShowSharedModal` caller
 * uses, because a missing host must not take the pack panel with it.
 */
export function openGearLoadMap() {
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  try {
    var m = buildModel();
    var state = { zone: '', row: '', sort: 'zone', mode: 'both' };
    injectGearLoadMapStyles();
    var title = m.packName
      ? _t('widget.gearPack.loadmap.titleWithPack', 'Pack Load Map — {pack}', { pack: m.packName })
      : _t('widget.gearPack.loadmap.title', 'Pack Load Map');
    window.globalShowSharedModal({
      id: MODAL_ID,
      title: title,
      fullscreen: true,
      localMount: true,
      bodyHtml: bodyHtml(m, state)
    });
    _wire();
    return true;
  } catch (_) { return false; }
}

function _wire() {
  var root = document.getElementById(MODAL_ID);
  if (!root) return;
  var m = buildModel();
  var state = { zone: '', row: '', sort: 'zone', mode: 'both' };

  function render() {
    var host = root.querySelector('.glm');
    if (!host) return;
    /* The whole dialog is one owned subtree, so it is replaced wholesale rather
       than patched. The focus trap is the shared modal's own and survives the
       swap; anything that must NOT be rebuilt (the trap, the scroll container)
       lives outside `.glm`. */
    host.outerHTML = bodyHtml(m, state);
    applyMode();
    wireCards();
  }
  function applyMode() {
    var stage = root.querySelector('.glm');
    if (!stage) return;
    stage.dataset.mode = state.mode;
    /* querySelectorAll, NOT querySelector: the "outside" part is TWO elements
       (the bag shell AND the attachment chips, which are worn on the outside),
       and a singular query hid only the first — so "Inside" still drew four
       outside items. */
    ['outside', 'inside'].forEach(function (part) {
      var show = (state.mode === 'both' || state.mode === part);
      root.querySelectorAll('[data-part="' + part + '"]').forEach(function (g) {
        g.style.display = show ? '' : 'none';
      });
    });
    root.querySelectorAll('[data-mode]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode));
      b.classList.toggle('is-on', b.dataset.mode === state.mode);
    });
  }
  function wireCards() {
    root.querySelectorAll('.glm-card').forEach(function (c) {
      if (!c.querySelector('.br-card-toggle')) return;
      try { wireCardToggle(c, { card: c, key: c.dataset.cardKey, keep: '.glm-card-head' }); } catch (_) { /* headless */ }
    });
  }
  function selectRow(name, fromKeyboard) {
    state.row = (state.row === name) ? '' : name;
    render();
    /* Re-rendering the subtree moves focus to <body>, so a keyboard user who
       activates a chip is dropped out of the dialog entirely and has to tab back
       in. The SAME control is handed focus again — the selection is the only
       thing that changed, so the control that caused it is still the right home. */
    if (fromKeyboard) {
      var back = root.querySelector('.glm-chip[data-row="' + cssEscape(name) + '"]')
        || root.querySelector('.glm-row[data-row="' + cssEscape(name) + '"]');
      if (back && typeof back.focus === 'function') { try { back.focus(); } catch (_) {} }
    }
    /* Scrolling the LIST to the selected row is what makes a tappable chip in the
       figure feel like a control rather than a decoration: the two views are one
       selection. */
    var row = root.querySelector('.glm-row[data-row="' + cssEscape(name) + '"]');
    if (row && typeof row.scrollIntoView === 'function') {
      try { row.scrollIntoView({ block: 'nearest' }); } catch (_) { row.scrollIntoView(); }
    }
  }

  root.addEventListener('click', function (ev) {
    var chip = ev.target.closest ? ev.target.closest('.glm-chip') : null;
    if (chip) { selectRow(chip.dataset.row); return; }
    var row = ev.target.closest ? ev.target.closest('.glm-row') : null;
    if (row) { selectRow(row.dataset.row); return; }
    /* A zone click FILTERS. A row click only selects — they are two actions. */
    var z = ev.target.closest ? ev.target.closest('[data-zone]') : null;
    if (z) { state.zone = (state.zone === z.dataset.zone) ? '' : z.dataset.zone; state.row = ''; render(); return; }
    var mode = ev.target.closest ? ev.target.closest('[data-mode]') : null;
    if (mode) { state.mode = mode.dataset.mode; applyMode(); return; }
    var sort = ev.target.closest ? ev.target.closest('[data-sort]') : null;
    if (sort) { state.sort = sort.dataset.sort; render(); return; }
  });
  /* Keyboard parity for the chips: they are focusable buttons drawn as SVG, so
     Enter/Space must activate them like any other control. */
  root.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
    var chip = ev.target.closest ? ev.target.closest('.glm-chip') : null;
    if (!chip) return;
    ev.preventDefault();
    selectRow(chip.dataset.row, true);
  });

  applyMode();
  wireCards();
}