/**
 * BriefingPanel.mjs — inspector-slote panel for the 📋 Briefing rail tab.
 * ======================================================================
 *
 * Shows a comprehensive trip briefing in the right inspector slot:
 *   1. Route Map       — origin → destination with distance/duration
 *   2. Sun             — sunrise/sunset for trip start date
 *   3. Conditions Preview — the full reusable component (window bridge),
 *      mounted in place of a data-conditions-preview slot marker
 *   4. Lunar & Celestial— moon phase & illumination, best stargazing night
 *   5. Quick Risks     — severity-badged advisories (HIGH/MED/LOW)
 *
 * Has an overview → detail drill-down pattern (detail view replaces
 * overview when a section is tapped, back button returns to overview).
 *
 * Reads trip draft from localStorage (td_shell_designer_draft) and
 * enriches with live weather + lunar data when available.
 *
 * IMPORTS: none, and that is a BUILD constraint, not a style choice. This file
 * is INLINED by an include directive, and `server/build-legacy-pipeline.js`
 * strips the `import` lines of an inlined include (deliberately — some included
 * files carry Node built-ins that would crash the browser). An `import` added
 * here therefore passes every test and every build and vanishes from the served
 * bundle: measured, see `npm run audit:inlined-imports`. Reach a shared module
 * through its sanctioned `window.*` bridge instead — this panel uses
 * `window.CardToggle`. Note the panels that DO import (MapPanel, the widget
 * modules) are not inlined, so "other panels here import" is not evidence here.
 *
 * Panel contract: { mount(slotEl, props), unmount(), refresh() }
 */

var BRIEFING_PANEL_ID = 'briefing';

// ── Helpers ──────────────────────────────────────────────────────────────

// HTML-text escape for user-controlled values crossing into innerHTML
// (the recommended-times row escapes depart/camp strings — a draft
// date/time can carry arbitrary text).
function _brEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── i18n seam ───────────────────────────────────────────────────────────
// The panel is a legacy include boundary with no _t/globalT usage of its own,
// so its pre-bridge companion fallback rendered English for `es` users even
// though the canonical component it stands in for is localized (audit
// 2026-09). Resolve the same flat keys the component uses, in the same order
// (globalT → window.i18nDict → English fallback), so both renderers agree.
function _brLocale() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var s = window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    }
  } catch (_) {}
  return 'en';
}

// Which readiness blockers name a SINGLE remedy, and the `data-br-blocker-action`
// value each one carries. The canonical component owns this table and this
// panel asks it, so the pre-bridge fallback markup below and the component's own
// markup cannot disagree about which blockers are controls. Ask the component
// first; fall back to the same two entries only when it is not loaded.
function _brBlockerActions() {
  try {
    if (typeof window !== 'undefined' && window.TripDialerCompanionCard
        && typeof window.TripDialerCompanionCard.blockerActions === 'object'
        && window.TripDialerCompanionCard.blockerActions) {
      return window.TripDialerCompanionCard.blockerActions;
    }
  } catch (_) {}
  return { route: 'fix-start', sos: 'emergency', weather: 'weather-warnings', gear: 'gear-checklist' };
}

// Perform a blocker's action — the ONE resolver, shared with the Active Trip
// host and owned by the canonical component. Both hosts had their own switch
// (and the Active Trip one had none, so its button opened the Trip Dialer over
// the editor it promised), which is the drift this seam removes.
// Perform an ON-TRAIL card action (Weather panel / Hydration panel / SOS
// dialog) — the ONE resolver, owned by the canonical component for the same
// reason _brRunBlockerAction is: two hosts, one switch. The local fallback
// covers a boot where the component is not loaded, and it opens the same three
// destinations through the same seams the widgets themselves use.
function _brRunTrailAction(action) {
  try {
    if (typeof window !== 'undefined' && window.TripDialerCompanionCard
        && typeof window.TripDialerCompanionCard.runTrailAction === 'function') {
      return window.TripDialerCompanionCard.runTrailAction(action);
    }
  } catch (_) {}
  try {
    if (typeof window === 'undefined') return false;
    if (action === 'trail-weather') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        try { if (window.globalOpenWidgetFullPanel('Forecast')) return true; } catch (_) { /* fall through */ }
      }
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function'
          && typeof window.mountForecastFull === 'function') {
        window.globalRightInspector.mountPanel('ForecastFull');
        return true;
      }
      return false;
    }
    if (action === 'trail-water') {
      // The PANEL, not the full widget: the widget's dashboard body is the meal
      // plan, and a water action that opened it would land on a meal overview.
      // The panel's hero carries the estimate AND the plan.
      if (typeof window.globalShowPanel === 'function') {
        try { if (window.globalShowPanel('hydration-and-nutrition')) return true; } catch (_) { /* fall through */ }
      }
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function'
          && typeof window.HydrationAndNutritionTrackerPanel === 'object') {
        window.globalRightInspector.mountPanel('hydration-and-nutrition');
        return true;
      }
      return false;
    }
    if (action === 'trail-sos' && typeof window.atOpenEmergencySetup === 'function') {
      window.atOpenEmergencySetup();
      return true;
    }
  } catch (_) {}
  return false;
}

function _brRunBlockerAction(action) {
  try {
    if (typeof window !== 'undefined' && window.TripDialerCompanionCard
        && typeof window.TripDialerCompanionCard.runBlockerAction === 'function') {
      return window.TripDialerCompanionCard.runBlockerAction(action);
    }
  } catch (_) {}
  if (action === 'fix-start') {
    try {
      if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
        window.tdFixPastStart();
        return true;
      }
    } catch (_) {}
    return false;
  }
  if (action === 'emergency') {
    try {
      if (typeof window !== 'undefined' && typeof window.atOpenEmergencySetup === 'function') {
        window.atOpenEmergencySetup();
      }
    } catch (_) {}
    return true;
  }
  if (action === 'gear-checklist') {
    // The SAME destination the footer's "Gear pack" row opens: the
    // gear-checklist panel, where the pack is packed AND confirmed.
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('gear-checklist');
        return true;
      }
      if (typeof window !== 'undefined' && window.globalRightInspector
          && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('gear-checklist');
        return true;
      }
    } catch (_) {}
    return false;
  }
  if (action === 'weather-warnings') {
    // The SAME destination the footer's warnings row opens (user request:
    // "this should open the same as when we press #at-footer-warn-btn"), with
    // the row's own fallbacks — never a second copy of the hazards dialog.
    try {
      if (typeof window !== 'undefined' && typeof window.atReviewHazards === 'function') {
        window.atReviewHazards();
        return true;
      }
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        if (window.globalOpenWidgetFullPanel('Insights')) return true;
      }
      if (typeof window !== 'undefined' && typeof window.globalScrollToInsights === 'function') {
        window.globalScrollToInsights('med');
        return true;
      }
    } catch (_) {}
    return false;
  }
  return false;
}

function _brT(key, fallback, vars) {
  var out = (fallback != null) ? fallback : key;
  try {
    if (typeof window !== 'undefined') {
      var resolved = false;
      if (typeof window.globalT === 'function') {
        var g = window.globalT(key);
        if (typeof g === 'string' && g && g !== key) { out = g; resolved = true; }
      }
      if (!resolved && window.i18nDict && window.i18nDict[key]) {
        var entry = window.i18nDict[key];
        if (entry && typeof entry === 'object') out = (entry[_brLocale()] || entry.en) || out;
        else if (typeof entry === 'string') out = entry;
      }
    }
  } catch (_) {}
  if (vars && typeof out === 'string') {
    for (var vk in vars) {
      if (vars.hasOwnProperty(vk)) out = out.split('{' + vk + '}').join(String(vars[vk]));
    }
  }
  return out;
}

function _brReadDraft() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    // A briefing describes a TRIP, and a trip exists only once CREATE TRIP was
    // pressed (created-trip marker contract, js/views/trip-designer/draft.mjs).
    if (typeof window.tdReadCreatedDraft === 'function') return window.tdReadCreatedDraft();
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return null;
    var d = JSON.parse(raw);
    if (!d || typeof d !== 'object' || !d.origin) return null;
    var created = (typeof window.tdDraftIsCreated === 'function')
      ? window.tdDraftIsCreated(d)
      : (d.created === true || (d.created === undefined && typeof d.savedAt === 'string'));
    return created ? d : null;
  } catch (_) {}
  return null;
}

// The shared place-name/coordinate seams, from their ONE owner
// (RouteUiHelpers — js/route-ui-helpers.mjs, loaded before this panel by
// index-shell.html). This panel used to answer "is this origin a name or a
// coordinate?" with its own regex, and to hand the weather service the raw
// `origin` LABEL as the place to look up — so a trip whose start point was
// picked by coordinates asked the forecast for "38.9840,-3.9298" and every
// pillar fell back to placeholders. A missing bridge keeps the old local
// reading rather than inventing a name.
function _brPlaceSeams() {
  try {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    return (RH && typeof RH.tripPlaceLabel === 'function') ? RH : null;
  } catch (_) { return null; }
}

/**
 * Extract coordinates for the briefing, prioritising:
 *   1. Trip draft originLat / originLon (explicit fields)
 *   2. Trip draft originObj lat/lon (the picker's object entry)
 *   3. Trip draft origin parsed as "lat, lon" string (shared parser)
 *   4. Home location from localStorage (fallback)
 */
