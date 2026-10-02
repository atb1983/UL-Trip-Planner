/**
 * TripDialerCompanionCard.mjs
 * Canonical Trip Dialer Companion card for the Briefing side panel.
 * 
 * Provides:
 * - 5-Micro-Pillars status dot radar (Route, Weather, Gear, Pitch, SOS)
 * - Executive Blocker & Milestone synthesis
 * - Departs / Timeline countdown
 * - Active Crew & Packed Gear telemetry
 */

export function computeCompanionReadiness(draft, gear, env) {
  var isPluginEnabled = (env && env.isPluginEnabled) || (function (pid) {
    try {
      if (typeof window !== 'undefined' && typeof window._isPluginEnabled === 'function') {
        return window._isPluginEnabled(pid);
      }
    } catch (_) {}
    return true;
  });

  var startPassed = false;
  try {
    if (draft && draft.startDate) {
      var ms = Date.parse(draft.startDate);
      if (!isNaN(ms) && ms < Date.now()) startPassed = true;
    }
  } catch (_) {}

  var hasRoute = !!(draft && (draft.origin || draft.destination));
  var wData = env && env.weatherData;
  var wind = env && env.peakWind;
  var contact = (env && env.emergencyContact) || {};
  var hazNeedAck = env && env.hazardsNeedAck;
  // Both fall back to the canonical AT readers when the host did not supply
  // them, so a caller that only fills the old env shape still gets the fix.
  var weatherNeedsReview = (env && typeof env.weatherNeedsReview === 'boolean') ? env.weatherNeedsReview : _weatherNeedsReview();
  var gearNeedsConfirm = (env && typeof env.gearNeedsConfirm === 'boolean') ? env.gearNeedsConfirm : _gearNeedsConfirm();
  // The PITCH pillar is overnight-only — there is no campsite on a four-hour
  // day fastpack, which is also why the rail hides the Pitch Guide for one.
  // The host may state it; otherwise it reads the canonical seam (GearPackCore
  // `_tripShapeFacts`), so the card cannot quietly disagree with the Trip
  // Dialer's own readiness over the same trip. Fails CLOSED: no bridge ⇒ not
  // an overnight trip ⇒ no pitch pillar, which is the safe direction.
  var overnightTrip = (env && typeof env.overnight === 'boolean') ? env.overnight : _overnightTrip(draft);
  var pitchApplies = isPluginEnabled('pitch') && overnightTrip;

  // Pillar order IS the blocker priority: route → weather → gear → pitch → sos,
  // matching the compact widget's readiness order and the order the radar
  // renders below. Diverging here is what made the card name a different
  // blocker than the Trip Dialer widget for the same trip (audit 2026-09).
  var pillars = [
    // Route keeps the 🗺️ icon the compact widget and the Full panel's rows
    // render for this pillar (the card's 🚀 is the Trip Dialer brand chip).
    { key: 'route', icon: '🗺️', label: _tdccT('dashboard.widget.tripDialerCompanion.pillarRoute', 'Start date passed — update it'), done: hasRoute && !startPassed, na: false },
    { key: 'weather', icon: '🌤️', label: hazNeedAck
        ? _tdccT('dashboard.widget.tripDialerCompanion.pillarHazards', 'Review serious hazards')
        : (weatherNeedsReview
            ? _tdccT('dashboard.widget.tripDialerCompanion.pillarWeatherReview', 'Review the weather warnings')
            : _tdccT('dashboard.widget.tripDialerCompanion.pillarWeather', 'Review the forecast')),
      // RED hazards escalate the blocker line (user request). Set on the
      // pillar so the renderer reads the verdict rather than re-deriving
      // hazardsNeedAck — the panel's fallback renderer and this card are the
      // same question and must not answer it twice.
      critical: !!hazNeedAck,
      // Forecast LOADED is not forecast REVIEWED. All three must hold: the
      // payload arrived, no red hazard is unacknowledged, and the conditions
      // step itself is satisfied (confirmed, or nothing to confirm).
      done: !!wData && !hazNeedAck && !weatherNeedsReview, na: !isPluginEnabled('weather') },
    { key: 'gear', icon: '🎒', label: (gear && gear.total > 0
        ? (gearNeedsConfirm
            ? _tdccT('dashboard.widget.tripDialerCompanion.pillarGearConfirm', '{packed} of {total} packed — confirm the pack', { packed: gear.packed, total: gear.total })
            : _tdccT('dashboard.widget.tripDialerCompanion.pillarGearPacked', '{packed} of {total} gear packed', { packed: gear.packed, total: gear.total }))
        : _tdccT('dashboard.widget.tripDialerCompanion.pillarGearPack', 'Pack your checklist')),
      // Packed is not CONFIRMED: the pack's Confirm bar sets packedComplete,
      // and until it does the pre-deploy hero already raises a gear caution.
      done: !!(gear && gear.total > 0 && gear.packed === gear.total) && !gearNeedsConfirm, na: !isPluginEnabled('gearManager') },
    { key: 'pitch', icon: '🏕️', label: wind != null
        ? _tdccT('dashboard.widget.tripDialerCompanion.pillarPitchWind', 'Wind {wind} km/h at camp', { wind: wind })
        : _tdccT('dashboard.widget.tripDialerCompanion.pillarPitch', 'Verify camp pitch'), done: wind != null && wind <= 20, na: !pitchApplies },
    { key: 'sos', icon: '📡', label: _tdccT('dashboard.widget.tripDialerCompanion.pillarSos', 'Set an emergency contact'), done: !!(contact.name || contact.phone), na: false }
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

  // The radar map is DERIVED from the same `pillars` array that picks the
  // blocker, so the dots and the blocker line can never disagree.
  //
  // It used to be a second, hand-written copy of every rule above — which is
  // why fixing the `pillars` array alone changed the blocker text but left the
  // radar dots green (user report: the card showed 100% Ready with five green
  // dots while warnings and a pack confirm were still outstanding). Two
  // implementations of one rule is the defect; there is now one.
  //
  // `na` (plugin disabled) maps to true, matching the loop above: a pillar that
  // does not apply is never counted as pending.
  var pillarMap = {};
  for (var k = 0; k < pillars.length; k++) {
    pillarMap[pillars[k].key] = pillars[k].na ? true : pillars[k].done;
  }

  return {
    pct: pct,
    blocker: blocker,
    pillars: pillarMap,
    // How many applicable pillars are still outstanding. The pill needs this
    // to stop over-claiming (see below); the radar cannot: a `na` pillar is
    // neither done nor pending, so counting them would over-state the work.
    pending: pending,
    total: done + pending,
    // Whether the pitch pillar counted at all. The radar is DERIVED from this
    // verdict, so the dot set has to be able to ask it here rather than
    // re-deriving the trip shape a second time (which is how a dot would end
    // up drawn for a pillar the verdict had already excluded).
    pitchApplies: pitchApplies,
    overnight: overnightTrip
  };
}

// Blockers that NAME THEIR REMEDY are controls, not sentences. The verdict's
// own copy tells the user what to do — "Start date passed — update it",
// "Set an emergency contact" — so a plain <div> made the card state a repair
// it would not perform, while the real control for the same repair sat in the
// Trip Dialer widget ("⏰ Actualizar Inicio"). Any blocker with a single
// destination renders as a real <button> that goes there; the rest keep the
// plain line, because "Add a route" / "Review the forecast" have no single
// editor and a button that opens the panel you are already inside is a
// control that lies.
//
// ONE owner for the action too. The card is rendered by TWO hosts (the
// Briefing panel and the Active Trip summary), each with its own delegated
// click handler, so a per-host switch on the action name is how the two would
// drift — and the Active Trip copy had no handler at all, so a button there
// would have bubbled to the card's own activation and opened the Trip Dialer
// over the top of the editor it promised. `runBlockerAction` is asked by both.
var BLOCKER_ACTIONS = {
  // Start date has passed → the ONE canonical past-start repair. It asks with
  // the shared time-change compare dialog, so a fix never lands silently, and
  // writes startDate/startTime/startSource:'now' (+5 min) to the draft. This is
  // the same seam the Trip Dialer's own "Update Start" button and the
  // Trip Dialer FULL widget's banner already call.
  route: 'fix-start',
  sos: 'emergency'
};

function runBlockerAction(action) {
  if (action === 'fix-start') {
    if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
      try { window.tdFixPastStart(); } catch (_) {}
      return true;
    }
    // The designer's seam is absent (pre-boot / a build without it). Do NOT
    // silently no-op: open the Trip Dialer, which owns the real control.
    if (typeof window !== 'undefined') {
      if (typeof window.globalOpenWidgetFullPanel === 'function') {
        try { window.globalOpenWidgetFullPanel('TripDialer'); } catch (_) {}
      } else if (typeof window.globalShowPanel === 'function') {
        try { window.globalShowPanel('activetrip'); } catch (_) {}
      }
    }
    return true;
  }
  if (action === 'emergency') {
    if (typeof window !== 'undefined' && typeof window.atOpenEmergencySetup === 'function') {
      try { window.atOpenEmergencySetup(); } catch (_) {}
    }
    return true;
  }
  return false;
}

