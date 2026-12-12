/**
 * SummaryFullWidget.mjs — Trip Summary panel for the active trip inspector.
 * ==============================================================================
 *
 * Shows a post-trip or in-progress summary with:
 *   - Trip Score (ring + sub-scores)
 *   - Trip Stats (distance, ascent, duration, camps, pace, water)
 *   - Gear Performance (items used/not-used with optimization tips)
 *
 * Data sources:
 *   - Trip draft:   window.atReadTripDraft()
 *   - Gear list:    window.appDataStore.getGearList()
 *   - Score:        window.atComputeWeatherScore(draft)
 *   - Checklist:    GearPackCore._getPackedState() (the td_gear_checklist owner)
 *
 * Mount contract:
 *   window.mountSummaryFull(slotEl, props) → fills slot.innerHTML
 *   window.unmountSummaryFull(slotEl) → clears slot
 */

  'use strict';

// Trip distance in km - ONE resolver for the alias family (js/trip-distance.mjs).
// Was `distance || tripDistance` with a THIRD source (`todayDist`) as its own fallback.
// That third source is part of THIS site's contract rather than part of the alias
// family, so it stays here as the seam's `fallback` argument.
function _sfwTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}


  // The gear checklist AND used-state (which packed items were actually used on
  // the trail) are owned by GearPackCore. This panel's Gear Performance card
  // and its "tag low-utilization" action read the SAME maps the Gear Pack card,
  // the Gear Weight dead-weight list and the Active Trip panel write — so they
  // read them through the one seam instead of private readers that can disagree
  // with them about what you carried. The private `td_gear_checklist` read this
  // replaced had two defects the seam fixes: it did not heal a legacy
  // ARRAY-shaped checklist (a JSON array passes its `typeof === 'object'`
  // guard and every `checklist[name]` then missed), and its raw key lookups
  // reported a ticked item as unpacked whenever the stored key differed from
  // the item's own name. Real ESM: index-shell.html loads this widget in the
  // same import block as GearCategoryFullWidget (which already imports Core).
  import { _getPackedState, _getUsedState, _packedKeySet, _packedKeyHas, _normGearName, _getGearItems, gearRowWeight, gearPackPackedKeySet, gearResolvedWeight, _getGhostPacked, _ghostRow, gearPackPackedExtraRows, gearTagLowUtilization } from '/js/widgets/GearPackCore.mjs';
  // The trip's consumables plan (water, food, electrolytes and the per-member
  // split) comes from the SAME module the planner, the Gear Pack's derived rows
  // and the Active Trip companion read (AGENTS.md §8) — this card does not
  // re-derive it, and the optional height/age/sex + life stage feed straight in.
  import { calculateScenario, tripDraftScenario, tripDayCount, memberStatureLabel, memberEstimateBadge } from '/js/services/HydrationScenario.mjs';
  // The toast body is ONE sentence shared with the Edit Pack modal's
  // dead-weight companion: two callers print it, and a copy would let them
  // drift into saying different things about the same press. The helper takes
  // the lookup functions as arguments (that module has no imports by design),
  // so the words live in one file while each caller keeps its own bridge.
  import { closetTagToastBody } from '/js/widgets/GearPackEditModal.mjs';

  // ── Helpers ──────────────────────────────────────────────────────────────

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Locale-aware copy (EN+ES). Resolves the canonical bridge dict by the
  // active locale with an English fallback, then the caller's fallback.
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var bridged = window.globalT(key);
        if (bridged) return bridged;
      }
      if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
        var entry = window.i18nDict[key];
        var loc = 'en';
        try {
          var stored = window.localStorage && window.localStorage.getItem('td_locale');
          if (stored === 'es') loc = 'es';
        } catch (_) {}
        return entry[loc] || entry.en || fallback;
      }
    } catch (_) {}
    return fallback;
  }

  function _getDraft() {
    try {
      if (typeof window !== 'undefined' && window.atReadTripDraft) {
        return window.atReadTripDraft();
      }
    } catch (_) {}
    return null;
  }

  // Newest archived trip entry (user request: finished-trip summary). After
  // globalFinishMission the live draft key is cleared, so the summary panel
  // reads the entry atArchiveCompletedTrip wrote — the real name/distance/
  // ascent/duration of the JUST-finished trip — instead of showing the
  // generic "Load trip data…" placeholder or demo numbers.
  function _getArchivedTrip() {
    try {
      if (typeof window !== 'undefined' && typeof window.atReadLatestArchivedTrip === 'function') {
        var entry = window.atReadLatestArchivedTrip();
        if (entry && typeof entry === 'object') return entry;
      }
    } catch (_) { /* non-fatal */ }
    return null;
  }

  // Map an archived history entry (atArchiveCompletedTrip shape) onto the
  // draft-like object the stats builder reads. The entry repeats the key
  // trip facts at the top level (title/origin/activity/durationDays/
  // totalList) and carries the plan under missionParams — merge both,
  // top-level fields first.
  function _archivedTripToDraft(entry) {
    if (!entry || typeof entry !== 'object') return null;
    var mp = (entry.missionParams && typeof entry.missionParams === 'object') ? entry.missionParams : {};
    function firstVal(keys) {
      for (var i = 0; i < keys.length; i++) {
        if (entry[keys[i]] != null && entry[keys[i]] !== '') return entry[keys[i]];
      }
      for (var j = 0; j < keys.length; j++) {
        if (mp[keys[j]] != null && mp[keys[j]] !== '') return mp[keys[j]];
      }
      return undefined;
    }
    // Extra finished-trip fields (user request): the summary panel must
    // surface what the trip actually was — name/description/cover photo/
    // tags/destination/pitch/weather/journal — so the archive mapper carries
    // them through alongside the stats the cards already read. Tags are
    // aggregated from the per-day journal when no trip-level list exists.
    var _tags = [];
    if (Array.isArray(entry.tags) && entry.tags.length) _tags = entry.tags;
    else if (Array.isArray(mp.tags) && mp.tags.length) _tags = mp.tags;
    else if (entry.journal && Array.isArray(entry.journal.tripTags) && entry.journal.tripTags.length) _tags = entry.journal.tripTags;
    else if (entry.days && typeof entry.days === 'object') {
      var _seen = {};
      Object.keys(entry.days).forEach(function (dk) {
        var d = entry.days[dk];
        if (d && Array.isArray(d.tags)) {
          d.tags.forEach(function (tg) {
            var key = String(tg);
            if (!_seen[key]) { _seen[key] = true; _tags.push(tg); }
          });
        }
      });
    }
    // Canonical route shape: the designer stores draft.route.waypoints
    // (and draft.routeId); archived entries may repeat it under mp.route /
    // mp.waypoints. Unwrap the nested waypoints array so the waypoint-count
    // chip reflects the real route (user report: the chip stayed empty).
    var _route = null;
    if (mp.route && typeof mp.route === 'object' && !Array.isArray(mp.route) && Array.isArray(mp.route.waypoints)) _route = mp.route.waypoints;
    else if (Array.isArray(mp.route)) _route = mp.route;
    else if (Array.isArray(mp.waypoints)) _route = mp.waypoints;
    else if (Array.isArray(mp.stops)) _route = mp.stops;
    else if (Array.isArray(mp.routePoints)) _route = mp.routePoints;
    return {
      archived: true,
      name: firstVal(['name', 'title']),
      title: firstVal(['title', 'name']),
      origin: firstVal(['origin', 'locationName', 'cityInput']),
      locationName: firstVal(['locationName', 'origin']),
      destination: firstVal(['destination', 'dest']),
      activity: firstVal(['activity']),
      intensity: firstVal(['intensity']),
      startDate: firstVal(['startDate']),
      distance: firstVal(['distance', 'tripDistance', 'distanceKm', 'distanceMiles']),
      ascent: firstVal(['ascent', 'tripAscent', 'elevationGain', 'totalAscent']),
      durationDays: firstVal(['durationDays', 'duration', 'tripDays']),
      totalList: (Array.isArray(entry.totalList) && entry.totalList.length) ? entry.totalList : (Array.isArray(mp.totalList) && mp.totalList.length ? mp.totalList : undefined),
      score: firstVal(['score']),
      // The itemized rows travel with the total (TripRecord reconciles a stale
      // total against them, and the score card prints them).
      deductions: (Array.isArray(entry.deductions) && entry.deductions.length) ? entry.deductions : undefined,
      // NOT `tripDesc`: that field is the record's auto-composed
      // "<activity> · <origin>" line, which the header already states as a
      // chip + name (user report: the hero printed "Custom · Ciudad Real, ES"
      // under a name that said the same thing). A real user description lives
      // in desc/description and still renders.
      desc: firstVal(['desc', 'description']),
      customActivityName: firstVal(['customActivityName']),
      photoUrl: firstVal(['photoUrl', 'coverPhoto', 'photo']),
      tags: _tags.length ? _tags : undefined,
      weather: entry.weather || mp.weather || undefined,
      pitch: entry.pitch || mp.pitch || undefined,
      route: _route,
      journalDays: (entry.days && typeof entry.days === 'object') ? entry.days : (entry.journal && entry.journal.days ? entry.journal.days : undefined),
      quickNotes: (Array.isArray(entry.quickNotes) && entry.quickNotes.length) ? entry.quickNotes : undefined
    };
  }

  // A REAL persisted score (0-100) — the only score shown for a completed
  // trip. The client's atComputeWeatherScore would fall back to the
  // intensity heuristic on a cleared draft, and a finished trip has no live
  // readiness left to measure — that ring is demo data (user report).
  function _validScore(v) {
    return (typeof v === 'number' && isFinite(v) && v > 0 && v <= 100) ? Math.round(v) : null;
  }

  // Canonical plugin gate (mirrors ActiveTripFullWidget._pluginEnabled and
  // the AT arrange pass): the summary panel is mounted inside the briefing
  // side panel, so its plugin-owned cards must follow the same gates — with
  // gearManager off there is no gear to report on (user request), and the
  // Trip Score derives from live weather (atComputeWeatherScore), so it is
  // hidden alongside the weather surface.
  function _pluginEnabled(id) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
        return !!window.globalIsPluginEnabled(id);
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem('plugin_' + id) !== 'false';
      }
    } catch (_) {}
    return true;
  }

  // THE PACK, as normalized-name membership.
  //
  // This used to be `_packedKeySet(_getPackedState())` — the checklist and
  // nothing else — which is a NARROWER question than "what is in this pack".
  // The pack answers that with three statements, and `gearPackPackedKeySet` is
  // the one seam that holds all three: the checklist, the plan's own `packed`
  // flag, and the ghost map (a recommendation packed without a closet twin).
  // Reading only the checklist is what made this card report "No gear items
  // loaded" on a trip whose pack was full — a pack built by the planner or by
  // ghost-packing never writes the checklist, so all three surfaces agreed the
  // pack was empty (user report).
  //
  // The fallback exists only so a Core read that throws still yields the
  // checklist membership rather than nothing.
  function _sfPackedKeys() {
    try {
      var keys = gearPackPackedKeySet();
      if (keys && typeof keys === 'object') return keys;
    } catch (_) {}
    try { return _packedKeySet(_getChecklist()); } catch (_) {}
    return {};
  }

  // The trip's PACK as rows: the packed membership above, resolved to real
  // items so a row carries a category and a weight. Membership goes through
  // `_packedKeyHas` — the normalized lookup — because a raw `checklist[name]`
  // read reports a packed item as unpacked whenever the stored key differs from
  // the item's own name, which is the bug class `audit:gear-storage-ownership`
  // exists to catch. Weights come from `gearResolvedWeight`, the one seam the
  // Gear Pack, the Weight Breakdown and the Active Trip debrief already read,
  // so this card cannot state a different weight for the same item.
  //
  // Ghost-packed placeholders have no closet twin, so they are rebuilt as rows
  // through Core's own `_ghostRow` — the same builder every other surface
  // uses — rather than filtered out. Without this a placeholder the user
  // explicitly packed was invisible here while the Gear Pack showed it.
  function _sfPackedRows() {
    var rows = [];
    try {
      var packedKeys = _sfPackedKeys();
      var seen = {};
      var items = _getGearItems() || [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i] || {};
        var name = it.name || it.item || it._name || '';
        var key = name ? _normGearName(name) : '';
        if (!key || seen[key]) continue;
        if (packedKeys[key] !== true) continue;
        seen[key] = true;
        rows.push(it);
      }
      var ghosts = _getGhostPacked() || {};
      for (var gk in ghosts) {
        if (!Object.prototype.hasOwnProperty.call(ghosts, gk)) continue;
        var gKey = _normGearName(gk);
        if (!gKey || seen[gKey] || packedKeys[gKey] !== true) continue;
        seen[gKey] = true;
        rows.push(_ghostRow(gk, ghosts[gk]));
      }
      // The PACKED rows among the published extras — above all the plan-derived
      // Water Carry / Food Rations / Electrolyte Tabs, which have no ghost to
      // carry them (Pack All deliberately never ghosts them) and so were the
      // one packed family this summary skipped: they rendered in the Gear Pack
      // and were counted by the progress pair, yet their rows and grams were
      // absent here (user report: packed consumables missing from the summary).
      // Ghosts pushed above claim their gap-fill twins first — no double row.
      var extraRows = gearPackPackedExtraRows(rows);
      for (var xi = 0; xi < extraRows.length; xi++) rows.push(extraRows[xi]);
    } catch (_) {}
    return rows;
  }

  // One weight, one seam. `gearResolvedWeight` (typed override → recorded →
  // engine estimate) is what the Gear Pack, the Weight Breakdown and the
  // Active Trip debrief read; the raw `item.weight` this card used is the
  // defect GearPackCore documents at length — a weightless owned row printed
  // 0 g here while the Weight Breakdown printed the engine's estimate.
  function _sfRowWeight(item) {
    try {
      var w = gearResolvedWeight(item);
      return Number(w) > 0 ? Number(w) : 0;
    } catch (_) {
      try { return Number(item && item.weight) || 0; } catch (_) { return 0; }
    }
  }

  function _getGearList() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getGearList === 'function') {
        return window.appDataStore.getGearList();
      }
    } catch (_) {}
    return null;
  }

  // The canonical checklist read — the NARROWEST of the three pack statements,
  // and therefore only the fallback of `_sfPackedKeys`. It is NOT a private
  // `localStorage` access: the key, the array healing and the plan-snapshot
  // precedence all live in GearPackCore now, so this panel cannot fall out of
  // step with the pack that writes the map.
  function _getChecklist() {
    try {
      return _getPackedState() || {};
    } catch (_) {}
    return {};
  }

  // Normalized-name → ORIGINAL value. The two Core key-set seams cannot serve
  // the used-state map: `_packedKeySet` keeps only `true` and
  // `_checklistPresentSet` rewrites every present key to `true`, while in this
  // map `false` is the answer we are looking for ("packed but never used").
  // The NAME normalization still comes from Core's one `_normGearName`, so the
  // two maps cannot disagree about which item a key refers to.
  function _flagMapByName(map) {
    var out = {};
    if (!map) return out;
    for (var k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      var key = _normGearName(k);
      if (key) out[key] = map[k];
    }
    return out;
  }

  // ONE source of truth for "what did this trip score" (`js/trip-record.mjs`).
  // The order is the module's, not this card's: a RECORDED number first (the
  // archive entry's, `missionParams`, or the finish review), and a WEATHER-ONLY
  // derivation only when the record states none — so this ring and Trip
  // Details' Trip Insight cannot show two numbers for one trip.
  function _getScore(draft) {
    try {
      if (typeof window !== 'undefined' && window.TripRecord && typeof window.TripRecord.resolve === 'function') {
        var r = window.TripRecord.resolve(draft, {
          weatherScoreFn: (typeof window.atComputeWeatherScore === 'function') ? window.atComputeWeatherScore : null
        });
        return (r && r.score != null) ? r.score : null;
      }
      if (typeof window !== 'undefined' && window.atComputeWeatherScore) {
        return window.atComputeWeatherScore(draft);
      }
    } catch (_) {}
    return null;
  }

  function _getTripState() {
    try {
      if (typeof window !== 'undefined' && window.atDeriveTripState) {
        return window.atDeriveTripState();
      }
    } catch (_) {}
    return 'pre-deploy';
  }

  // Real trip timeline (user request): the confirm state carries the actual
  // deploy + completion stamps (atStampMissionCompletion in ActiveTripView
  // preserves them across the finish teardown), so the Trip Stats card can
  // show the TRUE elapsed time between starting and finishing.
  function _getConfirmState() {
    try {
      if (typeof window !== 'undefined' && window.atLoadConfirmState) {
        return window.atLoadConfirmState() || {};
      }
    } catch (_) {}
    return {};
  }

  // Real pace, from the trip's OWN check-ins — read through the owner's seam.
  //
  // This used to read storage directly, and got two things wrong at once: the
  // key was `td_waypoint_checkins`, which NOTHING writes (the store is
  // `td_wp_checkins`, owned by WaypointCheckins), and it assumed a bare array
  // while the store's records are route-scoped objects. So the pace row read
  // '--' on every trip that had check-ins, and would have mixed two routes if
  // the key had existed. `loadCheckins` is the owner's own read — it validates,
  // sorts by time and filters to this trip's route bucket — i.e. exactly the
  // call the hero's current-location band and the check-in surface make, so the
  // summary can never disagree with them about where the user has been.
  function _getWaypointCheckins(draft) {
    try {
      var W = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (!W || typeof W.loadCheckins !== 'function' || !window.localStorage) return [];
      var routeKey = 'default';
      try {
        if (window.RouteUiHelpers && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
          routeKey = window.RouteUiHelpers.activeRouteKey(draft || {});
        } else if (draft && draft.routeId) {
          routeKey = draft.routeId;
        }
      } catch (_) { routeKey = (draft && draft.routeId) ? draft.routeId : 'default'; }
      var list = W.loadCheckins(window.localStorage, String(routeKey || 'default'));
      return Array.isArray(list) ? list : [];
    } catch (_) { /* no store / no seam → an honest '--' */ }
    return [];
  }

  // Get weather data for water consumption calculation (requires weather plugin)
  function _getWeatherData() {
    try {
      if (typeof window !== 'undefined' && window.atGetWeatherData) {
        return window.atGetWeatherData();
      }
    } catch (_) {}
    return null;
  }

