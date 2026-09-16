/**
 * savedLocationView.js — P7.3 PR-N (re-extraction)
 * =================================================
 *
 * Pure copy-paste extraction from DialogSavedLocation.html. Function
 * bodies are identical to the original except for two necessary changes:
 * (1) `const` → `var` (IIFE double-evaluation safety), and
 * (2) `_attrJs(...)` → `_root._attrJs(...)` + `_isWeatherDemo()` →
 * `_root._isWeatherDemo()` (cross-reference into the root object).
 * No other logic changes. Included via DialogSavedLocation.html's own GAS <?!= include() ?>
 * directive so the IIFE inlines into the iframe's script context at
 * template render time.
 *
 * Conventions (per ARCHITECTURE.md §10.1 cardinal rule):
 *   - No DOM access (pure helpers)
 *   - Attaches to window via IIFE (GAS include-pipeline)
 *   - Idempotent: guards prevent re-definition on double-evaluation
 *   - globalThis-compatible (Node.js test runner)
 */

(function () {
  'use strict';

  var _root = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this);

  // ── _attrJs ─────────────────────────────────────────────────────────
  // EXACT copy from DialogSavedLocation.html line 1238.
  // Original: function _attrJs(v) { return JSON.stringify(v).replace(...); }
  // Changed: const→var in the guard check (not in the function body).

  if (typeof _root._attrJs !== 'function') {
    /**
     * Encode a string for safe inclusion inside a double-quoted HTML
     * `onclick="..."` attribute. `JSON.stringify(v)` produces a JS-delimited
     * string with literal `"` characters that would PREMATURELY CLOSE the
     * HTML attribute (e.g. name="Yosemite" → render: onclick="...,"Yosemite")"
     * which truncates the handler into a syntax error — even for safe-looking
     * names. Replacing `"` and pre-existing `&` with HTML entities lets the
     * browser reconstruct the original string verbatim when evaluating the
     * handler as JS. Used by every per-card onclick attribute that bakes a
     * `p.name` (or item.name) into the markup.
     *
     * Pure: no side effects, no closure state.
     *
     * @param {*} v - any JSON-serialisable value (string, number, etc.)
     * @returns {string} - JSON string with `"` and `&` HTML-entity-encoded
     */
    _root._attrJs = function (v) {
      return JSON.stringify(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    };
  }

  // ── _renderInAppMapBtn ──────────────────────────────────────────────
  // EXACT copy from DialogSavedLocation.html line 1257.
  // Changed: const safeName → var safeName; const→var in guard.

  if (typeof _root._renderInAppMapBtn !== 'function') {
    /**
     * Build the HTML for the per-card "View in app map" button. Hoisted
     * out of `globalRender` / `globalShowDiscoveryPicker` so the static
     * template string isn't reconstructed on every card (200+ cards would
     * otherwise build the identical onclick handler prefix 200 times per
     * render). Pure: no side effects, no closure state.
     *
     * @param {number} lat
     * @param {number} lon
     * @param {string} name - encoded with _attrJs() so it's safe inside a
     *   double-quoted HTML onclick attribute. Plain JSON.stringify would
     *   have emitted a bare "Yosemite" that closes the attribute boundary.
     * @param {boolean} isProUser - when false, returns '' (button hidden)
     * @returns {string} the button HTML, or '' if the user isn't Pro
     */
    _root._renderInAppMapBtn = function (lat, lon, name, isProUser) {
      if (!isProUser) return '';
      var safeName = _root._attrJs(name);
      // Close the saved dialog first so the map modal — which lives on
      // its own #map-view-modal overlay — isn't masked by the dialog's
      // overlay chrome. Mirrors the `globalOpen()` flow below and
      // the PluginsPresenter chip-to-preferences handler. The map modal
      // stays open because it lives on a separate overlay z-stacked
      // above the saved dialog's overlay.
      // Close-then-open with a 60ms deferral so the saved-dialog
      // fade-out CSS transition starts before the map modal mounts
      // on its own #map-view-modal overlay. Mirrors the proven
      // src/presenters/PluginsPresenter.js:116 pattern (close; setTimeout(open, 60)) —
      // a synchronous close+open would land the map on top of a
      // dialog overlay that's still mid-fade for one frame.
      return `<div class="btn-icon" onclick="event.stopPropagation(); window.parent.MapService.open('${lat}', '${lon}', ${safeName}); if (window.parent && typeof window.parent.closeTopmostModal === 'function') window.parent.closeTopmostModal();" title="View in app map (Pro)">\ud83d\uddfa\uFE0F\ud83d\uddfa\uFE0F</div>`;
    };
  }

  // ── _isWeatherDemo ──────────────────────────────────────────────────
  // EXACT copy from DialogSavedLocation.html line 1314.
  // Changed: const PKA → var PKA.

  if (typeof _root._isWeatherDemo !== 'function') {
    /**
     * Single source of truth for "is the weather plugin in demo mode
     * because the user has no validated OpenWeather key?". Currently
     * only the FAVOURITE LOCATIONS banner consults it; the existing
     * `src/components/TripCommonCard.html._renderDemoBadgeIfWeatherDemo`
     * chip duplicates the same try/catch+computeStatus+`.demo`
     * sequence inline. That call site can be migrated to use this
     * helper in a follow-up PR (this round only refactors the
     * immediately-touched file). Returns boolean so the gating rule
     * (PluginKeyAvailability exists? computeStatus exists? result
     * has `demo === true`?) is expressed exactly once.
     */
    _root._isWeatherDemo = function () {
      var PKA = window.PluginKeyAvailability;
      if (!PKA || typeof PKA.computeStatus !== 'function') return false;
      try { return PKA.computeStatus('weather')?.demo === true; } catch (_) { return false; }
    };
  }

  // ── _renderFavoritesDemoBanner ──────────────────────────────────────
  // EXACT copy from DialogSavedLocation.html line 1320.
  // Changed: const PKA → var PKA; const pkgHandler → var pkgHandler;
  //          const safeHandler → var safeHandler.

  if (typeof _root._renderFavoritesDemoBanner !== 'function') {
    _root._renderFavoritesDemoBanner = function () {
      if (!_root._isWeatherDemo()) return '';
      // _isWeatherDemo returned TRUE, so PluginKeyAvailability exists
      // and computeStatus is a function — access is safe.
      var PKA = window.PluginKeyAvailability;
      var pkgHandler = (typeof PKA.getBadgeClickHandler === 'function')
        ? PKA.getBadgeClickHandler()
        : "if(window.parent && typeof window.parent.globalOpenPreferencesModal === 'function') window.parent.globalOpenPreferencesModal('apikeys'); if (window.parent && typeof window.parent.closeTopmostModal === 'function') window.parent.closeTopmostModal();";
      // Defense-in-depth escape. `getBadgeClickHandler()` is OUR own
      // code and shouldn't contain `"` or `&`, but if a future change
      // accidentally introduces one, this keeps the HTML onclick
      // attribute boundary intact. Mirrors the `_attrJs()` helper's
      // `&->&amp; "->&quot;` transform without the JSON.stringify wrap
      // (pkgHandler is already a JS expression, not a value).
      var safeHandler = String(pkgHandler || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      return '<div class="fav-demo-banner" data-demo-provider="openweather" style="margin-bottom: 12px; padding: 8px 12px; background: rgba(241, 196, 15, 0.10); border: 1px solid rgba(241, 196, 15, 0.35); border-left: 3px solid #f1c40f; border-radius: 8px; display: flex; align-items: center; justify-content: space-between; gap: 10px; cursor: pointer; font-size: 10px; font-weight: 800; color: #f1c40f; text-transform: uppercase; letter-spacing: 0.6px;" title="API key required for live location discovery \u2014 showing demo data. Click to manage API keys." onclick="' + safeHandler + '"><span>\uD83C\uDFAD DEMO MODE</span><span style="font-size: 10px;">\uD83D\uDD11 ADD API KEY \u2192</span></div>';
    };
  }

})();
