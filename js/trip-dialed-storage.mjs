/**
 * js/trip-dialed-storage.mjs — versioned, app-owned localStorage namespace.
 * ====================================================================
 *
 * PR-R1.7 (private-data cache and storage contract). The codebase writes
 * dozens of flat keys directly into `localStorage` with no namespace, so
 * account/login resets have historically used `localStorage.clear()`,
 * which also erases unrelated APPLICATION preferences (theme, units,
 * widget layout, locale) on the same origin.
 *
 * This adapter introduces a versioned namespace for app-owned keys:
 *
 *     TripDialedStorage.set('td_hist_sort', 'newest')
 *       → localStorage['tripdialed.storage.v1.td_hist_sort'] = '"newest"'
 *
 *   • VERSION-prefixed keys make future format changes a clean one-line
 *     bump (old keys are simply ignored once the version moves).
 *   • get() falls back to the legacy FLAT key when the namespaced key is
 *     absent, so existing users keep their stored preferences while we
 *     migrate call sites incrementally (new code writes through the
 *     adapter; set(..., { migrate: true }) retires the flat key).
 *   • resetOwned() is the app-owned reset: it removes namespaced keys,
 *     the shared API cache (__app_cache), and the USER-OWNED flat keys
 *     in the manifest below — but leaves application preferences intact.
 *     This is what login/logout flows call instead of localStorage.clear().
 *
 * Owner classification (the "owner" half of the R1.7 policy contract):
 *   • USER_OWNED_KEYS / USER_OWNED_PREFIXES — per-user data (gear,
 *     favourites, trips, journal, mission state, location, stats) that a
 *     logout or account reset MUST wipe so user B never sees user A's
 *     data on a shared browser.
 *   • Everything else is treated as an application preference and is
 *     preserved across resets (locale, theme, units, plugin toggles,
 *     dismissed banners, view modes). NOTE: dashboard widget
 *     visibility/order (td_widget_visibility, td_widget_order) are NOT in
 *     that set — they are server-synced per user, so their local copies are
 *     USER-OWNED and wiped at account boundaries (see USER_OWNED_KEYS).
 *
 * Raw API keys: user-supplied provider keys (pref_apikey_*, map routing
 * keys) remain application preferences per the documented §3.4
 * client-provider exception; removing them from localStorage is tracked
 * with the provider-boundary work, not this reset contract.
 *
 * NO `import` statements — GAS include-pipeline gotcha. Exposed as
 * window.TripDialedStorage for classic-script consumers.
 */

