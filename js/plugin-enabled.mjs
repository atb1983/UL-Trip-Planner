// js/plugin-enabled.mjs
// =====================================================================
// The ONE owner of "is plugin P switched on?", for surfaces that BORROW a
// plugin's domain content rather than being that plugin's own surface.
//
// ── Why this module exists ────────────────────────────────────────────────────
//
// Four widget modules each carried a private copy of the same predicate:
// InsightsWidget and InsightsFullWidget each had three of them
// (`isWeatherPluginEnabled()` / `isCelestialPluginEnabled()` /
// `isPitchPluginEnabled()`), and PitchWidget and PitchFullWidget each had a
// fourth (`_isCelestialEnabled()`) — seven copies of one nine-line function,
// byte-identical apart from the plugin id.
//
// Seven copies is not a style problem, it is a correctness one, and this
// session is the proof. The Starlink pass advisory in InsightsWidget shipped
// ungated (docs/celestial-outlook-panel-ux-audit.md §12.10) while its two
// neighbours in the SAME function were gated — because the fourth celestial
// read had been written against the gate in one place and forgotten in
// another. With one owner there is one place to be wrong, and the next surface
// that needs the answer cannot invent a subtly different one.
//
// The tree already contains ~15 further `_pluginEnabled(id)`-shaped copies
// (ScoreFullWidget, JournalWidget, ActiveTripFullWidget, GearPackCore,
// TripDialerWidget, HydrationTrackerFullWidget, …). They are NOT migrated here:
// several are inlined includes that cannot import (see `audit:inlined-imports`),
// and migrating them needs the frozen `window.PluginEnabled` bridge that
// js/custom-activity.mjs uses — deliberately not added here for callers that do
// not exist yet (AGENTS.md §4.6: use the smallest documented bridge rather than
// extending the pattern).
//
// ── What "enabled" means here, and what it does NOT mean ─────────────────────
//
// This module is a DELEGATE, not a rival authority. The authority is
// `window.globalIsPluginEnabled` in src/components/PluginsManager.html: it
// resolves tier, `requires` chains and the isDeveloper fail-closed rule. When it
// is present this module asks it and returns its answer verbatim — that ordering
// is load-bearing and is preserved exactly from the copies:
//
//   1. `globalIsPluginEnabled(id)` if it is a function → return !!answer.
//   2. else read the persisted key `plugin_<id>`:
//        'false' → false        'true' → true        anything else → fall through
//   3. fall through → true.
//
// FAIL-OPEN is deliberate and unchanged: an unset key means "on", so a surface
// that borrows a domain degrades to showing content rather than vanishing. Every
// copy this replaces behaved this way, and changing it here would silently
// change what a user sees on a fresh account.
//
// The `plugin_<id>` fallback is a DEGRADED answer, not an equivalent one — it
// cannot see tier or dependency state. That is precisely why step 1 comes
// first, and why a caller that needs the real answer should use the shared gate
// directly rather than this module.
//
// See docs/plugin-domain-gate.md for the gate that finds surfaces borrowing a
// plugin's domain without asking here.

/**
 * True when `pluginId` is switched on.
 *
 * @param {string} pluginId  a plugin id as declared in fixtures/plugin-surfaces.json5
 * @returns {boolean}
 */
export function isPluginEnabled(pluginId) {
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.globalIsPluginEnabled === 'function') {
        return !!window.globalIsPluginEnabled(pluginId);
      }
      if (window.localStorage) {
        var val = window.localStorage.getItem('plugin_' + pluginId);
        if (val === 'false') return false;
        if (val === 'true') return true;
      }
    }
  } catch (_) {}
  return true;
}