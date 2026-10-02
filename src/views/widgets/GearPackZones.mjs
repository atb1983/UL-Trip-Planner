// GearPackZones.mjs — WHERE a packed item goes in the bag.
//
// This module owns ONE thing: the vocabulary of pack zones and the pure function
// that assigns a gear item to one. It exists because layer classes answer a
// different question — `GearPackCore.LAYERS[].cls` says what KIND of thing an
// item is (insulation, cookware, first aid), not where it is carried — and
// because three of the seven zones are use-position facts no taxonomy stores.
//
// THE NAMES ARE NOT `top` / `bottom`, and that is load-bearing. `LAYERS.top` is
// "Sleep top · Warmth" and `LAYERS.bottom` is "Bottom layer · Legs"
// (`GearPackCore.mjs`). Naming the pack's physical zones after two live layer
// keys is how one word ends up meaning two things in the same panel, so the
// zones are `base / core / crown / lid / belt / side / outside`.
//
// TWO STEPS, IN THIS ORDER, and the order is the contract:
//
//   1. DERIVE from the taxonomy. `layerToZone` is keyed on the real layer
//      classes and covers the large majority of rows with no per-item data and
//      NO name matching — which matters, because `_isCarryItem` exists precisely
//      because a name table was tried and stopped being trustworthy.
//   2. THEN the declared per-item override. `packZone` is an OPTIONAL field on
//      the gear item, stored beside `capacityL` / `comfortWeightG`, defaulting
//      to empty. This is the only source for lid / belt / outside, and it is a
//      declared field on the item rather than a regex over its name.
//
// Pure: no DOM, no storage, no globals. Everything here is unit-tested against
// fixtures (`GearPackZones.tests.js`), which is why it is its own module rather
// than another function inside the 4,678-line `GearPackCore`.

/** The seven zones, in the order they stack up the bag. `order` is the draw order. */
export const PACK_ZONES = Object.freeze([
  Object.freeze({ id: 'base', label: 'Base', order: 0, inBody: true }),
  Object.freeze({ id: 'core', label: 'Core', order: 1, inBody: true }),
  Object.freeze({ id: 'crown', label: 'Crown', order: 2, inBody: true }),
  Object.freeze({ id: 'lid', label: 'Lid', order: 3, inBody: false }),
  Object.freeze({ id: 'belt', label: 'Belt', order: 4, inBody: false }),
  Object.freeze({ id: 'side', label: 'Side', order: 5, inBody: false }),
  // "Outside", not "Strapped": a label has to survive being read cold by
  // someone who has never opened this feature, and "Strapped" reads as a
  // condition rather than a place. The id is `outside` and always was — only the
  // word on screen was wrong.
  Object.freeze({ id: 'outside', label: 'Outside', order: 6, inBody: false })
]);

const ZONE_IDS = PACK_ZONES.map(z => z.id);
const ZONE_BY_ID = new Map(PACK_ZONES.map(z => [z.id, z]));

/** Is this a zone id the map knows? Used to refuse a `packZone` we never declared. */
export function isPackZone(id) {
  return typeof id === 'string' && ZONE_BY_ID.has(id);
}

/**
 * STEP 1 — the taxonomy-derived default.
 *
 * Keyed on `GearPackCore.LAYERS[].cls`, the vocabulary that is already on every
 * row. Two vocabulary traps this table has to avoid, both of which are real in
 * this codebase:
 *
 *  · `LAYERS[].cls` (what a class IS: `accessory`, `insulation`, `other`) is
 *    NOT the same vocabulary as `LAYER_LABELS` (which carries `acc`/`static`).
 *    AGENTS.md §8 says so explicitly: ask the classes. So the key here is
 *    `accessory`, never `acc`.
 *  · `top` and `bottom` are LAYERS here ("Sleep top · Warmth", "Bottom layer ·
 *    Legs"), not pack geometry — they are the two keys most likely to be grabbed
 *    by someone naming a pack zone. Both are named explicitly and both land in
 *    `base`: a sleep top is not packed in the crown, and a base layer is light
 *    and compressible, so the bottom of the bag is where it goes. Naming them
 *    left the default to decide, which is how `bottom` ended up unassigned at
 *    all until this table's own test asked.
 *
 * Unknown layers fall through to `core`: the zone against the spine is the one
 * that is never wrong by much, whereas guessing `crown` or `base` could put a
 * heavy item in the wrong third of the bag.
 */
