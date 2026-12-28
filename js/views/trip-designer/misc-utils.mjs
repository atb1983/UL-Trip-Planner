/* misc-utils.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 *
 * i18n: dynamic strings resolve through the shared runtime resolver in
 * js/i18n-bridge.mjs, which reads the app's persisted locale
 * (localStorage.td_locale). This file used to carry two inline copies that
 * selected the locale from `window.i18nCurrentLocale` — a global nothing
 * writes — so the Spanish reset labels were unreachable.
 */
import { resolveText } from '../../i18n-bridge.mjs';
import { readForecast } from '../../offline-readiness.mjs';
// The declared client cache policy — the ONE registry for a method's TTL. The
// fetch below mirrors its payload into the sibling entry the prefill and the
// Offline & freshness card read, and that mirror must carry the SAME declared
// TTL as the entry it copies (never a second, hand-written number).
import { ttlFor } from '../../rpc-cache-policy.mjs';

// ── Shared escaping / identity helpers ──────────────────────────────
// These four lived in the retired Surprise Me modal, which happened to be the
// only module that defined them while the preset popover and the crew renderers
// were their real callers. They belong here, with the other shared helpers, so
// deleting a surface can never delete an escaping primitive out from under the
// ones that remain.
globalThis._tdPopEsc = function _tdPopEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};;

globalThis._tdMemberId = function _tdMemberId(m) {
  // Normalize the member id across shapes: CrewPanel members carry
  // memberId (exp-*/prt-*), legacy designer entries carried id. Name is the
  // last-resort key (self entry: '__self__' → name).
  return m.memberId || m.id || m.name;
};;

globalThis._tdEsc = function _tdEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};;

