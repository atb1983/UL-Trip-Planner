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
 * ## THERE IS ONE VIEW, AND IT ORBITS
 * The old build shipped a 2D/3D switch and that was the defect: two renderers of
 * one bag, with the chips, the zone shares and the labels computed twice, so the
 * two could disagree — an SVG elevation that showed 2 of 6 crown items while the
 * list beside it said 6. There is no switch now. The default orbit is close to
 * head-on, so the first thing drawn IS the flat diagram, and turning it is a
 * rotation of the ONE object rather than a switch to a second one.
 *
 * The scene draws all SEVEN zones: the three body bands inside the bag (each
 * NAMED with its own weight and share, and drawn even when empty) plus the four
 * attachment zones in a column beside it, worn on the outside so they do not
 * orbit. Nothing in the bag is invisible here.
 *
 * Two rules the old 2D figure could not state, and the scene now enforces:
 *  · PACKING SHAPE, not shelves of boxes. `assignPackShape` (the zone module's
 *    vocabulary) says whether a row CONFORMS — a loose quilt spreads to the width
 *    of the bag and takes the bottom, because it is the first thing in — keeps its
 *    form, or nests into the gap beside something else. Drawing all three
 *    identically is what put the sleeping bag in a corner and left nothing
 *    interlocking.
 *  · A DERIVED BODY HEIGHT. `PACK_BANDS` is a FLOOR, not a fixed fraction of the
 *    drawn box: a band is at least its share of `BODY_H_FLOOR` and grows when its
 *    contents need the room. Treating the fractions as fixed is how a quilt ends
 *    up squeezed into 78px.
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
import { assignPackZone, assignPackShape, packZoneSource, isPackZone, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES } from '/js/widgets/GearPackZones.mjs';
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

/* ── the tap floor, and the CELL the packer advances by ───────────────────
   The painted box is sized by MASS and can be as small as `EDGE_FLOOR`; every box
   still needs a 44px target (AGENTS.md §5.2). So the packer lays out on
   `max(size, MIN_HIT)` and the drawn box is centred in that cell, with the cell
   itself carrying `--glm-hit` so the target is the cell.

   ONE OWNER for both rules, and that is what makes them safe together: a layout
   that advances by the hit size cannot put a target on top of its neighbour, so
   there is no collision guard here to drop a row and no "drawn but not tappable"
   state to explain. The previous revision advanced by the drawn size and needed a
   guard to DEMOTE chips (measured: 8 drawn for 10 packed). */
var MIN_HIT = 44;

function fmtKg(g) { return g >= 1000 ? (g / 1000).toFixed(1) + ' kg' : Math.round(g) + ' g'; }


/* ═══ THE ONE VIEW ══════════════════════════════════════════════════════════
   ONE renderer, and it ORBITS. There is no 2D/3D switch, because two renderers of
   one bag is two things that can disagree: the previous revision drew an SVG
   elevation AND this scene, and the chips, the shares and the labels existed
   twice.   Here the flat reading IS this geometry — the default orbit is HEAD-ON, so the
   first thing drawn is the diagram — and turning it is a rotation of the same
   object rather than a switch to a second one.

   It adds no data of its own: the rows, the weights, the zones and the per-zone
   totals all come from the `m` the rest of the dialog is handed.

   CSS 3D, deliberately, and honestly: the app ships Leaflet and nothing else, so
   a WebGL dependency for one read-only popup is not a trade worth making. What
   this genuinely gives is DEPTH ORDERING — the heaviest item in a zone is placed
   hard against the back panel, i.e. against your spine — plus a real orbit. What
   it does NOT give is lighting, shadows or perspective-correct texture, so nothing
   here may be read as a material preview or a volume measurement.

   THREE THINGS IT MAY NOT DO, all learned the hard way:
   · it may not CLIP a band to a fixed height. A fixed band plus silent clipping
     showed 2 of 6 crown items while the list beside it said 6 \u2014 the figure and
     the table disagreeing, which is the failure this codebase gates against. The
     bands below are SIZED FROM THEIR OWN CONTENTS, and the scene grows with the
     bag rather than hiding the overflow.
   · it may not draw every item as the same box. A pack is filled like a Tetris
     board: `assignPackShape` says whether a row CONFORMS (a loose quilt spreads
     to the width of the bag), keeps its form (a canister, a shelter), or nests
     into the gap beside something else. Drawing all three identically is what put
     the sleeping bag in a corner and left nothing interlocking.
   · it may not claim a volume. The box is proportional to the cube root of MASS
     (right for similar densities), floored at EDGE_FLOOR so a 60 g headlamp stays
     legible. The floor compresses the drawn ratio and that compression is stated
     in the note under the figure rather than hidden \u2014 the app has no volume for
     a down bag or a tent pole, so the size is a relative cue and nothing more. */
var BODY_W = 176, PACK_D = 92, GAP = 4, HEAD = 26;
var EDGE_MAX = 46, EDGE_FLOOR = 22, LABEL_MIN = 24;
/* PACK_BANDS is a FLOOR, not a fraction of the drawn height: a band is at least
   its share of this baseline and grows when its contents need the room. Treating
   the fractions as fixed is how a quilt ends up squeezed into 78px. */
