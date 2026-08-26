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

  var pillars = [
    { key: 'route', icon: '🚀', label: 'Start date passed — update it', done: hasRoute && !startPassed, na: false },
    { key: 'gear', icon: '🎒', label: (gear && gear.total > 0 ? gear.packed + ' of ' + gear.total + ' gear packed' : 'Pack your checklist'), done: !!(gear && gear.total > 0 && gear.packed === gear.total), na: !isPluginEnabled('gearManager') },
    { key: 'sos', icon: '📡', label: 'Set an emergency contact', done: !!(contact.name || contact.phone), na: false },
    { key: 'pitch', icon: '🏕️', label: wind != null ? 'Wind ' + wind + ' km/h at camp' : 'Verify camp pitch', done: wind != null && wind <= 20, na: !isPluginEnabled('pitch') },
    { key: 'weather', icon: '🌤️', label: hazNeedAck ? 'Review serious hazards' : 'Review the forecast', done: !!wData && !hazNeedAck, na: !isPluginEnabled('weather') }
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

  return {
    pct: pct,
    blocker: blocker,
    pillars: {
      route: hasRoute && !startPassed,
      weather: !isPluginEnabled('weather') || (!!wData && !hazNeedAck),
      gear: !isPluginEnabled('gearManager') || (gear && gear.total > 0 && gear.packed === gear.total),
      pitch: !isPluginEnabled('pitch') || (wind != null && wind <= 20),
      sos: !!(contact.name || contact.phone)
    }
  };
}

export function renderCompanionCardHtml(params) {
  var draft = params.draft;
  if (!draft) return '';

  var phase = params.phase || (draft ? 'prep' : 'idle');
  var gear = params.gear || { packed: 0, total: 0 };
  var verdict = params.verdict || computeCompanionReadiness(draft, gear, params.env);
  var departs = params.departs || '—';
  var crewTxt = params.crewTxt || '';
  var isPluginEnabled = (params.env && params.env.isPluginEnabled) || (function () { return true; });

  var gearTxt = gear.total > 0
    ? gear.packed + '/' + gear.total + ' pkd'
    : (phase === 'prep' ? 'Pack checklist' : '—');

  var pill = '', pillClass = '';
  if (phase === 'wrap') { pill = 'Completed'; pillClass = 'success'; }
  else if (phase === 'active') { pill = '\uD83D\uDFE2 On Trail'; pillClass = 'live'; }
  else { pill = (verdict.pct === 100 ? '100%' : verdict.pct + '%') + ' Ready'; pillClass = verdict.pct === 100 ? 'success' : 'warn'; }

  var microRadarHtml = '<div class="br-micro-radar" aria-label="5-pillar readiness summary">'
    + '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.route ? '' : ' warn') + '"></span><span>Route</span></div>'
    + (isPluginEnabled('weather') ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.weather ? '' : ' warn') + '"></span><span>Weather</span></div>' : '')
    + (isPluginEnabled('gearManager') ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.gear ? '' : ' warn') + '"></span><span>Gear</span></div>' : '')
    + (isPluginEnabled('pitch') ? '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.pitch ? '' : ' warn') + '"></span><span>Pitch</span></div>' : '')
    + '<div class="br-radar-pillar"><span class="br-dot' + (verdict.pillars.sos ? '' : ' warn') + '"></span><span>SOS</span></div>'
    + '</div>';

  var blockerHtml = '<div class="br-tp-blocker' + (verdict.blocker ? '' : ' ok') + '">'
    + (verdict.blocker
        ? '<span class="br-tp-ico" aria-hidden="true">' + verdict.blocker.icon + '</span> '
          + escapeHtml(verdict.blocker.label)
        : '✅ No blockers — ready to depart')
    + '</div>';

  return ''
    + '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1">'
    +   '<div class="br-card-head">'
    +     '<span class="br-card-title"><span class="br-chip">🚀</span> Trip Dialer' + (phase === 'active' ? '<span class="br-card-sub"> · Live</span>' : '') + '</span>'
    +     '<button type="button" class="br-card-toggle" aria-expanded="true" aria-label="Toggle Trip Dialer details" title="Collapse/Expand">▾</button>'
    +   '</div>'
    +   '<div class="br-card-sep"></div>'
    +   '<div class="br-tp-row">'
    +     '<span class="br-tp-pill ' + pillClass + '">' + escapeHtml(pill) + '</span>'
    +     '<span class="br-tp-pct">' + verdict.pct + '%</span>'
    +   '</div>'
    +   '<div class="br-tp-track" aria-hidden="true"><i style="width:' + verdict.pct + '%;"></i></div>'
    +   microRadarHtml
    +   blockerHtml
    +   '<div class="br-tp-grid">'
    +     '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🚀</span> Departs</span><strong class="br-tp-val">' + escapeHtml(departs) + '</strong></div>'
    +     (crewTxt ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">👥</span> Crew</span><strong class="br-tp-val">' + escapeHtml(crewTxt) + '</strong></div>' : '')
    +     (isPluginEnabled('gearManager') ? '<div class="br-tp-cell"><span class="br-tp-lbl"><span class="br-tp-ico" aria-hidden="true">🎒</span> Gear</span><strong class="br-tp-val">' + escapeHtml(gearTxt) + '</strong></div>' : '')
    +   '</div>'
    + '</div>';
}

export const TripDialerCompanionCard = {
  render: renderCompanionCardHtml
};

if (typeof window !== 'undefined') window.TripDialerCompanionCard = TripDialerCompanionCard;

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
