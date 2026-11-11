<!--
  src/widgets/ids.mjs
  ─────────────────────────────────────────────────────────────────────
  PR-R3.1 — Canonical widget ID format, storage key contract, and
  versioned migration for td_widget_visibility.

  This is the single source of truth for:
    - The canonical widget ID scheme (slot-* IDs from the catalogue)
    - The storage key (td_widget_visibility) and its shape ({ [slotId]: boolean })
    - Versioned migration from legacy keys/shapes

  Included by src/views/index-shell.html via:
    <?!= include('src/widgets/ids.mjs'); ?>

  Consumers: widget-persistence.mjs, WidgetPanel.mjs, WidgetActionMenu.mjs,
             DashboardView.mjs, DashboardCustomizeMenu.mjs
-->

<script>
  (function () {
    'use strict';

    // ── Canonical storage key ──────────────────────────────────────
    var VIS_KEY = 'td_widget_visibility';
    var VIS_VERSION_KEY = 'td_widget_visibility_version';
    var CURRENT_VERSION = 4;

    // The RETIRED plugin whose preference is carried over by the v2 → v3
    // migration below (see its comment for why it lands here and not on the
    // surviving plugin's switch).
    var RETIRED_TIPS_PLUGIN_KEY = 'plugin_tips';

    // ── Canonical widget IDs (from widget-catalogue.mjs + the live
    //    dashboard slot list DW_ALL_SLOTS in DashboardView.mjs) ──────
    // These are the only valid keys for td_widget_visibility.
    // Kept in sync with DW_ALL_SLOTS (display-priority order) so
    // WidgetPersistence.save() never silently drops a real slot that
    // the dashboard grid mounts. New widgets must be added to the
    // catalogue AND this list AND DW_ALL_SLOTS.
    var CANONICAL_IDS = [
      'slot-forecast', 'slot-saved-routes', 'slot-skyline',
      'slot-stats', 'slot-inspiration',
      'slot-trip-dialer', 'slot-notes',
      'slot-tips', 'slot-history',
      'slot-lunar-phase', 'slot-gear-closet',
      'slot-hydration',
      'slot-support', 'slot-sponsor', 'slot-achievements', 'slot-map',
      'slot-celestial-outlook',
      // ── Active Trip grid slots (`slot-*-at`) ─────────────────────
      // The AT canvas mounts these in AT_STEP_FOCUS_SLOTS / AT_STEP_SECONDARY_SLOTS
      // (ActiveTripView.mjs). They are canonical so the gallery's per-surface
      // toggles persist through WidgetPersistence. An absent key normally means
      // "follow the AT step layout" (the template default), and only an explicit
      // user toggle (true/false) overrides it — EXCEPT a catalogue widget marked
      // hideDefault (slot-insights-at), which seeds false so the card starts
      // hidden. Kept in sync with atAllMovableSlots().
      'slot-gearpack-at', 'slot-weather-at', 'slot-weather-timeline-at',
      'slot-insights-at', 'slot-score-at', 'slot-hydration-at', 'slot-trip-route-at',
      'slot-pitch-at', 'slot-timer-at', 'slot-map-at', 'slot-elevation-at', 'slot-achievements-at',
      'slot-water-radar-at', 'slot-debrief-at', 'slot-lunar-at', 'slot-celestial-at',
      'slot-mission-tips-at', 'slot-trip-dialer-at', 'slot-summary-at', 'slot-notes-at',
      'slot-briefing-notes-at',
    ];

    /** Check if an ID is a known canonical widget slot. */
    function isCanonicalId(id) {
      return CANONICAL_IDS.indexOf(id) >= 0;
    }

    // ── Versioned migration ────────────────────────────────────────

    /**
     * Load widget visibility with version-aware migration.
     * Always returns a clean { [slotId]: boolean } object keyed by
     * canonical IDs. Unknown/legacy keys are dropped.
     *
     * Migration history:
     *   v0 → v1: no structural change; adds version marker.
     *   v1 → v2: Trip Dialer rename — `slot-trip-prep-at` persisted under
     *            the old id is remapped to `slot-trip-dialer-at` so a
     *            user's explicit show/hide toggle survives the rename.
     *   v2 → v3: the `tips` plugin was retired into `travelHelper`
     *            (2026-10-18). A user who had switched the dashboard tips
     *            carousel off at the PLUGIN level (`plugin_tips: 'false'`) keeps
     *            it off: the preference becomes `slot-tips: false`, which is
     *            what owns per-widget visibility now. It is deliberately NOT
     *            copied onto `plugin_travelHelper`, because that plugin's other
     *            surface is the emergency advice sheet — a carousel preference
     *            must never delete the safety panel (the defect the 2026-10
     *            plugin split was created to fix). The stale `plugin_tips` key
     *            is removed so it cannot read as plugin state.
     *   v3 → v4: the finished trip's Trip Summary card left the journal plugin and
     *            became a CORE system widget, so its slot was renamed
     *            `slot-journal-at` → `slot-summary-at`. The persisted toggle is
     *            the user's answer about the CARD, so it is carried onto the new
     *            id before the canonical filter drops the old one — dropping it
     *            instead would restore the default and silently re-show a card
     *            the user hid.
     */
    function loadWidgetVisibility() {
      var state = {};
      var migrated = false;
      try {
        var parsed = null;
        var raw = localStorage.getItem(VIS_KEY);
        if (raw) {
          var asJson = JSON.parse(raw);
          if (asJson && typeof asJson === 'object') parsed = asJson;
        }
        // The migrations run on a MISSING visibility key too: the preference
        // they carry can be the only thing the user ever set (a plugin-level
        // switch writes `plugin_<id>`, never this key), so gating them behind
        // `if (raw)` silently dropped exactly the case they exist for.
        var src = parsed || {};
        // v1 → v2 remap: the Trip Dialer widget slot was renamed from
        // slot-trip-prep-at → slot-trip-dialer-at. Carry the user's
        // persisted toggle over before the canonical-ID filter drops
        // the legacy key.
        if ('slot-trip-prep-at' in src && !('slot-trip-dialer-at' in src)) {
          src['slot-trip-dialer-at'] = src['slot-trip-prep-at'];
        }
        delete src['slot-trip-prep-at'];
        // v3 → v4 remap: the Trip Summary card became core (it used to be the
        // journal plugin's AT slot). Same rule as the Trip Dialer rename: the
        // user's explicit toggle moves with the id rather than being lost to the
        // canonical-ID filter below.
        if ('slot-journal-at' in src && !('slot-summary-at' in src)) {
          src['slot-summary-at'] = src['slot-journal-at'];
          migrated = true;
        }
        delete src['slot-journal-at'];
        // v2 → v3: a retired-plugin preference becomes the widget's own
        // visibility. An explicit `slot-tips` entry (the user toggled the
        // card itself) always wins — that is a newer, more specific answer
        // than the plugin switch it never had to agree with.
        try {
          if (localStorage.getItem(RETIRED_TIPS_PLUGIN_KEY) === 'false' && !('slot-tips' in src)) {
            src['slot-tips'] = false;
            migrated = true;
          }
          localStorage.removeItem(RETIRED_TIPS_PLUGIN_KEY);
        } catch (_) { /* a blocked localStorage must not break the load */ }
        // Only keep canonical IDs
        for (var i = 0; i < CANONICAL_IDS.length; i++) {
          var id = CANONICAL_IDS[i];
          if (id in src) {
            state[id] = !!src[id];
          }
        }
      } catch (_) { /* malformed — start fresh */ }

      // Fill defaults for any missing canonical IDs
      // (default: visible unless explicitly hidden by catalogue hideDefault).
      // Active Trip slots (`slot-*-at`) are exempt: their visibility is owned
      // by the AT step layout unless the user explicitly persisted a toggle,
      // so an absent AT key is returned as undefined (callers treat it as
      // "follow the template default") — exactly what the AT arrange passes
      // expect today.
      var catalogue = (typeof window !== 'undefined' && window.__WIDGETS_CATALOGUE) ? window.__WIDGETS_CATALOGUE : [];
      for (var j = 0; j < CANONICAL_IDS.length; j++) {
        var cid = CANONICAL_IDS[j];
        if (!(cid in state)) {
          // Look up hideDefault from catalogue
          var widget = null;
          for (var k = 0; k < catalogue.length; k++) {
            if (catalogue[k].id === cid) { widget = catalogue[k]; break; }
          }
          if (cid.indexOf('-at') !== -1) {
            // AT slots follow the step layout unless the catalogue marks the
            // widget hidden by default. Only that explicit default is seeded
            // (slot-insights-at); every other absent AT key stays undefined so
            // the layout keeps owning it. The seed is not persisted until the
            // user toggles the switch, so Customize can still show it.
            if (widget && widget.hideDefault) state[cid] = false;
            continue;
          }
          state[cid] = widget ? !widget.hideDefault : true;
        }
      }

      // Remove legacy td_widget_placement key if present (no longer supported).
      try { localStorage.removeItem('td_widget_placement'); } catch (_) {}

      // Write version marker only when it differs (avoids redundant write).
      try {
        var currentVersion = localStorage.getItem(VIS_VERSION_KEY);
        if (currentVersion !== String(CURRENT_VERSION)) {
          localStorage.setItem(VIS_VERSION_KEY, String(CURRENT_VERSION));
        }
      } catch (_) {}

      // Migration convergence: if a legacy key was remapped (v1 → v2) or a
      // retired-plugin preference was carried over (v2 → v3), persist the
      // canonical-only state once so storage converges immediately instead of
      // on the next save().
      try {
        var rawAgain = localStorage.getItem(VIS_KEY);
        if (migrated || (rawAgain && (rawAgain.indexOf('slot-trip-prep-at') !== -1
          || rawAgain.indexOf('slot-journal-at') !== -1))) {
          var clean = {};
          for (var m = 0; m < CANONICAL_IDS.length; m++) {
            var cid2 = CANONICAL_IDS[m];
            if (cid2 in state) clean[cid2] = state[cid2];
          }
          localStorage.setItem(VIS_KEY, JSON.stringify(clean));
        }
      } catch (_) { /* best-effort — next save() converges */ }

      return state;
    }

    function _syncServerPref(payload) {
      if (typeof fetch === 'function') {
        try {
          fetch('/api/auth/preferences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ preferences: payload })
          }).catch(function () { /* best-effort */ });
        } catch (_) {}
      }
    }

    /**
     * Save widget visibility. Only canonical IDs are persisted.
     * Unknown keys in the input are silently dropped.
     */
    function saveWidgetVisibility(state) {
      var clean = {};
      for (var i = 0; i < CANONICAL_IDS.length; i++) {
        var id = CANONICAL_IDS[i];
        if (id in state) {
          clean[id] = !!state[id];
        }
      }
      try { localStorage.setItem(VIS_KEY, JSON.stringify(clean)); } catch (_) {}
      _syncServerPref({ td_widget_visibility: clean });
    }

    /** Toggle a single widget on/off and persist. */
    function toggleWidgetVisibility(widgetId) {
      if (!isCanonicalId(widgetId)) return;
      var state = loadWidgetVisibility();
      state[widgetId] = !state[widgetId];
      saveWidgetVisibility(state);
    }

    /** Get the visibility of a single widget. */
    function getWidgetVisibility(widgetId) {
      var state = loadWidgetVisibility();
      return !!state[widgetId];
    }

    // ── Custom display order (dashboard widget sorting) ─────────────
    // New canonical key (PR: Customize dashboard → sort widgets):
    // `td_widget_order` is an ordered array of canonical slot IDs
    // representing the user's custom dashboard display order. An absent
    // (or empty) key means "use the default catalogue priority order".
    //
    // Deliberately DISTINCT from the legacy backup-only
    // `td_widget_placement` key (which is not a supported contract):
    // order is user-persisted through the canonical adapter only, and
    // consumers must route through WidgetPersistence.loadOrder/
    // saveOrder — never read `td_widget_order` directly.
    //
    // Consumers: DashboardView.mjs (globalArrangeDashboardWidgets applies
    // the order to both grids) + DashboardCustomizeMenu.mjs (writes it on
    // drag / Alt+Arrow reorder).
    //
    // Lifecycle: new key (no legacy migration needed — pre-production).
    // Removal: drop the key + the two consumers above; arrange falls back
    // to the catalogue/DW_ALL_SLOTS priority order automatically.
    var ORDER_KEY = 'td_widget_order';

    /**
     * Load the custom widget display order. Returns an ordered array of
     * canonical slot IDs (unknown/legacy IDs and duplicates dropped), or
     * null when no custom order has been persisted.
     */
    function loadWidgetOrder() {
      try {
        var raw = localStorage.getItem(ORDER_KEY);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return null;
        var out = [];
        for (var i = 0; i < parsed.length; i++) {
          var id = parsed[i];
          if (CANONICAL_IDS.indexOf(id) >= 0 && cleanOrder(out, id)) out.push(id);
        }
        return out.length ? out : null;
      } catch (_) { return null; }
    }

    function cleanOrder(arr, id) {
      return arr.indexOf(id) === -1;
    }

    /** Persist a custom widget display order (canonical IDs only). */
    function saveWidgetOrder(order) {
      var clean = [];
      if (Array.isArray(order)) {
        for (var i = 0; i < order.length; i++) {
          var id = order[i];
          if (CANONICAL_IDS.indexOf(id) >= 0 && clean.indexOf(id) === -1) clean.push(id);
        }
      }
      try { localStorage.setItem(ORDER_KEY, JSON.stringify(clean)); } catch (_) {}
      _syncServerPref({ td_widget_order: clean });
    }

    // ── Expose to window ──────────────────────────────────────────

    window.WidgetIds = {
      VIS_KEY: VIS_KEY,
      VIS_VERSION_KEY: VIS_VERSION_KEY,
      CURRENT_VERSION: CURRENT_VERSION,
      CANONICAL_IDS: CANONICAL_IDS,
      ORDER_KEY: ORDER_KEY,
      isCanonicalId: isCanonicalId,
      load: loadWidgetVisibility,
      save: saveWidgetVisibility,
      toggle: toggleWidgetVisibility,
      get: getWidgetVisibility,
      loadOrder: loadWidgetOrder,
      saveOrder: saveWidgetOrder,
    };

    // Expose as the canonical adapter reference.
    // This is the API surface that all consumers should use instead of
    // direct localStorage reads/writes to td_widget_visibility (and the
    // dashboard order key td_widget_order).
    window.WidgetPersistence = {
      load: loadWidgetVisibility,
      save: saveWidgetVisibility,
      toggle: toggleWidgetVisibility,
      get: getWidgetVisibility,
      loadOrder: loadWidgetOrder,
      saveOrder: saveWidgetOrder,
      key: VIS_KEY,
      orderKey: ORDER_KEY,
      version: CURRENT_VERSION,
    };

  })();
</script>