export function renderCompanionCardHtml(params) {
  var draft = params.draft;
  if (!draft) return '';

  var phase = params.phase || (draft ? 'prep' : 'idle');
  var gear = params.gear || { packed: 0, total: 0 };
  var verdict = params.verdict || computeCompanionReadiness(draft, gear, params.env);
  var departs = params.departs || '—';
  var tripWindow = params.tripWindow || '';
  var crewTxt = params.crewTxt || '';
  var isPluginEnabled = (params.env && params.env.isPluginEnabled) || (function () { return true; });

  var gearTxt = gear.total > 0
    ? _tdccT('dashboard.widget.tripDialerCompanion.gearPacked', '{packed}/{total} pkd', { packed: gear.packed, total: gear.total })
    : (phase === 'prep' ? _tdccT('dashboard.widget.tripDialerCompanion.gearPackChecklist', 'Pack checklist') : '—');

  var pill = '', pillClass = '';
  if (phase === 'wrap') { pill = _tdccT('dashboard.widget.tripDialerCompanion.pillCompleted', 'Completed'); pillClass = 'success'; }
  else if (phase === 'active') { pill = _tdccT('dashboard.widget.tripDialerCompanion.pillOnTrail', '\uD83D\uDFE2 On Trail'); pillClass = 'live'; }
  else if (verdict.pending > 0) {
    // "% READY" was the defect (user report: 60% Ready with a serious hazard
    // still to acknowledge). The arithmetic was never wrong — 3 of 5 pillars
    // clear IS 60% — but the word beside it claimed something the score does
    // not mean: a percentage says how much is done, never that you may go.
    // A departure gate counted the same as "set an emergency contact", so a
    // trip that cannot legally start still read as 60% of the way there.
    //
    // The number is untouched and the outstanding count is the same set the
    // radar dots and the blocker line are drawn from, so the pill, the dots
    // and the blocker can no longer tell three different stories.
    pill = _tdccT('dashboard.widget.tripDialerCompanion.pillToReview', '{pct}% · {n} checks to review', { pct: verdict.pct, n: verdict.pending });
    pillClass = 'warn';
  }
  else { pill = _tdccT('dashboard.widget.tripDialerCompanion.pillReady', '{pct}% Ready', { pct: verdict.pct }); pillClass = 'success'; }

  var radarLabel = function (key, fallback) {
    return '<span>' + _tdccEsc(_tdccT(key, fallback)) + '</span>';
  };
  // The label states the pillars this radar ACTUALLY draws. It used to be the literal
  // "5-pillar", which already lied whenever the pitch plugin was off and now
  // lies on every day trip (no camp ⇒ no pitch pillar) — a screen reader would
  // announce a fifth pillar that is not on screen.
  var microRadarHtml = '<div class="br-micro-radar" aria-label="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.radarAria', '{n}-pillar readiness summary', { n: verdict.total })) + '">'
    + '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.route ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarRoute', 'Route') + '</div>'
    + (isPluginEnabled('weather') ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.weather ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarWeather', 'Weather') + '</div>' : '')
    + (isPluginEnabled('gearManager') ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.gear ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarGear', 'Gear') + '</div>' : '')
    + (verdict.pitchApplies ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.pitch ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarPitch', 'Pitch') + '</div>' : '')
    + '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.sos ? '' : ' warn') + '"></span>' + radarLabel('dashboard.widget.tripDialerCompanion.radarSos', 'SOS') + '</div>'
    + '</div>';

  var blockerHtml = (function () {
    var action = verdict.blocker ? BLOCKER_ACTIONS[verdict.blocker.key] : null;
    var body = verdict.blocker
      ? '<span class="br-tp-ico" aria-hidden="true">' + verdict.blocker.icon + '</span> '
        + _tdccEsc(verdict.blocker.label)
      : _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.noBlockers', '✅ No blockers — ready to depart'));
    if (!action) {
      return '<div class="br-tp-blocker' + (verdict.blocker ? (verdict.blocker.critical ? ' critical' : '') : ' ok') + '">' + body + '</div>';
    }
    // A real <button>, not role="button": Enter/Space, focus order and the
    // 44px target then come from the element. It is NESTED INSIDE a card that
    // is itself role="button", which is why every host's delegated handler must
    // stop this activation from also reaching the card.
    return '<button type="button" class="br-tp-blocker br-tp-blocker--action'
      + (verdict.blocker.critical ? ' critical' : '')
      + '" data-br-blocker-action="' + action + '">'
      + body
      + '<span class="br-tp-blocker-cta" aria-hidden="true">→</span>'
      + '</button>';
  })();


  return ''
    + '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip">🚀</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.title', 'Trip Dialer')) + (phase === 'active' ? '<span class="br-card-sub">' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.live', ' · Live')) + '</span>' : '') + '</span>'
    +     '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.toggleAria', 'Toggle Trip Dialer details')) + '" title="' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.toggleTitle', 'Collapse/Expand')) + '">▾</button>'
    +   '</div>'
    +   '<div class="br-card-sep"></div>'
    +   '<div class="br-tp-row">'
    +     '<span class="br-tp-pill ' + pillClass + '">' + _tdccEsc(pill) + '</span>'
    +     '<span class="br-tp-pct">' + verdict.pct + '%</span>'
    +   '</div>'
    +   '<div class="br-tp-track" aria-hidden="true"><i style="width:' + verdict.pct + '%;"></i></div>'
    +   microRadarHtml
    +   blockerHtml
    +   '<div class="br-tp-grid">'
  // Each value carries a `title` holding the same escaped string: the value is
  // clamped to ONE line (see .br-tp-val in BriefingPanel.css), so a long window
  // like "Sep 25 23:33 – Sep 26 08:25" ellipsizes and the tooltip keeps the
  // full text reachable. A `title` is a TEXT attribute, so it carries the plain
  // escaped string — never markup (AGENTS.md §3.6).
    +     '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🚀</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.cellDeparts', 'Departs')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(departs) + '">' + _tdccEsc(departs) + '</strong></div>'
    +     (tripWindow ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🗓️</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.cellWindow', 'Window')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(tripWindow) + '">' + _tdccEsc(tripWindow) + '</strong></div>' : '')
    +     (crewTxt ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">👥</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.cellCrew', 'Crew')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(crewTxt) + '">' + _tdccEsc(crewTxt) + '</strong></div>' : '')
    +     (isPluginEnabled('gearManager') ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🎒</span> ' + _tdccEsc(_tdccT('dashboard.widget.tripDialerCompanion.cellGear', 'Gear')) + '</span><strong class="br-tp-val" title="' + _tdccEsc(gearTxt) + '">' + _tdccEsc(gearTxt) + '</strong></div>' : '')
    +   '</div>'
    + '</div>';
}

// ── Canonical param collector ───────────────────────────────────────────
// Gathers every input the card needs from the app's canonical sources so
// that EVERY surface rendering the card (Briefing side panel, Active Trip
// inspector, …) feeds it the SAME numbers instead of re-deriving them and
// drifting. opts:
//   { state, isPluginEnabled, weatherData, peakWind, hazardsNeedAck }
//   - state            'pre-deploy' | 'active' | 'complete' (optional;
//                      derived from window.atDeriveTripState / the mission
//                      stamps when omitted)
//   - isPluginEnabled  (id) => boolean (optional; falls back to
//                      window._isPluginEnabled, then the plugin_<id> key)
//   - weatherData      live weather payload (optional; read from the shared
//                      weather bridge for the draft's origin when omitted)
//   - hazardsNeedAck   boolean (optional; read from
//                      window.atHazardsNeedAcknowledgement when omitted)
export function collectCompanionParams(draft, opts) {
  opts = opts || {};
  var pluginOn = (typeof opts.isPluginEnabled === 'function') ? opts.isPluginEnabled : _defaultPluginOn;
  var phase = opts.state === 'active' ? 'active'
    : (opts.state === 'complete' ? 'wrap' : _phaseFromEnvironment());
  var gear = _gearFromChecklist();
  var wData = (opts.weatherData !== undefined)
    ? opts.weatherData : _weatherForDraft(draft, pluginOn);
  var wind = (opts.peakWind !== undefined) ? opts.peakWind : _peakWind(wData);
  var contact = _emergencyContact();
  var hazNeedAck = (typeof opts.hazardsNeedAck === 'boolean')
    ? opts.hazardsNeedAck : _hazardsNeedAck();
  return {
    draft: draft,
    phase: phase,
    gear: gear,
    departs: _departsFromDate(draft && draft.startDate),
    tripWindow: _tripWindowLabel(draft),
    crewTxt: _crewTxt(draft, pluginOn),
    env: {
      isPluginEnabled: pluginOn,
      weatherData: wData || null,
      peakWind: wind,
      emergencyContact: contact,
      hazardsNeedAck: hazNeedAck,
      weatherNeedsReview: _weatherNeedsReview(),
      gearNeedsConfirm: _gearNeedsConfirm(),
      // Stated, not re-derived: the host already knows the trip shape, and the
      // card is asked about pitch only when the trip actually camps.
      overnight: _overnightTrip(draft)
    }
  };
}

export const TripDialerCompanionCard = {
  render: renderCompanionCardHtml,
  collect: collectCompanionParams,
  // Perform a `data-br-blocker-action` value. Exported so BOTH hosts ask the one
  // owner instead of each growing its own switch (see BLOCKER_ACTIONS above).
  runBlockerAction: runBlockerAction,
  // Read by a host that renders its own pre-bridge fallback markup, so the
  // fallback's table cannot drift from this one.
  blockerActions: BLOCKER_ACTIONS
};

if (typeof window !== 'undefined') window.TripDialerCompanionCard = TripDialerCompanionCard;

// Private helpers (not part of the public card API).

function _defaultPluginOn(id) {
  try {
    if (typeof window !== 'undefined' && typeof window._isPluginEnabled === 'function') {
      return !!window._isPluginEnabled(id);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + id) !== 'false';
    }
  } catch (_) {}
  return true;
}

// Trip phase from the live state machine, then the mission stamps — the same
// ladder the Active Trip view and the briefing panel use.
function _phaseFromEnvironment() {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = window.atDeriveTripState();
      if (st === 'active') return 'active';
      if (st === 'complete') return 'wrap';
      return 'prep';
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (window.localStorage.getItem('mission_completed_at')) return 'wrap';
      if (window.localStorage.getItem('mission_deployed_at')) return 'active';
    }
  } catch (_) {}
  return 'prep';
}