function _brReadCoords() {
  // Try trip draft's explicit lat/lon fields first.
  var draft = _brReadDraft();
  if (draft) {
    if (typeof draft.originLat === 'number' && typeof draft.originLon === 'number') {
      return { lat: draft.originLat, lon: draft.originLon };
    }
    // The picker's object entry, which `orderedTripPoints` reads ahead of the
    // label too — a draft that carries only this was resolving to nothing.
    if (draft.originObj && typeof draft.originObj.lat === 'number'
        && typeof draft.originObj.lon === 'number') {
      return { lat: draft.originObj.lat, lon: draft.originObj.lon };
    }
    // Try parsing origin as "lat, lon" string — the shared parser, so this
    // panel cannot disagree with the rest of the app about what a coordinate
    // label is (its own copy matched a narrower range and separator set).
    var RH = _brPlaceSeams();
    var pair = (RH && typeof RH.coordinatePair === 'function')
      ? RH.coordinatePair(draft.origin) : null;
    if (pair) return { lat: pair.lat, lon: pair.lon };
  }
  // Fall back to home coordinates.
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) {}
  return null;
}


// Compute lunar phase for a given date
function _brMoonPhase(date) {
  try {
    var ref = Date.UTC(2024, 0, 11, 11, 57, 0);
    var tripMs = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var daysSince = (tripMs - ref) / 86400000;
    var frac = ((daysSince / 29.53059) % 1 + 1) % 1;
    var names = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
                 'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
    var idx = Math.round(frac * 8) % 8;
    var illumination = Math.round(((1 - Math.cos(2 * Math.PI * frac)) / 2) * 100);
    return { phaseName: names[idx], illumination: illumination, fraction: frac };
  } catch (_) {
    return { phaseName: '--', illumination: 0, fraction: 0 };
  }
}

// ── Trip Prep companion card ───────────────────────────────────────────
// Same data seams as TripDialerWidget.mjs: phase from atDeriveTripState
// (canonical seam first, legacy mission flags fallback), gear from
// td_gear_checklist, milestone from draft.startDate + durationDays. The
// card renders the READINESS state the widget shows, so the side briefing
// and the Focus-grid widget can never disagree on the phase/readiness.

function _brTripDialerPhase(draft) {
  // STARTED BY THE USER IS THE TRIGGER — the same rule both Trip Dialer widgets
  // apply in their detectPhase (user request 2026-11: "it should do it when the
  // user Starts the trip (hence on trail mode)"). The deploy press writes
  // `mission_deployed_at`, so a started trip keeps its on-trail reading even
  // when the scheduled hour is still minutes away.
  //
  // DEPLOYED IS NOT STARTED survives for an active state with NO start stamp: a
  // lock the clock put there, never one the reader chose. No start datetime ⇒
  // the deployed answer stands: an unknown departure is not a FUTURE one, so a
  // live trip whose draft never recorded a start is not demoted.
  var startMs = NaN;
  try {
    if (draft && draft.startDate) startMs = Date.parse(draft.startDate);
  } catch (_) {}
  var startsLater = !isNaN(startMs) && startMs > Date.now();
  var userStarted = false;
  try {
    if (typeof window !== 'undefined') {
      if (typeof window.atLoadConfirmState === 'function') {
        var cs = window.atLoadConfirmState();
        if (cs && cs.mission_deployed_at) userStarted = true;
      }
      if (!userStarted && window.localStorage && window.localStorage.getItem('mission_deployed_at')) {
        userStarted = true;
      }
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return (startsLater && !userStarted) ? 'prep' : 'active';
      if (st === 'complete') return 'wrap';
      return 'prep';
    }
  } catch (_) {}
  try {
    var isComplete = !!(window.isMissionCompleted === true ||
      (window.localStorage && window.localStorage.getItem('mission_completed_at')));
    if (isComplete) return 'wrap';
    var isLocked = !!(window.isMissionLocked === true ||
      (window.localStorage && window.localStorage.getItem('mission_deployed_at')));
    if (isLocked) return (startsLater && !userStarted) ? 'prep' : 'active';
  } catch (_) {}
  return 'prep';
}

function _brTripDialerGear() {
  // THE PACK OWNS THIS PAIR. `gearPackChecklistProgress` counts the list the
  // pack DREW — plan rows included — while `td_gear_checklist` only holds the
  // rows that have an entry, so the cell said "0/3 pkd" over a pack the Gear
  // card counted differently (user report: the gear stat is stale). The stored
  // read below is the fallback for a document with no pack bridge yet.
  try {
    var seam = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
    if (typeof seam === 'function') {
      var p = seam();
      if (p && typeof p.total === 'number') {
        return { packed: Number(p.packed) || 0, total: Number(p.total) || 0 };
      }
    }
  } catch (_) { /* no bridge answer: the stored checklist is the fallback */ }
  if (typeof window === 'undefined' || !window.localStorage) return { packed: 0, total: 0 };
  try {
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return { packed: 0, total: 0 };
    var data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return { packed: 0, total: 0 };
    var packed = 0;
    if (Array.isArray(data)) {
      for (var i = 0; i < data.length; i++) {
        var entry = data[i];
        if (entry && typeof entry === 'object') { if (entry.packed) packed++; }
        else if (entry) { packed++; }
      }
      return { packed: packed, total: data.length };
    }
    var keys = Object.keys(data);
    for (var k = 0; k < keys.length; k++) if (data[keys[k]]) packed++;
    return { packed: packed, total: keys.length };
  } catch (_) { return { packed: 0, total: 0 }; }
}

// Departure countdown label. Sub-day aware, mirroring the canonical
// TripDialerCompanionCard countdown so the pre-bridge fallback never reads
// "1d left" for a departure that is minutes away.
function _brDepartureCountdown(iso) {
  if (!iso) return '—';
  try {
    var ms = Date.parse(iso);
    if (isNaN(ms)) return '—';
    var diff = ms - Date.now();
    if (diff <= 0) return _brT('dashboard.widget.tripDialerCompanion.departsToday', 'Today');
    var mins = Math.round(diff / 60000);
    if (mins < 60) return _brT('dashboard.widget.tripDialerCompanion.departsInMinutes', 'in {n}m', { n: Math.max(1, mins) });
    var hours = Math.floor(mins / 60);
    if (hours < 24) {
      var rem = mins % 60;
      return rem > 0
        ? _brT('dashboard.widget.tripDialerCompanion.departsInHoursMinutes', 'in {h}h {m}m', { h: hours, m: rem })
        : _brT('dashboard.widget.tripDialerCompanion.departsInHours', 'in {h}h', { h: hours });
    }
    return _brT('dashboard.widget.tripDialerCompanion.departsDaysLeft', '{n}d left', { n: Math.round(diff / 86400000) });
  } catch (_) { return '—'; }
}

// Planned trip window — the canonical AT label when it is loaded (same
// source the companion card's Window cell uses).
function _brTripWindowLabel(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.atTripRangeLabel === 'function') {
      var rl = window.atTripRangeLabel(draft);
      if (rl) return String(rl);
    }
  } catch (_) {}
  return '';
}

// Trip weather data — mirrors TripDialerWidget.readWeatherData (same service
// seam + plugin gate) so the weather pillar verdict matches the widget's.
function _brTripWeatherData(draft) {
  try {
    if (!_isPluginEnabled('weather')) return null;
    var ws = (typeof window !== 'undefined' &&
      (window.__tdWeatherService || window.WeatherInteractor));
    if (ws && typeof ws.getWeatherData === 'function') {
      // The PLACE to forecast for, named by the shared owner: a real name
      // (`originName` / `originObj.name` / a typed origin) instead of the
      // picker's LABEL, which is a raw "lat, lon" string for a start point
      // chosen by coordinates — a query the forecast could not answer.
      var RH = _brPlaceSeams();
      var origin = (draft && (RH ? RH.tripPlaceLabel(draft, 'origin') : draft.origin))
        || 'Mock City';
      var src = (draft && draft.forecastSource) || 'live';
      return ws.getWeatherData(origin, false, src) || null;
    }
  } catch (_) {}
  return null;
}

function _brPeakWind(wData) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && typeof wData.days[0].wind === 'number') {
      return wData.days[0].wind;
    }
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

function _brEmergencyContact() {
  if (typeof window === 'undefined' || !window.localStorage) return { name: '', phone: '' };
  try {
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      return {
        name: String(parsed.emergencyName || '').trim(),
        phone: String(parsed.emergencyPhone || '').trim()
      };
    }
  } catch (_) {}
  return { name: '', phone: '' };
}

