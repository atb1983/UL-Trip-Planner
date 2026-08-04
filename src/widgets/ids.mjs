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
    var CURRENT_VERSION = 1;

    // ── Canonical widget IDs (from widget-catalogue.mjs + the live
    //    dashboard slot list DW_ALL_SLOTS in DashboardView.mjs) ──────
    // These are the only valid keys for td_widget_visibility.
    // Kept in sync with DW_ALL_SLOTS (display-priority order) so
    // WidgetPersistence.save() never silently drops a real slot that
    // the dashboard grid mounts. New widgets must be added to the
    // catalogue AND this list AND DW_ALL_SLOTS.
    var CANONICAL_IDS = [
      'slot-forecast', 'slot-saved-routes', 'slot-skyline',
      'slot-last-adventure', 'slot-stats', 'slot-inspiration',
      'slot-tips', 'slot-history', 'slot-lunar-phase',
      'slot-gear-checklist', 'slot-gear-closet', 'slot-pack-weight',
      'slot-elevation', 'slot-hydration', 'slot-insights',
      'slot-score', 'slot-mission-tips', 'slot-trip-prep',
      'slot-support', 'slot-sponsor', 'slot-achievements', 'slot-map',
      'slot-near-events', 'slot-pitch',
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
     *   Future: w-* → slot-* ID remapping would go here.
     */
    function loadWidgetVisibility() {
      var state = {};
      try {
        var raw = localStorage.getItem(VIS_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            // Only keep canonical IDs
            for (var i = 0; i < CANONICAL_IDS.length; i++) {
              var id = CANONICAL_IDS[i];
              if (id in parsed) {
                state[id] = !!parsed[id];
              }
            }
          }
        }
      } catch (_) { /* malformed — start fresh */ }

      // Fill defaults for any missing canonical IDs
      // (default: visible unless explicitly hidden by catalogue hideDefault)
      var catalogue = (typeof window !== 'undefined' && window.__WIDGETS_CATALOGUE) ? window.__WIDGETS_CATALOGUE : [];
      for (var j = 0; j < CANONICAL_IDS.length; j++) {
        var cid = CANONICAL_IDS[j];
        if (!(cid in state)) {
          // Look up hideDefault from catalogue
          var widget = null;
          for (var k = 0; k < catalogue.length; k++) {
            if (catalogue[k].id === cid) { widget = catalogue[k]; break; }
          }
          state[cid] = widget ? !widget.hideDefault : true;
        }
      }

      // Write version marker
      try { localStorage.setItem(VIS_VERSION_KEY, String(CURRENT_VERSION)); } catch (_) {}

      return state;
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

    // ── Expose to window ──────────────────────────────────────────

    window.WidgetIds = {
      VIS_KEY: VIS_KEY,
      VIS_VERSION_KEY: VIS_VERSION_KEY,
      CURRENT_VERSION: CURRENT_VERSION,
      CANONICAL_IDS: CANONICAL_IDS,
      isCanonicalId: isCanonicalId,
      load: loadWidgetVisibility,
      save: saveWidgetVisibility,
      toggle: toggleWidgetVisibility,
      get: getWidgetVisibility,
    };

    // Expose as the canonical adapter reference.
    // This is the API surface that all consumers should use instead of
    // direct localStorage reads/writes to td_widget_visibility.
    window.WidgetPersistence = {
      load: loadWidgetVisibility,
      save: saveWidgetVisibility,
      toggle: toggleWidgetVisibility,
      get: getWidgetVisibility,
      key: VIS_KEY,
      version: CURRENT_VERSION,
    };

  })();
</script>