globalThis._tdSafeBg = function _tdSafeBg(bg) {
  if (typeof bg !== 'string') return '';
  var trimmed = bg.trim();
  if (!trimmed) return '';
  if (trimmed.indexOf('linear-gradient(') !== 0 && trimmed.indexOf('radial-gradient(') !== 0) return '';
  if (/["'\\<]/.test(trimmed)) return '';
  return trimmed;
};;

globalThis.tdSyncPluginSections = function tdSyncPluginSections(canvasEl, state, opts) {
  if (!canvasEl) return;
  var teamOn = tdIsPluginEnabled('adventureTeam');
  var mapOn = tdIsPluginEnabled('map');
  // NOTE: tdIsPluginEnabled is the storage-level check (mirrors how
  // adventureTeam/map gate here). Activities are a core feature, so the What
  // section is never hidden by a plugin flag.
  var who = canvasEl.querySelector('#td-sec-who');
  if (who) who.style.display = teamOn ? '' : 'none';
  // User request: Surprise Me + the recommended WHEN (start/duration)
  // chips are BASE-plugin features (always on) — they no longer depend on
  // the Discovery extension, so they are never hidden here (previously
  // gated on plugin_discovery).
  // User request: the Load-a-route feature is map-owned — a saved route
  // can only be created/edited on the In-App Map. When the map plugin is
  // off, hide the whole route bar (Load trigger + applied chip) AND the
  // route picker drawer so the designer shows nothing map-related. Both
  // are styled to no-op the legacy button width/margin leaks, so a plain
  // display:none toggle is safe and reversible on re-enable.
  var routeBar = canvasEl.querySelector('#td-route-bar');
  if (routeBar) {
    routeBar.style.display = mapOn ? '' : 'none';
    // The pills live in the always-hidden input layer, so there is no chain
    // surface for this switch to stand down any more (user request
    // 2026-11-18): the road in the route panel carries the places, and it is
    // not map-owned.
  }
  // The header's Load route trigger is map-owned too: a saved route lives in
  // the In-App Map, so with the plugin off the trigger must not stay in the
  // Where header while its route bar and picker are gone.
  var routeOpen = canvasEl.querySelector('#td-route-open');
  if (routeOpen) {
    if (routeOpen.classList && typeof routeOpen.classList.toggle === 'function') {
      routeOpen.classList.toggle('td-plugin-off', !mapOn);
    } else {
      routeOpen.style.display = mapOn ? '' : 'none';
    }
  }
  var routePicker = canvasEl.querySelector('#td-route-picker');
  if (routePicker) routePicker.style.display = mapOn ? '' : 'none';
  var cacheReadiness = canvasEl.querySelector('#td-cache-readiness');
  if (cacheReadiness && !mapOn) cacheReadiness.hidden = true;
  // Trip Map Preview cards (canvas + inspector) are also map-owned: with
  // the In-App Map extension off the designer shows no map surfaces.
  var canvasMapCard = canvasEl.querySelector('#td-canvas-map-card');
  if (canvasMapCard) canvasMapCard.style.display = mapOn ? '' : 'none';
  var inspMapCard = (typeof document !== 'undefined') ? document.getElementById('td-insp-map-card') : null;
  if (inspMapCard) inspMapCard.style.display = mapOn ? '' : 'none';
  // Conditions Preview card is weather-owned: show only when weather plugin is enabled.
  var weatherOn = tdIsPluginEnabled('weather');
  var canvasEnvCard = canvasEl.querySelector('#td-canvas-env');
  if (canvasEnvCard) canvasEnvCard.style.display = weatherOn ? '' : 'none';
  // Astronomy cards have separate owners: Skyline controls the sun-path
  // card, while Lunar controls the phase card. Keep these gates independent
  // so turning off one plugin never leaves the other card visible or
  // accidentally hides the weather Conditions card.
  var skylineOn = tdIsPluginEnabled('sky');
  var sunCard = canvasEl.querySelector('#td-env-sun-card');
  if (sunCard) sunCard.style.display = skylineOn ? '' : 'none';
  var lunarOn = tdIsPluginEnabled('lunar');
  var lunarCard = canvasEl.querySelector('#td-env-lunar-card');
  if (lunarCard) lunarCard.style.display = lunarOn ? '' : 'none';
  // The 🪄 Recommended start/duration WHEN chips derive their "safest
  // departure" from the weather forecast — weather-owned. With the weather
  // plugin off there is no forecast to recommend from, so hide both chips
  // (user request); the NOW/TODAY/TOMORROW + duration presets remain.
  var recStartChip = canvasEl.querySelector('.td-when-chip[data-start-segment="recommended"]');
  if (recStartChip) recStartChip.style.display = weatherOn ? '' : 'none';
  var recDurationChip = canvasEl.querySelector('.td-when-chip[data-duration-days="recommended"]');
  if (recDurationChip) recDurationChip.style.display = weatherOn ? '' : 'none';
  // Hidden Who section keeps the canonical 'solo' default only when no
  // crew is selected yet; a live toggle-off preserves the user's crew so
  // re-enabling restores it (crew simply isn't counted while off).
  if (state && !teamOn && !state.crew) state.crew = 'solo';
  // Repopulate the roster (idempotent): keeps the hidden Who section ready
  // for re-enable and refreshes selection after a live plugin toggle.
  if (typeof tdRenderCrewMembers === 'function') tdRenderCrewMembers(canvasEl);
  tdRenumberSections(canvasEl);
  // The ideas row + banner follow the Trip Ideas plugin gate on every sync
  // (the gate may not exist at first paint, so mount cannot decide it once).
  if (typeof tdApplyIdeasGate === 'function') {
    if (tdApplyIdeasGate(canvasEl) === 'on' && typeof tdRenderSuggestedPresets === 'function') {
      tdRenderSuggestedPresets(canvasEl);
    }
  }
  // Quick presets are activity-aware: re-render the suggested chips when
  // the user's available-activity set changes (activities plugin toggle or
  // a per-activity flag flipped in Preferences) so a live toggle reflects
  // immediately — same-tab via the globalApplyPlugins wrap below, cross-tab
  // via the storage listener. Signature-compared to skip pointless rebuilds
  // (and the transient picked-chip highlight) when nothing relevant changed.
  // Skipped on the mount-time call ({ refresh: false }) — deferred init
  // renders the chips once; the sandbox also asserts an exact chip count.
  var isMountSync = !!(opts && opts.refresh === false);
  var availSig = ['walk', 'hike', 'cycle', 'run'].map(function (a) {
    return a + ':' + tdActivityAvailable(a);
  }).join(',') + '|custom:' + tdActivityAvailable('custom');
  if (!isMountSync && availSig !== canvasEl._tdLastAvailSig) {
    canvasEl._tdLastAvailSig = availSig;
    if (typeof tdRenderSuggestedPresets === 'function') tdRenderSuggestedPresets(canvasEl);
  }
  if (!(opts && opts.refresh === false)) {
    tdRefreshCompletion(canvasEl, state);
    if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
  }
};;

globalThis.tdReadTripHistory = function tdReadTripHistory() {
  try {
    var raw = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem('trip_dialed_pastLogs_cache') : null;
    if (!raw) return null;
    var logs = JSON.parse(raw);
    if (!Array.isArray(logs) || !logs.length) return null;

    function _num(v) {
      var n = Number(v);
      return isFinite(n) && n > 0 ? n : 0;
    }
    function _pickDist(l, mp) {
      var cands = [
        l && l.distance, l && l.distanceKm, l && l.km, l && l.tripDistance,
        mp && mp.distance, mp && mp.distanceKm, mp && mp.km, mp && mp.tripDistance
      ];
      for (var ci = 0; ci < cands.length; ci++) {
        var n = _num(cands[ci]);
        if (n > 0) return n;
      }
      return 0;
    }
    function _pickName(l) {
      var cands = [l && l.title, l && l.name, l && l.tripName, l && l.locationName];
      for (var ni = 0; ni < cands.length; ni++) {
        var s = (cands[ni] == null) ? '' : String(cands[ni]).trim();
        if (s) return s;
      }
      return '';
    }

    // Count activities + learn per-activity patterns from completed trips.
    var actCounts = {};
    var totalDays = 0;
    var crewCounts = {};
    var activityProfiles = {};
    for (var i = 0; i < logs.length; i++) {
      var l = logs[i];
      var mp = (l && l.missionParams && typeof l.missionParams === 'object') ? l.missionParams : {};
      var act = String(mp.activity || l.activity || '').toLowerCase().trim();
      var days = (typeof mp.durationDays === 'number') ? mp.durationDays : _num(l.durationDays);
      var crew = String(mp.crew || l.crew || '').trim();
      var dist = _pickDist(l, mp);
      var nm = _pickName(l);

      if (act) actCounts[act] = (actCounts[act] || 0) + 1;
      if (days > 0) totalDays += days;
      if (crew) crewCounts[crew] = (crewCounts[crew] || 0) + 1;

      if (act) {
        var prof = activityProfiles[act];
        if (!prof) {
          prof = activityProfiles[act] = {
            count: 0, totalDays: 0, daysCount: 0,
            totalDistance: 0, distCount: 0,
            names: [], nameCounts: {}, recentDistances: []
          };
        }
        prof.count += 1;
        if (days > 0) { prof.totalDays += days; prof.daysCount += 1; }
        if (dist > 0) {
          prof.totalDistance += dist; prof.distCount += 1;
          if (prof.recentDistances.length < 12) prof.recentDistances.push(dist);
        }
        if (nm) {
          var nkey = nm.toLowerCase();
          prof.nameCounts[nkey] = (prof.nameCounts[nkey] || 0) + 1;
          if (prof.nameCounts[nkey] === 1 && prof.names.length < 12) prof.names.push(nm);
        }
      }
    }

    for (var ap in activityProfiles) {
      if (!Object.prototype.hasOwnProperty.call(activityProfiles, ap)) continue;
      var p = activityProfiles[ap];
      p.avgDuration = p.daysCount > 0 ? Math.max(1, Math.round(p.totalDays / p.daysCount)) : 0;
      p.avgDistance = p.distCount > 0 ? (p.totalDistance / p.distCount) : 0;
      delete p.totalDays; delete p.daysCount; delete p.totalDistance; delete p.distCount;
    }

    var topActivity = '';
    var topActCount = 0;
    for (var a in actCounts) {
      if (actCounts[a] > topActCount) { topActivity = a; topActCount = actCounts[a]; }
    }
    var avgDuration = logs.length > 0 ? Math.round(totalDays / logs.length) : 2;
    var topCrew = '';
    var topCrewCount = 0;
    for (var c in crewCounts) {
      if (crewCounts[c] > topCrewCount) { topCrew = c; topCrewCount = crewCounts[c]; }
    }
    // `activityCounts` is the frequency map the adaptive suggestions weight
    // by (the quick preset chips' ORDER and Surprise Me's activity pick);
    // topActivity/topActivityCount are the single-winner summary of it.
    // `activityProfiles` adds learned per-activity patterns (avg distance/
    // duration, recent names) for more tailored idea suggestions.
    return {
      topActivity: topActivity, topActivityCount: topActCount, activityCounts: actCounts,
      avgDuration: avgDuration || 2,
      topCrew: topCrew || 'solo', topCrewCount: topCrewCount, crewCounts: crewCounts,
      tripCount: logs.length,
      activityProfiles: activityProfiles
    };
  } catch (_) { return null; }
};;

/**
 * Discovery place names — the third source of the adaptive suggestions'
 * destination pool (after saved routes and favourite places). The feed's own
 * store, `td_discovery_places`, is owned by the Discovery panel and holds
 * `{ name, category, lat, lon, … }` rows; only the names are of interest here,
 * and a junk/waypoint label is never offered as a destination.
 */
globalThis.tdReadDiscoverySuggestionNames = function tdReadDiscoverySuggestionNames() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    var raw = window.localStorage.getItem('td_discovery_places');
    if (!raw) return [];
    var arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    var names = [];
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      var name = (p && typeof p.name === 'string') ? p.name.trim() : '';
      if (!name) continue;
      if (typeof tdIsJunkWaypointName === 'function' && tdIsJunkWaypointName(name)) continue;
      if (names.indexOf(name) >= 0) continue;
      names.push(name);
    }
    return names;
  } catch (_) { return []; }
};;

/**
 * The ONE destination pool behind the adaptive suggestions (the quick preset
 * chips and Surprise Me alike): saved routes first — they carry a measured
 * distance, so a suggestion that lands on one can state the real length —
 * then favourite places, then discovered places. Deduped by name
 * (case-insensitively) and junk-filtered by the same rule the pool's sources
 * use. Every entry is a REAL place the user has stored: there is deliberately
 * no placeholder, because both surfaces only pre-fill the form with the user's
 * own data — a suggestion with no place left in the pool simply carries no
 * destination.
 *
 * `distance` is 0 when the source has none (favourites and discoveries are
 * names, not routes), which the shape tuner reads as "scale from the
 * archetype's own pace".
 */