// Active crew composition (humans + pets) — the SAME crew lists and
// `type:'partner'` convention as TripDialerWidget.readCrewMembers, so the
// card and the widget's crew-aware suggestions never disagree (spec §4.2
// the widget now surfaces these as the merged `crew_check` card).
//
// User request (2026-08): count ONLY the crew members SELECTED for this
// trip — the trip draft's `crew` field is a comma-separated list of the
// member IDs the user picked in the designer's Who section (a solo trip
// stores a single id / 'solo' / 'alex'). Counting the whole roster instead
// inflated the cell ("Crew 2" on a solo trip when 2 members were
// configured in the app). Roster ids not selected by the trip are never
// counted. Crew is adventureTeam-owned (same gate as TripDialerWidget's
// crew suggestions): with the plugin disabled we always fly solo — the
// stored crew lists are never consulted, so a stale roster can't inflate
// the card.
function _brCrewStats(draft) {
  try {
    if (typeof _isPluginEnabled === 'function' && !_isPluginEnabled('adventureTeam')) {
      return { humans: 1, pets: 0 };
    }
  } catch (_) { /* plugin resolution unavailable — fall through to stored lists */ }
  var members = null;
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getCrewMembers === 'function') {
      var m = window.appDataStore.getCrewMembers();
      if (Array.isArray(m)) members = m;
    }
  } catch (_) {}
  if (!members && typeof window !== 'undefined' && window.localStorage) {
    try {
      var list = [];
      ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
        var raw = window.localStorage.getItem(key);
        var parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) list = list.concat(parsed);
      });
      members = list;
    } catch (_) {}
  }
  // Trip-selected member ids (the designer's Who section writes the pick
  // as a comma-separated id list; 'solo'/'alex' legacy defaults mean the
  // user alone).
  var selected = [];
  var rawCrew = (draft && draft.crew) ? String(draft.crew) : '';
  rawCrew.split(',').forEach(function (id) {
    id = String(id || '').trim();
    if (id) selected.push(id);
  });
  var humans = 0, pets = 0;
  if (Array.isArray(members)) {
    var byId = {};
    for (var mi = 0; mi < members.length; mi++) {
      var cm = members[mi];
      if (!cm || cm.isActive === false) continue;
      byId[String(cm.id || cm.name || '').trim()] = cm;
    }
    for (var si = 0; si < selected.length; si++) {
      var sm = byId[selected[si]];
      if (!sm) { humans++; continue; } // unknown id — count as a human
      if (sm.type === 'partner') pets++; else humans++;
    }
  } else if (selected.length) {
    // No roster available — the selected ids ARE the crew (partners are
    // unknown without the roster, so count ids as humans conservatively).
    humans = selected.length;
  }
  return { humans: humans > 0 ? humans : 1, pets: pets };
}

// ── Trip Prep readiness verdict ─────────────────────────────────────────
// Mirrors TripDialerWidget.buildReadiness EXACTLY (5 pillars: Route & Timing,
// Weather Window, Gear, Campsite Pitch, Crew & SOS; plugin-off pillars are
// n/a and excluded) so the briefing card and the widget can never disagree
// on the %. ALSO synthesizes the single highest-priority UNDONE pillar as
// the "top blocker" line — the widget drives the interactive suggestions;
// the briefing card answers "what's holding me back?" in one line. Blocker
// priority follows the widget's RULE_PRIORITIES tiers: route (start passed)
// → gear → crew → pitch → weather.
function _brTripDialerReadiness(draft, gear) {
  var startPassed = false;
  // While the trip is RUNNING the Route pillar stops being a gate: a passed
  // start date is the whole point of an active trip, and the fallback's blocker
  // for it is a button that calls tdFixPastStart() — which rewrites startDate
  // to now + 5 min. `na` keeps it out of the blocker and out of the
  // denominator, which is the same rule the canonical component applies (see
  // TripDialerCompanionCard.computeCompanionReadiness). This fallback keeps
  // the PRE-TRIP markup only; the on-trail card itself belongs to the
  // component, which the shell loads before this panel.
  var onTrail = _brTripDialerPhase() === 'active';
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) startPassed = true;
    }
  } catch (_) {}
  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var wData = _brTripWeatherData(draft);
  var wind = _brPeakWind(wData);
  var contact = _brEmergencyContact();
  // Serious (RED) hazards awaiting acknowledgement — same seam as the hero
  // CTA and the widget's weather pillar, so the card never claims 100%
  // while the review gate is open.
  var hazNeedAck = _brHazardsNeedAck();
  // The two confirmations a loaded forecast / a fully packed list is NOT.
  // These were computed below and handed to the card, but NOT applied to the
  // predicates in this local copy — so whenever the card bridge is missing and
  // the panel falls back to its own renderer, the fallback scored a trip
  // HIGHER than the card beside it (a MED advisory waiting for the briefing to
  // be confirmed, or a pack ticked but not confirmed, both read "done"). The
  // two verdicts are the same question, so they now ask it identically.
  var weatherNeedsReview = _brWeatherNeedsReview();
  var gearNeedsConfirm = _brGearNeedsConfirm();
  var gearConfirmed = _brGearPackConfirmed();
  // Pillar order IS the blocker priority — route → weather → gear → pitch →
  // sos, the same order the compact widget's readiness uses and the same order
  // the radar renders. The fallback used to name a different blocker than the
  // widget for the same trip (audit 2026-09).
  var pillars = [
    // Route & Timing (blocking: a passed start date blocks departure). Uses a
    // stroke SVG (not an emoji) so the icon renders consistently across the
    // compact widget, the Full panel's rows and the canonical component.
    { key: 'route', icon: (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRoute || ((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgMap || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 3 3 5.5v15L9 18l6 3 6-2.5v-15L15 6 9 3z"></path><path d="M9 3v15"></path><path d="M15 6v15"></path></svg>'), label: _brT('dashboard.widget.tripDialerCompanion.pillarRoute', 'Start date passed — update it'), done: hasRoute && !startPassed, na: onTrail },
    // Weather Window (n/a when weather off) — the forecast must be LOADED, no
    // serious hazard unacknowledged, AND the conditions step itself satisfied.
    // "Loaded" is not "reviewed" (the same three-part rule the card applies).
    { key: 'weather', icon: (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgCloudSun || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="M3 12h2"></path><path d="m4.93 19.07 1.41-1.41"></path><path d="M17 17a4 4 0 0 0 0-8 5 5 0 0 0-9.7 1.5A3.5 3.5 0 0 0 8 17z"></path></svg>'), label: hazNeedAck
        ? _brT('dashboard.widget.tripDialerCompanion.pillarHazards', 'Review serious hazards')
        : (weatherNeedsReview
            ? _brT('dashboard.widget.tripDialerCompanion.pillarWeatherReview', 'Review the weather warnings')
            : _brT('dashboard.widget.tripDialerCompanion.pillarWeather', 'Review the forecast')),
      // RED hazards escalate the blocker line (user request): this is the one
      // pillar whose blocker means "do not go out", not "not done yet". The
      // flag lives HERE, on the pillar, so the two renderers read the verdict
      // instead of each re-deriving hazardsNeedAck — the same class of drift
      // the three-part weather rule above was written to prevent.
      critical: !!hazNeedAck,
      done: !!wData && !hazNeedAck && !weatherNeedsReview, na: !_isPluginEnabled('weather') },
    // Gear Checklist (n/a when gearManager off) — "packed" is not "confirmed":
    // the pack's Confirm bar sets packedComplete, and until it does the
    // pre-deploy hero already raises a gear caution.
    { key: 'gear', icon: '🎒', label: (gear.total > 0
        ? (gearNeedsConfirm
            ? _brT('dashboard.widget.tripDialerCompanion.pillarGearConfirm', '{packed} of {total} packed — confirm the pack', { packed: gear.packed, total: gear.total })
            : _brT('dashboard.widget.tripDialerCompanion.pillarGearPacked', '{packed} of {total} gear packed', { packed: gear.packed, total: gear.total }))
        : _brT('dashboard.widget.tripDialerCompanion.pillarGearPack', 'Pack your checklist')),
      // CONFIRMED settles the pillar: a signed-off pack is not outstanding just
      // because a couple of rows were left unticked. Before a confirmation the
      // old rule stands (every box ticked is not confirmed).
      done: gear.total > 0 && (gearConfirmed || (gear.packed === gear.total && !gearNeedsConfirm)), na: !_isPluginEnabled('gearManager') },
    // Campsite Pitch (n/a when pitch off)
    { key: 'pitch', icon: '🏕️', label: wind != null
        ? _brT('dashboard.widget.tripDialerCompanion.pillarPitchWind', 'Wind {wind} km/h at camp', { wind: wind })
        : _brT('dashboard.widget.tripDialerCompanion.pillarPitch', 'Verify camp pitch'), done: wind != null && wind <= 20, na: !_brPitchApplies(draft) },
    // Crew & Satellite SOS (always applicable — emergency contact)
    { key: 'sos', icon: '📡', label: _brT('dashboard.widget.tripDialerCompanion.pillarSos', 'Set an emergency contact'), done: !!(contact.name || contact.phone), na: false }
  ];
  var done = 0, pending = 0, blocker = null;
  for (var i = 0; i < pillars.length; i++) {
    if (pillars[i].na) continue;
    if (pillars[i].done) done++; else pending++;
  }
  var pct = (done + pending) === 0 ? 0 : Math.round((done / (done + pending)) * 100);
  for (var b = 0; b < pillars.length && !blocker; b++) {
    if (!pillars[b].na && !pillars[b].done) blocker = pillars[b];
  }
  return { pct: pct, blocker: blocker, pending: pending, total: done + pending };
}

// The pitch pillar applies only when the plugin is on AND the trip actually
// camps. One predicate, shared by the verdict, the radar dot and the
// `pitchOk` line so those three can never disagree about whether the trip has
// a campsite.
function _brPitchApplies(draft) {
  return _isPluginEnabled('pitch') && _brTripIsOvernight(draft);
}

// The canonical trip-shape answer (GearPackCore `_tripShapeFacts`) through the
// `window.__tdTripShapeFacts` seam. The whole PITCH surface is overnight-only
// — the rail hides the Pitch Guide tab for a day trip for exactly this reason —
// so the briefing's fallback card must not carry a campsite pillar the user has
// no campsite for. Fails CLOSED: no bridge ⇒ not an overnight trip.
function _brTripIsOvernight(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.__tdTripShapeFacts === 'function') {
      var facts = window.__tdTripShapeFacts(draft || null);
      return !!(facts && facts.overnight);
    }
  } catch (_) {}
  return false;
}

// The next pitch milestone the plan states for TODAY, as
// `{ kind: 'camp' | 'break', clock, at, mins }` — or null when there is none.
// Mirror of the canonical card's `_pitchMilestone` (this renderer is the
// pre-bridge fallback for the same markup, so it must answer the same two
// questions the same way): breaking camp comes first in a day, camp last; a
// break only exists from day 2, and a camp only while the trip still has a
// night in it. The clocks are `TripTimeAdvisor`'s own — the ones the weather
// timeline's recommended camp / depart cells print.
function _brPitchMilestone(draft) {
  try {
    var TTA = (typeof window !== 'undefined') ? window.TripTimeAdvisor : null;
    if (!TTA || typeof TTA.recommendedCamp !== 'function') return null;
    var now = Date.now();
    var today = new Date(now);
    var dayMs = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    var startMs = (draft && draft.startDate) ? Date.parse(draft.startDate) : NaN;
    var startDayMs = NaN;
    if (isFinite(startMs)) {
      var sd = new Date(startMs);
      startDayMs = new Date(sd.getFullYear(), sd.getMonth(), sd.getDate()).getTime();
    }
    if (isFinite(startDayMs) && dayMs < startDayMs) return null;
    var endMs = NaN;
    try {
      var endRaw = draft && (draft.endDate || draft.end);
      endMs = endRaw ? Date.parse(endRaw) : NaN;
    } catch (_) { endMs = NaN; }
    var sun = (typeof TTA.computeSunTimes === 'function') ? TTA.computeSunTimes(today) : null;
    var campClock = String(TTA.recommendedCamp(today, sun) || '');
    var campMin = (typeof TTA.parseTimeToMinutes === 'function') ? TTA.parseTimeToMinutes(campClock) : null;
    var breakClock = '';
    var breakMin = null;
    if (typeof TTA.recommendedDepart === 'function') {
      var dep = TTA.recommendedDepart(draft, sun);
      if (dep) {
        breakClock = String(dep.time || dep.iso || '');
        var depIso = String(dep.iso || dep.time || '');
        breakMin = (depIso && typeof TTA.parseTimeToMinutes === 'function')
          ? TTA.parseTimeToMinutes(depIso) : null;
      }
    }
    var dayIndex = isFinite(startDayMs) ? Math.round((dayMs - startDayMs) / 86400000) : 0;
    if (dayIndex >= 1 && breakMin != null && isFinite(breakMin)) {
      var breakAt = dayMs + Number(breakMin) * 60000;
      if (now < breakAt) {
        return { kind: 'break', clock: breakClock, at: breakAt, mins: Math.round((breakAt - now) / 60000) };
      }
    }
    if (campMin != null && isFinite(campMin)) {
      var campAt = dayMs + Number(campMin) * 60000;
      if (isFinite(endMs) && campAt > endMs) return null;
      if (now < campAt) {
        return { kind: 'camp', clock: campClock, at: campAt, mins: Math.round((campAt - now) / 60000) };
      }
      if (!isFinite(endMs) || now < endMs) {
        return { kind: 'camp', clock: campClock, at: campAt, mins: 0 };
      }
    }
  } catch (_) { /* no advisor → no cell, never a guess */ }
  return null;
}

// "8:14 PM · in 11h 14m" — the timeline's clock, then how long until it.
function _brPitchCellValue(m) {
  if (!m) return '';
  var mins = (typeof m.mins === 'number' && isFinite(m.mins)) ? Math.max(0, m.mins) : 0;
  var when;
  if (mins <= 0) {
    when = _brT('dashboard.widget.tripDialerCompanion.campNow', 'Now');
  } else if (mins < 60) {
    when = _brT('dashboard.widget.tripDialerCompanion.departsInMinutes', 'in {n}m', { n: mins });
  } else {
    var h = Math.floor(mins / 60);
    var rem = mins % 60;
    when = rem > 0
      ? _brT('dashboard.widget.tripDialerCompanion.departsInHoursMinutes', 'in {h}h {m}m', { h: h, m: rem })
      : _brT('dashboard.widget.tripDialerCompanion.departsInHours', 'in {h}h', { h: h });
  }
  return m.clock ? (m.clock + ' \u00b7 ' + when) : when;
}

function _brHazardsNeedAck() {
  // Source-of-truth parity with TripDialerWidget.readCtaHazardMode (user
  // report: the dialer read 100% ready while the companion card still said
  // "Review serious hazards"): atHazardsNeedAcknowledgement reads the LIVE
  // confirm state, so when it is available it is used EXCLUSIVELY. The DOM
  // warn-red CTA fallback only applies when the AT view isn't mounted —
  // OR-ing a stale warn-red class on top of a fresh function=false is what
  // made the two surfaces disagree after the user acknowledged the hazards.
  try {
    if (typeof window !== 'undefined' && typeof window.atHazardsNeedAcknowledgement === 'function') {
      return !!window.atHazardsNeedAcknowledgement();
    }
  } catch (_) {}
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      var cta = document.getElementById('at-confirm-weather-cta');
      if (cta && cta.className && String(cta.className).indexOf('warn-red') !== -1) return true;
    }
  } catch (_) {}
  return false;
}

