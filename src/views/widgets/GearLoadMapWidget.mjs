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
 * The scene draws all SEVEN zones, as ONE stack of bands (`SECTION_BANDS`): the
 * bag's body thirds plus its four compartments — the lid over the load, the side
 * pockets and the lash panel down the middle, the hip belt at the base — each
 * NAMED with its own weight and share and drawn even when empty. A compartment
 * used to be a cluster hung off the part it named, on a plane in front of the
 * load, which covered the interior and pushed the edge clusters past the
 * silhouette (user report: the lid and pocket items "look all in boxes OUTSIDE
 * the backpack … those elements are part of the backpack"). Every item is now a
 * box INSIDE the bag, laid out by the same engine as the body, in the band that
 * names its compartment. The bag's WALL is drawn as a loft of its own silhouette
 * (`packLoftHtml`), so turning it shows a solid rather than two flat cards.
 * Nothing carried is invisible here, and nothing carried is reported somewhere
 * else.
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

import { _esc, _fmtWt, _getGearItems, _getPackedState, _isCarryItem, _mergeGhostRows, gearRowWeight, _layer, _hasCompanionPet, gearPackPackedExtraRows, gearPackHydrationKeyForName, gearPackPlanMirrorRows } from '/js/widgets/GearPackCore.mjs';
import { _packSummaryModel } from '/js/widgets/GearPackRender.mjs';
import { assignPackZone, assignPackShape, packZoneSource, isPackZone, attachmentZoneIds, derivableZoneIds, PACK_BANDS, PACK_GUIDANCE, PACK_ZONES } from '/js/widgets/GearPackZones.mjs';
import { resolveText } from '/js/i18n-bridge.mjs';
import { wireCardToggle } from '/js/card-toggle.mjs';
/* The Pack / Worn-in-body tab's own view. A sibling module (AGENTS.md §4.2: a
   pure renderer is what leaves a god file next, after state/data), so this
   dialog keeps the shell, the stylesheet and the WIRING while the view's markup
   lives where it can be read on its own. It reaches the dialog's seams by
   argument, not by import: `figuresHtml` (the body AND the companion), `fmtKg`
   and `zoneLabel` have exactly one owner and this file is it. */
import { layeringViewHtml, viewTabsHtml } from '/js/widgets/GearLoadMapLayering.mjs';

var MODAL_ID = 'gear-load-map';
var COLORS = {
  base: '#34d399', core: '#22d3ee', crown: '#a78bfa',
  lid: '#94a3b8', belt: '#c4b5fd', side: '#fbbf24', outside: '#64748b'
};
/* THE SECTION — one band per compartment, top to bottom.

   User report, twice: the lid's and the pockets' items "look all in boxes
   OUTSIDE the backpack" … "ideally we should have a representation of a 3d
   model backpack with the elements placed in the right compartments but still
   in the backpack". They were drawn as clusters hung off the part they named,
   on a plane in front of the load: a pill on the lid, a pill on each pocket,
   and the chips beneath them. Every one of those clusters therefore covered
   the interior — the CORE caption, the boxes under it, the aim tag — and the
   ones anchored near an edge pushed their own pill past the silhouette.

   So the seven zones are ONE stack now: the four compartments are bands in the
   same layout as crown/core/base, in the order a section through a packed bag
   meets them — the lid over the top of the load, the body below it, the side
   pockets and the lash panel down the middle, the base of the bag and the hip
   belt at the bottom. There is no second placement engine and no second plane,
   so a chip can no longer be drawn where the bag is not: every box is laid out
   inside the bag's own 240px wall, and the bag grows to contain what is packed
   in it.

   THE THREE BODY FRACTIONS STAY THE MODULE'S (`PACK_BANDS`). The four strips
   are this figure's own geometry — a share of the bag's height for a
   compartment the zone module has no opinion about the SIZE of — so they are
   declared here, and a band is still a FLOOR: it grows when its contents need
   the room. */
var ATTACH_STRIP = { lid: 0.10, side: 0.10, outside: 0.08, belt: 0.08 };
var SECTION_ORDER = ['lid', 'crown', 'core', 'side', 'outside', 'base', 'belt'];
var SECTION_BANDS = SECTION_ORDER.map(function (z) {
  var frac = 0;
  (PACK_BANDS || []).forEach(function (b) { if (b.zone === z) frac = b.fraction; });
  return { zone: z, fraction: frac || ATTACH_STRIP[z] || 0.08 };
});
var SECTION_ZONES = SECTION_ORDER.slice();

/* ONE READ ORDER, AND IT IS THE DRAWING'S. The pills, the distribution bar and
   the list used to follow `PACK_ZONES` (base first), while the bag itself stacks
   from the lid down (`SECTION_ORDER`) — so a reader looking at the 3D bag had to
   jump to the bottom of the list to find the lid's four items (user request
   2026-11-25: "put the categories in order. i.e. LID should be first as that is
   what we show in the backpack 3d layout"). The order is read from the drawing's
   own constant rather than restated, and a zone the drawing does not stack keeps
   a place at the end instead of disappearing. */
function zonesInReadOrder(list) {
  var rank = {};
  SECTION_ORDER.forEach(function (z, i) { rank[z] = i; });
  return list.slice().sort(function (a, b) {
    var ra = rank[a.id] === undefined ? SECTION_ORDER.length : rank[a.id];
    var rb = rank[b.id] === undefined ? SECTION_ORDER.length : rank[b.id];
    return ra - rb;
  });
}
/* The four zones that hang off the body, from the module that DECLARES them —
   this list used to be a literal here as well, which is a second owner of the
   seven-zone vocabulary the header promises lives in one place. The order is the
   module's (`order`), which is the order they are listed in. */
var ATTACH_ZONES = attachmentZoneIds();

/* WHICH of those zones the TAXONOMY can reach (see `derivableZoneIds`). An empty
   zone is two different facts and the card used to state one sentence for both:
   a zone the map can fill is empty because nothing landed there, while `belt` is
   empty because nothing EVER will — it is a pocket you fill yourself. Read at
   call time, and on any doubt assume every zone is reachable, so a stub sandbox
   can never turn a real emptiness into a settings lecture. */
function derivableZones() {
  try {
    var ids = derivableZoneIds();
    if (ids && ids.length) {
      var out = {};
      ids.forEach(function (id) { out[id] = true; });
      return out;
    }
  } catch (_) { /* fall through to the permissive default */ }
  var all = {};
  ATTACH_ZONES.forEach(function (z) { all[z] = true; });
  return all;
}

/* Is this one of the four compartments that hang off the bag's body? The four
   strips are the only bands that can be empty for a reason worth a sentence
   (see the empty note in the band loop). */
function isAttachStrip(zone) { return ATTACH_ZONES.indexOf(zone) !== -1; }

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
/* THE TWO KEYS THAT ARE NOT ALREADY `LAYERS[].cls`.
   `GearOptimizerPanel.mjs`'s `LAYER_COLS` publishes the ENGINE's layer keys, and
   thirty of its thirty-two are spelled exactly as `LAYERS[].cls`. The two that
   are not are the Clothing static role and the Accessories column, which the
   optimizer spells `static` and `acc` while the canonical classes are
   `insulation` and `accessory` (AGENTS.md §8 calls this exact trap out: "ask
   the CLASSES", `LAYER_LABELS` is a different vocabulary). Handing either key to
   `assignPackZone` as-is would miss `LAYER_TO_ZONE` entirely and fall to
   `DEFAULT_ZONE`, so the static layer and every accessory would silently land in
   the core — the wrong third of the bag for both, and a guess presented as a
   decision. This is a two-entry translation of ONE vocabulary into the other,
   not a second copy of either; `GearLoadMapWidget.tests.js` reads this panel's
   `LAYER_COLS` back out of the file and fails if a third key ever appears here. */
var LAYER_ALIASES = { static: 'insulation', acc: 'accessory' };
/** The canonical `LAYERS[].cls` for a caller-supplied layer key. */
function canonicalLayer(key) {
  var k = String(key == null ? '' : key).trim().toLowerCase();
  return LAYER_ALIASES[k] || k;
}

/** ONE row builder, so both populations produce the SAME row shape and the zone
 *  and shape vocabulary below is applied exactly once. The two callers differ
 *  only in where the numbers came from — never in what a row IS. */
function _mapRow(name, cat, layerKey, weightG, packZone, ghost, hydKey) {
  var layer = canonicalLayer(layerKey);
  var w = Number(weightG);
  if (!isFinite(w) || w < 0) w = 0;
  return {
    name: String(name == null ? '' : name),
    cat: cat || 'Other',
    weightG: w,
    known: w > 0,
    ghost: !!ghost,
    layer: layer,
    packZone: packZone || '',
    zone: assignPackZone({ layer: layer, packZone: packZone }),
    source: packZoneSource({ layer: layer, packZone: packZone }),
    // The plan's own key when the row is one of its derived rows — the BAG a
    // water row is, versus the SHARES that ride inside it (see `foldWaterShares`).
    hydKey: String(hydKey || '')
  };
}

/* A WORN row. It has every fact a bag row has EXCEPT a placement: it is on your
   body, so it has no zone, no depth rank and no share of the bag's mass.

   Worn rows exist because the simulator's OWN tables list them — the matrix
   chips and the Pack Summary both carry a `worn` role — and dropping them here
   made the Load Map read as though most of the clothing had gone missing (user
   report: the load map shows "some elements shown in the live simulator's
   tables. but not everything — ie. most of the clothing"). The bad fix is to put
   them in the bag (they are not carried); the other bad fix is to keep hiding
   them. They are shown beside the bag, labelled, and counted OUT of every bag
   number — see `subHtml` and `listHtml`. */
function _wornRow(name, cat, layerKey, weightG, ghost) {
  var w = Number(weightG);
  if (!isFinite(w) || w < 0) w = 0;
  return {
    name: String(name == null ? '' : name),
    cat: cat || 'Other',
    weightG: w,
    known: w > 0,
    ghost: !!ghost,
    layer: canonicalLayer(layerKey)
  };
}

/* THE COOKING AND PET WATER ARE PART OF WATER CARRY, NOT THINGS BESIDE IT (user
   request 2026-12-10: "water carry and pet water is usually carried together …
   water carry 3.0l total, including some water for cooking and other for pet
   water. but it is 3.0l total").

   The plan states the water row as the WHOLE LOAD — the figure the carry limit
   measures — and the cooking and animals' rows as SHARES of it. The map drew all
   three as items, so a 3.0 L carry was placed as 3.5 kg + 1.8 kg + 0.8 kg of
   water: the shares were counted twice, and the bag was drawn heavier than the
   trip. They are lines inside the one bag here, exactly as the checklist already
   draws them (nothing to pack separately), so the shares name what the total
   holds and add no grams of their own.

   With no water row there is nothing to be a share OF: a plan carrying only the
   animals' bottles keeps those bottles, and they are placed on their own. */
function _waterFamilyOf(row) {
  if (!row) return '';
  /* The row's own machine key first (`_hydKey`, which a DERIVED row carries),
     then its NAME. A plan row READ BACK FROM STORAGE is a name in
     `td_gear_checklist` and has no key at all, so keying the fold on `_hydKey`
     alone meant the real checklist population never folded: the cooking and the
     animals' water were placed as items of their own beside a Water Carry whose
     total already holds them, and the bag read heavier than the trip (user
     report 2026-12-11: "it states more water than I'm really carrying. I think
     it is counting water carry + pet water"). The classifier is Core's own —
     the same one `_packSummaryModel` folds shares with — so the map and the
     summary cannot disagree about which rows are water. */
  var key = String(row.hydKey || '');
  if (key) return key;
  try { return gearPackHydrationKeyForName(row.name) || ''; } catch (_) { return ''; }
}

function foldWaterShares(rows) {
  var water = null;
  for (var wi = 0; wi < rows.length; wi++) {
    if (_waterFamilyOf(rows[wi]) === 'water') { water = rows[wi]; break; }
  }
  if (!water) return rows;
  var shares = [];
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var fam = (r === water) ? 'water' : _waterFamilyOf(r);
    if (fam === 'cookWater' || fam === 'petWater') shares.push(r);
    else out.push(r);
  }
  if (!shares.length) return rows;
  /* ONLY WHEN THE CARRIER REALLY CARRIES THEM. A water row states the WHOLE
     load, so folding a share into it adds no grams (`water.weightG` already
     holds them). A row that states LESS than its shares is not that carrier —
     it is the drinking water beside additional bottles — and folding it would
     delete litres from the bag, so those stay placed on their own. */
  var shareG = 0;
  for (var si = 0; si < shares.length; si++) shareG += Math.max(0, Number(shares[si].weightG) || 0);
  var waterG = Math.max(0, Number(water.weightG) || 0);
  if (waterG > 0 && waterG < shareG) return rows;
  water.shares = shares.map(function (r) { return r.name; });
  return out;
}

/* FOOD IS CARRIED IN ONE BAG (user request 2026-12-10: "food is usually carried
   in its own bag and not separated"). Four meals used to be drawn as four
   separate blocks scattered across the base, which is a shape nobody packs: the
   day's rations go into ONE stuff sack and that sack is one thing in the bag.

   The fold only touches rows the map placed from the FOOD LAYER: a row whose
   zone the user DECLARED (a snack pouch on the hip belt) is their own decision
   and stays its own chip. A single food row is left exactly as it is — there is
   no second meal to gather, and renaming it "Food bag" would be a claim about a
   bag that is not there. The folded row keeps every gram, and carries the names
   it gathered so the chip can state what is inside it. */
function foldFoodBag(rows) {
  var food = [];
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (r && r.layer === 'food' && r.source !== 'declared') food.push(r);
    else out.push(r);
  }
  if (food.length < 2) return rows;
  var grams = 0;
  var names = [];
  var anyGhost = false;
  for (var fi = 0; fi < food.length; fi++) {
    grams += Number(food[fi].weightG) || 0;
    names.push(food[fi].name);
    if (food[fi].ghost) anyGhost = true;
  }
  var bag = _mapRow(_t('widget.gearPack.loadmap.foodBag', 'Food bag'), food[0].cat, 'food', grams, '', anyGhost);
  bag.parts = names;
  out.push(bag);
  return out;
}

/* THE DEFAULT POPULATION is the ticked checklist, read through the summary.
   `over` is the OTHER population — see `openGearLoadMap`. */