// The THEME Inspiration would print on a place — the same field chain its own
// formatPlace() walks (tags → category → region), so a chip's theme and the
// Inspiration hero's tag can never disagree about the same saved place.
// A place TYPE is not a theme. Saved places and discoveries frequently store
// `category: 'Location'` (or 'Place' / 'Other'), and printing that on every
// chip made the whole suggestion row say "Location · Walk · 1d …" — the type
// word the destination field already implies. Generic type words resolve to
// no theme, so the chip falls back to its own idea badge instead.
var _TD_GENERIC_PLACE_THEMES = {
  location: 1, place: 1, places: 1, other: 1, 'my location': 1,
  ubicación: 1, ubicacion: 1, lugar: 1, lugares: 1, otro: 1, otros: 1
};
function _tdPlaceThemeIsGeneric(theme) {
  var v = String(theme || '').trim().toLowerCase();
  return !!_TD_GENERIC_PLACE_THEMES[v];
}
function _tdPlaceTheme(p) {
  if (!p || typeof p !== 'object') return '';
  var tags = Array.isArray(p.tags) ? p.tags.filter(function (t) {
    return typeof t === 'string' && !!t.trim() && !_tdPlaceThemeIsGeneric(t);
  }) : [];
  var fallback = p.category || p.region || '';
  if (_tdPlaceThemeIsGeneric(fallback)) fallback = '';
  var theme = tags.length ? tags.slice(0, 2).join(' · ') : fallback;
  return String(theme || '').trim();
}
globalThis.tdPlaceThemeIsGeneric = _tdPlaceThemeIsGeneric;

// name (lowercased) → theme, for the places the suggestion row may dress chips
// with. Read from the same keys Inspiration's getPlaces() feeds from; saved
// routes carry no theme (a route is a measurement, not a place idea).
globalThis.tdReadSuggestionPlaceThemes = function tdReadSuggestionPlaceThemes() {
  var themes = {};
  var keys = ['td_favourite_places', 'td_discovery_places'];
  for (var k = 0; k < keys.length; k++) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) continue;
      var raw = window.localStorage.getItem(keys[k]);
      if (!raw) continue;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) continue;
      for (var i = 0; i < arr.length; i++) {
        var p = arr[i];
        var name = (p && typeof p.name === 'string') ? p.name.trim() : '';
        if (!name) continue;
        var key = name.toLowerCase();
        if (themes[key]) continue;
        var theme = _tdPlaceTheme(p);
        if (theme) themes[key] = theme;
      }
    } catch (_) { /* malformed storage: no themes, chips keep their shape */ }
  }
  return themes;
};

globalThis.tdReadSuggestionDestinationPool = function tdReadSuggestionDestinationPool() {
  var pool = [];
  var seen = {};
  var themes = (typeof tdReadSuggestionPlaceThemes === 'function') ? tdReadSuggestionPlaceThemes() : {};
  function _push(name, distance, theme) {
    var n = (typeof name === 'string') ? name.trim() : '';
    if (!n) return;
    if (typeof tdIsJunkWaypointName === 'function' && tdIsJunkWaypointName(n)) return;
    var key = n.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    pool.push({
      name: n,
      distance: (typeof distance === 'number' && distance > 0) ? distance : 0,
      theme: String(theme || themes[key] || '').trim()
    });
  }
  var routes = (typeof tdReadSavedSuggestionRoutes === 'function') ? tdReadSavedSuggestionRoutes() : [];
  for (var r = 0; r < routes.length; r++) {
    _push(routes[r] && routes[r].name, routes[r] && routes[r].distance);
  }
  var favourites = (typeof tdReadFavouriteSuggestionNames === 'function') ? tdReadFavouriteSuggestionNames() : [];
  for (var f = 0; f < favourites.length; f++) _push(favourites[f], 0);
  var discovered = (typeof tdReadDiscoverySuggestionNames === 'function') ? tdReadDiscoverySuggestionNames() : [];
  for (var d = 0; d < discovered.length; d++) _push(discovered[d], 0);
  // The home base is the LAST source, and the row's own note has promised
  // home-base ideas all along — but the pool only read routes, favourites and
  // discoveries, so a reader with a home base and nothing saved got "ideas
  // build on your home base and saved places" while every chip said "pick a
  // place" (user report 2026-11-13). Saved places stay the better idea: the
  // home base only fills an otherwise empty pool, never displaces one.
  if (pool.length === 0 && typeof tdGetAvailableUserLocation === 'function') {
    var home = null;
    try { home = tdGetAvailableUserLocation(); } catch (_) { home = null; }
    var homeName = home && (home.locationName || home.name);
    // A coordinate pair is not a place name the chip can show.
    if (homeName && typeof tdLooksLikeCoords === 'function' && tdLooksLikeCoords(homeName)) homeName = '';
    var _before = pool.length;
    _push(homeName, 0, '');
    // Marked so the row can dress EVERY idea with it: one base is not one
    // destination, it is the place all the local ideas start from.
    if (pool.length > _before) pool[pool.length - 1].home = true;
  }
  return pool;
};;

/* ── Sticky-bar trip facts the Gear Manager will act on ───────────────────
 *
 * The deploy bar's "Next:" caption promised weather + forecast only. Two facts
 * the user has already entered change what the pack will contain, and the user
 * asked to be told about them there: an OVERNIGHT plan adds sleep/shelter gear,
 * and a PET companion adds their own kit. Both notices are gated on the Gear
 * Manager plugin — with it off there is no pack to promise, so saying "we will
 * add sleep gear" would describe a surface the user cannot open.
 *
 * The decisions live here (pure over `state` + the crew roster) rather than in
 * the renderer, so the bar and any future surface read ONE rule. */
function _tdStickyMemberId(m) {
  if (!m || typeof m !== 'object') return '';
  var id = m.id || m.memberId || m.uid || m._id || '';
  return String(id || '').trim();
}
function _tdStickyMemberIsPet(m) {
  if (!m || typeof m !== 'object') return false;
  if (m.isPet === true || m.pet === true) return true;
  var kind = String(m.type || m.kind || m.species || m.category || '').trim().toLowerCase();
  if (kind === 'pet' || kind === 'animal' || kind === 'dog' || kind === 'cat') return true;
  // A pet member created by the Crew editor carries its own size field, and
  // no person row does — a reliable shape signal when the type word is absent.
  if (m.petSize || m.pet_size) return true;
  return false;
}
function _tdStickyPetComing(state) {
  if (!state) return false;
  if (state.petComing === true || state.dogComing === true || state.hasPet === true) return true;
  // Which roster members are actually on THIS trip. `crew` is the storage
  // encoding ('solo' or a comma-joined id list); an array is accepted too.
  var selected = [];
  var raw = state.crew;
  if (Array.isArray(raw)) selected = raw.map(function (x) { return String(x || '').trim(); }).filter(Boolean);
  else {
    var txt = String(raw || '').trim();
    if (txt && txt !== 'solo') selected = txt.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }
  if (!selected.length) return false;
  var members = [];
  try {
    members = (typeof tdReadCrewMembers === 'function') ? (tdReadCrewMembers() || []) : [];
  } catch (_) { members = []; }
  for (var i = 0; i < members.length; i++) {
    var id = _tdStickyMemberId(members[i]);
    if (id && selected.indexOf(id) !== -1 && _tdStickyMemberIsPet(members[i])) return true;
  }
  return false;
}
function _tdStickyGearManagerOn() {
  var ids = ['gearManager', 'gearpack', 'gear'];
  for (var i = 0; i < ids.length; i++) {
    try {
      if (typeof tdIsPluginEnabled === 'function' && tdIsPluginEnabled(ids[i])) return true;
      if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function'
          && window.globalIsPluginEnabled(ids[i])) return true;
    } catch (_) { /* try the next id / reader */ }
  }
  return false;
}
/**
 * Notice keys the deploy bar should state, in display order: 'overnight' then
 * 'pet'. Empty without the Gear Manager, and empty for the facts the trip does
 * not have. `opts.gearOn` overrides the plugin probe (tests / previews).
 */