// Weather advisories the user has not confirmed — the canonical
// atWeatherStepSatisfied rule. The card's weather pillar used to ask only
// "did the forecast load?", which is why it read 100% Ready while warnings
// were still unreviewed (user report 2026-09).
function _brWeatherNeedsReview() {
  try {
    if (typeof window !== 'undefined' && typeof window.atWeatherStepSatisfied === 'function') {
      return !window.atWeatherStepSatisfied();
    }
  } catch (_) {}
  return false;
}

// A ticked-but-unconfirmed gear pack — the canonical atGearPackPending rule
// (packedComplete is set by the pack's Confirm bar, not by ticking). Advisory
// only: it colours the pillar, it does not block departure.
function _brGearNeedsConfirm() {
  try {
    if (typeof window !== 'undefined' && typeof window.atGearPackPending === 'function') {
      return !!window.atGearPackPending();
    }
  } catch (_) {}
  return false;
}

// Has the pack been CONFIRMED (the pack's Confirm bar set packedComplete)?
//
// Confirmation settles the gear pillar even when some rows are unticked: the
// fallback used to require every box (`packed === total`), so a confirmed
// 16-of-18 pack stayed the top blocker ("16 of 18 gear packed →") with a warn
// dot over a pack the user had already signed off (user report 2026-11).
// Absent bridge ⇒ not confirmed, which preserves the old rule.
function _brGearPackConfirmed() {
  try {
    if (typeof window !== 'undefined' && typeof window.atGearPackConfirmed === 'function') {
      return !!window.atGearPackConfirmed();
    }
  } catch (_) {}
  return false;
}