var BODY_H_FLOOR = 300;

/** The painted box of a block or a nest: VOLUME (cube root of mass), floored for
 *  legibility. `sizeFor`, not `edgeFor` — it is no longer an edge of a cube, so
 *  the name says what it is. */
function sizeFor(g, maxG) {
  return Math.round(Math.max(EDGE_FLOOR, EDGE_MAX * Math.cbrt(Math.max(g, 0) / (maxG || 1))));
}

/** Depth placement: rank 0 (heaviest) hard against the back panel \u2014 the spine. */
function depthFor(rank, n, e) {
  var d = Math.min(e * 0.55, 20);
  if (n <= 1) return -PACK_D + d / 2 + 3;
  var t = rank / (n - 1);
  return -(PACK_D - 6 - d) + t * (PACK_D - 6 - d) * 0.55;
}

/** A row's packing shape, from the zone module's vocabulary — never a local
 *  copy, and never a guess at a row we cannot read. */
function shapeOf(r) {
  try { return assignPackShape({ layer: r && r.layer }); } catch (_) { return 'nest'; }
}

/** The band's declared minimum height: its share of the bag's SHAPE. */
function bandFloor(zone) {
  var frac = 0;
  (PACK_BANDS || []).forEach(function (b) { if (b.zone === zone) frac = b.fraction; });
  return Math.round(BODY_H_FLOOR * frac);
}

/**
 * PHASE 1 — sizes and rows, from the band's WIDTH alone (a band's height depends
 * on what goes in it, so the plan is computed before the band has one).
 *
 * Fills take a full-width strip each; blocks and nests are packed into rows
 * biggest-first, and a row keeps taking cells until the next one will not fit —
 * which is what puts a 60 g headlamp BESIDE a 1.8 kg tent instead of on a row of
 * its own. Cell width is `max(size, MIN_HIT)`: the painted box can be 22px, the
 * tap floor is not negotiable.
 */
function planBand(rows, W) {
  var maxG = 1;
  (rows || []).forEach(function (r) { if (r.weightG > maxG) maxG = r.weightG; });
  var fills = [], cells = [];
  (rows || []).forEach(function (r) {
    var s = shapeOf(r);
    var c = { r: r, shape: s, e: sizeFor(r.weightG, maxG) };
    (s === 'fill' ? fills : cells).push(c);
  });
  var byMass = function (a, b) { return (b.r.weightG - a.r.weightG) || String(a.r.name).localeCompare(String(b.r.name)); };
  fills.sort(byMass); cells.sort(byMass);
  var packed = [], cur = [], curW = 0;
  cells.forEach(function (c) {
    var cw = Math.max(c.e, MIN_HIT);
    if (cur.length && curW + GAP + cw > W) { packed.push(cur); cur = []; curW = 0; }
    if (cur.length) curW += GAP;
    cur.push({ c: c, cw: cw });
    curW += cw;
  });
  if (cur.length) packed.push(cur);
  var y = 0;
  var out = packed.map(function (row) {
    var h = Math.max.apply(null, row.map(function (x) { return x.cw; }));
    var o = { cells: row, h: h, y: y };
    y += h + GAP;
    return o;
  });
  var fillH = fills.length ? (fills.length * MIN_HIT) + ((fills.length - 1) * GAP) : 0;
  var cellsH = out.length ? (y - GAP) : 0;
  return {
    fills: fills, rows: out, W: W, fillH: fillH, cellsH: cellsH,
    contentH: fillH + cellsH + ((fills.length && out.length) ? GAP : 0)
  };
}

/**
 * PHASE 2 — place a plan in a band that now HAS a height.
 *
 * Fills are anchored to the BOTTOM: the quilt is the first thing into the bag and
 * the last thing out, so it takes the base of the band and everything else stacks
 * above it. That is what "not a box in a corner" means as geometry.
 */
function placeBand(plan, areaTop, areaH) {
  var boxes = [], fillsTop = areaTop + areaH - plan.fillH, y = fillsTop;
  plan.fills.forEach(function (f) {
    boxes.push({ row: f.r, shape: 'fill', x: 0, y: y, w: plan.W, h: MIN_HIT, e: MIN_HIT, cell: MIN_HIT });
    y += MIN_HIT + GAP;
  });
  var top = fillsTop - ((plan.fills.length && plan.rows.length) ? GAP : 0) - plan.cellsH;
  plan.rows.forEach(function (row) {
    var x = 0;
    row.cells.forEach(function (c) {
      boxes.push({
        row: c.c.r, shape: c.c.shape,
        x: x + (c.cw - c.c.e) / 2, y: top + (row.h - c.c.e) / 2,
        w: c.c.e, h: c.c.e, e: c.c.e, cell: c.cw
      });
      x += c.cw + GAP;
    });
    top += row.h + GAP;
  });
  return boxes;
}

/**
 * The band stack, and the bag's total height. `PACK_BANDS` is a FLOOR here: a
 * band is at least its declared share of `BODY_H_FLOOR`, and it grows only when
 * its contents need the room. The scene is then sized from the RESULT, so a bag
 * taller than the scene scrolls rather than being silently clipped by it.
 */