globalThis.tdStickyNextNotices = function tdStickyNextNotices(state, opts) {
  var out = [];
  if (!state) return out;
  var gearOn = (opts && typeof opts.gearOn === 'boolean') ? opts.gearOn : _tdStickyGearManagerOn();
  if (!gearOn) return out;
  var overnight = state.durationSource === 'overnight' || state.tripType === 'overnight'
    || state.duration === 'overnight';
  if (overnight) out.push('overnight');
  if (_tdStickyPetComing(state)) out.push('pet');
  return out;
};

globalThis.tdInlineHostHidden = function tdInlineHostHidden(canvasEl, id) {
  var host = canvasEl.querySelector(id);
  if (!host) return true;
  return !!(host.getAttribute && host.getAttribute('hidden') !== null);
};;

globalThis.tdSetInlineHostVisible = function tdSetInlineHostVisible(canvasEl, id, visible) {
  var host = canvasEl.querySelector(id);
  if (!host) return;
  if (visible) {
    if (host.removeAttribute) host.removeAttribute('hidden');
    if (host.classList) host.classList.add('open');
  } else {
    if (host.setAttribute) host.setAttribute('hidden', '');
    if (host.classList) host.classList.remove('open');
  }
};;

globalThis.tdSetDistanceValue = function tdSetDistanceValue(canvasEl, km) {
  if (!canvasEl) return;
  if (canvasEl._tdDistanceApi && typeof canvasEl._tdDistanceApi.setValue === 'function') {
    canvasEl._tdDistanceApi.setValue(typeof km === 'number' ? km : 0);
  }
  tdRefreshDetailPillLabels(canvasEl);
};

/* Programmatic elevation-gain setter — the twin of tdSetDistanceValue, used
   by the draft-restore and form-clear paths. `m` is METRES. NaN/undefined is
   normalised to 0 (the picker's floor, "a flat walk") rather than left to
   become a string in the range input. */
globalThis.tdSetAscentValue = function tdSetAscentValue(canvasEl, m) {
  if (!canvasEl) return;
  var v = (typeof m === 'number' && isFinite(m) && m >= 0) ? m : 0;
  if (canvasEl._tdElevationApi && typeof canvasEl._tdElevationApi.setValue === 'function') {
    canvasEl._tdElevationApi.setValue(v);
  }
  tdRefreshDetailPillLabels(canvasEl);
};;

globalThis.tdCountdownLabel = function tdCountdownLabel(iso) {
  if (!iso) return '';
  var diffMs = new Date(iso).getTime() - Date.now();
  if (!isFinite(diffMs) || diffMs <= 0) return '';
  var s = Math.floor(diffMs / 1000);
  if (s < 60) return Math.max(1, s) + 's';
  var m = Math.floor(s / 60);
  if (m < 60) return m + 'm';
  var h = Math.floor(m / 60);
  if (h < 24) return h + 'h';
  var d = Math.floor(h / 24);
  if (d < 30) return d + 'd';
  return Math.floor(d / 30) + 'mo';
};;

globalThis.tdEnsureDepartureTicker = function tdEnsureDepartureTicker() {
  if (tdDepartureTickerHandle !== null) return;
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
  // A background tab throttles this interval to about once a minute, so a start
  // that passed while the designer sat in another tab would be noticed late.
  // Repaint on return instead of waiting for the next tick. The latch rides the
  // function object (not a new window global) so the ownership gates stay
  // exactly as they are.
  try {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function'
        && !tdEnsureDepartureTicker.__visibilityWired) {
      tdEnsureDepartureTicker.__visibilityWired = true;
      document.addEventListener('visibilitychange', function () {
        try {
          if (typeof document.visibilityState === 'string' && document.visibilityState !== 'visible') return;
          var _visCanvas = (typeof document.querySelector === 'function') ? document.querySelector('#shell-canvas') : null;
          if (!_visCanvas) return;
          var _visState = (typeof tdGetState === 'function') ? tdGetState() : null;
          if (typeof tdRefreshWhenSummary === 'function') tdRefreshWhenSummary(_visCanvas);
          if (typeof tdRefreshHeroStart === 'function') tdRefreshHeroStart(_visCanvas, _visState);
          if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(_visCanvas, _visState);
        } catch (_) { /* best-effort repaint */ }
      });
    }
  } catch (_) { /* no document: the interval still runs */ }
  globalThis.tdDepartureTickerHandle = setInterval(function () {
    try {
      var nodes = document.querySelectorAll('#td-hero-start-count');
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        var badge = node.closest ? node.closest('#td-hero-start') : null;
        if (!badge || badge.hidden || !badge.isConnected) continue;
        var isoEl = node.__tdCountdownIso;
        if (!isoEl) continue;
        var label = tdCountdownLabel(isoEl);
        if (!label) {
          node.textContent = '';
          node.hidden = true;
          delete node.__tdCountdownIso;
          // THE START JUST WENT PAST while the designer was open (user request:
          // "if trip designer selected start date and time is now in the past,
          // we should say so … detect that dynamically"). A disappearing
          // countdown is not that statement: the hero pill has to say it, the
          // Fix affordance has to appear, and a past start stops counting as a
          // filled required field (required.mjs reads tdWhenStartIsPast). So
          // repaint the three surfaces that own those answers, once — the
          // marker is deleted above, so the next tick skips this node.
          try {
            var _pastCanvas = (node.closest && typeof node.closest === 'function')
              ? (node.closest('#shell-canvas') || node.closest('#tripdesigner-view')) : null;
            if (_pastCanvas) {
              var _pastState = (typeof tdGetState === 'function') ? tdGetState() : null;
              if (typeof tdRefreshWhenSummary === 'function') tdRefreshWhenSummary(_pastCanvas);
              if (typeof tdRefreshHeroStart === 'function') tdRefreshHeroStart(_pastCanvas, _pastState);
              if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(_pastCanvas, _pastState);
            }
          } catch (_) { /* the pill keeps whatever its last paint said */ }
          continue;
        }
        node.hidden = false;
        node.textContent = label;
      }
    } catch (_) { /* best-effort */ }
  }, 1000);
};;

globalThis.tdStopDepartureTicker = function tdStopDepartureTicker() {
  if (tdDepartureTickerHandle !== null) {
    try { clearInterval(tdDepartureTickerHandle); } catch (_) {}
    globalThis.tdDepartureTickerHandle = null;
  }
};;

globalThis.tdResolveBadgeText = function tdResolveBadgeText(key, fallback) {
  if (typeof window === 'undefined' || !window.i18nDict) return fallback;
  try {
    const locale = (window.__tripDesignerLocale) || 'en';
    const entry = window.i18nDict[key];
    return (entry && (entry[locale] || entry.en)) || fallback;
  } catch (_) { return fallback; }
};;

/* A geocode is the one async step before the weather RPC. When it never
 * answers — or rejects — the fetch's in-flight marker must still be cleared, or
 * the header ↻ reads as permanently busy and every press looks dead (user
 * report: "the refresh button do not work"). Bounded, and the settle it
 * triggers is the same one every other outcome uses. */
var TD_FORECAST_SETTLE_TIMEOUT_MS = 20000;
// Per-fetch identity for that watchdog. Module scope, NOT a window global: this
// is bookkeeping private to the fetch, not a bridge any other surface reads.
var _tdForecastFetchSeq = 0;

/**
 * The source pill's text for the forecast card.
 *
 * One reader for both places this card stamps the pill (the throttle path and
 * the fetch path). It said "Live · Refreshed" unconditionally, so a developer
 * rehearsing the Mock source read Live over synthetic data — a claim about where
 * the numbers came from, stated wrongly. The source itself is read through its
 * owner (`getWeatherSource`); only the badge copy differs here.
 */
