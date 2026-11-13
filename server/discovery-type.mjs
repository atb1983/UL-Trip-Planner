/**
 * server/discovery-type.mjs — the PROVIDER'S place type → OUR discovery type.
 * ─────────────────────────────────────────────────────────────────────────
 * Both discovery providers answer with a coarse FILTER bucket
 * (`nature` / `historic` / `tourist` / `landmark`) and, in their own payload,
 * a precise statement of what the place IS — an OSM tag set, or an
 * OpenTripMap `kinds` string. The client used to receive only the bucket and
 * mapped it to three display categories, so a campsite and a monument both
 * arrived as "Other" and every Wikipedia fallback row read "landmark"
 * (user report 2026-11-13).
 *
 * This module is the ONE place that reads the precise type and names it in
 * the vocabulary the feed paints. It is deliberately provider-agnostic: the
 * Overpass and OpenTripMap modules each hand it their raw type source, so the
 * two can never disagree about what a "camp_site" or a "peaks" kind is.
 *
 * Values MUST stay in sync with the client's shared category list
 * (`src/panels/_shared-panel.mjs` → `categories`): Peak / Lake / Camp / Trail /
 * Beach / Viewpoint / Landmark / Desert / Location. `Location` is the honest
 * generic bucket for a place nothing classified — it is what `Other` was
 * renamed to (a campsite is not "other", and neither is anything else the
 * scan returned).
 */

/** Every discovery type the feed can paint, specific → generic. */
export const DISCOVERY_TYPES = [
  'Peak', 'Lake', 'Camp', 'Trail', 'Beach', 'Viewpoint', 'Landmark', 'Desert', 'Location'
];

/** Legacy display value → current value (stored feeds already say 'Other'). */
const LEGACY_TYPES = { other: 'Location', general: 'Location', place: 'Location' };

function _norm(value) {
  return String(value == null ? '' : value).trim().toLowerCase().replace(/[\s_-]+/g, ' ');
}

/**
 * A provider value (or an already-mapped type) → one of DISCOVERY_TYPES.
 * Case/space tolerant; legacy 'Other' becomes 'Location'. Returns '' when the
 * value names nothing we know — the caller decides what generic bucket to use.
 */
export function normalizeType(value) {
  const raw = _norm(value);
  if (!raw) return '';
  const legacy = LEGACY_TYPES[raw];
  if (legacy) return legacy;
  for (let i = 0; i < DISCOVERY_TYPES.length; i++) {
    if (DISCOVERY_TYPES[i].toLowerCase() === raw) return DISCOVERY_TYPES[i];
  }
  return '';
}

/**
 * OSM tags → discovery type.
 *
 * Order is most-specific first: a campsite tagged `tourism=camp_site` AND
 * `historic=yes` is a place you sleep, not a monument; a peak with a viewpoint
 * tag is still a peak. Anything the tags do not classify returns ''.
 */
export function typeFromTags(tags) {
  const t = (tags && typeof tags === 'object') ? tags : {};
  const nature = _norm(t.natural);
  const tourism = _norm(t.tourism);
  const highway = _norm(t.highway);
  const waterway = _norm(t.waterway);
  const water = _norm(t.water);
  const place = _norm(t.place);

  if (nature === 'peak' || nature === 'mountain range' || nature === 'hill' || nature === 'ridge') return 'Peak';
  if (nature === 'beach' || _norm(t.leisure) === 'beach resort') return 'Beach';
  if (nature === 'water' || nature === 'bay' || nature === 'spring' || nature === 'wetland' ||
      water === 'lake' || water === 'reservoir' || waterway === 'waterfall' || waterway === 'river' ||
      waterway === 'stream' || waterway === 'canal') return 'Lake';
  if (nature === 'desert' || place === 'desert') return 'Desert';
  if (tourism === 'camp site' || tourism === 'caravan site' || tourism === 'camp pitch' ||
      tourism === 'alpine hut' || tourism === 'wilderness hut' || t.camp_site ||
      _norm(t.amenity) === 'shelter') return 'Camp';
  if (tourism === 'viewpoint' || _norm(t.man_made) === 'observation tower' ||
      nature === 'cave entrance') return 'Viewpoint';
  if (highway === 'path' || highway === 'footway' || highway === 'track' || highway === 'trailhead' ||
      highway === 'bridleway' || highway === 'steps' || _norm(t.route) === 'hiking') return 'Trail';
  if (t.historic || tourism === 'museum' || tourism === 'gallery' || tourism === 'attraction' ||
      tourism === 'artwork' || _norm(t.amenity) === 'place of worship' || t.heritage ||
      _norm(t.man_made) === 'lighthouse' || _norm(t.building) === 'castle' ||
      _norm(t.building) === 'church' || _norm(t.landuse) === 'cemetery') return 'Landmark';
  return '';
}

/**
 * OpenTripMap `kinds` (a comma-separated taxonomy path, e.g.
 * "natural,peaks" or "tourism,view_points") → discovery type.
 *
 * Read from the WHOLE string, not just the head: the leaf carries the specific
 * place ("accomodations,camp_sites"), and the head is often a category we
 * would otherwise collapse to a bucket.
 */
export function typeFromKinds(kinds) {
  const k = _norm(kinds);
  if (!k) return '';
  if (/peak|mountain|volcano/.test(k)) return 'Peak';
  if (/beach/.test(k)) return 'Beach';
  if (/lake|water|waterfall|river|spring|bay|lagoon|reservoir/.test(k)) return 'Lake';
  if (/desert|dune/.test(k)) return 'Desert';
  if (/camp|caravan|shelter/.test(k)) return 'Camp';
  if (/view point|viewpoint|observation/.test(k)) return 'Viewpoint';
  if (/trail|hiking|path|trek/.test(k)) return 'Trail';
  if (/historic|museum|monument|castle|church|architecture|cultural|temple|ruins|fort|palace|tower|bridge|memorial|archaeolog/.test(k)) return 'Landmark';
  return '';
}
