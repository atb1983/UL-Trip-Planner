/**
 * loader-tips-content.mjs — DEPRECATED (PR-R3.7)
 * ================================================================
 * Canonical source moved to: fixtures/loader-tips-content.mjs
 *
 * This file is retained as a compatibility adapter only.
 * server/server.js now imports from fixtures/loader-tips-content.mjs.
 *
 * Removal condition: all callers use the fixtures/ path.
 * Target removal: PR-R4 cleanup.
 */
export const LOADER_TIPS_CONTENT = {
  // ─── Loading-Screen Tip Pool ────────────────────────────────────────────
  // Pure copy — sampled one-per-tick by updateLoaderTip() in
  // src/controllers/DashboardController.html. Edit / add / remove freely.
  ul_tips: [
    "Smartwater bottles are the gold standard for ultralight hydration.",
    "Cutting your toothbrush handle can save weight and precious pack space.",
    "Trail runners dry much faster than waterproof boots after stream crossings.",
    "Use a buff as a pillowcase, a towel, or extra neck warmth.",
    "Cold soaking food saves the weight of a stove and fuel.",
    "Ziploc freezer bags make excellent, lightweight dry bags.",
    "Fact: The Appalachian Trail is approximately 2,190 miles long.",
    "Fact: At high altitude, water boils at a lower temperature.",
    "Fact: The fastest known time for the PCT is under 52 days.",
    "Keep your rain shell in an outside pocket for instant deployment.",
    "Tape hotspots immediately—don't wait for a blister to form.",
    "Wear your 'static' insulation while setting up camp to trap heat early."
  ],

  // Reserved for future prefix/suffix wiring. updateLoaderTip() as shipped
  // ignores this block — tips render as their raw text.
};