function _brTripDialerCompanionHtml(draft) {
  if (!draft) return '';
  var phase = _brTripDialerPhase(draft);
  var gear = _brTripDialerGear();
  var verdict = _brTripDialerReadiness(draft, gear);
  var departs = _brDepartureCountdown(draft.startDate);
  var tripWindow = _brTripWindowLabel(draft);
  var gearTxt = gear.total > 0
    ? _brT('dashboard.widget.tripDialer.gearPkd', '{packed}/{total} pkd', { packed: gear.packed, total: gear.total })
    : (phase === 'prep' ? _brT('dashboard.widget.tripDialerCompanion.gearPackChecklist', 'Pack checklist') : '—');
  // THE FOURTH CELL (user request 2026-12-14): the trip's own distance, read the
  // same way the pace cell reads it, so a two-column grid finishes its second row
  // instead of leaving a gap. No stated distance → no cell.
  var distTxt = '';
  try {
    var _distKm = Number(draft && (draft.distanceKm != null ? draft.distanceKm
      : (draft.distance != null ? draft.distance
      : (draft.routeDistance != null ? draft.routeDistance
      : (draft.route && (draft.route.distance != null ? draft.route.distance : draft.route.totalDistance))))));
    if (isFinite(_distKm) && _distKm > 0) distTxt = (Math.round(_distKm * 10) / 10) + ' km';
  } catch (_) { distTxt = ''; }
  var paceTxt = '';
  try {
    var _paceDist = Number(draft && (draft.distanceKm != null ? draft.distanceKm
      : (draft.distance != null ? draft.distance
      : (draft.routeDistance != null ? draft.routeDistance
      : (draft.route && (draft.route.distance != null ? draft.route.distance : draft.route.totalDistance))))));
    var _paceHours = Number(draft && (draft.durationHours != null ? draft.durationHours
      : (draft.durationDays != null ? (Number(draft.durationDays) * 24) : NaN)));
    if (!(isFinite(_paceDist) && _paceDist > 0 && isFinite(_paceHours) && _paceHours > 0)) {
      var _paceStart = draft && (draft.startDate || draft.start);
      var _paceEnd = draft && (draft.endDate || draft.end);
      var _paceStartMs = _paceStart ? Date.parse(String(_paceStart)) : NaN;
      var _paceEndMs = _paceEnd ? Date.parse(String(_paceEnd)) : NaN;
      if (isFinite(_paceStartMs) && isFinite(_paceEndMs) && _paceEndMs > _paceStartMs) {
        _paceHours = (_paceEndMs - _paceStartMs) / 3600000;
      }
    }
    if (isFinite(_paceDist) && _paceDist > 0 && isFinite(_paceHours) && _paceHours > 0) {
      var _paceKph = _paceDist / _paceHours;
      if (isFinite(_paceKph) && _paceKph > 0) {
        paceTxt = (Math.round(_paceKph * 10) / 10).toFixed(1).replace(/\.0$/, '') + ' km/h';
      }
    }
  } catch (_) { paceTxt = ''; }
  // Crew cell (spec §10.2): reflects the real active crew composition —
  // humans (canonical count semantics: configured humans ARE the crew) and
  // pets — so the briefing card and the widget's crew-aware suggestions
  // agree. Solo + no pets ⇒ no cell (keeps the card compact). Pet
  // pluralisation comes from the dict, never hand-rolled string math.
  var crewStats = _brCrewStats(draft);
  var petTxt = crewStats.pets > 0
    ? (crewStats.pets > 1
      ? _brT('dashboard.widget.tripDialerFull.crewPets', '{n} pets', { n: crewStats.pets })
      : _brT('dashboard.widget.tripDialerFull.crewPet', '{n} pet', { n: crewStats.pets }))
    : '';
  var crewTxt = '';
  if (crewStats.humans > 1 && petTxt) {
    crewTxt = _brT('dashboard.widget.tripDialerCompanion.crewHumansPets', '{humans} · {pets}', { humans: crewStats.humans, pets: petTxt });
  } else if (crewStats.humans > 1) crewTxt = String(crewStats.humans);
  else crewTxt = petTxt;

  // Pitch milestone (overnight trips, when Pitch Guide is on): the timeline's
  // NEXT pitch fact today — camp this evening, or break camp this morning —
  // and how long until it (user request 2026-12-11). Same rule as the
  // canonical card: `_brPitchApplies` decides whether the cell exists, and
  // the countdown answers "how long do we have".
  var pitchCell = null;
  try {
    if (_brPitchApplies(draft)) pitchCell = _brPitchMilestone(draft);
  } catch (_) { pitchCell = null; }
  var pitchCellTxt = pitchCell ? _brPitchCellValue(pitchCell) : '';

  // Phase pill — same labels as TripDialerWidget (Idle / X% Ready / On Trail
  // / Completed), and the same rule the card applies: while any applicable
  // pillar is outstanding the pill states the outstanding count INSTEAD of
  // the word "Ready", which 60% never meant (see the card for why).
  var pill = '', pillClass = '';
  if (phase === 'wrap') { pill = _brT('dashboard.widget.tripDialerCompanion.pillCompleted', 'Completed'); pillClass = 'success'; }
  else if (phase === 'active') { pill = _brT('dashboard.widget.tripDialerCompanion.pillOnTrail', '\uD83D\uDFE2 On Trail'); pillClass = 'live'; }
  else if (verdict.pending > 0) {
    // Singular rule shared with the canonical card (TripDialerCompanionCard):
    // one outstanding check must not read "1 checks to review".
    pill = verdict.pending === 1
      ? _brT('dashboard.widget.tripDialerCompanion.pillToReviewOne', '{pct}% · 1 check to review', { pct: verdict.pct })
      : _brT('dashboard.widget.tripDialerCompanion.pillToReview', '{pct}% · {n} checks to review', { pct: verdict.pct, n: verdict.pending });
    pillClass = 'warn';
  }
  else { pill = _brT('dashboard.widget.tripDialer.readyPct', '{pct}% Ready', { pct: verdict.pct }); pillClass = 'success'; }

  // 5-micro-pillars readiness status indicators
  var wData = _brTripWeatherData(draft);
  var wind = _brPeakWind(wData);
  var contact = _brEmergencyContact();
  var hazNeedAck = _brHazardsNeedAck();
  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var startPassed = false;
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) startPassed = true;
    }
  } catch (_) {}

  var routeOk = hasRoute && !startPassed;
  // Same three-part rule the verdict and the card use. A dot that reads green
  // while the pill says the same pillar is outstanding would be the card
  // telling two stories about one fact — which is exactly what this row did
  // when the briefing was unreviewed but the forecast had loaded.
  var weatherOk = !_isPluginEnabled('weather') || (!!wData && !hazNeedAck && !_brWeatherNeedsReview());
  // Same rule as the verdict and the canonical card (see the gear pillar
  // above): a CONFIRMED pack is green, so the dot cannot stay amber over a
  // pillar the pill counts as done.
  var gearOk = !_isPluginEnabled('gearManager') || (gear.total > 0 && (_brGearPackConfirmed() || (gear.packed === gear.total && !_brGearNeedsConfirm())));
  var pitchOk = !_brPitchApplies(draft) || (wind != null && wind <= 20);
  var sosOk = !!(contact.name || contact.phone);

  var radarLabel = function (key, fallback) { return '<span>' + _brEsc(_brT(key, fallback)) + '</span>'; };
  // The label states the pillars this radar ACTUALLY draws (see the card's copy of the
  // same key) — a literal "5" lied for a disabled plugin and for a day trip.
  var microRadarHtml = '<div class="br-micro-radar" aria-label="' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.radarAria', '{n}-pillar readiness summary', { n: _brTripDialerReadiness(draft, gear).total })) + '">'
    + '<div class="br-radar-pillar"><span class="br-dot' + (routeOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarRoute', 'Route') + '</div>'
    + (_isPluginEnabled('weather') ? '<div class="br-radar-pillar"><span class="br-dot' + (weatherOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarWeather', 'Weather') + '</div>' : '')
    + (_isPluginEnabled('gearManager') ? '<div class="br-radar-pillar"><span class="br-dot' + (gearOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarGear', 'Gear') + '</div>' : '')
    + (_brPitchApplies(draft) ? '<div class="br-radar-pillar"><span class="br-dot' + (pitchOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarPitch', 'Pitch') + '</div>' : '')
    + '<div class="br-radar-pillar"><span class="br-dot' + (sosOk ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarSos', 'SOS') + '</div>'
    + '</div>';

  // Top-blocker line — the read-only "what's holding me back?" synthesis
  // (spec §10). The widget owns the interactive suggestion carousel; this
  // card shows ONLY the single highest-priority undone pillar, or the
  // all-clear verdict when everything is done.
  //
  // The MARKUP and the ACTION both belong to the canonical component
  // (TripDialerCompanionCard): it decides which blockers name a single remedy —
  // `route` ("Start date passed — update it") and `sos` ("Set an emergency
  // contact") — and it owns the resolver behind `data-br-blocker-action`. This
  // block is the pre-bridge fallback for a boot where that component is not
  // loaded, so it must keep the same markup AND defer to the same owner for the
  // action (see the delegated handler below). It used to carry its own
  // `BLOCKER_ACTIONS = { sos: 'emergency' }` map and its own inline
  // `atOpenEmergencySetup()` call, which is how the two drifted: the canonical
  // component had no action at all, and the Active Trip host had no handler.
  //
  // A `<button>` rather than a `role="button"` div because Enter/Space, focus
  // order and the 44px target then come from the element, and because it is
  // NESTED INSIDE a card that is itself `role="button"` — which is exactly why
  // the delegated handler below has to stop this activation from also reaching
  // the card.
  var BLOCKER_ACTIONS = _brBlockerActions();
  var blockerAction = verdict.blocker ? BLOCKER_ACTIONS[verdict.blocker.key] : null;

  var blockerLabel = verdict.blocker
    ? '<span class="br-tp-ico" aria-hidden="true">' + verdict.blocker.icon + '</span> ' + _brEsc(verdict.blocker.label)
    : _brEsc(_brT('dashboard.widget.tripDialerCompanion.noBlockers', '✅ No blockers — ready to depart'));
  // NO BLOCKER = NO LINE (user request 2026-11: "we don't need to show this
  // '<div class="br-tp-blocker ok">✅ No blockers — ready to depart</div>' we
  // already have the 100% ready badge"). The pill answers "is this trip ready"
  // and says 100%; a second green sentence beside it restated the same fact in
  // a different vocabulary. The line now exists only to name what is HOLDING the
  // trip back — an alarm that fires when everything is fine is the one readers
  // learn to ignore.
  var blockerHtml = !verdict.blocker
    ? ''
    : (blockerAction
      ? '<button type="button" class="br-tp-blocker br-tp-blocker--action' + (verdict.blocker.critical ? ' critical' : '') + '" data-br-blocker-action="' + blockerAction + '">'
        + blockerLabel
        + '<span class="br-tp-blocker-cta" aria-hidden="true">→</span>'
        + '</button>'
      : '<div class="br-tp-blocker' + (verdict.blocker.critical ? ' critical' : '') + '">'
        + blockerLabel
        + '</div>');

  return ''
    // The root is the activation target for the host's DELEGATED listener (see
    // _brLiveSync): no inline onclick, and role/tabindex so Enter/Space open the
    // full Trip Dialer panel exactly like the canonical component's card.
    + '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRocket || '') + '</span> ' + _brEsc(_brT('dashboard.widget.tripDialer.title', 'Trip Dialer - Assistant')) + (phase === 'active' ? '<span class="br-card-sub">' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.live', ' · Live')) + '</span>' : '') + '</span>'
    // ORDER: open-full THEN collapse (user request 2026-11), matching the
    // Trip Score card's head — the expand sits beside the card's title area and
    // the ▾ toggle is the LAST control in the row, so the two heads read the
    // same way.
    +     '<button type="button" class="wam-expand br-card-expand" data-wam-expand="TripDialer" aria-label="' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.expandAria', 'Open full view')) + '"><span aria-hidden="true" class="wam-expand-ico">⛶</span></button>'
    // The readiness pill lives IN the head, immediately left of the ▾ toggle
    // (user request 2026-11-23: "move 100% Ready here … to the left of the
    // toggle"). It used to start the card BODY, so the card's own state sat below
    // the divider while the head carried only the title and the controls; the
    // pill is a fact about the whole card, so it belongs on the row that names
    // it — and it stays visible while the body is collapsed.
    +     '<span class="br-tp-pill ' + pillClass + '">' + _brEsc(pill) + '</span>'
    +     '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.toggleAria', 'Toggle Trip Dialer details')) + '" title="' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.toggleTitle', 'Collapse/Expand')) + '">▾</button>'
    +   '</div>'
    +   '<div class="br-card-sep"></div>'
    +   microRadarHtml
    +   blockerHtml
    +   '<div class="br-tp-grid">'
  // Each value carries a `title` holding the same escaped string: the value is
  // clamped to ONE line (see .br-tp-val in BriefingPanel.css), so a long window
  // like "Sep 25 23:33 – Sep 26 08:25" ellipsizes and the tooltip keeps the
  // full text reachable. A `title` is a TEXT attribute, so it carries the plain
  // escaped string — never markup (AGENTS.md §3.6).
    +     '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRocket || '') + '</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.cellDeparts', 'Departs')) + '</span><strong class="br-tp-val" title="' + _brEsc(departs) + '">' + _brEsc(departs) + '</strong></div>'
    +     '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgRoute || '') + '</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.cellDistance', 'Distance')) + '</span><strong class="br-tp-val" title="' + _brEsc(distTxt || '—') + '">' + _brEsc(distTxt || '—') + '</strong></div>'
    +     (tripWindow ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgCalendar || '') + '</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.cellWindow', 'Window')) + '</span><strong class="br-tp-val" title="' + _brEsc(tripWindow) + '">' + _brEsc(tripWindow) + '</strong></div>' : '')
    +     (paceTxt ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20a8 8 0 1 1 8-8"></path><path d="M12 12l4-2"></path><path d="M12 7v1"></path><path d="M16.5 8.5l-.7.7"></path></svg></span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.cellPace', 'Pace')) + '</span><strong class="br-tp-val" title="' + _brEsc(paceTxt) + '">' + _brEsc(paceTxt) + '</strong></div>' : '')
    +     (pitchCell ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgCamp || '') + '</span> ' + _brEsc(pitchCell.kind === 'break'
      ? _brT('dashboard.widget.tripDialerCompanion.cellBreakCamp', 'Break camp')
      : _brT('dashboard.widget.tripDialerCompanion.cellPitchCamp', 'Pitch camp')) + '</span><strong class="br-tp-val" title="' + _brEsc(pitchCellTxt) + '">' + _brEsc(pitchCellTxt) + '</strong></div>' : '')
    +     (_isPluginEnabled('gearManager') ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">' + (((typeof window !== 'undefined' && window.UL_ICONS) || {}).svgBox || '') + '</span> ' + _brEsc(_brT('dashboard.widget.tripDialerCompanion.radarGear', 'Gear')) + '</span><strong class="br-tp-val" title="' + _brEsc(gearTxt) + '">' + _brEsc(gearTxt) + '</strong></div>' : '')
    +   '</div>'
    + '</div>';
}