// Packed / total from the canonical gear checklist key (td_gear_checklist),
// which the Gear Closet + checklist surfaces write.
function _gearFromChecklist() {
  var out = { packed: 0, total: 0 };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return out;
    var raw = window.localStorage.getItem('td_gear_checklist');
    if (!raw) return out;
    var data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return out;
    if (Array.isArray(data)) {
      for (var i = 0; i < data.length; i++) {
        var entry = data[i];
        if (entry && typeof entry === 'object') { if (entry.packed) out.packed++; }
        else if (entry) { out.packed++; }
      }
      out.total = data.length;
      return out;
    }
    var keys = Object.keys(data);
    for (var k = 0; k < keys.length; k++) if (data[keys[k]]) out.packed++;
    out.total = keys.length;
  } catch (_) {}
  return out;
}

// Live weather for the draft's origin through the shared service bridge
// (same seam the Trip Dialer widget reads).
function _weatherForDraft(draft, pluginOn) {
  try {
    if (pluginOn && !pluginOn('weather')) return null;
    var ws = (typeof window !== 'undefined') && (window.__tdWeatherService || window.WeatherInteractor);
    if (ws && typeof ws.getWeatherData === 'function') {
      return ws.getWeatherData((draft && draft.origin) || 'Mock City', false,
        (draft && draft.forecastSource) || 'live') || null;
    }
  } catch (_) {}
  return null;
}