function buildModel(over) {
  over = (over && typeof over === 'object') ? over : null;
  var rows = [];
  var worn = [];
  var packedWt = 0;
  var packWeightG = 0;
  var summary = { packedWt: 0 };
  var items = [];
  var explicit = !!(over && Array.isArray(over.rows));

  if (explicit) {
    /* An EXPLICIT population. The caller has already measured these rows (the
       simulator projects a pack for conditions the checklist has never seen),
       so the map takes the number it is given and asks no second engine what
       the weight is. Everything after this — zone, shape, geometry, totals, the
       load centre — is still computed here, so a simulator pack is drawn by the
       same vocabulary as a checklist pack. */
    for (var oi = 0; oi < over.rows.length; oi++) {
      var orow = over.rows[oi] || {};
      /* WORN is not IN the bag on either population — but it is not invisible
         either: it goes to the worn bucket, which the dialog renders beside the
         bag and excludes from its mass, zones and load centre. */
      if (orow.role === 'worn') {
        worn.push(_wornRow(orow.name, orow.cat, orow.layer, orow.weightG, orow.ghost));
        continue;
      }
      /* The PACK is not in itself. The checklist path can carry it as a ticked
         row, but a projected pack always names one, and drawing the bag inside
         the bag is the one thing no reader would call a placement. */
      if (canonicalLayer(orow.layer) === 'carry') {
        /* …but the bag's GRAMS are still carried, on this path exactly as on
           the checklist path below. Dropping the row used to drop its weight
           with it, so the SAME kit read a kilo lighter when the simulator
           projected it than when it was ticked — two populations of the same
           load map disagreeing about what was being carried (user report).
           Only the placement goes; the mass stays, and `totalG` picks it up
           through `packWeightG` like every other row. */
        var projectedPackG = Number(orow.weightG);
        if (isFinite(projectedPackG) && projectedPackG > 0) packWeightG += projectedPackG;
        continue;
      }
      rows.push(_mapRow(orow.name, orow.cat, orow.layer, orow.weightG, orow.packZone, orow.ghost, orow._hydKey));
    }
  } else {
    try { items = _getGearItems() || []; } catch (_) { items = []; }
    /* THE SAME POPULATION THE CHECKLIST RENDERS, and this is the fix for a real
       report: "I packed items using the checklist but I don't see them in the
       pack load map".

       `_getGearItems()` is the trip list plus the closet, and it does NOT
       contain the GHOST-PACKED rows — the recommendations the user packed
       without owning, persisted in the ghost store. The Checklist modal
       DOES have them: it runs the same list through `_mergeGhostRows` before it
       draws a single row, so every NOT-IN-CLOSET row the user ticked renders
       there as a real packed row. Packing a recommendation is the ordinary way
       a checklist gets filled, so the map was dropping exactly the rows the user
       had just created — and it dropped them SILENTLY, because a population is
       not something a figure can look wrong about.

       Merged through Core's seam rather than by reading the key, so the two
       surfaces cannot describe different collections (AGENTS.md §9.6: the pack
       keys have ONE owner). `_getGearItems()` builds a fresh array, so the
       in-place merge Core performs cannot touch a shared list. Everything
       downstream already handles a ghost row: `_packSummaryModel` derives its
       role from `_countsAs` (so a ghost packed as WORN lands in the worn bucket),
       and `gearRowWeight` reads the weight recorded at pack time. */
    try { _mergeGhostRows(items); } catch (_) { /* a bare harness with no ghost store keeps the plain list */ }
    /* …and the rows that live ONLY on the checklist: the Hydration & Nutrition
       plan's Water Carry, Electrolyte Tabs, pet water and pet food. They are
       re-derived on every render and are neither closet rows nor ghosts, so the
       population above cannot hold them and the map drew a bag whose own
       checklist listed three litres of water it never placed (user request
       2026-11-23: "we need to include packed hydration and nutrition elements in
       the how to pack section too"). The pack PUBLISHES the rows it drew that are
       packed and absent from a caller's list (`gearPackPackedExtraRows`, the same
       seam the weight cards and the summary use), so this is the owner's answer
       rather than a second derivation of the plan. */
    try {
      var publishedExtraRows = gearPackPackedExtraRows(items) || [];
      if (publishedExtraRows.length) items = items.concat(publishedExtraRows);
    } catch (_) { /* the merged list is already the answer */ }
    var packed = {};
    /* The catch cleared `items` rather than `packed`, so a storage read that
       threw emptied the POPULATION and reported "No pack yet" for a closet that
       was perfectly readable. */
    try { packed = _getPackedState() || {}; } catch (_) { packed = {}; }

    summary = _packSummaryModel(items, packed);
    Object.keys(summary.byCat || {}).forEach(function (cat) {
      (summary.byCat[cat] || []).forEach(function (entry) {
        if (!entry) return;
        var item = entry.item || {};
        var layer = '';
        try { layer = _layer(item).cls; } catch (_) { layer = ''; }
        /* A GHOST is Core's own marker (`_ghost: true`, set by `_mergeGhostRows`
           on a packed row with no closet twin), not merely "a row with no
           record". The old test could only ever fire on a malformed entry, so a
           merged ghost rendered as ordinary owned gear while the checklist
           beside it badged the same row NOT IN CLOSET. */
        var ghost = !item || (!item.name && !item.item) || item._ghost === true;
        /* THE PACK IS NOT IN ITSELF. The EXPLICIT population has always said
           so (`canonicalLayer(orow.layer) === 'carry'` → skip), and a projected
           pack always names its own bag, so only the CHECKLIST population could
           draw the bag inside the bag — and it did: a user who packed their
           backpack (a Backpack-category row, layer `carry`) saw the backpack
           drawn as a block in the figure's own core (user report). `_isCarryItem`
           is the SAME predicate the pack resolution below uses to FIND the bag,
           so the row that is removed is exactly the row that is drawn as the
           shell — one question, asked once, in both directions.

           Its GRAMS stay, though: the container is part of what the user carries
           and a comfort weight is quoted against a load that includes the bag.
           Only the placement goes. */
        var isPack = false;
        try { isPack = _isCarryItem(item); } catch (_) { isPack = false; }
        if (isPack) { packWeightG += gearRowWeight(item); return; }
        /* WORN is not in the bag. Consumables ARE — food, fuel and water are
           what goes in a pack. The two populations share ONE rule: worn goes to
           the worn bucket, so a ticked pack and a projected one describe the
           same kit in the same two places. */
        if (entry.role === 'worn') {
          worn.push(_wornRow(entry.name, entry.cat, layer, gearRowWeight(item), ghost));
          return;
        }
        rows.push(_mapRow(entry.name, entry.cat, layer, gearRowWeight(item), item.packZone, ghost, item._hydKey));
      });
    });
  }
  /* THE PLAN'S MEALS AND WATER GO IN THE BAG TOO (user request 2026-12-12: "in
     the backpack representation we still need to show how to pack the hydration
     and nutrition meals and water").

     The plan's rows are no longer checklist rows — the pack draws them as a
     read-only mirror — so neither the checklist population above nor the ghost
     merge can carry them, and this map drew an EMPTY bag for a trip whose
     planner states four meals and three litres of water (measured: every zone
     read 0 g).

     `gearPackPlanMirrorRows` is the plan's own statement for THIS trip, so the
     map asks that seam rather than re-deriving the plan. They are CONSUMABLES:
     food rides low with the shelter (the zone table's deliberate answer), while
     water is placed against the spine — the classic core of the load. The water
     shares (cooking, the animals') arrive with their own `hydKey`, so
     `foldWaterShares` folds them into the carry they ride in.

     A row already in the bag is never added twice: an older pack still stores
     its plan rows, and the same water must not be counted as two. */
  (function () {
    var planRows = [];
    try { planRows = gearPackPlanMirrorRows() || []; } catch (_) { planRows = []; }
    if (!planRows.length) return;
    var seenName = {};
    var seenHyd = {};
    for (var ri = 0; ri < rows.length; ri++) {
      var rn = String((rows[ri] && rows[ri].name) || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (rn) seenName[rn] = true;
      var rh = String((rows[ri] && rows[ri].hydKey) || '');
      if (rh) seenHyd[rh] = true;
    }
    for (var pi = 0; pi < planRows.length; pi++) {
      var pr = planRows[pi] || {};
      var pName = String(pr.name || '').trim();
      if (!pName) continue;
      var pHyd = '';
      try { pHyd = gearPackHydrationKeyForName(pName) || ''; } catch (_) { pHyd = ''; }
      var pKey = pName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (pKey && seenName[pKey]) continue;
      if (pHyd && seenHyd[pHyd]) continue;
      if (pKey) seenName[pKey] = true;
      if (pHyd) seenHyd[pHyd] = true;
      // Water against the spine, everything else where food goes.
      var pZone = pHyd === 'water' ? 'core' : '';
      rows.push(_mapRow(pName, 'Cook & Hydration', 'food', Math.round(Number(pr.grams) || 0), pZone, false, pHyd));
    }
  })();
  packedWt = summary.packedWt;
  rows = foldWaterShares(rows);
  rows = foldFoodBag(rows);
  rows.sort(function (a, b) { return b.weightG - a.weightG || String(a.name).localeCompare(String(b.name)); });
  // Heaviest worn item first, for the same reason the bag list does it: the
  // heaviest thing on your body is the one worth naming first.
  worn.sort(function (a, b) { return b.weightG - a.weightG || String(a.name).localeCompare(String(b.name)); });

  var totalG = 0;
  rows.forEach(function (r) { totalG += r.weightG; });
  totalG += packWeightG;

  var byZone = {};
  PACK_ZONES.forEach(function (z) { byZone[z.id] = { id: z.id, g: 0, n: 0, rows: [] }; });
  rows.forEach(function (r) {
    var b = byZone[isPackZone(r.zone) ? r.zone : 'core'];
    b.g += r.weightG; b.n += 1; b.rows.push(r);
  });

  /* The pack. `_isCarryItem` is the canonical predicate — asking the taxonomy
     first and the layer class second — so this is not a name match. An EXPLICIT
     population names its own pack, because the projection already knows which
     row it chose and re-deriving it would be a second answer. */
  var pack = null;
  if (explicit) {
    pack = over.pack || null;
  } else {
    items.forEach(function (it) {
      if (pack) return;
      try { if (it && _isCarryItem(it)) pack = it; } catch (_) { /* keep looking */ }
    });
  }
  var packName = pack ? String(pack.name || pack.item || '') : '';
  var capacityL = pack && pack.capacityL != null && isFinite(Number(pack.capacityL)) ? Number(pack.capacityL) : null;
  var comfortG = pack && pack.comfortWeightG != null && isFinite(Number(pack.comfortWeightG)) && Number(pack.comfortWeightG) > 0
    ? Number(pack.comfortWeightG) : null;

  var wornG = 0;
  worn.forEach(function (r) { wornG += r.weightG; });

  /* IS A PET COMING ON THIS TRIP? The companion FIGURE is gated on THIS, not on
     whether dog gear happens to be packed. Dog gear in the kit is a fact about
     the checklist; the figure is a claim about the trip — it draws a dog beside
     the pack, and a reader takes that to mean the dog is coming (user report:
     "the dog should only be shown if the user is bringing a pet companion to
     the trip"). A kit that still carries a leash from a previous trip is not a
     dog on this one.

     `_hasCompanionPet` is Core's ONE answer to that question (draft flags,
     `lastApiResult`, the dog-coming control, the persisted draft, the active
     partners) — not a second copy of the rule here, and not a name grep over the
     gear. An EXPLICIT population may carry the flags itself (the simulator
     projects a pack for conditions), and it is handed straight to the same
     function. */
  var hasPet = false;
  try { hasPet = _hasCompanionPet(explicit ? over : undefined) === true; } catch (_) { hasPet = false; }

  return {
    rows: rows, byZone: byZone, totalG: totalG, count: rows.length,
    /* Whether a companion is ON THIS TRIP — see above. */
    hasPet: hasPet,
    /* ON YOUR BODY, not in the bag — kept OUT of `rows`, `byZone` and every
       total, and rendered as its own labelled group so the dialog shows the
       whole projected kit without inflating what is carried. */
    worn: worn, wornG: wornG, wornCount: worn.length,
    unknown: rows.filter(function (r) { return !r.known; }),
    guessed: rows.filter(function (r) { return r.source === 'default'; }),
    pack: pack, packName: packName, capacityL: capacityL, comfortG: comfortG,
    packedWt: packedWt,
    /* WHERE THESE ROWS CAME FROM. A projected pack and a ticked pack are drawn
       identically, so without this the dialog cannot tell the reader that
       nothing here is actually ticked — and its empty state would then advise
       ticking a checklist the reader never opened (see `emptyStateHtml`). */
    origin: explicit ? 'simulator' : 'checklist'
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

/** The DISPLAY name of a zone.
 *
 *  `PACK_ZONES[].label` is the MODULE's label and stays English on purpose — it
 *  is the value the mirror comparison and the unit tests check against
 *  `GearPackZones.PACK_ZONES`, and translating the contract is how a contract
 *  starts lying. The translated word is a SEPARATE lookup, so the two can never
 *  be confused for each other. */
function zoneLabel(id) {
  return _t('widget.gearPack.loadmap.zone_' + id, id);
}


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
   this genuinely gives is a real ORBIT of a real packing plan — plus the one
   depth fact a pack has, that everything is pushed against your back. What it
   does NOT give is lighting, shadows or perspective-correct texture, so nothing
   here may be read as a material preview or a volume measurement.

   AND IT IS ONE DEPTH PER ITEM, not a stack of shelves. See `ITEM_Z`.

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
var BODY_W = 240, PACK_D = 118;
/* `CAP_H` is the strip each band reserves at its TOP for its own caption, and it
   has to be TALLER than the caption: the caption renders ~15px (9px type + 2px
   padding + 2px border) and sits at `top: 3px`, so a 15px strip left the caption's
   last pixel sitting on the item below it — measured on the served app at 0.7px
   head-on. The strip is the reserved space; under-reserving it is how a label
   ends up on a label. */
var CAP_H = 20, V_PAD = 3, H_PAD = 5, GAP = 2;
var EDGE_MAX = 54, EDGE_FLOOR = 32;
/* PACK_BANDS is a FLOOR, not a fraction of the drawn height: a band is at least
   its share of this baseline and grows when its contents need the room. Treating
   the fractions as fixed is how a quilt ends up squeezed into 78px. */
var BODY_H_FLOOR = 300;

/** The painted box of a block or a nest: VOLUME (cube root of mass), floored for
 *  legibility. The denominator is the heaviest row in the WHOLE bag, not this
 *  band's own heaviest — otherwise a light band draws its rows at full size and
 *  the same 60 g headlamp reads as a different object depending on which zone it
 *  landed in. */
function sizeFor(g, maxG) {
  return Math.round(Math.max(EDGE_FLOOR, EDGE_MAX * Math.cbrt(Math.max(g, 0) / (maxG || 1))));
}

/** ONE DEPTH FOR EVERY ITEM \u2014 as deep as the geometry allows.
 *
 *  This replaced a per-item DEPTH RAMP: rank 0 (the heaviest) against the back
 *  panel and the lightest out at the shell, so a zone's contents were fanned
 *  across the bag's whole 118px of depth. The intent was right and the geometry
 *  was wrong (user report: "the items displayed inside the backpack are like
 *  placed in an accordeon", and they should all sit at one Z, "as deep as it is
 *  allowed"). A real pack has no such fan: gear goes IN, it is pushed back, and
 *  what you see looking into the bag is one layer of things against the back
 *  panel \u2014 whatever is left in front of them is dead space the compression
 *  straps take up. Faning a zone's contents across ~90px of depth was not a
 *  packing truth the app can measure; it was an artifact of having a depth axis
 *  and wanting to use all of it.
 *
 *  So there is ONE Z. It is the deepest the geometry allows while still leaving
 *  the largest possible box inside the bag: the back panel is at `-PACK_D/2`, and
 *  the biggest item (`EDGE_MAX`) is half of itself deep, plus the same 3px of
 *  clearance the ramp used. ORDINAL is still what it is \u2014 the app stores no
 *  dimensions, so this is "against the back panel", not a measured position \u2014
 *  but it is now the SAME ordinal for every row, which is the honest reading.
 *
 *  NEGATIVE is the back: the stylesheet puts the spine plane at `translateZ(-pd/2)`
 *  and the outer shell at `+pd/2`, so the deep end is the spine end. */
var ITEM_Z = Math.round((-PACK_D / 2) + (EDGE_MAX / 2) + 3);

/** THE CINCHED FRONT — where the bag's front face ends up once the gear is
 *  packed against your back.
 *
 *  ONE depth for the items (ITEM_Z) is the honest packing truth, but it left the
 *  drawing with a problem to answer: the band slab spanned the bag's WHOLE
 *  118px, so with every item back at the spine the front ~87px of the band was
 *  drawn as nothing at all (user report: "everything is now pushed against the
 *  back panel, so most of the bag's depth is empty. Show that as compression or
 *  fill rather than empty air").
 *
 *  It is not air. A real packer pushes the gear back and then CINCHES the front
 *  down onto it, and the front panel ends up a few centimetres ahead of the load
 *  with the compression straps taking up the slack. So the band is now drawn at
 *  its COMPRESSED depth — its front face sits just ahead of the items
 *  (`CINCH_Z`), not out at the shell — and the depth it gives up is still drawn,
 *  as the dotted, hatched `.glmpack-slack` panel at the bag's loose front plane
 *  (`+PACK_D/2`). The slack is therefore NAMED rather than left as blank space,
 *  which is the whole of the report.
 *
 *  The 3px is the same clearance the item plane uses, and it is the minimum that
 *  keeps the band's front face from z-fighting the item plates it now sits on. */
var CINCH_Z = ITEM_Z + 3;

/** A row's packing shape, from the zone module's vocabulary — never a local
 *  copy, and never a guess at a row we cannot read. */
function shapeOf(r) {
  try { return assignPackShape({ layer: r && r.layer }); } catch (_) { return 'nest'; }
}

/** The band's declared minimum height: its share of the bag's SHAPE. */
function bandFraction(zone) {
  var frac = 0;
  (PACK_BANDS || []).forEach(function (b) { if (b.zone === zone) frac = b.fraction; });
  return frac;
}
function bandFloor(zone) { return Math.round(BODY_H_FLOOR * bandFraction(zone)); }

/**
 * PHASE 1 — sizes and rows, from the band's WIDTH alone (a band's height depends
 * on what goes in it, so the plan is computed before the band has one).
 * *  A LAY-ACROSS item takes a full-width strip each; blocks and nests are packed
 *  into rows biggest-first, and a row keeps taking cells until the next one will
 *  not fit — which is what puts a 60 g headlamp BESIDE a 1.8 kg tent instead of
 *  on a row of its own. Cell width is `max(size, MIN_HIT)`: the painted box can
 *  be 32px, the tap floor is not negotiable.
 *
 *  WHAT LIES ACROSS THE WIDTH, and it is the zone's decision as much as the
 *  shape's (user report: "the items placed at the base are usually placed
 *  horizontally across the width of the backpack").
 *
 *   · A `fill` LIES ACROSS EVERYWHERE, because that is what "conforms to the
 *     space left" means as geometry: a quilt goes in loose and takes the width it
 *     is given, in whichever third of the bag it lands. That rule was already
 *     here and is unchanged.
 *   · A `block` LIES ACROSS IN THE BASE ONLY. The base is where the shelter, the
 *     pad, the food bag and the dog's bed go, and every one of those is laid flat
 *     across the bottom of the bag rather than stood on edge in a corner — which
 *     is also what the guidance card has always said ("the sleep system and
 *     camp-only gear ballast the bottom third... shove the quilt in loose, it
 *     fills the corners at the base instead of leaving a gap"). In the core a
 *     block KEEPS its row: a canister and a cook kit really do sit side by side
 *     against the spine, and laying them across the width would be a drawing of a
 *     bag nobody packs.
 *
 *  The zone is a PARAMETER rather than a read of `r.zone`, because the plan is
 *  built per band and the band is the thing that knows which third it is.
 */
function liesAcross(zone, shape) {
  if (shape === 'fill') return true;
  return zone === 'base' && shape === 'block';
}
function planBand(rows, W, maxG, zone) {
  var lays = [], cells = [];
  (rows || []).forEach(function (r) {
    var s = shapeOf(r);
    var c = { r: r, shape: s, lay: liesAcross(zone, s), e: sizeFor(r.weightG, maxG) };
    (c.lay ? lays : cells).push(c);
  });
  var byMass = function (a, b) { return (b.r.weightG - a.r.weightG) || String(a.r.name).localeCompare(String(b.r.name)); };
  lays.sort(byMass); cells.sort(byMass);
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
  var layH = lays.length ? (lays.length * MIN_HIT) + ((lays.length - 1) * GAP) : 0;
  var cellsH = out.length ? (y - GAP) : 0;
  return {
    lays: lays, rows: out, W: W, layH: layH, cellsH: cellsH,
    contentH: layH + cellsH + ((lays.length && out.length) ? GAP : 0)
  };
}

/**
 * PHASE 2 — place a plan in a band that now HAS a height.
 *
 * LAY-ACROSS items are anchored to the BOTTOM: the quilt and the shelter are the
 * first things into the bag and the last things out, so they take the base of the
 * band and everything else stacks above them. That is what "not a box in a
 * corner" means as geometry.
 *
 * AND A ROW IS SPREAD EVENLY, not packed left (user report: "the elements in the
 * core and top currently are just placed justify left, which is wrong, we need to
 * place them evenly"). A row is only ever as wide as its own contents, so packing
 * from `x = 0` left every row's slack as a gap on the RIGHT of the bag: three
 * items ending at x=180 of a 240px band read as "the rest of the bag is empty",
 * which is the one thing a packing plan must not say about a bag whose side is
 * against your back. The slack is now shared EQUALLY as `n + 1` gaps \u2014 one before
 * the first cell, one after the last, one between each pair \u2014 so the margins at
 * the two edges are the same size as the spacing between the items, and a row of
 * ONE item is centred rather than stuck to the left edge.
 *
 * The CELL widths are still the sizes: spreading the gaps rather than growing the
 * boxes keeps the volume cue honest, because the drawn box is a claim about how
 * big an item is and the gap is not.
 */
function placeBand(plan, areaTop, areaH) {
  var boxes = [], laysTop = areaTop + areaH - plan.layH, y = laysTop;
  plan.lays.forEach(function (f) {
    boxes.push({ row: f.r, shape: f.shape, lay: true, x: 0, y: y, w: plan.W, h: MIN_HIT, e: MIN_HIT, cell: MIN_HIT });
    y += MIN_HIT + GAP;
  });
  var top = laysTop - ((plan.lays.length && plan.rows.length) ? GAP : 0) - plan.cellsH;
  plan.rows.forEach(function (row) {
    var n = row.cells.length;
    var used = row.cells.reduce(function (a, c) { return a + c.cw; }, 0) + (n - 1) * GAP;
    /* Never negative: a row is built to fit the band, but a single cell wider
       than the band would otherwise pull the later cells off the left edge. */
    var lead = Math.max(0, (plan.W - used) / (n + 1));
    var x = lead;
    row.cells.forEach(function (c) {
      boxes.push({
        row: c.c.r, shape: c.c.shape, lay: false,
        x: x + (c.cw - c.c.e) / 2, y: top + (row.h - c.c.e) / 2,
        w: c.c.e, h: c.c.e, e: c.c.e, cell: c.cw
      });
      x += c.cw + GAP + lead;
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
function bandLayout(plans, bandList) {
  var y = 0;
  /* The band LIST is passed in — `SECTION_BANDS` — and the THREE BODY fractions
     in it are still `PACK_BANDS`'s own: the zone module owns the order and the
     fractions of the bag's body, and this file only inserts the four
     compartment strips between them (see `SECTION_BANDS`). A hand-written copy
     of the body fractions here would be a second thing that can drift. */
  return (bandList || PACK_BANDS || []).map(function (b) {
    var plan = plans[b.zone];
    var want = plan ? plan.contentH + CAP_H + 2 + V_PAD : 0;
    /* THE BAG GROWS TO CONTAIN WHAT IS PACKED IN IT. `BAND_MAX` used to cap a
       band, and everything above the cap was still PLACED by `placeBand` — so a
       zone holding more gear than 240px of wall drew its surplus ABOVE the bag's
       own top edge: outside the shell, floating in mid-air, clipped by the
       stage. Measured on the served app at 44 rows in one zone: 10 of 45 items
       drawn outside the pack, and the only signal a dashed amber border. An
       item drawn outside the bag is a LIE about where the gear is, and the whole
       point of this figure is where the gear is.
       So the cap is gone and `h` is the band the contents actually need. The
       bandLayout comment already promised this ("a bag taller than the scene
        * scrolls rather than being silently clipped by it, up to the stage cap") and `--glm-bh` drives
       the stage height, so the scene grows with the bag rather than clipping it.
       `overflow` now means the honest thing: the contents need more than the
       band's declared SHARE — which is guidance the reader can act on, not a
       rendering failure. */
    var h = Math.max(Math.round(BODY_H_FLOOR * b.fraction), want);
    var o = { zone: b.zone, y: y, h: h, plan: plan, overflow: want > Math.round(BODY_H_FLOOR * b.fraction) + 1 };
    y += h;
    return o;
  });
}

/* The lens, in ONE place: it is pushed into the CSS (`--glm-persp`) and used by
   the tap-floor compensation below, so the two cannot describe different
   projections — which is how a 44px target renders at 42px on the far side.
   1000px, not 1400: the pack is only 118px deep, so a longer lens foreshortens
   the two faces by ~8% and the turn reads as a skew rather than a turn. */
var PERSPECTIVE = 1000;
function projectedScale(z) { return PERSPECTIVE / (PERSPECTIVE - z); }
function hitPxFor(z) { return Math.ceil(MIN_HIT / projectedScale(z)); }

/** The conforming texture. HORIZONTAL on purpose: the shell's own wireframe is a
 *  set of edges, so a diagonal pattern would read as more of the bag rather than
 *  as an item. Horizontal banding across a full-width layer reads as loose fill. */
function fillTexture(col) {
  return 'repeating-linear-gradient(180deg, ' + col + '4d 0 1px, transparent 1px 6px), ' + col + '1f';
}

/* ══ THE LAYOUT, MEASURED ONCE ═════════════════════════════════════════════
   `CHIP_LAYOUT` is the ONE item layout: every surface that needs to know where a
   box ended up (the load centre, the guides, the hit targets) reads THIS array
   rather than re-deriving geometry, because two derivations of one layout is how
   the load centre and the figure come to disagree about the same bag. It is
   REPLACED on every render, never appended to. */
var CHIP_LAYOUT = [];
/* The bag's DERIVED height, published by the render rather than declared: a bag
   grows to fit its contents, so its height is a RESULT, and a reader that needs
   it (the load centre, as a % of the body) must ask after the render. */
var BODY_H = 0;
/* The load-centre band, as a BAND not a pass/fail. It is guidance (between the
   shoulder blades), while the centre itself is measured from the rows below. */
var COG_AIM = { top: 28, bottom: 52 };

/** The label a box can carry at its own edge length. Returns null rather than a
 *  clipped word: "Headlamp" cut to "eadlam" is worse than no label, and the row
 *  list plus the readout carry the full name either way. */
function fitLabel(name, w, h) {
  var sizes = [7.5, 7, 6.5, 6, 5.5, 5];
  for (var i = 0; i < sizes.length; i++) {
    var fs = sizes[i], maxW = w - 6, per = Math.floor(maxW / (fs * 0.55));
    if (per < 3) continue;
    var lines = wrapTo(name, per, 3);
    if (!lines) continue;
    var widest = 0;
    lines.forEach(function (l) { if (l.length > widest) widest = l.length; });
    if (widest * fs * 0.55 > maxW + 0.6) continue;
    if (lines.length * (fs + 1.2) > h - 4) continue;
    return { fs: fs, lines: lines };
  }
  return null;
}
/** Wrap on spaces; a word longer than a line is truncated with an ellipsis. */
function wrapTo(name, per, maxLines) {
  var words = String(name).split(/\s+/), out = [], cur = '';
  for (var i = 0; i < words.length; i++) {
    var w = words[i];
    if (w.length > per) {
      if (cur) { out.push(cur); cur = ''; }
      out.push(w.slice(0, Math.max(1, per - 1)) + '\u2026');
      continue;
    }
    var next = cur ? cur + ' ' + w : w;
    if (next.length <= per) cur = next;
    else { if (cur) out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  return out.length <= maxLines ? out : null;
}

/** The mass-weighted vertical centre of the items, as a % of the body height
 *  from the TOP. A real number from the user's own rows. Says "body" because the
 *  four attachment zones ride beside the pack and the app stores no height for a
 *  pocket, so including them would be inventing one. */
function loadCentre() {
  var sum = 0, w = 0;
  CHIP_LAYOUT.forEach(function (c) {
    if (!(c.row.weightG > 0)) return;
    sum += c.row.weightG * (c.y + c.h / 2);
    w += c.row.weightG;
  });
  if (!w || !BODY_H) return null;
  return Math.max(0, Math.min(100, Math.round(sum / w / BODY_H * 100)));
}

/** The body ZONE that owns the most of `\u03a3 weight \u00d7 height` \u2014 an
 *  ATTRIBUTION, so the header can say WHY the measured centre lands where it
 *  does. It is NOT a verdict: the checks still do not grade the centre, because
 *  the app has no torso to judge against and a height verdict would fight the
 *  module's own `food -> base` decision. Named by zone so it reads the same
 *  whether the centre is too low or too high. */
function cogDriver() {
  var byZone = {}, total = 0;
  CHIP_LAYOUT.forEach(function (c) {
    if (!(c.row.weightG > 0)) return;
    var mom = c.row.weightG * (c.y + c.h / 2);
    byZone[c.zone] = (byZone[c.zone] || 0) + mom;
    total += mom;
  });
  if (!total) return null;
  var best = null, bestM = -1;
  Object.keys(byZone).forEach(function (z) { if (byZone[z] > bestM) { bestM = byZone[z]; best = z; } });
  return best || null;
}

function kgOfZone(m, zone) { return (m.byZone[zone] || { g: 0 }).g || 0; }

/** The PLAIN-TEXT sentence a chip carries: `name · weight · zone`.
 *
 *  It is a function rather than an inline concatenation because it is the SAME
 *  sentence in four places (the item's `title` and `aria-label`, the attachment
 *  chip's `title` and `aria-label`), and a text attribute is TEXT: composing it
 *  once, here, keeps the value and the escaping at the attribute boundary
 *  separately visible instead of mixed together four times. Every argument is a
 *  row name, a formatted weight or a dictionary word \u2014 never markup. */
function chipTitle(name, weight, zone) {
  return name + ' \u00b7 ' + weight + ' \u00b7 ' + zoneLabel(zone);
}
/** The distribution segment's own title, for the same reason. */
function zoneShareTitle(zone, g) {
  return zoneLabel(zone) + ' ' + fmtKg(g) + ' \u00b7 ' + Math.round(g) + ' g';
}
/** And the SPOKEN name: commas, because a screen reader reads a comma as a pause
 *  and a middot as nothing at all. A row with no known weight says so in words
 *  rather than reading "0 grams" as a measurement. */
function chipAria(name, known, weight, zone) {
  return name + ', ' + zoneLabel(zone) + ', ' +
    (known ? weight : _t('widget.gearPack.loadmap.noWeightKnown', 'no weight known'));
}
/** The WORN chip's two sentences, and they are separate from the pair above on
 *  purpose: a worn row is on your BODY, so it has no zone, and asking
 *  `zoneLabel` for one would print the fail-soft zone as though it had been
 *  decided. Same shape, truthful subject — and the subject is now the PART of
 *  the body the layer belongs to ("on your feet"), because the chip is drawn
 *  against that part rather than floating in a rail beside the bag. */
function wornChipTitle(name, weight, region) {
  return name + ' \u00b7 ' + weight + ' \u00b7 ' + bodyRegionPhrase(region);
}
function wornChipAria(name, known, weight, region) {
  return name + ', ' + bodyRegionPhrase(region) + ', ' +
    (known ? weight : _t('widget.gearPack.loadmap.noWeightKnown', 'no weight known'));
}

/* ── WHERE ON THE BODY A WORN ITEM SITS ────────────────────────────────────
   The figure draws the clothes ON a person, grouped by the part each one is
   worn on, so the ITEM'S OWN LAYER is the only thing that can answer "which
   part". ONE table, consulted by ONE function, and every consumer reads that
   one answer: the chip's `data-body`, the leader line the stylesheet hangs off
   it, the region order down the figure, and the spoken name.

   The fallback is the TORSO rather than the head or the feet. Torso is the
   largest region and the one a layerless row belongs to — a ghost with no
   closet twin has no layer at all, and dropping it off the figure entirely
   would hide a worn item, which is the exact failure this whole surface exists
   to prevent.

   `head`/`hat`/`beanie`/`cap` are not layer keys the engine ships today; they
   are here because a worn row's layer is whatever `_layer()` decided, and the
   one place that answer is turned into a body part is this table. */
var BODY_REGIONS = ['head', 'torso', 'hands', 'legs', 'feet'];
var REGION_BY_LAYER = {
  head: 'head', hat: 'head', beanie: 'head', cap: 'head',
  active: 'torso', insulation: 'torso', shell: 'torso', accessory: 'torso',
  gloves: 'hands',
  bottom: 'legs',
  socks: 'feet', shoes: 'feet'
};
function bodyRegion(row) {
  var k = String((row && row.layer) || '').trim().toLowerCase();
  return REGION_BY_LAYER[k] || 'torso';
}
/** The region's name as a person says it: "on your head", "on your feet".
 *
 *  The fallback is the OLD phrase rather than the region id, so a region this
 *  dictionary has no word for still describes a worn row correctly instead of
 *  printing `body_torso` at a screen reader. */
function bodyRegionPhrase(region) {
  return _t('widget.gearPack.loadmap.body_' + region,
    _t('widget.gearPack.loadmap.wornOnBody', 'worn on body'));
}

/** THE PACK'S OWN OUTLINE, in ONE place, for ONE reason: BOTH planes draw it.
 *
 *  The front plane draws it as the pack; the back plane draws the SAME path as
 *  the pack's spine. Two copies of a 20-point path is two bags that can drift,
 *  and the taper is the whole reason the shell reads as a pack rather than a
 *  rectangle (see the shape note in `packSceneHtml`). */
var PACK_SHELL = 'M50,18 C54,2 186,2 190,18 C206,54 212,110 212,152 C212,200 206,250 194,278 '
  + 'C188,294 176,300 160,300 L80,300 C64,300 52,294 46,278 C34,250 28,200 28,152 '
  + 'C28,110 34,54 50,18 Z';
/** The SHELL is the fixed outer taper (240\u00d7300, never stretches).
 *  The LOAD (bands + items) scales with contents height inside it.
 *  P1: shell is drawn with `meet` so it stays proportional at every bag height.
 *  P2: the interior silhouette (`PACK_SIL`) is what scales with `b.h`.
 *  The two share the same outline so the shell\u2019s inner edge IS the load\u2019s outer
 *  boundary \u2014 there is no gap between "bag" and "what is in it". */
var PACK_SIL = 'M50,18 C54,2 186,2 190,18 C206,54 212,110 212,152 C212,200 206,250 194,278 '
  + 'C188,294 176,300 160,300 L80,300 C64,300 52,294 46,278 C34,250 28,200 28,152 '
  + 'C28,110 34,54 50,18 Z';

/**
 * THE SCENE. One renderer, orbitable, sized from its own contents.
 *
 * The stage's height is the BAG's height, so a full pack makes a taller scene
 * rather than a clipped one, up to the scene cap — past that the scene SCROLLS
 * rather than clipping or growing without bound. The anti-clipping rule stays
 * structural: there is no fixed box the bag has to fit inside.
 */
/** The zone controls: the distribution tabs, the seg buttons, the aside heads,
 *  and the four keys drawn ON the bag. One list, two readers (the click
 *  delegation and the `aria-pressed` pass). */
var THE_ZONE_CONTROLS = '.glm-tab[data-zone], .glm-seg[data-zone]';

/** THE VIEW THE MAP OPENS ON, and the angle `Reset view` returns to. Named at
 *  module scope because THREE places have to agree about it: the HUD's own
 *  markup (which paints a pressed button before `_wire` can correct it), the
 *  orbit's starting angle, and the reset.
 *
 *  It is `angled`, NOT `front`, and that is the fix for a real report: "the
 *  backpack is no longer 3D \u2014 it looks 2D, but the user can rotate it". A
 *  head-on silhouette of a pack IS flat, however much volume the markup draws
 *  behind it: at yaw 0 the loft planes are edge-on and the lit and dark rim edges
 *  collapse onto the outline, so the depth this scene builds stayed invisible
 *  until the reader happened to drag. Opening at a three-quarter angle puts the
 *  volume on the FIRST paint; `front` stays one tap away for the reader who wants
 *  the flat diagram (and its full-size tap cells \u2014 see `hitPxFor`).
 *
 *  Not persisted: every new open starts from this same angle, because it is the
 *  scene's resting pose rather than a preference. */
var DEFAULT_VIEW = 'angled';

/**
 * Crown items peeking above the collar. When `m.byZone.crown` has rows, one or
 * two small silhouettes sit above the collar line (at the collar's own y13,
 * centered on the bag), tinted with the crown zone hue so they match the chips
 * beside the bag. A stylized hint rather than a placement — the actual crown items
 * are inside the bag, drawn by the bands. Zero-sized when the crown is empty.
 */
function crownPeekHtml(m) {
  var bucket = (m && m.byZone && m.byZone.crown) || { rows: [] };
  var rows = bucket.rows || [];
  if (!rows.length) return '';
  var col = COLORS.crown;
  var peek = [];
  /* Show up to two crowns: the heaviest item as a small rounded rect above the
     collar, and if there is a second, a thinner one beside/behind it. Both keep
     the item's taper (cube-root of mass, floored) so a heavy shell reads fuller
     than a light hat. */
  var maxG = 1;
  rows.forEach(function (r) { if (r.weightG > maxG) maxG = r.weightG; });
  var shown = rows.slice(0, 2);
  shown.forEach(function (r, i) {
    var sz = Math.max(8, Math.round(16 * Math.cbrt(Math.max(r.weightG, 0) / maxG)));
    var x = 120 + (i === 1 ? -sz - 3 : -sz / 2);
    var y = 2;
    peek.push('<rect x="' + x + '" y="' + y + '" width="' + sz + '" height="' + (sz * 0.7) + '" rx="' + Math.max(2, sz / 3) + '" '
      + 'fill="' + col + '30" stroke="' + col + 'B0" stroke-width="1"/>');
  });
  return peek.join('');
}

/* ZONE LABELS — a PERSISTED view preference, not a render decision.
 *
 * Default is ON: the captions are how the model names its own compartments, so a
 * reader who never touches the toggle still learns what Lid / Crown / Core /
 * Base / Side / Belt mean. The key is a LITERAL (the same rule the card keys
 * follow): the namespace audit and any grep read the source, and a string-built
 * key is invisible to both.
 */
var ZONE_LABELS_KEY = 'td_glm_zone_labels';
function zoneLabelsOn() {
  try {
    var v = (typeof globalThis !== 'undefined' && globalThis.localStorage)
      ? globalThis.localStorage.getItem(ZONE_LABELS_KEY) : null;
    return v !== '0';
  } catch (_) { return true; }
}

/* MINIMALISTIC MODE — a persisted view preference for a stripped-down pack view:
 * inside mode, front view, weight heat on, zone labels off, and chrome/cards/notes
 * hidden. The key is a literal for audit/grep visibility. */
var MINIMAL_MODE_KEY = 'td_glm_minimal';
function isMinimalOn() {
  try {
    var v = (typeof globalThis !== 'undefined' && globalThis.localStorage)
      ? globalThis.localStorage.getItem(MINIMAL_MODE_KEY) : null;
    // Default ON for new users; explicit '0' opts out.
    return v !== '0';
  } catch (_) { return true; }
}
function setMinimalOn(on) {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      globalThis.localStorage.setItem(MINIMAL_MODE_KEY, on ? '1' : '0');
    }
  } catch (_) { /* no storage */ }
}

var VIEW_ANGLE_KEY = 'td_glm_view_angle';
function readViewAngle() {
  try {
    var v = (typeof globalThis !== 'undefined' && globalThis.localStorage)
      ? globalThis.localStorage.getItem(VIEW_ANGLE_KEY) : null;
    return (v === 'front' || v === 'angled' || v === 'side') ? v : '';
  } catch (_) { return ''; }
}
function saveViewAngle(name) {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage &&
        (name === 'front' || name === 'angled' || name === 'side')) {
      globalThis.localStorage.setItem(VIEW_ANGLE_KEY, name);
    }
  } catch (_) { /* no storage */ }
}

function packSceneHtml(m, state) {
  /* ONE source for the box: the JS constants are pushed into the CSS custom
     properties, so the layout maths and the CSS geometry cannot describe
     different packs. */
  var maxG = 1;
  m.rows.forEach(function (r) { if (r.weightG > maxG) maxG = r.weightG; });
  var innerW = BODY_W - H_PAD * 2;
  var plans = {};
  /* EVERY zone is planned for the same stack — see `SECTION_BANDS`: a side
     pocket's bottle is laid out by the same engine as a quilt in the base, so
     it cannot be drawn anywhere the bag is not. */
  SECTION_ZONES.forEach(function (z) { plans[z] = planBand((m.byZone[z] || {}).rows || [], innerW, maxG, z); });
  var bands = bandLayout(plans, SECTION_BANDS);
  var bodyH = Math.max(bands.reduce(function (a, b) { return a + b.h; }, 0), 120);
  BODY_H = bodyH;

  var minimal = !!(state && state.minimal);
  var zoneLabels = minimal ? false : zoneLabelsOn();
  var view = minimal ? 'front' : (readViewAngle() || DEFAULT_VIEW);
  var heatOn = minimal ? false : (state && state.heat === true);
  var out = '<div class="glmpack' + (minimal ? ' glm--minimal' : '') + '" data-mode="' + (minimal ? 'inside' : state.mode) + '" data-zone-labels="' +
    (zoneLabels ? '1' : '0') + '"' + (heatOn ? ' data-heat="1"' : '') + '>';
  /* THE HUD IS OUTSIDE THE SCROLLER (user request: "when zooming in or out, the
     huds should remain in place"). The stage IS the scroll container — a zoom
     grows its scrollable area — and an absolutely positioned child of a scroll
     container scrolls with the content. This wrapper is not a scroller, so the
     hint and both HUD rows stay pinned to its edges while the bag moves under
     them. The stage keeps its own height/overflow/container-type, so the print
     sheet's bag-plus-attachments arithmetic is untouched. */
  /* `position:relative` is INLINE as well as in the sheet: the HUD's pinning
     depends on this wrapper being the containing block, and a stale cached
     stylesheet (the sheet is injected once per page) would otherwise let the
     still-positioned STAGE become the anchor again — which is the exact bug. */
  out += '<div class="glmpack-viewport" style="position:relative">';
  out += '<div class="glmpack-stage" tabindex="0" role="application" aria-label="' +
    _esc(_t('widget.gearPack.loadmap.orbitLabel', 'Pack view. Arrow keys rotate, plus and minus zoom, 0 resets.')) +
    '" style="--glm-bh:' + bodyH + 'px;--glm-bw:' + BODY_W +
    'px;--glm-pd:' + PACK_D + 'px;--glm-persp:' + PERSPECTIVE +
    /* The cinched front plane, pushed into the CSS so the band's front face and
       the far-face offset below cannot describe a different depth than the JS
       constant. */
    'px;--glm-cinch-z:' + CINCH_Z + 'px">';
  /* The rig is `pointer-events: none` (see the stylesheet): an item can sit
     BEHIND the rig's own plane once it turns, and a plain div is hit-testable
     across its whole box, so the rig would otherwise swallow those clicks. */
  out += '<div class="glmpack-rig">';

  /* ── THE PACK ITSELF: ONE silhouette layer ───────────────────────────────
     Its DEPTH is the MODE's decision, not a display toggle.

     · `Outside` draws it on the FRONT plane \u2014 that is the pack you are looking
       at, complete with its lid, pocket and straps.
     · `Both` draws the SAME drawing on the BACK plane, BEHIND the items. The lid,
       the panel seams and the compression straps are then read around and behind
       the gear, and nothing can cross a label, because a mark 118px behind a chip
       is pulled AWAY from it by the perspective rather than toward it.
     · `Inside` hides it with the rest of the shell (`.only-outside`).

     That depth rule is the whole reason the decorations used to be switched OFF
     in `Both` (user report: "the both figure shows only inside doesn't show the
     backpack figure"): a pack drawn full-strength on the FRONT plane really did
     sit its straps and pocket over the chips. Moving the pack behind the
     contents is the honest fix; hiding the pack was not.

     ONE drawing, too. The old build split "the pack" between the outer face
     (lid, pocket, straps) and the back face (shoulder straps), so the two halves
     could never be read together. This single SVG carries the body, the lid, the
     haul loop, the panel and the edge straps; the shoulder straps stay on the
     SPINE face below, because that is where they physically are.

     The SHAPE answers the second half of the report ("it looks like a backpack
     but it is very square"): a tapered, rounded body \u2014 narrower at the
     shoulders, widest across the middle, drawn back in at the base \u2014 with a
     lid seam that CURVES rather than a straight line across the top. The front
     panel is an OUTLINE, never a fill, so it reads as a seam instead of the
     unexplained grey block the old filled lid/pocket made.

     The silhouette carries no placement claim: "this item is inside the bag" is
     stated by the bands and the front outline, so the shell does not have to
     contain the content box to the pixel \u2014 it has to READ as the pack those
     contents are in. */
  out += '<div class="glmpack-shell only-outside" data-part="outside">';
  /* The TAPER is the shape, so it is stated in numbers, measured on the\.\*\* 
     built app. The old outline was `M30,0 H210 … H40` \u2014 two nearly-straight
     verticals 180px apart at the top and 160px at the bottom, i.e. a rounded
     RECTANGLE, which is exactly the "very square" report. This one goes:
       · 140px across the SHOULDERS (x 50\u2013190) \u2014 a roll-top is the narrowest
         part of a pack, and a flat 180px top is what made it read as a box;
       · 184px across the WIDEST point (x 28\u2013212) at y 152 \u2014 the load, low;
       · 148px at the BASE corners (x 46\u2013194), so it is drawn back IN;
     and the top is a DOME, not a straight line. A `preserveAspectRatio="none"`
     stretch to the pack's box distorts the radii with the box, which is what
     keeps the taper proportional at every contents height. */
  out += '<div class="glmpack-shellart"><svg viewBox="0 0 240 300" preserveAspectRatio="none" aria-hidden="true" focusable="false">'
    /* DETAILS LAYER. The silhouette + gradient stay `none` (it must stretch, it is
       the volume cue); the buckles, straps, pockets, collar and daisy chain move
       into a second pass drawn in the SAME stretched coordinates so they scale
       uniformly with the bag rather than tracking a fixed viewBox. The detail path
       endpoints come from `bodyW`/`bodyH`/`packW`/`packH`, which `packSceneHtml`
       already knows, so the numbers cannot drift from the figure. (P1.) */
    + '<g class="glmpack-details">'
    /* THE SKIN IS SHADED, and that is half of what makes the bag read as a SOLID
       at rest. A flat 3.5% wash inside a wireframe is a DRAWING of a bag: it has
       an outline and no surface, so no amount of `translateZ` behind it can make
       the object it belongs to look lit (user report: "the backpack is no longer
       in 3d, it looks like 2d but the user can rotate"). The gradient runs
       light-at-the-top to dark-at-the-base, the way a pack under the sky does,
       and it is the SAME path the spine draws — one silhouette, two lit faces.
       `userSpaceOnUse` would pin the ramp to the viewBox; the default
       objectBoundingBox ramp follows the stretched box, which is what keeps the
       shading proportional at every contents height. */
    + '<defs><linearGradient id="glm-skin" x1="0" y1="0" x2="0" y2="1">'
    + '<stop offset="0" stop-color="rgba(255,255,255,0.13)"/>'
    + '<stop offset="0.42" stop-color="rgba(255,255,255,0.055)"/>'
    + '<stop offset="0.78" stop-color="rgba(3,7,18,0.28)"/>'
    + '<stop offset="1" stop-color="rgba(3,7,18,0.46)"/>'
    // Ripstop overlay: subtle diamond grid so the bag reads as woven nylon, not moulded plastic (P3).
    // Clipped to the silhouette by the shared path so it cannot escape the stroke; kept very
    // low-opacity so it reads as texture, not as a second surface.
    + '<pattern id="glm-ripstop" x="0" y="0" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
    + '<rect width="6" height="6" fill="rgba(255,255,255,0.012)"/>'
    + '<path d="M0,0 L6,6 M6,0 L0,6" stroke="rgba(255,255,255,0.05)" stroke-width="0.5" fill="none"/>'
    + '</pattern></defs>'
    /* THE SHELL: the fixed outer taper, drawn with `meet` so it stays proportional
       at every bag height (P1). It is the bag's own shape \u2014 the tapered dome \u2014
       and it does NOT stretch with the load. Two passes: the lit gradient face and
       the ripstop texture, both clipped to the shell outline. */
    + '<path d="' + PACK_SHELL + '" '
    + 'fill="url(#glm-skin)" stroke="rgba(255,255,255,0.34)" stroke-width="2"/>'
    + '<path d="' + PACK_SHELL + '" fill="url(#glm-ripstop)" stroke="none" opacity="0.7"/>'
    /* PANEL SEAM SHADOW. A soft shadow along the curved front-panel seam (the line
       at y≈116) so the panel reads as a sewn-on piece of fabric rather than the
       bag being drawn with one continuous surface. Clipped to the front-panel
       outline region, placed a few px below the seam so the shadow falls on the
       body of the pack. */
    /* PANEL SEAM SHADOW. A soft shadow along the curved front-panel seam (the line
       at y≈116) so the panel reads as a sewn-on piece of fabric rather than the
       bag being drawn with one continuous surface. Clipped to the front-panel
       outline region, placed a few px below the seam so the shadow falls on the
       body of the pack. */
    /* THE FRONT PANEL IS AN OUTLINE, and it TAPERS with the body: a straight
       rounded rect inside a tapered shell is the "two objects" tell.
       A soft shadow line just below the seam (y≈116→119) so the panel edge has
       thickness and reads as sewn-on fabric, not one continuous molded surface (P3). */
    + '<path d="M52,116 C52,110 56,106 62,106 H178 C184,106 188,110 188,116 C190,166 189,214 186,240 C185,248 180,252 172,252 H68 C60,252 55,248 54,240 C51,214 50,166 52,116 Z" fill="#ffffff06" stroke="none"/>'
    + '<path d="M52,119 C52,113 56,109 62,109 H178 C184,109 188,113 188,119 C190,169 189,217 186,243 C185,251 180,255 172,255 H68 C60,255 55,251 54,247 C51,217 50,169 52,119 Z" fill="none" stroke="rgba(3,7,18,0.16)" stroke-width="3" stroke-linecap="round" opacity="0.55"/>'
    /* THE LOAD INTERIOR: the silhouette that scales with contents height (P2).
    /* THE LOAD INTERIOR: the silhouette that scales with contents height (P2).
       Drawn between the shell's top (y18) and bottom (y300) edges, scaled to
       `b.h` so a fuller bag looks fuller and a light one looks light. Same path
       as the shell so the interior fills the shell exactly \u2014 no gap, no overlap.
       The gradient is the SAME ramp, so the load reads as the bag's own surface
       rather than a sticker on top of it. */
    + '<path d="' + PACK_SIL + '" fill="url(#glm-skin)" stroke="none" opacity="0.55"/>'
    /* THE NEAR EDGE, lit. A solid's silhouette is brightest where its surface
       turns toward the viewer, and with one flat wash the taper reads as a
       stencil cut from paper. This is the same path again, clipped to the left
       half by the gradient, so the highlight cannot escape the silhouette. */
    + '<path d="' + PACK_SHELL + '" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1"/>'
    + '<path d="M50,26 C36,64 30,110 30,152 C30,198 38,248 48,278" fill="none" '
    + 'stroke="rgba(255,255,255,0.22)" stroke-width="3" stroke-linecap="round"/>'
    + '<path d="M190,26 C204,64 210,110 210,152 C210,198 202,248 192,278" fill="none" '
    + 'stroke="rgba(0,0,0,0.30)" stroke-width="3" stroke-linecap="round"/>'
    + '<path d="M32,50 Q120,66 208,50" fill="none" stroke="rgba(255,255,255,0.26)" stroke-width="2.4"/>'
    + '<path d="M33,58 Q120,74 207,58" fill="none" stroke="rgba(0,0,0,0.22)" stroke-width="2"/>'
    /* ROLL-TOP COLLAR. The haul loop IS the roll-top arc; here it is drawn as a
       collar with three fold ticks so the pack reads as a roll-top rather than a
       lid drawn on with a line. The arc is `meet` in the details layer (below) so
       it never squashes on a short pack, but since it is already near the top of
       the 240\u00d7300 viewBox and only 32\u00d713 units, the current `none` stretch is
       mild here \u2014 the collar is a small accent, not a measured feature. */
    + '<g class="_glmpack-collar">'
    + '<path d="M104,13 Q120,3 136,13" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2.4" stroke-linecap="round"/>'
    + '<g fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1.1" stroke-linecap="round">'
    + '<path d="M112,13 L112,9"/><path d="M120,13 L120,7"/><path d="M128,13 L128,9"/></g>'
    + '</g>'
    /* CROWNS ABOVE THE COLLAR. When the crown zone has items, one or two small
       silhouettes sit above the collar line so the crown's contents read as
       visible outside the bag \u2014 currently the crown reads as "whatever is on top
       inside", with nothing shown. The silhouettes reuse the item colour (the zone
       hue) so they match the chips beside the bag, and are drawn at the collar's
       own coordinates so they track the taper. They are a stylized hint, not a
       placement — the actual crown items are inside the bag, drawn by the bands. */
    + '<g class="_glmpack-crown-peek">' + crownPeekHtml(m) + '</g>'
    /* The front panel is an OUTLINE, and it TAPERS with the body: a straight
       rounded rect inside a tapered shell is the "two objects" tell. */
    + '<path d="M52,116 C52,110 56,106 62,106 H178 C184,106 188,110 188,116 C190,166 189,214 186,240 '
    + 'C185,248 180,252 172,252 H68 C60,252 55,248 54,240 C51,214 50,166 52,116 Z" '
    + 'fill="none" stroke="rgba(255,255,255,0.13)" stroke-width="1.6"/>'
    /* Compression straps, CURVED so they follow the taper \u2014 four straight bars
       read as a shipping crate. Each crosses the shell edge to the buckles. */
    + '<g stroke="rgba(255,255,255,0.20)" stroke-width="5" stroke-linecap="round" fill="none">'
    + '<path d="M22,120 Q60,114 96,120"/><path d="M144,120 Q180,114 218,120"/>'
    + '<path d="M22,206 Q60,212 96,206"/><path d="M144,206 Q180,212 218,206"/></g>'
    + '<g fill="rgba(255,255,255,0.26)">'
    + '<rect x="42" y="112" width="13" height="16" rx="3"/><rect x="185" y="112" width="13" height="16" rx="3"/>'
    + '<rect x="42" y="198" width="13" height="16" rx="3"/><rect x="185" y="198" width="13" height="16" rx="3"/></g>'
    + '<rect x="196" y="146" width="24" height="92" rx="10" fill="rgba(251,191,36,0.10)" stroke="rgba(251,191,36,0.45)"/>'
    + '<g stroke="rgba(251,191,36,0.10)" stroke-width="0.7">'
    + '<path d="M200,150 L216,150 M200,158 L216,158 M200,166 L216,166 M200,174 L216,174 M200,182 L216,182 M200,190 L216,190 M200,206 L216,206 M200,214 L216,214 M200,222 L216,222 M200,230 L216,230"/>'
    + '</g>'
    /* ITS MIRROR. The scene drew ONE side pocket, on the right, which reads as a
       pack with a pocket on one side rather than a `side` zone — and the ZONE is
       both sides (a bottle goes in either). Drawn from the same rect reflected
       about x=120, so the two cannot describe different pockets. The mesh cross-
       hatch makes both read as stretch woven rather than solid plastic (P3). */
    + '<rect x="20" y="146" width="24" height="92" rx="10" fill="rgba(251,191,36,0.10)" stroke="rgba(251,191,36,0.45)"/>'
    + '<g stroke="rgba(251,191,36,0.10)" stroke-width="0.7">'
    + '<path d="M24,150 L40,150 M24,158 L40,158 M24,166 L40,166 M24,174 L40,174 M24,182 L40,182 M24,190 L40,190 M24,206 L40,206 M24,214 L40,214 M24,222 L40,222 M24,230 L40,230"/>'
    + '</g>'
    /* THE HIP BELT. The pack had no belt drawn at all, so the `belt` zone — the
       one the aside column already lists — had no place on the figure. A band
       across the base with two buckles, tinted with the zone's own colour and
       mirrored like the pockets above. */
    + '<g>'
    + '<path d="M44,270 Q120,286 196,270" fill="none" stroke="rgba(196,181,253,0.55)" stroke-width="7" stroke-linecap="round"/>'
    + '<path d="M44,270 Q120,286 196,270" fill="none" stroke="rgba(196,181,253,0.22)" stroke-width="13" stroke-linecap="round"/>'
    /* HIP BELT WINGS. Two short wing shapes at the buckle so the belt reads as a
       wrap-around hip belt rather than a band painted across the base. Drawn as two
       small filled triangles/slivers just outside the buckle, one each side. */
    + '<path d="M105,278 L96,272 L96,284 Z" fill="rgba(196,181,253,0.35)" stroke="none"/>'
    + '<path d="M135,278 L144,272 L144,284 Z" fill="rgba(196,181,253,0.35)" stroke="none"/>'
    + '<g fill="rgba(196,181,253,0.55)"><rect x="105" y="272" width="30" height="13" rx="4" /></g></g>'
    /* THE OUTSIDE LASH POINTS: the daisy chain a strap threads through. Four
       loops down the front panel, in the `outside` zone's own colour. */
    + '<g fill="none" stroke="rgba(100,116,139,0.75)" stroke-width="2.2" stroke-linecap="round">'
    + '<path d="M74,132 h13"/><path d="M74,158 h13"/><path d="M74,184 h13"/><path d="M74,210 h13"/></g>'
    + '</g></svg></div>';
  /* THE BAG'S OWN VOLUME. Two planes through the depth made a drawing that
     rotates: the silhouette and the spine are parallel, so turning the pack
     separated two flat cards and showed nothing of the bag between them.
     A LOFT — the same silhouette repeated at decreasing depth — is its side
     wall, drawn from the shape the bag already has, so the object the loft
     describes is the tapered pack rather than a box around one (the crate report
     the faces were deleted for). It rides `.glmpack-shell`, not the shellart
     plane, so it spans the DEPTH instead of moving with the mode. */
  out += packLoftHtml(state);
  /* The spine panel \u2014 the face the pack is against, plus the shoulder straps,
     which live here because a shoulder strap is on the BACK of a pack. It is at
     `-pd/2` in every mode, so it is behind the items in `Both` and cannot cross a
     label there.

     IT DRAWS THE SAME OUTLINE AS THE FRONT, and that is a FIX, not a flourish.
     This face used to be a filled 240\u00d7300 `rx=14` RECTANGLE, and so were the
     four side faces: between them the scene painted a filled BOX, and a filled
     box painted around a tapered silhouette reads as the silhouette floating
     inside a crate (user report: "do not show the cube that surrounds the
     backpack as that makes the backpack look like a cube"). The box is GONE \u2014
     there is no `glmpack-f-outer/left/right/top/bottom` any more, and this plane
     is unfilled outline only, so nothing is drawn around the pack except the
     pack. What is left of the box is its `translateZ` placement, which is what
     actually gives the scene depth. */
  out += '<div class="glmpack-face glmpack-f-back"><svg viewBox="0 0 240 300" preserveAspectRatio="none" aria-hidden="true" focusable="false">'
    + '<path d="' + PACK_SIL + '" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="2"/>'
    + '<line x1="120" y1="26" x2="120" y2="282" stroke="rgba(6,182,212,0.5)" stroke-width="1" stroke-dasharray="5 5"/>'
    + '<g fill="none" stroke="rgba(6,182,212,0.75)" stroke-width="11" stroke-linecap="round">'
    + '<path d="M62,10 Q20,74 14,168"/><path d="M178,10 Q220,74 226,168"/></g>'
    /* STERNUM STRAP. A short bridge between the two shoulder straps across the upper
       chest, so they read as a pair of straps rather than two disconnected arcs.
       Drawn on the back/spine face at the point where the straps would meet (about
       y50, between x62 and x178 in the stretched viewBox). */
    + '<path d="M62,50 Q120,44 178,50" fill="none" stroke="rgba(6,182,212,0.55)" stroke-width="6" stroke-linecap="round"/>'
    + '<path d="M62,50 Q120,44 178,50" fill="none" stroke="rgba(3,7,18,0.18)" stroke-width="2" stroke-linecap="round"/>'
    + '<g fill="none" stroke="rgba(6,182,212,0.30)" stroke-width="1.5">'
    + '<path d="M62,10 Q20,74 14,168" stroke-dasharray="4 4"/><path d="M178,10 Q220,74 226,168" stroke-dasharray="4 4"/></g>'
    + '</g></svg></div>';
  out += '</div>';

  /* The slabs and the items. A band is drawn on BOTH the near and the far face,
     so turning the pack separates the two rectangles and the band reads as a
     slab with thickness — a single rectangle stays a flat sticker. Each is NAMED
     with its own weight and share, and drawn even when empty: an unlabelled
     empty zone is a zone the reader never learns exists. */
  CHIP_LAYOUT = [];
  var derivable = derivableZones();
  var bandsOut = '<div class="glmpack-bands only-inside" data-part="inside">';
  /* ONE loop, because the caption needs the band's own DEPTHS before it can be
     placed. The slab, the caption and the items are one decision per band. */
  bands.forEach(function (b) {
    var bucket = m.byZone[b.zone] || { g: 0, n: 0, rows: [] };
    var col = COLORS[b.zone];
    var kg = bucket.g;
    var pct = m.totalG ? Math.round(kg / m.totalG * 100) : 0;
    var areaTop = b.y + CAP_H + 2, areaH = b.h - CAP_H - 2 - V_PAD;
    var boxes = placeBand(b.plan, areaTop, areaH);
    /* Ranked across SHAPES: the food bag outranks the quilt and takes the panel,
       whether it was drawn as a block or as a full-width layer. */
    boxes.sort(function (a, c) {
      return (c.row.weightG - a.row.weightG) || String(a.row.name).localeCompare(String(c.row.name));
    });
    /* THE ONE DEPTH, and the band's heaviest item, both resolved before anything
       is emitted: the caption is placed on the plane of the item it sits ABOVE
       (see below), so it has to know that z, and `data-heavy` has to name the
       heaviest row by WEIGHT rather than by position in this array \u2014 the array
       is ordered by lay-across first and then by row, so "index 0" stopped being
       "the heaviest" the moment the base started laying its blocks across the
       bottom. Ties keep the FIRST of equals, so the mark is deterministic. */
    var heavyName = null, heavyG = -1;
    boxes.forEach(function (bx) {
      if (bx.row.weightG > heavyG) { heavyG = bx.row.weightG; heavyName = bx.row.name; }
    });
    var placed = boxes.map(function (bx) {
      return { bx: bx, z: ITEM_Z, heavy: bx.row.name === heavyName };
    });
    var topZ = ITEM_Z;

    /* ONE element for BOTH faces. The pair was byte-identical apart from
       `data-face`, which only chose an opacity and a translateZ, so every band
       repeated its position, height, colour and gradient twice (measured: 6
       slabs for 3 zones). The far face is the `::after` below: it inherits
       `pointer-events` from the rig exactly as the sibling div did, and it
       moves by the near->far OFFSET rather than re-asserting both absolute
       positions, so the pair cannot drift apart. */
    /* THE SLACK, drawn at the bag's LOOSE front plane: the depth the compression
       straps close. The slab below is cinched onto the load, so without this the
       space the straps take up would simply be deleted rather than shown — which
       is the half of the report that a cinch alone does not answer. */
    bandsOut += '<div class="glmpack-slack" data-zone-slack="' + b.zone + '" ' +
      'style="top:' + b.y + 'px;height:' + b.h + 'px;color:' + col + '"></div>';
    bandsOut += '<div class="glmpack-slab" data-zone-slab="' + b.zone + '" ' +
      (b.overflow ? 'data-overflow="1" ' : '') +
      'style="top:' + b.y + 'px;height:' + b.h + 'px;color:' + col + ';' +
      'background:linear-gradient(180deg,' + col + '26,' + col + '0A)"></div>';
    /* THE CAPTION RIDES THE TOP ITEM'S PLANE, and that is the whole fix for the
       caption covering an item. A caption pinned to the front face of the bag
       (z = pd/2) and an item lying 100px deeper are pulled TOWARD each other by
       the perspective as the pack turns — measured on the served app: 0.7px of
       overlap head-on, 10px at 40°, with the crown caption sitting on the Rain
       Shell. At the SAME z the two cannot converge at any angle, and the top
       item is the only one the caption can ever reach. */
    bandsOut += '<div class="glmpack-band" data-zone-band="' + b.zone + '" ' +
      'style="top:' + b.y + 'px;height:' + b.h + 'px;color:' + col + '" aria-hidden="true">' +
      '<span class="glmpack-band-h" style="--glm-cap-z:' + topZ.toFixed(1) + 'px">' +
      _esc(zoneLabel(b.zone).toUpperCase()) +
      ' <b>' + _esc(fmtKg(kg)) + '</b> <i>' + pct + '%</i>' +
      /* A BAND THAT NEEDED MORE THAN ITS SHARE SAYS SO (audit follow-up: "a zone
         with many items still grows the bag without a ceiling"). The bag still
         grows — that is the honest fix, and drawing gear outside it was the old
         bug — but a band that had to push the bag taller is a fact the reader
         can act on, so it states it here instead of only being inferable from a
         tall stage. */
      (b.overflow
        ? ' <span class="glmpack-band-more" title="' +
          _esc(_t('widget.gearPack.loadmap.bandMoreTitle',
            'This zone needs more room than its share of the bag — the bag grew to fit it')) + '">' +
          _esc(_t('widget.gearPack.loadmap.bandMore', 'tight')) + '</span>'
        : '') +
      '</span></div>';

    /* The items \u2014 one per row, every row, none clipped. */
    placed.forEach(function (p) {
      var bx = p.bx;
      var c = { zone: b.zone, row: bx.row, w: bx.w, h: bx.h, shape: bx.shape, lay: bx.lay, heavy: p.heavy, x: bx.x + H_PAD, y: bx.y, z: p.z };
      CHIP_LAYOUT.push(c);
      bandsOut += itemHtml(c, state, col);
    });
    /* TWO KINDS OF EMPTY, stated in the band that is empty. A compartment the
       taxonomy CAN fill (`lid`, `side`, `outside`) is empty because nothing
       landed there; the `belt` is empty because nothing EVER will — it is a
       pocket the user fills by hand — and telling that user "nothing packed in
       this zone" blames them for a zone the app never fills either way. This is
       the note the aside column used to print, moved onto the part it is about:
       it rides the four attachment STRIPS only, because the body bands are the
       bag's own thirds and an empty crown is already stated by its weight. */
    /* Empty strips print no label (user request) — the zone band/header already
       communicates the state. */
  });
  /* The aim tag rides WITH the items, in front of them, because it has to be
     readable at the orientation the band exists for. It is RIGHT-aligned: the
     fill layers label from the left, and a left tag covered the one label it sat
     on. */
  // Aim tag removed per UX request (kept aim band as visual guide).
  bandsOut += '</div>';

  /* The guides are a BACKDROP: they sit BEHIND everything, so the aim band and
     the load-centre line annotate the stack without ever covering an item. They
     are built AFTER the items on purpose — the load centre is MEASURED from the
     layout the scene just produced, so reading it before the placement loop ran
     would draw the PREVIOUS render's centre on this one. The DOM order is still
     guides-first, because they are painted behind. */
  var cog = loadCentre();
  var cogZone = cogDriver();
  /* Published on the model so `subHtml` can quote the same measurement the
     figure drew, instead of re-deriving it from the row list. */
  m.cog = cog;
  m.cogZone = cogZone;
  var guides = '<div class="glmpack-guides only-inside" data-part="inside" aria-hidden="true">';
  guides += '<div class="glmpack-aimband" style="top:' + (COG_AIM.top / 100 * bodyH) + 'px;height:' +
    ((COG_AIM.bottom - COG_AIM.top) / 100 * bodyH) + 'px"></div>';
  if (cog != null) {
    guides += '<div class="glmpack-cogline" style="top:' + (cog / 100 * bodyH) + 'px"></div>';
    guides += '<div class="glmpack-cogdot" style="top:' + (cog / 100 * bodyH) + 'px;left:50%"></div>';
  }
  guides += '</div>';

  out += guides + bandsOut;
  out += '</div>';
  /* the RIG ends above; the STAGE ends here, BEFORE the hint and the HUD rows,
     which are the viewport's children (see the wrapper above) */
  out += '</div>';

  /* The HUD lives in SCREEN space, so it never rotates with the pack. The pack
     occupies the middle of the stage, so the controls live at its EDGES \u2014 and
     the keyboard hint takes the corner the readout vacated, because a reader who
     cannot drag needs to be told the arrows work. */
  out += '<p class="glmpack-hint">' +
    _esc(_t('widget.gearPack.loadmap.orbitHint', 'Drag to orbit \u00b7 arrows to rotate \u00b7 +/\u2212 to zoom')) + '</p>';
  /* The pressed button is `DEFAULT_VIEW`'s, not a literal: this markup is on
     screen before `_wire` runs, so a literal here would show the reader one view
     lit while the pack is drawn at another. */
  var minimalLabel = minimal
    ? _t('widget.gearPack.loadmap.minimalOff', 'Exit minimal')
    : _t('widget.gearPack.loadmap.minimalOn', 'Minimal');
  var viewSeg = minimal ? '' : ('<div class="glmpack-seg" role="group" aria-label="' +
    _esc(_t('widget.gearPack.loadmap.viewAngle', 'View angle')) + '">' +
    '<button type="button" data-view="front" aria-pressed="' + (view === 'front') + '">' + _esc(_t('widget.gearPack.loadmap.vFront', 'Front')) + '</button>' +
    '<button type="button" data-view="angled" aria-pressed="' + (view === 'angled') + '">' + _esc(_t('widget.gearPack.loadmap.vAngled', 'Angled')) + '</button>' +
    '<button type="button" data-view="side" aria-pressed="' + (view === 'side') + '">' + _esc(_t('widget.gearPack.loadmap.vSide', 'Side')) + '</button>' +
    '</div>');
  out += '<div class="glmpack-hud glmpack-hud-top">' + viewSeg;
  if (!minimal) {
    /* THE WEIGHT HEAT CUE (audit follow-up: "a weight heatmap toggle on the
       bands"). A toggle, not a mode: it answers "where is the mass" without
       changing the packing, so it must be reachable at any angle and easy to
       leave — `aria-pressed` states which one it is in. */
    out += '<button type="button" class="glmpack-heat" data-heat-toggle aria-pressed="' + (heatOn ? 'true' : 'false') + '" title="' +
      _esc(_t('widget.gearPack.loadmap.heatmapTitle', 'Colour the boxes by weight — heaviest is hottest')) + '">' +
      '<span aria-hidden="true">\uD83D\uDD25</span> ' + _esc(_t('widget.gearPack.loadmap.heatmap', 'Weight heat')) +
    '</button>' +
    /* ZONE LABELS (user request): the captions the model already draws for its
       compartments, behind their own toggle and PERSISTED ("persist it too").
       Same shape as the heat toggle — one attribute on the scene, no rebuild —
       so it cannot re-order the pack or reset the orbit. */
    '<button type="button" class="glmpack-heat" data-zone-labels-toggle aria-pressed="' +
      (zoneLabels ? 'true' : 'false') + '" title="' +
      _esc(_t('widget.gearPack.loadmap.zoneLabelsTitle',
        'Show the Lid, Crown, Core, Base, Side and Belt captions on the model')) + '">' +
      '<span aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0l-7-7A2 2 0 0 1 3 12.2V5a2 2 0 0 1 2-2h7.2a2 2 0 0 1 1.4.6l7 7a2 2 0 0 1 0 2.8z"></path><circle cx="7.5" cy="7.5" r="1.5"></circle></svg></span> ' +
      _esc(_t('widget.gearPack.loadmap.zoneLabels', 'Zone labels')) +
    '</button>';
  }
  out += '<button type="button" class="glmpack-heat" data-minimal-toggle aria-pressed="' + (minimal ? 'true' : 'false') + '" title="' +
      _esc(_t('widget.gearPack.loadmap.minimalTitle', 'Minimal view: inside mode, front view, zone labels off')) + '">' +
      '<span aria-hidden="true">\u25A3</span> ' + _esc(minimalLabel) +
    '</button></div>';
  out += '<div class="glmpack-hud glmpack-hud-bottom">';
  if (!minimal) {
    out += '<div class="glmpack-readout" role="status" aria-live="polite" data-readout>' +
      _esc(_t('widget.gearPack.loadmap.readoutIdle', 'Drag the pack to turn it. Nearest you is against your back. Pick an item to see where it goes.')) + '</div>';
  }
  out += '<div class="glmpack-zoomrow">';
  out += '<div class="glmpack-seg glmpack-zoom" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.zoom', 'Zoom')) + '">' +
    '<button type="button" data-zoom="-1" aria-label="' + _esc(_t('widget.gearPack.loadmap.zoomOut', 'Zoom out')) + '">\u2212</button>' +
    '<span data-zoom-level aria-hidden="true">100%</span>' +
    '<button type="button" data-zoom="1" aria-label="' + _esc(_t('widget.gearPack.loadmap.zoomIn', 'Zoom in')) + '">+</button></div>';
  if (!minimal) {
    out += '<button type="button" class="glmpack-reset" data-orbit-reset>' +
      _esc(_t('widget.gearPack.loadmap.resetView', 'Reset view')) + '</button>';
  }
  out += '</div></div>';
  out += '</div>';

  /* THE FOUR ATTACHMENT ZONES HAVE NO BUILDER OF THEIR OWN any more. They were
     an aside column, then a set of clusters hung off the parts they named on a
     plane in front of the load; both put a belt pocket's contents somewhere other
     than in the bag (user reports: "I want to see them in the 3d backpack
     representation", then "those elements are part of the backpack"). They are
     four more bands in `SECTION_BANDS` now, drawn by the same loop above — so
     there is ONE placement engine and no cluster that can be drawn where the bag
     is not. */

  out += '<p class="sr-only" role="status" aria-live="polite" data-orbit-status></p>';
  /* The note is OUTSIDE the scene box, so it can never be the thing a label or a
     band is drawn over. */
  if (minimal) return out + '</div>';
  return out + '</div><p class="glmpack-note">' + _esc(_t('widget.gearPack.loadmap.sizeCaveat',
    'Box size is proportional to the cube root of weight, so it reads as volume \u2014 a relative cue, not a measured volume. A conforming layer is drawn full width, because that is the shape a loose quilt takes.')) + '</p>'
    + '<p class="glmpack-note">' + _esc(_t('widget.gearPack.loadmap.slackNote',
      'Inside, each band is drawn cinched onto the load: its front face sits just ahead of the gear, and the dotted panel at the loose front of the bag is the depth the compression straps close. The space between them is fabric under tension, not room left over.')) + '</p>';
}

/** One item box. The label is FITTED, never clipped, and the weight only rides
 *  along as a third line when the name left room for it — appending it
 *  unconditionally is what used to shave the last word off a long name. */
function itemHtml(c, state, col) {
  var fit = fitLabel(c.row.name, c.w, c.h);
  var weight = c.row.known ? fmtKg(c.row.weightG) : '0 g';
  var bg = c.shape === 'fill' ? fillTexture(col) : col + '30';
  var fs = 5, body = weight, withW = false;
  if (fit) {
    fs = fit.fs;
    body = fit.lines.map(_esc).join('<br>');
    var labelH = fit.lines.length * (fit.fs + 1.2), wH = fit.fs * 0.82 + 1.5;
    withW = labelH + wH <= c.h - 3;
  }
  var on = state.row === c.row.name ? '1' : '';
  var lbl = chipAria(c.row.name, c.row.known, weight, c.zone);
  if (c.row.parts && c.row.parts.length) {
    lbl += ', ' + _t('widget.gearPack.loadmap.foodBagContents', 'Holds {n} items: {names}',
      { n: c.row.parts.length, names: c.row.parts.join(', ') });
  }
  if (c.row.shares && c.row.shares.length) {
    lbl += ', ' + _t('widget.gearPack.loadmap.waterShares', 'Includes {names}',
      { names: c.row.shares.join(', ') });
  }
  /* FILL-IN ORDER + HEAT (audit follow-up: "packing order is implied, not
     shown", and "a weight heatmap toggle"). The delay is the box's own HEIGHT in
     the bag — the base fills first because the base is packed first — so the
     reveal teaches the one rule the map could only state in prose. `heat` is a
     log share of the heaviest sensible item (2 kg): linear grams would make
     every 40 g headlamp indistinguishable from every 120 g lamp, which is the
     opposite of a heat cue. */
  var fillDelay = BODY_H > 0 ? Math.max(0, Math.min(260, Math.round((1 - ((c.y + c.h) / BODY_H)) * 260))) : 0;
  var heat = Math.max(0, Math.min(1, Math.log1p(Math.max(0, Number(c.row.weightG) || 0)) / Math.log1p(2000)));
  /* HEAVY AND HIGH (user request: "flag heavy items packed high using the heat
     value already computed per box"). The crown check below the figure already
     says the crown is over its share; it cannot say WHICH row put it there, and
     a reader who is told "the crown is heavy" has to hunt the bag for the
     culprit. This marks the box itself. The floor is `PACK_GUIDANCE.heavy` —
     the guidance owner's number, not a second opinion here — so the mark and
     the advice can never disagree about what counts as heavy. */
  var heavyG = (PACK_GUIDANCE && PACK_GUIDANCE.heavy && PACK_GUIDANCE.heavy.g) || 500;
  var heavyHigh = (c.zone === 'crown') && (Number(c.row.weightG) || 0) >= heavyG;
  /* A FOLDED FOOD BAG STATES WHAT IT GATHERED — otherwise four meals silently
     become one box and the reader cannot tell what the grams are. */
  var contents = (c.row.parts && c.row.parts.length)
    ? _t('widget.gearPack.loadmap.foodBagContents', 'Holds {n} items: {names}',
      { n: c.row.parts.length, names: c.row.parts.join(', ') })
    : '';
  /* A WATER CARRY STATES THE SHARES INSIDE ITS OWN TOTAL — the cooking water and
     the animals' bottles are part of the figure on the box, not extra litres. */
  var sharesTxt = (c.row.shares && c.row.shares.length)
    ? _t('widget.gearPack.loadmap.waterShares', 'Includes {names}', { names: c.row.shares.join(', ') })
    : '';
  var itemTitle = chipTitle(c.row.name, weight, c.zone)
    + (contents ? ' \u00b7 ' + contents : '')
    + (sharesTxt ? ' \u00b7 ' + sharesTxt : '')
    + (heavyHigh ? ' \u00b7 ' + _t('widget.gearPack.loadmap.heavyHigh', 'Heavy for the crown — move it down to the core or the base.') : '');
  /* THE ITEM IS A BOX, not a card \u2014 and a box has FOUR walls.
     Two left/right faces left every item a shell open at the top and bottom, so
     tilting the bag showed the inside of a trough rather than a solid; measured
     on the served app, a tilted row reported 2 of 4 faces at every angle. The
     top and bottom walls are hinged on their own horizontal edges and swing the
     same way the left/right ones do, so the box is closed from every angle the
     orbit allows.
     Thickness is DERIVED from the item's own edge, so a 1.8 kg tent and a 60 g
     headlamp are not drawn as equally deep bricks: a fixed thickness would make
     the volume cue a lie in the one place the figure claims to show volume. The
     ratio is a little deeper than it was (0.5 \u2192 0.62 of the shorter edge),
     which at the angled preset is the difference between a wall you can read and
     a hairline. */
  var thick = Math.max(7, Math.min(34, Math.round(Math.min(c.w, c.h) * 0.62)));
  /* THE PLATE, and it is what carries the depth at the DEFAULT view.
     Every wall is hinged BACKWARD, so at yaw 0 a wall is edge-on and projects
     to ~2px however deep the box is (measured on the served app: 2.0px mean
     visible wall at rest against 13.6px at 40°) — geometry cannot fix that,
     because a wall perpendicular to the viewer projects to nothing at any
     thickness. So the front face is inset inside a visible RIM of the wall
     colour, and the plate itself is lit top-to-bottom. That is the picture-frame
     reading of a solid: a raised face inside a box edge, visible head-on.
     It is a separate element from `.glmpack-in` on purpose — the LABEL keeps
     `inset:0` and its own box, so a 4px rim costs no label width and cannot make
     a long name clip where it used to fit (an earlier attempt inset the label
     container itself and would have re-fitted every name in the bag).
     The gradient is PREPENDED to `bg` rather than layered in the stylesheet,
     because `background` is stamped inline and an inline background beats any
     stylesheet rule — a stylesheet emboss would have silently applied to
     nothing, which is the same trap the old inset-shadow attempt fell into. */
  var plateBg = 'linear-gradient(180deg, rgba(255,255,255,.20) 0%, rgba(255,255,255,.04) 34%, rgba(0,0,0,.10) 62%, rgba(0,0,0,.34) 100%), ' + bg;
  return '<button type="button" class="glmpack-item' + (on ? ' is-on' : '') + '" ' +
    'data-row="' + _esc(c.row.name) + '" data-zone="' + _esc(c.zone) + '" data-shape="' + c.shape + '" ' +
    'data-zeroweight="' + (c.row.known ? 0 : 1) + '" data-heavy="' + (c.heavy ? 1 : 0) + '" ' +
    'data-lay="' + (c.lay ? 1 : 0) + '" ' +
    'aria-pressed="' + (on ? 'true' : 'false') + '" ' +
    'data-heavy-high="' + (heavyHigh ? 1 : 0) + '" ' +
    'title="' + _esc(itemTitle) + '" ' +
    'aria-label="' + _esc(lbl) + '" ' +
    'style="left:' + c.x + 'px;top:' + c.y + 'px;width:' + c.w + 'px;height:' + c.h + 'px;' +
    '--glm-hit:' + hitPxFor(c.z) + 'px;--glm-thick:' + thick + 'px;' +
    '--glm-fill-d:' + fillDelay + 'ms;--glm-heat:' + heat.toFixed(2) + ';' +
    /* The side faces take the ZONE's own hue at a higher alpha than the front,
       so a box is one object rather than a coloured card next to a grey slab. */
    '--glm-sideA:' + col + 'C4;--glm-sideB:' + col + '74;' +
    /* The item's OWN background is now the WALL, not the face \u2014 it is only ever
       seen as the rim around the plate and as the ground behind the walls. */
    'background:' + col + '3d;border-color:' + col + 'B0;color:#f8fafc;' +
    /* The mark itself: a solid amber ring, which is this dialog's existing
       "worth a look" colour. Inline because the whole style attribute is, and an
       inline background beats a stylesheet rule (the plate's own lesson). */
    (heavyHigh ? 'box-shadow:0 0 0 2px #f59e0b,0 0 10px rgba(245,158,11,.45);' : '') +
    'transform:translateZ(' + c.z.toFixed(1) + 'px)">' +
    '<span class="glmpack-side glmpack-side-l" aria-hidden="true"></span>' +
    '<span class="glmpack-side glmpack-side-r" aria-hidden="true"></span>' +
    '<span class="glmpack-side glmpack-side-t" aria-hidden="true"></span>' +
    '<span class="glmpack-side glmpack-side-b" aria-hidden="true"></span>' +
    '<span class="glmpack-plate" style="background:' + plateBg + '" aria-hidden="true"></span>' +
    '<span class="glmpack-in"><span class="g" style="font-size:' + fs + 'px">' + body +
    (withW ? '<span class="gw">' + _esc(weight) + '</span>' : '') + '</span></span>' +
    '<span class="glmpack-hit" aria-hidden="true"></span>' +
    '</button>';
}

/* ── the rest of the dialog ─────────────────────────────────────────────── */
/* WHERE THE SELECTED ROW COULD GO INSTEAD — the audit's "move to" control.
 *
 * The WRITE belongs to the closet, which owns the item's full edit vocabulary
 * and the cached list this map reads, so this is a control over that seam and
 * not a second writer: with no bridge the block renders nothing at all, and a
 * row the closet does not hold (a plan-derived placeholder) is not offered a
 * move it cannot make. The block is part of the facts strip, which is rebuilt
 * on every render, so a completed move repaints with the new zone. */
function moveHtml(m, state) {
  return '';
}

function subHtml(m, state) {
  /* Every INTERPOLATED value (a kg, a pack name) sits OUTSIDE a translated
     string. A translated node is rewritten to textContent, so anything
     interpolated inside one is destroyed by the first language switch — which is
     exactly how "75% of the 14.0 kg comfort load" silently became "75% of the
     comfort load". */
  var out = '<div class="glm-sub">';
  /* WHERE THIS PACK CAME FROM, stated on every open. A projected pack and a
     ticked pack are drawn by the same code, so without this the reader cannot
     tell whether the boxes they are looking at are things they chose or things
     a temperature was handed \u2014 which is the whole difference between advice
     and a record of their own kit. */
  // Origin banner hidden per UI request.
  /* ONE FACT PER SPAN, not one span per word: the strip is a single row at any
     width that has the room (`.glm-sub` wraps only when it does not), and two
     spans for a weight and its count made the row break between them at every
     intermediate width. */
  out += '<span><b>' + _esc(fmtKg(m.totalG)) + '</b> ' + _esc(_t('widget.gearPack.loadmap.inBag', 'in the bag')) +
    ' \u00b7 <b>' + m.count + '</b> ' + _esc(_t('widget.gearPack.loadmap.itemsPlaced', 'items placed')) + '</span>';
  /* What you are WEARING is NOT restated here any more. It is stated twice in
     its own places — the worn-in-body tab's BADGE, which is the count of what
     that view will draw, and the figures' own pill above the person — and a
     third copy in the sub-header was the one statement of the three that could
     not be read against the thing it was counting. (The pill moved with the
     figures into the worn-in-body view; the badge is what carries the number on
     the pack view now.) */
  /* State C is the COMMON case: both pack fields are optional, so a pack added
     without them is an ordinary row. The verdict is withheld, not invented. */
  if (m.comfortG != null) {
    var pct = Math.round(m.totalG / m.comfortG * 100);
    /* The pack's OWN figure is printed, not just a bare percentage: "75%" alone
       cannot be read without knowing what it is 75% OF. */
    out += '<span><b>' + pct + '%</b> ' + _esc(_t('widget.gearPack.loadmap.ofThe', 'of the')) + ' <b>' +
      _esc(fmtKg(m.comfortG)) + '</b> ' + _esc(_t('widget.gearPack.loadmap.comfortLoad', 'comfort load')) + '</span>';
  } else {
    /* The fix rides IN the same fact: "unknown" and "here is where to set it"
       were two spans, which is what pushed the strip onto a second line. */
    out += '<span><span class="glm-unknown">' +
      _esc(_t('widget.gearPack.loadmap.noComfort', 'Comfort load unknown')) + '</span>' +
      (m.packName
        ? ' \u00b7 ' + _esc(_t('widget.gearPack.loadmap.setItOn', 'set it on')) +
          // The pack name is the ACTION (user request: "this should allow us to
          // edit the gear pack and highlight the comfort field"): it opens that
          // pack's gear dialog with the Backpack Specs comfort field ringed and
          // focused. `data-glm-edit-pack` rides the button because the facts
          // strip is rebuilt on every render — the delegated handler in `_wire`
          // reads the name from the DOM instead of a per-element listener.
          ' <button type="button" class="glm-hint-act" data-glm-edit-pack="' + _esc(m.packName) + '"' +
            ' aria-label="' + _esc(_t('widget.gearPack.loadmap.editPackAria',
              'Edit {pack} to set its comfort load', { pack: m.packName })) + '">' +
            _esc(m.packName) + '</button>'
        : '') +
      '</span>';
  }
  /* The load centre is MEASURED from the items on screen; the band is guidance,
     and the two are printed side by side rather than turned into a pass/fail.
     The app has no torso to judge against, and a verdict would contradict the
     module's own `food -> base` decision (see the checks). */
  if (m.cog != null) {
    out += '<span><b>' + m.cog + '%</b> ' + _esc(_t('widget.gearPack.loadmap.cogDown', 'down the body')) +
      ' <span class="glm-aim">(' + _esc(_t('widget.gearPack.loadmap.cogAim', 'aim')) + ' ' +
      COG_AIM.top + '–' + COG_AIM.bottom + '%)</span>';
    /* NAME the zone that sets it. A measurement that sits outside its own band
       with no explanation is the thing this adds: the number is still not graded,
       but "— mostly Base (3.9 kg)" is what makes an out-of-band reading legible
       instead of looking like a bug. */
    if (m.cogZone) {
      out += ' <span class="glm-cog-why">' + _esc(_t('widget.gearPack.loadmap.cogWhy', '— mostly')) + ' <b>' +
        _esc(zoneLabel(m.cogZone)) + '</b> <span class="glm-cog-kg">(' +
        _esc(fmtKg(kgOfZone(m, m.cogZone))) + ')</span></span>';
    }
    /* …and the ADVICE the measurement owes (audit follow-up: "the load centre
       attributes but never advises"). It stays guidance: which WAY the mass is
       off the band, and the one move that would centre it — never a pass/fail,
       because the app has no torso to judge against. `cog` is a percentage DOWN
       from the top, so a reading above the band's bottom is mass sitting too
       low. */
    var cogAdvice = '';
    if (m.cog > COG_AIM.bottom) {
      cogAdvice = _t('widget.gearPack.loadmap.cogAdviceLow',
        'lower than the aim band — moving {zone} up would centre it',
        { zone: zoneLabel(m.cogZone || 'base') });
    } else if (m.cog < COG_AIM.top) {
      cogAdvice = _t('widget.gearPack.loadmap.cogAdviceHigh',
        'higher than the aim band — moving {zone} down would centre it',
        { zone: zoneLabel(m.cogZone || 'crown') });
    }
    if (cogAdvice) out += ' <span class="glm-cog-advice">' + _esc(cogAdvice) + '</span>';
    out += '</span>';
  }
  /* …and, once a row is PICKED, where it could go instead. Its own block so it
     never sits inside a translated node (that would be rewritten to text). */
  out += moveHtml(m, state);
  /* The on-the-move tier, measured, with no invented target. */
  if (m.totalG > 0) {
    var reachG = kgOfZone(m, 'crown') + kgOfZone(m, 'lid') + kgOfZone(m, 'belt');
    out += '<span><b>' + _esc(fmtKg(reachG)) + '</b> ' +
      _esc(_t('widget.gearPack.loadmap.reachable', 'within reach')) + '</span>';
  }
  /* THE PDF CONTROL, in the same strip as the facts the printed page states, and
     DISABLED on an empty pack rather than hidden: a map of nothing is not an
     export, and a control that appears only sometimes is one a reader has to
     hunt for. `data-glm-export-pdf` is the wiring hook (`_wire` delegates it on
     the dialog root, so it survives every re-render of this strip). */
  /* THE PDF CONTROL MOVES TO THE HOST'S FOOTER when the map is embedded in the
     pack dialog (`state.embedded`, set by `mountGearLoadMapView`): `.gp-em-foot`
     is that dialog's ONE action row, and the user asked for the export to live
     there rather than in this facts strip (user request: "move the export pdf
     to the gp-em-foot"). The STANDALONE dialog has no footer of ours to borrow,
     so it keeps the control here. One control per surface, never two. */
  if (!(state && state.embedded)) {
    var exportable = (m.count > 0 || m.wornCount > 0);
    out += '<button type="button" class="glm-export" data-glm-export-pdf="1"' +
      (exportable ? '' : ' disabled') +
      ' aria-label="' + _esc(_t('widget.gearPack.loadmap.exportPdfAria',
        'Export the pack load map as a PDF')) + '" title="' + _esc(_t('widget.gearPack.loadmap.exportPdfAria',
        'Export the pack load map as a PDF')) + '">' +
      _esc(_t('widget.gearPack.loadmap.exportPdf', 'Export PDF')) + '</button>';
  }
  return out + '</div>';
}

function distributionHtml(m, state) {
  /* THE PILLS ARE THE LEGEND (audit: the card told the same zone numbers three
     times — counts in the tabs, shares in the bar, kg + % in a separate legend
     list). Each pill now carries its zone's WEIGHT, the bar carries the SHARE,
     and the count lives where it is actionable: the group headers in the list.
     One control row, one bar, no third telling. */
  var out = '<div class="glm-tabs" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.filterZones', 'Filter by zone')) + '">';
  out += '<button type="button" class="glm-tab' + (state.zone ? '' : ' is-on') + '" data-zone="" aria-pressed="' + (!state.zone) + '">' +
    _esc(_t('widget.gearPack.loadmap.allZones', 'All zones')) + ' <b>' + _esc(fmtKg(m.totalG)) + '</b></button>';
  zonesInReadOrder(PACK_ZONES).forEach(function (z) {
    var b = m.byZone[z.id];
    if (!b || !b.n) return;
    out += '<button type="button" class="glm-tab' + (state.zone === z.id ? ' is-on' : '') + '" data-zone="' + z.id + '" aria-pressed="' + (state.zone === z.id) + '">' +
      '<span class="glm-dot" style="background:' + COLORS[z.id] + '"></span>' + _esc(zoneLabel(z.id)) +
      ' <b>' + _esc(fmtKg(b.g)) + '</b></button>';
  });
  out += '</div>';
  var bar = '';
  zonesInReadOrder(PACK_ZONES).forEach(function (z) {
    var b = m.byZone[z.id];
    if (!b || !b.n) return;
    var pct = m.totalG ? (b.g / m.totalG * 100) : 0;
    bar += '<button type="button" class="glm-seg" data-zone="' + z.id + '" aria-pressed="' + (state.zone === z.id) + '" ' +
      'style="width:' + pct.toFixed(2) + '%;background:' + COLORS[z.id] + '" ' +
      'title="' + _esc(zoneShareTitle(z.id, b.g)) + '"></button>';
  });
  return out + '<div class="glm-bar" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.distributionLabel', 'Load distribution by zone')) + '">' + bar + '</div>';
}