function _tdForecastBadgeText() {
  var mock = false;
  try {
    mock = typeof window !== 'undefined' && typeof window.getWeatherSource === 'function'
      && window.getWeatherSource() === 'mock';
  } catch (_) { /* no source bridge — the live wording is the safe default */ }
  return mock
    ? tdResolveBadgeText('designer.insp.forecast.mockRefreshed', 'Mock · Refreshed')
    : tdResolveBadgeText('designer.insp.forecast.refreshed', 'Live · Refreshed');
}

globalThis.tdFetchRealForecast = function tdFetchRealForecast(inspRoot, state, forceRefresh, cacheOnly) {
  if (typeof window === 'undefined') return;
  if (!state.origin) return;

  // Notify every mounted Conditions Preview surface after this shared fetch
  // completes. The Active Trip can prime weather before the Briefing panel
  // mounts, so the panel cannot rely on the bridge's one-time event alone;
  // it also needs the designer refresh path to broadcast its result.
  var emitWeatherUpdated = function () {
    try {
      if (typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('weather:updated'));
        window.dispatchEvent(new window.CustomEvent('td:weather-updated'));
      }
    } catch (_) {}
  };

  // Resolve the exact location payload — when the trip start is the user's
  // home location (by name or by coords), send the known home coordinates
  // so the provider returns the correct weather instead of failing to
  // geocode a bare label like "My Location".
  var locPayload = tdResolveForecastLocation(state);
  if (!locPayload) return;

  // ── Throttle: only fetch if location changed OR data is stale (>5h) ──
  // An explicit user Refresh (forceRefresh) always bypasses this gate — the
  // button must hit the API even for a location fetched minutes ago, never
  // answer from the previous payload (user report: refresh served cache).
  var locKey = (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload.lat + ',' + locPayload.lon).toLowerCase();
  var now = Date.now();
  var STALE_MS = 5 * 60 * 60 * 1000; // 5 hours in milliseconds
  if (!forceRefresh && locKey === window.__tdForecastOrigin && window.__tdForecastFetchTime && (now - window.__tdForecastFetchTime) < STALE_MS) {
    // Location unchanged and data is still fresh — skip the RPC.
    // Still update the source pill to show data was previously fetched.
    if (window.__tdLastWeatherData) {
      var fcSource = (inspRoot && inspRoot.querySelector) ? inspRoot.querySelector('[data-bind="insp-fc-source"]') : null;
      if (fcSource) fcSource.textContent = _tdForecastBadgeText();
    }
    window.__tdForecastFetched = true;
    return;
  }

  // Reset the fetched flag so tests can poll it. It doubles as the fetch's
  // in-flight marker (`tdForecastIsLoading`): `false` is set HERE and true in
  // every settle path below, so the Conditions card can tell "a fetch is
  // travelling" apart from "nothing has been fetched yet" (undefined).
  window.__tdForecastFetched = false;
  // The OUTCOME of this fetch, on the fetch's own bookkeeping — the same rule
  // the in-flight marker follows: cleared when a fetch starts, written by every
  // settle path, never a state someone has to remember to clear. The Conditions
  // card reads it to SAY that a manual Refresh did not land (user report: "I
  // click on refresh and nothing happens" — a failed fetch used to repaint the
  // exact sentence that was there before the click, which is indistinguishable
  // from a dead control). Keyed by the SELECTED location, not by the resolved
  // payload: the origin geocode below writes coordinates back onto the trip, so
  // the payload key changes under this fetch while the user's selection does
  // not — the error must follow the selection the user is looking at.
  var failureSelKey = (typeof tdEnvSelectedLocKey === 'function')
    ? tdEnvSelectedLocKey(state) : '';
  window.__tdForecastError = null;
  // One settle path for every outcome, so the loading state can never outlive
  // the fetch that set it: a FAILED fetch used to skip the repaint entirely,
  // which would have left a newly added loading state on screen for good.
  // Every settle also ANNOUNCES itself: this fetch can only resolve the one
  // card it finds by id (#td-canvas-env), while the same template is mounted
  // under surface-unique ids — the Briefing mounts #td-briefing-env. A settle
  // that was not announced left that instance on the "Fetching conditions…"
  // frame painted when the fetch started, permanently on the failure paths
  // (they emitted nothing) — user report 2026-11-17. The success and failure
  // paths now both announce, so every mounted Conditions surface repaints
  // through its own listener and the strip reports the real outcome.
  var settleForecast = function () {
    window.__tdForecastFetched = true;
    try {
      if (typeof tdRefreshEnvironmentPreview === 'function') tdRefreshEnvironmentPreview(null, state, envCard);
    } catch (_) { /* best-effort repaint */ }
    emitWeatherUpdated();
  };
  // Record a fetch that did NOT produce a forecast for the selected place.
  // `reason` is for diagnostics/console forensics, never for copy: the card
  // states one sentence whichever way it failed (a network error, a place that
  // could not be geocoded, a missing RPC bridge).
  var failForecast = function (reason) {
    window.__tdForecastError = {
      reason: reason || 'fetch',
      selKey: failureSelKey,
      locKey: locKey,
      at: Date.now(),
    };
  };
  var envCard = null;
  try {
    // Do NOT clear the previous real payload while the new fetch flies: a
    // failed or pending refresh must not blank the env card — the AT live
    // bridge may have just published real data for the same place (user
    // report: env grid empty even though the active trip / forecast widget
    // showed real weather). The env card's tdEnvHasForecastFor key check
    // already prevents a payload for ANOTHER place from masquerading (it
    // renders honest dashes on a key mismatch), so retaining the old payload
    // is safe and never misleading; a successful fetch still overwrites it.
    // The card this fetch paints, resolved ONCE and then passed EXPLICITLY to
    // every repaint below. The inspector root we were handed wins over the
    // document root because the Conditions card template is mounted by more than
    // one host (the designer and the Briefing panel) while `#td-canvas-env` is an
    // id every instance shares — a document-root lookup paints whichever one the
    // document happens to return first.
    envCard = (inspRoot && inspRoot.querySelector) ? inspRoot.querySelector('#td-canvas-env') : null;
    if (!envCard && typeof document !== 'undefined' && document.querySelector) {
      envCard = document.querySelector('#td-canvas-env');
    }
    if (envCard) { envCard.classList.remove('td-env-loaded'); tdRefreshEnvironmentPreview(null, state, envCard); }
    // Pre-fill the SELECTED location's forecast synchronously from the device
    // copy (AppCache / warm client cache), so the Conditions Preview fills
    // instantly — including when the user swaps forecast-location chips, where
    // the place they came back to is usually already cached and the card must
    // not blank out for a round trip (user request: "if we already have the data
    // (it is cached) we should see the forecast when swapping between days or
    // locations without delay or flickering"). The RPC below still fires on
    // purpose: it refreshes __tdLastWeatherData, populates the inspector
    // forecast-glance cells (tdSetRealForecastCells), and sets the throttle keys
    // — skipping it would leave those surfaces stale.
    var prefill = (typeof tdPrefillForecastForLocation === 'function')
      ? tdPrefillForecastForLocation(state)
      : (typeof tdPrefillHomeWeather === 'function' ? tdPrefillHomeWeather(state) : null);
    if (prefill) {
      window.__tdLastWeatherData = prefill;
      if (prefill && typeof prefill === 'object') prefill._fetchedAt = Date.now();
      // Book the throttle keys for the prefill too, so the freshness banner
      // knows the cached payload IS for the currently-selected location
      // (otherwise it would read "No forecast yet" right after a home hit).
      window.__tdForecastOrigin = locKey;
      window.__tdForecastFetchTime = Date.now();
      tdRefreshEnvironmentPreview(null, state, envCard);
      if (typeof tdRefreshRecommendedWithWeather === 'function') tdRefreshRecommendedWithWeather(state);
      if (typeof emitWeatherUpdated === 'function') emitWeatherUpdated();
    }
    // CACHE-ONLY (user request 2026-11-19): swapping the forecast location
    // paints the trip places' cached copies — the ones Create trip wrote for
    // every location — and stops here. It never reaches the RPC below; only
    // the explicit Refresh control passes forceRefresh and refetches. A place
    // with no device copy leaves the card's own "No forecast cached — tap
    // Refresh" state untouched, which is the honest answer to a read.
    if (cacheOnly) {
      if (window.__tdLastWeatherData) window.__tdForecastFetched = true;
      settleForecast();
      return;
    }
    // Guard: API + cachedRpc must be available (not all envs have the RPC
    // bridge; without cachedRpc the call below would throw synchronously,
    // killing the whole fetch chain and leaving the Conditions card stuck on
    // the "No forecast" strip with no way to recover).
    if (typeof window.API !== 'object' || typeof window.API.rpc !== 'function' ||
        typeof window.cachedRpc !== 'function') {
      failForecast('no-bridge');
      settleForecast();
      return;
    }
    // Fire the RPC — same signature as FloatingWeatherWidget._fetch(). A
    // manual Refresh sets forceRefresh so cachedRpc bypasses its AppCache TTL
    // AND (via the method's forwardForceRefresh policy) flips the positional
    // forceRefresh arg the server reads, so the server's own weather cache is
    // bypassed too — a refresh always means a real API call.
    // No explicit ttl: the DECLARED policy for the weather reads (6h) is what
    // keeps the forecast available offline. A 900s override here used to write
    // the SAME AppCache entry every surface reads, so 15 minutes after a designer
    // fetch the entry lost its purge race and `cachedRpc`'s offline fallback
    // (AppCache.peek) had nothing left to serve — the trip's own forecast fell
    // out of the device copy hours before its policy said it should. Planning
    // freshness is unaffected: the ↻ Refresh action force-refreshes through this
    // path (forwardForceRefresh also bypasses the server cache).
    // A NAME-only payload is not callable: the weather methods take an object and
    // the server rejects a string ("expected object, received string" → HTTP 400,
    // which left the card on placeholder values with no error surfaced — user
    // report). `tdResolveForecastPayloadArgs` geocodes the name once, writes the
    // coordinates back onto the trip state (so this fetch and every later cache
    // key describe the same place) and answers null when no coordinates can be
    // established — in which case NO call is made and nothing is invented.
    //
    // It answers SYNCHRONOUSLY whenever the coordinates are already known (which
    // is nearly always), so the RPC still starts in this tick and every
    // fetch-before-assert caller — the suite included — sees it immediately; the
    // promise shape exists only for the geocode that a bare name needs.
    var _rpcArgs = null;
    var _argsOrP = (typeof tdResolveForecastPayloadArgs === 'function')
      ? tdResolveForecastPayloadArgs(state)
      : locPayload;
    var _fire = function (args) {
      _rpcArgs = args;
      // No coordinates for a name-only place: nothing was asked, so nothing can
      // have been answered — the card says the fetch failed rather than silently
      // re-stating the guidance the user just acted on.
      if (!args) { failForecast('no-place'); settleForecast(); return null; }
      // ONE call carries both halves of the forecast.
      //
      // This seam used to fire `getCurrentWeather` and then a second
      // `getWeatherForecast` purely to merge `days[]` onto the payload — because
      // the current-weather shape is flattened and deliberately omits the day
      // rows. But the FORECAST payload already holds everything the card needs:
      // `current` (the very object getCurrentWeather flattens into its top level)
      // and `days`. So the second call bought no fact the first did not carry, and
      // cost a round trip per location — and TWO provider calls on every ↻ Refresh,
      // because forceRefresh bypasses the server cache for both.
      //
      // `tdMapWeatherToPreviewShape` re-shapes it to the FLAT payload every
      // consumer of `__tdLastWeatherData` and the inspector's forecast-glance
      // cells reads (temp / feel / wind / humidity / rain / uvi / condition /
      // sunrise… plus days), so the contract those surfaces hold is unchanged.
      //
      // No `ttl` override on the call: the DECLARED policy for the weather reads
      // (6h, js/rpc-cache-policy.mjs) is what keeps the forecast available offline.
      var FC_METHOD = 'getWeatherForecast';
      try {
        // 'auto', not 'live': the app's picked source answers (a developer
        // rehearsing the Mock provider must see the scenario they chose here
        // too — this card hardcoding 'live' kept it on the real forecast).
        return window.cachedRpc(FC_METHOD, args, 'auto', false, { forceRefresh: !!forceRefresh })
          .then(function (res) {
          var flat = null;
          if (res && typeof res === 'object' && !res.error) {
            flat = (typeof tdMapWeatherToPreviewShape === 'function')
              ? tdMapWeatherToPreviewShape(res, (typeof tdEnvSelectedLocLabel === 'function')
                  ? tdEnvSelectedLocLabel(state) : '')
              : null;
          }
          // The payload must carry a real current reading: a shape without one is
          // not a forecast for this place, and publishing it would blank the card
          // it was fetched for (the honest half of the old `res && !res.error`
          // check, which accepted `{}` and published an empty payload).
          if (flat && typeof flat.temp === 'number') {
            window.__tdForecastError = null;
            if (typeof tdSetRealForecastCells === 'function') tdSetRealForecastCells(inspRoot, flat);
            // Update source pill to show it's real data.
            var fcSource = (inspRoot && inspRoot.querySelector) ? inspRoot.querySelector('[data-bind="insp-fc-source"]') : null;
            if (fcSource) fcSource.textContent = _tdForecastBadgeText();
            // Honest age: a cache hit or the offline fallback resolves through this
            // same handler, and stamping the wall clock made a 5h-old payload read
            // "Updated just now" (user request: the card must be able to say the
            // forecast is outdated). The store entry's own ts is the truth — and the
            // entry is the one THIS call read (the method just called), not the
            // sibling the mirror below is written under, whose ts is this fetch by
            // construction and would report "just now" for a cache-served payload.
            try {
              var storeRead = readForecast(args, { method: FC_METHOD });
              var storeTs = (storeRead && typeof storeRead.ts === 'number') ? storeRead.ts : null;
              if (storeTs !== null && storeTs < Date.now() - 1000) {
                flat._storeTs = storeTs;
              } else {
                // The entry this call read is fresh (or unreadable), so any
                // `_storeTs` riding on the payload describes a DIFFERENT, older
                // copy — the offline fallback stamped it before this read.
                // Keeping it made a just-refreshed forecast render "Stale"
                // until the payload aged out of the cache.
                delete flat._storeTs;
              }
            } catch (_) { /* age enrichment is best-effort */ }
            flat._fetchedAt = Date.now();
            // Store for use by the Environment Preview card. `days` rides along, so
            // the multi-day window aggregate (user request: every Conditions metric
            // as a range) is stated by THIS one repaint instead of waiting for a
            // second call to land.
            window.__tdLastWeatherData = flat;
            // Mirror the same payload into the `getCurrentWeather` entry — the one
            // `tdPrefillForecastForLocation` reads to make a location/day swap
            // instant (user request: no delay, no flickering), and the one the
            // Offline & freshness card measures for THIS place. ONE RPC therefore
            // keeps ONE entry per place per method and no reader is starved by the
            // consolidation. A local write, never a second call, under THAT method's
            // own declared TTL so the mirror cannot outlive the entry it copies.
            try {
              var mirrorTtl = ttlFor('getCurrentWeather');
              if (mirrorTtl && window.AppCache && typeof window.AppCache.put === 'function') {
                window.AppCache.put('getCurrentWeather', args, flat, mirrorTtl);
                // A NAME-only place is keyed by its NAME everywhere the card reads
                // it back (`tdPrefillForecastForLocation` reads the string key),
                // while this fetch had to geocode it first and would otherwise
                // write ONLY the coordinate entry — so swapping back to a place the
                // user had already fetched found nothing and re-geocoded, showing
                // "no forecast" over data the device actually held (user report:
                // "it is not caching it correctly"). One extra local write, same
                // payload, same declared TTL: the entry the read asks for.
                if (typeof locPayload === 'string' && locPayload.trim()) {
                  window.AppCache.put('getCurrentWeather', locPayload.trim(), flat, mirrorTtl);
                }
              }
            } catch (_) { /* best-effort — the forecast entry still serves the swap */ }
            // Update throttling bookkeeping.
            window.__tdForecastOrigin = locKey;
            window.__tdForecastFetchTime = now;
            // Refresh the env card with real temperature AND the day window.
            tdRefreshEnvironmentPreview(null, state, envCard);
            // Keep the 🛡️ Recommended departure in step with the fresh forecast.
            if (typeof tdRefreshRecommendedWithWeather === 'function') tdRefreshRecommendedWithWeather(state);
            // The settle below announces the outcome once; emitting here too
            // would repaint every Conditions surface twice per success.
          }
          settleForecast();
        })
          .catch(function () {
          // Silent fallback: pseudo-random values already rendered — but the
          // FAILURE is recorded, so a manual Refresh over good data still reports
          // that this attempt did not land.
          failForecast('network');
          settleForecast();
        });
      } catch (_) {
        failForecast('network');
        settleForecast();
        return null;
      }
    };
    // Sync when the coordinates are known, deferred only for the geocode.
    if (_argsOrP && typeof _argsOrP.then === 'function') {
      // The deferred branch is the one that can stall: a geocode that rejects
      // (offline, unknown place, provider down) used to skip every settle path,
      // leaving the in-flight marker at `false` for good — the header ↻ then read
      // as permanently busy and each press was a dead click. Both paths below
      // settle THIS fetch and nothing else: the rejection is recorded like any
      // other failure, and the bounded watchdog covers a promise that never
      // resolves at all. A late success still repaints when it lands.
      _tdForecastFetchSeq += 1;
      var fetchSeq = _tdForecastFetchSeq;
      var watchdog = setTimeout(function () {
        if (_tdForecastFetchSeq !== fetchSeq) return;      // a newer fetch owns the marker
        if (window.__tdForecastFetched !== false) return;  // already settled
        failForecast('timeout');
        settleForecast();
      }, TD_FORECAST_SETTLE_TIMEOUT_MS);
      try { if (watchdog && typeof watchdog.unref === 'function') watchdog.unref(); } catch (_) {}
      _argsOrP.then(_fire).catch(function () {
        failForecast('geocode');
        settleForecast();
      });
    } else _fire(_argsOrP);
  } catch (_) {
    // A fetch must ALWAYS settle: an unexpected throw after the in-flight
    // marker was set (prefill/render/helper bug, sync RPC throw) would
    // otherwise leave `__tdForecastFetched === false` forever and the refresh
    // CTA spinning with no way to recover (user report: newly created trip).
    failForecast('error');
    settleForecast();
  }
};;