function _peakWind(wData) {
  if (!wData) return null;
  try {
    if (wData.days && wData.days[0] && typeof wData.days[0].wind === 'number') return wData.days[0].wind;
    if (wData.current && typeof wData.current.wind === 'number') return wData.current.wind;
  } catch (_) {}
  return null;
}

// Emergency contact the user stored on their profile (Crew & SOS pillar).
function _emergencyContact() {
  var out = { name: '', phone: '' };
  try {
    if (typeof window === 'undefined' || !window.localStorage) return out;
    var raw = window.localStorage.getItem('td_user_profile');
    if (raw) {
      var parsed = JSON.parse(raw) || {};
      out.name = String(parsed.emergencyName || '').trim();
      out.phone = String(parsed.emergencyPhone || '').trim();
    }
  } catch (_) {}
  return out;
}

// Has the user still got weather warnings to review?
//
// The pillar used to answer a DIFFERENT question — "did the weather request
// return anything?" (`done: !!wData && !hazNeedAck`). Those are not the same
// question: a forecast that loads fine can still carry HIGH/MED advisories
// the user has not confirmed, so the pillar read green and the card claimed
// 100% Ready while the review was still outstanding (user report: "I still
// have to review the weather condition warnings… the trip dialer doesn't
// detect that that is the case"). The canonical rule already existed in the
// Active Trip view — atWeatherStepSatisfied — so this READS it rather than
// re-deriving a weaker version. Degrades to `false` when that view is not
// mounted, which is the pre-existing behaviour.
function _weatherNeedsReview() {
  try {
    if (typeof window !== 'undefined' && typeof window.atWeatherStepSatisfied === 'function') {
      return !window.atWeatherStepSatisfied();
    }
  } catch (_) {}
  return false;
}