/* ── THE FIGURES: a BODY beside the pack, carrying what you wear ───────────
   What was a dashed ring with two floating rails of chips is now a figure of a
   PERSON with the worn clothes drawn against the part of the body each one is
   worn on, plus a figure of your DOG when companion gear is in the kit (user
   request: "move the worn clothing and pill next to backpack, maybe we could
   use a human (and or companion if clothing for the companion is shown)").

   It sits INSIDE the stage but NOT inside the rig, and that placement is the
   whole meaning: the bag orbits, the body does not. A worn item drawn in the
   bag's scene would swing away from you as you turned the pack, which is a lie
   about where it is; a worn item drawn against a body stays with the body the
   bag is strapped to.

   It is shown in EVERY mode, including `Inside`: the figure is the one thing on
   this scene that is true regardless of whether you are looking at the pack or
   into it — and the confusion it removes ("why is the clothing missing?") is
   exactly a reader looking INTO the bag and finding no clothes there.

   The chips are the SAME selection as the rows and the bag chips: `data-row`, a
   real <button>, one `selectRow`. They carry no zone, dim under no filter, and
   contribute to none of the bag numbers — the figure is beside the pack, it is
   not part of it.

   THE ZERO-SIZE RULE. Below a stage too narrow to hold the figure the whole
   layer is REMOVED rather than clipped or squeezed, exactly as the ring was:
   it is a second telling of the worn group the list already carries, so nothing
   is lost — and half a person, or chips over the pack, would be a worse answer
   than none. It is a CONTAINER query, not a viewport one, because the fit
   depends on the STAGE (see the stylesheet). */

/* THE DRAWN FIGURES. `preserveAspectRatio="none"`, like the pack silhouette,
   so the body fills the box the chips are laid out in and the two cannot
   describe different heights. That stretch is bounded by
   FIG_MIN_H..FIG_MAX_H (below) so a tall stack of clothes cannot turn a person
   into a noodle.

   THE VIEWBOX MATCHES THE BOX'S ASPECT ON PURPOSE, and that is a proportion
   decision, not a formatting one. The box is `--glm-figw` (56) wide by the
   figure's computed height; a viewBox of the same shape means the drawing is
   placed 1:1 and only the bounded height stretch applies. The FIRST attempt
   used a 40-wide viewBox, and at 7.5 heads to the canvas a real figure needs
   shoulders about 1.4 head-heights wide — 56px across for a 300px body — so the
   head came out twice the width of the shoulders and read as a lollipop. Fifty-six
   is the width a 300px-tall person actually is.

   THE DOG DOES NOT SHARE THE PERSON'S BOX, and that is the fix for a real
   report ("the companion is usually a dog. so do not make it like a small
   human"). The box above is 56px wide against 250\u2013460px tall \u2014 a PERSON's
   aspect \u2014 and the dog was being drawn inside it. A dog is WIDER than it is
   tall, so any dog stretched into a portrait box reads as a small upright
   biped: it has to be drawn tall-and-narrow to fill the box, and "tall and
   narrow with a head on top and legs below" IS the person. There is no path
   that survives being stretched two-and-a-half to one the wrong way, so the
   fix is not a better drawing \u2014 it is a landscape box. See
   `FIG_DOG_DRAW_H` and the companion rule in the stylesheet, where the dog gets
   the layer's FULL width and its chips move BELOW it instead of beside it. */
