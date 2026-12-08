/**
 * local-path-cache.mjs — what we ALREADY have, decided before asking again.
 * =======================================================================
 *
 * The local-paths overlay caches one answer per view, keyed by zoom and a
 * rounded bbox (`z,south,west,north,east`). That key is exact, so panning by a
 * few metres — or reopening the panel on the same place — missed the cache and
 * asked Overpass, and then the OSM API, all over again. Six view changes in a
 * row is enough for api.openstreetmap.org to answer 429 for every tile of the
 * next one, including the tiles the join needs (user report 2026-12-08:
 * "the local path seems to work but only once or twice").
 *
 * Two questions live here, both pure:
 *   1. does an answer we already hold CONTAIN the box we are about to ask for?
 *   2. after a refusal, how long should we stop asking?
 *
 * They are pure so the policy is measured without a map, a network or a
 * database (js/local-path-cache.tests.js).
 */

/**
 * Slack on containment, in degrees. Cache keys round the bbox to 0.005° (see
 * `_localPathsBboxKey`), so a cached box can sit half a step inside the live
 * one purely from rounding; without slack a re-open of the same view would miss
 * its own answer.
 */
export const VIEW_KEY_TOLERANCE_DEG = 0.0055;

/** How long to stop asking after a refusal (429 / "too many requests"). */
export const BACKOFF_RATE_LIMIT_MS = 2 * 60 * 1000;
/** How long to stop asking after any other failure (502, network, bad answer). */
export const BACKOFF_FAILURE_MS = 60 * 1000;
/** Ceilings, so a long outage cannot park the overlay for an hour. */
export const BACKOFF_RATE_LIMIT_MAX_MS = 10 * 60 * 1000;
export const BACKOFF_FAILURE_MAX_MS = 5 * 60 * 1000;

/**
 * Parse a cache key back into the box it describes.
 * Returns `{ zoom, south, west, north, east }`, or null for anything that is
 * not one of ours — including the join's own `join:…` keys, which describe a
 * corridor and carry no zoom.
 */
export function parseViewKey(key) {
  const parts = String(key == null ? '' : key).split(',');
  if (parts.length !== 5) return null;
  const zoom = Number(parts[0]);
  const south = Number(parts[1]);
  const west = Number(parts[2]);
  const north = Number(parts[3]);
  const east = Number(parts[4]);
  if (![zoom, south, west, north, east].every(Number.isFinite)) return null;
  if (!(south < north) || !(west < east)) return null;
  return { zoom, south, west, north, east };
}

function _area(box) {
  return Math.max(0, box.north - box.south) * Math.max(0, box.east - box.west);
}

/**
 * Does `entry` (a cached/stored `{ key, elements }`) already answer for `box`?
 *
 * `box` is `{ south, west, north, east, zoom }`. A coarser answer is refused:
 * it would paint less detail than the view is about to show (it is still fine
 * for a join, which is why the snap reads the raw geometry instead).
 */
export function viewCovers(entry, box, opts) {
  const o = opts || {};
  const tol = Number.isFinite(o.tolerance) ? o.tolerance : VIEW_KEY_TOLERANCE_DEG;
  if (!entry || !box) return false;
  const v = parseViewKey(entry.key);
  if (!v) return false;
  if (Number.isFinite(box.zoom) && v.zoom < box.zoom) return false;
  const s = Number(box.south);
  const w = Number(box.west);
  const n = Number(box.north);
  const e = Number(box.east);
  if (![s, w, n, e].every(Number.isFinite)) return false;
  return v.south <= s + tol && v.west <= w + tol && v.north >= n - tol && v.east >= e - tol;
}

/**
 * The TIGHTEST entry that covers `box`, or null.
 *
 * Tightest, not newest: two answers can cover the same view (a wide one fetched
 * at z13 and a close one at z15) and the smaller box is the more detailed
 * download for this view.
 */
export function findCoveringView(entries, box, opts) {
  const list = Array.isArray(entries) ? entries : [];
  let best = null;
  for (const entry of list) {
    if (!viewCovers(entry, box, opts)) continue;
    if (!best) { best = entry; continue; }
    const bestView = parseViewKey(best.key);
    const thisView = parseViewKey(entry.key);
    if (thisView && bestView && _area(thisView) < _area(bestView)) best = entry;
  }
  return best;
}

/**
 * How long to stop asking, given why the last attempt failed and how many
 * attempts have failed in a row. Zero means "go ahead".
 *
 * A 429 is the one that matters: the OSM API is a volunteer service that will
 * keep refusing an address that keeps asking, so each consecutive refusal backs
 * off twice as far, up to ten minutes. Any other failure cools down far more
 * briefly, because it is usually one busy mirror rather than this device.
 */
export function backoffMs(reason, failures) {
  const n = Math.max(1, Math.floor(Number(failures) || 1));
  const text = String(reason == null ? '' : reason);
  const rateLimited = /429|too many requests|rate.?limit/i.test(text);
  const base = rateLimited ? BACKOFF_RATE_LIMIT_MS : BACKOFF_FAILURE_MS;
  const cap = rateLimited ? BACKOFF_RATE_LIMIT_MAX_MS : BACKOFF_FAILURE_MAX_MS;
  return Math.min(cap, base * Math.pow(2, n - 1));
}