// ── Build HTML ──────────────────────────────────────────────────────────

// ── Trip Dialer companion card: ONE renderer for mount AND refresh ──────
// The panel remains a legacy include boundary; the canonical ESM card renderer
// is exposed through the browser bridge when available, and when it is loaded
// it also owns PARAM collection (collect → render) so the Briefing card and the
// Active Trip inspector feed the card identical inputs. The host's local
// `_brTripDialerCompanionHtml` stays as the pre-bridge fallback only.
// Both the initial mount and the live refresh resolve the renderer HERE: the
// refresh used to call the local fallback directly, so the first
// trip/weather/gear/crew/storage event silently swapped the card's markup and
// readiness math mid-session (audit 2026-09).
function _brTripDialerCardHtml(draft) {
  if (!draft) return '';
  var companionRenderer = typeof window !== 'undefined' && window.TripDialerCompanionCard;
  if (companionRenderer && typeof companionRenderer.render === 'function') {
    if (typeof companionRenderer.collect === 'function') {
      return companionRenderer.render(companionRenderer.collect(draft, { isPluginEnabled: _isPluginEnabled }));
    }
    var crew = _brCrewStats(draft);
    var crewTxt = crew.humans > 1 && crew.pets > 0 ? crew.humans + ' · ' + crew.pets + ' pets'
      : crew.humans > 1 ? String(crew.humans)
      : crew.pets > 0 ? crew.pets + ' pet' + (crew.pets > 1 ? 's' : '') : '';
    var wData = _brTripWeatherData(draft);
    return companionRenderer.render({
      draft: draft,
      phase: _brTripDialerPhase(),
      gear: _brTripDialerGear(),
      verdict: _brTripDialerReadiness(draft, _brTripDialerGear()),
      departs: _brDepartureCountdown(draft.startDate),
      tripWindow: _brTripWindowLabel(draft),
      crewTxt: crewTxt,
      env: {
        isPluginEnabled: _isPluginEnabled,
        weatherData: wData,
        peakWind: _brPeakWind(wData),
        emergencyContact: _brEmergencyContact(),
        hazardsNeedAck: _brHazardsNeedAck(),
        // The two confirmations the card could not see before. Both read the
        // canonical AT rules, so the briefing card and the Trip Dialer widget
        // can no longer disagree about whether the forecast was reviewed or
        // the pack confirmed.
        weatherNeedsReview: _brWeatherNeedsReview(),
        gearNeedsConfirm: _brGearNeedsConfirm(),
        // The pack's own Confirmed flag, so a signed-off pack stops counting
        // as outstanding work on the card as well.
        gearConfirmed: _brGearPackConfirmed()
      }
    });
  }
  return _brTripDialerCompanionHtml(draft);
}

function _brBuildOverview(draft, opts) {
  if (!draft) draft = _brReadDraft();

  // Parse start date
  var startDate = null;
  if (draft && draft.startDate) {
    try {
      startDate = new Date(draft.startDate);
      if (isNaN(startDate.getTime())) {
        startDate = null;
      }
    } catch (_) { startDate = null; }
  }

  // User request (2026-08): the Quick Risks + standalone Sun cards are
  // REMOVED from the briefing — the reusable Conditions Preview component
  // (the data-conditions-preview slot below) carries its own Quick Risks
  // section + sunrise/sunset/daylight rows, so both cards would duplicate
  // it. The review-hazards dialog stays reachable from the hero footer
  // CTA; the risks advisory seam (_brResolveRisks / _brWeatherRisks and
  // the severity helpers only the card consumed) is deleted with it.
  // A Trip Prep companion card — the most important parts of
  // the Trip Preparation widget (phase pill, readiness bar, depart
  // countdown, gear check, milestone) rendered as a briefing card so the
  // side panel reads as a companion to the Focus-grid TripDialer widget.
  // Same data seams as TripDialerWidget.mjs (draft startDate/durationDays,
  // td_gear_checklist, mission flags via atDeriveTripState fallbacks) so
  // the two surfaces can never disagree.
  // Trip Dialer is its own toggleable plugin (fixtures/plugin-surfaces.json5
  // `tripDialer`; the AT canvas gates slot-trip-dialer-at on the same id).
  // When disabled, hide the whole Trip Prep companion card — a Trip Dialer
  // card with the plugin off is a dead card (the same rule the panel applies
  // to every plugin-gated card).
  var tripDialerOn = _isPluginEnabled('tripDialer');
  var tripDialerHtml = !tripDialerOn ? '' : _brTripDialerCardHtml(draft);

  // The compact Start Conditions card is REMOVED — the full reusable
  // Conditions Preview component (window.ConditionsPreview bridge) renders
  // in its place via the data-conditions-preview slot marker below (see
  // _brMountConditionsPreview). The marker is hidden so a pre-bridge render
  // (getContent) never flashes an empty card.

  return ''
    + '<div id="briefing-overview">'

    // 0) Trip Prep companion — leads the briefing when a draft exists
    // (the Focus grid's highest-priority widget, mirrored here).
    + tripDialerHtml

    // 1) Conditions Preview — swap target for the full reusable component
    // (window.ConditionsPreview bridge replaces this marker in place on
    // mount; hidden so a bridge-less render shows nothing).
    + '<div class="br-card br-card--conditions" data-conditions-preview="1" hidden></div>'

    + '</div>';
}

