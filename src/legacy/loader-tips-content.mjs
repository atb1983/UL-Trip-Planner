/**
 * loader-tips-content.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 5: GAS-to-Node migration — ESM conversion.
 *
 * LOADER_TIPS_CONTENT — Single source of truth for the loading-screen
 * tip rotation. Pure data, no code. Migration is just `export const`.
 *
 * Originally a top-level classic-script file. Per the discovery-phase
 * dep graph, this file is loaded by zero HTML files (HTMLs don't
 * `<script src>` it — the build script inlines its content), so
 * there's no browser copy to maintain.
 *
 * Backwards compat: server.js mirrors the export onto `context.X` and
 * `globalThis.X`. The export name is `LOADER_TIPS_CONTENT` (matches
 * the original const), so classic scripts reading
 * `LOADER_TIPS_CONTENT.ul_tips` keep working without any change.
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