function bandLayout(plans) {
  var y = 0;
  return BODY_ZONES.map(function (z) {
    var plan = plans[z];
    var want = plan ? plan.contentH + HEAD + 6 : 0;
    var h = Math.max(bandFloor(z), want);
    var o = { zone: z, y: y, h: h, plan: plan };
    y += h;
    return o;
  });
}

/* The lens, in ONE place: it is pushed into the CSS (`--glm-persp`) and used by
   the tap-floor compensation below, so the two cannot describe different
   projections — which is how a 44px target renders at 42px on the far side. */
var PERSPECTIVE = 900;
function projectedScale(z) { return PERSPECTIVE / (PERSPECTIVE - z); }
function hitPxFor(z) { return Math.ceil(MIN_HIT / projectedScale(z)); }

/** The conforming texture. HORIZONTAL on purpose: the shell's own wireframe is a
 *  set of edges, so a diagonal pattern would read as more of the bag rather than
 *  as an item. Horizontal banding across a full-width layer reads as loose fill. */
function fillTexture(col) {
  return 'repeating-linear-gradient(180deg, ' + col + '4d 0 1px, transparent 1px 6px), ' + col + '1f';
}

/**
 * THE SCENE. One renderer, orbitable, sized from its own contents.
 *
 * The stage's height is the BAG's height, so a full pack makes a taller scene
 * rather than a clipped one — the anti-clipping rule is structural here, not a
 * promise: there is no fixed box for content to fit inside.
 */