var HUMAN_SIL = '<svg class="glmpack-figsil" viewBox="0 0 56 300" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">'
  + '<defs><linearGradient id="glm-skin-body" x1="0" y1="0" x2="0" y2="1">'
  + '<stop offset="0" stop-color="rgba(255,255,255,0.13)"/>'
  + '<stop offset="0.42" stop-color="rgba(255,255,255,0.055)"/>'
  + '<stop offset="0.78" stop-color="rgba(3,7,18,0.28)"/>'
  + '<stop offset="1" stop-color="rgba(3,7,18,0.46)"/>'
  + '</linearGradient></defs>'
  // Head: hair cap + neck shadow so it does not float (M3)
  + '<ellipse cx="28" cy="24" rx="13" ry="19" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.55)" stroke-width="1.4"/>'
  + '<path d="M15,7 Q28,2 41,7" fill="none" stroke="rgba(167,139,250,0.30)" stroke-width="1.6" stroke-linecap="round"/>'
  + '<ellipse cx="28" cy="43" rx="8" ry="2.5" fill="rgba(3,7,18,0.22)"/>'
  + '<path d="M28,42 L28,50" fill="none" stroke="rgba(167,139,250,0.45)" stroke-width="2"/>'
  // Torso (filled with gradient, M2)
  + '<path d="M9,54 Q28,44 47,54 L45,140 Q28,151 11,140 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.50)" stroke-width="1.6"/>'
  // Pelvis/hip block: short filled shape so legs articulate from a hip, not a waist edge (M3)
  + '<ellipse cx="28" cy="142" rx="11" ry="4" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.2"/>'
  // Arms: two filled tapering segments per arm (upper arm shoulder->elbow, forearm elbow->wrist)
  // with a rounded elbow cap, replacing the 2.4px stroke that read as antennae (M2/M3).
  // Left arm: upper arm from shoulder (10,58) tapering to elbow (3,110), forearm elbow->wrist.
  + '<path d="M10,55 Q2,80 3,110 L6,110 Q7,82 11,57 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<path d="M3,110 Q1,125 5,150 L9,150 Q7,125 6,110 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<circle cx="5" cy="150" r="4" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.50)" stroke-width="1.2"/>'
  // Right arm: mirror of left, upper arm (46,58)->elbow (53,110), forearm->wrist (51,150).
  + '<path d="M46,55 Q54,80 53,110 L50,110 Q49,82 45,57 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<path d="M53,110 Q55,125 51,150 L47,150 Q49,125 48,110 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<circle cx="51" cy="150" r="4" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.50)" stroke-width="1.2"/>'
  // Legs: two filled segments per leg (thigh hip->knee, shin knee->ankle) with a knee cap,
  // replacing the single filled shape that had no distinct knee articulation (M3).
  // Left leg: thigh (21,142)->knee (17,215), shin (17,215)->ankle (15,289).
  + '<path d="M21,140 Q19,178 17,213 L20,215 Q22,178 23,142 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<path d="M17,213 Q15,248 14,287 L18,287 Q20,248 20,213 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<circle cx="17" cy="215" r="3" fill="url(#glm-skin-body)" stroke="rgba(3,7,18,0.35)" stroke-width="1.0"/>'
  // Right leg: mirror, thigh (35,142)->knee (38,215), shin (38,215)->ankle (40,289).
  + '<path d="M35,140 Q37,178 38,213 L35,215 Q33,178 33,142 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<path d="M38,213 Q40,248 40,287 L36,287 Q34,248 34,213 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.45)" stroke-width="1.3" stroke-linejoin="round"/>'
  + '<circle cx="38" cy="215" r="3" fill="url(#glm-skin-body)" stroke="rgba(3,7,18,0.35)" stroke-width="1.0"/>'
  // Feet: short angled shapes pointing outward, replacing the horizontal skate lines (M3)
  + '<path d="M16,286 L8,289 L11,293 L18,290 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.50)" stroke-width="1.4" stroke-linejoin="round"/>'
  + '<path d="M40,286 L48,289 L45,293 L38,290 Z" fill="url(#glm-skin-body)" stroke="rgba(167,139,250,0.50)" stroke-width="1.4" stroke-linejoin="round"/>'
  // BODY SHELLS for layer visualisation (M5): invisible fill paths, one per body
  // region, painted by CSS when that region has worn chips. Each shell is a closed
  // path covering its region so the zone colour reads as a layer ON the body.
  // Torso shell: the full torso area, ready for an insulation/shell overlay.
  + '<path class="body-shell" data-body="torso" d="M9,54 Q28,44 47,54 L45,140 Q28,151 11,140 Z" ' +
    'fill="rgba(167,139,250,0)" stroke="none"/>'
  // Head/neck shell: for accessory bands (buff/beanie) across the neck.
  + '<path class="body-shell" data-body="head" d="M15,42 Q28,38 41,42 L41,50 Q28,54 15,50 Z" ' +
    'fill="rgba(167,139,250,0)" stroke="none"/>'
  // Hand shells: filled circles at the wrists for gloves.
  + '<circle class="body-shell" data-body="hands" cx="5" cy="152" r="4" fill="rgba(167,139,250,0)" stroke="none"/>'
  + '<circle class="body-shell" data-body="hands" cx="51" cy="152" r="4" fill="rgba(167,139,250,0)" stroke="none"/>'
  // Leg shells: the two leg areas for bottoms/socks.
  + '<path class="body-shell" data-body="legs" d="M21,142 Q19,180 16,215 Q15,250 14,289 L43,289 Q41,250 39,215 Q37,180 35,142 Z" ' +
    'fill="rgba(167,139,250,0)" stroke="none"/>'
  // Foot shells: the two feet for shoes.
  + '<path class="body-shell" data-body="feet" d="M16,286 L8,289 L11,293 L18,290 Z" fill="rgba(167,139,250,0)" stroke="none"/>'
  + '<path class="body-shell" data-body="feet" d="M40,286 L48,289 L45,293 L38,290 Z" fill="rgba(167,139,250,0)" stroke="none"/>'
  + '</svg>';
/* THE DOG, drawn SIDE-ON and standing, in a LANDSCAPE viewBox (128\u00d772, i.e.
   1.8:1 \u2014 wider than tall, which is what a dog is).

   `preserveAspectRatio="xMidYMid meet"`, NOT `none` like the person: `none`
   stretches the drawing to whatever box it lands in, which is exactly the
   distortion that produced the report. With `meet` a dog can only ever be
   letterboxed, never squashed \u2014 and a squashed dog is a wrong dog.

   Every part is here because it is what makes the silhouette read as a dog at
   ~100px wide: a horizontal barrel with the head held UP on a neck (a person's
   head sits on a vertical spine, which is the single biggest tell), an upright
   ear pair, a muzzle that PROTRUDES forward past the skull, a tail sweeping back
   and up, and FOUR legs with paws under a body that is long rather than tall. */
/* THE VIEWBOX CONTAINS THE DRAWING, and the extra 8px of width is why: the
   muzzle reaches x=123 and its nose x=125, and an SVG ROOT clips to its
   viewBox \u2014 so at a 120-wide viewBox the nose and the tip of the snout were cut
   off, which is the one part of this silhouette that says "dog" rather than
   "animal". Read the ink extent before setting a viewBox, not after. */
var DOG_SIL = '<svg class="glmpack-figsil" viewBox="0 0 128 72" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">'
  /* the barrel, the long axis \u2014 the one thing a person does not have */
  + '<path d="M28,36 Q26,27 40,26 L86,26 Q94,27 95,34 Q96,44 88,47 L40,47 Q29,46 28,36 Z" '
  + 'fill="rgba(82,211,153,0.09)" stroke="rgba(82,211,153,0.50)" stroke-width="2"/>'
  /* the haunch, so the rear end reads as a leg joint and not a second body */
  + '<ellipse cx="37" cy="41" rx="10" ry="9" fill="rgba(82,211,153,0.06)" stroke="rgba(82,211,153,0.38)" stroke-width="2"/>'
  /* the neck: the head is FORWARD of the shoulders, not stacked on a spine */
  + '<path d="M90,29 L103,20" fill="none" stroke="rgba(82,211,153,0.55)" stroke-width="7" stroke-linecap="round"/>'
  + '<ellipse cx="107" cy="17" rx="10" ry="9" fill="rgba(82,211,153,0.10)" stroke="rgba(82,211,153,0.60)" stroke-width="2"/>'
  /* the muzzle, sticking out past the skull, with a nose at its tip */
  + '<path d="M115,14 L122,17 Q124,21 122,24 L115,26" fill="rgba(82,211,153,0.12)" '
  + 'stroke="rgba(82,211,153,0.60)" stroke-width="2"/>'
  + '<circle cx="123" cy="20.5" r="2" fill="rgba(82,211,153,0.75)"/>'
  /* two erect ears \u2014 a person has no ears at the corners of a horizontal skull */
  + '<path d="M99,12 L96,1 L107,8 Z" fill="rgba(82,211,153,0.20)" stroke="rgba(82,211,153,0.55)" stroke-width="2"/>'
  + '<path d="M109,10 L114,0 L117,10 Z" fill="rgba(82,211,153,0.20)" stroke="rgba(82,211,153,0.55)" stroke-width="2"/>'
  /* the tail, sweeping back and up */
  + '<path d="M30,32 Q18,26 15,15 Q14,9 18,6" fill="none" stroke="rgba(82,211,153,0.50)" stroke-width="2.5" stroke-linecap="round"/>'
  /* FOUR legs, not two: both pairs, offset for depth */
  + '<path d="M88,45 L88,65" fill="none" stroke="rgba(82,211,153,0.50)" stroke-width="3"/>'
  + '<path d="M79,46 L79,65" fill="none" stroke="rgba(82,211,153,0.34)" stroke-width="3"/>'
  + '<path d="M34,45 L34,65" fill="none" stroke="rgba(82,211,153,0.34)" stroke-width="3"/>'
  + '<path d="M44,46 L44,65" fill="none" stroke="rgba(82,211,153,0.50)" stroke-width="3"/>'
  + '<path d="M84,67 L92,67" fill="none" stroke="rgba(82,211,153,0.50)" stroke-width="3" stroke-linecap="round"/>'
  + '<path d="M75,67 L83,67" fill="none" stroke="rgba(82,211,153,0.34)" stroke-width="3" stroke-linecap="round"/>'
  + '<path d="M30,67 L38,67" fill="none" stroke="rgba(82,211,153,0.34)" stroke-width="3" stroke-linecap="round"/>'
  + '<path d="M40,67 L48,67" fill="none" stroke="rgba(82,211,153,0.50)" stroke-width="3" stroke-linecap="round"/>'
  + '</svg>';

/* The chips are 44px tall (the touch floor), so the figure's height is DERIVED
   from what it has to hold rather than fixed — the same "sized from its own
   contents, never clipped" rule the bag's bands follow. The cap bounds the
   silhouette's stretch; past it the CHIP COLUMN scrolls, which is the same
   promise the rails made. */
var FIG_CHIP_H = 44, FIG_CHIP_GAP = 3, FIG_REGION_GAP = 6;
var FIG_MIN_H = 250, FIG_MAX_H = 460;
/* THE DOG IS NOT A PERSON, so it does not get a person's box \u2014 not its floor
   AND not its aspect.

   `FIG_DOG_DRAW_H` is the dog's own landscape box FLOOR. The dog takes whatever
   width the layer has LEFT after its 46px chip column and stretches its drawing
   into it with `xMidYMid meet`, so the drawing is landscape at every stage width
   \u2014 the person's fixed 56px column is deliberately NOT used, because 56 wide by
   96\u2013150 tall is portrait, and a dog drawn to fill a portrait box has to be
   tall and narrow with a head on top, which is a person.

   THE BLOCK IS `max(68, chips)`, and the person's analogue is `figureHeight`.
   Both are "as tall as the chips need, but no shorter than the silhouette can be
   drawn"; the difference is only the floor (68 for a dog, 250 for a body). That
   keeps the dog's height budget the SAME as the old portrait box's while its
   drawing becomes landscape \u2014 so the fix costs the worn figure nothing.
   `FIG_DOG_CHIPS_MAX` caps the column so a large companion kit cannot grow the
   scene without bound; the column scrolls past it. */
var FIG_DOG_DRAW_H = 68, FIG_DOG_CHIPS_MAX = 150;
/** How tall the companion block is: the chips it has to show, floored by the
 *  height its landscape drawing needs. `figureHtml` is its one caller, so the
 *  block and the drawing cannot disagree. */
function dogBlockH(groups) {
  return Math.max(FIG_DOG_DRAW_H, Math.min(chipsNeed(groups), FIG_DOG_CHIPS_MAX));
}

/* ── THE BAG'S WALL ─────────────────────────────────────────────────────────
   A pack is a solid, and the scene drew it as two parallel planes: the
   silhouette on one and the same silhouette plus the shoulder straps on the
   other. Turning it separated two flat cards, so the answer to "how deep is
   this bag" was a parallax nobody could read and the object looked like a
   drawing that rotates (user report: "the backpack is not longer in 3d, it looks
   like in 2d but the user can rotate").

   The LOFT is the fix, and it is the shape the bag already has: the same
   silhouette repeated at decreasing depth, so the wall between the planes is
   drawn FROM the taper rather than from a box around it — the crate this file
   deleted was six flat sides around a tapered silhouette, and what a solid needs
   is its own contour at every depth.

   The RANGE answers what is on screen. `Outside` draws the pack and nothing else,
   so the wall runs the whole depth. `Both` and `Inside` draw the LOAD, which sits
   around `ITEM_Z`, so the loft stops two pixels behind it and the near half is
   simply not drawn — the same cutaway the shell already makes by moving to the
   back plane, and the same rule the band captions follow (a mark in front of the
   gear covers the gear).

   The planes DIM with depth instead of sharing one stroke: six identical
   outlines would read as a cage, and the whole point is that the far ones are
   further away. */
var LOFT_STEPS = 5;
var LOFT_SVG = '<svg viewBox="0 0 240 300" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
  '<path d="' + PACK_SIL + '" fill="rgba(255,255,255,0.022)" stroke="rgba(255,255,255,0.55)" stroke-width="1.5"/>' +
  '<path d="M32,50 Q120,66 208,50" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="1.3"/></svg>';
function packLoftHtml(state) {
  var mode = (state && state.mode) || 'both';
  var nearZ = (mode === 'outside') ? (PACK_D / 2) : (ITEM_Z - 2);
  var farZ = -PACK_D / 2;
  var out = '<div class="glmpack-loft only-outside" data-part="outside" aria-hidden="true">';
  for (var i = 0; i <= LOFT_STEPS; i++) {
    var t = i / LOFT_STEPS;
    var z = nearZ + ((farZ - nearZ) * t);
    out += '<div class="glmpack-loft-f" style="transform:translateZ(' + z.toFixed(1) +
      'px);opacity:' + (0.34 - (0.26 * t)).toFixed(3) + '">' + LOFT_SVG + '</div>';
  }
  return out + '</div>';
}

/** The worn rows bucketed by the body part they sit on, in `BODY_REGIONS` order
 *  so the figure reads head-to-feet and not in weight order. */
function figureGroups(rows) {
  var by = {};
  BODY_REGIONS.forEach(function (r) { by[r] = []; });
  rows.forEach(function (r) { by[bodyRegion(r)].push(r); });
  return by;
}
/** What a set of chips needs, before any floor or cap \u2014 the single number BOTH
 *  the person's figure height and the dog's block are built from, so the two
 *  cannot disagree about how tall the same set of chips is. */
function chipsNeed(groups) {
  var need = 0, n = 0;
  BODY_REGIONS.forEach(function (reg) {
    var list = groups[reg];
    if (!list.length) return;
    n += 1;
    need += list.length * FIG_CHIP_H + (list.length - 1) * FIG_CHIP_GAP;
  });
  if (n > 1) need += (n - 1) * FIG_REGION_GAP;
  return need;
}
function figureHeight(groups, lo, hi) {
  return Math.max(lo, Math.min(chipsNeed(groups), hi));
}
/** One chip ON a body. It is a real toggle button and is addressed by the SAME
 *  `data-row` the items and the rows use, so one `selectRow` drives all three.
 *
 *  A COMPANION chip is a BAG row, not a worn one: the engine files dog gear in
 *  the pack (`GearPackZones` maps `dog`/`dog-sleep` to base), so it has a zone
 *  and its two sentences come from the zone pair — the honest answer for a row
 *  that really is being carried, shown here so the dog is not invisible. */
function bodyChip(r, region, figure, state) {
  var w = r.known ? fmtKg(r.weightG) : '0 g';
  var on = state.row === r.name;
  var comp = figure === 'companion';
  var title = comp ? chipTitle(r.name, w, r.zone) : wornChipTitle(r.name, w, region);
  var aria = comp ? chipAria(r.name, r.known, w, r.zone) : wornChipAria(r.name, r.known, w, region);
  return '<button type="button" class="glmpack-bodychip' + (on ? ' is-on' : '') + '" ' +
    'data-figure="' + _esc(figure) + '" data-body="' + _esc(region) + '" ' +
    'data-row="' + _esc(r.name) + '" data-zeroweight="' + (r.known ? 0 : 1) + '" ' +
    'aria-pressed="' + (on ? 'true' : 'false') + '" ' +
    'title="' + _esc(title) + '" ' +
    'aria-label="' + _esc(aria) + '">' +
    '<span class="g">' + _esc(r.name) + '</span><span class="gw">' + _esc(w) + '</span></button>';
}
/** ONE figure: its silhouette, and its chips grouped by body part. A group with
 *  nothing in it is not drawn at all — an empty region would push the person's
 *  own proportions around to say nothing. */
function figureHtml(rows, figure, state) {
  var groups = figureGroups(rows);
  var chips = '', n = 0;
  BODY_REGIONS.forEach(function (reg) {
    if (!groups[reg].length) return;
    n += 1;
    chips += '<div class="glmpack-bregion" data-body="' + _esc(reg) + '">';
    groups[reg].forEach(function (r) { chips += bodyChip(r, reg, figure, state); });
    chips += '</div>';
  });
  if (!n) return '';
  /* The figure is one GROUP with a name, because its chips are a set of facts
     about one body (yours, or your dog's) and not a loose row of buttons. */
  var label = figure === 'companion'
    ? _t('widget.gearPack.loadmap.companionFig', 'Companion')
    : _t('widget.gearPack.loadmap.wornCap', 'Worn \u2014 on body');
  var comp = figure === 'companion';
  /* ONE HEIGHT either way \u2014 `--glm-figh` is the BLOCK's height, which is the
     chips' need floored by what the silhouette needs (`dogBlockH` for the dog,
     `figureHeight` for the body). The stylesheet then gives the silhouette
     `height:100%`, so the drawing is always exactly as tall as the block. */
  return '<div class="glmpack-figure" data-figure="' + _esc(figure) + '" role="group" aria-label="' +
    _esc(label) + '" style="--glm-figh:' +
    (comp ? dogBlockH(groups) : figureHeight(groups, FIG_MIN_H, FIG_MAX_H)) + 'px">' +
    (comp ? DOG_SIL : HUMAN_SIL) +
    '<div class="glmpack-figchips">' + chips + '</div></div>';
}
/** The companion gear the engine files in the pack. It is a LAYER question, not
 *  a name match: `dog`/`dog-sleep` are the two layer classes the kit uses for
 *  companion gear, and a name grep (`/dog/`) would also catch a user's
 *  "Dogwood" anything.
 *
 *  AND IT IS GATED ON THE TRIP, not on the kit. The figure used to appear
 *  whenever such a row was packed, on the argument that "the kit is the decision
 *  the user made" — but packing a leash is not the same statement as bringing the
 *  dog, and the figure draws a DOG BESIDE THE PACK, which a reader takes as the
 *  latter (user report: "the dog should only be shown if the user is bringing a
 *  pet companion to the trip"). `m.hasPet` is Core's one answer to that
 *  question (see `buildModel`), so both the drawing AND the scene height that
 *  pays for it go away together. The rows are still in the bag list and the
 *  zone sums — only the figure is gated. */
var COMPANION_LAYERS = { dog: 1, 'dog-sleep': 1 };
function companionRows(m) {
  if (!m || m.hasPet !== true) return [];
  return m.rows.filter(function (r) {
    return COMPANION_LAYERS[String((r && r.layer) || '').trim().toLowerCase()] === 1;
  });
}

/** THE BODY, as ONE block: the worn pill, the person wearing the kit, and the
 *  companion's own figure when a pet is on the trip.
 *
 *  IT IS THE WORN-IN-BODY VIEW'S SUBJECT, drawn here because this file owns the
 *  figure renderer (`figureHtml`) and the model that gates the companion
 *  (`companionRows`). It used to sit in the PACK view beside the bag; the pack
 *  view is now the bag alone — one subject, one renderer — and the body belongs
 *  to the view about the body (user request: "we got the backpack 3d and the worn
 *  in body and companion figure remove the last 2, as we already have them in the
 *  layering tab ... in the layering tab we need to draw the companion if
 *  applicable as well").
 *
 *  IT IS ALSO WHY THE BAG'S HEIGHT NO LONGER PAYS FOR IT. `--glm-figne` and the
 *  `figuresNeed` estimate that fed it are gone: the scene is sized by the BAG
 *  (which is the file's oldest rule) and this block is sized by the panel it now
 *  lives in, where `.glm-lay-fig` owns the width budget and the chip column
 *  scrolls.
 *
 *  EMPTY IS A STATE, not a hole: no worn rows and no companion returns '', and
 *  the Layering view draws no figure column at all. */
function figuresHtml(m, state) {
  var companions = companionRows(m);
  if (!m.wornCount && !companions.length) return '';
  var out = '<div class="glmpack-figures">';
  if (m.wornCount) {
    /* THE WORN PILL. It sits above the person whose clothes it counts. Its
       values are OUTSIDE the translated fragments, because a translated node is
       rewritten to textContent and anything interpolated inside one is destroyed
       by the first language switch. */
    out += '<p class="glmpack-figpill">' +
      '<span class="glmpack-figpill-cap">' + _esc(_t('widget.gearPack.loadmap.wornCap', 'Worn — on body')) + '</span>' +
      '<span class="glmpack-figpill-val"><b>' + _esc(fmtKg(m.wornG)) + '</b><i>' + m.wornCount + '</i></span></p>';
    out += figureHtml(m.worn, 'human', state);
  }
  if (companions.length) {
    out += '<div class="glmpack-figcomp">' +
      '<p class="glmpack-figcap">' + _esc(_t('widget.gearPack.loadmap.companionFig', 'Companion')) + '</p>' +
      figureHtml(companions, 'companion', state) +
      '<p class="glmpack-figcap-sub">' + _esc(_t('widget.gearPack.loadmap.companionNote',
        'gear for your dog \u2014 packed in the bag')) + '</p></div>';
  }
  return out + '</div>';
}

/* The WORN group: the items the simulator's tables list as worn, shown beside
   the bag instead of silently dropped. Built ONCE and appended to every exit of
   `listHtml` so a sort or a zone filter cannot hide a fact — a group that only
   appeared in one branch is exactly how the report this fixes was produced.
   It contributes to NONE of the bag numbers: not the tabs, not the bar, not the
   totals, not the load centre. */
function wornHtml(m, state) {
  if (!m.wornCount) return '';
  var out = '<details class="glm-zonegroup glm-worngroup" data-zonegroup="worn"' +
    (state && state.zone && state.zone !== 'worn' ? ' hidden' : '') + '>' +
    '<summary class="glm-zonehead"><span class="glm-sw glm-worn-sw"></span>' +
    _esc(_t('widget.gearPack.loadmap.wornCap', 'Worn — on body')) +
    '<span class="glm-zsum">' + _esc(fmtKg(m.wornG) + ' \u00b7 ' + m.wornCount) + '</span></summary>' +
    '<p class="glm-wornnote">' + _esc(_t('widget.gearPack.loadmap.wornSub',
      'You are wearing these — they are not in the bag.')) + '</p><div class="glm-rows">';
  m.worn.forEach(function (r) {
    out += '<div class="glm-row is-static" data-zone-row="worn">' +
      '<span class="glm-nm">' + _esc(r.name) + '</span>' +
      (r.ghost ? '<span class="glm-tag">' + _esc(_t('widget.gearPack.loadmap.ghost', 'not in closet')) + '</span>' : '') +
      '<span class="glm-wt' + (r.known ? '' : ' is-zero') + '">' +
      _esc(r.known ? fmtKg(r.weightG) : '0 g') + '</span></div>';
  });
  out += '</div>';
  return out + '</details>';
}