// Is the gear pack ticked but NOT confirmed?
//
// The pillar used to answer "is every box ticked?" (`packed === total`).
// Ticking is not confirming: `packedComplete` is set by the pack's own Confirm
// bar (globalFinishPacking), and the app already treats an unconfirmed pack as
// a real outstanding state — the pre-deploy hero shows a gear caution and the
// start dialog warns before proceeding. The canonical rule is
// atGearPackPending, so this reads it. It is deliberately NOT a hard gate: it
// only colours the pillar, matching that rule's documented "never a hard gate"
// stance (Start stays reachable through the soft-caution dialog).
// The canonical trip-shape answer (GearPackCore `_tripShapeFacts`), reached
// through the `window.__tdTripShapeFacts` seam because this card is loaded as
// a classic include. Fails CLOSED: no bridge ⇒ not an overnight trip.
function _overnightTrip(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.__tdTripShapeFacts === 'function') {
      var facts = window.__tdTripShapeFacts(draft || (typeof window !== 'undefined' && window.atReadTripDraft ? window.atReadTripDraft() : null));
      return !!(facts && facts.overnight);
    }
  } catch (_) {}
  return false;
}

function _gearNeedsConfirm() {
  try {
    if (typeof window !== 'undefined' && typeof window.atGearPackPending === 'function') {
      return !!window.atGearPackPending();
    }
  } catch (_) {}
  return false;
}