// ── Mount ────────────────────────────────────────────────────────────────

// Shared collapse/expand toggle for briefing cards (user request): the
// canonical .br-card-toggle ▾/▸ switch hides every card child except the
// head (+ separator) and persists under a per-card key (missing key =
// expanded). stopPropagation keeps the card's own tap-to-full-panel onclick
// from firing when the user collapses/expands.
//
// This file is INLINED by an include directive, and the build strips the
// `import` lines of an inlined include (deliberately — some included files carry
// Node built-ins that would crash the browser; `npm run audit:inlined-imports`).
// So it cannot `import` the owner, and the sanctioned route is the same one the
// other shared modules use for exactly this reason (API, GearKit,
// ConditionsPreview): `window.CardToggle`, published by js/card-toggle.mjs and
// registered in `scripts/window-namespace-repo-baseline.json`.
//
// That comment replaced a wrong one twice over. The first claimed this file
// "forbids imports" because it is a classic GAS include, and was refuted by
// pointing at MapPanel's three imports in the same block — but MapPanel is NOT
// inlined (it is a real `<script type="module" src>`), so that was never
// evidence. The second, from the copy that actually ran here, concluded the
// duplication was "dead code" because the deleted function had no call site —
// true of that function, and beside the point, because a LIVE copy sat below it
// and did not persist its state.
//
// js/card-toggle.mjs remains the one owner, with the `.br-card-toggle` rules in
// src/styles/styles/_panel-primitives.css (styles.tests.js rule 10). Do not
// re-inline that logic here, and do not read the bridge at include-evaluation
// time — resolve it inside the call, or a mount that precedes the owner's
// evaluation silently gets nothing.

// User request: the briefing's compact Start Conditions card is REMOVED.
// The full Conditions Preview component (the same card the Trip Designer
// renders) mounts via the shared window.ConditionsPreview bridge — one
// reusable component, two surfaces. _brBuildOverview() emits a hidden
// data-conditions-preview slot marker in the card's old position; the
// bridge replaces that marker in place on mount (pre-bridge renders from
// getContent() show nothing for conditions). Returns the mounted card or
// null when the bridge is unavailable / weather is off.
// Resolve the weather plugin flag for the conditions preview. Reads the
// canonical window._isPluginEnabled property first (the shared include
// pipeline + panel test harness expose it there), falling back to the bare
// global for classic-include contexts where only the global binding exists.
function _brWeatherEnabled() {
  try {
    if (typeof window !== 'undefined' && typeof window._isPluginEnabled === 'function') {
      return !!window._isPluginEnabled('weather');
    }
  } catch (_) {}
  try {
    if (typeof _isPluginEnabled === 'function') return !!_isPluginEnabled('weather');
  } catch (_) {}
  return true;
}

function _brMountConditionsPreview(slotEl) {
  try {
    if (typeof window === 'undefined' || !window.ConditionsPreview ||
        typeof window.ConditionsPreview.mount !== 'function') return null;
    if (!_brWeatherEnabled()) return null;
    return window.ConditionsPreview.mount(slotEl, {});
  } catch (_) { return null; }
}

function _brMount(slotEl) {
  if (!slotEl) return;

  // Styles live in src/panels/BriefingPanel.css (included globally via
  // index-shell.html) so both mount() and getContent() render styled.
  slotEl.innerHTML = '<div class="br-panel">' + _brBuildOverview() + '</div>';

  // Swap the compact Start Conditions card for the full Conditions Preview
  // component (reusable bridge — see _brMountConditionsPreview above).
  // Stored on the slot so the live-sync can re-render it in place.
  slotEl.__brEnvCard = _brMountConditionsPreview(slotEl);

  // Wire the Trip Prep card collapse/expand toggle.
  _brWireTripDialerToggle(slotEl);

  // Live-sync the Trip Prep companion card + the Conditions Preview card on
  // the SAME signals the Trip Dialer widget listens to, so the briefing can
  // never disagree with the widget or the trip state (see _brLiveSync).
  _brLiveSync(slotEl);
}

// Re-render the mounted Conditions Preview card in place (user report: the
// card stayed on "Waiting for a start date" after the user updated the
// start date — the already-open briefing panel survives shell-mode changes,
// so its cards must re-derive state like the Trip Dialer widget does).
function _brRefreshEnvCard(slotEl) {
  try {
    if (typeof window === 'undefined' || !window.ConditionsPreview ||
        typeof window.ConditionsPreview.refresh !== 'function') return;
    window.ConditionsPreview.refresh(slotEl);
  } catch (_) { /* best-effort */ }
}

// The Trip Prep companion card's collapse state. Its OWN `td_*_expanded` key:
// this is a BRIEFING surface, not an Active Trip one, so it must not share state
// with the `td_atf_*` cards. A missing key means EXPANDED.
var BR_TRIPPREP_EXPANDED_KEY = 'td_trip_dialer_companion_expanded';

// Wire the Trip Prep companion card collapse/expand toggle (▾/▸).
//
// ONE owner — js/card-toggle.mjs, through its `window.CardToggle` bridge (this
// file is an inlined include and cannot import; see the note above).
//
// The private copy that used to live here was not equivalent, and the difference
// was user-visible: it did NOT persist, so collapsing this card was undone by the
// next `_brRefreshTripDialerCard` — which re-renders it on every trip / gear /
// confirm signal — and by any re-mount. That is precisely what the owner's key
// exists to prevent, and it is why a copy was worth removing rather than keeping.
//
// The `keep` selector is stated rather than left to the default: the head and
// separator stay visible while collapsed. Get it wrong and the whole card hides
// with no way back.
//
// Wired on every BUILD, not once at mount: `_brRefreshTripDialerCard` replaces
// the card's markup wholesale, so the button is a NEW node each time and the
// state must be re-applied from the key.
function _brWireTripDialerToggle(slotEl) {
  try {
    // Resolved AT CALL TIME, not at include-evaluation time. A module script
    // and an inlined include have no defined order, so a mount that precedes
    // the owner's evaluation must still find it — and reading the bridge once
    // into a local would be the evaluation-time coupling `audit:include-order`
    // measures. Absent (an early boot, a bridge-less test) the toggle simply
    // stays unwired rather than throwing.
    var bridge = typeof window !== 'undefined' ? window.CardToggle : null;
    if (!bridge || typeof bridge.wireCardToggle !== 'function') return false;
    return bridge.wireCardToggle(slotEl, {
      card: '.br-card--tripprep',
      btn: '.br-card-toggle',
      key: BR_TRIPPREP_EXPANDED_KEY,
      keep: '.br-card-head, .br-card-sep'
    });
  } catch (_) { return false; }
}

// Re-render ONLY the Trip Prep companion card in place (user request): the
// briefing must stay in lockstep with the Trip Dialer widget's live updates
// (confirm state, gear checklist, draft, crew, weather, trip phase). A full
// panel re-mount would disrupt the other cards' collapse state and re-mount
// the Conditions Preview bridge, so the refresh targets just this card and
// preserves its expanded/collapsed state. Falls back to a full panel
// re-render in DOM environments without outerHTML support.
function _brRefreshTripDialerCard(slotEl) {
  try {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var existing = slotEl.querySelector('.br-card--tripprep');
    if (!existing) return;
    // Same renderer resolver as the initial mount — never the local fallback
    // while the canonical component is loaded.
    var fresh = _brTripDialerCardHtml(_brReadDraft());
    if (!fresh) {
      // Trip discarded while the briefing is open — drop the card.
      if (typeof existing.remove === 'function') existing.remove();
      else if (existing.parentElement && typeof existing.parentElement.removeChild === 'function') {
        existing.parentElement.removeChild(existing);
      }
      return;
    }
    if (typeof existing.outerHTML === 'string') {
      existing.outerHTML = fresh;
      _brWireTripDialerToggle(slotEl);
    } else {
      // Constrained DOM (tests / bridges without outerHTML): full re-render
      // still keeps the card in sync.
      _brMount(slotEl);
      return;
    }
    // The collapse is NOT restored by hand here, and the block that used to do
    // it is deleted rather than merely bypassed.
    //
    // It read the old toggle's `aria-expanded`, then CLICKED the new one to put
    // the card back. That was working around the private toggle copy not
    // persisting: the copy had no key, so a re-render always began expanded and
    // the click re-collapsed it. With the shared owner the key does the job —
    // `_brWireTripDialerToggle` above re-applies the stored state to the NEW
    // button — so the click inverted a state that was already correct, and the
    // card sprang open on every signal.
    //
    // That is the general shape worth naming: **a workaround for a missing
    // capability must be removed when the capability arrives**, or the two
    // mechanisms fight and the user sees the bug that neither one owns.
  } catch (_) {}
}