/**
 * Is a forecast fetch travelling RIGHT NOW?
 *
 * `__tdForecastFetched` is the fetch's own bookkeeping — reset to `false`
 * exactly when a fetch starts, set `true` in every settle path (success,
 * failure, already-fresh, no RPC bridge) — so `=== false` (never merely
 * falsy, which is also the never-fetched state) means one is in flight. The
 * Conditions card reads THIS to show its loading state instead of the "hit
 * Refresh" guidance while the fetch it started is still travelling (user
 * report: a brief "Hit Refresh to fetch conditions for Waypoint 2." when
 * swapping forecast locations).
 */
globalThis.tdForecastIsLoading = function tdForecastIsLoading() {
  return typeof window !== 'undefined' && window.__tdForecastFetched === false;
};;

globalThis.tdSetRealForecastCells = function tdSetRealForecastCells(inspRoot, data) {
  if (typeof data.temp === 'number') {
    tdInspSetText(inspRoot, 'insp-fc-high', Math.round(data.temp + 5) + '°C');
    tdInspSetText(inspRoot, 'insp-fc-low', Math.round(data.temp - 8) + '°C');
  }
  if (typeof data.wind === 'number') {
    tdInspSetText(inspRoot, 'insp-fc-wind', Math.round(data.wind) + ' km/h');
  }
  // Rain% not in the slim RPC payload — overwrite the pseudo-random value
  // so the user doesn't see fake data next to real cells.
  tdInspSetText(inspRoot, 'insp-fc-rain', 'n/a');
  if (data.sunrise && typeof data.sunrise === 'string') {
    tdInspSetText(inspRoot, 'insp-fc-sunrise', data.sunrise);
  }
  if (data.sunset && typeof data.sunset === 'string') {
    tdInspSetText(inspRoot, 'insp-fc-sunset', data.sunset);
  }
};;