function packSceneHtml(m, state) {
  var plans = {};
  BODY_ZONES.forEach(function (z) { plans[z] = planBand((m.byZone[z] || {}).rows || [], BODY_W - 8); });
  var bands = bandLayout(plans);
  var bodyH = Math.max(bands.reduce(function (a, b) { return a + b.h; }, 0), 120);

  var out = '<div class="glmpack" data-mode="' + state.mode + '">';
  out += '<div class="glmpack-stage" style="--glm-bh:' + bodyH + 'px;--glm-bw:' + BODY_W +
    'px;--glm-pd:' + PACK_D + 'px;--glm-persp:' + PERSPECTIVE + 'px">';
  /* The rig is `pointer-events: none` (see the stylesheet): an item can sit
     BEHIND the rig's own plane once it turns, and a plain div is hit-testable
     across its whole box, so the rig would otherwise swallow those clicks. */
  out += '<div class="glmpack-rig">';
  /* The container. A WIREFRAME, not a solid, so the contents stay readable from
     any orbit angle — and so the Outside/Inside switch has a real "outside". */
  out += '<div class="glmpack-shell" data-part="outside">' +
    '<span class="glmpack-e s-t"></span><span class="glmpack-e s-b"></span>' +
    '<span class="glmpack-e s-l"></span><span class="glmpack-e s-r"></span>' +
    '<span class="glmpack-spine"></span></div>';

  /* The slabs: a band with thickness, drawn edge-on, and NAMED with its own
     weight and share so the figure states its own numbers. It is drawn even when
     the zone is empty — an unlabelled empty zone is a zone the reader never
     learns exists. */
  out += '<div class="glmpack-bands" data-part="inside">';
  bands.forEach(function (b) {
    var bucket = m.byZone[b.zone] || { g: 0, n: 0 };
    var col = COLORS[b.zone];
    var pct = m.totalG ? Math.round(bucket.g / m.totalG * 100) : 0;
    out += '<div class="glmpack-band" data-zone-band="' + b.zone + '" ' +
      'style="top:' + b.y + 'px;height:' + b.h + 'px;color:' + col + '" aria-hidden="true">' +
      '<span class="glmpack-front"></span>' +
      '<span class="glmpack-band-h">' + _esc(String(b.zone).toUpperCase()) +
      ' <b>' + _esc(fmtKg(bucket.g)) + '</b> <i>' + pct + '%</i></span></div>';
  });
  out += '</div>';

  /* The items — one per row, every row, none clipped. */
  out += '<div class="glmpack-items" data-part="inside">';
  bands.forEach(function (b) {
    var col = COLORS[b.zone];
    var boxes = placeBand(b.plan, HEAD, b.h - HEAD - 6);
    /* Ranked across SHAPES: the food bag outranks the quilt and takes the panel,
       whether it was drawn as a block or as a full-width layer. */
    boxes.sort(function (a, c) {
      return (c.row.weightG - a.row.weightG) || String(a.row.name).localeCompare(String(c.row.name));
    });
    boxes.forEach(function (bx, i) {
      var z = depthFor(i, boxes.length, Math.max(10, Math.min(bx.w, bx.h)));
      var on = state.row === bx.row.name ? '1' : '';
      var label = bx.row.name + ' \u2014 ' +
        (bx.row.known ? fmtKg(bx.row.weightG) : _t('widget.gearPack.loadmap.noWeight', 'weight unknown'));
      var fs = Math.max(6, Math.round(Math.min(bx.w, bx.h) / 4.4));
      /* A conforming layer is WIDE, so it can always hold its label; a small block
         or nest only when it is big enough for one to be legible. */
      var showLabel = bx.shape === 'fill' || bx.e >= LABEL_MIN;
      out += '<button type="button" class="glmpack-item' + (on ? ' is-on' : '') + '" ' +
        'data-row="' + _esc(bx.row.name) + '" data-zone="' + _esc(b.zone) + '" data-shape="' + bx.shape + '" ' +
        'aria-pressed="' + (on ? 'true' : 'false') + '" aria-label="' + _esc(label) + '" ' +
        'style="left:' + (4 + bx.x) + 'px;top:' + (b.y + bx.y) + 'px;width:' + bx.w + 'px;height:' + bx.h + 'px;' +
        '--glm-hit:' + hitPxFor(z) + 'px;' +
        'background:' + (bx.shape === 'fill' ? fillTexture(col) : col + '2e') + ';border-color:' + col + '99;' +
        'transform:translateZ(' + z.toFixed(1) + 'px)">' +
        '<span class="glmpack-hit" aria-hidden="true"></span>' +
        (showLabel
          ? '<span class="g" style="font-size:' + fs + 'px">' + _esc(bx.row.name) +
            '<span class="gw" style="font-size:' + Math.max(5, fs - 1) + 'px">' +
            _esc(bx.row.known ? fmtKg(bx.row.weightG) : '0 g') + '</span></span>'
          : '<span class="sr-only">' + _esc(bx.row.name) + '</span>') +
        '</button>';
    });
  });
  out += '</div>';
  out += '</div>';

  /* The orbit surface. `role="application"` with the keys named in its label,
     because a drag-only view is unusable without a pointer. It takes NO POINTER:
     turning is bound to the scene, so this cannot be the element a click on an
     item lands on — which is the defect that made a real click do nothing while
     `chip.click()` in a probe still worked. */
  out += '<div class="glmpack-orbit" tabindex="0" role="application" data-orbit ' +
    'aria-label="' + _esc(_t('widget.gearPack.loadmap.orbitLabel',
      'Pack view. Arrow keys rotate, plus and minus zoom, 0 resets.')) + '"></div>';
  out += '<div class="glmpack-bar">';
  out += '<div class="glmpack-zoom" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.zoom', 'Zoom')) + '">' +
    '<button type="button" data-zoom="-1" aria-label="' + _esc(_t('widget.gearPack.loadmap.zoomOut', 'Zoom out')) + '">\u2212</button>' +
    '<span data-zoom-level aria-hidden="true">100%</span>' +
    '<button type="button" data-zoom="1" aria-label="' + _esc(_t('widget.gearPack.loadmap.zoomIn', 'Zoom in')) + '">+</button></div>';
  out += '<button type="button" class="glmpack-reset" data-orbit-reset>' +
    _esc(_t('widget.gearPack.loadmap.resetView', 'Reset view')) + '</button>';
  out += '</div>';
  out += '<p class="glmpack-hint">' + _esc(_t('widget.gearPack.loadmap.orbitHint',
    'Drag to orbit \u00b7 arrows to rotate \u00b7 +/\u2212 to zoom')) + '</p>';
  out += '</div>';

  /* The attachment zones hang OFF the body, in a fixed column beside it rather
     than inside the rig: they are worn on the outside, so they must not orbit
     with the bag, and "Inside" hides the whole column. Every one of the four is
     NAMED even when empty, so a zone a reader has nothing in is still a zone they
     know exists. */
  out += '<aside class="glmpack-attach" data-part="outside">';
  ATTACH_ZONES.forEach(function (z) {
    var bucket = m.byZone[z] || { g: 0, n: 0, rows: [] };
    var col = COLORS[z];
    var pct = m.totalG ? Math.round(bucket.g / m.totalG * 100) : 0;
    out += '<div class="glmpack-aside" data-zone="' + z + '" style="color:' + col + '">' +
      '<span class="glmpack-aside-h">' + _esc(String(z).toUpperCase()) +
      ' <b>' + _esc(fmtKg(bucket.g)) + '</b> <i>' + pct + '%</i></span>';
    if (!bucket.n) {
      out += '<span class="glmpack-aside-empty">' +
        _esc(_t('widget.gearPack.loadmap.zoneEmpty', 'nothing packed here')) + '</span>';
    } else {
      bucket.rows.forEach(function (r) {
        var on = state.row === r.name ? '1' : '';
        out += '<button type="button" class="glmpack-chip' + (on ? ' is-on' : '') + '" data-row="' + _esc(r.name) +
          '" data-zone="' + z + '" aria-pressed="' + (on ? 'true' : 'false') + '" ' +
          'aria-label="' + _esc(r.name + ' \u2014 ' + (r.known ? fmtKg(r.weightG) : _t('widget.gearPack.loadmap.noWeight', 'weight unknown'))) + '">' +
          '<span class="n">' + _esc(r.name) + '</span><span class="w">' + _esc(r.known ? fmtKg(r.weightG) : '0 g') + '</span></button>';
      });
    }
    out += '</div>';
  });
  out += '</aside>';

  out += '<p class="sr-only" role="status" aria-live="polite" data-orbit-status></p>';
  /* The note is OUTSIDE the scene box, so it can never be the thing a label or a
     band is drawn over. */
  return out + '</div><p class="glmpack-note">' + _esc(_t('widget.gearPack.loadmap.sizeCaveat',
    'Box size is proportional to the cube root of weight, so it reads as volume \u2014 a relative cue, not a measured volume. A conforming layer is drawn full width, because that is the shape a loose quilt takes.')) + '</p>';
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
    out += '<li' + (hidden ? ' class="is-out"' : '') + ' data-zone="' + _esc(r.zone) + '">' +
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
  ['r4', 'The belt holds you, not your gear.', 'A well-fitted hip belt takes the bag\u2019s weight. What goes in the belt is what you want without stopping — the app cannot measure how your belt fits, so it will not tell you a share.'],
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
          '</div>' +
          /* ONE view, and it orbits. There is no 2D/3D switch: two renderers of
             one bag is two things that can disagree, and the default orbit is
             near head-on so the first thing drawn IS the flat diagram. The scene
             is rebuilt on selection, but the ORBIT ANGLE is UI state that lives
             outside the markup (see `_wire`), so a tap never resets the turn. */
          packSceneHtml(m, state)) +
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
    '.glm-col.is-full{grid-column:1 / -1;} ' +
    /* ── THE ONE VIEW. CSS 3D, scoped to .glmpack* — no bare element selector,
       because every partial lands in one global cascade (AGENTS.md §5.1). The
       stage carries the perspective; the rig is the transformed child. */
    '.glmpack-stage{position:relative;height:calc(var(--glm-bh,300px) + 150px);border-radius:12px;overflow:hidden;' +
      'background:radial-gradient(ellipse 70% 60% at 46% 42%, rgba(56,189,248,.07), transparent 70%);' +
      'cursor:grab;touch-action:none;perspective:var(--glm-persp,900px);perspective-origin:46% 42%;} ' +
    '.glmpack-stage:active{cursor:grabbing;} ' +
    /* THE ONE OWNER of "the scene is decoration". A viewport-sized div is
       hit-testable across its whole box and an SVG child takes visiblePainted
       hits, so a real click on an item can land on the decoration while
       `item.click()` in a probe still works. `pointer-events` INHERITS, so this
       single rule covers the wireframe, the band slabs and the band captions —
       the per-element `none`s that used to sit on each of them were no-ops. The
       ITEMS take the pointer back explicitly, and turning is bound to the STAGE. */
    '.glmpack-rig{position:absolute;left:50%;top:46%;width:var(--glm-bw,176px);height:var(--glm-bh,300px);' +
      'margin-left:calc(var(--glm-bw,176px) / -2);margin-top:calc(var(--glm-bh,300px) / -2);' +
      'transform-style:preserve-3d;transform-origin:50% 50%;pointer-events:none;' +
      'transition:transform .12s ease-out;' +
      'transform:scale(var(--glm-zoom,1)) rotateX(calc(var(--glm-rx,0) * 1deg)) rotateY(calc(var(--glm-ry,0) * 1deg));} ' +
    /* the wireframe container: outline only, so the contents stay readable from
       any angle and Outside/Inside has a real "outside". */
    '.glmpack-shell{position:absolute;inset:0;transform-style:preserve-3d;} ' +
    '.glmpack-e{position:absolute;display:block;background:rgba(255,255,255,0.30);} ' +
    '.glmpack-e.s-t,.glmpack-e.s-b{left:0;right:0;height:1px;} ' +
    '.glmpack-e.s-l,.glmpack-e.s-r{top:0;bottom:0;width:1px;} ' +
    '.glmpack-e.s-t{top:0;transform:translateZ(calc(var(--glm-pd,92px) / 2));} ' +
    '.glmpack-e.s-b{bottom:0;transform:translateZ(calc(var(--glm-pd,92px) / 2));} ' +
    '.glmpack-e.s-l{left:0;transform:translateZ(calc(var(--glm-pd,92px) / 2));} ' +
    '.glmpack-e.s-r{right:0;transform:translateZ(calc(var(--glm-pd,92px) / 2));} ' +
    /* the spine: the plane the dense load should end up against */
    '.glmpack-spine{position:absolute;left:50%;top:0;bottom:0;width:2px;margin-left:-1px;' +
      'background:linear-gradient(180deg, transparent, rgba(56,189,248,.85), transparent);' +
      'transform:translateZ(calc(var(--glm-pd,92px) / -2));} ' +
    '.glmpack-bands,.glmpack-items{position:absolute;inset:0;transform-style:preserve-3d;} ' +
    /* the band: a slab NAMED with its own weight and share, so the figure states
       its own numbers. Drawn even when empty — an unlabelled empty zone is a zone
       the reader never learns exists. */
    '.glmpack-band{position:absolute;left:0;width:100%;border-radius:8px;} ' +
    '.glmpack-front{position:absolute;inset:0;border-radius:inherit;background:currentColor;opacity:.15;' +
      'border:1px solid currentColor;transform:translateZ(1px);} ' +
    /* Pinned to the TOP of the band, inside the `HEAD` strip the packer reserved
       (see planBand/placeBand): a vertically-centred caption sits in the middle of
       a short band and lands ON the item above it — measured on the built app,
       the crown caption covered the Rain Shell. */
    '.glmpack-band-h{position:absolute;left:6px;top:3px;font-size:9px;font-weight:800;' +
      'letter-spacing:.08em;color:#fff;background:rgba(10,14,24,.82);border:1px solid rgba(255,255,255,.16);' +
      'border-radius:5px;padding:1px 6px;white-space:nowrap;' +
      'transform:translateZ(calc(var(--glm-pd,92px) / 2 + 2px));} ' +
    '.glmpack-band-h b{color:#fff;font-variant-numeric:tabular-nums;} ' +
    '.glmpack-band-h i{font-style:normal;color:var(--glm-mute,#94a3b8);} ' +
    /* the ITEMS. The painted box is sized by the cube root; the TAP target is
       `--glm-hit`, a child the painted box does not clip (overflow:visible),
       floored at 44 and divided by the item's own projection (see hitPxFor) so a
       box behind the mid-plane does not render its target under 44. */
    '.glmpack-item{position:absolute;display:flex;align-items:center;justify-content:center;text-align:center;' +
      'padding:1px 3px;border:1px solid;border-radius:5px;color:#f8fafc;cursor:pointer;overflow:visible;' +
      'transform-style:preserve-3d;line-height:1.12;pointer-events:auto;' +
      'font-family:var(--font-body, Inter, system-ui, sans-serif);' +
      'box-shadow:0 1px 3px rgba(0,0,0,.3), inset 0 1px 0 rgba(255,255,255,.14);' +
      'transition:background .1s, border-color .1s, filter .1s;} ' +
    '.glmpack-item:hover{filter:brightness(1.3);} ' +
    '.glmpack-item.is-on{outline:2px solid #f8fafc;outline-offset:1px;} ' +
    '.glmpack-item:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glmpack-hit{position:absolute;left:50%;top:50%;width:var(--glm-hit,44px);height:var(--glm-hit,44px);' +
      'transform:translate(-50%,-50%);} ' +
    '.glmpack-item .g{overflow-wrap:anywhere;} ' +
    '.glmpack-item .gw{display:block;opacity:.75;font-variant-numeric:tabular-nums;} ' +
    /* SHAPE. `fill` CONFORMS — a full-width layer, dashed edge, loose-fill hatch
       set INLINE (an inline `background` shorthand would erase this image);
       `block` keeps its form; `nest` drops into a gap. */
    '.glmpack-item[data-shape="fill"]{border-radius:9px;border-style:dashed;justify-content:flex-start;text-align:left;padding:0 10px;} ' +
    '.glmpack-item[data-shape="fill"] .gw{display:inline;margin-left:9px;} ' +
    '.glmpack-item[data-shape="nest"]{border-radius:8px;} ' +
    '.glmpack-item[data-shape="block"]{border-radius:4px;} ' +
    /* the orbit surface is a KEYBOARD/a11y node only — turning is bound to the
       stage, so this cannot be the element a click on an item lands on. */
    '.glmpack-orbit{position:absolute;inset:0;pointer-events:none;} ' +
    '.glmpack-orbit:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:-2px;} ' +
    '.glmpack-bar{position:absolute;right:8px;bottom:8px;display:flex;gap:6px;align-items:center;} ' +
    '.glmpack-zoom{display:flex;align-items:center;gap:2px;background:rgba(0,0,0,.45);' +
      'border:1px solid var(--glm-line,rgba(255,255,255,.08));border-radius:8px;padding:2px;} ' +
    '.glmpack-zoom button,.glmpack-reset{font:inherit;font-size:11px;font-weight:600;color:var(--glm-dim,#cbd5e1);' +
      'background:rgba(255,255,255,.06);border:1px solid var(--glm-line,rgba(255,255,255,.10));' +
      'border-radius:6px;min-width:34px;min-height:34px;padding:0 10px;cursor:pointer;} ' +
    '.glmpack-zoom button:hover,.glmpack-reset:hover{filter:brightness(1.3);} ' +
    '.glmpack-zoom button:focus-visible,.glmpack-reset:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glmpack-zoom span{font-size:10.5px;color:var(--glm-mute,#94a3b8);min-width:46px;text-align:center;' +
      'font-variant-numeric:tabular-nums;pointer-events:none;} ' +
    '.glmpack-hint{position:absolute;left:10px;bottom:10px;margin:0;font-size:10.5px;color:var(--glm-mute,#94a3b8);' +
      'background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.08);border-radius:6px;padding:4px 10px;' +
      'pointer-events:none;} ' +
    /* the attachment column: worn on the OUTSIDE, so it does not orbit. */
    '.glmpack-attach{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;} ' +
    '.glmpack-aside{flex:1 1 132px;min-width:0;display:flex;flex-direction:column;gap:3px;' +
      'border:1px solid var(--glm-line);border-radius:10px;padding:7px 8px;} ' +
    '.glmpack-aside-h{font-size:9px;font-weight:700;letter-spacing:.08em;color:currentColor;} ' +
    '.glmpack-aside-h b{color:var(--glm-fg,#f8fafc);font-variant-numeric:tabular-nums;} ' +
    '.glmpack-aside-h i{font-style:normal;color:var(--glm-mute,#94a3b8);} ' +
    '.glmpack-aside-empty{font-size:11px;color:var(--glm-mute,#94a3b8);} ' +
    '.glmpack-chip{display:flex;align-items:center;gap:6px;justify-content:space-between;' +
      'font:inherit;font-size:11px;color:#f8fafc;background:rgba(255,255,255,.05);' +
      'border:1px solid currentColor;border-radius:6px;padding:4px 7px;cursor:pointer;min-height:32px;} ' +
    '.glmpack-chip:hover{filter:brightness(1.3);} ' +
    '.glmpack-chip.is-on{outline:2px solid #f8fafc;outline-offset:1px;} ' +
    '.glmpack-chip:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glmpack-chip .n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;} ' +
    '.glmpack-chip .w{font-variant-numeric:tabular-nums;opacity:.8;flex:none;} ' +
    /* the one honest sentence about what the boxes mean. */
    '.glmpack-note{margin:10px 0 0;font-size:10.5px;line-height:1.45;color:var(--glm-mute,#94a3b8);} ' +
    '.glmpack .sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;' +
      'clip:rect(0 0 0 0);white-space:nowrap;border:0;} ' +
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
    '@media (prefers-reduced-motion:reduce){.glmpack-item{transition:none;}.glmpack-rig{transition:none;}} ' +
    /* The touch floor for every control the orbit view owns. */
    '@media (max-width:720px),(pointer:coarse){.glmpack-zoom button,.glmpack-reset,.glmpack-chip{min-height:44px;min-width:44px;}}';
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
  var state = { zone: '', row: '', sort: 'zone', mode: 'both', view: '2d' };
  /* The orbit ANGLE is UI state, not part of the model, and it deliberately
     survives every re-render: selecting an item re-renders the subtree, and an
     orbit that snapped back to its start on each tap would be unusable. */
  /* HEAD-ON at rest, and that is deliberate: the first thing drawn IS the flat
     diagram, and the perspective compensation (`hitPxFor`) makes every tap cell
     render its full 44px only while the rig is unrotated. Turning it is a
     rotation of this one object, not a switch to a second renderer. */
  var orbit = { yaw: 0, pitch: 0, zoom: 1 };

  function render() {
    var host = root.querySelector('.glm');
    if (!host) return;
    /* The whole dialog is one owned subtree, so it is replaced wholesale rather
       than patched. The focus trap is the shared modal's own and survives the
       swap; anything that must NOT be rebuilt (the trap, the scroll container)
       lives outside `.glm`. */
    host.outerHTML = bodyHtml(m, state);
    applyMode();
    applyOrbit();
    wireOrbit();
    wireCards();
  }
  function applyOrbit() {
    var rig = root.querySelector('.glmpack-rig');
    if (!rig) return;
    /* The angle is pushed as CSS custom properties, so the transform has exactly
       ONE definition (the stylesheet) and a probe can read the same numbers the
       stylesheet is animating. */
    rig.style.setProperty('--glm-rx', orbit.pitch.toFixed(1));
    rig.style.setProperty('--glm-ry', orbit.yaw.toFixed(1));
    rig.style.setProperty('--glm-zoom', orbit.zoom.toFixed(3));
    var lvl = root.querySelector('[data-zoom-level]');
    if (lvl) lvl.textContent = Math.round(orbit.zoom * 100) + '%';
    var st = root.querySelector('[data-orbit-status]');
    if (st) {
      st.textContent = _t('widget.gearPack.loadmap.orbitStatus',
        'View rotated {yaw}°, tilted {pitch}°, zoom {zoom} percent.', {
          yaw: Math.round(orbit.yaw), pitch: Math.round(orbit.pitch), zoom: Math.round(orbit.zoom * 100)
        });
    }
  }
  function setOrbit(next) {
    orbit.yaw = Math.max(-90, Math.min(90, next.yaw));
    orbit.pitch = Math.max(-70, Math.min(70, next.pitch));
    orbit.zoom = Math.max(0.6, Math.min(2.4, next.zoom));
    applyOrbit();
  }
  function wireOrbit() {
    /* Turning is bound to the STAGE (the whole scene box), so empty space around
       the pack is grabbable and the `.glmpack-orbit` node is an a11y/keyboard
       surface only. A drag that starts on an item must not also swing the camera. */
    var pad = root.querySelector('.glmpack-stage');
    if (!pad || pad.dataset.wired === '1') return;
    pad.dataset.wired = '1';
    var drag = null;
    pad.addEventListener('pointerdown', function (e) {
      /* Only the background orbits. A press on a box selects it — two actions,
         and a drag that starts on a box must not also swing the camera. */
      if (e.target && e.target.closest && e.target.closest('.glmpack-item, .glmpack-chip')) return;
      drag = { x: e.clientX, y: e.clientY, yaw: orbit.yaw, pitch: orbit.pitch };
      try { pad.setPointerCapture(e.pointerId); } catch (_) {}
    });
    pad.addEventListener('pointermove', function (e) {
      if (!drag) return;
      setOrbit({ yaw: drag.yaw + (e.clientX - drag.x) * 0.4, pitch: drag.pitch - (e.clientY - drag.y) * 0.3, zoom: orbit.zoom });
    });
    ['pointerup', 'pointercancel'].forEach(function (t) { pad.addEventListener(t, function () { drag = null; }); });
    pad.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k === 'ArrowLeft') setOrbit({ yaw: orbit.yaw - 8, pitch: orbit.pitch, zoom: orbit.zoom });
      else if (k === 'ArrowRight') setOrbit({ yaw: orbit.yaw + 8, pitch: orbit.pitch, zoom: orbit.zoom });
      else if (k === 'ArrowUp') setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch - 8, zoom: orbit.zoom });
      else if (k === 'ArrowDown') setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch + 8, zoom: orbit.zoom });
      else if (k === '+' || k === '=') setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom + 0.1 });
      else if (k === '-' || k === '_') setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom - 0.1 });
      else if (k === '0') { orbit.yaw = 0; orbit.pitch = 0; orbit.zoom = 1; applyOrbit(); }
      else return;
      e.preventDefault();
    });
    root.querySelectorAll('[data-zoom]').forEach(function (b) {
      b.addEventListener('click', function () {
        setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom + (Number(b.dataset.zoom) * 0.1) });
      });
    });
    var reset = root.querySelector('[data-orbit-reset]');
    if (reset) reset.addEventListener('click', function () {
      orbit.yaw = 0; orbit.pitch = 0; orbit.zoom = 1; applyOrbit();
    });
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
    root.querySelectorAll('.glm-mode[data-mode]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode));
      b.classList.toggle('is-on', b.dataset.mode === state.mode);
    });
    /* The scene carries the mode as an attribute, and a mode button does NOT
       rebuild — so without this the orbited view would keep showing the previous
       mode's parts after a switch. */
    root.querySelectorAll('.glmpack').forEach(function (v) { v.dataset.mode = state.mode; });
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
      /* The SAME control is handed focus again: re-rendering the subtree moves
         focus to <body>, and the selection is the only thing that changed. */
      var sel = '[data-row="' + cssEscape(name) + '"]';
      var back = root.querySelector('.glmpack-item' + sel)
        || root.querySelector('.glmpack-chip' + sel)
        || root.querySelector('.glm-row' + sel);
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
    /* A pack item and an attachment chip are the same selection, so they both go
       through `selectRow` — one selection across the scene and the list. */
    var chip = ev.target.closest ? ev.target.closest('.glmpack-item, .glmpack-chip') : null;
    if (chip) { selectRow(chip.dataset.row, ev.detail === 0); return; }
    var row = ev.target.closest ? ev.target.closest('.glm-row') : null;
    if (row) { selectRow(row.dataset.row, ev.detail === 0); return; }
    /* A zone click FILTERS. A row click only selects — they are two actions.
       Restricted to the tab and the distribution segment: every pack item and
       aside ALSO carries `data-zone`, and a bare `[data-zone]` selector would
       turn a tap on an item's own padding into a filter. */
    var z = ev.target.closest ? ev.target.closest('.glm-tab[data-zone], .glm-seg[data-zone]') : null;
    if (z) { state.zone = (state.zone === z.dataset.zone) ? '' : z.dataset.zone; state.row = ''; render(); return; }
    /* `.glm-mode[data-mode]`, NOT a bare `[data-mode]`: `applyMode` stamps
       `data-mode` on the `.glm` WRAPPER, which is an ancestor of every control in
       the dialog, so `closest('[data-mode]')` matched the wrapper itself and this
       branch swallowed any click that had not matched something nearer — silently
       swallowing every branch below it. */
    var mode = ev.target.closest ? ev.target.closest('.glm-mode[data-mode]') : null;
    if (mode) { state.mode = mode.dataset.mode; applyMode(); return; }
    var sort = ev.target.closest ? ev.target.closest('[data-sort]') : null;
    if (sort) { state.sort = sort.dataset.sort; render(); return; }
  });
  /* No keydown shim for the items: a pack item and a chip are real <button>s, so
     the browser already synthesises the click for Enter and Space. */

  applyMode();
  applyOrbit();
  /* `wireOrbit()` on the FIRST bind, not only from `render()`: the dialog body is
     already in the DOM when `_wire` runs, so an orbit wired only on re-render is
     DEAD until the user happens to select something — measured on the built app,
     where the arrow keys did nothing on a freshly opened map. */
  wireOrbit();
  wireCards();
}

/* ── the bridge for the INLINED includes ──────────────────────────────────────
   `src/panels/GearOptimizerPanel.mjs` is a GAS-style include inlined into a
   CLASSIC <script>, and the build strips an inlined include's import lines
   (`npm run audit:inlined-imports`), so it cannot `import` this module. It
   reaches the map through this frozen `window.GearLoadMap` instead — the same
   pattern as `js/card-toggle.mjs` and `GearPackZones.mjs`, and `index-shell.html`
   imports the module EXPLICITLY rather than leaving the bridge to exist only
   because some unrelated consumer happened to load it.

   The consumer resolves it at CALL TIME: a module script has no defined order
   against an inlined include, which is exactly what `npm run audit:include-order`
   measures. `open()` injects the dialog's own stylesheet before opening, so a
   caller has one call to make rather than two to remember, and it reports the
   same boolean `openGearLoadMap` does rather than throwing at a control. */
if (typeof window !== 'undefined') {
  window.GearLoadMap = Object.freeze({
    open: function () {
      try { injectGearLoadMapStyles(); return openGearLoadMap(); } catch (_) { return false; }
    },
    injectStyles: injectGearLoadMapStyles
  });
}