// Serious (red) hazards still awaiting acknowledgement — the live confirm
// state when the Active Trip view is mounted, else the DOM warn-red CTA.
function _hazardsNeedAck() {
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

function _departsFromDate(iso) {
  if (!iso) return '—';
  try {
    var ms = Date.parse(iso);
    if (isNaN(ms)) return '—';
    var diff = ms - Date.now();
    if (diff <= 0) return _tdccT('dashboard.widget.tripDialerCompanion.departsToday', 'Today');
    // Sub-day aware (user report): the old whole-day rounding collapsed
    // anything under half a day to a floor of 1, so a departure minutes
    // away read "1d left". Under 24h the countdown now counts hours and
    // minutes instead of lying about a whole day.
    var mins = Math.round(diff / 60000);
    if (mins < 60) return _tdccT('dashboard.widget.tripDialerCompanion.departsInMinutes', 'in {n}m', { n: Math.max(1, mins) });
    var hours = Math.floor(mins / 60);
    if (hours < 24) {
      var rem = mins % 60;
      return rem > 0
        ? _tdccT('dashboard.widget.tripDialerCompanion.departsInHoursMinutes', 'in {h}h {m}m', { h: hours, m: rem })
        : _tdccT('dashboard.widget.tripDialerCompanion.departsInHours', 'in {h}h', { h: hours });
    }
    return _tdccT('dashboard.widget.tripDialerCompanion.departsDaysLeft', '{n}d left', { n: Math.round(diff / 86400000) });
  } catch (_) { return '—'; }
}

// Planned trip window — the canonical `atTripRangeLabel` string
// ("<departure> – <return>", sub-day / multi-day aware) that the hero, the
// briefing panel and the status cards read, so the companion card can never
// disagree about the departure time or the planned return date/time. Returns
// '' when the seam is not loaded (pre-bridge boot) rather than inventing a
// window from different math.
function _tripWindowLabel(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.atTripRangeLabel === 'function') {
      var rl = window.atTripRangeLabel(draft);
      if (rl) return String(rl);
    }
  } catch (_) {}
  return '';
}