globalThis.tdPseudoHash = function tdPseudoHash(s) {
  var hash = 0;
  for (var i = 0; i < s.length; i++) { hash = ((hash << 5) - hash) + s.charCodeAt(i); hash |= 0; }
  return Math.abs(hash);
};;

globalThis.tdPseudoTime = function tdPseudoTime(hash, sunIndex) {
  var base = sunIndex === 0 ? 360 : 1080; // minutes from midnight: 06:00 or 18:00
  var offset = (hash % 120) - 60;          // ±60 min
  var mins = base + offset;
  var hh = Math.floor(mins / 60) % 24;
  var mm = mins % 60;
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
};;

globalThis.tdClock = function tdClock(mins) {
  var h = Math.floor(mins / 60) % 24;
  var m = mins % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
};;

globalThis.tdRecTipPlacement = function tdRecTipPlacement(anchorRect, tipW, tipH, vw) {
  var centerX = anchorRect.left + anchorRect.width / 2;
  var left = Math.max(tipW / 2 + 8, Math.min(centerX, vw - tipW / 2 - 8));
  var aboveTop = anchorRect.top - tipH - 8;
  if (aboveTop >= 8) {
    return { left: left, top: aboveTop, transform: 'translate(-50%, -100%)' };
  }
  return { left: left, top: anchorRect.bottom + 8, transform: 'translate(-50%, 0)' };
};;

globalThis.tdPlaceRecTip = function tdPlaceRecTip(tip, anchorEl) {
  if (!tip || !tip.style || !anchorEl || typeof anchorEl.getBoundingClientRect !== 'function') return;
  var doc = (typeof document !== 'undefined') ? document : null;
  var win = (typeof window !== 'undefined') ? window : null;
  var r = anchorEl.getBoundingClientRect();
  var tipRect = (typeof tip.getBoundingClientRect === 'function') ? tip.getBoundingClientRect() : null;
  var tipW = (tipRect && tipRect.width) ? tipRect.width : (tip.offsetWidth || 300);
  var tipH = (tipRect && tipRect.height) ? tipRect.height : (tip.offsetHeight || 80);
  var vw = (win && win.innerWidth) || (doc && doc.documentElement && doc.documentElement.clientWidth) || 0;
  var p = tdRecTipPlacement(r, tipW, tipH, vw);
  tip.style.left = p.left + 'px';
  tip.style.top = p.top + 'px';
  tip.style.transform = p.transform;
};;