// Get elevation profile for total descent calculation
  function _getElevationProfile() {
    try {
      if (typeof window !== 'undefined' && window.atGetElevationProfile) {
        return window.atGetElevationProfile();
      }
    } catch (_) {}
    return null;
  }

  // Check if weather plugin is enabled
  function _isWeatherPluginEnabled() {
    return _pluginEnabled('weather');
  }

  function _parseStamp(raw) {
    if (!raw) return null;
    try {
      // Epoch ms OR the legacy en-GB locale string ("DD/MM/YYYY HH:MM" —
      // the retired globalExecuteMissionReady writer). Legacy locale strings
      // must be parsed DAY-FIRST or a US-locale browser reads "06/09/2026"
      // as June 9 and the timeline shows a wildly wrong elapsed (user
      // report: "Started 30d 0h 0m" after a server restart).
      // ActiveTripView's boot heal rewrites legacy stamps to epoch ms; this
      // is the defensive fallback for already-archived trips.
      var s = String(raw).trim();
      if (s === '') return null;
      if (/^\d+$/.test(s)) {
        var n = Number(s);
        if (!isFinite(n)) return null;
        var nd = new Date(n);
        return isNaN(nd.getTime()) ? null : nd;
      }
      var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
      if (m) {
        var d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
        return isNaN(d.getTime()) ? null : d;
      }
      var parsed = new Date(s);
      return isNaN(parsed.getTime()) ? null : parsed;
    } catch (_) { return null; }
  }

  function _fmtStamp(d) {
    if (!d) return '--';
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var hh = d.getHours() < 10 ? '0' + d.getHours() : String(d.getHours());
    var mm = d.getMinutes() < 10 ? '0' + d.getMinutes() : String(d.getMinutes());
    return months[d.getMonth()] + ' ' + d.getDate() + ' \u00b7 ' + hh + ':' + mm;
  }

  function _fmtElapsed(sec) {
    if (!(sec >= 0)) return '--';
    var d = Math.floor(sec / 86400);
    var h = Math.floor((sec % 86400) / 3600);
    var m = Math.floor((sec % 3600) / 60);
    if (d > 0) return d + 'd ' + h + 'h ' + m + 'm';
    if (h > 0) return h + 'h ' + m + 'm';
    return m + 'm';
  }

  // ── Inject CSS ───────────────────────────────────────────────────────────

  var _cssInjected = false;

  function _injectCSS() {
    if (_cssInjected) return;
    _cssInjected = true;
    var css =
      '.sf-panel { font-family:var(--font-sans, "Inter", sans-serif);color:var(--text-primary,#f8fafc);display:flex;flex-direction:column;gap:12px;padding:12px 6px; }' +
      '.sf-card { position:relative;overflow:hidden;background:linear-gradient(165deg, rgba(15, 23, 42, 0.85) 0%, rgba(8, 14, 28, 0.92) 100%);border:1px solid rgba(255, 255, 255, 0.1);border-radius:16px;padding:16px;box-shadow:0 12px 36px rgba(0, 0, 0, 0.4), inset 0 1px 1px rgba(255, 255, 255, 0.08);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);transition:all 0.25s cubic-bezier(0.16, 1, 0.3, 1); }' +
      '.sf-card:hover { border-color:color-mix(in srgb, var(--sf-acc, #06b6d4) 35%, transparent);box-shadow:0 16px 40px rgba(0, 0, 0, 0.5), 0 0 20px color-mix(in srgb, var(--sf-acc, #06b6d4) 12%, transparent); }' +
      '.sf-card::before { content:"";position:absolute;top:0;left:14px;right:14px;height:2px;border-radius:0 0 4px 4px;background:linear-gradient(90deg, var(--sf-acc, #06b6d4) 0%, transparent 100%);opacity:0.8; }' +
      '.sf-head { display:flex;align-items:center;justify-content:space-between;margin-bottom:12px; }' +
      '.sf-head-l { display:flex;align-items:center;gap:8px; }' +
      '.sf-head-icon { font-size:16px; display:inline-flex; align-items:center; justify-content:center; line-height:1; }' +
      '.sf-head-icon svg,.sf-row .k svg,.sf-tip-i svg,.sf-mbr-i svg,.sf-hero-chip svg,.sf-hero-dest svg,.sf-hero-banner-dest svg,.sf-gear-cat-ico svg,.sf-gear-cat-meta svg{width:1em;height:1em;display:inline-block;vertical-align:-0.125em;flex-shrink:0;}' +
      '.sf-head-icon svg{width:16px;height:16px;}' +
      '.sf-row .k{display:inline-flex;align-items:center;gap:6px;}' +
      '.sf-tip-i{display:inline-flex;align-items:center;justify-content:center;}' +
      '.sf-mbr-i{display:inline-flex;align-items:center;justify-content:center;}' +
      '.sf-head-title { font-family:var(--font-display, "Sora", sans-serif);font-weight:800;font-size:10.5px;letter-spacing:0.8px;text-transform:uppercase;color:var(--text-secondary,#94a3b8); }' +
      '.sf-badge { font-size:9px;font-weight:800;padding:2px 8px;border-radius:99px;letter-spacing:0.4px; }' +
      '.sf-badge-green { background:rgba(16,185,129,0.14);color:var(--success,#10b981);border:1px solid rgba(16,185,129,0.3); }' +
      '.sf-badge-amber { background:rgba(245,158,11,0.14);color:var(--warning,#f59e0b);border:1px solid rgba(245,158,11,0.3); }' +
      '.sf-ic { background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);padding:3px 9px;border-radius:99px;font-size:9.5px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s ease;font-family:inherit; }' +
      '.sf-ic:hover { color:var(--text-primary,#f8fafc);border-color:rgba(255,255,255,0.2);background:rgba(255,255,255,0.08); }' +
      '.sf-ic-corr { color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.35); }' +
      '.sf-ic-corr:hover { background:rgba(6,182,212,0.12); }' +
      // Score ring
      '.sf-ring-wrap { display:flex;align-items:center;gap:14px;margin-bottom:8px; }' +
      '.sf-ring { width:64px;height:64px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0;position:relative; }' +
      '.sf-ring-inner { width:48px;height:48px;border-radius:50%;background:rgba(8,14,28,0.88);border:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:center;flex-direction:column; }' +
      '.sf-ring-val { font-family:var(--font-display, "Sora", sans-serif);font-weight:900;font-size:18px;color:var(--text-primary,#f8fafc);line-height:1; }' +
      '.sf-ring-label { font-size:7.5px;color:var(--text-tertiary,#64748b);font-weight:700; }' +
      '.sf-verdict { font-size:13px;font-weight:700;color:var(--text-primary,#f8fafc);margin-bottom:3px; }' +
      '.sf-verdict-sub { font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.45; }' +
      // Sub-scores
      '.sf-subs { }' +
      '.sf-subrow { display:flex;align-items:center;gap:8px;padding:5px 0;font-size:11px; }' +
      '.sf-subrow .si { font-size:12px;flex-shrink:0; }' +
      '.sf-subrow .sl { flex:1;min-width:0;color:var(--text-secondary,#94a3b8);font-weight:600; }' +
      '.sf-subrow .sv { font-family:var(--font-mono, monospace);font-weight:800;font-size:10.5px;flex-shrink:0; }' +
      '.sf-strack { width:64px;height:5px;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden;flex-shrink:0; }' +
      '.sf-sfill { height:100%;border-radius:99px;transition:width 0.5s ease; }' +
      // Divider
      '.sf-divider { height:1px;background:rgba(255,255,255,0.08);margin:10px 0; }' +
      // Base − deductions footer: the arithmetic the recorded rows add up to.
      '.sf-ded-total { display:flex;justify-content:space-between;gap:8px;margin-top:8px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.07);font-size:9.5px;font-weight:700;letter-spacing:0.2px;color:var(--text-secondary,#94a3b8); }' +
      '.sf-ded-total b { color:var(--text-primary,#f8fafc);font-weight:800;font-family:var(--font-mono,monospace); }' +
      // Big number
      '.sf-big { text-align:center;padding:10px 0; }' +
      '.sf-big-num { font-family:var(--font-display, "Sora", sans-serif);font-weight:900;font-size:34px;background:linear-gradient(135deg,var(--success,#10b981),var(--accent,#06b6d4));-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;line-height:1; }' +
      '.sf-big-label { font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:4px;font-weight:600; }' +
      // Stat rows
      '.sf-row { display:flex;align-items:center;justify-content:space-between;padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.04);font-size:11px; }' +
      '.sf-row:last-child { border-bottom:none; }' +
      '.sf-row .k { display:flex;align-items:center;gap:6px;color:var(--text-secondary,#94a3b8);font-weight:500; }' +
      '.sf-row .v { font-family:var(--font-display, "Sora", sans-serif);font-weight:800;color:var(--text-primary,#f8fafc);font-size:11.5px; }' +
      '.sf-badge-blue { background:rgba(59,130,246,0.14);color:var(--accent-blue,#3b82f6);border:1px solid rgba(59,130,246,0.3); }' +
      // Per-member consumables (Water & Food card). A flex row whose NAME cell
      // is the only flexible one, so a long crew name ellipsises instead of
      // pushing the litres off the card at 320px.
      '.sf-mbrs { display:flex;flex-direction:column;gap:2px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.06); }' +
      '.sf-mbr { display:flex;align-items:center;gap:8px;padding:5px 0;min-width:0; }' +
      '.sf-mbr-i { flex:0 0 auto;font-size:13px;line-height:1; }' +
      '.sf-mbr-main { flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px; }' +
      '.sf-mbr-name { font-size:11px;font-weight:750;color:var(--text-primary,#f8fafc);overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }' +
      '.sf-mbr-sub { font-size:9.5px;color:var(--text-tertiary,#64748b);line-height:1.35; }' +
      '.sf-mbr-chip { display:inline-block;margin-left:2px;padding:1px 6px;border-radius:99px;font-size:8.5px;font-weight:800;letter-spacing:0.3px;background:rgba(148,163,184,0.14);color:var(--text-secondary,#94a3b8);border:1px solid rgba(148,163,184,0.24);white-space:nowrap; }' +
      '.sf-mbr-chip--on { background:rgba(6,182,212,0.14);color:#67e8f9;border-color:rgba(6,182,212,0.3); }' +
      '.sf-mbr-val { flex:0 0 auto;font-family:var(--font-display, "Sora", sans-serif);font-weight:800;font-size:11px;color:#bae6fd;white-space:nowrap;font-variant-numeric:tabular-nums; }' +
      '.sf-mbr-note { margin-top:8px;font-size:9px;line-height:1.45;color:var(--text-tertiary,#64748b); }' +
      // Tag
      '.sf-tag { display:inline-flex;align-items:center;gap:3px;padding:2px 7px;border-radius:6px;font-size:8.5px;font-weight:800;letter-spacing:0.3px; }' +
      '.sf-tag-green { background:rgba(16,185,129,0.15);color:var(--success,#10b981);border:1px solid rgba(16,185,129,0.35); }' +
      '.sf-tag-blue { background:rgba(59,130,246,0.15);color:var(--accent-blue,#3b82f6);border:1px solid rgba(59,130,246,0.35); }' +
      '.sf-tag-amber { background:rgba(245,158,11,0.15);color:var(--warning,#f59e0b);border:1px solid rgba(245,158,11,0.35); }' +
      // Gear Performance: category bands + per-row weight. The band is the
      // checklist's grouping made visible, so the card's rows read in the same
      // order as the pack they came from.
      '.sf-gear-cat { display:flex;align-items:center;gap:6px;margin-top:9px;padding-top:7px;border-top:1px solid rgba(255,255,255,0.07);font-size:9px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-tertiary,#64748b); }' +
      '.sf-gear-cat-ico { font-size:11px;line-height:1;flex:none; }' +
      '.sf-gear-cat-name { flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }' +
      '.sf-gear-cat-meta { flex:none;font-family:var(--font-mono,monospace);font-size:8.5px;font-weight:700;color:var(--text-tertiary,#64748b);white-space:nowrap; }' +
      '.sf-wt { font-family:var(--font-mono,monospace);font-size:9.5px;font-weight:700;color:var(--text-tertiary,#64748b);margin-right:6px;white-space:nowrap; }' +
      // Gear categories are DISCLOSURES (user request): the band states count
      // and load, the item rows are one tap away. Nineteen always-open rows
      // each reprinted "✓ Used" and told the same category story over again.
      '.sf-gear-cat-wrap { border-top:1px solid rgba(255,255,255,0.07);margin-top:9px;padding-top:7px; }' +
      '.sf-gear-cat-wrap > summary { list-style:none;cursor:pointer;margin:0;padding:0;border-top:none;min-height:24px; }' +
      '.sf-gear-cat-wrap > summary::-webkit-details-marker { display:none; }' +
      '.sf-gear-cat-wrap > summary::after { content:"▾";font-size:8px;margin-left:4px;opacity:0.7; }' +
      '.sf-gear-cat-wrap[open] > summary::after { content:"▴"; }' +
      '.sf-gear-cat-wrap > summary:hover .sf-gear-cat-name { color:var(--text-secondary,#94a3b8); }' +
      // Tip
      '.sf-tip { margin-top:10px;padding:8px 12px;border-radius:10px;background:rgba(6,182,212,0.08);border:1px solid rgba(6,182,212,0.22);font-size:10.5px;line-height:1.45;display:flex;gap:8px; }' +
      '.sf-tip-i { font-size:13px;flex-shrink:0;margin-top:1px; }' +
      '.sf-tip-t { color:var(--text-secondary,#94a3b8);flex:1;min-width:0; }' +
      // A card footnote — secondary text under a card. The gear footnote used
      // to carry these declarations as an inline style (AGENTS.md §5.1).
      '.sf-note { font-size:10px;line-height:1.45;color:var(--text-tertiary,#64748b);margin-top:6px; }' +
      // Trip header card (user request): the summary panel is the trip's
      // single-pane overview — name, description, cover photo, tags,
      // destination, route/waypoints, weather, pitch, journal count.
      // Trip header (polished): full-bleed photo banner with a bottom scrim
      // so the overlaid trip name/destination stay readable on ANY photo;
      // chips wrap on narrow panels and never clip mid-chip.
      '.sf-hero-card { padding:0; }' +
      '.sf-hero-card .sf-hero-inner { padding:16px; }' +
      '.sf-hero-banner { position:relative; height:132px; overflow:hidden; border-radius:16px 16px 0 0; background:#0f172a; }' +
      '.sf-hero-banner img { width:100%; height:100%; object-fit:cover; display:block; }' +
      '.sf-hero-banner::after { content:""; position:absolute; inset:0; background:linear-gradient(180deg, rgba(2,6,23,0.05) 30%, rgba(2,6,23,0.82) 100%); }' +
      '.sf-hero-banner-text { position:absolute; left:16px; right:16px; bottom:12px; z-index:1; }' +
      '.sf-hero-banner-name { font-family:var(--font-display,"Sora",sans-serif);font-weight:900;font-size:16px;color:#fff;line-height:1.25;text-shadow:0 1px 10px rgba(0,0,0,0.65); }' +
      '.sf-hero-banner-dest { font-size:10.5px;font-weight:700;color:#7dd3fc;letter-spacing:0.3px;margin-top:2px;text-shadow:0 1px 8px rgba(0,0,0,0.7); }' +
      '.sf-hero-name { font-family:var(--font-display,"Sora",sans-serif);font-weight:900;font-size:16px;color:var(--text-primary,#f8fafc);line-height:1.25;margin-bottom:4px; }' +
      '.sf-hero-desc { font-size:11px;line-height:1.55;color:var(--text-secondary,#94a3b8);margin-bottom:8px;max-height:66px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical; }' +
      '.sf-hero-dest { font-size:10.5px;font-weight:700;color:var(--accent,#06b6d4);letter-spacing:0.3px;margin-bottom:8px; }' +
      '.sf-hero-tags { display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px; }' +
      '.sf-hero-tag { font-size:8.5px;font-weight:800;padding:2px 7px;border-radius:6px;background:rgba(99,102,241,0.15);color:#a5b4fc;border:1px solid rgba(99,102,241,0.3);letter-spacing:0.3px; }' +
      '.sf-hero-chips { display:flex;flex-wrap:wrap;gap:6px; }' +
      '.sf-hero-chip { display:inline-flex;align-items:center;gap:4px;font-size:9px;font-weight:700;padding:3px 8px;border-radius:99px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:var(--text-secondary,#94a3b8);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis; }' +
      '.sf-hero-chip b { color:var(--text-primary,#f8fafc);font-weight:800; }';

    var styleEl = document.createElement('style');
    styleEl.textContent = css;
    styleEl.setAttribute('data-sf-css', '');
    document.head.appendChild(styleEl);
  }

  // ── Score helpers ────────────────────────────────────────────────────────

  // The verdict, the sub-line and the colour for a number — and NOTHING else.
  //
  // This used to return six per-category scores as well, all INVENTED from the
  // total (`ded * 0.3` weather, `* 0.15` gear, …), so a heat-only trip showed a
  // Gear deduction that never happened, two different trips landing on the same
  // total got identical breakdowns, and the table contradicted the PDF, which
  // prints the record's real rows on the next page. The real rows live on the
  // archived entry (`entry.deductions`, snapshotted at finish);
  // `_sfRecordDeductions` reads those and the table is hidden when there are
  // none, because an invented split is worse than no split.
  function _scoreVerdict(sc) {
    if (sc == null) return null;
    return {
      verdict: sc >= 80 ? _t('widget.tripStats.verdictWell', 'Well dialed ✓')
        : (sc >= 60 ? _t('widget.tripStats.verdictCaution', 'Some caution needed')
          : _t('widget.tripStats.verdictChallenging', 'Challenging conditions')),
      sub: sc >= 80 ? _t('widget.tripStats.verdictWellSub', 'Strong readiness. No major concerns.')
        : (sc >= 60 ? _t('widget.tripStats.verdictCautionSub', 'Good conditions, but review weather advisories.')
          : _t('widget.tripStats.verdictChallengingSub', 'Difficult conditions — consider adjusting route.')),
      color: sc >= 80 ? 'var(--success,#10b981)' : (sc >= 60 ? 'var(--warning,#f59e0b)' : 'var(--critical,#ef4444)')
    };
  }

  /** THIS TRIP'S RECORDED deduction rows, or null.
   *
   *  `entry.deductions` is the itemized evidence `atComposeArchiveEntry` wrote
   *  while the live scoring state still existed. Nothing is re-derived here, and
   *  a trip whose record states no rows gets no table at all. */
  function _sfRecordDeductions() {
    try {
      var entry = _getArchivedTrip();
      var rows = (entry && Array.isArray(entry.deductions)) ? entry.deductions : null;
      if (!rows || !rows.length) return null;
      var out = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i] || {};
        var val = Number(r.val);
        if (!isFinite(val) || val <= 0) continue;
        out.push({ icon: String(r.icon || '•'), label: String(r.label || ''), val: val });
      }
      return out.length ? out : null;
    } catch (_) { return null; }
  }

  /**
   * The recap keeps the trip header + Trip Stats (user request: "hide this from
   * the trip summary"). The Gear Performance and Trip Score cards are surfaces
   * OF THEIR OWN — the pack has its audit + gear panel, the score has the hero
   * ring and the Score panel — and printing them again in the summary's narrow
   * column said the same thing a second time.
   *
   * They are still BUILD (not deleted): the gear card is the live-sync target
   * of a used-state change, and both builders own their plugin gates, so
   * `hidden` on the card root is the whole visual change — no builder, gate or
   * wiring has to be re-derived if the recap ever wants them back.
   * @param {string} html — a card rendered by one of the builders below
   * @returns {string} the same card, hidden
   */
  function _hideCard(html) {
    return String(html || '').replace('<div class="sf-card"', '<div class="sf-card" hidden');
  }

  function _buildScoreRingHtml(sc, opts) {
    var subs = _scoreVerdict(sc);
    if (!subs) {
      var _sfIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
      return '<div class="sf-card">' +
        '<div class="sf-head"><div class="sf-head-l"><span class="sf-head-icon" aria-hidden="true">' + (_sfIcons.svgTarget || '🎯') + '</span><span class="sf-head-title">' + _t('widget.tripStats.scoreTitle', 'Trip Score') + '</span></div></div>' +
        '<div style="font-size:11px;color:var(--text-tertiary,#64748b);padding:6px 0;">' + _t('widget.tripStats.scoreEmpty', 'Load trip data to see your score.') + '</div>' +
        '</div>';
    }

    // The RECORDED rows, and only when the record has them: `−N` per row, the
    // same numbers the PDF prints and the score widget showed. No category is
    // invented, and no denominator (a row is a deduction, not a /100 score).
    var dedRows = _sfRecordDeductions();
    var subRows = '';
    if (dedRows) {
      var dedTotal = 0;
      for (var si = 0; si < dedRows.length; si++) {
        var rd = dedRows[si];
        dedTotal += rd.val;
        var barW = Math.min(100, Math.round(rd.val * 4));
        subRows += '<div class="sf-subrow">' +
          '<span class="si" aria-hidden="true">' + _esc(rd.icon) + '</span>' +
          '<span class="sl">' + _esc(rd.label) + '</span>' +
          '<span class="sv" style="color:var(--critical,#ef4444);">−' + rd.val + '</span>' +
          '<div class="sf-strack"><div class="sf-sfill" style="width:' + barW + '%;background:var(--critical,#ef4444);"></div></div>' +
          '</div>';
      }
      subRows += '<div class="sf-ded-total">' +
        '<span>' + _t('widget.score.base', 'Base score') + ' <b>' + 100 + '</b></span>' +
        '<span>' + _t('widget.score.deductions', 'Deductions') + ' <b style="color:var(--critical,#ef4444);">−' + dedTotal + '</b></span>' +
        '</div>';
    }

    var _sfIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    return '<div class="sf-card" style="--sf-acc:' + (subs.color || 'var(--accent,#06b6d4)') + ';">' +
        '<div class="sf-head">' +
          '<div class="sf-head-l">' +
            '<span class="sf-head-icon" aria-hidden="true">' + (_sfIcons.svgTarget || '🎯') + '</span>' +
            '<span class="sf-head-title">' + _t('widget.tripStats.scoreTitle', 'Trip Score') + '</span>' +
            '<span class="sf-badge sf-badge-green">' + sc + '/100</span>' +
          '</div>' +
          // "View breakdown" opens the LIVE Score panel (globalShowPanel('score')),
          // which on a closed trip has nothing left to measure — the recorded
          // ring above IS its reading, and the record's own deduction rows are
          // printed under it when the entry has them. So a finished trip drops
          // the link rather than sending the user to a live editor (user
          // request: "if the trip is finished … also hide … View breakdown").
          ((opts && opts.finished) ? '' : '<span class="sf-ic sf-ic-corr" id="sf-detail-btn">' + _t('widget.tripStats.viewBreakdown', 'View breakdown') + '</span>') +
        '</div>' +

        '<div class="sf-ring-wrap">' +
          '<div class="sf-ring" style="background:conic-gradient(' + subs.color + ' 0% ' + sc + '%, rgba(255,255,255,0.06) ' + sc + '% 100%);">' +
            '<div class="sf-ring-inner">' +
              '<span class="sf-ring-val">' + sc + '</span>' +
            '</div>' +
          '</div>' +
          '<div style="flex:1;min-width:0;">' +
            '<div class="sf-verdict">' + subs.verdict + '</div>' +
            '<div class="sf-verdict-sub">' + subs.sub + '</div>' +
          '</div>' +
        '</div>' +

        (subRows ? '<div class="sf-divider"></div>' + '<div class="sf-subs">' + subRows + '</div>' : '') +
      '</div>';
  }

  // ── Build trip stats ─────────────────────────────────────────────────────

  function _buildStatsHtml(draft) {
    var state = _getTripState();
    if (!draft) {
      // Completed trip: the archived fallback (mount) already reconstructs
      // the draft; if nothing survived, still render the completed card
      // (badge + the real timeline stamps) — never the demo placeholder.
      if (state !== 'complete') {
        return '<div class="sf-card">' +
          '<div class="sf-head"><div class="sf-head-l"><span class="sf-head-icon">📈</span><span class="sf-head-title">' + _t('widget.tripStats.title', 'Trip Stats') + '</span></div></div>' +
          '<div style="font-size:11px;color:var(--text-tertiary,#64748b);padding:6px 0;">' + _t('widget.tripStats.empty', 'Load trip data to see stats.') + '</div>' +
          '</div>';
      }
      draft = {};
    }

    var dist = _sfwTripKm(draft, (typeof draft.todayDist === 'number' ? draft.todayDist : null)) || '--';
    var ascent = draft.ascent || draft.tripAscent || draft.elevationGain || (typeof draft.todayAscent === 'number' ? draft.todayAscent : null) || '--';
    // durationDays is the canonical draft key (ActiveTripView uses it for
    // hero stats + debrief); duration/tripDays are legacy aliases.
    var duration = draft.duration || draft.tripDays || draft.durationDays || '--';
    var distStr = typeof dist === 'number' ? dist.toFixed(1) + _t('widget.tripStats.kmUnit', ' km') : dist;
    var ascStr = typeof ascent === 'number' ? '+' + ascent + ' m' : ascent;
    // Sub-day trips (e.g. a 2–3h quick loop, durationDays < 1) read better
    // as hours than as "0.1 days" — matches the quick-trip display used
    // elsewhere ("Quick Trip · 2h"). Whole-day durations stay in days.
    var durStr = duration;
    if (typeof duration === 'number' && !isNaN(duration)) {
      if (duration > 0 && duration < 1) {
        var quickH = Math.round(duration * 24);
        if (quickH < 1) quickH = 1;
        durStr = quickH + 'h';
      } else {
        var wholeDays = Math.floor(duration);
        var remHours = Math.round((duration - wholeDays) * 24);
        if (remHours >= 24) { wholeDays += 1; remHours = 0; }
        if (remHours <= 0) {
          durStr = wholeDays + (wholeDays === 1 ? _t('widget.tripStats.dayUnit', ' day') : _t('widget.tripStats.daysUnit', ' days'));
        } else {
          var dayPart = wholeDays + (wholeDays === 1 ? _t('widget.tripStats.dayUnit', ' day') : _t('widget.tripStats.daysUnit', ' days'));
          durStr = dayPart + ' ' + remHours + 'h';
        }
      }
    }
    // Nights are derived from the PLANNED length, so a day trip has none and the
    // row is omitted: "Camps 0 nights" on a two-hour loop reads like missing
    // data (user report).
    var nights = typeof duration === 'number' ? Math.max(0, Math.round(duration - 1)) : null;
    var camps = nights !== null ? nights + _t('widget.tripStats.nightsUnit', ' nights') : '';

    // Real avg pace from waypoint check-ins (not estimated)
    var checkins = _getWaypointCheckins(draft);
    var pace = '--';
    if (checkins.length >= 2 && typeof dist === 'number' && dist > 0) {
      var first = checkins[0];
      var last = checkins[checkins.length - 1];
      if (first && last && first.timestamp && last.timestamp) {
        var elapsedHours = (new Date(last.timestamp).getTime() - new Date(first.timestamp).getTime()) / 3600000;
        if (elapsedHours > 0) {
          pace = (dist / elapsedHours).toFixed(1) + ' km/h';
        }
      }
    }

    // Water consumed: the trip's own LOG (review.hnp.consumed), not a draft
    // field nothing writes. The old chain read `draft.waterConsumed`, so a trip
    // that logged plenty rendered '--'.
    var water = '--';
    var recHnpStats = _sfRecordHnp();
    if (recHnpStats && Number(recHnpStats.consumed) > 0) {
      water = Number(recHnpStats.consumed) + ' ' + _t('wrapHub.hnp.count', 'Items logged');
    }
    if (water === '--' && _isWeatherPluginEnabled()) {
      var wx = _getWeatherData();
      // If weather data available and draft has intensity/activity, we could estimate
      // For now, only show if explicitly tracked
      if (draft.waterConsumed != null || draft.waterLiters != null) {
        water = draft.waterConsumed || draft.waterLiters;
        water = typeof water === 'number' ? water.toFixed(1) + ' L' : water;
      }
    }

    // Real total descent from elevation profile
    var descent = '--';
    var elevation = _getElevationProfile();
    if (elevation && elevation.length > 0) {
      var totalDescent = 0;
      for (var i = 1; i < elevation.length; i++) {
        var diff = elevation[i - 1] - elevation[i];
        if (diff > 0) totalDescent += diff;
      }
      if (totalDescent > 0) descent = '+' + Math.round(totalDescent) + ' m';
    }

    // Real timeline (user request): started / finished / elapsed between the
    // actual deploy and completion stamps carried in the confirm state. The
    // rows only render when a deploy stamp exists; elapsed is the real
    // start→finish gap once completed, otherwise the live elapsed so far.
    var cs = _getConfirmState();
    var startedD = _parseStamp(cs.mission_deployed_at);
    var finishedD = _parseStamp(cs.mission_completed_at);
    var timelineRows = '';
    var _sfIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    var _sfIcon = function (svg, fallback) { return svg || fallback || ''; };
    if (startedD) {
      var elapsedSec = 0;
      if (finishedD && finishedD.getTime() >= startedD.getTime()) {
        elapsedSec = Math.floor((finishedD.getTime() - startedD.getTime()) / 1000);
      } else {
        elapsedSec = Math.max(0, Math.floor((Date.now() - startedD.getTime()) / 1000));
      }
      timelineRows = '<div class="sf-row"><span class="k">' + _sfIcon(_sfIcons.svgPlay, '🕐') + ' ' + _t('widget.tripStats.started', 'Started') + '</span><span class="v">' + _esc(_fmtStamp(startedD)) + '</span></div>' +
        (finishedD ? '<div class="sf-row"><span class="k">' + _sfIcon(_sfIcons.svgFlag, '🏁') + ' ' + _t('widget.tripStats.finished', 'Finished') + '</span><span class="v">' + _esc(_fmtStamp(finishedD)) + '</span></div>' : '') +
        // A sub-minute elapsed is not a fact worth a row: "Elapsed 0m" beside a
        // 2h planned duration reads as a contradiction (user report), and a trip
        // that started and finished inside the same minute has nothing to add.
        (elapsedSec >= 60 ? '<div class="sf-row"><span class="k">' + _sfIcon(_sfIcons.svgClock, '⏳') + ' ' + _t('widget.tripStats.elapsed', 'Elapsed') + '</span><span class="v">' + _esc(_fmtElapsed(elapsedSec)) + '</span></div>' : '');
    }

    // Build rows only for available data
    var rows = [];
    var _sfArrowDown = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14"></path><path d="M19 12l-7 7-7-7"></path></svg>';
    if (typeof ascent === 'number') rows.push('<div class="sf-row"><span class="k">' + _sfIcon(_sfIcons.svgMountain, '⛰️') + ' ' + _t('widget.tripStats.totalAscent', 'Total ascent') + '</span><span class="v">' + _esc(ascStr) + '</span></div>');
    if (descent !== '--') rows.push('<div class="sf-row"><span class="k">' + _sfIcon(_sfArrowDown, '⬇️') + ' ' + _t('widget.tripStats.totalDescent', 'Total descent') + '</span><span class="v">' + _esc(descent) + '</span></div>');
    // "Planned duration", because the timeline's Elapsed row is the ACTUAL
    // one — the same word for both made the pair read as a contradiction.
    if (typeof duration === 'number') rows.push('<div class="sf-row"><span class="k">' + _sfIcon(_sfIcons.svgClock, '⏱') + ' ' + _t('widget.tripStats.plannedDuration', 'Planned duration') + '</span><span class="v">' + _esc(durStr) + '</span></div>');
    if (nights !== null && nights > 0) rows.push('<div class="sf-row"><span class="k">' + _sfIcon(_sfIcons.svgCamp, '🏕️') + ' ' + _t('widget.tripStats.camps', 'Camps') + '</span><span class="v">' + _esc(camps) + '</span></div>');
    if (pace !== '--') rows.push('<div class="sf-row"><span class="k">' + _sfIcon(_sfIcons.svgFlame, '🔥') + ' ' + _t('widget.tripStats.avgPace', 'Avg pace') + '</span><span class="v">' + _esc(pace) + '</span></div>');
    if (water !== '--') rows.push('<div class="sf-row"><span class="k">' + _sfIcon(_sfIcons.svgCloudRain, '💧') + ' ' + _t('widget.tripStats.waterConsumed', 'Water consumed') + '</span><span class="v">' + _esc(water) + '</span></div>');

    return '<div class="sf-card" style="--sf-acc:var(--accent,#06b6d4);">' +
        '<div class="sf-head">' +
          '<div class="sf-head-l">' +
            '<span class="sf-head-icon" aria-hidden="true">' + _sfIcon(_sfIcons.svgChart, '📈') + '</span>' +
            '<span class="sf-head-title">' + _t('widget.tripStats.title', 'Trip Stats') + '</span>' +
          '</div>' +
          '<span class="sf-badge sf-badge-green">' +
            (state === 'complete' ? _t('widget.tripStats.badgeCompleted', 'Completed') : state === 'active' ? _t('widget.tripStats.badgeInProgress', 'In Progress') : _t('widget.tripStats.badgePlanned', 'Planned')) +
          '</span>' +
        '</div>' +

        (typeof dist === 'number' ?
        '<div class="sf-big">' +
          '<div class="sf-big-num">' + dist.toFixed(1) + '</div>' +
          '<div class="sf-big-label">' + _t('widget.tripStats.kmCovered', 'kilometers covered') + '</div>' +
        '</div>' : '') +

        rows.join('') +
        timelineRows +
      '</div>';
  }

  // ── Build trip consumables ───────────────────────────────────────────────

  /**
   * This trip's consumables plan, through the ONE engine.
   *
   * `tripDraftScenario` is the real-trip mapper (it reads the profile for "You"
   * and the draft's own duration/effort/participants), so the card states the
   * same litres, kilos and tabs the planner and the Gear Pack's Water Carry /
   * Food Rations rows do. Returns null when there is nothing honest to state:
   * an unavailable config, or a draft with no trip length at all — a summary
   * card must not present a DEFAULT four-hour outing as this trip's plan.
   */
  /** The trip's HNP half of its review record, or null. */
  function _sfRecordHnp() {
    try {
      var entry = _getArchivedTrip();
      var hnp = (entry && entry.review && entry.review.hnp) ? entry.review.hnp : null;
      return (hnp && typeof hnp === 'object') ? hnp : null;
    } catch (_) { return null; }
  }

  function _consumablesPlan(draft) {
    draft = draft || {};
    // THE RECORD FIRST. `calculateScenario` re-runs the planner against
    // TODAY'S config, so a finished trip's litres and kcal moved whenever the
    // profile, crew or mode changed after it ended — while the Trip Details HNP
    // tab and the PDF read `review.hnp.scenario` and stayed put. The live
    // derivation is only for a trip whose record carries no scenario.
    var recHnp = _sfRecordHnp();
    if (recHnp && recHnp.scenario && typeof recHnp.scenario === 'object'
        && Array.isArray(recHnp.scenario.people) && recHnp.scenario.people.length
        && typeof recHnp.scenario.totalWater === 'number') {
      return recHnp.scenario;
    }
    var statesLength = tripDayCount(draft) > 0
      || Number(draft.duration) > 0 || Number(draft.durationHours) > 0;
    if (!statesLength) return null;
    try {
      // THE TRIP'S PLAN (`tripPlanResult`): the frozen plan a deployed trip
      // recommends, else the engine on the draft — the same answer the planner,
      // the pack and the Active Trip state. A fresh derivation here made this
      // review card a second opinion on the same trip (user report 2026-11-22).
      var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      var result = (hsc && typeof hsc.tripPlanResult === 'function')
        ? hsc.tripPlanResult(draft)
        : calculateScenario(tripDraftScenario(draft));
      if (!result || !result.people || !result.people.length) return null;
      if (typeof result.totalWater !== 'number') return null;
      return result;
    } catch (_) { /* a malformed draft states no plan */ }
    return null;
  }

  /**
   * One member's line: who, what they need, and whether their own resting rate
   * was used.
   *
   * The words AND the conditions behind them are the service's
   * (`memberStatureLabel` / `memberEstimateBadge`): the Active Trip status card
   * prints the same sentence about the same member, and a private copy here is
   * how the two surfaces start disagreeing. The chip's third state is the honest
   * one — a member whose stated inputs could NOT be used (under-18) reads
   * `standard estimate`, so a listed age never implies it moved the number.
   */
  function _memberRowHtml(m) {
    if (!m || typeof m.waterL !== 'number') return '';
    var stated = memberStatureLabel(m, _t);
    var badge = memberEstimateBadge(m, _t);
    var chip = badge
      ? '<span class="sf-mbr-chip' + (m.restRefined ? ' sf-mbr-chip--on' : '') + '">' + _esc(badge) + '</span>'
      : '';
    var sub = stated
      ? '<span class="sf-mbr-sub">' + _esc(stated) + ' ' + chip + '</span>'
      : (chip ? '<span class="sf-mbr-sub">' + chip + '</span>' : '');
    var _sfIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    var _mbrIcon = m.icon || ((m.type === 'pet') ? '🐾' : (_sfIcons.svgUser || '🧍'));
    return '<div class="sf-mbr" role="listitem">'
      + '<span class="sf-mbr-i" aria-hidden="true">' + (typeof _mbrIcon === 'string' && _mbrIcon.indexOf('<svg') === 0 ? _mbrIcon : _esc(_mbrIcon)) + '</span>'
      + '<span class="sf-mbr-main">'
      + '<span class="sf-mbr-name">' + _esc(m.name || '') + '</span>'
      + sub
      + '</span>'
      + '<span class="sf-mbr-val">' + m.waterL.toFixed(1) + ' L · ' + Math.round(m.calories || 0).toLocaleString() + ' kcal</span>'
      + '</div>';
  }

  function _buildConsumablesHtml(draft) {
    var plan = _consumablesPlan(draft);
    if (!plan) return '';
    var people = Array.isArray(plan.people) ? plan.people : [];
    var pets = Array.isArray(plan.pets) ? plan.pets : [];
    var members = people.concat(pets);
    var _sfIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};

    var rows = [];
    rows.push('<div class="sf-row"><span class="k">' + (_sfIcons.svgCloudRain || '💧') + ' ' + _t('widget.tripStats.waterToCarry', 'Water to carry') + '</span><span class="v">' + plan.totalWater.toFixed(1) + ' L</span></div>');
    rows.push('<div class="sf-row"><span class="k">' + (_sfIcons.svgMeal || '🍲') + ' ' + _t('widget.tripStats.foodToCarry', 'Food to carry') + '</span><span class="v">' + plan.foodKg.toFixed(2) + ' kg</span></div>');
    rows.push('<div class="sf-row"><span class="k">' + (_sfIcons.svgFlame || '🔥') + ' ' + _t('widget.tripStats.energyNeeded', 'Energy needed') + '</span><span class="v">' + Math.round(plan.totalCalories || 0).toLocaleString() + ' kcal</span></div>');
    if (plan.electrolytes > 0) {
      rows.push('<div class="sf-row"><span class="k">' + (_sfIcons.svgSparkle || '⚡') + ' ' + _t('widget.tripStats.electrolyteTabs', 'Electrolyte tabs') + '</span><span class="v">' + plan.electrolytes + '</span></div>');
    }

    // The day model, only when the trip is actually a multi-day one: a single
    // outing has no rest hours to state (see _durationSplit).
    var daysNote = '';
    if (plan.tripDays >= 2) {
      daysNote = '<div class="sf-mbr-note">'
        + _esc(_t('widget.tripStats.consumablesPlan', '{d} days \u00b7 {h} h walking a day')
            .replace('{d}', String(plan.tripDays))
            .replace('{h}', String(Math.round((Number(plan.activeHours) || 0) / plan.tripDays))))
        + '</div>';
    }

    var memberRows = members.map(_memberRowHtml).join('');
    var badge = _t('widget.tripStats.partySize', '{n} in party').replace('{n}', String(members.length));

    return '<div class="sf-card" style="--sf-acc:var(--accent-blue,#3b82f6);">'
      + '<div class="sf-head"><div class="sf-head-l">'
      + '<span class="sf-head-icon" aria-hidden="true">' + (_sfIcons.svgCloudRain || '💧') + '</span>'
      + '<span class="sf-head-title">' + _t('widget.tripStats.consumablesTitle', 'Water & Food') + '</span>'
      + '</div><span class="sf-badge sf-badge-blue">' + _esc(badge) + '</span></div>'
      + daysNote
      + rows.join('')
      + (members.length ? '<div class="sf-mbrs" role="list">' + memberRows + '</div>' : '')
      + '<div class="sf-mbr-note">' + _esc(_t('widget.tripStats.consumablesNote', 'Estimated from the trip length, the activity and your effort grade. Members who state their height, age and sex (or a life stage for an animal) are estimated from their own resting rate.')) + '</div>'
      + '</div>';
  }

  // ── Build gear performance ───────────────────────────────────────────────

  /** THIS TRIP'S RECORDED PACK, for a finished trip.
   *
   *  `review.gear` is what the finish path writes onto the archived entry:
   *  every packed row with its category, the weight the pack resolved at
   *  finish, and whether it was ever used / worn. Rows are mapped to the shape
   *  the card already renders, carrying their own facts (`_fromRecord`), so
   *  nothing here reads the live checklist or the live used-state map — both of
   *  which the finish teardown has already reset for the NEXT trip.
   *
   *  Returns null when the entry has no record (a trip finished before the
   *  record existed): the caller keeps its live fallbacks, which is the honest
   *  answer when there is nothing recorded to show. */
  function _sfRecordGearRows() {
    try {
      var entry = _getArchivedTrip();
      var gear = (entry && entry.review && Array.isArray(entry.review.gear)) ? entry.review.gear : null;
      if (!gear || !gear.length) return null;
      var rows = [];
      for (var i = 0; i < gear.length; i++) {
        var r = gear[i] || {};
        if (!r.name) continue;
        rows.push({
          name: String(r.name),
          category: String(r.cat || r.category || ''),
          weight: Number(r.g) || 0,
          // The record states `unused`; `used` is accepted too so a record
          // written by either shape answers the same question.
          _recUsed: r.unused === true ? false : (r.used !== false),
          _recWorn: !!r.worn,
          _fromRecord: true,
        });
      }
      return rows.length ? rows : null;
    } catch (_) { return null; }
  }

  function _buildGearHtml(gearList, opts) {
    var fromRecord = !!(opts && opts.fromRecord);
    var _sfIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    if (!gearList || !gearList.length) {
      return '<div class="sf-card">' +
        '<div class="sf-head"><div class="sf-head-l"><span class="sf-head-icon" aria-hidden="true">' + (_sfIcons.svgSettings || '⚙️') + '</span><span class="sf-head-title">' + _t('widget.tripStats.gearTitle', 'Gear Performance') + '</span><span class="sf-badge">' + _t('widget.tripStats.itemsCount', '{n} items').replace('{n}', '0') + '</span></div></div>' +
        '<div style="font-size:11px;color:var(--text-tertiary,#64748b);padding:6px 0;">' + _t('widget.tripStats.gearEmpty', 'No gear items loaded.') + '</div>' +
        '</div>';
    }

    var totalWt = 0;
    var wornWt = 0;
    var deadWt = 0;
    var gearRows = '';
    var unusedItems = [];
    var usedState = _getUsedState();
    // NORMALIZED lookups for both maps. The raw `checklist[name] === true`
    // read reported a ticked item as unpacked whenever the stored checklist
    // key differed from the item's own name (an emoji suffix, a case
    // variant), so the card counted dead weight against items the user had
    // actually packed. `isUnused(name)` is the one rule both the dead-weight
    // sum and the row tags below use, so the headline number and the rows
    // cannot disagree either.
    var packedKeys = _sfPackedKeys();
    var usedByName = _flagMapByName(usedState);
    var isUnused = function (name, item) {
      // A record row answers for itself: its own `unused` flag IS the fact, and
      // today's used-state map (reset at finish) must never overwrite it.
      if (item && item._fromRecord) return item._recUsed === false;
      return _packedKeyHas(packedKeys, name) && usedByName[_normGearName(name)] === false;
    };
    var isPackedItem = function (item) {
      if (item && item._fromRecord) return true;
      return _packedKeyHas(packedKeys, (item && (item.name || item.item)) || '') || (item && item.packed === true);
    };

    // Calculate dead weight across the complete pack before limiting the
    // visible performance rows to seven items.
    for (var dw = 0; dw < gearList.length; dw++) {
      var dwItem = gearList[dw];
      if (!dwItem) continue;
      var dwName = dwItem.name || dwItem.item || '';
      if (isUnused(dwName, dwItem) && !dwItem._recWorn) deadWt += _sfRowWeight(dwItem);
    }

    // GROUP BY CATEGORY, IN THE CHECKLIST'S ORDER, AND SHOW EVERY ROW.
    //
    // This walked its own six-name list ('Nutrition' is not a category, and
    // Clothing led it) and capped itself at SEVEN rows — so a 16-item pack
    // listed the seven clothing rows and silently dropped nine items, and every
    // row wore its CATEGORY's glyph (seven 🧥 for seven different garments).
    // Both are the report this fixes ("this is missing some elements, emojis
    // etc. … make sure it shows the correct data and in the right order").
    //
    // The order is GearTaxonomy.ORDER — the same Backpack → … → Other sequence
    // the gear checklist, the pack summary and the load map use — read through
    // the taxonomy bridge with a literal fallback for a pre-boot render. There
    // is NO cap: the summary is where the whole pack is reviewed.
    var cats = {};
    var catW = {};
    // Worn weight PER CATEGORY: the band used to print the carried figure only,
    // so a fully-worn category read "Clothing 6 · 0 g" beside six weighed rows
    // (user report). The band now states the category's TOTAL load.
    var catWorn = {};
    var catDead = {};
    for (var gi = 0; gi < gearList.length; gi++) {
      var g = gearList[gi];
      if (!g) continue;
      var cat = (g && g.category) || _t('widget.tripStats.uncategorized', 'Uncategorized');
      if (!cats[cat]) { cats[cat] = []; catW[cat] = 0; catWorn[cat] = 0; catDead[cat] = 0; }
      var gWt = _sfRowWeight(g);
      cats[cat].push(g);
      /* WEIGHT, SPLIT BY ROLE. A worn layer is ON the body, so it is not part of
         what the bag held — the same rule the pack, the Trip Details tab and the
         archived audit follow. Consumables DO count: food and water are carried. */
      if (g && g._recWorn) { wornWt += gWt; catWorn[cat] += gWt; } else catW[cat] += gWt;
      if (!(g && g._recWorn)) totalWt += gWt;
      var gName = g.name || g.item || '';
      if (isUnused(gName, g)) catDead[cat] += gWt;
    }

    var catOrder = _sfGearCategoryOrder();
    var orderedCats = [];
    for (var co = 0; co < catOrder.length; co++) {
      if (cats[catOrder[co]]) orderedCats.push(catOrder[co]);
    }
    // A category the taxonomy has no word for is still this user's pack: it
    // follows the known ones in name order rather than being dropped.
    var leftovers = [];
    for (var cname in cats) {
      if (!Object.prototype.hasOwnProperty.call(cats, cname)) continue;
      if (orderedCats.indexOf(cname) === -1) leftovers.push(cname);
    }
    leftovers.sort(function (a, b) { return String(a).localeCompare(String(b)); });
    orderedCats = orderedCats.concat(leftovers);

    for (var oi = 0; oi < orderedCats.length; oi++) {
      var catKey = orderedCats[oi];
      var catItems = cats[catKey] || [];
      // The category header states its own count and TOTAL load (carried +
      // worn), and calls out the dead weight it carries — that is the question
      // the card exists to answer. The rows are a disclosure: the band is the
      // summary, the items are the detail behind one tap (user request — every
      // row used to be open, each reprinting "✓ Used").
      gearRows += '<details class="sf-gear-cat-wrap">' +
        '<summary class="sf-gear-cat">' +
        '<span class="sf-gear-cat-ico" aria-hidden="true">' + _sfCatIcon(catKey) + '</span>' +
        '<span class="sf-gear-cat-name">' + _esc(catKey) + '</span>' +
        '<span class="sf-gear-cat-meta">' + catItems.length +
          ' · ' + _esc(_sfWtLabel(catW[catKey] + (catWorn[catKey] || 0))) +
          (catDead[catKey] > 0 ? ' · ' + ((_sfIcons && _sfIcons.svgScale) || '⚖️') + ' ' + _esc(_sfWtLabel(catDead[catKey])) : '') +
        '</span></summary>';
      for (var ii = 0; ii < catItems.length; ii++) {
        var item = catItems[ii];
        if (!item) continue;
        var itemName = item.name || item.item || '';
        var isPacked = isPackedItem(item);
        var itemUnused = isPacked && isUnused(itemName, item);
        if (itemUnused) unusedItems.push(itemName);
        // Only the exceptions wear a tag. A "✓ Used" chip on every one of 19
        // rows repeated one fact 19 times — the card's question is what went
        // wrong, so an UNUSED or NOT-PACKED row is the one worth marking.
        var tagHtml = '';
        if (isPacked && itemUnused) {
          tagHtml = '<span class="sf-tag sf-tag-amber">✗ ' + _esc(_t('widget.tripStats.unused', 'Unused')) + '</span>';
        } else if (!isPacked) {
          tagHtml = '<span class="sf-tag sf-tag-amber">' + _esc(_t('widget.tripStats.notPacked', 'Not packed')) + '</span>';
        }
        gearRows += '<div class="sf-row">' +
          '<span class="k">' + _sfItemGlyph(itemName, catKey) + ' ' +
            _esc(String(itemName).substring(0, 22)) + '</span>' +
          '<span class="v"><span class="sf-wt">' + _esc(_sfWtLabel(_sfRowWeight(item))) + '</span>' +
            tagHtml + '</span>' +
          '</div>';
      }
      gearRows += '</details>';
    }

    var wtStr = totalWt > 0 ? (totalWt >= 1000 ? (totalWt / 1000).toFixed(1) + ' kg' : totalWt + ' g') : '--';
    var tipHtml = '';
    if (unusedItems.length > 0 && !fromRecord) {
      var tipItems = _esc(unusedItems.slice(0, 2).join(' ' + _t('widget.tripStats.and', 'and') + ' '));
      tipHtml = '<div class="sf-tip" style="flex-direction:column; gap:8px;">' +
        '<div style="display:flex; gap:8px; align-items:flex-start;">' +
          '<span class="sf-tip-i" aria-hidden="true">' + (_sfIcons.svgSparkle || '💡') + '</span>' +
          '<span class="sf-tip-t">' + tipItems +
          (unusedItems.length > 2 ? ' (' + _t('widget.tripStats.and', 'and') + ' ' + (unusedItems.length - 2) + ' ' + _t('widget.tripStats.more', 'more') + ')' : '') +
          ' ' + _t('widget.tripStats.unusedTip', 'were not used — consider leaving them behind for similar conditions next trip.') + '</span>' +
        '</div>' +
        '<div style="display:flex; justify-content:flex-end; border-top:1px solid rgba(255,255,255,0.08); padding-top:6px;">' +
          '<button type="button" class="sf-ic sf-ic-corr" id="sf-tag-unused-closet" style="display:inline-flex; align-items:center; gap:5px; font-size:9.5px; padding:4px 10px; cursor:pointer;">' +
            '<span aria-hidden="true">' + (_sfIcons.svgTag || '🏷️') + '</span> ' + _t('widget.tripStats.updateCloset', 'Update Gear Closet (Tag Low Utilization)') +
          '</button>' +
        '</div>' +
        '</div>';
    }

    // `data-sf-gear-card` is the live-sync hook: the used-state listener below
    // replaces THIS node in place, so a dead-weight toggle in the Gear Pack
    // modal updates the card without remounting the panel (and without losing
    // the trip header/score/stats around it).
    return '<div class="sf-card" data-sf-gear-card="1" style="--sf-acc:#818cf8;">' +
        '<div class="sf-head">' +
          '<div class="sf-head-l">' +
            '<span class="sf-head-icon" aria-hidden="true">' + (_sfIcons.svgSettings || '⚙️') + '</span>' +
            '<span class="sf-head-title">' + _t('widget.tripStats.gearTitle', 'Gear Performance') + '</span>' +
            '<span class="sf-badge">' + _t('widget.tripStats.itemsCount', '{n} items').replace('{n}', gearList.length) + '</span>' +
          '</div>' +
        '</div>' +
        // Carried / worn / total. "Total pack weight" used to print the CARRIED
        // figure while the rows summed carried + worn, so the label and the
        // rows disagreed (user report: 2.3 kg headline over ~3.5 kg of rows).
        '<div class="sf-row"><span class="k">' + (_sfIcons.svgBox || '🎒') + ' ' + _t('widget.tripStats.carriedWeight', 'Carried') + '</span><span class="v">' + wtStr + '</span></div>' +
        (wornWt > 0
          ? '<div class="sf-row"><span class="k">' + (_sfIcons.svgShirt || '👕') + ' ' + _t('widget.tripStats.wornOnBody', 'Worn on body') + '</span><span class="v">' + _esc(_sfWtLabel(wornWt)) + '</span></div>'
          : '') +
        '<div class="sf-row"><span class="k">' + (_sfIcons.svgScale || '⚖️') + ' ' + _t('widget.tripStats.totalPackWeight', 'Total pack weight') + '</span><span class="v">' + _esc(_sfWtLabel(totalWt + wornWt)) + '</span></div>' +
        '<div class="sf-row"><span class="k">' + (_sfIcons.svgScale || '⚖️') + ' ' + _t('widget.tripStats.deadWeight', 'Dead weight') + '</span><span class="v">' + (deadWt > 0 ? (deadWt >= 1000 ? (deadWt / 1000).toFixed(2) + ' kg' : deadWt + ' g') : _t('widget.tripStats.none', 'None')) + '</span></div>' +
        gearRows +
        '<div class="sf-note">' +
          (fromRecord
            ? _t('widget.tripStats.gearRecordHint', 'Recorded when you finished this trip — this is the pack that trip carried.')
            : _t('widget.tripStats.deadWeightHint', 'Only packed items can be marked as dead weight.')) +
        '</div>' +
        tipHtml +
      '</div>';
  }

  var ITEM_ICONS = {
    'shelter': '⛺', 'sleep': '🛌', 'pack': '🎒', 'clothing': '🧥',
    'cook': '🍳', 'hydration': '💧', 'essentials': '🩹', 'electronics': '🔋',
    'tools': '🔧', 'navigation': '🧭', 'companion': '🐕', 'dog': '🐕',
    'food': '🥣', 'water': '💧'
  };

  function _sfItemIconSvg(catKey) {
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    var map = {
      'shelter': icons.svgCamp || '',
      'sleep': icons.svgMoon || '',
      'pack': icons.svgBox || '',
      'clothing': icons.svgShirt || '',
      'cook': icons.svgMeal || '',
      'hydration': icons.svgCloudRain || '',
      'essentials': icons.svgAlert || '',
      'electronics': icons.svgSparkle || '',
      'tools': icons.svgSettings || '',
      'navigation': icons.svgCompass || '',
      'companion': icons.svgUser || '',
      'dog': icons.svgUser || '',
      'food': icons.svgMeal || '',
      'water': icons.svgCloudRain || ''
    };
    return map[catKey] || '';
  }

  /** The CHECKLIST's category order, from GearTaxonomy (the one owner of the
   *  vocabulary) through its documented bridge — with a literal fallback for a
   *  render that happens before that module attaches. The fallback mirrors
   *  `GearTaxonomy.ORDER`; it is a boot guard, not a second source of truth. */
  function _sfGearCategoryOrder() {
    try {
      var tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
      if (tax && Array.isArray(tax.ORDER) && tax.ORDER.length) return tax.ORDER.slice();
    } catch (_) {}
    return ['Backpack', 'Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'];
  }

  function _sfCatIcon(cat) {
    try {
      var tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
      if (tax && typeof tax.iconSvg === 'function') {
        var svg = tax.iconSvg(cat);
        if (svg) return svg;
      }
      if (tax && typeof tax.icon === 'function') {
        var ic = tax.icon(cat);
        if (ic) return ic;
      }
    } catch (_) {}
    return _getItemIcon(cat);
  }

  /** A row's glyph is its OWN, falling back to its category's. `_getItemIcon` is
   *  a keyword map, so 'Buff / Neck Gaiter' finds nothing and the category's 🧥
   *  is the honest answer — while 'Sleeping Quilt' finds 'sleep' instead of
   *  pretending to be a jacket (the report: every clothing row wore the same 🧥). */
  function _sfItemGlyph(name, cat) {
    var own = _getItemIcon(name);
    return own === '📦' ? _sfCatIcon(cat) : own;
  }

  /** Grams under a kilo, kilos above it — the same two-step every weight surface
   *  in this app reads, so a printed 2.5 kg is the number the pack reports. */
  function _sfWtLabel(g) {
    var n = Math.max(0, Math.round(Number(g) || 0));
    if (n >= 1000) return (n / 1000).toFixed(n % 1000 === 0 ? 0 : 2) + ' kg';
    return n + ' g';
  }

  function _getItemIcon(cat) {
    var lower = (cat || '').toLowerCase();
    for (var key in ITEM_ICONS) {
      if (lower.indexOf(key) >= 0) return _sfItemIconSvg(key) || ITEM_ICONS[key];
    }
    var icons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    return icons.svgBox || '📦';
  }

  // Only http(s) URLs may render as an <img> src (AGENTS §3.6 output
  // boundaries: validate URL protocols on user-controlled values).
  function _safeHttpUrl(url) {
    if (typeof url !== 'string') return '';
    var s = url.trim();
    if (!s) return '';
    return /^https?:\/\//i.test(s) ? s : '';
  }

  // Trip header card (user request, summary audit): the summary panel is the
  // single-pane trip overview. It leads with the trip's identity — name,
  // description, cover photo, tags, destination — plus the per-plugin
  // snapshots (route/waypoints, weather, pitch, journal count) so nothing the
  // user entered is lost between the stats cards. Everything user-derived is
  // escaped; absent data renders nothing (no fabricated placeholders).
  function _buildHeaderHtml(draft) {
    if (!draft) return '';
    var _sfIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    var _sfIco = function (svg, fallback) { return (svg || fallback || ''); };
    // `tripName` is the draft's canonical name field (the designer writes it,
    // the Active Trip hero reads it); title/name are the archived-record
    // aliases. A rename in the journal must win over a stale alias.
    var name = String(draft.tripName || draft.title || draft.name || '').trim();
    // The designer's description is drafted as `notes`; an archived record
    // carries the same words as `desc`. Both are the user's own text, and the
    // summary states them (the header used to show only the archived alias, so
    // a live trip's description never appeared).
    var desc = String(draft.desc || draft.notes || '').trim();
    var dest = String(draft.destination || '').trim();
    var photoUrl = _safeHttpUrl(draft.photoUrl);
    var tags = Array.isArray(draft.tags) ? draft.tags : [];
    // Accept both the raw waypoint array and the canonical { waypoints }
    // container the trip designer writes (draft.route.waypoints).
    var route = Array.isArray(draft.route) ? draft.route
      : (draft.route && typeof draft.route === 'object' && Array.isArray(draft.route.waypoints) ? draft.route.waypoints
        : (Array.isArray(draft.waypoints) ? draft.waypoints : []));
    var jdays = draft.journalDays && typeof draft.journalDays === 'object' ? Object.keys(draft.journalDays) : [];

    if (!name && !desc && !dest && !photoUrl && !tags.length && !route.length && !jdays.length && !draft.weather && !draft.pitch) {
      return '';
    }

    // With a cover photo the card opens with a full-bleed banner and the
    // trip name + destination overlaid on the photo (scrim-guaranteed
    // contrast). Without one, the name/destination render as plain text
    // inside the card body. The rest (desc/tags/chips) always sits below.
    var photoHtml = '';
    var nameHtml = '';
    var destHtml = '';
    if (photoUrl) {
      // A11y (review follow-up): when the name/destination overlay carries
      // the primary information, the photo is decorative (alt="") and the
      // overlay text is the accessible content — no duplicated name for
      // screen readers. Without an overlay, the img keeps a real alt.
      var overlayText = (name ? name : '') + (dest ? ' ' + dest : '');
      photoHtml = '<div class="sf-hero-banner">' +
        '<img src="' + _esc(photoUrl) + '" alt="' + (overlayText ? '' : _esc(name || _t('widget.tripStats.yourTrip', 'Your trip'))) + '" />' +
        '<div class="sf-hero-banner-text">' +
          (name ? '<div class="sf-hero-banner-name">' + _esc(name) + '</div>' : '') +
          (dest ? '<div class="sf-hero-banner-dest">' + _sfIco(_sfIcons.svgPin, '📍') + ' ' + _esc(dest) + '</div>' : '') +
        '</div>' +
      '</div>';
    } else {
      nameHtml = name ? '<div class="sf-hero-name">' + _esc(name) + '</div>' : '';
      destHtml = dest ? '<div class="sf-hero-dest">' + _sfIco(_sfIcons.svgPin, '📍') + ' ' + _esc(dest) + '</div>' : '';
    }
    var descHtml = desc ? '<div class="sf-hero-desc">' + _esc(desc) + '</div>' : '';

    var tagsHtml = '';
    if (tags.length) {
      tagsHtml = '<div class="sf-hero-tags">' + tags.slice(0, 8).map(function (tg) {
        return '<span class="sf-hero-tag">#' + _esc(String(tg)) + '</span>';
      }).join('') + '</div>';
    }

    var chips = [];
    var _sfIcons = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    var _sfIco = function (svg, fallback) { return (svg || fallback || ''); };
    // The trip's IDENTITY, in the order a walker reads it: what it was, when it
    // ran, then the plugin snapshots. User report: a stats-only trip's header
    // showed the name and a lone 🌤️ — "a bit dull", and the emoji said nothing
    // at all. Every chip is guarded by data the draft actually holds, so
    // nothing is fabricated (same rule as the stats cards).
    var actId = String(draft.activity || draft.activityName || '').trim();
    // "custom" is an ID, not a name: prefer the saved definition's name, and
    // capitalise whatever is left — a bare lowercase "custom" chip reads like an
    // internal value leaking into the UI (user report).
    var act = (actId === 'custom' && String(draft.customActivityName || '').trim())
      ? String(draft.customActivityName).trim()
      : actId;
    if (act) {
      act = act.charAt(0).toUpperCase() + act.slice(1);
      chips.push('<span class="sf-hero-chip">' + _sfIco(_sfIcons.svgFootprints, '🥾') + ' <b>' + _esc(act) + '</b></span>');
    }
    var when = String(draft.startDate || draft.date || '').trim();
    if (when) {
      var whenTxt = when;
      try {
        var wd = new Date(when);
        if (!isNaN(wd.getTime())) {
          whenTxt = wd.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
        }
      } catch (_) { /* keep the raw value the draft stored */ }
      chips.push('<span class="sf-hero-chip">' + _sfIco(_sfIcons.svgCalendar, '📅') + ' <b>' + _esc(whenTxt) + '</b></span>');
    }
    if (route.length) {
      chips.push('<span class="sf-hero-chip">' + _sfIco(_sfIcons.svgCompass, '🧭') + ' <b>' + route.length + '</b> ' + _t('widget.summary.waypoints', 'waypoints') + '</span>');
    }
    var w = draft.weather && typeof draft.weather === 'object' ? draft.weather : null;
    if (w) {
      var cur = w.current || w.now || (Array.isArray(w) ? w[0] : null) || {};
      var cond = cur.condition || cur.sky || w.condition || '';
      var temp = (cur.temp != null) ? String(cur.temp) : (cur.hi != null ? String(w.hi) : '');
      // A chip that says only "🌤️" is noise: it asserts weather the payload
      // does not have. Render it only when it carries a condition or a number.
      if (cond || temp) {
        var wxBits = [_sfIco(_sfIcons.svgCloud, '🌤️')];
        if (cond) wxBits.push(_esc(String(cond)));
        if (temp) wxBits.push('<b>' + _esc(temp) + _esc(String(w.tempUnit || '°C')) + '</b>');
        chips.push('<span class="sf-hero-chip">' + wxBits.join(' ') + '</span>');
      }
    }
    var p = draft.pitch && typeof draft.pitch === 'object' ? draft.pitch : null;
    if (p && (p.score != null || p.depart || p.camp)) {
      var pBits = [_sfIco(_sfIcons.svgCamp || _sfIcons.svgMountain, '⛺')];
      if (p.score != null) pBits.push(_t('widget.summary.pitch', 'Pitch') + ' <b>' + _esc(String(p.score)) + '/100</b>');
      if (p.depart) pBits.push(_t('widget.summary.bestDepart', 'Depart') + ' ' + _esc(String(p.depart)));
      if (p.camp) pBits.push(_t('widget.summary.bestCamp', 'Camp') + ' ' + _esc(String(p.camp)));
      chips.push('<span class="sf-hero-chip">' + pBits.join(' · ') + '</span>');
    }
    if (jdays.length) {
      // One day is a day: "1 journal days" (user report) is the plural key
      // printed unconditionally. Both locales carry both forms.
      var jLabel = jdays.length === 1
        ? _t('widget.summary.journalDay', 'journal day')
        : _t('widget.summary.journalDays', 'journal days');
      chips.push('<span class="sf-hero-chip">' + _sfIco(_sfIcons.svgBook, '📓') + ' <b>' + jdays.length + '</b> ' + _esc(jLabel) + '</span>');
    }
    var chipsHtml = chips.length ? '<div class="sf-hero-chips">' + chips.join('') + '</div>' : '';

    if (!photoHtml && !nameHtml && !descHtml && !destHtml && !tagsHtml && !chipsHtml) return '';

    return '<div class="sf-card sf-hero-card" style="--sf-acc:var(--accent,#06b6d4);">' +
      photoHtml +
      '<div class="sf-hero-inner">' + nameHtml + descHtml + destHtml + tagsHtml + chipsHtml + '</div>' +
      '</div>';
  }

  // ── Main mount ───────────────────────────────────────────────────────────

  function mountSummaryFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    _injectCSS();

    var state = _getTripState();
    // A FINISHED trip's summary is a review, not a live plan. The two surfaces
    // below are the live half of that distinction (see their call sites): the
    // Water & Food plan belongs to the planner's current picks, and the score's
    // breakdown link opens the live Score panel. Neither has anything to say
    // about a trip that is over, and both were reported as noise on the recap.
    var finished = state === 'complete';
    var draft = props.draft || _getDraft();
    // Finished-trip data source (user request): after globalFinishMission
    // the live draft key is cleared, so a COMPLETED trip re-sources its
    // card data from the newest archived history entry — the real
    // name/distance/ascent/duration of the just-finished trip — instead of
    // rendering demo placeholders.
    if (!draft && state === 'complete') {
      var archivedTrip = _getArchivedTrip();
      if (archivedTrip) draft = _archivedTripToDraft(archivedTrip);
    }
    // Real per-trip gear, and the subject is the PACK.
    //
    // THE FINISH RECORD FIRST (user report: the summary described a pack the trip
    // did not carry). `_sfPackedRows` reads the LIVE checklist, which the finish
    // teardown empties, then falls back to the closet — so a finished trip could
    // show the next trip's pack, or the closet as if it were carried, and its
    // dead weight could read "None" over a trip that had plenty. The entry's
    // `review.gear` is this trip's own pack, with its own used/worn facts.
    //
    // It was `draft.totalList` when the draft carried one and the user's full
    // gear CLOSET otherwise — and `totalList` is a field of the mission payload,
    // so a trip whose record does not carry one fell through to the closet and,
    // with a sparse closet, to nothing at all: the card rendered "0 items · No
    // gear items loaded" on a trip whose pack was full (user: "this empty").
    //
    // The order is deliberate:
    //   1. THE PACK, read through GearPackCore's seams (packed membership =
    //      checklist ∪ plan `packed` flags ∪ ghosts, resolved to real items so
    //      each row has a category and a weight). This is what the trip
    //      carried, and the card's own used / unused verdict reads the
    //      used-state beside it.
    //   2. The trip's recorded `totalList`, which is the only record a FINISHED
    //      trip has.
    //   3. The closet, unchanged and still last — a card about this trip that
    //      can describe gear the trip never carried is a bad fallback, but
    //      removing it outright would blank the card for a trip with no pack
    //      record at all, which is a worse regression than an over-broad list.
    //      The store comes first, then GearPackCore's own union (mission
    //      `totalList` ∪ owned closet, read through the repository) — asking
    //      only `appDataStore` left the card empty whenever that store was not
    //      the seam that held the closet, which is the "always says no gear
    //      items loaded" report.
    var gearRecord = (state === 'complete') ? _sfRecordGearRows() : null;
    var gearFromRecord = !!(gearRecord && gearRecord.length);
    var gearList = gearFromRecord ? gearRecord : _sfPackedRows();
    if (!gearFromRecord && !gearList.length && draft && Array.isArray(draft.totalList) && draft.totalList.length) {
      gearList = draft.totalList;
    }
    if (!gearList.length) {
      var _closet = _getGearList();
      gearList = Array.isArray(_closet) && _closet.length ? _closet : (_getGearItems() || []);
    }
    if (!Array.isArray(gearList)) gearList = [];

    // Plugin-owned cards are gated (user request): the Gear Performance
    // card needs the gearManager plugin (no gear data without it). Trip
    // Score is insights-owned (user request 2026-08): it derives from the
    // same advisories as Trip Insights & Warnings, so the `insights`
    // plugin toggle is the single gate — the same canonical gate the AT
    // hero ring + slot-score-at use. The weather plugin does NOT gate it
    // (the score's intensity-heuristic fallback keeps it meaningful with
    // weather off). Trip Stats is a base surface and always renders.
    var gearOn = _pluginEnabled('gearManager');
    var insightsOn = _pluginEnabled('insights');
    var scoreHtml = '';
    if (insightsOn) {
      if (state === 'complete') {
        // Completed trip: there is no live readiness left to measure, and
        // atComputeWeatherScore on a cleared draft falls back to the
        // intensity heuristic — that ring reads as demo data on a trip that
        // is already over (user report). Only a REAL score persisted on the
        // archived plan renders; otherwise the card is omitted and Trip
        // Stats carries the finished-trip recap.
        // The recorded number, wherever the entry stored it — the same list the
        // module owns, so a score under `missionParams` is not invisible here.
        var _finalRecorded = null;
        try {
          _finalRecorded = (typeof window !== 'undefined' && window.TripRecord && typeof window.TripRecord.recordedScore === 'function')
            ? window.TripRecord.recordedScore(draft)
            : ((draft && typeof draft.score === 'number') ? draft.score : null);
        } catch (_) { _finalRecorded = (draft && typeof draft.score === 'number') ? draft.score : null; }
        var finalScore = _validScore(_finalRecorded);
        if (finalScore != null) scoreHtml = _buildScoreRingHtml(finalScore, { finished: true });
      } else {
        var sc = _getScore(draft);
        scoreHtml = _buildScoreRingHtml(sc);
      }
    }
    var statsHtml = _buildStatsHtml(draft);
    // The trip's own consumables plan (user request: the water/food an overnight
    // or multi-day trip needs belongs on the trip's summary, per person and per
    // animal) — derived from the trip length + effort like every other surface,
    // not from a draft field nothing writes.
    // Hidden on a finished trip (user request). The plan this card prints is the
    // PLANNER's current pick list for the current crew and mode, so on a closed
    // trip it either restates the archived HNP record or has already moved with
    // today's config — and the recorded half is reachable through the trip's own
    // HNP review door. Nothing is deleted: the record still carries `review.hnp`.
    var consumablesHtml = finished ? '' : _buildConsumablesHtml(draft);
    var gearHtml = gearOn ? _hideCard(_buildGearHtml(gearList, { fromRecord: gearFromRecord })) : '';
    var headerHtml = _buildHeaderHtml(draft);
    // See _hideCard: the score card renders but never shows in the recap.
    if (scoreHtml) scoreHtml = _hideCard(scoreHtml);

    slotEl.innerHTML = '<div class="sf-panel" id="sf-panel">' +
      headerHtml + scoreHtml + statsHtml + consumablesHtml + gearHtml +
      '</div>';

    // Bind the rename repaint BEFORE the panel lookup below: a rename is a
    // re-read of the draft, not an interaction with the rendered cards, so it
    // must not depend on the markup this slot happens to expose.
    _bindRenameLiveSync(slotEl, props);

    // Wire "View breakdown" button
    var panel = slotEl.querySelector('#sf-panel');
    if (!panel) return;
    var detailBtn = panel.querySelector('#sf-detail-btn');
    if (detailBtn) {
      detailBtn.addEventListener('click', function () {
        if (typeof window.globalShowPanel === 'function') {
          try { window.globalShowPanel('score'); } catch (_) {}
        }
      });
    }

    _wireGearCard(panel);
    // A record cannot be live-synced: its rows are history, so a used-state
    // announcement from the Gear Pack modal must not repaint them.
    if (!gearFromRecord) _bindUsedStateLiveSync(slotEl, gearList);
  }

  // The card's own "Tag Low Utilization" action. Extracted so the live-sync
  // re-render can re-bind it: the card's innerHTML is replaced wholesale, and
  // a listener bound to the old node would die with it (the button would look
  // present and do nothing).
  function _wireGearCard(panel) {
    if (!panel || typeof panel.querySelector !== 'function') return;
    var tagBtn = panel.querySelector('#sf-tag-unused-closet');
    if (!tagBtn) return;
    tagBtn.addEventListener('click', function () {
      try {
        // The tagging itself is GearPackCore's, because the Edit Pack modal's
        // dead-weight companion offers the same action: two private copies of
        // "tag everything unused in the closet" is how they end up reading
        // different collections (store vs cache) or disagreeing about what
        // "already tagged" means. One owner, two callers.
        var tagResult = gearTagLowUtilization() || { tagged: 0, notInCloset: 0, planDerived: 0 };
        var flaggedCount = Number(tagResult.tagged) || 0;
        tagBtn.textContent = '✓ ' + (flaggedCount > 0
          ? _t('widget.tripStats.taggedCount', '{n} Items Tagged in Closet').replace('{n}', flaggedCount)
          : _t('widget.tripStats.alreadyTagged', 'Already Tagged in Closet'));
        tagBtn.style.color = '#10b981';
        tagBtn.style.borderColor = 'rgba(16, 185, 129, 0.4)';
        tagBtn.disabled = true;
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(
            _t('widget.tripStats.closetUpdated', 'Gear Closet Updated'),
            closetTagToastBody(_t, function (key, fallback, vars) {
              // The modal's `tFormat` shape, over this card's own bridge.
              var value = _t(key, fallback);
              Object.keys(vars || {}).forEach(function (name) {
                value = value.split('{' + name + '}').join(String(vars[name]));
              });
              return value;
            }, tagResult));
        }
      } catch (_) {}
    });
  }

  // ── Live sync: dead weight follows the Gear Pack modal ───────────────
  // The modal re-renders itself when an item is toggled; this card did not,
  // so the two surfaces stated different dead-weight totals until a full
  // panel remount (user report). GearPackCore announces `td:gear-used-changed`
  // from the ONE writer of the used-state map, so this card simply re-reads
  // and swaps its own node — the panel around it is never re-mounted, and the
  // trip header, score ring and stats keep their DOM (and any focus/scroll).
  var _usedSyncListener = null;
  var _usedSyncSlot = null;

  // A rename in the journal writes the canonical draft and announces
  // `trip:renamed`. This panel renders the banner name from that draft, so it
  // re-reads it on the announcement — otherwise the banner kept the old name
  // until the next panel mount. ONE listener for the panel's lifetime; a
  // re-mount only re-points it at the current slot/props.
  var _renameListener = null;
  var _renameSlot = null;
  var _renameProps = null;

  function _bindRenameLiveSync(slotEl, props) {
    if (!slotEl) return;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    _renameSlot = slotEl;
    _renameProps = props || {};
    if (_renameListener) return;
    _renameListener = function () {
      if (!_renameSlot) return;
      try { mountSummaryFull(_renameSlot, _renameProps); } catch (_) {}
    };
    try { window.addEventListener('trip:renamed', _renameListener); } catch (_) {}
  }

  function _unbindRenameLiveSync() {
    try {
      if (_renameListener && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('trip:renamed', _renameListener);
      }
    } catch (_) {}
    _renameListener = null;
    _renameSlot = null;
    _renameProps = null;
  }

  function _bindUsedStateLiveSync(slotEl, gearList) {
    _unbindUsedStateLiveSync();
    if (!slotEl || !gearList || !gearList.length) return;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    _usedSyncSlot = slotEl;
    _usedSyncListener = function () {
      try {
        var panel = slotEl.querySelector('#sf-panel');
        if (!panel) return;
        var card = panel.querySelector('[data-sf-gear-card]');
        if (!card) return;
        // Hidden like the card it replaces (see _hideCard) — the live-sync
        // repaint must not be the one path that un-hides it.
        var next = _hideCard(_buildGearHtml(gearList));
        var host = typeof document !== 'undefined' && document.createElement
          ? document.createElement('div') : null;
        if (!host) return;
        host.innerHTML = next;
        var fresh = host.firstElementChild || host.firstChild;
        if (!fresh || !card.parentNode) return;
        card.parentNode.replaceChild(fresh, card);
        _wireGearCard(panel);
      } catch (_) { /* a live re-read must never break the panel */ }
    };
    window.addEventListener('td:gear-used-changed', _usedSyncListener);
  }

  function _unbindUsedStateLiveSync() {
    try {
      if (_usedSyncListener && typeof window !== 'undefined' &&
          typeof window.removeEventListener === 'function') {
        window.removeEventListener('td:gear-used-changed', _usedSyncListener);
      }
    } catch (_) {}
    _usedSyncListener = null;
    _usedSyncSlot = null;
  }

  function unmountSummaryFull(slotEl) {
    // The used-state live-sync listener outlives the DOM it points at, so it
    // MUST be released here: without this, every mount/unmount cycle leaks a
    // window listener that keeps a detached slot (and its whole subtree)
    // alive, and a later toggle re-renders into a panel nobody can see.
    _unbindUsedStateLiveSync();
    _unbindRenameLiveSync();
    if (slotEl) slotEl.innerHTML = '';
  }

  var SummaryPanel = {
    id: 'summary',
    mount: function (slotEl, props) {
      return mountSummaryFull(slotEl, props);
    },
    unmount: function (slotEl) {
      return unmountSummaryFull(slotEl);
    },
    refresh: function (slotEl, props) {
      return mountSummaryFull(slotEl, props);
    }
  };

  if (typeof window !== 'undefined') {
    window.SummaryFullTemplate = null;
    window.mountSummaryFull = mountSummaryFull;
    window.unmountSummaryFull = unmountSummaryFull;
    window.SummaryPanel = SummaryPanel;

    if (window.globalRightInspector && typeof window.globalRightInspector.registerPanel === 'function') {
      try { window.globalRightInspector.registerPanel('summary', SummaryPanel); } catch (_) {}
    }

    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('SummaryFull', {
        mount: mountSummaryFull,
        unmount: unmountSummaryFull
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountSummaryFull, unmountSummaryFull, SummaryPanel };
