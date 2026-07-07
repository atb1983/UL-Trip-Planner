/**
 * LOADER_TIPS_CONTENT — Single source of truth for the loading-screen tip rotation.
 *
 * Architecture mirrors advice-content.js: a top-level .js file at the project root
 * exporting a const literal. Client_MissionSetup.html inlines it via
 *   <script><?!= include('loader-tips-content.js'); ?></script>
 * so the global `LOADER_TIPS_CONTENT` is available to updateLoaderTip() at runtime.
 *
 * ────────────────────────────────────────────────────────────────────────
 * EDITING TIPS
 * ────────────────────────────────────────────────────────────────────────
 *   • Add / remove / reorder tips here. Pure copy, no code review needed.
 *   • DO NOT put literal `<?!=`, `?>`, or `</script>` strings inside this file —
 *     the template renderer will misinterpret `<?!=` and the HTML parser will
 *     terminate the script tag at `</script>`.
 *   • Validate with:  node --check loader-tips-content.js
 *                     node --check Client_MissionSetup.html  (will fail due
 *                     to .html structure, but the embedded JS is what we check)
 *
 * ────────────────────────────────────────────────────────────────────────
 * SCHEMA
 * ────────────────────────────────────────────────────────────────────────
 *
 *   ul_tips: ordered list of tip strings. updateLoaderTip() samples one at random
 *            every 4 seconds during the loading phase.
 *
 * ────────────────────────────────────────────────────────────────────────
 */
const LOADER_TIPS_CONTENT = {
  // ─── Loading-Screen Tip Pool ────────────────────────────────────────────
  // Pure copy — sampled one-per-tick by updateLoaderTip() in
  // Client_MissionSetup.html. Edit / add / remove freely.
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
  // ignores this block \u2014 tips render as their raw text.
};