export const LAYER_TO_ZONE = Object.freeze({
  // base — ballast, bulky, low
  bag: 'base', pad: 'base', top: 'base', bottom: 'base',
  // Dog gear is ballast and goes low with the sleep system. Deliberate, and
  // undocumented until now: a reviewer meeting `dog -> base` with no sample data
  // showing a dog has no way to tell a decision from a typo. Asserted by name in
  // GearPackZones.tests.js so it stays deliberate.
  dog: 'base', 'dog-sleep': 'base',
  // `accessory` is the ambiguous class — tools, a repair kit, a cable tie, a
  // camera. It used to have NO key and fell through to `core`, which meant a
  // closet full of small accessories silently inflated the core share and
  // therefore the "core holds X% — dense load against your spine" verdict.
  // `base` is the safe wrong answer for something small: it never inflates the
  // check that matters, and a user who disagrees sets the real zone on the item.
  // The map ALSO surfaces these as guessed placements (`packZoneSource`), so the
  // number is never quietly confident about a class it has no opinion on.
  accessory: 'base',
  // FOOD GOES LOW. This was `core`, argued for at length on the grounds that the
  // guides who say "food low" mean "not in the lid and not at the top". That
  // argument was wrong about the guides and right about my own rule list: rule 2
  // says bulky and light go low, food is bulky and light, and the checks
  // themselves warn that a light base leaves the pack resting on its core. A
  // diagram that contradicts its own guidance is worse than one that matches how
  // people actually pack. The shelter and the cook kit stay against the spine.
  food: 'base',
  // core — against the spine
  stove: 'core', cookware: 'core', tent: 'core', filter: 'core',
  'winter-fuel': 'core', tarp: 'core', bivy: 'core', ground: 'core', stakes: 'core',
  // crown — what you reach for while moving
  shell: 'crown', first: 'crown', light: 'crown', nav: 'crown', sun: 'crown',
  repair: 'crown', active: 'crown', insulation: 'crown', gloves: 'crown',
  // side — at the pack's edge
  bottle: 'side'
});

/** Where a layer goes when the table has never heard of it. */
export const DEFAULT_ZONE = 'core';

/**
 * THE FUNCTION. Pure. Two steps, override last.
 *
 * @param {object} item  a gear row: `{ layer?, packZone? }`. `layer` is the
 *                       `LAYERS[].cls` value; `packZone` is the optional
 *                       declared override.
 * @returns {string} one of `ZONE_IDS`. Never throws, never returns undefined —
 *                       a row the map cannot place lands in `core`, which is a
 *                       stated default rather than a hole in the data.
 */
export function assignPackZone(item) {
  if (!item) return DEFAULT_ZONE;
  // STEP 2 first, but only for a zone this module actually declares: an
  // unrecognised `packZone` must not silently blank the row's placement.
  const declared = typeof item.packZone === 'string' ? item.packZone.trim().toLowerCase() : '';
  if (declared && isPackZone(declared)) return declared;
  // STEP 1
  const layer = typeof item.layer === 'string' ? item.layer.trim().toLowerCase() : '';
  if (layer && Object.prototype.hasOwnProperty.call(LAYER_TO_ZONE, layer)) return LAYER_TO_ZONE[layer];
  return DEFAULT_ZONE;
}

/** Every zone id, in stack order. The draw order for both representations. */
export function packZoneIds() {
  return ZONE_IDS.slice();
}

/**
 * WHERE each placement came from — so the UI can be honest about confidence.
 *
 *   'declared' the user set it on the item
 *   'layer'    the taxonomy table decided it
 *   'default'  NOTHING decided it; this is the fail-soft landing place
 *
 * The third case is the one worth showing. `accessory` used to land in `core`
 * with no entry in the table, so a closet full of tools quietly pushed the core
 * share up and the check reported a confident number about a guess.
 */
export function packZoneSource(item) {
  if (!item) return 'default';
  const declared = typeof item.packZone === 'string' ? item.packZone.trim().toLowerCase() : '';
  if (declared && isPackZone(declared)) return 'declared';
  const layer = typeof item.layer === 'string' ? item.layer.trim().toLowerCase() : '';
  if (layer && Object.prototype.hasOwnProperty.call(LAYER_TO_ZONE, layer)) return 'layer';
  return 'default';
}

/**
 * SPACE, not mass — the proportions of the bag's BODY, for the 2D figure.
 *
 * These are ILLUSTRATIVE and declared here so exactly one place owns them. They
 * are the fraction of the body each band occupies, and they say nothing about
 * weight: the figure's core band is 28% of the SPACE while the core check is
 * about 52% of the MASS. Those are different quantities and the earlier draft
 * never said so, so a reader reasonably assumed one number governed both.
 */
export const PACK_BANDS = Object.freeze([
  Object.freeze({ zone: 'crown', fraction: 0.30 }),
  Object.freeze({ zone: 'core', fraction: 0.44 }),
  Object.freeze({ zone: 'base', fraction: 0.26 })
]);