globalThis.tdRemainingDaylightMinutes = function tdRemainingDaylightMinutes(sun, startDate) {
  if (!sun || !startDate) return null;
  var d = new Date(startDate);
  if (isNaN(d.getTime())) return null;
  var startMin = d.getHours() * 60 + d.getMinutes();
  return Math.max(0, sun.sunset - Math.max(startMin, sun.sunrise));
};;

globalThis.tdDarknessRemainingMinutes = function tdDarknessRemainingMinutes(sun, startDate) {
  if (!sun || !startDate) return null;
  var d = new Date(startDate);
  if (isNaN(d.getTime())) return null;
  var startMin = d.getHours() * 60 + d.getMinutes();
  if (startMin < sun.sunrise) return sun.sunrise - startMin;
  if (startMin >= sun.sunset) return (sun.sunrise + 1440) - startMin;
  return 0;
};;

globalThis.tdEstimateWeight = function tdEstimateWeight(state) {
  if (!state.activity) return 0;
  // Rough heuristic: activity base + days * per-day + crew multiplier.
  // Base weights align with the 4 canonical activities (Config.mjs).
  var base = { walk: 3.5, hike: 5, run: 2.5, cycle: 4 }[state.activity] || 5;
  var perDay = state.durationDays ? (state.durationDays * 0.8) : 0;
  var crewMult = state.crew === 'team' ? 1.6 : 1;
  return Math.round((base + perDay) * crewMult * 10) / 10;
};;

globalThis.tdShowResetCancel = function tdShowResetCancel(btn) {
  tdClearResetCancel(btn); // remove any stale cancel element
  var cancel = document.createElement('span');
  cancel.className = 'td-reset-cancel';
  cancel.setAttribute('data-td-reset-cancel', '1');
  cancel.textContent = ' ' + tdResolveBadgeText('designer.action.cancel', '\u00d7 Cancel');
  cancel.addEventListener('click', function (ev) {
    ev.stopPropagation();
    tdClearResetConfirm(btn);
  });
  btn.parentNode && btn.parentNode.insertBefore(cancel, btn.nextSibling);
};;

globalThis.tdClearResetConfirm = function tdClearResetConfirm(btn) {
  if (!btn) return;
  if (btn._tdResetConfirmTimer) { clearTimeout(btn._tdResetConfirmTimer); btn._tdResetConfirmTimer = null; }
  btn.classList.remove('confirm-mode');
  btn.removeAttribute('data-confirm-i18n');
  if (btn.dataset) btn.dataset.tdResetConfirming = '0';
  btn.textContent = resolveText('designer.action.reset', '\u21BB Reset');
  tdClearResetCancel(btn);
};;

globalThis.tdClearResetCancel = function tdClearResetCancel(btn) {
  if (!btn || !btn.parentNode) return;
  var existing = btn.parentNode.querySelector('[data-td-reset-cancel]');
  if (existing) existing.parentNode.removeChild(existing);
};;

globalThis.handleResetClick = function handleResetClick(canvasEl, btn) {
  if (!canvasEl || !btn) return;
  var RESET_CONFIRM_LABEL_FALLBACK = '\u26A0 Click again to confirm';
  if (btn.dataset && btn.dataset.tdResetConfirming === '1') {
    if (btn._tdResetConfirmTimer) clearTimeout(btn._tdResetConfirmTimer);
    tdClearResetConfirm(btn);
    resetDraft(canvasEl);
    return;
  }
  if (btn._tdResetConfirmTimer) clearTimeout(btn._tdResetConfirmTimer);
  btn.classList.add('confirm-mode');
  btn.setAttribute('data-confirm-i18n', 'designer.action.reset.confirm');
  if (btn.dataset) btn.dataset.tdResetConfirming = '1';
  btn.textContent = resolveText('designer.action.reset.confirm', RESET_CONFIRM_LABEL_FALLBACK);

  // Show a cancel link next to the confirm button.
  tdShowResetCancel(btn);

  btn._tdResetConfirmTimer = setTimeout(function () {
    if (!btn.isConnected) return; // Q7: orphan-timer safety
    tdClearResetConfirm(btn);
  }, RESET_CONFIRM_WINDOW_MS);
};;

globalThis.tdHydrateCustomPack = function tdHydrateCustomPack(canvasEl, state) {
  if (!canvasEl) return;
  var pack = canvasEl.querySelector('#td-custom-pack');
  var nameInput = canvasEl.querySelector('#td-custom-name');
  var intensitySeg = canvasEl.querySelector('#td-custom-intensity');
  var isCustom = state && state.activity === 'custom';
  if (pack) {
    pack.hidden = !isCustom;
  }
  if (!isCustom) return;
  if (nameInput) nameInput.value = state.customActivityName || '';
  if (intensitySeg && state.customIntensity) {
    var opts = intensitySeg.querySelectorAll('.td-int-opt');
    for (var io = 0; io < opts.length; io++) {
      var match = opts[io].getAttribute('data-intensity') === state.customIntensity;
      opts[io].classList.toggle('active', match);
      opts[io].setAttribute('aria-checked', String(match));
    }
  }
};;

// The roadmap's steps, read from the chain's own pills in travel order: a
// filled pill contributes its label, an empty one contributes nothing. Pure on
// purpose — the strip is drawn from it, and its shape is assertable without a
// browser (see preset-theme.tests.js).
globalThis.tdRoadmapSteps = function tdRoadmapSteps(pills) {
  var out = [];
  for (var i = 0; i < (pills || []).length; i++) {
    var pill = pills[i];
    if (!pill) continue;
    var filled = true;
    if (pill.classList && typeof pill.classList.contains === 'function') {
      filled = pill.classList.contains('filled');
    }
    var textEl = (typeof pill.querySelector === 'function') ? pill.querySelector('.td-pill-text') : null;
    var label = (textEl && textEl.textContent) ? String(textEl.textContent).trim() : '';
    if (!filled || !label) continue;
    out.push({ label: label, target: pill });
  }
  return out;
};

// Where each measured leg ENDS: legs[] skips zero-length gaps, so a leg index is
// not a point index. Returns one entry per point — 0 for the start and for any
// point a skipped gap left unlabelled — so the roadmap can state "distance from
// the point above" without guessing an alignment (user request 2026-11-18).
globalThis.tdLegByPoint = function tdLegByPoint(pointCount, legs, legEnds) {
  var out = [];
  var n = Math.max(0, Number(pointCount) || 0);
  for (var i = 0; i < n; i++) out.push(0);
  for (var li = 0; li < (legs || []).length; li++) {
    var at = Number((legEnds || [])[li]);
    var km = Number(legs[li]);
    if (isFinite(at) && at > 0 && at < n && isFinite(km) && km > 0) out[at] = km;
  }
  return out;
};

// Distance FROM THE START at each point, for the stop rows (user request
// 2026-11-18: "in that row we need to add the distance from starting point").
// Cumulative, unlike tdLegByPoint's per-leg figure, and built from the same
// measured legs the total sums.
globalThis.tdDistanceByPoint = function tdDistanceByPoint(pointCount, legs, legEnds) {
  var out = [];
  var n = Math.max(0, Number(pointCount) || 0);
  var run = 0;
  var byPoint = (typeof tdLegByPoint === 'function') ? tdLegByPoint(n, legs, legEnds) : null;
  for (var i = 0; i < n; i++) {
    if (byPoint && i > 0) run += Number(byPoint[i]) || 0;
    out.push(run);
  }
  return out;
};
