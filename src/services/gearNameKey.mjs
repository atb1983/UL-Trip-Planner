/**
 * gearNameKey.mjs — the ONE normalizer for gear names.
 *
 * WHY (audit D8, PR-SEP-1 — "three private implementations decide whether you
 * already own a name", severity medium / C4 "one judgement, several owners"):
 *
 *   - `_normItemName`  (GearClosetPanel) → lowercase, runs of non-alphanumerics
 *                        collapsed to a single space: "Sea to Summit" becomes
 *                        "sea to summit".
 *   - `_stemItemName`  (GearClosetPanel) → the above, minus version/model tokens.
 *   - `_normGearName`  (GearPackCore)     → lowercase, ALL non-alphanumerics
 *                        removed: "Sea to Summit" becomes "seatosummit".
 *
 * They disagree on any name containing a separator, so the closet and the pack
 * could return OPPOSITE answers to "do I already own this?" — which is how
 * PR-GP-7's guard could not be reused by the closet, and why the blocker behind
 * it (a create or rename overwriting an existing item) had no guard at all.
 *
 * THE RULE IS THE PACK'S, and it is not a preference: `td_gear_checklist` is
 * keyed by the name an item was packed under, and `GearPackCore` compares those
 * stored keys through this normalization. Changing THAT output would re-key
 * every user's packed state, so it is frozen — the other two must move to it,
 * not the other way round. It is also the stricter rule: stripping all
 * separators is strictly more permissive at matching, so it can only ever find
 * MORE duplicates, never fewer. The failure that matters (a silent overwrite)
 * lives on the "not found" side.
 *
 * The closet's use of the old, weaker rule was the duplicate-clustering key in
 * `_recoDuplicates` — not display, not sort, not storage — so aligning it costs
 * nothing and fixes the split. "Sea-to-Summit" now clusters with "Sea to
 * Summit" instead of sitting beside it as a distinct item.
 */
'use strict';

/**
 * The canonical key for "is this the same gear?". Lowercase, every
 * non-alphanumeric removed. Byte-identical to the previous
 * `GearPackCore._normGearName`, which is load-bearing for stored keys.
 */
export function normGearName(n) {
  return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * The same key with generation/model noise removed, so "Rain Shell V2" and
 * "Rain Shell" can be compared as one item. Built on `normGearName` so the two
 * can never drift apart the way the private copies did — the version tokens are
 * split on the separator that `normGearName` removed, so this re-inserts one
 * deliberately rather than relying on a different normalizer's output.
 * Always answers a NON-EMPTY key: a name that is entirely noise falls back to
 * the plain key rather than collapsing to '' and matching everything.
 */
export function stemGearName(n) {
  var parts = String(n || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (t) {
    return t && !/^(v\d|mk\d|\d+(\.\d+)?)$/.test(t);
  });
  if (!parts.length) return normGearName(n);
  return parts.join('');
}

/** TRUE when two names denote the same item under either key. */
export function isSameGearName(a, b) {
  var ka = normGearName(a);
  var kb = normGearName(b);
  if (!ka || !kb) return false;
  return ka === kb || stemGearName(a) === stemGearName(b);
}

// The sanctioned `window` bridge. `GearClosetPanel.mjs` is a CLASSIC IIFE whose
// header forbids `import`, so it reaches this the way it reaches GearKit and
// GearTaxonomy. Recorded in scripts/window-namespace-repo-baseline.json.
try {
  if (typeof window !== 'undefined') {
    window.GearNameKey = { normGearName: normGearName, stemGearName: stemGearName, isSameGearName: isSameGearName };
  }
} catch (_) { /* noop */ }

export default { normGearName, stemGearName, isSameGearName };