/**
 * MASS thresholds for the checks, and the guidance behind each.
 *
 * These are community rules of thumb, stated as RANGES with a source and not as
 * measurements of the user's pack — the app measures nothing about anyone's
 * torso, so a threshold here is a prompt to think, not a verdict about fitness.
 * `min`/`max` are percentages of the total load in the bag.
 */
export const PACK_GUIDANCE = Object.freeze({
  // Densest items against the spine, but not so much that the pack is a brick.
  core: Object.freeze({ min: 25, max: 60, why: 'the zone against your spine takes the dense load' }),
  // A heavy crown tips the pack backwards.
  crown: Object.freeze({ max: 25, why: 'a heavy crown pulls you backwards' }),
  // Too little low and the pack rests on its middle instead of its base.
  base: Object.freeze({ min: 20, why: 'a light base leaves the pack resting on the core' }),
  // Weight at the pack's edge sways.
  side: Object.freeze({ maxKg: 700, why: 'weight at the pack\u2019s edge sways' }),
  // Over the pack's own stated comfort load.
  comfort: Object.freeze({ maxPct: 100, why: 'above the pack\u2019s comfort load' })
});

/**
 * The three zones that live in the bag's BODY, crown at the top. The 2D figure
 * and the 3D view both draw exactly these three bands, from exactly this list,
 * so the two representations cannot describe different bags — which is the
 * failure a hand-written band list in each renderer invites.
 */
export function bodyZoneIds() {
  return PACK_ZONES.filter(z => z.inBody).map(z => z.id);
}

/**
 * The zones that hang OFF the body, in draw order.
 */
export function attachmentZoneIds() {
  return PACK_ZONES.filter(z => !z.inBody).map(z => z.id);
}

/**
 * Total mass per zone, plus the counts, from rows that already carry a zone.
 *
 * Deliberately takes the RESOLVED rows rather than gear items: the caller has
 * to run `assignPackZone` once and every surface then reads the same answer, so
 * the list, the bar and the checks cannot disagree about where a row went.
 *
 * @param {Array<{name:string, weightG:number, zone:string}>} rows
 * @returns {{byZone:Object, totalG:number, count:number, unknownWeight:Array}}
 */
export function summariseZones(rows) {
  const byZone = {};
  PACK_ZONES.forEach(z => { byZone[z.id] = { id: z.id, label: z.label, g: 0, n: 0, rows: [] }; });
  const unknownWeight = [];
  let totalG = 0, count = 0;
  (rows || []).forEach(row => {
    if (!row) return;
    const zone = isPackZone(row.zone) ? row.zone : assignPackZone(row);
    const g = Number(row.weightG);
    const weight = isFinite(g) && g > 0 ? g : 0;
    const bucket = byZone[zone];
    if (bucket) {
      bucket.g += weight;
      bucket.n += 1;
      bucket.rows.push(row);
    }
    totalG += weight;
    count += 1;
    if (!(weight > 0)) unknownWeight.push(row);
  });
  return { byZone, totalG, count, unknownWeight };
}

/** The zones that actually hold something, in stack order. Empty zones are noise. */
export function populatedZones(summary) {
  if (!summary || !summary.byZone) return [];
  return PACK_ZONES.filter(z => summary.byZone[z.id] && summary.byZone[z.id].n > 0).map(z => z.id);
}

export { ZONE_BY_ID as PACK_ZONE_BY_ID };
// ── The bridge for the INLINED includes ──────────────────────────────────────
// `src/components/GearEditDialog.html` is a GAS-style include inlined into a
// CLASSIC <script>, and the build strips an inlined include's import lines
// (`npm run audit:inlined-imports`), so it cannot `import` this module. It
// reaches the vocabulary through this frozen `window.GearPackZones` instead —
// the same pattern as `js/custom-activity.mjs` and `js/card-toggle.mjs`, and
// `index-shell.html` imports the module EXPLICITLY rather than leaving the
// bridge to exist only when some unrelated consumer happened to load it.
//
// Resolved at CALL TIME by the consumer, never captured at include-evaluation
// time: a module script has no defined order against an inlined include, which
// is exactly what `npm run audit:include-order` measures.
if (typeof window !== 'undefined') {
  window.GearPackZones = Object.freeze({
    PACK_ZONES,
    LAYER_TO_ZONE,
    DEFAULT_ZONE,
    isPackZone,
    assignPackZone,
    packZoneIds,
    bodyZoneIds,
    attachmentZoneIds,
    summariseZones,
    populatedZones,
    packZoneSource,
    packZoneIds,
    PACK_BANDS,
    PACK_GUIDANCE,
    PACK_ZONE_BY_ID: ZONE_BY_ID
  });
}