// Live-sync the Trip Prep companion card on the SAME signal set the Trip
// Dialer widget listens to (trip:changed / at:confirm-state-changed / gear
// checklist / storage keys for draft · confirm state · gear · mission ·
// crew) so the briefing card can never disagree with the widget. Same-tab
// localStorage writes don't fire the storage event, so the explicit window
// events (e.g. at:confirm-state-changed from ActiveTripView) are what keep
// the confirming tab in sync. Self-cleans when the panel slot disconnects
// (the panel unmount lifecycle doesn't receive the slot).
function _brLiveSync(slotEl) {
  if (!slotEl || slotEl.__brSyncWired || typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function') return;
  slotEl.__brSyncWired = true;
  var onCardActivate = function (ev) {
    var target = ev && ev.target;
    if (!target) return;
    // Delegated from the slot, so scope activation to the companion card:
    // clicks elsewhere in the briefing are not the card's business, and the
    // collapse ▾ toggle keeps its own handler.
    if (!target.closest || !target.closest('.br-card--tripprep')) return;
    if (target.closest('.br-card-toggle')) return;
    // An ON-TRAIL control (Weather / Water / SOS) wins over both the card's own
    // activation and the blocker branch below — each is a real <button> nested
    // inside this role="button" card, so without this a tap that opens the
    // weather panel would ALSO open the Trip Dialer on top of it.
    // THE CHECK-IN advances the trip, so it must run as ITSELF — not as card
    // activation. Without this branch the press bubbled to the activation below
    // and opened the Trip Dialer over the trip instead of logging the stop (user
    // report 2026-12-06: "tapping here should do the same as tapping" the route
    // card's "Start from here"). ONE resolver, shared with the Active Trip host.
    var checkinEl = target.closest('[data-br-checkin]');
    if (checkinEl) {
      if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
      if (ev.type === 'keydown' && typeof ev.preventDefault === 'function') ev.preventDefault();
      try {
        // Trigger the same check-in as the route card's button (user request):
        // click the real route check-in control when present so one path owns it.
        var routeBtn = (typeof document !== 'undefined')
          ? (document.querySelector('.tr-checkin[data-tr-checkin]') || document.querySelector('[data-tr-checkin]'))
          : null;
        if (routeBtn && typeof routeBtn.click === 'function') {
          routeBtn.click();
          onSync();
          return;
        }
        if (window.TripDialerCompanionCard && typeof window.TripDialerCompanionCard.runCheckin === 'function') {
          if (window.TripDialerCompanionCard.runCheckin()) {
            // A same-tab write does not fire `storage`, so the card that names
            // the next stop repaints from here; every other surface hears the
            // store's own event.
            onSync();
          }
        }
      } catch (_) { /* never break the card */ }
      return;
    }
    var trailActionEl = target.closest('[data-br-trail-action]');
    if (trailActionEl) {
      if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
      if (ev.type === 'keydown' && typeof ev.preventDefault === 'function') ev.preventDefault();
      _brRunTrailAction(trailActionEl.getAttribute('data-br-trail-action'));
      return;
    }
    // A blocker's own action wins, and the card's activation does NOT also run:
    // without this the emergency edit would open and the Trip Dialer would open
    // on top of it, because the blocker is a descendant of the clickable card.
    var blockerActionEl = target.closest('[data-br-blocker-action]');
    if (blockerActionEl) {
      if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
      if (ev.type === 'keydown' && typeof ev.preventDefault === 'function') ev.preventDefault();
      // ONE resolver for every blocker action (see _brRunBlockerAction). This used
      // to inline the `emergency` case and fall through for anything else, which
      // is how the map above and the handler could disagree.
      _brRunBlockerAction(blockerActionEl.getAttribute('data-br-blocker-action'));
      return;

    }
    if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
    if (ev.type === 'keydown' && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (window.globalOpenWidgetFullPanel) window.globalOpenWidgetFullPanel('TripDialer');
    else if (window.globalShowPanel) window.globalShowPanel('activetrip');
  };

  var onSync = function () {
    if (!slotEl || (typeof slotEl.isConnected === 'boolean' && !slotEl.isConnected)) {
      _brCleanupLiveSync(slotEl);
      return;
    }
    _brRefreshTripDialerCard(slotEl);
    _brRefreshEnvCard(slotEl);
  };
  var onStorage = function (e) {
    if (!e || !e.key || e.key === 'td_shell_designer_draft' || e.key === 'td_active_trip_confirm_state' ||
        e.key === 'td_gear_checklist' || e.key === 'td_notes' || e.key === 'mission_deployed_at' ||
        e.key === 'mission_completed_at' || e.key === 'lastApiResult' || e.key === 'td_guide_dismissed_suggestions' ||
        e.key === 'td_user_profile' || e.key === 'crew_explorers_list' || e.key === 'crew_partners_list' ||
        e.key === 'td_waypoint_checkins') {
      onSync();
    }
  };

  slotEl.__brSyncHandler = onSync;
  slotEl.__brStorageHandler = onStorage;

  try {
    // DELEGATED activation: the listener lives on the panel slot, which
    // survives the live refresh replacing the card node via outerHTML. Binding
    // to the card node itself lost Enter/Space the moment the card was
    // re-rendered (audit 2026-09).
    if (typeof slotEl.addEventListener === 'function') {
      slotEl.addEventListener('click', onCardActivate);
      slotEl.addEventListener('keydown', onCardActivate);
      slotEl.__brActivateHandler = onCardActivate;
    }
    window.addEventListener('storage', onStorage);
    window.addEventListener('trip:changed', onSync);
    window.addEventListener('trip:updated', onSync);
    window.addEventListener('td:trip-changed', onSync);
    window.addEventListener('at:draft_saved', onSync);
    window.addEventListener('at:confirm-state-changed', onSync);
    window.addEventListener('at:active_trip_cleared', onSync);
    window.addEventListener('notes:changed', onSync);
    window.addEventListener('td:gear-closet-changed', onSync);
    window.addEventListener('weather:updated', onSync);
    window.addEventListener('td:weather-updated', onSync);
    // The emergency contact lives in `td_user_profile`, which IS in the storage
    // key list above — but that event only reaches other tabs. ProfilePanel
    // announces a same-tab save with this one, so setting an SOS contact from
    // the profile refreshes the card that reports it as missing (user report).
    window.addEventListener('td:user-profile-changed', onSync);
    // A check-in changes which stop is next, so the card that states it repaints
    // on the store's OWN announcement (its constant when loaded, so a rename
    // there cannot silently unsync this).
    window.addEventListener((window.WaypointCheckins && window.WaypointCheckins.EVENT) || 'td:waypoint-checkin', onSync);
  } catch (_) {}
}

function _brCleanupLiveSync(slotEl) {
  if (!slotEl || !slotEl.__brSyncWired || typeof window === 'undefined' ||
      typeof window.removeEventListener !== 'function') return;
  try {
    if (slotEl.__brActivateHandler && typeof slotEl.removeEventListener === 'function') {
      slotEl.removeEventListener('click', slotEl.__brActivateHandler);
      slotEl.removeEventListener('keydown', slotEl.__brActivateHandler);
    }
    if (slotEl.__brStorageHandler) window.removeEventListener('storage', slotEl.__brStorageHandler);
    if (slotEl.__brSyncHandler) {
      window.removeEventListener('trip:changed', slotEl.__brSyncHandler);
      window.removeEventListener('trip:updated', slotEl.__brSyncHandler);
      window.removeEventListener('td:trip-changed', slotEl.__brSyncHandler);
      window.removeEventListener('at:draft_saved', slotEl.__brSyncHandler);
      window.removeEventListener('at:confirm-state-changed', slotEl.__brSyncHandler);
      window.removeEventListener('at:active_trip_cleared', slotEl.__brSyncHandler);
      window.removeEventListener('notes:changed', slotEl.__brSyncHandler);
      window.removeEventListener('td:gear-closet-changed', slotEl.__brSyncHandler);
      window.removeEventListener('weather:updated', slotEl.__brSyncHandler);
      window.removeEventListener('td:weather-updated', slotEl.__brSyncHandler);
      window.removeEventListener('td:user-profile-changed', slotEl.__brSyncHandler);
      // The check-in listener is removed with the rest: the slot is gone, so a
      // stale handler would run `onSync` against a detached slot on every
      // check-in for the rest of the session (same constant as the add above).
      window.removeEventListener((window.WaypointCheckins && window.WaypointCheckins.EVENT) || 'td:waypoint-checkin', slotEl.__brSyncHandler);
    }
  } catch (_) {}
  slotEl.__brSyncWired = false;
  slotEl.__brSyncHandler = null;
  slotEl.__brStorageHandler = null;
}

function _brUnmount(slotEl) {
  if (slotEl) _brCleanupLiveSync(slotEl);
}

function _brRefresh(slotEl) {
  if (slotEl) _brMount(slotEl);
}

// ── Panel object ─────────────────────────────────────────────────────────

var BriefingPanel = {
  _isBridge: true,
  mount: _brMount,
  unmount: _brUnmount,
  refresh: _brRefresh,
  getContent: function (opts) { return _brBuildOverview(null, opts); }
};

if (typeof window !== 'undefined') {
  window.BriefingPanel = BriefingPanel;
}