// Crew composition for the selected trip crew only (the draft's comma-
// separated id list) — counting the whole roster inflated the cell.
function _crewTxt(draft, pluginOn) {
  try {
    if (pluginOn && !pluginOn('adventureTeam')) return '';
    var members = null;
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getCrewMembers === 'function') {
        var m = window.appDataStore.getCrewMembers();
        if (Array.isArray(m)) members = m;
      }
    } catch (_) {}
    if (!members && typeof window !== 'undefined' && window.localStorage) {
      var list = [];
      ['crew_explorers_list', 'crew_partners_list'].forEach(function (key) {
        try {
          var raw = window.localStorage.getItem(key);
          var parsed = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) list = list.concat(parsed);
        } catch (_) {}
      });
      members = list;
    }
    var selected = String((draft && draft.crew) || '').split(',')
      .map(function (id) { return String(id || '').trim(); })
      .filter(function (id) { return !!id; });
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
        if (!sm) { humans++; continue; }
        if (sm.type === 'partner') pets++; else humans++;
      }
    } else if (selected.length) {
      humans = selected.length;
    }
    humans = humans > 0 ? humans : 1;
    // Pet pluralisation lives in the dict, not in hand-rolled string math.
    var petTxt = pets > 0
      ? (pets > 1
        ? _tdccT('dashboard.widget.tripDialerCompanion.crewPets', '{n} pets', { n: pets })
        : _tdccT('dashboard.widget.tripDialerCompanion.crewPet', '{n} pet', { n: pets }))
      : '';
    if (humans > 1 && petTxt) {
      return _tdccT('dashboard.widget.tripDialerCompanion.crewHumansPets', '{humans} · {pets}', { humans: humans, pets: petTxt });
    }
    if (humans > 1) return String(humans);
    return petTxt;
  } catch (_) { return ''; }
}

// ── i18n seam ──────────────────────────────────────────────────────────
// The card renders in the Briefing side panel AND the Active Trip inspector,
// so it resolves its copy the same way the widgets do: the flat bridge dict
// (window.globalT) first, then the per-locale object dict (window.i18nDict),
// then the English fallback baked into the call site. Before this the card was
// English-only on every surface for `es` users (audit 2026-09).
function _tdccLocale() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var s = window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    }
  } catch (_) {}
  try {
    // Prefer the page's navigator (window.navigator) over any host global so
    // the card follows the browser locale, not an embedder default.
    var nav = (typeof window !== 'undefined' && window.navigator)
      || (typeof navigator !== 'undefined' ? navigator : null);
    if (nav && nav.language) {
      var l = String(nav.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
  } catch (_) {}
  return 'en';
}

function _tdccT(key, fallback, vars) {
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
        var locale = _tdccLocale();
        if (entry && typeof entry === 'object') out = (entry[locale] || entry.en) || out;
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

function _tdccEsc(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