function listHtml(m, state) {
  var out = '<div class="glm-sort" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.sort', 'Sort items')) + '">' +
    '<button type="button" data-sort="zone" aria-pressed="' + (state.sort !== 'weight') + '">' + _esc(_t('widget.gearPack.loadmap.sortZone', 'by zone')) + '</button>' +
    '<button type="button" data-sort="weight" aria-pressed="' + (state.sort === 'weight') + '">' + _esc(_t('widget.gearPack.loadmap.sortWeight', 'heaviest')) + '</button></div>';
  if (!m.rows.length) {
    return out + '<p class="glm-empty">' + _esc(_t('widget.gearPack.loadmap.empty', 'Nothing packed yet — mark items in the checklist and this fills in.')) + '</p>' + wornHtml(m, state);
  }
  /* FIND, BY NAME (audit). A pack of 30 rows had one way to narrow it — a zone
     pill — and no way at all to find a row you already knew the name of. The
     field is a real `<input type="search">`, its result count is a live region,
     and the filter runs on the DOM instead of re-rendering the dialog (a
     keystroke must not rebuild the 3D scene under the pointer). `_listQuery`
     survives a re-render, so sorting or picking a row does not clear it. */
  out += '<div class="glm-find">' +
    '<input type="search" class="glm-find-in" data-glm-search value="' + _esc(_listQuery) + '" ' +
      'placeholder="' + _esc(_t('widget.gearPack.loadmap.findPlaceholder', 'Find an item')) + '" ' +
      'aria-label="' + _esc(_t('widget.gearPack.loadmap.findAria', 'Find an item in the bag by name')) + '">' +
    '<span class="glm-find-status" role="status" aria-live="polite" data-glm-search-status></span>' +
  '</div>' +
  '<p class="glm-find-none" data-glm-search-empty hidden>' +
    _esc(_t('widget.gearPack.loadmap.findNone', 'No item in the bag matches that name.')) + '</p>';
  /* THE PAGE SCROLLS, NOT THE CARD. The list used to cap itself at 44vh inside a
     dialog that already scrolls — the same nested-scroller the guidance list
     gave up (user request: "expand this instead of having a scroll"). With a
     name filter to narrow it, growing is the better answer. */
  out += '<div class="glm-list">';
   /* GROUPED BY ZONE, or sorted by weight. The group header carries the zone's own
     kg and share, so the list states the same numbers the figure and the bar do
     \u2014 a flat list made the reader recompute every zone's total by eye. */
  function rowHtml(r) {
    var on = state.row === r.name;
    var known = r.known;
    return '<button type="button" class="glm-row' + (on ? ' is-on' : '') + '" ' +
      'data-row="' + _esc(r.name) + '" data-zone-row="' + _esc(r.zone) + '" ' +
      'data-zeroweight="' + (known ? 0 : 1) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
      '<span class="glm-sw" style="background:' + COLORS[r.zone] + '"></span>' +
      '<span class="glm-nm">' + _esc(r.name) + '</span>' +
      (r.ghost ? '<span class="glm-tag">' + _esc(_t('widget.gearPack.loadmap.ghost', 'not in closet')) + '</span>' : '') +
      '' +
      (known ? '' : '<span class="glm-tag is-why">' + _esc(_t('widget.gearPack.loadmap.noWeightKnown', 'no weight known')) + '</span>') +
      '<span class="glm-wt' + (known ? '' : ' is-zero') + '">' + _esc(known ? fmtKg(r.weightG) : '0 g') + '</span></button>';
  }
  if (state.sort === 'weight') {
    var all = m.rows.slice().sort(function (a, b) {
      return (b.weightG - a.weightG) || String(a.name).localeCompare(String(b.name));
    });
    out += '<div class="glm-zonegroup" data-zonegroup="all"><div class="glm-rows">';
    all.forEach(function (r) { out += rowHtml(r); });
    return out + '</div></div>' + wornHtml(m, state) + '</div>';
  }
  zonesInReadOrder(PACK_ZONES).forEach(function (z) {
    var bucket = m.byZone[z.id];
    if (!bucket || !bucket.n) return;
    var g = bucket.g;
    var pct = m.totalG ? Math.round(g / m.totalG * 100) : 0;
    /* `hidden`, not a dim class: a group that is present but faint still reads out
       every one of its rows to a screen reader, which is the opposite of a filter. */
    /* A GROUP IS A <details>: collapsed by default, because a dialog that lists
       every packed item at once is the wall of rows the reader has to scroll past
       to reach the checks (user request 2026-11-25: "make the groups collapsable
       and collapsed by default so it is a bit easier to read and not so
       overwhelming"). The summary IS the group header — same swatch, name and
       kg/share — so collapsing hides rows, never the numbers. */
    out += '<details class="glm-zonegroup" data-zonegroup="' + z.id + '"' +
      (state.zone && state.zone !== z.id ? ' hidden' : '') + '>' +
      '<summary class="glm-zonehead"><span class="glm-sw" style="background:' + COLORS[z.id] + '"></span>' +
      _esc(zoneLabel(z.id)) + '<span class="glm-zsum">' + _esc(fmtKg(g) + ' \u00b7 ' + pct + '%') + '</span></summary><div class="glm-rows">';
    bucket.rows.slice().sort(function (a, b) {
      return (b.weightG - a.weightG) || String(a.name).localeCompare(String(b.name));
    }).forEach(function (r) { out += rowHtml(r); });
    out += '</div></details>';
  });
  return out + wornHtml(m, state) + '</div>';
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
    /* The two failures are DIFFERENT problems, so they get different advice:
       over the max the core is a brick and the fix is to move weight DOWN, and
       under the min the load is riding high and the fix is to move it ACROSS. One
       sentence that named the range and stopped there told the reader the number
       and nothing about which way to move it. */
    out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.coreBad', 'Core holds {kg} ({pct}%)', { kg: zoneKg('core'), pct: corePct })) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.coreBadWhy', 'outside the {min}–{max}% that keeps the load against your spine.', { min: core.min, max: core.max })) + ' ' +
      _esc(corePct > core.max
        ? _t('widget.gearPack.loadmap.coreBadDown', 'Move the densest items toward the base.')
        : _t('widget.gearPack.loadmap.coreBadUp', 'More of the load belongs against your spine.'))]);
  }
  var crown = G.crown || { max: 25, why: 'a heavy crown pulls you backwards' };
  if (crownPct <= crown.max) {
    out.push(['ok', '✓', '<b>' + _esc(_t('widget.gearPack.loadmap.crownOk', 'Crown holds {kg} ({pct}%)', { kg: zoneKg('crown'), pct: crownPct })) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.crownOkWhy', 'light enough that {why}.', { why: crown.why }))]);
  } else {
    out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.crownBad', 'Crown holds {kg} ({pct}%)', { kg: zoneKg('crown'), pct: crownPct })) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.crownBadWhy', 'over the {max}% where a heavy crown starts {why}. Swap it with something in the base.', { max: crown.max, why: crown.why }))]);
  }
  var base = G.base || { min: 20, why: 'a light base leaves the pack resting on the core' };
  if (basePct >= base.min) {
    out.push(['ok', '✓', '<b>' + _esc(_t('widget.gearPack.loadmap.baseOk', 'Base holds {kg} ({pct}%)', { kg: zoneKg('base'), pct: basePct })) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.baseOkWhy', 'the bottom of the bag is doing the ballast.'))]);
  } else {
    out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.baseBad', 'Base holds only {kg} ({pct}%)', { kg: zoneKg('base'), pct: basePct })) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.baseBadWhy', 'under {min}%, so {why}. Move the sleep system, and the food sack, down.', { min: base.min, why: base.why }))]);
  }
  var side = G.side || { maxKg: 700, why: 'weight at the pack\u2019s edge sways' };
  if ((kg.side || 0) >= side.maxKg) {
    out.push(['warn', '!', '<b>' + _esc(_t('widget.gearPack.loadmap.sideBad', '{kg} rides in the side pocket', { kg: zoneKg('side') })) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.sideBadWhy', '{why}. A reservoir against your back is the easy move, or match the weight on both sides.', { why: side.why }))]);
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
  /* The rows are NAMED, and at most three: a check that says "3 rows were
     guessed" leaves the reader to go and find them, while a list of twenty
     buries the three that matter. The tail counts the rest. */
  var nameUpTo = function (rows) {
    var head = rows.slice(0, 3).map(function (r) { return _esc(r.name); }).join(', ');
    return rows.length > 3
      ? head + ' ' + _esc(_t('widget.gearPack.loadmap.guessedMore', 'and {n} more', { n: rows.length - 3 }))
      : head;
  };
  if (m.guessed.length) {
    /* Guesswork is surfaced as a named warning; the reader can set a zone in the
       gear editor if any of these are exceptions. */
    out.push(['warn', '?', '<b>' + m.guessed.length + ' ' + _esc(_t('widget.gearPack.loadmap.guessedN', 'row(s) placed by guesswork')) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.guessedWhy', 'nothing knows where {names} belong, so the shares above are a starting point. Set a zone on any of them in the gear editor if this is an exception.', { names: nameUpTo(m.guessed) }))]);
  }
  if (m.unknown.length) {
    out.push(['bad', '!', '<b>' + m.unknown.length + ' ' + _esc(_t('widget.gearPack.loadmap.unknownN', 'row(s) with no known weight')) + '</b> — ' +
      _esc(_t('widget.gearPack.loadmap.unknownWhy', 'counted as 0 g here, so the shares above understate the bag: {names}.', { names: nameUpTo(m.unknown) }))]);
  }
  return '<ul class="glm-checks">' + out.map(function (c) {
    return '<li class="is-' + c[0] + '"><span class="glm-ck" aria-hidden="true">' + c[1] + '</span><span>' + c[2] + '</span></li>';
  }).join('') + '</ul>';
}

/* NINE rules. Each rule is a scannable disclosure: short summary + expandable detail.
   Rule 1 carries a SOURCE line pointing back at the figure behavior. */
var GUIDANCE_ICONS = {
  r1: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v18"></path><path d="M8 7l4-4 4 4"></path><rect x="7" y="11" width="10" height="8" rx="2"></rect></svg>',
  r2: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 20h16"></path><path d="M7 20V9l5-4 5 4v11"></path><path d="M9 20v-5h6v5"></path></svg>',
  r3: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 2l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6L7.1 17.2 8 11.7 4 7.8 9.5 7z"></path></svg>',
  r4: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="M8 12h8"></path><path d="M12 8v8"></path></svg>',
  r5: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3s5 5.5 5 9a5 5 0 1 1-10 0c0-3.5 5-9 5-9z"></path></svg>',
  r6: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="4" y="4" width="16" height="16" rx="3"></rect><path d="M8 9h8"></path><path d="M8 13h8"></path><path d="M8 17h5"></path></svg>',
  r7: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 6h13"></path><path d="M8 12h13"></path><path d="M8 18h13"></path><path d="M3 6h.01"></path><path d="M3 12h.01"></path><path d="M3 18h.01"></path></svg>',
  r8: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 7h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z"></path><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>',
  r9: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 22s7-4.4 7-11a7 7 0 1 0-14 0c0 6.6 7 11 7 11z"></path><circle cx="12" cy="11" r="2.5"></circle></svg>'
};
var GUIDANCE = [
  ['r1', 'Heaviest against your back, at mid-back.', 'Keep dense weight close to your spine, mid-back.',
    'The near panel is the one that touches your spine. Put the densest load on it, between your shoulder blades \u2014 not at the very bottom, where the pack sags and hangs off your shoulders. A rigid canister is the one thing that needs a buffer: wrap it in the tent body or a spare layer so it does not poke you.',
    'This is why EVERY item in the map is drawn against that panel: the bag has one depth, gear is pushed back into it, and the load-centre line wants to land in the marked band.'],
  ['r2', 'Bulky and light goes low.', 'Put sleep system and light bulky gear in the base.',
    'The sleep system and camp-only gear ballast the bottom third without lifting the centre of gravity. In this map that is the base zone, and food rides there too: it is bulky, it is light, and a stuff sack makes it one thing to pull rather than five. Ditch the stuff sack and shove the quilt in loose \u2014 it fills the corners at the base instead of leaving a gap. A bear canister is the exception: it is dense and rigid, so it belongs against your spine in the core, and you can set that on the item.', ''],
  ['r3', 'The crown is for the trail.', 'Keep quick-access trail items light and on top.',
    'Rain shell, warmth, first aid, map, snacks \u2014 what you reach for while moving. Keep it light; a heavy crown tips you backwards.', ''],
  ['r4', 'The belt carries the weight, not your shoulders.', 'Use hip belt for carry support and quick-access items.',
    'A fitted hip belt takes most of the load, which is why belt pockets hold what you want without stopping: snacks, phone, map, sunscreen. The app cannot measure how your belt fits, so it will not tell you a share of the weight to aim for.', ''],
  ['r5', 'Water low and central \u2014 or split evenly.', 'Keep water weight stable and balanced.',
    '1 L is 1 kg. A reservoir against your back sways less than bottles at the edges; if you drink on the move and use side pockets, put the same weight on both sides. Side pockets are for bottles you can reach and swap without taking the pack off.', ''],
  ['r6', 'Fill the space, and keep it close.', 'Pack tight so the load stays close to your back.',
    'A full pack carries better than a loose one, and a pack that bulges away from your back pulls you backwards. Fill dead space with the soft things, and tighten the compression straps as the food goes.', ''],
  ['r7', 'Pack in the order you will need it.', 'Deep camp gear, top day/rain gear.',
    'Camp-only gear deepest, day-items and rain gear on top. If you have to unpack the whole bag to reach your lunch, the layers are in the wrong order.', ''],
  ['r8', 'The mesh pocket is the wet/dry gateway.', 'Use outside pocket for wet/dirty/quick items.',
    'Wet fly, tarp, trowel, map, dirty camp shoes \u2014 the things you do not want touching your dry gear. In this map that is the Outside zone, which is why it is drawn apart from the bag rather than as another tier inside it.', ''],
  ['r9', 'Keep the SOS device on your body.', 'Keep emergency comms on you, not in the pack.',
    'A satellite messenger or PLB clipped to a shoulder strap stays with you if you swim a river and the pack does not. The app cannot see what is on your body, so this is a rule rather than a check.', '']
];

function guidanceHtml() {
  return '<div class="glm-rules" role="list">' + GUIDANCE.map(function (g) {
    var id = g[0];
    var title = _t('widget.gearPack.loadmap.' + id, g[1]);
    var shortDesc = _t('widget.gearPack.loadmap.' + id + 'short', g[2]);
    var body = _t('widget.gearPack.loadmap.' + id + 's', g[3]);
    var src = g[4] ? _t('widget.gearPack.loadmap.' + id + 'src', g[4]) : '';
    var icon = GUIDANCE_ICONS[id] || '';
    return '<details class="glm-rule" role="listitem">' +
      '<summary class="glm-rule-sum">' +
        '<span class="glm-rule-ico" aria-hidden="true">' + icon + '</span>' +
        '<span class="glm-rule-copy">' +
          '<span class="glm-rule-title">' + _esc(title) + '</span>' +
          '<span class="glm-rule-short">' + _esc(shortDesc) + '</span>' +
        '</span>' +
        '<span class="glm-rule-chev wg-sec-chevron" aria-hidden="true">\u25be</span>' +
      '</summary>' +
      '<div class="glm-rule-body">' +
        '<p>' + _esc(body) + '</p>' +
        (src ? '<p class="glm-src">' + _esc(src) + '</p>' : '') +
      '</div>' +
    '</details>';
  }).join('') + '</div>';
}

/** An EMPTY BAG IS A STATE, NOT AN ABSENCE.
 *
 *  The map is reachable from the Gear Optimizer's Explore card, which works on
 *  the gear LIBRARY rather than the pack. Someone who owns 20 items, has not
 *  packed any of them, and clicks "Load Map" got an empty figure whose entire
 *  message was "0 g in the bag / 0 items placed" and a bag with nothing in it
 *  (user report: "not able to display any items"). That reads as a broken
 *  feature rather than as "you have not packed anything yet", and the two
 *  causes need different words:
 *
 *    · no PACK at all  \u2014 there is nothing to be inside
 *    · a pack, but empty \u2014 the bag exists and nothing is in it yet
 *
 *  Both say what to do, and neither invents a number. A no-pack bag is NOT
 *  reported as a full comfort-load verdict, and an empty one is not reported
 *  as a load-centre problem. */
function emptyStateHtml(m) {
  if (m.rows.length) return '';
  /* THREE causes need different words, and the third is the one this dialog
     used to get wrong: a PROJECTED pack can be empty for a completely different
     reason than a ticked one, and telling that reader to go and tick their
     Gear Checklist sends them to a panel they never opened, for a checklist that
     would not produce the pack they were just looking at (user report). */
  var simulated = m.origin === 'simulator';
  var noPack = !m.packName;
  var title, body;
  if (simulated) {
    title = _t('widget.gearPack.loadmap.emptySimulated', 'Nothing projected for these conditions');
    body = _t('widget.gearPack.loadmap.emptySimulatedBody',
      'The live simulator recommends no gear for this temperature, weather and trip style \u2014 so there is nothing to place. Change the conditions, or pack items in the Gear Checklist to see them here.');
  } else if (noPack) {
    title = _t('widget.gearPack.loadmap.emptyNoPack', 'No pack yet');
    body = _t('widget.gearPack.loadmap.emptyNoPackBody',
      'This map shows where each item goes inside a pack. Add a backpack to your gear closet and this will show where everything sits in it.');
  } else {
    title = _t('widget.gearPack.loadmap.emptyNothingPacked', 'Nothing packed yet');
    body = _t('widget.gearPack.loadmap.emptyNothingPackedBody',
      'Your pack is ready, but nothing is in it yet. Tick items in the Gear Checklist and this will show where each one belongs \u2014 and what it costs you to move it.');
  }
  return '<p class="glm-empty" role="status">' +
    '<b>' + _esc(title) + '</b> ' + _esc(body) + '</p>';
}

/** The whole dialog body. */
function bodyHtml(m, state) {
  /* The SCENE is rendered FIRST and the header is built from its RESULT. The
     load centre the header quotes is MEASURED from the item layout the figure
     produced \u2014 `packSceneHtml` publishes `m.cog` / `m.cogZone` \u2014 so building the
     header first would print the PREVIOUS render's centre, or nothing at all on
     a first paint. */
  var scene = packSceneHtml(m, state);
  /* WHICH VIEW the full-width card shows. `pack` is the DEFAULT and the only
     view that draws the scene, so the bag still has exactly one renderer; the
     Layering view draws the BODY, not a second bag (GearLoadMapLayering.mjs).

     THE SCENE IS STILL BUILT on the Layering view, and it has to be: the rule
     above is that the header is built from the scene's RESULT, because
     `packSceneHtml` is what publishes the MEASURED load centre (`m.cog` /
     `m.cogZone`) that `subHtml` quotes. Skipping it to save the markup would
     leave the header quoting the previous render's centre, or nothing at all.

     THE FIGURES ARE PASSED IN, and only the WORN rows go on the person: a
     carried spare is not ON a body, and drawing it on one is the exact claim the
     view's Worn / In-the-bag groups exist to avoid. The companion is drawn too,
     because its kit IS carried and would otherwise be invisible here — that is
     what `figuresHtml` separates. It returns '' for an empty pack, so the guard
     here is for the reader, not for the markup. */
  var layering = state.tab === 'layering';
  /* ONE control strip. The view switch (Pack / Layering) and the scene mode
     (Outside / Both / Inside) answer two questions about the SAME card, so they
     share one row with a divider between them instead of stacking as two bars —
     a card that opens on two unrelated-looking rows reads as two features.
     Each group keeps its own `.glm-modes` wrapper and its own accessible name,
     so a screen reader still hears two switches, not one six-way one. The
     divider is an ELEMENT between the groups, not a `gap` on either of them: a
     gap belongs to the flex container it is declared on, so it would land
     BETWEEN TWO CHIPS of one group rather than between the groups. */
  /* The badge numbers are the MODEL's own: the bag's rows and the worn
     bucket's, the same two numbers the sub-header, the pill and the list
     already print — so a badge cannot count something the view does not draw. */
  /* THE MODE ROW BELONGS TO THE BAG, so it is drawn only in the view that has
     one. `Outside / Both / Inside` chooses which FACE of the bag scene to face
     the reader — it re-modes `.glmpack-rig`, which only the Pack view draws.
     On the Worn-in-body tab there is no bag and no scene, so the switch named
     something that could not change what was on screen: pressing it repainted
     the SAME order of layers (user report: "if worn in body we don't need
     [Outside/Both/Inside] — hide it"). The DIVIDER goes with it, because its
     only job was to separate the two groups, and a rule between one group and
     nothing is a stray mark.

     The choice is NOT discarded: `state.mode` is untouched, so switching back
     to Pack lands on the face the reader had chosen. Hidden, not reset. */
  var minimal = !!state.minimal;
  if (minimal) {
    state.mode = 'inside';
    state.heat = false;
    layering = false;
  }
  var sub = minimal ? '' : subHtml(m, state);
  var switchRow = minimal ? '' : ('<div class="glm-switchrow">' +
    viewTabsHtml(state, { pack: m.count, worn: m.wornCount }) +
    (layering
      ? ''
      : '<span class="glm-mode-sep" aria-hidden="true"></span>' + modeRowHtml(state)) +
    '</div>');
  /* ONE view, and it orbits. There is no 2D/3D switch: two renderers of
     one bag is two things that can disagree, and the default orbit is
     near head-on so the first thing drawn IS the flat diagram. The scene
     is rebuilt on selection, but the ORBIT ANGLE is UI state that lives
     outside the markup (see `_wire`), so a tap never resets the turn. */
  var packView = scene;
  var packInner = sub + switchRow + (layering
    ? layeringViewHtml(m, state, {
        figuresHtml: figuresHtml(m, state),
        fmtKg: fmtKg, zoneLabel: zoneLabel
      })
    : packView);
  var body = '<div class="glm-body">' +
      '<div class="glm-col is-full">' +
        card('td_glm_pack_expanded',
          layering
            ? _t('widget.gearPack.loadmap.layeringTitle', 'Layering order')
            : _t('widget.gearPack.loadmap.onBack', 'On your back'),
          packInner) +
      '</div>';
  if (!minimal) {
    body += '<div class="glm-col">' +
        /* ONE CARD OWNS THE BAG'S CONTENTS (audit). The zone FILTER lived in a
           "Load distribution" card and the rows it hid lived in "Inside the
           bag" below — a control separated from its subject, and on a narrow
           dialog two cards apart. The bar, the filter, the sort, the search and
           the list are one question, so they are one card. */
        card('td_glm_list_expanded', _t('widget.gearPack.loadmap.inside', 'Inside the bag'),
          distributionHtml(m, state) + listHtml(m, state) + checksHtml(m)) +
      '</div>' +
      '<div class="glm-col">' +
        card('td_glm_rules_expanded', _t('widget.gearPack.loadmap.rules', 'How hikers pack it'), guidanceHtml()) +
      '</div>';
  }
  body += '</div></div>';
  return '<div class="glm' + (minimal ? ' glm--minimal' : '') + '">' + emptyStateHtml(m) + body;
}
function modeBtn(mode, current, label) {
  return '<button type="button" class="glm-mode' + (mode === current ? ' is-on' : '') + '" data-mode="' + mode + '" aria-pressed="' + (mode === current) + '">' + _esc(label) + '</button>';
}
/** The "What to show" mode row, built as its own reusable block so the shared
 *  control strip can place it BESIDE the view tabs without either switch
 *  inheriting the other's wrapper. It keeps its own class (`.glm-modes`) and its
 *  own accessible name: two switches, one row. The divider between them belongs
 *  to the strip, not here — a separator inside this row would sit between two of
 *  ITS chips. */
function modeRowHtml(state) {
  var cur = state.mode || 'both';
  return '<div class="glm-modes" role="group" aria-label="' + _esc(_t('widget.gearPack.loadmap.whatToShow', 'What to show')) + '">' +
      modeBtn('outside', cur, _t('widget.gearPack.loadmap.mOutside', 'Outside')) +
      modeBtn('both', cur, _t('widget.gearPack.loadmap.mBoth', 'Both')) +
      modeBtn('inside', cur, _t('widget.gearPack.loadmap.mInside', 'Inside')) +
    '</div>';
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

export { buildModel, bodyHtml, MODAL_ID, injectGearLoadMapStyles, loadMapStylesCss, loadMapPrintPayload, exportGearLoadMapPdf };

/**
 * The dialog's own stylesheet, as TEXT — the ONE copy of it, scoped entirely to
 * `.glm*` classes (no bare element selector, because every partial in this app
 * lands in one global cascade, AGENTS.md §5.1).
 *
 * It is a FUNCTION rather than the body of the injector below because the PDF
 * payload needs the same sheet in a DIFFERENT document (the print window), and a
 * second copy of this much CSS is a second thing to drift: the printed map would
 * then be laid out by rules the dialog no longer has — the same "one owner per
 * thing that must not disagree" the module's own header states for the bag
 * renderer (AGENTS.md §4.3).
 *
 * `return (` on its own line, not a bare `return` + newline: that would ASI into
 * `return;` and silently make the whole sheet `undefined`.
 */
function loadMapStylesCss() {
  return (
    /* ── THE PROPERTIES THAT MOVE EVERY FRAME ARE REGISTERED, and that is a
    /* ── THE PROPERTIES THAT MOVE EVERY FRAME ARE REGISTERED, and that is a
       PERFORMANCE contract, not decoration.

       `--glm-rx` and `--glm-ry` are written on the RIG on every orbit frame. An
       UNREGISTERED custom property INHERITS, so the engine cannot know that only
       the rig reads it and must treat the write as invalidating every descendant
       that could inherit it \u2014 measured on the served app: 186 nodes in the
       rig's subtree for a 13-item pack, and a 200-frame synthetic orbit cost
       332ms against a 38.7ms floor (~8.6x) purely in style recalc. Registering
       them with `inherits:false` states what is ALREADY TRUE \u2014 only the rig's
       own transform reads them (see `.glmpack-rig`) \u2014 so the per-frame write
       stops touching the subtree entirely. The 3D depth cue IS that transform,
       so nothing about the scene changes.

       `--glm-zoom` and `--glm-face-dir` genuinely DO have to inherit (the body
       figures read the one, the item walls read the other), so they are
       registered with `inherits:true` and written ONLY WHEN THEY CHANGE (see
       `applyOrbit`), which keeps them off the per-frame path during a drag.

       A browser without `@property` IGNORES these four rules and behaves exactly
       as it does today \u2014 correct, just slower \u2014 so this cannot regress the
       render anywhere; it is a pure subtraction of invalidation work. */
    '@property --glm-rx{syntax:"<number>";inherits:false;initial-value:0;} ' +
    '@property --glm-ry{syntax:"<number>";inherits:false;initial-value:0;} ' +
    '@property --glm-zoom{syntax:"<number>";inherits:true;initial-value:1;} ' +
    '@property --glm-face-dir{syntax:"<angle>";inherits:true;initial-value:90deg;} ' +
    '.glm{--glm-fg:var(--text-primary,#f8fafc);--glm-dim:var(--text-secondary,#cbd5e1);--glm-mute:var(--text-tertiary,#94a3b8);--glm-line:rgba(255,255,255,0.10);color:var(--glm-fg);font-size:14px;} ' +
    /* `align-items:baseline`, NOT the default `normal` (= stretch), and it is a
       MEASURED fix rather than a preference. The row mixes 12px text with 14px
       `<b>` numbers, so its items have different intrinsic line heights; under
       `stretch` every item on a line is stretched to the tallest, and an item
       whose whole text is 12px keeps its 16.8px line box at the TOP of the
       taller 19.6px box. Measured at 1900px wide, where all five items share
       ONE line: the four items carrying a `<b>` put their text centre at
       35.8px, and "Comfort load unknown" — the only one with no 14px run — at
       34.0px, i.e. 1.8px high. That is the user report ("some elements are not
       vertically centered"), and it is PRE-EXISTING: the empty-pack row it
       shows up in has no worn pill in it either way. Baseline alignment is
       exact for a row of labels; `center` would leave 0.6px of the same error. */
    /* FIVE FACTS ON ONE LINE, when the width has it: the gaps are tight enough
       that a desktop row is one line, and `wrap` is what keeps a 320px phone
       readable — never `nowrap`, which would overflow. */
    '.glm-sub{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 14px;padding:9px 22px;border-bottom:1px solid var(--glm-line);background:rgba(15,23,42,0.6);font-size:12px;color:var(--glm-mute);} ' +
    '.glm-card-body > .glm-sub{padding:0 0 10px;margin:0 0 10px;border-bottom:1px solid var(--glm-line);background:transparent;} ' +
    /* The EMPTY state. It sits directly under the header strip, because that is
       where a reader's eye already is after the "0 items placed" row told them
       the bag is empty — the two have to read as one statement. `role=status`
       on the node: the map is opened by a click, so the state is announced
       without stealing focus. */
    '.glm-empty{margin:0;padding:11px 22px;border-bottom:1px solid var(--glm-line);' +
      'background:rgba(56,189,248,0.06);font-size:12.5px;line-height:1.5;color:var(--glm-fg);} ' +
    '.glm-empty b{color:#fff;margin-right:4px;} ' +
    /* The WORN group. Read-only — these items are on your body, not in the bag,
       so they carry no zone swatch colour, no tap target and no share. The
       dashed rule marks it off from the bag's own groups; purple matches the
       not-in-closet identity already used by the tag inside a worn row. */
    '.glm-worngroup{margin-top:6px;border-top:1px dashed var(--glm-line);} ' +
    '.glm-worn-sw{background:#a78bfa;} ' +
    '.glm-wornnote{margin:0;padding:0 12px 9px;font-size:11.5px;color:var(--glm-mute);} ' +
    '.glm-row.is-static{cursor:default;} ' +
    '.glm-row.is-static:hover{background:transparent;} ' +
    '.glm-sub b{color:var(--glm-fg);font-size:14px;font-weight:700;} ' +
    '.glm-unknown{color:var(--warning,#fbbf24);} ' +
    /* The provenance strip \u2014 an accent edge so it reads as a status, not as
       another measurement competing with the kg beside it. */
    '.glm-origin{color:#c4b5fd;border-left:2px solid rgba(167,139,250,.55);padding-left:8px;} ' +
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
    '.glmpack{display:flex;flex-wrap:wrap;gap:10px;align-items:stretch;} ' +
    /* THE HUD'S CONTAINING BLOCK, and deliberately NOT the scroller: a zoom
       grows the stage's scrollable area, and anything absolutely positioned
       inside a scroll container scrolls with it (user report: the HUDs moved
       when zooming). The stage stays inside at its own height; the hint and the
       two HUD rows are this element's children, so they never scroll. */
    '.glmpack-viewport{--glm-hudband:116px;position:relative;align-self:flex-start;flex:1 1 340px;min-width:0;display:flex;flex-direction:column;} ' +
    /* ONE owner for the strip the HUD reserves at the top and the bottom of
       the stage. */
    '.glmpack-stage{--glm-hudband:116px;position:relative;flex:1 1 340px;min-width:0;' +
      /* The scene is capped, not clipped: a full pack scrolls inside it rather
         than growing the widget without bound or losing its top. The CAP is on
         the stage and NOT on `.glmpack-rig`, because the rig's height IS the
         bag's measured height and `placeBand` positions items in exactly those
         coordinates - capping the box would put items outside the bag, which is
         the regression `bandLayout` above documents.
         `touch-action:pan-y` replaced `none`: `none` means the browser never
         pans, which would make a touch-scrolled scene impossible. Vertical touch
         now scrolls, horizontal drag still orbits, and tilt stays on the mouse
         drag and the arrow keys. */
      /* THE HEIGHT IS THE BAG'S, and that is now the ONLY need it has: the
         figures moved to the worn-in-body view, so the scene no longer pays a
         height for a drawing it does not contain (`--glm-figne` and the
         `figuresNeed` estimate behind it are gone). The `max()` that used to
         weigh the two halves was a fix for a scene that held both; with one
         half left, a `max()` against a constant 0 is just the bag's own height. */
      'height:calc(var(--glm-bh,300px) + 190px);' +
      'max-height:min(70vh,max(620px,calc(var(--glm-bh,300px) + 198px)));' +
      'border:1px solid rgba(255,255,255,0.12);border-radius:12px;' +
      'overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;overflow-anchor:none;' +
      'background:radial-gradient(ellipse 70% 55% at 46% 42%, rgba(6,182,212,.07), transparent 70%),' +
      'linear-gradient(180deg, rgba(255,255,255,.03), rgba(255,255,255,.01));' +
      'cursor:grab;touch-action:pan-y;perspective:var(--glm-persp,1000px);perspective-origin:46% 42%;} ' +
    /* The grid backdrop, as a pseudo-element rather than markup: it is decoration
       with no accessible content, and `pointer-events` INHERITS from the rig, so
       it can never swallow a click the way a real child div could. */
    '.glmpack-stage::before{content:"";position:absolute;inset:0;pointer-events:none;' +
      'background-image:linear-gradient(rgba(255,255,255,.02) 1px, transparent 1px),' +
      'linear-gradient(90deg, rgba(255,255,255,.02) 1px, transparent 1px);background-size:40px 40px;' +
      '-webkit-mask-image:radial-gradient(ellipse 70% 60% at 46% 45%, #000, transparent);' +
      'mask-image:radial-gradient(ellipse 70% 60% at 46% 45%, #000, transparent);} ' +
    '.glmpack-stage:active{cursor:grabbing;} ' +
    '.glmpack-stage:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:-2px;} ' +
    /* THE ONE OWNER of "the scene is decoration". A viewport-sized div is
       hit-testable across its whole box and an SVG child takes visiblePainted
       hits, so a real click on an item can land on the decoration while
       `item.click()` in a probe still works. `pointer-events` INHERITS, so this
       single rule covers the faces, the band slabs and the band captions — the
       per-element `none`s that used to sit on each of them were no-ops. The
       ITEMS take the pointer back explicitly, and turning is bound to the STAGE. */
    '.glmpack-rig{position:absolute;left:46%;top:max(calc(var(--glm-bh,300px) / 2), 46%);' +
      'width:var(--glm-bw,240px);height:var(--glm-bh,300px);' +
      'margin-left:calc(var(--glm-bw,240px) / -2);margin-top:calc(var(--glm-bh,300px) / -2);' +
      'transform-style:preserve-3d;transform-origin:50% 50%;pointer-events:none;' +
      'transition:transform .12s ease-out;' +
      'transform:translateY(calc(var(--glm-bh,300px) * (var(--glm-zoom,1) - 1) / 2)) ' +
        'scale(var(--glm-zoom,1)) rotateX(calc(var(--glm-rx,0) * 1deg)) rotateY(calc(var(--glm-ry,0) * 1deg));} ' +
    /* THE SCROLL RANGE OF THE ZOOMED SCENE, as an in-flow spacer: the scroll
       container must offer at least the scaled bag's bottom (its 100% top edge
       plus `bh*(2z-1)/2`) or the lower half is unreachable exactly as the upper
       half was. `max()` repeats the rig's own `top` so the two cannot drift; at
       100% the result is under the stage's own height, so a normal scene gains
       no scrollbar. */
    '.glmpack-stage::after{content:"";display:block;pointer-events:none;' +
      'height:calc(max(var(--glm-bh,300px) / 2, 46%) + var(--glm-bh,300px) * (2 * var(--glm-zoom,1) - 1) / 2 + 24px);} ' +
    /* SCALING SHALL NOT EAT THE ENDS OF THE BAG (user report 2026-11-25: "when
       zoomming in, I can't scroll up and see the top and bottom of the 3d
       backpack. the scroll doesn't take into account when we zoom in").

       A transform does not grow a scroll container's content box: the rig is an
       absolutely positioned box of the bag's own size, `transform-origin` is its
       centre, so a 2x bag extended 50% of its height ABOVE y=0 — and scrollable
       overflow never extends in the negative direction. The top half was painted
       outside the scroll range, so no scroll could reach it.

       The translate keeps the bag's TOP EDGE where 100% puts it (`top` still
       centres the unscaled box) and pushes the growing half DOWN into the scroll
       range: at zoom z the box spans the 100% top edge to `bh*(2z-1)/2` below the
       rig's centre. The `::after` below reserves exactly that much scroll height,
       so the scrollbar and the zoom describe the same bag. */
    /* DRAGGING IS NOT ANIMATED. The `transition` above is what makes the eased
       zoom buttons and the arrow-key nudges feel smooth; on a DRAG it IS the
       lag. Every `pointermove` retargets the transform and restarts a fresh
       120ms interpolation from wherever the previous one had got to, so the pack
       never reaches the pointer \u2014 it perpetually chases it at roughly a tenth
       of the way per frame, and the faster you drag the further behind it
       settles. A drag is DIRECT manipulation and has to be 1:1, so the transition
       is switched off for the duration and the rig is promoted for it. */
    '.glmpack-stage.is-dragging .glmpack-rig{transition:none;will-change:transform;} ' +
    '.glmpack-shell,.glmpack-bands,.glmpack-guides{position:absolute;inset:0;transform-style:preserve-3d;} ' +
    /* TWO PLANES, NOT SIX FACES. The scene used to paint all six sides of a box
       with a border and a tint; a filled box drawn around a tapered silhouette
       reads as the silhouette floating inside a crate, which is exactly the
       report ("do not show the cube that surrounds the backpack as that makes
       the backpack look like a cube"). The four side faces and the front spacer
       are DELETED \u2014 there is no rule for them left to match on. What remains is
       the pack's own outline on the near plane and, on the far plane, that same
       outline plus the shoulder straps. Only `translateZ` survives from the box,
       because that is the part that actually produced depth. */
    '.glmpack-face{position:absolute;inset:0;} ' +
    '.glmpack-f-back{transform:translateZ(calc(var(--glm-pd,118px) / -2));} ' +
    '.glmpack-face svg{display:block;width:100%;height:100%;} ' +
    /* ── THE PACK'S OWN SILHOUETTE, and its DEPTH is the MODE's decision.
       `Outside` puts it on the FRONT plane — that is the pack you are looking at.
       `Both` puts it on the BACK plane, BEHIND the items: the lid, the panel and
       the compression straps are then read around and behind the gear, and
       nothing can cross a label, because a mark 118px behind a chip is pulled
       AWAY from it by the perspective rather than toward it. That is why the
       decoration no longer has to be switched off in `Both` (user report: "the
       both figure shows only inside doesn't show the backpack figure") — depth
       answers it, and hiding the pack was never the right answer. */
    '.glmpack-shellart{position:absolute;inset:0;} ' +
    '.glmpack[data-mode="outside"] .glmpack-shellart{transform:translateZ(calc(var(--glm-pd,118px) / 2 + 1px));} ' +
    '.glmpack[data-mode="both"] .glmpack-shellart{transform:translateZ(calc(var(--glm-pd,118px) / -2 + 1px));} ' +
    '.glmpack-shellart svg{display:block;width:100%;height:100%;} ' +
    /* ── THE BAG'S WALL, as a LOFT (see `packLoftHtml`). Each plane carries the
       same silhouette; the layer spans the depth, so it is NOT inside
       `.glmpack-shellart` (that plane MOVES with the mode, and a wall that moves
       with the mode is a wall that leaves the bag). `preserve-3d` comes from
       `.glmpack-shell`, which already owns it for the shell and the bands. */
    '.glmpack-loft{position:absolute;inset:0;} ' +
    '.glmpack-loft-f{position:absolute;inset:0;} ' +
    '.glmpack-loft-f svg{display:block;width:100%;height:100%;} ' +

    /* What you are looking at, orthogonal to HOW you turned it. `only-outside` is
       the pack itself — its shell, its wall and its lid, pockets and belt;
       `only-inside` is the SECTION through it (one band per compartment, with
       the items in them). */
    '.glmpack[data-mode="inside"] .only-outside{display:none;} ' +
    '.glmpack[data-mode="outside"] .only-inside{display:none;} ' +
    /* The guides are a BACKDROP: `translateZ` BEHIND the back face is what buys
       them "annotate the stack without ever covering an item". */
    '.glmpack-guides{transform:translateZ(calc(var(--glm-pd,118px) / -2 - 2px));} ' +
    '.glmpack-aimband{position:absolute;left:0;right:0;border-top:1px dashed rgba(125,211,252,0.45);' +
      'border-bottom:1px dashed rgba(125,211,252,0.45);background:rgba(125,211,252,0.07);} ' +
    '.glmpack-cogline{position:absolute;left:-8px;right:-8px;height:0;border-top:2px solid #fbbf24;' +
      'box-shadow:0 0 8px rgba(251,191,36,0.5);} ' +
    '.glmpack-cogdot{position:absolute;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;' +
      'background:#fbbf24;box-shadow:0 0 10px rgba(251,191,36,0.8);} ' +
    /* The tag lives with the ITEMS, not with the guides: the crown slab's tint
       was enough to bury it in the backdrop layer, so the label for the aim band
       could not be read at the orientation the band is for. RIGHT-aligned — the
       fill layers label from the LEFT, and the parka layer lands exactly where
       the band starts. */
    '.glmpack-aimtag{position:absolute;right:6px;font-size:8.5px;font-weight:700;letter-spacing:.04em;' +
      'color:#bae6fd;background:rgba(10,14,24,0.86);border:1px solid rgba(125,211,252,0.45);' +
      'border-radius:4px;padding:1px 5px;white-space:nowrap;transform:translateZ(calc(var(--glm-pd,118px) / 2 + 3px));} ' +
    /* The three body slabs. Each band is drawn on BOTH the near and the far face,
       so turning the pack separates the two rectangles and the band reads as a
       slab with thickness — a single rectangle would stay a flat sticker. */
    '.glmpack-slab{position:absolute;left:0;right:0;border-radius:10px;border:1px solid currentColor;} ' +
    /* DRAWN AT ITS COMPRESSED DEPTH, not at the shell. The band's front face sits
       on `CINCH_Z`, just ahead of the gear, because the load is pushed against
       your back and the front panel is cinched down onto it (see `CINCH_Z`).
       The depth it gives up is drawn — not deleted — by `.glmpack-slack` below,
       at the bag's loose front plane. */
    '.glmpack-slab{opacity:.62;transform:translateZ(var(--glm-cinch-z,-26px));} ' +
    /* The FAR face, nested inside the near one: .42 x .62 composites to the .26
       it used to paint on its own. The offset is far-minus-near, so the two
       faces cannot drift apart when the pack depth OR the cinch plane changes;
       it lands the pseudo on the back panel at `-pd/2` either way. */
    '.glmpack-slab::after{content:"";position:absolute;inset:0;border-radius:inherit;' +
      'border:1px solid currentColor;opacity:.42;' +
      'transform:translateZ(calc(var(--glm-pd,118px) / -2 - var(--glm-cinch-z,-26px)));} ' +
    /* THE COMPRESSION ITSELF: two cinch straps across the load and the fabric
       creases between them, drawn as the slab's `::before` so they ride the SAME
       plane the front face now does — they are what pulled it there. `::before`
       is free (the far face is the `::after`), and it takes `currentColor`, which
       the slab's own inline style already sets to the band's hue. */
    /* THE TWO STRAPS ARE THE WHOLE `::before` NOW. It also carried a 1px hatch
       every 12px as "the fabric creases between them" — and `CINCH_Z` is
       `ITEM_Z + 3`, so that texture sat THREE PIXELS IN FRONT OF THE GEAR and
       drew ~11 lines across each zone's items and their own text. Three zones
       made ~33 stripes over the load for a texture nobody read as fabric (user
       report: "the outer layer shows the 3 zones … but it is filled with
       horizontal lines. so it is difficult to read"). The straps ARE the
       compression story and they are two lines; the stripes were decoration
       painted on top of the content. */
    '.glmpack-slab::before{content:"";position:absolute;inset:0;border-radius:inherit;opacity:.18;' +
      'background:' +
      'linear-gradient(180deg,transparent 20%,currentColor 20%,currentColor 21.2%,transparent 21.2%),' +
      'linear-gradient(180deg,transparent 58%,currentColor 58%,currentColor 59.2%,transparent 59.2%);} ' +
    /* THE SLACK THE STRAPS CLOSE. The bag's LOOSE front plane — where the panel
       would sit if nothing were cinched — as a dotted panel. It is a LABEL for
       the dead space, not a second bag: faint, un-filled and dotted (distinct
       from the solid border an ordinary band draws and the dashed one an
       OVERFLOWING band draws), so it reads as the room the straps take up
       rather than as more packing.

       IT IS AN OUTLINE AND NOTHING ELSE, and that is a correction rather than a
       simplification. It used to be filled with a 1px hatch every 8px, and this
       is the FRONT-most layer in the whole scene (`+PACK_D/2`, the loose front
       plane), so its hatching crossed every zone, every item box and every
       caption it sits in front of — ~16 lines per band, ~48 over the bag (user
       report: "the outer layer shows the 3 zones … it is filled with horizontal
       lines. so it is difficult to read"). Every pixel of every other background
       here is free: there is no strip inside a band that carries no content (the
       caption owns the reserved top strip, the items own the rest), so a fill in
       front of the load is a fill OVER the load whatever its pitch. The dotted
       border says "dead space" on its own, costs no content a single stripe, and
       the slack is still NAMED in the legend below the figure. */
    '.glmpack-slack{position:absolute;left:0;right:0;border-radius:10px;' +
      'border:1px dotted currentColor;opacity:.30;' +
      'transform:translateZ(calc(var(--glm-pd,118px) / 2 - 1px));} ' +
    /* A band whose contents need more than its declared SHARE of the bag is
       MARKED. The bag grows to hold them, so this is no longer a clipping
       failure \u2014 it is the one place the figure says "this zone wants more of
       the bag than it is used to getting", which is exactly what a packer
       reorganising needs to see. */
    '.glmpack-slab[data-overflow]{border-style:dashed;border-color:#fbbf24;} ' +
    '.glmpack-slab[data-overflow]::after{border-style:dashed;border-color:#fbbf24;} ' +
    '.glmpack-band{position:absolute;left:0;width:100%;} ' +
    /* Pinned to the TOP of the band, inside the `CAP_H` strip the packer reserved
       (see planBand/placeBand): a vertically-centred caption sits in the middle of
       a short band and lands ON the item above it — measured on the built app,
       the crown caption covered the Rain Shell. AND it rides the plane of the item
       it sits above (`--glm-cap-z`, stamped by the render), because a caption on the
       bag's front face and an item 100px deeper are pulled together by the
       perspective as the pack turns — measured 10px of overlap at 40 degrees, with
       the crown caption sitting on the Rain Shell. At the SAME z the two cannot
       converge at any angle, and the top item is the only one it can ever reach. */
    '.glmpack-band-h{position:absolute;left:6px;top:3px;font-size:9px;font-weight:800;' +
      'letter-spacing:.08em;color:#fff;background:rgba(10,14,24,0.86);border:1px solid rgba(255,255,255,0.16);' +
      'border-radius:5px;padding:1px 6px;white-space:nowrap;' +
      'transform:translateZ(var(--glm-cap-z, 0px));} ' +
    '.glmpack-band-h b{color:#fff;font-variant-numeric:tabular-nums;} ' +
    '.glmpack-band-h i{font-style:normal;color:var(--glm-mute,#94a3b8);} ' +
    /* The band that had to grow the bag: a quiet amber mark, not an error — the
       contents are placed correctly, the bag is simply fuller than its share. */
    '.glmpack-band-more{margin-left:4px;padding:0 4px;border-radius:4px;background:rgba(251,191,36,0.18);' +
      'border:1px solid rgba(251,191,36,0.45);color:#fde68a;font-size:8px;font-weight:800;' +
      'letter-spacing:.04em;text-transform:uppercase;vertical-align:middle;} ' +
    /* The load centre's advice, after the fact it explains. */
    '.glm-cog-advice{color:#bae6fd;font-weight:600;} ' +
    /* WHERE THE PICKED ROW COULD GO INSTEAD — a dashed invitation beside the
       facts, never a permanent row of controls: it exists only while an item is
       selected, because "move" without a subject is a button with no meaning. */
    '.glm-move{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 10px;padding:8px 10px;' +
      'border:1px dashed rgba(56,189,248,.38);border-radius:10px;background:rgba(56,189,248,.07);} ' +
    '.glm-move-lbl{font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;' +
      'color:#7dd3fc;margin-right:2px;} ' +
    '.glm-move-btn{display:inline-flex;align-items:center;gap:5px;margin:0;min-height:32px;padding:0 9px;' +
      'border:1px solid rgba(255,255,255,.14);border-radius:8px;background:rgba(255,255,255,.05);' +
      'color:var(--glm-fg,#f8fafc);font:inherit;font-size:11px;font-weight:600;cursor:pointer;} ' +
    '.glm-move-btn:hover{filter:brightness(1.3);} ' +
    '.glm-move-btn:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glm-move-dot{width:8px;height:8px;border-radius:50%;flex:none;} ' +
    /* the ITEMS. The painted box is sized by the cube root; the TAP target is
       `--glm-hit`, a child the painted box does not clip (overflow:visible),
       floored at 44 and divided by the item's own projection (see hitPxFor) so a
       box behind the mid-plane does not render its target under 44. */
    '.glmpack-item{position:absolute;border:1px solid rgba(255,255,255,0.34);border-radius:5px;padding:0;color:#f8fafc;' +
      'cursor:pointer;overflow:visible;transform-style:preserve-3d;line-height:1.12;text-align:center;pointer-events:auto;' +
      'font-family:var(--font-body, Inter, system-ui, sans-serif);' +
      /* An inset shadow was tried here first and MEASURED as not working: an
         earlier bevel pass scored 2 of 7 items as bevelled and 3 as inverted,
         because the item background is only 19% alpha and the bag interior behind
         it dominates whatever the surface does. The plate + rim below is a
         structural cue rather than a shading one, so it survives a translucent
         face. What is left is a cast shadow and the state glows \u2014 it sits
         OUTSIDE the box, so it darkens the bag behind rather than the face. */
      'box-shadow:0 3px 9px rgba(0,0,0,.5);' +
      'transition:background .1s, border-color .1s, box-shadow .1s, opacity .1s;} ' +
    /* THE RIM AND THE PLATE. The plate is inset by `--glm-bevel`, so what shows
       around it is the item's own wall colour \u2014 a visible edge that reads as the
       box's edge even with the bag dead-on. The label is NOT inset (see
       `itemHtml`), so this costs no text width. */
    '.glmpack-plate{position:absolute;inset:var(--glm-bevel,4px);border-radius:3px;' +
      /* ONE trailing `+`. There were TWO here, and that is not a typo with no
         consequence: `a + +b` is a UNARY plus, so this line's successor was
         evaluated as a NUMBER, became `NaN`, and `.glmpack-in{position:absolute;
         inset:0;display:flex;align-items:center;justify-content:center;` was
         never in the injected sheet at all — the item labels lost their flex
         centring and rendered as unpositioned inline text. Nothing threw, and
         `audit:injected-styles` passed, because a line that ends in `+ +` still
         ends in `+`. */
      'pointer-events:none;box-shadow:0 1px 2px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.28);} ' +
    '.glmpack-in{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;' +
      'padding:0 2px;overflow:hidden;border-radius:4px;} ' +
    '.glmpack-item:hover{background:rgba(255,255,255,0.26);border-color:rgba(255,255,255,0.6);} ' +
    '.glmpack-item.is-on{background:rgba(6,182,212,0.5);border-color:#7dd3fc;box-shadow:0 0 16px rgba(6,182,212,0.55);} ' +
    '.glmpack-item:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    /* A row the app cannot weigh is MARKED (amber edge), and the heaviest row in
       its zone glows — the two are the only two states a box carries that are not
       about its size. */
    '.glmpack-item[data-zeroweight="1"]{border-color:rgba(245,158,11,0.8);} ' +
    '.glmpack-item[data-heavy="1"]{box-shadow:0 0 12px currentColor, inset 0 0 5px rgba(255,255,255,0.2);} ' +
    /* The zone FILTER dims the rest of the FIGURE, not just the list: the reader
       picked a zone to look at one place, and a bag that still shows every other
       item at full strength answers a different question. */
    '.glmpack[data-sel] .glmpack-item{opacity:.2;} ' +
    '.glmpack[data-sel] .glmpack-item.is-on{opacity:1;} ' +
    '.glmpack-hit{position:absolute;left:50%;top:50%;width:var(--glm-hit,44px);height:var(--glm-hit,44px);' +
      'transform:translate(-50%,-50%);} ' +
    /* FILL-IN + HEAT (audit follow-ups). The reveal animates the PLATE and the
       LABEL, never the box: the box's transform carries its depth (`translateZ`)
       and its opacity is the selection dim, so animating either would either
       drop a box out of 3D or make a dimmed item pop back to full while a
       sibling is selected. `--glm-fill-d` is the box's own HEIGHT in the bag, so
       the base appears first — the order the bag is actually packed in. */
    '.glmpack-plate,.glmpack-in{animation:glm-fill .45s ease both;animation-delay:var(--glm-fill-d,0ms);} ' +
    '@keyframes glm-fill{from{opacity:0}to{opacity:1}} ' +
    '@media (prefers-reduced-motion:reduce){.glmpack-plate,.glmpack-in{animation:none;}} ' +
    /* HEAT: the plate's gradient is stamped inline, so the heat layer states its
       own background and wins explicitly. OPACITY carries the share (cool and
       faint \u2192 hot and solid), so two warm boxes still tell two weights apart. */
    '.glmpack[data-heat="1"] .glmpack-plate{background:linear-gradient(180deg, rgba(56,189,248,.85), rgba(251,191,36,.9) 55%, rgba(239,68,68,.95)) !important;opacity:calc(.25 + .75 * var(--glm-heat,0));} ' +
    '.glmpack[data-heat="1"] .glmpack-item{border-color:rgba(248,250,252,.55);} ' +
    /* 40px, not 34: a `.glmpack-heat` button sits on the same row as a
       `.glmpack-seg`, whose OUTER height is its 34px button plus the segment's
       2px padding and 1px border on each side. Border-box sizing (`* {
       box-sizing: border-box }` in the preamble) keeps that arithmetic honest, so
       40 is the number the two controls actually share; the top row also stretches
       its items, which keeps them equal on a coarse pointer where the segment's
       buttons grow to the 44px touch floor. `line-height:1` and `nowrap` stop the
       emoji and the label from making the button taller than the figure it sits
       beside. */
    '.glmpack-heat{display:inline-flex;align-items:center;gap:5px;margin:0;min-height:40px;padding:0 11px;' +
      'border:1px solid var(--glm-line,rgba(255,255,255,.12));border-radius:8px;background:rgba(10,14,24,0.72);' +
      'color:var(--glm-dim,#cbd5e1);font:inherit;font-size:11px;font-weight:600;line-height:1;' +
      'white-space:nowrap;cursor:pointer;} ' +
    '.glmpack-heat[aria-pressed="true"]{background:rgba(251,191,36,0.20);border-color:rgba(251,191,36,0.55);color:#fde68a;} ' +
    '.glmpack-heat:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    /* ZONE LABELS OFF: the captions disappear, the bands and every item stay. */
    '.glmpack[data-zone-labels="0"] .glmpack-band-h{display:none;} ' +
    /* THE LABEL IS MEASURED IN PIXELS, SO IT MUST LAY OUT IN PIXELS TOO (user
       report 2026-12-10: "reduce the height and waste of real estate" on the in-pack
       label). `fitLabel` gives a box's name `fs + 1.2` px per line and the weight
       `fs * 0.82 + 1.5` px, but the text itself inherited the PAGE's line-height
       (1.5 here), so a 7.5 px label was laid out ~11 px tall per line — a third
       more room than the fit had promised, which is what pushed the weight onto
       its own line and left boxes padded out for text nobody could see. The
       declared line-heights are the ones the fit assumes, so the label takes its
       measured height and the box keeps the rest for the figure. */
    '.glmpack-item .g{overflow-wrap:anywhere;line-height:1.12;} ' +
    '.glmpack-item .gw{display:block;font-size:.8em;line-height:1.06;opacity:.72;font-variant-numeric:tabular-nums;} ' +
    /* THE ITEM'S OWN DEPTH. A box with no side face is a CARD: it carries a z
       offset but shows nothing of it, so turning the pack rotates seven flat
       rectangles and the depth cue buys nothing a reader can see. These two are
       real children in the SAME 3D scene (the item keeps `preserve-3d`), each
       hinged on its own edge and swung back to z = 0 … -thick, so the box has
       a front (the item), two sides, and a thickness that GROWS with the
       item's own edge (--glm-thick, stamped by itemHtml) — a 1.8 kg tent is not
       drawn as deep as a folded map. Which side is visible is the turn's
       business; that IS the cue.
       They are decorative: `aria-hidden`, and `pointer-events:none` so a tap
       still resolves to the item, never to its own edge. */
    '.glmpack-side{position:absolute;pointer-events:none;' +
      /* The LIGHT FOLLOWS THE TURN. `--glm-face-dir` is written by `applyOrbit`
         from the yaw SIGN, so rotating the bag moves the bright end of every
         wall to the side now facing the light. It did not before, and that is the
         second half of "not in 3D": boxes lit identically at every angle read as
         printed cards whatever their depth, because a solid under one light gets
         darker as it turns away. A gradient ANGLE (not two colour sets) is what
         carries it, because the item stamps its own zone hue inline and a
         stylesheet rule cannot override that. */
      'background:linear-gradient(var(--glm-face-dir,90deg), var(--glm-sideA, rgba(7,11,22,0.9)), var(--glm-sideB, rgba(7,11,22,0.6)));' +
      'border-radius:3px;} ' +
    '.glmpack-side-l,.glmpack-side-r{top:0;bottom:0;width:var(--glm-thick,10px);} ' +
    '.glmpack-side-t,.glmpack-side-b{left:0;right:0;height:var(--glm-thick,10px);' +
      /* A top/bottom wall is lit across its own DEPTH, not along it: the run is
         vertical so the gradient shades the wall from its outer edge (in
         shadow) back to the box face, which is what a horizontal run on the
         left/right walls already did. */
      'background-image:linear-gradient(180deg, var(--glm-sideA, rgba(7,11,22,0.9)), var(--glm-sideB, rgba(7,11,22,0.6)));} ' +
    /* NO translateZ alongside the rotate: the hinge IS the geometry. CSS
       rotateY(90deg) maps local (x,0,0) to (0,0,-x), so the left face leaves the
       item's own left edge (x=0) and sweeps back to z=-thick unaided. A
       translateZ AFTER the rotate composes in the ROTATED frame, where the new
       z axis is the old -x: it would slide the face to x=-thick/2, opening a
       visible gap between the box's front and its side.
       rotateX is signed the same way: a point (0,y,0) goes to (0,y\u00b7cos\u03b8, y\u00b7sin\u03b8), so the TOP wall must use -90\u00b0 to send its
       downward extent (y>0) BACKWARD (z<0) and the BOTTOM wall +90\u00b0 to send
       its upward extent backward. Getting these backwards folds both walls
       forward, in front of the label. */
    '.glmpack-side-l{left:0;transform-origin:left center;transform:rotateY(90deg);} ' +
    '.glmpack-side-r{right:0;transform-origin:right center;transform:rotateY(-90deg);} ' +
    '.glmpack-side-t{top:0;transform-origin:top center;transform:rotateX(-90deg);} ' +
    '.glmpack-side-b{bottom:0;transform-origin:bottom center;transform:rotateX(90deg);} ' +
    /* SHAPE. `fill` CONFORMS — a full-width layer, dashed edge, loose-fill hatch
       set INLINE (an inline `background` shorthand would erase this image);
       `block` keeps its form; `nest` drops into a gap.
       `data-lay` is the LAYOUT attribute and `data-shape` the MATERIAL one, and
       they are deliberately separate: a base `block` is LAID ACROSS the width
       while still being a block, so it has to take the wide-strip label
       alignment without claiming to be loose fill (see `liesAcross`). */
    '.glmpack-item[data-shape="fill"]{border-radius:9px;border-style:dashed;} ' +
    '.glmpack-item[data-shape="fill"] .glmpack-in,' +
    '.glmpack-item[data-lay="1"] .glmpack-in{justify-content:flex-start;text-align:left;padding:0 10px;} ' +
    '.glmpack-item[data-shape="fill"] .gw,' +
    '.glmpack-item[data-lay="1"] .gw{display:inline;margin-left:9px;} ' +
    '.glmpack-item[data-shape="nest"]{border-radius:8px;} ' +
    '.glmpack-item[data-shape="block"]{border-radius:4px;} ' +
    /* The HUD is SCREEN space, so it never rotates with the pack. The pack
       occupies the middle of the stage, so the controls live at its EDGES: the
       view buttons top-right, the readout and zoom along the bottom. The readout
       started life top-left and covered the crown band. */
    '.glmpack-hud{position:absolute;left:0;right:0;display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start;' +
      'padding:8px;pointer-events:none;} ' +
    '.glmpack-hud>*{pointer-events:auto;} ' +
    /* STRETCH, not flex-start: the angle segment and the two toggles are one row
       of controls, so they take the row's tallest height and their labels share a
       centre line. Tops-aligned, a 40px segment beside a 34px toggle read as a
       mistake (user report: "similar height, and make sure the elements are
       vertically centered correctly"). */
    '.glmpack-hud-top{top:0;justify-content:flex-end;align-items:stretch;} ' +
    '.glmpack-hud-bottom{bottom:0;align-items:flex-end;} ' +
    '.glmpack-seg{display:flex;align-items:center;gap:2px;flex:none;background:rgba(10,14,24,0.72);' +
      'border:1px solid var(--glm-line);border-radius:8px;padding:2px;} ' +
    '.glmpack-seg button{font:inherit;font-size:11px;font-weight:600;color:var(--glm-dim,#cbd5e1);' +
      'background:transparent;border:0;border-radius:6px;min-width:44px;min-height:34px;padding:0 10px;cursor:pointer;} ' +
    '.glmpack-seg button:hover{filter:brightness(1.3);} ' +
    '.glmpack-seg button[aria-pressed="true"]{background:rgba(6,182,212,0.2);color:#7dd3fc;} ' +
    '.glmpack-seg button:disabled{opacity:.4;cursor:default;filter:none;} ' +
    '.glmpack-seg button:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glmpack-readout{flex:1 1 150px;min-width:0;font-size:11.5px;line-height:1.4;color:var(--glm-dim,#cbd5e1);' +
      'background:rgba(10,14,24,0.72);border:1px solid var(--glm-line);border-radius:8px;padding:6px 9px;} ' +
    '.glmpack-readout b{color:var(--glm-fg,#f8fafc);} ' +
    '.glmpack-rz{color:#7dd3fc;} ' +
    '.glmpack-why{color:var(--glm-mute,#94a3b8);} ' +
    '.glmpack-zoomrow{margin-left:auto;display:flex;gap:6px;align-items:center;flex:none;} ' +
    '.glmpack-zoom span{font-size:10.5px;color:var(--glm-mute,#94a3b8);min-width:52px;text-align:center;' +
      'font-variant-numeric:tabular-nums;pointer-events:none;} ' +
    '.glmpack-reset{font:inherit;font-size:11px;font-weight:600;color:var(--glm-dim,#cbd5e1);' +
      'background:rgba(10,14,24,0.72);border:1px solid var(--glm-line);' +
      'border-radius:8px;min-height:38px;padding:0 10px;cursor:pointer;} ' +
    '.glmpack-reset:hover{filter:brightness(1.3);} ' +
    '.glmpack-reset:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glmpack-zoom{display:flex;align-items:center;gap:2px;}' +
    '.glmpack-hint{position:absolute;left:10px;top:10px;margin:0;font-size:10.5px;color:var(--glm-mute,#94a3b8);' +
      'background:rgba(0,0,0,0.45);border:1px solid rgba(255,255,255,0.08);border-radius:6px;padding:4px 10px;' +
      'pointer-events:none;} ' +
    
    /* the one honest sentence about what the boxes mean. */
    '.glmpack-note{margin:10px 0 0;font-size:10.5px;line-height:1.45;color:var(--glm-mute,#94a3b8);} ' +
    '.glm.glm--minimal .glm-switchrow,.glm.glm--minimal .glmpack-note,.glm.glm--minimal [data-card-key="td_glm_list_expanded"],.glm.glm--minimal [data-card-key="td_glm_rules_expanded"]{display:none !important;} ' +
    '.glm{display:flex;flex-direction:column;min-height:0;} .glm-body{flex:1 1 auto;min-height:0;} .glm-col.is-full{display:flex;flex-direction:column;min-height:0;} .glm-col.is-full > .glm-card{flex:1 1 auto;display:flex;flex-direction:column;min-height:0;} .glm-col.is-full > .glm-card > .glm-card-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;} .glmpack{flex:1 1 auto;min-height:0;} .glmpack-viewport{flex:1 1 auto;min-height:0;} .glmpack-stage{flex:1 1 auto;min-height:clamp(320px,55vh,720px);} ' +
    '.glmpack .sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;' +
      'clip:rect(0 0 0 0);white-space:nowrap;border:0;} ' +
    '.glm-modes{display:flex;gap:6px;justify-content:center;margin-bottom:8px;} ' +
    '.glm-mode,.glm-tab,.glm-sort button{font:inherit;font-size:11px;font-weight:600;color:var(--glm-dim);background:rgba(255,255,255,0.05);border:1px solid var(--glm-line);border-radius:999px;padding:5px 11px;cursor:pointer;min-height:28px;} ' +
    '.glm-mode.is-on,.glm-tab.is-on,.glm-sort button[aria-pressed="true"]{background:rgba(56,189,248,0.18);border-color:rgba(56,189,248,0.55);color:#e0f2fe;} ' +
    '.glm-mode:hover,.glm-tab:hover,.glm-sort button:hover{filter:brightness(1.25);} ' +
    '.glm-mode:focus-visible,.glm-tab:focus-visible,.glm-sort button:focus-visible,.glm-row:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glm-tabs{display:none;} ' +
    '.glm-tab{display:inline-flex;align-items:center;gap:5px;} ' +
    /* ── THE PACK / WORN-IN-BODY TABS, and that view's stack. The markup is
       GearLoadMapLayering.mjs's; the stylesheet stays here, because this file
       injects the dialog's ONE stylesheet (the same split GearPackRender's
       markup and GearPackWidget's CSS have).

       The tabs REUSE `.glm-mode`, so they inherit the pressed styling, the hover
       and the 44px touch floor the media query below already puts on that class
       — one control look in this card, not a second one. They are separated from
       what they switch by a touch more room than the mode row had, because the
       view identity changes rather than a part of one scene. */
    '.glm-viewtabs{margin-bottom:12px;} ' +
    /* The badge: the number of elements the tab will show. It is a `<b>` INSIDE
       the button, so it is part of the control's own hit area and of its
       accessible name, and it is tinted rather than coloured so it reads as a
       count and not as a second label. `tabular-nums` keeps the two badges from
       shifting the row by a pixel as a count changes. */
    '.glm-viewtab-n{margin-left:6px;padding:0 5px;border-radius:999px;font-size:10px;font-weight:800;' +
      'font-variant-numeric:tabular-nums;letter-spacing:0;background:rgba(255,255,255,0.12);' +
      'color:#e2e8f0;line-height:16px;min-width:18px;text-align:center;} ' +
    '.glm-viewtab.is-on .glm-viewtab-n{background:rgba(56,189,248,0.30);color:#f0f9ff;} ' +
    /* The strip that puts the view switch and the scene mode on ONE row. The
       two `.glm-modes` rows keep their own margins as free-standing rows and
       drop them HERE, where the strip owns the space below both; `flex-wrap` is
       the safety net for a card narrower than the six chips, and the divider is
       dropped with it on a phone (it separates two groups that are then on two
       lines, where a vertical rule between them would be a stray mark). */
    '.glm-switchrow{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:12px;} ' +
    '.glm-switchrow>.glm-modes{margin-bottom:0;justify-content:flex-start;} ' +
    '.glm-mode-sep{flex:0 0 auto;width:1px;height:20px;border-radius:1px;background:var(--glm-line);} ' +
    '@media (max-width:480px){.glm-switchrow{flex-direction:column;align-items:flex-start;gap:6px;}.glm-mode-sep{display:none;}} ' +
    /* HALF AND HALF (user report: "the human and dog figures are too narrow
       whereas .glm-lay-main takes almost all the width. it should at least be
       50/50"). The figure column was `auto` — it took exactly its CONTENT width
       (~190px: an 84px silhouette, the leader gap, a 92px chip column) while the
       main column took every remaining pixel of a 900px dialog, so the body that
       the whole tab is about was the smallest thing on it. Two equal fractions
       mean the figure's column grows with the dialog instead of being fixed at
       the width of its own contents, and the layering steps still get half.
       `minmax(0,1fr)` rather than `1fr` on both: a grid track defaults to
       min-content, so a long chip name would otherwise widen its column and drag
       the split off 50/50 — which is the bug this rule exists to fix. */
    '.glm-lay{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px 18px;align-items:stretch;} ' +
    /* The person's own width budget, in ONE place: `.glmpack-figure` and its chip
       column read these four, and the figure computes its height into
       `--glm-figh` itself. Supplying them is what lets the SAME figure renderer
       stand outside the stage, whose `--glm-hudband`-driven box is orbit chrome
       rather than part of the drawing.

       On the worn-in-body tab the card has room to spare (no pack scene, no gutter
       column), so the repeat re-draws the same human ON THE BODY at a larger
       scale here than the pack tab's 56px. The column grows; the chip column
       grows with it by the SAME 6px gap that packs the chips on the body; and
       the chips themselves stack HORIZONTALLY in the block, so a short trip's
       step with three worn items is a row, not three full-height chips.
       `--glm-figh` is the block's OWN height, computed by `figureHeight` from
       the worn rows' region count, so it grows with the body — a trip that
       wears torso + legs + feet reads taller than one that wears torso only,
       and a bare body still reads at the corridor width. */
    /* Bigger figures, because the column is no longer content-sized: with half
       the dialog the block had ~150px of unused gutter to its right while the
       body stayed 84px and the chips 92px — a wider column that drew the same
       small picture. 96 / 116 uses the half instead of leaving it empty, and the
       chip column is where the extra goes: the silhouette's drawn width follows
       its HEIGHT (a 56:300 viewBox under `meet`), so widening its box makes a
       bigger empty box, not a bigger person — the names in the chips are what
       the extra width actually buys. */
    /* THE FIGURE'S COLUMN IS A CARD, not an island (user report: "this is crammed
       to the left"). The block is ~210px wide by construction (96px silhouette +
       leader gap + a 116px chip minimum), so in a half-width track it hugged the
       left edge and left the rest of its own column as empty gutter while the
       body stayed small. The card now fills the track, centres what it draws, and
       gives the chips the width the track really has; the silhouette still sets
       its own scale from its HEIGHT, so the person is not stretched by any of it. */
    '.glm-lay-fig{--glm-rgap:6px;--glm-fgap:6px;--glm-figw:96px;--glm-chipw:116px;' +
      'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-width:0;' +
      'align-self:stretch;padding:14px 16px;border:1px solid var(--glm-line);border-radius:14px;' +
      'background:radial-gradient(120% 85% at 50% 0%,rgba(167,139,250,0.14),rgba(255,255,255,0.02) 62%);} ' +
    '.glm-lay-fig .glmpack-figures{width:100%;align-items:center;} ' +
    '.glm-lay-fig .glmpack-figure{width:100%;justify-content:center;} ' +
    /* `justify-content:center` only — the chip column keeps its own scroll, so a
       stack taller than the figure still scrolls inside the card instead of
       spilling over its border. */
    '.glm-lay-fig .glmpack-figchips{justify-content:center;} ' +
    /* The worn pill is ONE ROW above the body it counts. As a two-line stack it
       read like a label pinned to the corner of an empty column; on one line it
       sits under the card's centre line with the figure. */
    '.glm-lay-fig .glmpack-figpill{flex-direction:row;align-items:baseline;gap:7px;align-self:center;' +
      'background:rgba(167,139,250,0.16);border-color:rgba(167,139,250,0.5);color:#ede9fe;' +
      'padding:5px 10px;border-radius:999px;font-size:9.5px;} ' +
    '.glm-lay-fig .glmpack-figpill-val{font-size:11px;} ' +
    '.glm-lay-main{display:flex;flex-direction:column;gap:10px;min-width:0;} ' +
    '.glm-lay-note{margin:0;font-size:11.5px;line-height:1.5;color:var(--glm-mute,#94a3b8);} ' +
    '.glm-lay-steps{display:flex;flex-direction:column;gap:10px;min-width:0;} ' +
    '.glm-lay-step{display:flex;gap:11px;padding:11px 12px;border:1px solid var(--glm-line);' +
      'border-radius:12px;background:linear-gradient(180deg,rgba(255,255,255,0.055),rgba(255,255,255,0.02));} ' +
    /* A step with nothing in this pack is a DASHED outline rather than a fourth
       filled card: it still takes its place in the order (that is the point of
       the numbering) without competing with the steps that hold something. */
    '.glm-lay-step:has(.glm-lay-none){border-style:dashed;background:transparent;} ' +
    '.glm-lay-ord{flex:0 0 26px;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;' +
      'font-size:12px;font-weight:800;color:#0b1220;background:linear-gradient(180deg,#c4b5fd,#a78bfa);' +
      'box-shadow:0 2px 10px rgba(167,139,250,0.35);} ' +
    '.glm-lay-body{display:flex;flex-direction:column;gap:7px;flex:1 1 auto;min-width:0;} ' +
    '.glm-lay-title{margin:0;font-size:12.5px;font-weight:800;line-height:1.35;color:var(--glm-fg);} ' +
    /* What the layer is FOR goes under its name, on its own line: inline after a
       12.5px bold title the 11px sentence read as a second title, and in a
       half-width column it wrapped mid-clause anyway. */
    '.glm-lay-sub{display:block;margin-top:2px;font-size:11px;font-weight:600;line-height:1.45;' +
      'color:var(--glm-mute,#94a3b8);} ' +
    /* The wear/carry label is a CAPTION OVER its chips, not a 52px column beside
       them: the label column cost a quarter of the track to say one word, and
       the chips it sat beside had to fit in the rest. */
    '.glm-lay-grp{display:flex;flex-direction:column;gap:5px;min-width:0;} ' +
    '.glm-lay-gl{flex:none;padding-top:0;font-size:9.5px;font-weight:800;letter-spacing:.09em;' +
      'text-transform:uppercase;color:var(--glm-mute,#94a3b8);} ' +
    /* The chips inside a layering step read as a ROW (worn on body, or in the
       bag), not as chips on a figure: no leader line, and the column the map
       rows use rather than the chip column the body reads. A step is one idea
       per line, so its chips flow across the available width — even a short
       trip with three worn items is one row, not three full-height chips.
       The 44px height stays `.glmpack-bodychip`'s, and it is the only height a
       chip can be (the map counts every chip by its toggle).

       SCOPED TO `.glm-lay`, and that is not decoration: a layering chip carries
       BOTH classes, `.glmpack-bodychip` SHIPS LATER in this same stylesheet
       (full-width, centred type, an 8px font), and at equal specificity the
       later rule wins — so a single-class `.glm-lay-chip` override would be
       silently dead and every chip would take a whole row. Two classes outrank
       one wherever either rule moves. */
    '.glm-lay .glm-lay-chip{flex:0 0 auto;width:auto;min-width:110px;max-width:100%;' +
      'align-items:center;justify-content:flex-start;text-align:left;font-size:10px;padding:4px 8px;' +
      'gap:6px;height:44px;} ' +
    '.glm-lay .glm-lay-chip::after{display:none;} ' +
    /* The FIGURE's chips are read here, not just hovered: the layer column is
       the only place a worn item's name is printed beside the body, and it was
       set at the stage's 8px — the size a chip takes when it is a marker on a
       240px bag. At 116px wide in a half-width column the same name has room for
       9px, which is where it crosses out of "label on a diagram" into "text".
       Two classes, so it outranks `.glmpack-bodychip` wherever either rule sits
       (the same source-order trap the chip override above documents). */
    '.glm-lay .glmpack-figchips .glmpack-bodychip{font-size:10.5px;line-height:1.3;' +
      'border-radius:9px;padding:5px 8px;} ' +
    /* The chip column itself stops at 92px (the chip column); outside it the
       step chips already stack, so only the figure's chips scroll, and only
       when the body is taller than the card. */
    '.glm-lay .glm-lay-chips{display:flex;flex-wrap:wrap;gap:5px;min-width:0;} ' +
    '.glm-lay-none{margin:0;font-size:11px;color:var(--glm-mute,#94a3b8);} ' +
    /* One column when the two stop fitting side by side, at the same breakpoint
       the dialog body itself uses, so the figure never squeezes the stack. */
    /* One column when the two stop fitting side by side, with the card capped so
       a phone does not stretch a 250px-tall body across 700px. */
    '@media (max-width:900px){.glm-lay{grid-template-columns:minmax(0,1fr);}' +
      '.glm-lay-fig{width:100%;max-width:520px;margin-inline:auto;}} ' +
    /* ANATOMY LAYOUT (Gear Optimizer parity): body-zone cards on the left, the
       thermal base → insulation → shell stack on the right, and the companion's
       gear in its own card below the person's zones. The cards are flat rows
       rather than a silhouette, so the view works at any panel width — which is
       the reason the figure it replaces was capped at a 250px drawing. */
    '.glm-lay--ana .glm-ana-fig{justify-content:flex-start;gap:10px;padding:12px;} ' +
    '.glm-lay--ana .glm-ana-zones{display:flex;flex-direction:column;gap:8px;width:100%;} ' +
    '.glm-ana-zone{width:100%;display:flex;flex-direction:column;align-items:center;gap:6px;' +
      'padding:9px 10px;border:1px solid var(--glm-line);border-radius:11px;' +
      'background:linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.015));} ' +
    '.glm-ana-zone--head{border-color:rgba(167,139,250,0.34);} ' +
    '.glm-ana-zone--torso{border-color:rgba(34,211,238,0.32);background:linear-gradient(180deg,rgba(34,211,238,0.07),rgba(34,211,238,0.02));} ' +
    '.glm-ana-zone--legs{border-color:rgba(96,165,250,0.32);} ' +
    '.glm-ana-zone--feet{border-color:rgba(16,185,129,0.32);} ' +
    '.glm-ana-zone--companion{border-color:rgba(52,211,153,0.4);background:linear-gradient(180deg,rgba(52,211,153,0.08),rgba(52,211,153,0.02));margin-top:4px;} ' +
    '.glm-ana-zone-title{font-size:9.5px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--glm-mute,#94a3b8);} ' +
    '.glm-ana-zone-note{margin:0;font-size:10px;font-weight:600;line-height:1.4;color:var(--glm-mute,#94a3b8);text-align:center;} ' +
    '.glm-ana-grp{display:flex;flex-direction:column;align-items:center;gap:5px;width:100%;min-width:0;} ' +
    '.glm-ana-grp-label{font-size:8.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--glm-mute,#94a3b8);} ' +
    '.glm-ana-zone-items{display:flex;flex-wrap:wrap;gap:4px;justify-content:center;width:100%;min-width:0;} ' +
    '.glm-ana-zone-wt{align-self:flex-end;font-size:9px;font-weight:800;color:var(--glm-fg,#e2e8f0);opacity:.75;} ' +
    /* Two classes plus the chip's own class: `.glmpack-bodychip` ships later in
       this sheet at full width, so a scoped override is the only one that wins. */
    '.glm-lay .glm-ana-chip{flex:0 0 auto;width:auto;min-width:0;max-width:100%;height:44px;' +
      'align-items:center;justify-content:flex-start;text-align:left;gap:6px;padding:4px 8px;' +
      'font-size:10px;line-height:1.25;border-radius:9px;} ' +
    '.glm-lay .glm-ana-chip::after{display:none;} ' +
    /* Layer TINTS (Gear Optimizer anatomy parity): one colour per job — base
       teal, mid amber, shell cyan, gloves magenta, accessory violet, bottoms
       blue, feet green. Every chip in a card wears the tint of its layer, so
       the body reads as a stack of layers instead of a list of names (user
       request: match the anatomy modal, which is missing here). The two-class
       selector outranks the figure's own `.glmpack-bodychip` purple. */
    '.glm-lay .glm-ana-chip--base{background:rgba(16,185,129,0.14);border-color:rgba(16,185,129,0.45);color:#34d399;} ' +
    '.glm-lay .glm-ana-chip--mid{background:rgba(251,191,36,0.14);border-color:rgba(251,191,36,0.45);color:#fbbf24;} ' +
    '.glm-lay .glm-ana-chip--shell{background:rgba(56,189,248,0.14);border-color:rgba(56,189,248,0.45);color:#38bdf8;} ' +
    '.glm-lay .glm-ana-chip--gloves{background:rgba(232,121,249,0.14);border-color:rgba(232,121,249,0.45);color:#e879f9;} ' +
    '.glm-lay .glm-ana-chip--acc{background:rgba(167,139,250,0.14);border-color:rgba(167,139,250,0.45);color:#c4b5fd;} ' +
    '.glm-lay .glm-ana-chip--bottom{background:rgba(96,165,250,0.14);border-color:rgba(96,165,250,0.45);color:#60a5fa;} ' +
    '.glm-lay .glm-ana-chip--feet{background:rgba(52,211,153,0.14);border-color:rgba(52,211,153,0.45);color:#34d399;} ' +
    /* The dressing chain inside the torso card: ➔ between thermal layers, ·
       before the gloves. Chrome, so it is aria-hidden in the markup. */
    '.glm-ana-sep,.glm-ana-dot{align-self:center;line-height:1;color:var(--glm-mute,#94a3b8);} ' +
    '.glm-ana-sep{font-size:10px;font-weight:800;} ' +
    '.glm-ana-dot{font-size:11px;} ' +
    '.glm-ana-stack{display:flex;flex-direction:column;gap:8px;min-width:0;} ' +
    '.glm-ana-layer-row{display:flex;gap:10px;padding:10px 11px;border:1px solid var(--glm-line);' +
      'border-radius:12px;background:linear-gradient(180deg,rgba(255,255,255,0.055),rgba(255,255,255,0.02));} ' +
    '.glm-ana-layer-row--base{border-left:3px solid #34d399;} ' +
    '.glm-ana-layer-row--mid{border-left:3px solid #fbbf24;} ' +
    '.glm-ana-layer-row--shell{border-left:3px solid #38bdf8;} ' +
    '.glm-ana-ord{flex:0 0 24px;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;' +
      'font-size:11px;font-weight:800;color:#0b1220;background:linear-gradient(180deg,#c4b5fd,#a78bfa);} ' +
    '.glm-ana-layer-text{display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-width:0;} ' +
    '.glm-ana-layer-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;} ' +
    '.glm-ana-layer-title{font-size:12.5px;font-weight:800;line-height:1.3;color:var(--glm-fg,#f1f5f9);} ' +
    '.glm-ana-role{font-size:9px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;} ' +
    '.glm-ana-layer-row--base .glm-ana-role{color:#34d399;} ' +
    '.glm-ana-layer-row--mid .glm-ana-role{color:#fbbf24;} ' +
    '.glm-ana-layer-row--shell .glm-ana-role{color:#38bdf8;} ' +
    '.glm-ana-empty{margin:0;font-size:11px;color:var(--glm-mute,#94a3b8);} ' +
    '.glm-dot{width:8px;height:8px;border-radius:50%;flex:none;} ' +
    '.glm-bar{display:flex;height:14px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,0.06);margin-bottom:10px;} ' +
    '.glm-seg{border:0;padding:0;cursor:pointer;min-width:3px;} ' +
    '.glm-seg:hover{filter:brightness(1.3);} ' +
    '.glm-seg:focus-visible{outline:2px solid #f8fafc;outline-offset:-2px;} ' +
    /* The legend is GONE with its markup: the zone pills carry the same numbers
       (audit: three tellings of one fact). The no-match line styles as the old
       empty note did, so the card does not grow a fourth look. */
    '.glm-find-none{margin:0 0 8px;font-size:12px;color:var(--glm-mute);} ' +
    '.glm-sort{display:flex;gap:6px;margin-bottom:8px;} ' +
    /* `.glm-list` owns the height cap (below the sort control), because the cap has
    to sit above the GROUPS: no single group reaches 44vh on its own, so a
    per-group cap never engaged and the groups summed past the card. */
'.glm-list{padding-right:2px;} ' +
    /* THE PAGE SCROLLS (audit): the list was the second nested scroller inside a
       dialog that already scrolls — the guidance list gave its cap up for the same
       reason, and the name filter is what makes a long list navigable instead. */
    /* `[hidden]` HAS TO WIN over `.glm-row{display:flex}`: an author display rule
       beats the UA's `[hidden]` rule, so the zone filter and the name filter would
       both set an attribute the browser ignores. Scoped to `.glm`. */
    '.glm [hidden]{display:none !important;} ' +
    '.glm-find{display:flex;align-items:center;gap:8px;margin:0 0 8px;} ' +
    '.glm-find-in{flex:1;min-width:0;font:inherit;font-size:12.5px;color:var(--glm-fg,#f8fafc);' +
      'background:rgba(255,255,255,0.05);border:1px solid var(--glm-line);border-radius:999px;' +
      'padding:7px 12px;min-height:36px;} ' +
    '.glm-find-in::placeholder{color:var(--glm-mute);} ' +
    '.glm-find-in:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glm-find-status{font-size:11px;color:var(--glm-mute);font-variant-numeric:tabular-nums;} ' +
'.glm-rows{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px;} ' +
    
    '.glm-row{display:flex;align-items:center;gap:9px;width:100%;text-align:left;font:inherit;font-size:13px;color:var(--glm-fg);background:rgba(255,255,255,0.03);border:1px solid transparent;border-radius:9px;padding:8px 10px;cursor:pointer;min-height:36px;} ' +
    '.glm-row:hover{background:rgba(255,255,255,0.07);} ' +
    '.glm-row.is-on{background:rgba(56,189,248,0.16);border-color:rgba(56,189,248,0.5);} ' +
    /* A row the current zone filter excludes stays in the DOM (it is the same
       selection as its chip) and is dimmed rather than removed, so filtering the
       panel does not silently drop an item the figure still draws. */
    '.glm-rows .glm-row.is-out:not(.is-on){opacity:0.34;} ' +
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
    /* NOT CAPPED (user request: "expand this instead of having a scroll"). This
   list is reference prose and was once capped to 44vh, which put a scrollbar
   inside a card inside a dialog that already scrolls — two scroll regions for
   one read. The card grows with its content now, and the header's collapse
   toggle is still one click away for anyone who wants it parked. */
'.glm-rules{display:flex;flex-direction:column;gap:8px;margin:0;} ' +
    '.glm-rule{border:1px solid rgba(148,163,184,0.18);border-radius:12px;background:rgba(255,255,255,0.02);overflow:hidden;} ' +
    '.glm-rule[open]{background:rgba(255,255,255,0.035);border-color:rgba(125,211,252,0.22);} ' +
    /* CENTERED, not top-aligned: the copy is two lines while the icon and the
       chevron are single boxes, and flex-start left the chevron riding high
       against the title (user request 2026-11-25: "make it vertically
       centered"). */
    '.glm-rule-sum{list-style:none;display:flex;align-items:center;gap:10px;padding:10px 12px;cursor:pointer;} ' +
    '.glm-rule-sum::-webkit-details-marker{display:none;} ' +
    /* ONE disclosure mark. A legacy `summary::after` arrow was still painting
       a second, bright chevron beside the canonical chip (user report
       2026-11-25: "shows 2 chevrons (remove the blue one)"). */
    '.glm-rule-sum::after{content:none;display:none;} ' +
    '.glm-rule-ico{flex:0 0 auto;width:30px;height:30px;border-radius:9px;display:grid;place-items:center;color:#7dd3fc;background:rgba(125,211,252,0.1);border:1px solid rgba(125,211,252,0.18);} ' +
    '.glm-rule-copy{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px;} ' +
    '.glm-rule-title{font:700 12.5px/1.35 Inter,system-ui,sans-serif;color:var(--glm-fg,#f8fafc);} ' +
    '.glm-rule-short{font:500 11.5px/1.4 Inter,system-ui,sans-serif;color:var(--glm-mute,#94a3b8);} ' +
    /* The canonical chevron chip, shared with `.wg-sec-chevron` in the widget
       and Preferences sections and `.htfp-dash-chev` in the hydration page: a
       24px round chip that points DOWN when open and rotates to the right when
       closed, so a collapsed rule reads as collapsed before the click. The
       glyph carries `wg-sec-chevron` for shape; the sky tint is this surface's
       own palette, matching the `.glm-rule-ico` box beside it. No margin-top:
       the summary centers it. */
    '.glm-rule-chev{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;font-size:12px;font-weight:800;line-height:1;color:#7dd3fc;background:rgba(125,211,252,0.12);border:1px solid rgba(125,211,252,0.3);transition:transform 0.2s ease,background 0.15s ease,border-color 0.15s ease;} ' +
    '.glm-rule:not([open]) .glm-rule-chev{transform:rotate(-90deg);color:var(--glm-mute,#94a3b8);background:rgba(255,255,255,0.04);border-color:rgba(255,255,255,0.1);} ' +
    '.glm-rule-sum:hover .glm-rule-chev{background:rgba(125,211,252,0.24);border-color:rgba(125,211,252,0.48);} ' +
    '@media (prefers-reduced-motion:reduce){.glm-rule-chev{transition:none}} ' +
    '.glm-rule-body{padding:0 12px 12px 52px;font:500 12px/1.55 Inter,system-ui,sans-serif;color:var(--glm-dim,#cbd5e1);} ' +
    '.glm-rule-body p{margin:0;} ' +
    '.glm-rule-body p + p{margin-top:6px;} ' +
    '.glm-rule-sum:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:-2px;border-radius:12px;} ' +
    '.glm-empty{margin:10px 0 0;font-size:12.5px;color:var(--glm-mute);line-height:1.5;} ' +
    '.glm-cap{text-align:center;font-size:11px;color:var(--glm-mute);margin:6px 0 0;} ' +
    /* The zone FILTER dims the rest of the panel the same way it dims the
       figure: a row excluded by the filter is a real removal for a screen
       reader (the group is `hidden`), and the legend/attachment rows are the
       same fact stated again rather than a second filter. */
    '.glm-hint-act{font:inherit;font-size:inherit;font-weight:700;color:var(--glm-fg,#f8fafc);' +
      'background:rgba(255,255,255,0.07);border:1px solid var(--glm-line);border-radius:6px;' +
      'min-height:22px;padding:0 6px;cursor:pointer;} ' +
    '.glm-hint-act:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    /* The PDF control, pushed to the far end of the facts strip by
       `margin-left:auto` rather than by a spacer element: the strip is a flex row
       of STATEMENTS and this is the only control in it, so the auto margin is the
       one rule that survives a translated string changing the row's length. The
       touch floor is the same 44px every other control in this dialog gets. */
    '.glm-export{margin-left:auto;font:inherit;font-size:12px;font-weight:700;color:#e0f2fe;' +
      'background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.45);border-radius:999px;' +
      'min-height:30px;padding:0 12px;cursor:pointer;} ' +
    '.glm-export:hover{filter:brightness(1.2);} ' +
    '.glm-export:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glm-export[disabled]{opacity:.45;cursor:default;filter:none;} ' +
    '.glm-aim,.glm-cog-why{color:var(--glm-mute,#94a3b8);} ' +
    '.glm-cog-kg{color:var(--glm-mute,#94a3b8);} ' +
    '.glmpack .sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;' +
      'clip:rect(0 0 0 0);white-space:nowrap;border:0;} ' +
    /* The list, GROUPED BY ZONE: a header per zone carrying its own kg and share,
       so the list states the same numbers the figure and the bar do. */
    /* A HEADER THAT LOOKS CLICKABLE, because it is one. Native <details> gives
       the keyboard and aria-expanded for free; `list-style:none` plus the
       ::-webkit-details-marker rule remove the default triangle, and the CSS
       caret after the share is the one affordance. The header is a full-width
       row with a real surface, so it reads as a control rather than a caption,
       and the summary carries the zone's own numbers — a collapsed group hides
       rows, never the weights. */
    '.glm-zonegroup{margin-bottom:8px;} ' +
    '.glm-zonehead{display:flex;align-items:center;gap:6px;margin:0;padding:8px 10px;' +
      'font-size:11px;letter-spacing:.06em;text-transform:uppercase;font-weight:700;' +
      'color:var(--glm-dim,#cbd5e1);background:rgba(255,255,255,0.04);' +
      'border:1px solid var(--glm-line);border-radius:9px;cursor:pointer;list-style:none;} ' +
    '.glm-zonehead::-webkit-details-marker{display:none;} ' +
    '.glm-zonehead:hover{background:rgba(255,255,255,0.07);} ' +
    '.glm-zonehead:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glm-zonehead::after{content:"▸";margin-left:2px;font-size:9px;color:var(--glm-mute,#94a3b8);} ' +
    '.glm-zonegroup[open]>.glm-zonehead::after{content:"▾";} ' +
    '.glm-zsum{margin-left:auto;font-variant-numeric:tabular-nums;letter-spacing:0;text-transform:none;' +
      'color:var(--glm-dim,#cbd5e1);} ' +
    '.glm-rows{display:flex;flex-direction:column;gap:4px;margin-top:6px;} ' +
    '.glm-row[data-zeroweight="1"] .glm-wt{color:var(--warning,#fbbf24);} ' +
    '.glm-tag.is-why{color:var(--warning,#fbbf24);border-color:rgba(251,191,36,0.4);} ' +
    '.glm-src{display:block;margin-top:2px;font-size:10.5px;color:var(--glm-mute,#94a3b8);} ' +
    /* ── THE FIGURES: what you are wearing, ON a body — and it is the WORN-IN-BODY
       VIEW's column now, not a layer beside the pack.

       It used to be a child of the STAGE, anchored to the pack's own box
       (`46% + --glm-bw / 2 + gap`), carrying the rig's ZOOM and its rotation so
       the body stayed in step with an orbit it shared the scene with. All of
       that is GONE with the move: the pack view draws the bag alone (user
       request: "we got the backpack 3d and the worn in body and companion
       figure remove the last 2, as we already have them in the layering tab"),
       and a body that orbits a bag it no longer shares a scene with is a
       dangling write. Each rule below therefore describes a FLOW column, and
       nothing here is left behind to match a scene it is not in.

       THE WIDTH BUDGET IS NOT DECLARED HERE, and that is the one trap worth
       naming: a custom property beats the value an ANCESTOR sets, so declaring
       `--glm-figw` on this element would override `.glm-lay-fig`'s wider
       budget and silently render a 56px figure in an 84px column. The
       fallbacks live at the points of use instead (`--glm-figw,56px`). */
    '.glmpack-figures{--glm-rgap:6px;--glm-fgap:6px;' +
      'display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0;overflow:hidden;} ' +
    /* The pill sits FIRST, so the count travels with the thing it counts. It
       WRAPS rather than holding one line: a nowrap pill would be wider than the
       narrowest column and push itself out of the panel. */
    /* The pill sits FIRST, at the layer's LEFT edge — i.e. hard against the
       pack — so the count travels with the thing it counts. It WRAPS rather
       than holding one line: at the narrowest stage the figure still draws, a
       nowrap pill would be wider than the gutter and push the layer past the
       stage's right edge. */
    '.glmpack-figpill{display:flex;flex-direction:column;gap:2px;margin:0;max-width:100%;' +
      'font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#ddd6fe;' +
      'background:rgba(10,14,24,0.86);border:1px solid rgba(167,139,250,0.45);border-radius:7px;padding:3px 7px;} ' +
    '.glmpack-figpill-val{display:flex;gap:5px;align-items:baseline;letter-spacing:0;} ' +
    '.glmpack-figpill-val b{color:#fff;font-variant-numeric:tabular-nums;} ' +
    '.glmpack-figpill-val i{font-style:normal;color:#c4b5fd;} ' +
    /* ONE figure: silhouette then chips, in that order, because the silhouette
       is what the chips are anchored TO. The height is the JS-computed
       `--glm-figh`, capped by the band so the chips column scrolls instead of
       the figure growing into the HUD. */
    '.glmpack-figure{display:flex;flex-direction:row;align-items:stretch;flex:1 1 auto;min-width:0;' +
      'height:var(--glm-figh,250px);max-height:100%;min-height:0;} ' +
    /* THE DOG'S OWN BOX, and it is what stops it reading as a person. The person
       is a FIXED 56px column because a standing body is tall and 56 is the width
       a 300px-tall person actually is; a dog is WIDE, so its box is
       `flex:1 1 auto` \u2014 WHATEVER THE LAYER HAS LEFT once the 46px chip column
       and the leader gap are taken \u2014 and `height:100%` of the block. Its
       drawing then letterboxes inside that box under `xMidYMid meet`, so the dog
       is landscape at EVERY stage width and is never stretched to become so.
       It keeps `flex:0 0 auto` on the FIGURE so a tight band cannot shrink the
       dog; the worn body is the one that gives up height there. */
    '.glmpack-figure[data-figure="companion"]{flex:0 0 auto;} ' +
    '.glmpack-figure[data-figure="companion"] .glmpack-figsil{flex:1 1 auto;width:auto;' +
      'min-width:0;height:100%;} ' +
    /* NO LEADER for a companion chip: the leader says "this belongs to the body at
       the other end of the line", and dog gear is carried IN THE BAG. The gap
       survives as padding, so the chips still clear the dog. */
    '.glmpack-figure[data-figure="companion"] .glmpack-figchips{justify-content:flex-start;} ' +
    '.glmpack-figsil{flex:0 0 var(--glm-figw,56px);width:var(--glm-figw,56px);height:100%;} ' +
    /* `padding-left` is the leader gap: the silhouette is drawn FIRST (so it is
       on the LEFT, against the pack) and the chips sit to its right, so a chip's
       leader runs BACK toward the body — `right:100%`, not `left:100%`. The
       chips scroll vertically, and setting ONE overflow side makes the other
       compute to `auto` too, so the leader is kept inside the padding box and
       cannot be clipped away. */
    /* THE COLUMN TAKES THE ROOM IT IS GIVEN (user report: "the figure … is too
       narrow, it doesn't take advantage of the available width"). `--glm-chipw`
       is now a MINIMUM, not a fixed budget: the chips grow with the layer, which
       is where a longer item name is actually readable. */
    '.glmpack-figchips{flex:1 1 var(--glm-chipw,46px);width:auto;min-width:var(--glm-chipw,46px);padding-left:var(--glm-fgap);' +
      'display:flex;flex-direction:column;justify-content:space-between;gap:var(--glm-rgap);min-height:0;overflow-y:auto;' +
      'position:relative;} ' +
    /* REGIONS FLOW, they are not pinned to percentages (user report: "same
       elements are overlapping"). The five `top:` offsets assumed one chip per
       body part, so a torso wearing four layers started at 32% and ran straight
       through the hands and legs regions laid over it. In source order —
       head → torso → hands → legs → feet — they cannot collide at any chip
       count, and the column scrolls when the stack is taller than the figure. */
    '.glmpack-bregion{display:flex;flex-direction:column;gap:3px;position:static;min-width:0;' +
      'align-items:stretch;} ' +
    '.glmpack-bodychip{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;' +
      'width:100%;min-height:44px;padding:3px 4px;overflow:hidden;font:inherit;font-size:8px;font-weight:700;line-height:1.15;' +
      'text-align:center;color:#ede9fe;background:rgba(167,139,250,0.14);border:1px solid rgba(167,139,250,0.5);' +
      'border-radius:8px;cursor:pointer;} ' +
    '.glmpack-bodychip::after{content:"";position:absolute;right:100%;top:50%;width:var(--glm-fgap);height:1px;' +
      'background:rgba(167,139,250,0.55);pointer-events:none;} ' +
    '.glmpack-bodychip .g{max-width:100%;overflow-wrap:anywhere;} ' +
    '.glmpack-bodychip .gw{opacity:.78;font-variant-numeric:tabular-nums;font-weight:600;} ' +
    '.glmpack-bodychip:hover{filter:brightness(1.3);} ' +
    '.glmpack-bodychip.is-on{background:rgba(167,139,250,0.55);border-color:#ddd6fe;} ' +
    '.glmpack-bodychip:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glmpack-bodychip[data-zeroweight="1"]{border-color:rgba(245,158,11,0.8);} ' +
    /* BODY SHELLS (M5): each region's layer painted on the figure when that
       region has worn chips. The shells are SVG paths inside the figure's SVG,
       keyed by `data-body`. CSS paints them when the sibling chip region is
       non-empty, so a torso full of layers glows purple on the body, gloves
       fill the hands purple, etc. Low opacity so the base body still reads
       through \u2014 these are type-level overlays, not item chips. */
    '.glmpack-figsil .body-shell{fill-opacity:0;transition:fill-opacity .2s ease;} ' +
    '.glmpack-figure:has(.glmpack-bregion[data-body="torso"]:not(:empty)) .body-shell[data-body="torso"]{fill-opacity:.28;fill:radial-gradient(circle at 30% 20%, rgba(167,139,250,0.5), rgba(167,139,250,0.15));} ' +
    '.glmpack-figure:has(.glmpack-bregion[data-body="head"]:not(:empty)) .body-shell[data-body="head"]{fill-opacity:.35;fill:radial-gradient(circle at 50% 60%, rgba(167,139,250,0.5), rgba(167,139,250,0.15));} ' +
    '.glmpack-figure:has(.glmpack-bregion[data-body="hands"]:not(:empty)) .body-shell[data-body="hands"]{fill-opacity:.45;fill:radial-gradient(circle at 50% 50%, rgba(167,139,250,0.5), rgba(167,139,250,0.15));} ' +
    '.glmpack-figure:has(.glmpack-bregion[data-body="legs"]:not(:empty)) .body-shell[data-body="legs"]{fill-opacity:.22;fill:radial-gradient(circle at 50% 30%, rgba(167,139,250,0.4), rgba(167,139,250,0.1));} ' +
    '.glmpack-figure:has(.glmpack-bregion[data-body="feet"]:not(:empty)) .body-shell[data-body="feet"]{fill-opacity:.35;fill:radial-gradient(circle at 50% 50%, rgba(167,139,250,0.5), rgba(167,139,250,0.15));} ' +
    /* A layer shell on the body gets a stronger glow when its chip is selected. */
    '.glmpack-figure.is-chord .body-shell[data-body="torso"]{fill-opacity:.42;} ' +
    '.glmpack-figure.is-chord .body-shell[data-body="head"]{fill-opacity:.50;} ' +
    '.glmpack-figure.is-chord .body-shell[data-body="hands"]{fill-opacity:.55;} ' +
    '.glmpack-figure.is-chord .body-shell[data-body="legs"]{fill-opacity:.35;} ' +
    '.glmpack-figure.is-chord .body-shell[data-body="feet"]{fill-opacity:.48;} ' +
    /* LEADER LINES (M4): a hairline from each body chip back to its body part on
       the silhouette, like the pack view draws leaders to attachment zones. The
       chip column sits to the RIGHT of the silhouette, so the leader points left
       from the chip toward the body. Each leader is a CSS pseudo-element on the
       chip, horizontal, at the chip's vertical centre, bridging the gap between
       the chip column edge and the silhouette's right edge. */
    '.glmpack-bodychip::before{content:"";position:absolute;right:100%;top:50%;width:var(--glm-fgap);height:1px;' +
      'background:rgba(167,139,250,0.35);border-radius:1px;pointer-events:none;' +
      'transform:translateY(-50%);} ' +
    /* Companion chips get no leader (dog gear is in the bag, not on the body). */
    '.glmpack-bodychip[data-figure="companion"]::before{display:none;} ' +
    '.glmpack-bodychip[data-figure="companion"]::after{display:none;} ' +
    /* The leader brightens when the chip is selected, so the reader sees which
       body part the selection belongs to. */
    '.glmpack-bodychip.is-on::before{background:rgba(167,139,250,0.7);width:calc(var(--glm-fgap) + 4px);} ' +
    '.glmpack-bodychip .g{max-width:100%;overflow-wrap:anywhere;} ' +
    '.glmpack-bodychip .gw{opacity:.78;font-variant-numeric:tabular-nums;font-weight:600;} ' +
    '.glmpack-bodychip:hover{filter:brightness(1.3);} ' +
    '.glmpack-bodychip.is-on{background:rgba(167,139,250,0.55);border-color:#ddd6fe;} ' +
    '.glmpack-bodychip:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:2px;} ' +
    '.glmpack-bodychip[data-zeroweight="1"]{border-color:rgba(245,158,11,0.8);} ' +
    /* A COMPANION chip is green and says "your dog", not "worn": it is a PACK
       row, and the two must not read as the same claim. */
    '.glmpack-bodychip[data-figure="companion"]{color:#d1fae5;background:rgba(82,211,153,0.16);' +
      'border-color:rgba(82,211,153,0.5);} ' +
    '.glmpack-bodychip[data-figure="companion"].is-on{background:rgba(82,211,153,0.6);border-color:#a7f3d0;} ' +
    '.glmpack-figcomp{display:flex;flex-direction:column;gap:3px;min-height:0;flex:0 0 auto;} ' +
    '.glmpack-figcap,.glmpack-figcap-sub{margin:0;font-size:9.5px;} ' +
    '.glmpack-figcap{font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#86efac;} ' +
    '.glmpack-figcap-sub{font-size:9.5px;line-height:1.3;color:var(--glm-mute,#94a3b8);} ' +
    /* Where the STAGE is too narrow to hold the figure beside the pack, the
       figure is REMOVED rather than clipped or squeezed: it is a second
       statement of the worn group the list already carries, so nothing is lost
       by the figure declining to draw it — and half a person, or chips over the
       pack, would be a worse answer than none.

       IT IS A CONTAINER QUERY, and that is the fix, not a preference. The rule
       this replaces was ORIGINALLY `@media (max-width:820px)` — keyed to the
       VIEWPORT — but the fit depends on the STAGE, and those are not the same
       number. Measured at a 1440px viewport: the shared modal is 760px wide, the
       card's 14px padding and the 176px attachment column leave the stage at
       458px, and a rail was cut off on a desktop while every gate stayed green,
       because a viewport media query cannot see the column that took the width.
       `container-type:inline-size` on the stage asks the right question. */
    '.glmpack-stage{container-type:inline-size;} ' +
    /* THE FIGURES ARE NO LONGER A CONTAINER QUERY, and the rule that hid them
       below a 460px STAGE is deleted rather than retargeted. It existed because
       the body had to fit a gutter BESIDE the bag: 56 + 46 + 6 = 108px against
       `0.54 * stageW - 138`. The body is a grid COLUMN in the worn-in-body view
       now, with the whole card's width and a `@media (max-width:900px)` stack
       below it, so there is no gutter to fall out of and nothing left for a
       stage-width query to answer. */
    /* Below ~900px the two columns stop being two columns. */
    '@media (max-width:900px){.glm-body{grid-template-columns:minmax(0,1fr);}} ' +
    /* Below this the scene and the attachment column stack rather than squeeze
       the bag into a column too narrow to read a label in. */
    /* NARROW: the clusters hang off the bag's own edges, and on a phone the stage
       is only a little wider than the bag, so a chip shortens and a cluster wraps
       tighter rather than pushing the figure off its own box. The extra stage
       height is for the two stacks that grow out of the bag's top and bottom. */
    '@media (max-width:720px),(pointer:coarse){.glmpack-stage{height:calc(var(--glm-bh,300px) + 190px);}} ' +
    /* Below this the figure can no longer hold a 44px hit box per chip, so the
       drawing stops being the primary control and the 44px list rows are. */
    '@media (max-width:620px){.glm-col.is-full{grid-column:auto;}} ' +
    /* The touch-target floor for every control this card owns. */
    '@media (max-width:720px),(pointer:coarse){.glm-mode,.glm-tab,.glm-sort button,.glm-zonehead{min-height:44px;padding:8px 14px;}.glm-row,.glm-export,.glm-find-in{min-height:44px;}} ' +
    /* Motion is decoration here, so it goes when the reader asks for none. */
    '@media (prefers-reduced-motion:reduce){.glmpack-item{transition:none;}.glmpack-rig{transition:none;}} ' +
    /* The touch floor for every control the orbit view owns. */
    '@media (max-width:720px),(pointer:coarse){.glmpack-seg button,.glmpack-reset{min-height:44px;min-width:44px;}}'
  );
}

/**
 * Inject that sheet into a document, once, following the
 * `injectGearPackEditModalStyles` precedent. Returns true only for the call
 * that injected it.
 */
var _stylesInjected = false;
function injectGearLoadMapStyles(doc) {
  doc = doc || (typeof document !== 'undefined' ? document : null);
  if (_stylesInjected || !doc || !doc.head || !doc.createElement) return false;
  _stylesInjected = true;
  var style = doc.createElement('style');
  style.id = 'glm-styles';
  style.textContent = loadMapStylesCss();
  doc.head.appendChild(style);
  return true;
}

/* ── PACK LOAD MAP → PDF ─────────────────────────────────────────────────────
   The map is a PICTURE, so its printable form is the map itself rather than a
   table of its numbers: the markup comes from this module's own renderers
   (`packSceneHtml` already computes every box's position, size and depth in JS
   and writes them as inline style), and `loadMapStylesCss` above is the sheet the
   dialog lays out with. So there is no second renderer of the bag — the
   invariant this file's header protects — and the printed page cannot disagree
   with the screen about where an item sits.

   WHAT IT REMOVES IS THE INTERACTION, and only that. `.glm-print` drops the
   view/mode switch, the orbit HUD, the keyboard hint and the "tap one to filter"
   line (they are controls, and printing a control prints an affordance that does
   nothing on paper), takes the item list out of its 44vh scroller, and lifts the
   stage's `70vh` cap. Everything else — the facts strip, the bag, the bars, the
   rows, the guidance — is the dialog's own markup.

   THE PLATE KEEPS THE APP'S OWN COLOURS, which is a decision with a precedent
   behind it: the Gear Pack summary's removed print path re-themed its dark modal
   for paper and was withdrawn for it ("re-themed the dark modal for paper"). So
   the palette is pinned ONCE on `.glm-plate` — the tokens `.glm` reads get their
   dark-theme values, so the printed map cannot inherit a light host document's
   text colour and disappear — and `print-color-adjust:exact` says the background
   is content rather than decoration the engine may drop.

   ONE SHEET PER VIEW (Pack, then Layering), because that is what the dialog's
   own tab switch shows: the two plates are printed with a break between them,
   and every card is kept whole, so a long pack breaks BETWEEN cards rather than
   through one. */
var LOAD_MAP_PRINT_CSS =
  /* Controls are not content. */
  '.glm-print .glmpack-hud,.glm-print .glmpack-hint,.glm-print .glm-switchrow,' +
  '.glm-print .glm-export,.glm-print .glm-find{display:none;} ' +
  /* ONE column: the dialog's two-column grid is a viewport decision, not a fact
     about the pack. */
  '.glm-print .glm-body{display:block;padding:0;} ' +
  '.glm-print .glm-col{display:block;} ' +
  '.glm-print .glm-col.is-full{grid-column:auto;} ' +
  '.glm-print .glm-card{margin-bottom:12px;break-inside:avoid;page-break-inside:avoid;} ' +
  /* Nothing scrolls on paper, and the stage is no longer capped by the viewport. */
  '.glm-print .glm-list{max-height:none;overflow:visible;} ' +
  /* The stage is the bag's height PLUS the strip the orbit HUD reserves at the
     top and the bottom (`--glm-hudband`). The HUD is hidden on paper, so paying
     for both bands prints ~116px of dead plate under the bag; this is the same
     formula minus one band, which keeps the bag centred without it. */
  /* …and the strip is the SAME 190px the dialog pays, because the attachment
     clusters grow out of the bag's top and bottom: printing them into a shorter
     box cut the lid pocket off the top of the figure. Only the HUD itself is
     gone on paper. */
  '.glm-print .glmpack-stage{max-height:none;overflow:visible;' +
    'height:calc(var(--glm-bh,300px) + 190px);} ' +
  /* On paper the captions are CONTENT, not a view preference: a printed map the
     reader cannot toggle has no reason to honour the live toggle. */
  '.glm-print .glmpack[data-zone-labels="0"] .glmpack-band-h{display:inline;} ' +
  /* The plate: the app's palette, stated here so no host document can re-tint it. */
  '.glm-plate{--glm-fg:#f8fafc;--glm-dim:#cbd5e1;--glm-mute:#94a3b8;--glm-line:rgba(255,255,255,0.10);' +
    '--accent:#38bdf8;--warning:#fbbf24;' +
    /* The tokens `.glm` READS are pinned here, on the plate, because `.glm`
       resolves them with `var(--text-primary,#f8fafc)` — a host document that
       DEFINES a light theme's `--text-primary` would otherwise tint this dark
       plate's text dark. On the plate the map is always the app's dark map. */
    '--text-primary:#f8fafc;--text-secondary:#cbd5e1;--text-tertiary:#94a3b8;' +
    'background:#0b1220;border-radius:14px;padding:14px 18px 20px;margin:0 0 16px;' +
    '-webkit-print-color-adjust:exact;print-color-adjust:exact;} ' +
  '.glm-plate + .glm-plate{break-before:page;page-break-before:always;} ' +
  /* The caller's page break, opt-in: the composed trip pack already breaks before
     every plugin page, and a second break inside it prints a blank sheet. */
  '.loadmap-break{break-before:page;page-break-before:always;} ' +
  '.glm-plate-cap{margin:0 0 10px;font-size:11px;font-weight:800;letter-spacing:.09em;' +
    'text-transform:uppercase;color:#7dd3fc;} ' +
  '.glm-plate .glm-sub{background:transparent;} ' +
  /* One card, print-shaped: no `data-card-key` and no collapse toggle, because
     the expand/collapse state belongs to the live dialog and a printed card
     cannot be collapsed. Keys are deliberately NOT reused — a key written here
     would be a second (unreadable) owner of a persisted value. */
  '.glm-print-card .glm-card-head{padding:0 0 8px;} ' +
  '.glm-print-card .glm-card-body{padding:0;} ';

/**
 * The page state the map opens on, in ONE place. It used to be written out at
 * each entry point (`openGearLoadMap` and `_wire`), and the print payload needs
 * the same four fields — three hand-written copies is three things that can open
 * the map on a different view. The TAB is a default here rather than a new one:
 * Pack is the view that draws the bag, and the Layering view is a sibling the
 * reader switches to.
 */
function pageState(tab) {
  var minimal = isMinimalOn();
  return {
    zone: '',
    row: '',
    sort: 'zone',
    mode: minimal ? 'inside' : 'both',
    tab: tab === 'layering' ? 'layering' : 'pack',
    minimal: minimal
  };
}

/* WHICH VIEW this dialog was OPENED on — `pack` unless the caller asked for the
 * Layering view. A module-scoped value for the same reason `_activeOverride`
 * is: `_wire` builds its own page state (it is the tab's writer once the dialog
 * is live), so an open-time choice has to survive into that build rather than
 * being a local the first paint dropped. The Gear Pack card's shortcuts use it
 * to open the map straight on the layering view (user request: a
 * "Layering anatomy" shortcut beside Pack Load Map and Summary), which must NOT
 * change what a plain open does — it is set from the caller's argument on every
 * open, so the default is restored by not asking for the tab. */
var _openTab = 'pack';

/** A collapsed group prints as its header and nothing else, and paper cannot be
 *  clicked: the print body opens every zone group it prints. */
function openGroupsForPrint(html) {
  return String(html).replace(/<details class="glm-zonegroup"/g, '<details open class="glm-zonegroup"');
}

/** One print card: a titled card with no collapse affordance and no persisted key. */
function _printCard(title, inner) {
  return '<section class="glm-card glm-print-card">' +
    '<div class="glm-card-head"><span class="glm-card-title">' + _esc(title) + '</span></div>' +
    '<div class="glm-card-body">' + inner + '</div></section>';
}

/** The printable body of the map: two plates, built from the dialog's own
 *  renderers. `m` is already built by the caller (see `loadMapPrintPayload`). */
function loadMapPrintBodyHtml(m) {
  var state = pageState();
  /* The scene is built FIRST, and for the same reason `bodyHtml` does it: the
     facts strip quotes the load centre the scene MEASURES (`packSceneHtml`
     publishes `m.cog` / `m.cogZone`), so a strip built first would print the
     previous render's centre or none at all. `mode:'both'` is the ONE mode that
     draws the shell AND the load, which is the question this map answers. */
  var scene = packSceneHtml(m, state);
  /* `glm glm-print`: BOTH roots the dialog uses. `.glm` is the palette and the
     text colour (`color:var(--glm-fg)`), so leaving it out printed the map's
     light text in whatever colour the host document set — dark on dark — and
     `.glm-print` is the print subtraction below. */
  var packPlate = '<section class="glm-plate">' +
    '<p class="glm-plate-cap">' + _esc(_t('widget.gearPack.loadmap.onBack', 'On your back')) + '</p>' +
    '<div class="glm glm-print">' + subHtml(m, state) + emptyStateHtml(m) +
      _printCard(_t('widget.gearPack.loadmap.onBack', 'On your back'), scene) +
      _printCard(_t('widget.gearPack.loadmap.inside', 'Inside the bag'), openGroupsForPrint(listHtml(m, state)) + checksHtml(m)) +
    '</div></section>';
  var bodyPlate = '<section class="glm-plate">' +
    '<p class="glm-plate-cap">' + _esc(_t('widget.gearPack.loadmap.layeringTitle', 'Layering order')) + '</p>' +
    '<div class="glm glm-print">' +
      _printCard(_t('widget.gearPack.loadmap.layeringTitle', 'Layering order'),
        layeringViewHtml(m, state, { figuresHtml: figuresHtml(m, state), fmtKg: fmtKg, zoneLabel: zoneLabel })) +
      _printCard(_t('widget.gearPack.loadmap.distribution', 'Load distribution'), distributionHtml(m, state)) +
      _printCard(_t('widget.gearPack.loadmap.rules', 'How hikers pack it'), guidanceHtml()) +
    '</div></section>';
  return packPlate + bodyPlate;
}

/**
 * The shareable PDF payload for the Pack Load Map — ONE method, callable from
 * anywhere (the dialog's own Export control, the print-export document builders,
 * and `window.GearLoadMap.printPayload` for the classic inlined surfaces that
 * cannot import this module).
 *
 * Shape: `{ title, css, html, empty }`. `css` is the dialog's whole stylesheet
 * plus the print subtraction, so a caller embeds BOTH halves or the page prints
 * unstyled; `html` is the two plates; `empty` lets a caller decline to add a page
 * for a map with nothing on it. `over` is the SAME explicit population
 * `openGearLoadMap` takes (the Gear Optimizer's projection), so a printed
 * simulator pack and the dialog describe the same bag.
 */
/* A COMPACT SHEET (audit follow-up: "a compact one-page print variant of the
   same model"). The dialog pays for orbit chrome, two caveat notes and a
   scrolling list; paper pays for none of them — the stage keeps one HUD band's
   worth of height instead of two, the notes drop, and the row list sets in two
   columns, so the same model and the same geometry come out as a sheet rather
   than three pages of plates. */
var LOAD_MAP_COMPACT_CSS =
  '.glm-print .glmpack-note{display:none;} ' +
  /* THE STAGE KEEPS ITS HEIGHT, and this is the bug that made the export
     unusable (user report: "the export PDF feature is not able to export
     correctly the backpack with the backpack layout and the elements either").
     It used to say `height:auto !important`, on the theory that a compact sheet
     needs no orbit chrome. The scene has NO in-flow content: `.glmpack-rig` and
     the band sliders are `position:absolute`, so `height:auto` computes the
     stage's height from nothing and collapses it to its border. Every item is
     then positioned against a zero-height box — the rig's `top` is
     `max(bh/2, 46%)` with a `-bh/2` margin, so the bag slides up out of the
     plate, the bands stack on top of each other and the attachment clusters
     land on the caption. `!important` beat the print rule above it, so the paper
     did not look like the dialog at all.

     `LOAD_MAP_PRINT_CSS` already states the one correct height — the bag's own
     plus the 190px the attachment clusters grow into — so the compact sheet
     simply STOPS OVERRIDING IT. Compactness here is the dropped notes and the
     two-column list; the drawing is not something a print variant may shrink. */
  '.glm-print .glm-list{columns:2;column-gap:16px;} ' +
  '.glm-print .glm-card{break-inside:avoid;page-break-inside:avoid;} ';

function loadMapPrintPayload(over) {
  var m = buildModel(over);
  return {
    title: m.packName
      ? _t('widget.gearPack.loadmap.titleWithPack', 'Pack Load Map — {pack}', { pack: m.packName })
      : _t('widget.gearPack.loadmap.title', 'Pack Load Map'),
    css: loadMapStylesCss() + '\n' + LOAD_MAP_PRINT_CSS + '\n' + LOAD_MAP_COMPACT_CSS,
    html: loadMapPrintBodyHtml(m),
    /* A map with nothing in it is not an export: the caller skips the page
       rather than printing an empty bag. */
    empty: !(m.count > 0 || m.wornCount > 0)
  };
}

/**
 * Open the print dialog for the Pack Load Map (browser Save-as-PDF). The
 * DOCUMENT ASSEMBLY is `PrintExport`'s — it owns every print document in this
 * app — and this function is just the call the dialog's own control makes, so
 * the button and the summary modal's Print / PDF cannot build different pages.
 * Returns false when the export is skipped or the print host is unavailable.
 */
function exportGearLoadMapPdf(over) {
  try {
    var payload = loadMapPrintPayload(over);
    if (!payload || payload.empty) return false;
    if (typeof window === 'undefined' || !window.PrintExport || typeof window.PrintExport.openLoadMapPdf !== 'function') return false;
    return window.PrintExport.openLoadMapPdf(payload) === true;
  } catch (_) { return false; }
}

/**
 * Open the map. Returns false (and says nothing) when the shared modal host is
 * not loaded — the same fail-soft every other `globalShowSharedModal` caller
 * uses, because a missing host must not take the pack panel with it.
 *
 * `over` names an EXPLICIT population (`{ rows, pack }`) instead of the ticked
 * checklist. It is not an optimisation: the Gear Optimizer's live simulator
 * projects a pack for conditions the user has never ticked anything against,
 * and that projection lives in the panel's own in-memory state — never in
 * `td_gear_checklist`, which is why opening this dialog from there used to show
 * an empty bag beside a full set of recommendations (user report). Because
 * `_wire` re-reads the model on every re-render, the population is held for the
 * dialog's lifetime rather than threaded through every call.
 */
export function openGearLoadMap(over) {
  if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
  try {
    _activeOverride = (over && Array.isArray(over.rows)) ? over : null;
    _listQuery = '';
    _openTab = (over && over.tab === 'layering') ? 'layering' : 'pack';
    var m = buildModel(_activeOverride);
    var state = pageState(_openTab);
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
  } catch (_) { _activeOverride = null; return false; }
}

/**
 * Draw the map INSIDE a host element — the Edit Pack dialog's "How to Pack"
 * stage — using the same builder, styles and wiring as the standalone dialog.
 *
 * This exists so the stage is a VIEW of the pack rather than a second dialog:
 * `openGearLoadMap` mounts the shared modal chrome and reads `#gear-load-map`,
 * while this renders the identical subtree into the canvas the caller owns and
 * binds the same controls to it (`_wire(root)`).
 */
export function mountGearLoadMapView(hostEl, over) {
  if (!hostEl) return false;
  try {
    injectGearLoadMapStyles();
    _activeOverride = (over && Array.isArray(over.rows)) ? over : null;
    _listQuery = '';
    _openTab = (over && over.tab === 'layering') ? 'layering' : 'pack';
    var m = buildModel(_activeOverride);
    /* `embedded` tells the renderer whose footer owns the export control — see
       `subHtml`. Set on the state object, not on module state: a render is a
       pure function of what the caller hands it. */
    var viewState = pageState(_openTab);
    viewState.embedded = true;
    hostEl.innerHTML = bodyHtml(m, viewState);
    _wire(hostEl);
    return true;
  } catch (_) { _activeOverride = null; return false; }
}

/* The population THIS dialog was opened with. A module-scoped value rather than a
   threaded argument because `_wire` rebuilds the model on every selection, zone
   filter and sort, and a projected pack that reverted to the checklist after the
   first tap would be the same defect one interaction later. It is SET on open
   (and reset to `null` on a failed open), never read from a global a caller can
   leave dirty. */
var _activeOverride = null;
/* The list's name filter is VIEW state (not persisted: a filtered list that came
   back after a reload with nothing saying why is the trap the dead-weight filter
   already avoids). It lives across renders so sorting or selecting a row does not
   clear what the reader typed. */
var _listQuery = '';

function _wire(hostRoot) {
  var root = hostRoot || document.getElementById(MODAL_ID);
  if (!root) return;
  var m = buildModel(_activeOverride);
  var state = pageState(_openTab);
  /* The orbit ANGLE is UI state, not part of the model, and it deliberately
     survives every re-render: selecting an item re-renders the subtree, and an
     orbit that snapped back to its start on each tap would be unusable. */
  /* The resting angle, and which button starts lit: `DEFAULT_VIEW`, at module
     scope. Turning is a rotation of this one object, not a switch to a second
     renderer. */
  var VIEWS = { front: { rx: 0, ry: 0 }, angled: { rx: -16, ry: -36 }, side: { rx: 0, ry: -78 } };
  var ZOOM_MIN = 0.6, ZOOM_MAX = 2.4;
  /* What a DOUBLE-TAP jumps to. 1.8 is inside the button range (each press is
     0.15) so the level readout stays a believable number, and far enough in to
     be worth a gesture without losing the pack's edges off the stage. */
  var ZOOM_TAP = 1.8;
  var initialView = state.minimal ? 'front' : (readViewAngle() || DEFAULT_VIEW);
  var orbit = { yaw: VIEWS[initialView].ry, pitch: VIEWS[initialView].rx, zoom: 1 };
  /* `requestAnimationFrame` where it exists, a macrotask where it does not (the
     headless harness has none), so coalescing is never the reason something
     silently stops updating. */
  var raf = (typeof requestAnimationFrame === 'function')
    ? function (fn) { return requestAnimationFrame(fn); }
    : function (fn) { return setTimeout(fn, 16); };
  var unraf = (typeof cancelAnimationFrame === 'function')
    ? function (id) { cancelAnimationFrame(id); }
    : function (id) { clearTimeout(id); };

  function render() {
    var host = root.querySelector('.glm');
    if (!host) return;
    state.minimal = isMinimalOn();
    if (state.minimal) state.mode = 'inside';
    /* The whole dialog is one owned subtree, so it is replaced wholesale rather
       than patched. The focus trap is the shared modal's own and survives the
       swap; anything that must NOT be rebuilt (the trap, the scroll container)
       lives outside `.glm`. */
    host.outerHTML = bodyHtml(m, state);
    applyMode();
    applyOrbit();
    applySel();
    wireOrbit();
    wireCards();
  }
  /** THE FILTER, and it is a presence attribute: `[data-sel]` matches on PRESENCE,
   *  so assigning an empty string would leave every item dimmed with no zone
   *  selected \u2014 a filter that is permanently half-on. The attribute is DELETED
   *  when nothing is filtered, never set to ''. */
  function applySel() {
    ['.glmpack', '.glmpack-bands'].forEach(function (sel) {
      root.querySelectorAll(sel).forEach(function (n) {
        if (state.zone) n.dataset.sel = state.zone; else delete n.dataset.sel;
      });
    });
    root.querySelectorAll('[data-att]').forEach(function (g) {
      g.style.opacity = (!state.zone || g.dataset.att === state.zone) ? '1' : '.35';
    });
    /* The ROW LIST is part of the same selection, so it dims with the figure.
       It used to be a dead rule \u2014 `.glm-rows li.is-out` against rows that are
       `<button class="glm-row">`, with nothing anywhere setting `is-out` \u2014 so
       picking a zone narrowed the pack and left every row at full strength: the
       figure said "look here" and the list beside it said "everything". A
       SELECTED row is exempt, exactly as `.glmpack-item.is-on` is: dimming the
       one row the reader just chose hides their own selection. */
    root.querySelectorAll('.glm-row[data-zone-row]').forEach(function (b) {
      if (!state.zone || b.dataset.zoneRow === state.zone) b.classList.remove('is-out');
      else b.classList.add('is-out');
    });
    root.querySelectorAll(THE_ZONE_CONTROLS).forEach(function (b) {
      b.setAttribute('aria-pressed', String(!!state.zone && b.dataset.zone === state.zone));
    });
    /* THE TWO THINGS `render()` WAS ACTUALLY CALLED FOR on a zone tap, now done
       where they belong. `selectZone` used to re-render the whole dialog to get
       these; both are pure projections of `state.zone` onto nodes that already
       exist. The "all" tab carries `data-zone=""` and matches the empty state. */
    root.querySelectorAll('.glm-tab[data-zone]').forEach(function (b) {
      b.classList.toggle('is-on', (b.dataset.zone || '') === state.zone);
    });
    /* `hidden`, not a dim class \u2014 the SAME expression the markup used, and for
       the same reason: a group that is present but faint still reads out every
       one of its rows to a screen reader, which is the opposite of a filter. */
    root.querySelectorAll('[data-zonegroup]').forEach(function (g) {
      g.hidden = !!state.zone && g.dataset.zonegroup !== state.zone;
      /* Picking a zone asks to look INSIDE it, so the group opens. Collapsed
         stays the default for "all zones", where nothing was asked for. */
      if (g.tagName === 'DETAILS' && state.zone) g.open = g.dataset.zonegroup === state.zone;
    });
    /* The NAME filter is the other half of "what is shown", so it re-applies
       wherever the zone filter does — including after a re-render, when the
       input is a fresh node carrying `_listQuery` back. */
    applyListFilter();
  }
  /** The list's name filter, applied to the DOM: rows hide, empty groups hide, a
   *  live region states the count, and a line states "no match". It never calls
   *  `render()` — a keystroke must not rebuild the scene (see `selectRow`).
   *
   *  `[hidden]` is not enough on `.glm-row`, which is `display:flex`: an author
   *  rule beats the UA's `[hidden]` rule, so the stylesheet carries a scoped
   *  `.glm [hidden]{display:none !important}`. The zone filter relied on the
   *  attribute already and was one display rule away from silently doing nothing.
   */
  function applyListFilter() {
    var list = root.querySelector('.glm-list');
    if (!list) return;
    var input = root.querySelector('[data-glm-search]');
    var q = String(_listQuery || '').trim().toLowerCase();
    if (input && input.value !== _listQuery) input.value = _listQuery;
    var zone = state.zone || '';
    var rows = list.querySelectorAll('.glm-row[data-row]');
    var shown = 0, total = 0;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row.getAttribute('data-zone-row') === 'worn') continue;
      total++;
      var hit = (!zone || row.getAttribute('data-zone-row') === zone) &&
        (!q || String(row.getAttribute('data-row') || '').toLowerCase().indexOf(q) !== -1);
      if (hit) shown++;
      row.hidden = !hit;
    }
    var groups = list.querySelectorAll('.glm-zonegroup');
    for (var gi = 0; gi < groups.length; gi++) {
      var g = groups[gi];
      if (String(g.className).indexOf('glm-worngroup') !== -1) continue;
      var inside = g.querySelectorAll('.glm-row[data-row]');
      var any = false;
      for (var ri = 0; ri < inside.length; ri++) { if (!inside[ri].hidden) { any = true; break; } }
      g.hidden = !any;
      /* A collapsed group is a closed question: a name search that matched
         inside it must OPEN it, or the reader is told "3 of 30" and shown no
         rows. It only opens — closing is the reader's, so typing never slams a
         group they had opened themselves. */
      if (q && any && g.tagName === 'DETAILS') g.open = true;
    }
    var status = root.querySelector('[data-glm-search-status]');
    if (status) {
      status.textContent = q
        ? _t('widget.gearPack.loadmap.findCount', '{shown} of {total}', { shown: shown, total: total })
        : '';
    }
    var empty = root.querySelector('[data-glm-search-empty]');
    if (empty) empty.hidden = !(q && total > 0 && shown === 0);
  }
  /** THE SELECTION, IN PLACE, and this is the whole performance fix.
   *
   *  `selectRow` used to call `render()`, which replaced the ENTIRE dialog
   *  subtree: the scene with its 3D stack, the pack SVG, all seven zone groups,
   *  the attachment list \u2014 several hundred nodes and ~190 KB of markup \u2014 just to
   *  move one highlight. A tap that selects an item is the tap that has to feel
   *  instant, and it was the most expensive thing in the dialog.
   *
   *  Every row-bearing control (pack item, attachment chip, body chip, list row)
   *  carries BOTH `data-row` and `aria-pressed`, and NOTHING in the markup depends
   *  on `state.row` in any other way \u2014 so one pass over `[data-row]` is a complete
   *  update, and it also means focus never has to be restored: the control that
   *  caused the change is still the same node. */
  function applyRowSel() {
    root.querySelectorAll('[data-row]').forEach(function (n) {
      var on = !!state.row && n.dataset.row === state.row;
      n.classList.toggle('is-on', on);
      if (n.hasAttribute('aria-pressed')) n.setAttribute('aria-pressed', String(on));
    });
    /* When a body chip is selected, the figure gets `is-chord` so its layer
       shells glow brighter (M5) and the leader line from the chip to its body
       part brightens (M4). The figure is the parent `.glmpack-figure` of the
       selected chip. Companion chips are bag rows on the dog figure \u2014 they do
       not glow the body shells (there are none on the dog). */
    var sel = root.querySelector('[data-row][class*="is-on"]');
    if (sel) {
      var humanFig = root.querySelector('.glmpack-figure:not([data-figure="companion"])');
      var compFig = root.querySelector('.glmpack-figure[data-figure="companion"]');
      var onHuman = sel.dataset.figure === 'human';
      if (humanFig) humanFig.classList.toggle('is-chord', onHuman);
      if (compFig) compFig.classList.toggle('is-chord', !onHuman);
    }
  }
  /** TWO ACTIONS, TWO FUNCTIONS. They used to be one, which was the bug: a row
   *  click also switched the panel to that row's zone, so inspecting one item
   *  silently dimmed every other zone, and clearing the row left the filter on
   *  with no way back except finding the tab. */
  function selectZone(zone) {
    state.zone = (state.zone === zone) ? '' : zone;
    state.row = '';
    /* In place, like `selectRow`: `applySel` now owns everything `render()` was
       being asked for here (the dimming, the tabs, the group visibility), and
       the STRUCTURE of the scene does not change with the filter \u2014 which is why
       the two actions share one function. */
    applySel();
    applyRowSel();
  }
  /* THE SCENE NODES `applyOrbit` NEEDS, LOOKED UP ONCE PER RENDER.
   *
   *  A drag runs `applyOrbit` on every animation frame, and it made five
   *  `querySelector` calls each time \u2014 overhead bolted onto the style work that
   *  actually mattered. The memo is keyed on the rig still being IN THE
   *  DOCUMENT, so a re-render (which replaces the scene wholesale) invalidates it
   *  by itself and no caller has to remember to clear it.
   *
   *  `zoom` and `faceDir` live HERE rather than beside `orbit`, and that is
   *  deliberate: they are "the last value written to THIS scene", not state the
   *  dialog owns, so they must be dropped in the same breath as the nodes they
   *  describe. A memo that survived a re-render while remembering the old zoom
   *  would SKIP the write the fresh stage needs, and the zoom would silently snap
   *  back to its fallback on every re-render. */
  var orbitEls = null;
  function orbitNodes() {
    if (orbitEls && orbitEls.rig && orbitEls.rig.isConnected) return orbitEls;
    orbitEls = {
      rig: root.querySelector('.glmpack-rig'),
      stage: root.querySelector('.glmpack-stage'),
      level: root.querySelector('[data-zoom-level]'),
      status: root.querySelector('[data-orbit-status]'),
      zoom: null, faceDir: null
    };
    return orbitEls;
  }
  /** The spoken angle, in ONE place, because it is now written on a schedule of
   *  its own rather than on every state change (see `applyOrbit`'s `quiet`). */
  function orbitStatus() {
    var st = orbitNodes().status;
    if (!st) return;
    st.textContent = _t('widget.gearPack.loadmap.orbitStatus',
      'View rotated {yaw}°, tilted {pitch}°, zoom {zoom} percent.', {
        yaw: Math.round(orbit.yaw), pitch: Math.round(orbit.pitch), zoom: Math.round(orbit.zoom * 100)
      });
  }
  function applyOrbit(opts) {
    var els = orbitNodes();
    var rig = els.rig;
    if (!rig) return;
    /* The angle is pushed as CSS custom properties, so the transform has exactly
       ONE definition (the stylesheet) and a probe can read the same numbers the
       stylesheet is animating. */
    rig.style.setProperty('--glm-rx', orbit.pitch.toFixed(1));
    rig.style.setProperty('--glm-ry', orbit.yaw.toFixed(1));
    /* NO FIGURE WRITE HERE ANY MORE. The body used to be the rig's SIBLING in
       this scene and needed its own `--glm-rx`/`--glm-ry` because those two are
       registered `inherits:false` — a sibling could not read the rig's per-frame
       write. It is a column in the worn-in-body view now (a different card, a
       different view, no orbit), so the write would have rotated a figure that
       is not in the scene. Removed with the figure rather than left to match
       nothing: a stale write is how a body in a panel starts spinning.

       The ZOOM stays on the STAGE, and now serves ONE thing: the pack. Its own
       transform reads `var(--glm-zoom,1)` by inheritance.

       WRITTEN ONLY WHEN IT CHANGES. Zoom is CONSTANT through a drag, and it is
       inherited by the whole widget, so the old unconditional write
       re-invalidated that subtree once per frame to say nothing had changed. The
       level readout moved in with it: it is a percentage of the same number, so
       it cannot change while the zoom string does not. */
    var zoomStr = orbit.zoom.toFixed(3);
    if (els.zoom !== zoomStr) {
      /* A zoom VALIDATED against the previous value: the first paint sets 100%
         and must not scroll a scene nobody asked to zoom. */
      var zoomed = els.zoom !== null;
      if (els.stage) els.stage.style.setProperty('--glm-zoom', zoomStr);
      if (els.level) els.level.textContent = Math.round(orbit.zoom * 100) + '%';
      els.zoom = zoomStr;
      /* KEEP THE BAG'S MIDDLE IN VIEW. `::after` makes the scrollable scene grow
         downward as it scales, so a scroll position of 0 would show the bag's lid
         and a reader who zoomed on the middle would lose what they were looking
         at. Centring the range lands the bag's middle where it already was; at
         100% the range shrinks back and this is 0. */
      if (zoomed && els.stage) {
        var scene = els.stage;
        scene.scrollTop = scene.scrollHeight > scene.clientHeight
          ? Math.max(0, (scene.scrollHeight - scene.clientHeight) / 2)
          : 0;
      }
    }
    /* WHICH SIDE IS LIT, from the yaw sign \u2014 see `.glmpack-side`. The gradient
       angle is what moves the highlight; a pair of colour sets would not,
       because the item's own zone hue is stamped inline. */
    /* It INHERITS (52 wall spans read it), so it is written only on the frame
       the sign actually flips \u2014 once per gesture, not once per frame. */
    var dir = orbit.yaw > 0 ? '270deg' : '90deg';
    if (els.faceDir !== dir) {
      rig.style.setProperty('--glm-face-dir', dir);
      els.faceDir = dir;
    }
    /* THE LIVE REGION IS NOT WRITTEN PER FRAME. `[data-orbit-status]` is an
       `aria-live` node, so a drag that wrote it 60\u2013120 times a second queued
       that many announcements and forced a layout for each one \u2014 the reader
       heard a stutter of half-finished angles while the main thread paid for
       text nobody could read. The visible level still tracks live; the ANGLE is
       announced once, when the gesture ends. */
    if (!(opts && opts.quiet)) orbitStatus();
  }
  function setOrbit(next, opts) {
    orbit.yaw = Math.max(-90, Math.min(90, next.yaw));
    orbit.pitch = Math.max(-70, Math.min(70, next.pitch));
    orbit.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next.zoom));
    applyOrbit(opts);
    if (opts && opts.quiet) return;   /* the view buttons and the zoom limits cannot have moved */
    markView();
    /* A control that cannot do anything is DISABLED, not hidden: the zoom row is
       the only place the reader can see the level, so removing the button at the
       limit would remove the level with it. */
    root.querySelectorAll('[data-zoom]').forEach(function (b) {
      var dir = Number(b.dataset.zoom);
      b.disabled = (dir > 0) ? orbit.zoom >= ZOOM_MAX : orbit.zoom <= ZOOM_MIN;
    });
  }
  /** The named orientations, and WHICH one the pack is currently nearest \u2014 so a
   *  dragged angle still lights the button it ended up at, and an angle that
   *  matches none of them leaves all three unpressed rather than claiming one. */
  function nearView() {
    var best = 'front', bd = Infinity;
    Object.keys(VIEWS).forEach(function (k) {
      var d = Math.abs(VIEWS[k].rx - orbit.pitch) + Math.abs(VIEWS[k].ry - orbit.yaw);
      if (d < bd) { bd = d; best = k; }
    });
    return bd <= 6 ? best : '';
  }
  function markView() {
    var v = nearView();
    root.querySelectorAll('[data-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.view === v));
    });
  }
  function setViewAngle(name) {
    var v = VIEWS[name];
    if (!v) return;
    setOrbit({ yaw: v.ry, pitch: v.rx, zoom: orbit.zoom });
    if (!state.minimal) saveViewAngle(name);
    var st = root.querySelector('[data-orbit-status]');
    if (st) {
      st.textContent = _t('widget.gearPack.loadmap.viewStatus',
        'View: {view}; angle {pitch} by {yaw} degrees.', {
          view: name, pitch: Math.round(v.rx), yaw: Math.round(v.ry)
        });
    }
  }
  function resetView() {
    var base = state.minimal ? 'front' : (readViewAngle() || DEFAULT_VIEW);
    setViewAngle(base);
    setOrbit({ yaw: VIEWS[base].ry, pitch: VIEWS[base].rx, zoom: 1 });
  }
  /** The readout: what is under the pointer, or the selected item, or the default
   *  invitation. It NAMES where the zone came from \u2014 declared on the item,
   *  derived from its layer, or a guess \u2014 so a placement that happened by
   *  fallthrough is never read as a decided one. */
  function renderReadout(name) {
    var el = root.querySelector('[data-readout]');
    if (!el) return;
    var idle = _t('widget.gearPack.loadmap.readoutIdle',
      'Drag the pack to turn it. Nearest you is against your back. Pick an item to see where it goes.');
    if (!name) { el.textContent = idle; return; }
    var row = null;
    m.rows.forEach(function (r) { if (r.name === name) row = r; });
    /* A WORN row is on the body, so it is named by its body and carried by NO
       zone. The bag branches below would ask it for a zone and print the
       fail-soft answer as though it had been decided, which is the one reading a
       worn row must never get. */
    var onBody = false;
    if (!row) {
      m.worn.forEach(function (r) { if (r.name === name) { row = r; onBody = true; } });
    }
    if (!row) { el.textContent = idle; return; }
    if (onBody) {
      el.innerHTML = '<b>' + _esc(row.name) + '</b> · <span class="glmpack-rz">' +
        _esc(_t('widget.gearPack.loadmap.wornOnBody', 'worn on body')) + '</span> · <b>' +
        _esc(row.known ? fmtKg(row.weightG) : '0 g') + '</b> <span class="glmpack-why">— ' +
        _esc(_t('widget.gearPack.loadmap.wornNotInBag', 'not in the bag')) + '</span>';
      return;
    }
    var src = row.source === 'declared' ? _t('widget.gearPack.loadmap.srcDeclared', 'chosen on the item')
      : (row.source === 'layer' ? _t('widget.gearPack.loadmap.srcLayer', 'derived from its layer')
        : _t('widget.gearPack.loadmap.srcDefault', 'a guess \u2014 no rule matched'));
    el.innerHTML = '<b>' + _esc(row.name) + '</b> \u00b7 <span class="glmpack-rz">' + _esc(zoneLabel(row.zone)) +
      '</span> \u00b7 <b>' + _esc(row.known ? fmtKg(row.weightG) : '0 g') + '</b> <span class="glmpack-why">\u2014 ' +
      _esc(_t('widget.gearPack.loadmap.zoneFrom', 'zone') + ' ' + src) + '</span>';
  }
  function wireOrbit() {
    /* Turning is bound to the STAGE (the whole scene box), so empty space around
       the pack is grabbable and the `.glmpack-orbit` node is an a11y/keyboard
       surface only. A drag that starts on an item must not also swing the camera. */
    var pad = root.querySelector('.glmpack-stage');
    if (!pad || pad.dataset.wired === '1') return;
    pad.dataset.wired = '1';
    var drag = null;
    var dragFrame = 0;
    var dragNext = null;
    /** ONE ORBIT PER ANIMATION FRAME, and the last one always lands.
     *  `pointermove` is delivered at the input device's rate \u2014 well over 100
     *  events a second on a 120Hz panel or a high-rate mouse \u2014 and every one of
     *  them used to run a full `setOrbit`: three custom properties, four DOM
     *  queries, the view/zoom button passes and a live-region write, each one
     *  invalidating style for the whole `preserve-3d` subtree. Only the newest
     *  position matters, so the events are COALESCED and the per-frame work
     *  becomes constant. */
    function flushDrag() {
      dragFrame = 0;
      if (!dragNext) return;
      var n = dragNext;
      dragNext = null;
      setOrbit(n, { quiet: true });
    }
    /** The zoom toggle, and it is a TOGGLE so there is always one gesture back:
     *  a reader who taps twice is never stuck zoomed in with no way out (the
     *  reset button and the "0" key remain the exact reset). A CONTROL is
     *  excluded exactly as it is for the drag: a fast double-click on a chip is
     *  a selection, and zooming under it would be a surprise it did not ask for.
     *  The pack silhouette is `pointer-events:none`, so a tap on the pack itself
     *  lands here \u2014 the pack IS the gesture target. */
    function toggleZoom() {
      setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom > 1.05 ? 1 : ZOOM_TAP });
    }
    pad.addEventListener('pointerdown', function (e) {
      /* Only the background orbits. A press on ANY control is that control's \u2014
         the items and the chips select, and the HUD (view angles, zoom, reset)
         lives INSIDE the stage, so a press on a button must not also start a
         drag that swings the camera while the button does its own job. */
      if (e.target && e.target.closest && e.target.closest('button')) return;
      drag = { x: e.clientX, y: e.clientY, yaw: orbit.yaw, pitch: orbit.pitch };
      dragNext = null;
      /* Direct manipulation: no eased catch-up while the finger is down. See the
         `.glmpack-stage.is-dragging` rule. */
      if (pad.classList) pad.classList.add('is-dragging');
      try { pad.setPointerCapture(e.pointerId); } catch (_) {}
    });
    pad.addEventListener('pointermove', function (e) {
      if (!drag) return;
      dragNext = {
        yaw: drag.yaw + (e.clientX - drag.x) * 0.4,
        pitch: drag.pitch - (e.clientY - drag.y) * 0.3,
        zoom: orbit.zoom
      };
      if (!dragFrame) dragFrame = raf(flushDrag);
    });
    ['pointerup', 'pointercancel'].forEach(function (t) {
      pad.addEventListener(t, function () {
        if (!drag) return;
        drag = null;
        if (dragFrame) { unraf(dragFrame); dragFrame = 0; }
        /* A coalesced frame can still be pending at the moment of release, and
           the pointer's FINAL position is the one the user meant \u2014 so it is
           applied rather than dropped. */
        flushDrag();
        if (pad.classList) pad.classList.remove('is-dragging');
        /* ONE announcement for the whole gesture. */
        orbitStatus();
      });
    });
    pad.addEventListener('dblclick', function (e) {
      if (e.target && e.target.closest && e.target.closest('button')) return;
      toggleZoom();
    });
    /* Wheel zoom only WITH a modifier. This panel is full screen, so a bare wheel
       over it must still scroll the dialog \u2014 which is the whole reason the
       panel is full screen in the first place. */
    pad.addEventListener('wheel', function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom + (e.deltaY < 0 ? 0.12 : -0.12) });
    }, { passive: false });
    /* The readout follows the pointer, and falls back to the SELECTION when the
       pointer leaves, so a keyboard user gets the same sentence a hover gives. */
    pad.addEventListener('pointerover', function (e) {
      var c = e.target.closest ? e.target.closest('.glmpack-item') : null;
      if (c) renderReadout(c.dataset.row);
    });
    pad.addEventListener('pointerout', function (e) {
      if (e.target.closest && !e.target.closest('.glmpack-item')) return;
      renderReadout(state.row);
    });
    pad.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k === 'ArrowLeft') setOrbit({ yaw: orbit.yaw - 8, pitch: orbit.pitch, zoom: orbit.zoom });
      else if (k === 'ArrowRight') setOrbit({ yaw: orbit.yaw + 8, pitch: orbit.pitch, zoom: orbit.zoom });
      else if (k === 'ArrowUp') setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch - 8, zoom: orbit.zoom });
      else if (k === 'ArrowDown') setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch + 8, zoom: orbit.zoom });
      else if (k === '+' || k === '=') setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom + 0.1 });
      else if (k === '-' || k === '_') setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom - 0.1 });
      else if (k === '0') { resetView(); }
      else return;
      e.preventDefault();
    });
    root.querySelectorAll('[data-zoom]').forEach(function (b) {
      b.addEventListener('click', function () {
        setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom + (Number(b.dataset.zoom) * 0.15) });
      });
    });
    root.querySelectorAll('[data-view]').forEach(function (b) {
      b.addEventListener('click', function () { setViewAngle(b.dataset.view); });
    });
    var reset = root.querySelector('[data-orbit-reset]');
    if (reset) reset.addEventListener('click', resetView);
    /* The heat toggle is a VIEW state, not a re-render: flipping one attribute
       repaints every box from the `--glm-heat` each already carries, so it costs
       no model rebuild and cannot re-order the pack under the reader. */
    var heatBtn = root.querySelector('[data-heat-toggle]');
    if (heatBtn) heatBtn.addEventListener('click', function () {
      var packEl = root.querySelector('.glmpack');
      if (!packEl) return;
      var on = packEl.getAttribute('data-heat') === '1';
      packEl.setAttribute('data-heat', on ? '0' : '1');
      heatBtn.setAttribute('aria-pressed', String(!on));
    });
    /* ZONE LABELS: the same view flip, plus the PERSISTENCE the user asked for
       ("persist it too"). One key, written on the click that changes it — the
       render reads it back through `zoneLabelsOn()`. A storage failure (private
       mode, quota) leaves the toggle working for this session rather than
       throwing inside a click handler. */
    var labelsBtn = root.querySelector('[data-zone-labels-toggle]');
    if (labelsBtn) labelsBtn.addEventListener('click', function () {
      var packEl = root.querySelector('.glmpack');
      if (!packEl) return;
      var on = packEl.getAttribute('data-zone-labels') !== '0';
      packEl.setAttribute('data-zone-labels', on ? '0' : '1');
      labelsBtn.setAttribute('aria-pressed', String(!on));
      try { globalThis.localStorage.setItem(ZONE_LABELS_KEY, on ? '0' : '1'); } catch (_) { /* no storage */ }
    });

    var minimalBtn = root.querySelector('[data-minimal-toggle]');
    if (minimalBtn) minimalBtn.addEventListener('click', function () {
      var next = !isMinimalOn();
      setMinimalOn(next);
      state.minimal = next;
      if (next) {
        state.mode = 'inside';
        state.tab = 'pack';
        setViewAngle('front');
        orbit.yaw = VIEWS.front.ry; orbit.pitch = VIEWS.front.rx;
      } else {
        var restored = readViewAngle() || DEFAULT_VIEW;
        if (VIEWS[restored]) { orbit.yaw = VIEWS[restored].ry; orbit.pitch = VIEWS[restored].rx; }
      }
      try { render(); } catch (_) { /* keep current view */ }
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
  /* "Comfort load unknown · set it on <pack>" — the pack name is the way to
     FIX it. Opens the pack's gear dialog and asks it to highlight the comfort
     field (`focusField`), which is the one value the sentence is missing. The
     item object is copied: the gear dialog normalises tags/categories in place
     on open, and this dialog is still drawing the model it came from. */
  function editPackGear(name) {
    if (typeof window === 'undefined' || typeof window.globalShowEditGearModal !== 'function') return false;
    var pack = null;
    try { pack = buildModel(_activeOverride).pack; } catch (_) { pack = null; }
    if (!pack) return false;
    var label = String(pack.name || pack.item || '');
    if (name && label !== String(name)) return false;
    var item = {};
    for (var k in pack) {
      if (Object.prototype.hasOwnProperty.call(pack, k)) item[k] = pack[k];
    }
    item.name = label;
    try {
      window.globalShowEditGearModal(item, function () {
        /* Saved: the comfort load this dialog printed as "unknown" is a number
           now, so repaint the facts strip from the fresh model. */
        try { render(); } catch (_) { /* the next open reads it anyway */ }
      }, { focusField: 'comfortWeight' });
      return true;
    } catch (_) { return false; }
  }

  function selectRow(name) {
    state.row = (state.row === name) ? '' : name;
    /* In place; see `applyRowSel`. Focus is never disturbed, so the old
       restore-after-rebuild (`fromKeyboard`) is unnecessary — a keyboard user
       activating a chip keeps that exact chip focused, which is strictly better
       than re-finding it. */
    applyRowSel();
    renderReadout(state.row);
    /* Scrolling the LIST to the selected row is what makes a tappable chip in the
       figure feel like a control rather than a decoration: the two views are one
       selection. */
    var row = root.querySelector('.glm-row[data-row="' + cssEscape(name) + '"]');
    if (row && typeof row.scrollIntoView === 'function') {
      try { row.scrollIntoView({ block: 'nearest' }); } catch (_) { row.scrollIntoView(); }
    }
  }

  root.addEventListener('click', function (ev) {
    /* THE COMFORT FIX FIRST: the pack-name button in the facts strip is a real
       control (it opens that pack's gear dialog on the comfort field), and it
       sits INSIDE the strip rather than on a row — so the row/chip branches
       below must not swallow it. */
    var fixPack = ev.target.closest ? ev.target.closest('[data-glm-edit-pack]') : null;
    if (fixPack) {
      if (typeof ev.preventDefault === 'function') ev.preventDefault();
      editPackGear(fixPack.getAttribute('data-glm-edit-pack') || '');
      return;
    }
    /* MOVE TO ZONE. The closet owns the write (its vocabulary, its cache), so
       this asks it and then repaints: the box moves to the compartment it was
       sent to, and the zone tab counts follow from the same model. */
    var mvBtn = ev.target.closest ? ev.target.closest('[data-move-zone]') : null;
    if (mvBtn) {
      var mvRow = mvBtn.getAttribute('data-move-row') || '';
      var mvZone = mvBtn.getAttribute('data-move-zone') || '';
      var movedOk = false;
      try {
        movedOk = !!(typeof window !== 'undefined' && window.GearClosetPanel
          && typeof window.GearClosetPanel.setPackZone === 'function'
          && window.GearClosetPanel.setPackZone(mvRow, mvZone) !== false);
      } catch (_) { movedOk = false; }
      if (movedOk) {
        var mvStatus = root.querySelector('[data-orbit-status]');
        if (mvStatus) mvStatus.textContent = mvRow + ' \u2192 ' + zoneLabel(mvZone);
        try { render(); } catch (_) { /* the next open reads the new zone */ }
      }
      return;
    }
    /* The PDF control FIRST, and by its own attribute rather than by class: it is
       the one control in the facts strip, which is REBUILT on every render, so a
       per-element listener would be lost the first time anything is selected.
       `_activeOverride` travels with the call for the same reason it does in
       `_wire` — a projected pack must not print as the ticked checklist. */
    var exp = ev.target.closest ? ev.target.closest('[data-glm-export-pdf]') : null;
    if (exp) { if (!exp.disabled) exportGearLoadMapPdf(_activeOverride); return; }
    /* A pack item and an attachment chip are the same selection, so they both go
       through `selectRow` — one selection across the scene and the list. */      var chip = ev.target.closest ? ev.target.closest('.glmpack-item, .glmpack-bodychip') : null;
    if (chip) { selectRow(chip.dataset.row); return; }
    var row = ev.target.closest ? ev.target.closest('.glm-row') : null;
    if (row) { selectRow(row.dataset.row); return; }
    /* A zone click FILTERS. A row click only selects — they are two actions.
       Restricted to the zone CONTROL classes: every pack item, every zone key on
       the bag and every aside chip ALSO carries `data-zone`, and a bare
       `[data-zone]` selector would turn a tap on an item's own padding into a
       filter. The three classes live in ONE constant because the same list has to
       appear in the click delegation AND in the `aria-pressed` pass — two copies
       is how a new control ends up filterable but never announced as pressed. */
    var z = ev.target.closest ? ev.target.closest(THE_ZONE_CONTROLS) : null;
    if (z) { selectZone(z.dataset.zone); return; }
    /* `.glm-mode[data-mode]`, NOT a bare `[data-mode]`: `applyMode` stamps
       `data-mode` on the `.glm` WRAPPER, which is an ancestor of every control in
       the dialog, so `closest('[data-mode]')` matched the wrapper itself and this
       branch swallowed any click that had not matched something nearer — silently
       swallowing every branch below it. */
    var mode = ev.target.closest ? ev.target.closest('.glm-mode[data-mode]') : null;
    if (mode) { state.mode = mode.dataset.mode; applyMode(); return; }
    /* The Pack / Layering tab. It REBUILDS (the two views are different trees,
       not two attributes on one), and `render()` is what re-binds the new
       subtree. Matched on `data-view-tab`, NOT a bare `[data-view]`: `data-view`
       is the orbit angle buttons' attribute, and matching it here would swallow
       those. */
    var view = ev.target.closest ? ev.target.closest('[data-view-tab]') : null;
    if (view) { state.tab = view.dataset.viewTab; render(); return; }
    var sort = ev.target.closest ? ev.target.closest('[data-sort]') : null;
    if (sort) { state.sort = sort.dataset.sort; render(); return; }
  });
  /* THE NAME FILTER's listeners, DELEGATED on the dialog root: the input is a
     fresh node after every re-render (sort, tab, move), so a per-element
     listener would die with the first repaint. `input` and `keydown` both bubble. */
  root.addEventListener('input', function (ev) {
    var inp = ev.target && ev.target.closest ? ev.target.closest('[data-glm-search]') : null;
    if (!inp) return;
    _listQuery = inp.value;
    applyListFilter();
  });
  root.addEventListener('keydown', function (ev) {
    if (!ev || ev.key !== 'Escape') return;
    var inp = ev.target && ev.target.closest ? ev.target.closest('[data-glm-search]') : null;
    if (!inp || !inp.value) return;
    inp.value = '';
    _listQuery = '';
    applyListFilter();
    /* Esc CLEARS the field instead of closing the dialog the reader is typing in. */
    if (ev.stopPropagation) ev.stopPropagation();
  });
  /* No keydown shim for the items: a pack item and a chip are real <button>s, so
     the browser already synthesises the click for Enter and Space. */

  applyMode();
  /* `setOrbit` rather than `applyOrbit`: the zoom buttons' DISABLED state is part
     of the orbit state, and reading the level without it leaves a live "+" at the
     maximum that silently does nothing. */
  setOrbit({ yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom });
  applySel();
  renderReadout('');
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
   same boolean `openGearLoadMap` does rather than throwing at a control.

   `printPayload` / `exportPdf` are here for the same reason `open` is: the
   Packed Items Summary's Print / PDF is a GAS-style inlined include, so this
   bridge is the only way back to this module — its document carries the
   load-map page from here instead of from a second copy of the map's renderer.
   (No line of this file's prose may BEGIN with the word "import": the include
   pipeline strips a line that looks like one, and the test harnesses' `stripEsm`
   eats everything up to the next `;` with it.) */
if (typeof window !== 'undefined') {
  window.GearLoadMap = Object.freeze({
    /* `over` is passed straight through: a caller with its own population hands
       it over, a caller without gets the ticked checklist. There is deliberately
       no second entry point — one `open`, one population, whichever the caller
       brings. */
    open: function (over) {
      try { injectGearLoadMapStyles(); return openGearLoadMap(over); } catch (_) { return false; }
    },
    injectStyles: injectGearLoadMapStyles,
    /* The PDF seams, beside `open` because they take the SAME population
       argument: a caller that shows the map from its own projection (the Gear
       Optimizer's simulator) prints THAT pack, not the ticked checklist. Both
       fail soft — a missing payload or a blocked popup returns rather than
       throwing at a control. */
    printPayload: function (over) {
      try { return loadMapPrintPayload(over); } catch (_) { return null; }
    },
    exportPdf: function (over) {
      try { return exportGearLoadMapPdf(over); } catch (_) { return false; }
    }
  });
}