(function () {
  'use strict';

  var VERSION = 1;
  var KEY_NAMESPACE = 'tripdialed.storage';
  var PREFIX = KEY_NAMESPACE + '.v' + VERSION + '.';
  var APP_CACHE_KEY = '__app_cache';

  /**
   * Exact flat localStorage keys that hold USER-OWNED data. A logout or
   * account reset removes these (plus USER_OWNED_PREFIXES below).
   * Keep this list in sync with the server-side account-deletion manifest
   * (PR-R1.8) — both enumerate user-owned client/server state.
   */
  var USER_OWNED_KEYS = [
    // gear closet + gear cache
    'td_gear_closet',
    'trip_dialed_master_gear_cache',
    // the closet's outstanding-delete record (the read half of a delete):
    // user-owned by derivation, and NOT safe to carry across an account
    // boundary — a leftover tombstone would filter a name out of the NEXT
    // user's closet at boot, which reads to them as an item that never
    // arrived.
    'td_gear_closet_tombstones',
    // the gear/trip offline mutation queue (the DELIVERY record for a queued
    // edit or delete). Its handlers run against whoever is signed in when it
    // flushes, so a leftover entry is the previous account's intent replayed
    // on the next account's rows — a queued delete removes their same-named
    // item, a queued edit overwrites it.
    'offline_mutations_v1',
    // favourites / saved places / routes
    'td_favourite_places',
    // the favourites panel's outstanding save/delete record — replaying a
    // pending save into the next account pushes the previous user's places
    // into their list, and a pending delete targets an id they may own.
    'td_fav_pending_sync',
    'saved_favorite_places',
    'td_saved_routes',
    // Saved-route delete tombstones (js/saved-routes-sync.mjs): device-side
    // bookkeeping for a delete the server has not confirmed. A leftover
    // tombstone would suppress the NEXT account's route with the same id.
    'td_saved_routes_deleted',
    'td_fav_view_mode',
    'td_fav_sort_order',
    'td_fav_group_by',
    // home / destination / location
    'td_home_location',
    'td_dest_location',
    'dest_location_coords',
    'dest_location_name',
    'user_location_name',
    'user_location_coords',
    'location_history',
    // mission / trip / journal state
    'is_mission_locked',
    'is_mission_completed',
    'mission_deployed_at',
    'mission_just_completed',
    'journal_draft',
    'journal_mode',
    'gear_checklist_state',
    'active_mission_photo_url',
    'last_mission_params',
    'td_active_trip_briefing_expanded',
    'td_shell_designer_draft',
    // user profile / stats / roster / tier / achievements.
    // `td_user_profile` also carries the OPTIONAL hydration-refinement fields
    // (height / age / sex). Absent means "not stated" and the planner keeps its
    // standard resting rate, so a profile without them is a valid profile and
    // no migration is needed — only the reader (``readProfileBody``) and the
    // two edit forms (Profile panel + Crew editor) know about them.
    'td_user_profile',
    'td_user_stats',
    'td_achievements',
    'user_tier',
    // Tips the user has actually been shown: string[] of tip keys. Owned by
    // the tips plugin, borrowed by the dialer `tips_not_started` rule. It was
    // read by that rule and written by nothing, so it was undeclared state
    // that also survived a sign-out (audit D14, PR-SEP-10).
    'td_tips_viewed',
    'crew_explorers_list',
    'crew_partners_list',
    'crew_partner_icon',
    // The user's meal library: their own recipes with kcal/grams, favourites,
    // and what each trip is bringing. One document, owned by
    // src/stores/mealLibraryStore.mjs — a second writer would be a second
    // library disagreeing with the first. Account-scoped: a sign-out must not
    // leave another account's recipes behind.
    'td_meal_library',
    // custom gear-logic rules (per-user) + their derived counters
    'gear_logic_overrides',
    'glm_rules_count',
    'glm_rules_count_ts',
    // last computed trip plan (location/gear/weather detail)
    'lastApiResult',
    // location-derived caches + astro cache
    'td_astro_events_v3',
    // computed sky payload (sun/moon/twilight/golden+blue hour) delivered on
    // the getAstroEventsData RPC; owned by src/services/AstroSkyPayload.mjs.
    // Account-scoped: wipe it at account boundaries with the astro cache above.
    'td_astro_enriched_sky_v1',
    'nearby_discovery_cache',
    'nearby_inspiration_cache',
    'trip_dialed_pastLogs_cache',
    // trip history (localStorage copies of trip_logs — written together
    // with trip_dialed_pastLogs_cache at archive; must be wiped at account
    // boundaries or a fresh signup inherits the previous account km)
    'mission_history_logs',
    'td_trips',
    'td_trip_logs',
    'td_past_trips',
    // the user's FUTURE trips (js/planned-trips.mjs — the calendar's future-trip
    // form). The device copy of a server-owned list: it is the previous account's
    // itinerary, so on a shared browser a fresh signup must not inherit it.
    'td_planned_trips',
    // Garmin Connect activities synced into the calendar (read-only pull,
    // server-fetched via /api/providers/garmin/activities). Account-scoped cache.
    'td_calendar_garmin',
    'td_discovery_places',
    // the discovery feed's own delete record (approx cells the user threw
    // away — see DiscoveryPanel DISMISSED_KEY): a leftover cell would filter
    // a spot out of the NEXT account's first search.
    'td_discovery_dismissed',
    // My Notes list (base plugin) — user data that survives trip changes
    // but must be wiped on logout / account reset.
    'td_notes',
    // Widget collapse/expand layout (user request 2026-08): per-widget
    // mini/expanded state + section-collapse state are LOCAL-ONLY (never
    // server-synced like td_widget_visibility/td_widget_order), so they
    // must be wiped at account boundaries — otherwise a fresh signup in
    // the same browser inherits the prior account expanded widgets.
    'td_widget_state',
    'td_dw_section_collapse',
    'td_at_ov_section_collapse',
    'td_at_side_gear_collapse',
    // The Active Trip right sidebar's own collapse choice (Briefing / Active
    // Trip / Journal / Gear column). LOCAL-ONLY like the two keys above, so it
    // must be wiped with them: the collapsed default is a NEW-READER state, and
    // a leftover 'false' would walk the next account straight into the previous
    // reader's expanded column.
    'td_at_side_collapsed',
    // The Gear Pack edit dialog's breakdown column (GearPackEditModal.mjs):
    // LOCAL-ONLY and per reader like the collapse keys above, so a fresh
    // signup never inherits the previous reader's collapsed breakdown.
    'td_gp_em_side_collapsed',
    // widget catalogue view / sort / group / collapse (LOCAL-ONLY gallery
    // prefs) + dashboard widget visibility/order (server-synced per user,
    // but the local copy must be wiped at account boundaries so a fresh
    // Mongo user with empty server prefs is not overridden by the browser
    // copy of a previous account) — a new signup must see NONE of the prior session
    'td_widget_visibility',
    'td_widget_order',
    'td_widget_view',
    'td_widget_category',
    'td_widget_sort',
    'td_widget_collapsed',
    'td_widget_groupby',
    // Custom activity pack (ActivitiesConfigPanel / CustomActivityPackPanel
    // / Trip Designer): the canonical document (js/custom-activity.mjs) plus the
    // legacy flat pair it migrates off, and the per-activity enable toggles
    // (activity_<label>) — user-defined data that must not cross accounts.
    //
    // The canonical document was MISSING from this list while the legacy pair was
    // in it, so the migration made the user's custom activity the one part of this
    // feature that was no longer account-scoped: on a shared device it outlived a
    // sign-out and was handed to the next account. It is listed for the same reason
    // as the pair beside it — and it is the value actually read after the migration,
    // so it is the one that matters.
    'td_custom_activity',
    'customActivityName',
    'customIntensity',
    // the Trip Designer's last activity choice (owner: js/views/trip-designer/
    // activity.mjs → tdPersistActivitySelection): a preference, not trip state,
    // so a fresh plan can preselect it — which is exactly why an account
    // boundary must not hand the next reader the previous user's activity.
    'td_designer_activity_selection',
    // the Trip Designer's "Last trip" chip source + its dismissal flag (owner:
    // js/views/trip-designer/presets.mjs): the previous user's trip conditions
    // must not become the next account's first suggestion.
    'td_last_trip_conditions',
    'td_last_trip_idea_hidden',
    // the Trip Designer's last-cache signature (owner: js/views/trip-designer/
    // offline.mjs): derived per draft, but a leftover entry from a previous
    // account would accuse the NEXT account's never-cached trip of being stale.
    'td_offline_cache_sig',
    // the user's own resupply plan: which waypoints they tagged as restock
    // points (js/waypoint-checkins.mjs owns the key). It is the input to the
    // resupply plan every surface reads, so leaving it behind would hand the
    // next account the previous user's stops — and, worse, silently key THEIR
    // plan off them on a shared browser.
    'td_resupply_stops',
    // the user's own logged breaks: the pauses they recorded on the trail
    // (js/waypoint-checkins.mjs owns the key, beside the check-ins). A pause
    // carries WHEN the day was spent, so it is the previous user's activity —
    // the next account must start with an empty history.
    'td_trip_breaks',
    // Trip Dialer advisor dismissals (trip-bound + app/dashboard-level). These
    // are per-user decisions, so they must not survive account deletion/reset
    // or follow a different account on a shared browser.
    'td_guide_dismissed_suggestions',
    'td_guide_dashboard_dismissed',
    'td_topbar_default_location_hint_dismissed',
    // transient auth/login flags
    'show_dashboard_on_load',
    'td_signed_in_once',
    'has_seen_welcome_message'
  ];

  /**
   * Prefix patterns for user-owned keys that are generated per-record
   * (e.g. `journal-section-<date>`, `insp_cache_favorites`).
   */
  var USER_OWNED_PREFIXES = [
    'journal-section-',
    'insp_cache_',
    'notif_trip_',
    'notif_day_',
    'activity_' // per-activity enable toggles (activity_<label>)
  ];

  /** Wrap a key in the versioned namespace. */
  function nsKey(key) {
    return PREFIX + key;
  }

  /** Safe JSON parse; returns null when the value is not JSON data. */
  function tryJsonParse(value) {
    if (typeof value !== 'string') return null;
    try {
      return JSON.parse(value);
    } catch (_) {
      return null;
    }
  }

  var TripDialedStorage = {
    VERSION: VERSION,
    KEY_NAMESPACE: KEY_NAMESPACE,

    /**
     * Read a value. Prefers the versioned namespaced key; falls back to
     * the legacy flat key when the namespaced one is absent (incremental
     * migration: existing stored data keeps working until the next write
     * retires the flat key via set(key, value, { migrate: true })).
     * @param {string} key - logical key (no namespace prefix).
     * @param {*} [fallback] - returned when neither key holds a value.
     * @returns {*} parsed value (JSON-decoded) or the raw legacy string.
     */
    get: function (key, fallback) {
      try {
        var namespaced = window.localStorage.getItem(nsKey(key));
        if (namespaced !== null && namespaced !== undefined) {
          var parsed = tryJsonParse(namespaced);
          return parsed !== null ? parsed : namespaced;
        }
        var legacy = window.localStorage.getItem(key);
        if (legacy !== null && legacy !== undefined) {
          var legacyParsed = tryJsonParse(legacy);
          return legacyParsed !== null ? legacyParsed : legacy;
        }
      } catch (_) { /* private mode / quota */ }
      return fallback;
    },

    /**
     * Write a value under the versioned namespace.
     * @param {string} key - logical key.
     * @param {*} value - JSON-serializable value.
     * @param {Object} [opts]
     * @param {boolean} [opts.migrate] - when true, also remove the legacy
     *   flat key after a successful namespaced write (retires it).
     */
    set: function (key, value, opts) {
      try {
        window.localStorage.setItem(nsKey(key), JSON.stringify(value));
        if (opts && opts.migrate === true) {
          window.localStorage.removeItem(key);
        }
      } catch (_) { /* private mode / quota */ }
    },

    /** Remove both the namespaced key and the legacy flat key. */
    remove: function (key) {
      try {
        window.localStorage.removeItem(nsKey(key));
        window.localStorage.removeItem(key);
      } catch (_) { /* private mode / quota */ }
    },

    /** @returns {boolean} whether the namespaced OR legacy key holds a value. */
    has: function (key) {
      try {
        return window.localStorage.getItem(nsKey(key)) !== null ||
               window.localStorage.getItem(key) !== null;
      } catch (_) {
        return false;
      }
    },

    /** @returns {string[]} logical keys currently stored under the namespace. */
    listKeys: function () {
      var keys = [];
      try {
        var len = window.localStorage.length;
        for (var i = 0; i < len; i++) {
          var raw = window.localStorage.key(i);
          if (raw && raw.indexOf(KEY_NAMESPACE + '.') === 0) {
            keys.push(raw.slice(PREFIX.length));
          }
        }
      } catch (_) { /* private mode */ }
      return keys;
    },

    /**
     * Copy a legacy flat key into the namespace and remove the flat key.
     * Used for one-time migration of a known key.
     */
    migrate: function (key) {
      try {
        var legacy = window.localStorage.getItem(key);
        if (legacy === null || legacy === undefined) return;
        window.localStorage.setItem(nsKey(key), legacy);
        window.localStorage.removeItem(key);
      } catch (_) { /* private mode / quota */ }
    },

    /** @returns {boolean} whether a flat key is classified as user-owned. */
    isUserOwnedKey: function (key) {
      if (typeof key !== 'string' || key.length === 0) return false;
      if (key === APP_CACHE_KEY) return true;
      if (USER_OWNED_KEYS.indexOf(key) !== -1) return true;
      for (var i = 0; i < USER_OWNED_PREFIXES.length; i++) {
        if (key.indexOf(USER_OWNED_PREFIXES[i]) === 0) return true;
      }
      return false;
    },

    /**
     * App-owned reset: remove every namespaced key, the shared API cache,
     * and every USER-OWNED flat key (exact + prefix patterns). Application
     * preferences (locale, theme, units, widget layout, plugin toggles,
     * view modes, dismissed banners) are intentionally preserved.
     *
     * This is the replacement for `localStorage.clear()` in the
     * login/logout/account-boundary flows (PR-R1.7).
     */
    resetOwned: function () {
      var removed = [];
      try {
        var keysToRemove = [];
        var len = window.localStorage.length;
        for (var i = 0; i < len; i++) {
          var key = window.localStorage.key(i);
          if (key === null || key === undefined) continue;
          if (key.indexOf(KEY_NAMESPACE + '.') === 0 || this.isUserOwnedKey(key)) {
            keysToRemove.push(key);
          }
        }
        for (var j = 0; j < keysToRemove.length; j++) {
          window.localStorage.removeItem(keysToRemove[j]);
          removed.push(keysToRemove[j]);
        }
      } catch (_) { /* private mode — best effort */ }
      return removed;
    }
  };

  if (typeof window !== 'undefined') {
    window.TripDialedStorage = TripDialedStorage;
  }
})();
