/**
 * PitchGuidePanel.mjs — Full Campsite Pitch Guide & Simulator Inspector Panel.
 * ==============================================================================
 *
 * Full-width visual campsite simulator (1:1 port of the polished v2 mockup,
 * proposal/pitch_guide_multiday_campsite_mockup.html). Features:
 *   - Multiday itinerary pitch schedule (per-day advice + 6 quality factors)
 *   - Single-column interactive blueprint: sun/moon time engine, dynamic
 *     shadows, ambient lighting, animated wind streamlines, compass rose
 *   - Campsite surface scenarios (rocky / grass / river / shale / dirt):
 *     per-scenario staking advice, shelter placement, terrain tint + env badges
 *   - 4 generic shelter models (Bivy / Tarp / Lanshan 1 Pro / Big Dome) with
 *     per-shelter staking kit summaries
 *   - Real-time aerodynamic alignment scoring (OPTIMAL / MODERATE / POOR)
 *   - Canvas HUDs: wind+gusts, heading+aero, celestial tracking, staking kit
 *
 * Mount contract:
 *   window.PitchGuidePanel.mount(slotEl, props)
 *   window.PitchGuidePanel.unmount(slotEl)
 *
 * Conventions:
 *   - Keeps the implementation wins over the mockup: live per-day weather,
 *     canonical `_computePitchScore` (via window bridge when loaded), demo
 *     honesty (sample-data banner), i18n via globalT, a11y (real controls).
 */

'use strict';

var WIND_DIR_NAMES = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

function _pgWindDirName(deg) {
  if (deg == null) return '—';
  var index = Math.round(((deg % 360) + 360) % 360 / 22.5) % 16;
  return WIND_DIR_NAMES[index];
}

function _pgScoreColor(score) {
  if (score >= 80) return '#10b981';
  if (score >= 60) return '#f59e0b';
  return '#ef4444';
}

function _pgScoreGrade(score) {
  if (score >= 80) return 'Excellent';
  if (score >= 65) return 'Good';
  if (score >= 50) return 'Fair';
  return 'Poor';
}

function _pgEsc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// i18n — English fallbacks; real EN/ES entries live in js/i18n-dict.mjs.
function _pgT(key, fallback) {
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    var t = window.globalT(key);
    if (t) return t;
  }
  return fallback || key;
}

// ── Canonical pitch scorer ────────────────────────────────────────
// Mirrors the widget/full scorers. When the shared window bridge is
// loaded (PitchWidget exposes `window._computePitchScore`), prefer it so
// every surface grades the same camp conditions.
function _pgLocalPitchScore(d) {
  var score = 100;
  if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
  else if (d.windSpeed > 15) score -= 8;
  if (d.rain > 50) score -= 20;
  else if (d.rain > 30) score -= 10;
  else if (d.rain > 15) score -= 4;
  if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
  else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
  if (d.temp < 0) score -= 15;
  else if (d.temp < 5) score -= 8;
  return Math.max(15, Math.min(100, Math.round(score)));
}

function _pgComputePitchScore(d) {
  if (typeof window !== 'undefined' && typeof window._computePitchScore === 'function') {
    try { return window._computePitchScore(d); } catch (_) {}
  }
  return _pgLocalPitchScore(d);
}

// ── Surface scenarios (port of the mockup's Surface picker) ────────
// Each scenario re-skins the blueprint, moves the shelter anchor,
// rewrites the staking HUD + env badges, and injects tactical advice.
var SURFACE_SCENARIOS = {
  rocky: {
    label: 'Rocky Terrain',
    anchor: { x: 410, y: 255 },
    groundType: 'Granite / Gravel · Hard stake hold',
    adviceText: '• <strong>Deadman anchors:</strong> Weight windward guylines with flat 10kg+ rocks on granite slabs.<br>' +
      '• <strong>45° insertion:</strong> Drive Y-stakes into soil pockets between rock cracks at 45°, never straight down.<br>' +
      '• <strong>Pole height:</strong> Drop poles ~5cm so the fly sits flush — granite gaps create drafts.',
    env: {
      terrain: 'Alpine Ridge (Granite / Gravel)',
      terrainSub: 'Hard stake hold · Rocky gravel',
      water: '85m (Alpine Creek)',
      waterSub: 'Exceeds 60m LNT regulation',
      bugs: 'Low (2°C + Wind)',
      bugsSub: 'No mosquito pressure overnight',
      bugsColor: '#10b981'
    },
    advice: [
      { ico: '🪨', title: 'Deadman Rock Anchors', desc: 'Use 10kg+ flat rocks on windward guylines — standard stakes can\'t bite granite.', type: 'amber' },
      { ico: '⛏️', title: 'Crack-Insertion Staking', desc: 'Angle Y-stakes 45° into soil pockets between rock slabs for maximum pull-out resistance.', type: 'blue' }
    ]
  },
  grass: {
    label: 'Alpine Grass',
    anchor: { x: 470, y: 205 },
    groundType: 'Loam meadow · Easy stake hold',
    adviceText: '• <strong>Soft loam holds:</strong> Standard 6-stake pitch bites cleanly — no deadman needed.<br>' +
      '• <strong>Drainage:</strong> Choose the highest meadow crown so rain sheets away from the bathtub floor.<br>' +
      '• <strong>Tree spacing:</strong> Stay 8m+ out from the spruce drip line to dodge branch-fall.',
    env: {
      terrain: 'Lake Meadow (Soft Loam)',
      terrainSub: 'Easy stake hold · Drainable crown',
      water: '65m (Buffer Cleared)',
      waterSub: 'Pitched on the meadow crown',
      bugs: 'Moderate (Repellent at dusk)',
      bugsSub: 'Damp grass attracts mosquitoes',
      bugsColor: '#f59e0b'
    },
    advice: [
      { ico: '🌱', title: 'High-Crown Pitch', desc: 'Set up on the meadow crest so morning dew and rain drain away from the floor.', type: 'green' },
      { ico: '🌲', title: 'Drip-Line Clearance', desc: 'Keep 8m+ from spruce trunks — falling branches and needle rain miss the fly.', type: 'blue' }
    ]
  },
  river: {
    label: 'Riverbank Gravel',
    anchor: { x: 300, y: 320 },
    groundType: 'River gravel · Wide stakes',
    adviceText: '• <strong>Flood-line safety:</strong> Pitch above the visible high-water mark — gravel bars flood fast.<br>' +
      '• <strong>Wide stakes:</strong> Use wide Y-stakes or sand stakes; thin pegs won\'t hold in gravel.<br>' +
      '• <strong>LNT:</strong> Stay 60m+ (200ft) from the creek and pack out any scoured debris.',
    env: {
      terrain: 'Riverbank Gravel',
      terrainSub: 'Soft gravel · Wide-stake grip',
      water: '35m (Alpine Creek)',
      waterSub: '⚠ Within 60m LNT — camp above the flood line',
      bugs: 'High at dusk (Repellent mandatory)',
      bugsSub: 'Standing water pools breed mosquitoes',
      bugsColor: '#f87171'
    },
    advice: [
      { ico: '🏞️', title: 'Above the Flood Line', desc: 'Gravel bars are flood-prone — camp on the highest shelf above the high-water mark.', type: 'rose' },
      { ico: '🪱', title: 'Sand & Wide Stakes', desc: 'Thin pegs pull straight out of gravel. Use wide Y-stakes or stake rocks over guylines.', type: 'amber' }
    ]
  },
  shale: {
    label: 'Shale Slope',
    anchor: { x: 390, y: 235 },
    groundType: 'Fractured shale · 30-40° stakes',
    adviceText: '• <strong>Bedding-plane staking:</strong> Drive stakes at 30-40° along the shale bedding plane, not against it.<br>' +
      '• <strong>Flake-pile anchors:</strong> Stack flat shale flakes over guylines — friction holds better than penetration.<br>' +
      '• <strong>Slope awareness:</strong> Avoid convex crests where debris sheets shed overnight.',
    env: {
      terrain: 'Shale Slope (Fractured)',
      terrainSub: 'Slick flakes · 30-40° stake angle',
      water: 'No reliable water (2h carry)',
      waterSub: 'Carry 3L+ for camp',
      bugs: 'None (Exposed, windy)',
      bugsSub: 'Wind keeps insects away',
      bugsColor: '#10b981'
    },
    advice: [
      { ico: '🗻', title: 'Bedding-Plane Staking', desc: 'Insert stakes 30-40° along the shale bedding plane — against it they shear straight out.', type: 'amber' },
      { ico: '🪨', title: 'Flake-Pile Anchors', desc: 'Stack flat shale flakes over guylines for a low-weight deadman that grips on friction.', type: 'blue' }
    ]
  },
  dirt: {
    label: 'Exposed Dirt',
    anchor: { x: 420, y: 265 },
    groundType: 'Loose dirt · Wide Y-stakes',
    adviceText: '• <strong>No natural windbreak:</strong> Fully exposed site — verify the aero heading before committing.<br>' +
      '• <strong>Loose-dirt stakes:</strong> Wide Y-stakes buried at 45°; tamp soil back over the stake head.<br>' +
      '• <strong>Spare rocks:</strong> Carry 2-3 rocks for storm guylines — there is nothing to tie off here.',
    env: {
      terrain: 'Exposed Dirt Bench',
      terrainSub: 'Loose topsoil · Poor stake hold',
      water: '2km (Pack in 4L+)',
      waterSub: 'Dry camp — plan the water carry',
      bugs: 'Low',
      bugsSub: 'Dry ground, minimal breeding',
      bugsColor: '#10b981'
    },
    advice: [
      { ico: '⚠️', title: 'Zero Natural Protection', desc: 'No boulders or trees — wind hits the fly at full speed. Aero alignment is critical here.', type: 'rose' },
      { ico: '🪵', title: 'Buried Y-Stakes', desc: 'Wide Y-stakes at 45° with tamped soil; expect to re-stake after heavy gusts.', type: 'amber' }
    ]
  }
};

// Per-shelter staking kit summaries (port of the mockup's summaryText).
var SHELTER_KITS = {
  bivy: '• 4× Corner Stakes · 1× Hooped Arch Wire · No trekking poles needed.',
  tarp: '• 6× Guyline Stakes · 2× Trekking Poles (125cm front / 85cm rear).',
  normal: '• 6× Total Stakes: 4 Corners + 1 Windward Apex Anchor + 1 Vestibule Peak · 1× Trekking Pole (125cm).',
  big: '• 10-12× Heavy-Duty Stakes · 3-4 Crossing Geodesic DAC Aluminum Poles.'
};

// ── Synthetic / Live Itinerary Generator ─────────────────────────
function _pgGetItineraryDays() {
  var draft = null;
  if (typeof window !== 'undefined' && window.atReadTripDraft) {
    try { draft = window.atReadTripDraft(); } catch (_) {}
  }

  var wx = null;
  if (typeof window !== 'undefined') {
    var ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
    if (ws && typeof ws.getWeatherData === 'function') {
      try {
        var origin = (draft && draft.origin) || 'Current Location';
        wx = ws.getWeatherData(origin, false, 'live');
      } catch (_) {}
    }
  }

  // The old mockup itinerary below is retained only as a compatibility
  // shape for the live merge. Never expose it when the provider has no
  // usable weather response; the builder returns the honest no-data state.
  if (!wx || !wx.current || !Array.isArray(wx.days) || wx.days.length === 0) {
    var noWeatherDays = [];
    noWeatherDays.hasLive = false;
    return noWeatherDays;
  }

  var hasUsableWeatherDay = false;
  for (var wi = 0; wi < wx.days.length; wi++) {
    var weatherSource = wx.days[wi] && (wx.days[wi].current || wx.days[wi].peak || wx.days[wi].start);
    if (weatherSource && typeof weatherSource.wind === 'number' &&
        (typeof weatherSource.windDeg === 'number' || typeof weatherSource.windDirection === 'number') &&
        typeof weatherSource.temp === 'number' && typeof weatherSource.rain === 'number') {
      hasUsableWeatherDay = true;
      break;
    }
  }
  if (!hasUsableWeatherDay) {
    var incompleteWeatherDays = [];
    incompleteWeatherDays.hasLive = false;
    return incompleteWeatherDays;
  }

  // Live itinerary rows are required before the mockup shape can be used.
  var days = [
    {
      dayNum: 1,
      label: 'Day 1',
      dateLabel: 'Aug 24',
      campName: (draft && draft.origin) || 'Lake Serene Shore',
      elev: '1,820m · Tree Shelter',
      windSpeed: 16,
      windDeg: 225,
      windDir: 'SW',
      gust: 24,
      temp: 7,
      rain: 20,
      optimalHeading: 45,
      terrain: 'Lake Meadow (Loam)',
      water: '65m (Buffer Cleared)',
      moon: 'Waxing Crescent 35%',
      moonIllum: 35,
      bugs: 'Moderate (Repellent at dusk)',
      factors: { wind: 88, shelter: 92, ground: 90, drainage: 85, condensation: 74, lnt: 95 },
      advice: [
        { ico: '🌲', title: 'Dense Pine Windbreak', desc: 'Protected by mature spruce stand to the SW. Pitch 8m out from tree drip line.', type: 'green' },
        { ico: '💧', title: 'Dew & Moisture Management', desc: 'High lakeside humidity. Keep vestibule flaps tied half-open for airflow.', type: 'blue' },
        { ico: '⛺', title: 'Standard 120cm Pole Height', desc: 'Calm night forecast. Standard pitch gives ample headspace and ventilation.', type: 'blue' }
      ]
    },
    {
      dayNum: 2,
      label: 'Day 2',
      dateLabel: 'Aug 25',
      campName: 'Granite Pass Ridge',
      elev: '2,420m · High Exposure',
      windSpeed: 34,
      windDeg: 340,
      windDir: 'NNW',
      gust: 48,
      temp: 2,
      rain: 10,
      optimalHeading: 160,
      terrain: 'Alpine Ridge (Granite/Gravel)',
      water: '85m (Alpine Creek)',
      moon: 'Waxing Gibbous 72%',
      moonIllum: 72,
      bugs: 'Low (2°C + Wind)',
      factors: { wind: 55, shelter: 88, ground: 62, drainage: 95, condensation: 78, lnt: 92 },
      advice: [
        { ico: '🌬️', title: 'Windward Taper into 34 km/h Gusts', desc: 'Orient the lowest aerodynamic taper into NNW wind. Lock windward vestibule shut.', type: 'rose' },
        { ico: '🏕️', title: 'Drop Trekking Poles 5cm for Storm Pitch', desc: 'Drop pole to 120cm so fly perimeter sits flush to the granite, eliminating drafts.', type: 'blue' },
        { ico: '🪨', title: 'Use Natural Granite Lee & Deadman Rocks', desc: 'Pitch 6m southeast of 2.8m boulder. Weight windward stakes with 10kg+ flat rocks.', type: 'amber' },
        { ico: '🚪', title: 'Leeward Entrance & Apex Ventilation', desc: 'Use only southeast door for entry. Keep apex vent cracked for moisture release.', type: 'green' }
      ]
    },
    {
      dayNum: 3,
      label: 'Day 3',
      dateLabel: 'Aug 26',
      campName: 'Pine Valley Basin',
      elev: '1,380m · Forest Protected',
      windSpeed: 9,
      windDeg: 180,
      windDir: 'S',
      gust: 14,
      temp: 11,
      rain: 5,
      optimalHeading: 0,
      terrain: 'Deep Forest (Soft Loam)',
      water: '120m (Spring)',
      moon: 'Full Moon 98%',
      moonIllum: 98,
      bugs: 'Low',
      factors: { wind: 98, shelter: 96, ground: 95, drainage: 90, condensation: 88, lnt: 98 },
      advice: [
        { ico: '✨', title: 'Near-Zero Wind Conditions', desc: 'Completely sheltered forest basin. Orient shelter for morning sunrise view.', type: 'green' },
        { ico: '🌕', title: 'Bright Full Moon Overnight', desc: 'Pack sleep eye mask. Easy night navigation without headlamp.', type: 'blue' },
        { ico: '🌲', title: 'Easy Staking Ground', desc: 'Soft soil holds stakes easily. Pitch high for maximum interior volume.', type: 'blue' }
      ]
    },
    {
      dayNum: 4,
      label: 'Day 4',
      dateLabel: 'Aug 27',
      campName: 'Emerald Tarn Bench',
      elev: '1,950m · Meadow Slopes',
      windSpeed: 20,
      windDeg: 290,
      windDir: 'WNW',
      gust: 28,
      temp: 5,
      rain: 15,
      optimalHeading: 110,
      terrain: 'Firm Meadow Soil',
      water: '75m (Tarn Outlet)',
      moon: 'Waning Gibbous 88%',
      moonIllum: 88,
      bugs: 'Low',
      factors: { wind: 72, shelter: 80, ground: 78, drainage: 88, condensation: 70, lnt: 90 },
      advice: [
        { ico: '🏔️', title: 'WNW Wind Exposure', desc: 'Quartering wind off the tarn. Tension side storm guylines before dark.', type: 'amber' },
        { ico: '🌤️', title: 'Late-Afternoon Sun', desc: 'Bench catches the last sun — pitch the door toward ESE for early morning light.', type: 'blue' },
        { ico: '🦟', title: 'Dusk Mosquito Window', desc: 'Tarn outlet breeds bugs at dusk — cook away from the tent mesh.', type: 'amber' }
      ]
    }
  ];

  var hasLive = false;
  if (wx && wx.days && wx.days.length) {
    for (var i = 0; i < Math.min(days.length, wx.days.length); i++) {
      var wd = wx.days[i];
      var wdCurrent = wd && (wd.current || wd.peak || wd.start);
      if (wdCurrent && typeof wdCurrent.wind === 'number' &&
          (typeof wdCurrent.windDeg === 'number' || typeof wdCurrent.windDirection === 'number') &&
          typeof wdCurrent.temp === 'number' && typeof wdCurrent.rain === 'number') {
        hasLive = true;
        days[i]._live = true;
        days[i].label = 'Day ' + (i + 1);
        days[i].dateLabel = wd.dateLabel || '—';
        days[i].campName = (draft && draft.origin) || ('Day ' + (i + 1));
        days[i].elev = '';
        days[i].exposure = '';
        days[i].advice = [];
        days[i].factors = null;
        days[i].moon = '—';
        days[i].moonIllum = null;
        if (typeof wdCurrent.wind === 'number') days[i].windSpeed = Math.round(wdCurrent.wind);
        if (typeof wdCurrent.windDeg === 'number') {
          days[i].windDeg = wdCurrent.windDeg;
          days[i].windDir = _pgWindDirName(days[i].windDeg);
          days[i].optimalHeading = (days[i].windDeg + 180) % 360;
        } else if (typeof wdCurrent.windDirection === 'number') {
          days[i].windDeg = wdCurrent.windDirection;
          days[i].windDir = _pgWindDirName(days[i].windDeg);
          days[i].optimalHeading = (days[i].windDeg + 180) % 360;
        }
        if (typeof wdCurrent.gust === 'number') days[i].gust = Math.round(wdCurrent.gust);
        if (typeof wdCurrent.temp === 'number') days[i].temp = Math.round(wdCurrent.temp);
        if (typeof wdCurrent.rain === 'number') days[i].rain = Math.round(wdCurrent.rain);
      }
    }
  }

  days = days.filter(function (day) { return day._live === true; });
  if (!days.length) {
    days.hasLive = false;
    return days;
  }

  // Camp-time (19:00) evening slot when the forecast has hourly data —
  // you pitch at sunset, not at the current time.
  if (wx && wx.days && wx.days[0] && Array.isArray(wx.days[0].hourly)) {
    var hourly = wx.days[0].hourly;
    var best = null;
    var bestDist = Infinity;
    for (var hi = 0; hi < hourly.length; hi++) {
      var hs = hourly[hi];
      var slotH = new Date((hs.dt || 0) * 1000).getHours();
      var dist = Math.abs(slotH - 19);
      if (dist < bestDist) { bestDist = dist; best = hs; }
    }
    if (best && best.slot && days[0] && days[0]._live === true) {
      var slot = best.slot;
      var d0 = days[0];
      if (typeof slot.wind === 'number') d0.windSpeed = Math.round(slot.wind);
      if (typeof slot.windDeg === 'number') {
        d0.windDeg = slot.windDeg;
        d0.windDir = _pgWindDirName(d0.windDeg);
        d0.optimalHeading = (d0.windDeg + 180) % 360;
      }
      if (typeof slot.temp === 'number') d0.temp = Math.round(slot.temp);
      if (typeof slot.rain === 'number') d0.rain = Math.round(slot.rain);
    }
  }

  // Per-day scores derive from the canonical scorer so the panel never
  // disagrees with the conditions it displays (gap #18).
  for (var si = 0; si < days.length; si++) {
    days[si].score = _pgComputePitchScore({
      windSpeed: days[si].windSpeed,
      rain: days[si].rain,
      temp: days[si].temp,
      moonIllum: days[si].moonIllum
    });
  }

  // Derive date labels from the trip start date when available.
  if (draft && draft.startDate) {
    try {
      var start = new Date(draft.startDate);
      if (!isNaN(start.getTime())) {
        var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        for (var di2 = 0; di2 < days.length; di2++) {
          var dd = new Date(start);
          dd.setDate(start.getDate() + di2);
          days[di2].dateLabel = MONTHS[dd.getMonth()] + ' ' + dd.getDate();
        }
      }
    } catch (_) {}
  }

  for (var cleanup = 0; cleanup < days.length; cleanup++) delete days[cleanup]._live;
  days.hasLive = hasLive;
  return days;
}

// ── State ────────────────────────────────────────────────────────
var __pgFullModalEl = null;
var __pgFullModalTrigger = null;
var _activeDayIndex = 1; // Default to Day 2 (Ridge camp)
var _activeRotation = 160;
var _activeShelter = 'normal'; // 'bivy', 'tarp', 'normal', 'big'
var _activeSurface = 'rocky'; // 'rocky', 'grass', 'river', 'shale', 'dirt'
var _activeTimeOfDay = 20.0; // 0-24 (20 = camp pitch)
var _showWindlines = true;
var _showCelestial = true;
var _showHazards = true;

function _pgTentAnchor() {
  var s = SURFACE_SCENARIOS[_activeSurface] || SURFACE_SCENARIOS.rocky;
  return s.anchor;
}

// ── Shelter CAD Generator ─────────────────────────────────────────
function _pgRenderShelterCad(type) {
  if (type === 'bivy') {
    return '' +
      '<line x1="-16" y1="-55" x2="-28" y2="-68" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="2 2"/>' +
      '<circle cx="-28" cy="-68" r="3" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<line x1="16" y1="-55" x2="28" y2="-68" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="2 2"/>' +
      '<circle cx="28" cy="-68" r="3" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<line x1="-12" y1="55" x2="-22" y2="70" stroke="#f87171" stroke-width="1.5"/>' +
      '<circle cx="-22" cy="70" r="4" fill="#991b1b" stroke="#f87171" stroke-width="1.5"/>' +
      '<line x1="12" y1="55" x2="22" y2="70" stroke="#f87171" stroke-width="1.5"/>' +
      '<circle cx="22" cy="70" r="4" fill="#991b1b" stroke="#f87171" stroke-width="1.5"/>' +
      '<polygon points="-16,-55 0,-62 16,-55 20,-10 12,55 -12,55 -20,-10" fill="rgba(14, 116, 144, 0.45)" stroke="#06b6d4" stroke-width="2"/>' +
      '<path d="M -18,-35 Q 0,-50 18,-35" fill="none" stroke="#22d3ee" stroke-width="2.5"/>' +
      '<circle cx="0" cy="-42" r="3" fill="#ffffff"/>' +
      '<polygon points="-12,-48 0,-54 12,-48 14,-8 8,48 -8,48 -14,-8" fill="rgba(6, 182, 212, 0.3)" stroke="rgba(6, 182, 212, 0.7)" stroke-width="1"/>' +
      '<circle cx="0" cy="-32" r="5" fill="rgba(6, 182, 212, 0.6)"/>' +
      '<line x1="0" y1="-62" x2="0" y2="-76" stroke="#22d3ee" stroke-width="2" marker-end="url(#pgArrowDoor)"/>';
  }
  if (type === 'tarp') {
    return '' +
      '<line x1="-42" y1="-50" x2="-68" y2="-72" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="3 2"/>' +
      '<circle cx="-68" cy="-72" r="4" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<line x1="42" y1="-50" x2="68" y2="-72" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="3 2"/>' +
      '<circle cx="68" cy="-72" r="4" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<line x1="-42" y1="50" x2="-68" y2="72" stroke="#f87171" stroke-width="2"/>' +
      '<circle cx="-68" cy="72" r="4" fill="#991b1b" stroke="#f87171" stroke-width="2"/>' +
      '<line x1="42" y1="50" x2="68" y2="72" stroke="#f87171" stroke-width="2"/>' +
      '<circle cx="68" cy="72" r="4" fill="#991b1b" stroke="#f87171" stroke-width="2"/>' +
      '<line x1="0" y1="-55" x2="0" y2="-82" stroke="#06b6d4" stroke-width="2"/>' +
      '<circle cx="0" cy="-82" r="4" fill="#0891b2" stroke="#ffffff" stroke-width="1.5"/>' +
      '<line x1="0" y1="55" x2="0" y2="84" stroke="#f87171" stroke-width="2.5"/>' +
      '<circle cx="0" cy="84" r="5" fill="#ef4444" stroke="#ffffff" stroke-width="1.5"/>' +
      '<polygon points="-42,-50 42,-50 38,50 -38,50" fill="rgba(6, 182, 212, 0.25)" stroke="#06b6d4" stroke-width="2"/>' +
      '<line x1="0" y1="-55" x2="0" y2="55" stroke="#22d3ee" stroke-width="3" stroke-linecap="round"/>' +
      '<g transform="translate(0, -50)"><circle cx="0" cy="0" r="6" fill="#0891b2" stroke="#ffffff" stroke-width="1.5"/><circle cx="0" cy="0" r="2.5" fill="#ffffff"/></g>' +
      '<g transform="translate(0, 50)"><circle cx="0" cy="0" r="5" fill="#f87171" stroke="#ffffff" stroke-width="1.5"/></g>' +
      '<rect x="-24" y="-36" width="48" height="72" rx="4" fill="rgba(15, 23, 42, 0.7)" stroke="rgba(255,255,255,0.15)" stroke-width="1"/>' +
      '<rect x="-18" y="-32" width="16" height="64" rx="3" fill="rgba(6, 182, 212, 0.2)" stroke="rgba(6, 182, 212, 0.4)"/>' +
      '<rect x="2" y="-32" width="16" height="64" rx="3" fill="rgba(16, 185, 129, 0.15)" stroke="rgba(16, 185, 129, 0.3)"/>' +
      '<line x1="0" y1="-55" x2="0" y2="-72" stroke="#22d3ee" stroke-width="2" marker-end="url(#pgArrowDoor)"/>';
  }
  if (type === 'big') {
    return '' +
      '<line x1="-54" y1="-62" x2="-84" y2="-88" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="3 2"/>' +
      '<circle cx="-84" cy="-88" r="4" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<line x1="54" y1="-62" x2="84" y2="-88" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="3 2"/>' +
      '<circle cx="84" cy="-88" r="4" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<line x1="-54" y1="62" x2="-84" y2="88" stroke="#f87171" stroke-width="2"/>' +
      '<circle cx="-84" cy="88" r="5" fill="#991b1b" stroke="#f87171" stroke-width="2"/>' +
      '<line x1="54" y1="62" x2="84" y2="88" stroke="#f87171" stroke-width="2"/>' +
      '<circle cx="84" cy="88" r="5" fill="#991b1b" stroke="#f87171" stroke-width="2"/>' +
      '<line x1="-68" y1="0" x2="-98" y2="0" stroke="#f87171" stroke-width="2"/>' +
      '<circle cx="-98" cy="0" r="4" fill="#991b1b" stroke="#f87171" stroke-width="2"/>' +
      '<line x1="68" y1="0" x2="98" y2="0" stroke="#06b6d4" stroke-width="1.5"/>' +
      '<circle cx="98" cy="0" r="4" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
      '<polygon points="-52,-60 52,-60 68,0 52,60 -52,60 -68,0" fill="rgba(15, 23, 42, 0.9)" stroke="rgba(255,255,255,0.25)" stroke-width="2"/>' +
      '<rect x="-46" y="-45" width="20" height="90" rx="3" fill="rgba(6, 182, 212, 0.2)" stroke="rgba(6, 182, 212, 0.4)"/>' +
      '<rect x="-22" y="-45" width="20" height="90" rx="3" fill="rgba(16, 185, 129, 0.15)" stroke="rgba(16, 185, 129, 0.3)"/>' +
      '<rect x="2" y="-45" width="20" height="90" rx="3" fill="rgba(245, 158, 11, 0.15)" stroke="rgba(245, 158, 11, 0.3)"/>' +
      '<rect x="26" y="-45" width="20" height="90" rx="3" fill="rgba(168, 85, 247, 0.15)" stroke="rgba(168, 85, 247, 0.3)"/>' +
      '<line x1="-52" y1="-60" x2="52" y2="60" stroke="#f59e0b" stroke-width="2.5"/>' +
      '<line x1="52" y1="-60" x2="-52" y2="60" stroke="#f59e0b" stroke-width="2.5"/>' +
      '<line x1="-68" y1="0" x2="68" y2="0" stroke="#38bdf8" stroke-width="2"/>' +
      '<circle cx="0" cy="0" r="5" fill="#f59e0b" stroke="#ffffff" stroke-width="1.5"/>' +
      '<polygon points="-52,-60 0,-85 52,-60" fill="rgba(6, 182, 212, 0.35)" stroke="#06b6d4" stroke-width="2"/>' +
      '<line x1="0" y1="-85" x2="0" y2="-102" stroke="#22d3ee" stroke-width="2.5" marker-end="url(#pgArrowDoor)"/>';
  }

  // Default: Normal Tent (Lanshan 1 Pro / 1P Triangular Pyramid Mid Tent)
  return '' +
    '<line x1="-36" y1="-46" x2="-62" y2="-68" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="3 2"/>' +
    '<circle cx="-62" cy="-68" r="4" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
    '<line x1="36" y1="-46" x2="62" y2="-68" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="3 2"/>' +
    '<circle cx="62" cy="-68" r="4" fill="#0e7490" stroke="#22d3ee" stroke-width="1.5"/>' +
    '<line x1="-36" y1="46" x2="-62" y2="72" stroke="#f87171" stroke-width="2"/>' +
    '<circle cx="-62" cy="72" r="4.5" fill="#991b1b" stroke="#f87171" stroke-width="2"/>' +
    '<line x1="36" y1="46" x2="62" y2="72" stroke="#f87171" stroke-width="2"/>' +
    '<circle cx="62" cy="72" r="4.5" fill="#991b1b" stroke="#f87171" stroke-width="2"/>' +
    '<line x1="0" y1="46" x2="0" y2="84" stroke="#f87171" stroke-width="2.5"/>' +
    '<circle cx="0" cy="84" r="5" fill="#ef4444" stroke="#ffffff" stroke-width="1.5"/>' +
    '<ellipse cx="0" cy="88" rx="7" ry="4" fill="#475569" stroke="#94a3b8" stroke-width="0.8"/>' +
    '<line x1="0" y1="-62" x2="0" y2="-88" stroke="#06b6d4" stroke-width="2"/>' +
    '<circle cx="0" cy="-88" r="4.5" fill="#0891b2" stroke="#ffffff" stroke-width="1.5"/>' +
    '<polygon points="-28,-38 12,-38 18,38 -28,38" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/>' +
    '<rect x="-24" y="-32" width="22" height="64" rx="4" fill="rgba(6, 182, 212, 0.25)" stroke="rgba(6, 182, 212, 0.6)" stroke-width="1"/>' +
    '<circle cx="-13" cy="-20" r="5" fill="rgba(6, 182, 212, 0.5)"/>' +
    '<polygon points="-36,-46 0,-62 36,-46 44,0 36,46 -36,46 -44,0" fill="rgba(6, 182, 212, 0.28)" stroke="#06b6d4" stroke-width="2"/>' +
    '<line x1="0" y1="-6" x2="-36" y2="-46" stroke="#22d3ee" stroke-width="1.5" stroke-opacity="0.8"/>' +
    '<line x1="0" y1="-6" x2="0" y2="-62" stroke="#22d3ee" stroke-width="2.5" stroke-linecap="round"/>' +
    '<line x1="0" y1="-6" x2="36" y2="-46" stroke="#22d3ee" stroke-width="1.5" stroke-opacity="0.8"/>' +
    '<line x1="0" y1="-6" x2="44" y2="0" stroke="#22d3ee" stroke-width="1.5" stroke-opacity="0.8"/>' +
    '<line x1="0" y1="-6" x2="36" y2="46" stroke="#22d3ee" stroke-width="2"/>' +
    '<line x1="0" y1="-6" x2="-36" y2="46" stroke="#22d3ee" stroke-width="2"/>' +
    '<line x1="0" y1="-6" x2="-44" y2="0" stroke="#22d3ee" stroke-width="1.5" stroke-opacity="0.8"/>' +
    '<g transform="translate(0, -6)">' +
      '<circle cx="0" cy="0" r="6" fill="#0891b2" stroke="#ffffff" stroke-width="1.5"/>' +
      '<circle cx="0" cy="0" r="2.5" fill="#ffffff"/>' +
    '</g>' +
    '<line x1="0" y1="-62" x2="0" y2="-80" stroke="#22d3ee" stroke-width="2.5" marker-end="url(#pgArrowDoor)"/>';
}

// ── Canvas SVG (port of the mockup blueprint, pg- prefixed ids) ───
function _pgRenderSvg(cur, tentAnchor) {
  var waterVisible = _showHazards && _activeSurface === 'river';
  var leeVisible = _activeSurface === 'rocky' || _activeSurface === 'shale';
  var boulderVisible = _activeSurface === 'rocky' || _activeSurface === 'shale' || _activeSurface === 'dirt';
  var treesVisible = _activeSurface === 'grass';

  return '' +
    '<svg class="pg-canvas-svg" viewBox="0 0 800 460">' +
      '<defs>' +
        '<marker id="pgArrowWindRed" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M1,2 L7,4 L1,6" fill="none" stroke="#f87171" stroke-width="1.5" stroke-linecap="round"/></marker>' +
        '<marker id="pgArrowWindAmber" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M1,2 L7,4 L1,6" fill="none" stroke="#f59e0b" stroke-width="1.5" stroke-linecap="round"/></marker>' +
        '<marker id="pgArrowWindLee" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M1,1.5 L5,3 L1,4.5" fill="none" stroke="#38bdf8" stroke-width="1"/></marker>' +
        '<marker id="pgArrowDoor" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,1 L5,3 L0,5" fill="#22d3ee"/></marker>' +
        '<marker id="pgArrowSun" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,1 L5,3 L0,5" fill="#fbbf24"/></marker>' +
        '<radialGradient id="pgRockShelterGrad" cx="40%" cy="40%" r="60%"><stop offset="0%" stop-color="rgba(16,185,129,0.35)"/><stop offset="70%" stop-color="rgba(16,185,129,0.12)"/><stop offset="100%" stop-color="transparent"/></radialGradient>' +
        '<linearGradient id="pgShadowGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="rgba(0,0,0,0.6)"/><stop offset="100%" stop-color="rgba(0,0,0,0.05)"/></linearGradient>' +
        '<linearGradient id="pgAmbientGrad" x1="0%" y1="0%" x2="100%" y2="100%"><stop id="pgAmbientStop1" offset="0%" stop-color="rgba(10,18,36,0.3)"/><stop id="pgAmbientStop2" offset="100%" stop-color="rgba(5,10,20,0.4)"/></linearGradient>' +
      '</defs>' +

      // 1. Background — terrain tinted by surface scenario via CSS
      '<g id="pgTopoBackground" data-pg-surface="' + _activeSurface + '">' +
        '<rect class="pg-topo-base" width="100%" height="100%" fill="#241d30"/>' +
        '<path class="pg-topo-band-1" d="M 0 0 L 800 0 L 800 130 Q 400 90 0 110 Z" fill="#2b2540"/>' +
        '<path class="pg-topo-band-2" d="M 0 110 Q 400 90 800 130 L 800 270 Q 450 230 0 250 Z" fill="#26213a"/>' +
        '<path class="pg-topo-band-3" d="M 0 250 Q 450 230 800 270 L 800 460 L 0 460 Z" fill="#1f1b2e"/>' +
        '<path d="M -50 90 Q 200 130 400 100 T 850 150" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1.5" stroke-dasharray="4 4"/>' +
        '<text x="720" y="145" fill="rgba(255,255,255,0.3)" font-size="10" font-weight="600">2,430m</text>' +
        '<path d="M -50 210 Q 220 250 420 200 T 850 270" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.8"/>' +
        '<text x="700" y="265" fill="rgba(255,255,255,0.4)" font-size="10" font-weight="700">2,420m (Campsite Bench)</text>' +
        '<path d="M -50 330 Q 250 360 450 320 T 850 380" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1.5" stroke-dasharray="4 4"/>' +
        '<text x="720" y="375" fill="rgba(255,255,255,0.3)" font-size="10" font-weight="600">2,410m</text>' +
        '<g opacity="0.6" transform="translate(670, 290)"><line x1="0" y1="0" x2="20" y2="40" stroke="#38bdf8" stroke-width="2" stroke-dasharray="3 3"/><text x="25" y="30" fill="#38bdf8" font-size="9" font-weight="600">Cold air drainage</text></g>' +
      '</g>' +

      // 2. Water & LNT buffer (river scenario only)
      '<g id="pgWaterZone" style="display:' + (waterVisible ? 'block' : 'none') + '">' +
        '<path d="M -20 410 Q 90 380 150 470" fill="none" stroke="rgba(56,189,248,0.4)" stroke-width="24" stroke-linecap="round"/>' +
        '<path d="M -20 410 Q 90 380 150 470" fill="none" stroke="#0284c7" stroke-width="12" stroke-linecap="round"/>' +
        '<text x="35" y="435" fill="#e0f2fe" font-size="11" font-weight="800">Alpine Creek</text>' +
        '<path d="M 0 330 Q 150 320 260 460" fill="none" stroke="rgba(245,158,11,0.45)" stroke-width="2" stroke-dasharray="6 4"/>' +
        '<text x="80" y="350" fill="#fbbf24" font-size="10" font-weight="700">🛡️ 200ft / 60m LNT Water Buffer (No Pitch Zone)</text>' +
      '</g>' +

      // 3. Wind shelter shadows (lee area created by granite shield)
      '<g id="pgShelterShadows" style="display:' + (leeVisible ? 'block' : 'none') + '">' +
        '<ellipse cx="410" cy="235" rx="140" ry="90" fill="url(#pgRockShelterGrad)"/>' +
        '<rect x="330" y="160" width="160" height="22" rx="4" fill="rgba(11,18,33,0.85)" stroke="rgba(16,185,129,0.5)" stroke-width="1.5"/>' +
        '<text x="410" y="175" fill="#34d399" font-size="9" font-weight="800" text-anchor="middle">★ OPTIMAL LEE SHELTER ZONE</text>' +
      '</g>' +

      // 4. Celestial tracking — sun & moon moved by the time engine
      '<g id="pgCelestialGroup">' +
        '<path d="M 100 420 Q 400 40 700 420" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" stroke-dasharray="4 6"/>' +
        '<g id="pgSunEl" transform="translate(620, 280)">' +
          '<circle cx="0" cy="0" r="16" fill="rgba(251,191,36,0.25)"/>' +
          '<circle cx="0" cy="0" r="10" fill="#fbbf24" stroke="#ffffff" stroke-width="1.5" style="filter:drop-shadow(0 0 10px #fbbf24);"/>' +
          '<line x1="-16" y1="0" x2="16" y2="0" stroke="#fef08a" stroke-width="1.5"/>' +
          '<line x1="0" y1="-16" x2="0" y2="16" stroke="#fef08a" stroke-width="1.5"/>' +
          '<text x="0" y="24" fill="#fbbf24" font-size="9" font-weight="800" text-anchor="middle">SUN</text>' +
        '</g>' +
        '<g id="pgMoonEl" transform="translate(220, 180)">' +
          '<circle cx="0" cy="0" r="14" fill="rgba(147,197,253,0.2)"/>' +
          '<circle cx="0" cy="0" r="9" fill="#bfdbfe" stroke="#ffffff" stroke-width="1.5" style="filter:drop-shadow(0 0 8px #93c5fd);"/>' +
          '<path d="M -3 -8 A 8 8 0 0 0 -3 8 A 6 6 0 0 1 -3 -8 Z" fill="#1e3a8a"/>' +
          '<text x="0" y="22" fill="#bfdbfe" font-size="9" font-weight="800" text-anchor="middle">MOON</text>' +
        '</g>' +
        '<line id="pgSunRay" x1="620" y1="280" x2="440" y2="250" stroke="rgba(251,191,36,0.4)" stroke-width="2" stroke-dasharray="4 4" marker-end="url(#pgArrowSun)"/>' +
      '</g>' +

      // 5. Wind streamlines (animated, toggled by the Layers menu)
      '<g id="pgStreamlines">' +
        '<path class="pg-windline-fast" d="M 120 20 Q 180 80 230 160 Q 250 210 230 290 Q 210 360 260 440" fill="none" stroke="#f87171" stroke-width="2.5" marker-end="url(#pgArrowWindRed)"/>' +
        '<path class="pg-windline-fast" d="M 280 10 Q 320 60 330 110 Q 320 160 280 230 Q 250 310 290 420" fill="none" stroke="#f87171" stroke-width="2" marker-end="url(#pgArrowWindRed)"/>' +
        '<path class="pg-windline-med" d="M 400 10 Q 420 70 470 120 Q 550 170 580 260 Q 590 340 640 430" fill="none" stroke="#f59e0b" stroke-width="2.5" marker-end="url(#pgArrowWindAmber)"/>' +
        '<path class="pg-windline-med" d="M 480 15 Q 520 80 570 140 Q 640 210 660 300 Q 670 380 720 440" fill="none" stroke="#f59e0b" stroke-width="2.5" marker-end="url(#pgArrowWindAmber)"/>' +
        '<path class="pg-windline-lee" d="M 370 200 Q 410 240 430 270" fill="none" stroke="#38bdf8" stroke-width="1.5" marker-end="url(#pgArrowWindLee)"/>' +
        '<path class="pg-windline-lee" d="M 420 210 Q 450 250 440 290" fill="none" stroke="#38bdf8" stroke-width="1.5" marker-end="url(#pgArrowWindLee)"/>' +
      '</g>' +

      // 6. Natural surroundings — granite shield + spruce cluster
      '<g id="pgBoulder" style="display:' + (boulderVisible ? 'block' : 'none') + '">' +
        '<g transform="translate(360, 115)">' +
          '<ellipse id="pgBoulderShadow" cx="20" cy="40" rx="60" ry="25" fill="url(#pgShadowGrad)"/>' +
          '<path d="M -25 10 Q 30 40 90 20 Q 115 -5 85 -35 Q 25 -45 -25 -15 Z" fill="#475569" stroke="#94a3b8" stroke-width="2.5"/>' +
          '<path d="M -20 5 Q 25 30 75 15 L 55 -25 Q 15 -30 -20 5 Z" fill="#64748b"/>' +
          '<path d="M 55 -25 L 85 -35 Q 65 -40 30 -38 Z" fill="#94a3b8"/>' +
          '<text x="35" y="-5" fill="#f8fafc" font-size="11" font-weight="900" text-anchor="middle">🪨 GRANITE SHIELD</text>' +
          '<text x="35" y="10" fill="#cbd5e1" font-size="9" font-weight="700" text-anchor="middle">2.8m Natural Windbreak</text>' +
        '</g>' +
      '</g>' +
      '<g id="pgTrees" style="display:' + (treesVisible ? 'block' : 'none') + '">' +
        '<g transform="translate(190, 145)">' +
          '<ellipse id="pgTreeShadow" cx="15" cy="35" rx="45" ry="20" fill="url(#pgShadowGrad)"/>' +
          '<circle cx="0" cy="0" r="26" fill="rgba(6,78,59,0.85)" stroke="#10b981" stroke-width="2.5"/>' +
          '<circle cx="0" cy="0" r="16" fill="#047857"/>' +
          '<circle cx="0" cy="0" r="5" fill="#a7f3d0"/>' +
          '<text x="0" y="34" fill="#a7f3d0" font-size="9" font-weight="800" text-anchor="middle">Subalpine Spruce</text>' +
          '<circle cx="30" cy="24" r="20" fill="rgba(6,78,59,0.85)" stroke="#10b981" stroke-width="2"/>' +
          '<circle cx="30" cy="24" r="12" fill="#047857"/>' +
          '<circle cx="0" cy="0" r="42" fill="none" stroke="rgba(239,68,68,0.4)" stroke-width="1.5" stroke-dasharray="3 3"/>' +
          '<text x="0" y="-30" fill="#fca5a5" font-size="8" font-weight="700" text-anchor="middle">⚠️ Branch Drop Radius</text>' +
        '</g>' +
      '</g>' +

      // 7. Rotating shelter geometry (anchor follows the surface scenario)
      '<g id="pgInteractiveTent" transform="translate(' + tentAnchor.x + ', ' + tentAnchor.y + ') rotate(' + _activeRotation + ')">' +
        _pgRenderShelterCad(_activeShelter) +
      '</g>' +

      // Upright annotations (orbit the anchor as the tent rotates)
      '<g id="pgAnnotDoor" transform="translate(' + tentAnchor.x + ', ' + (tentAnchor.y - 85) + ')">' +
        '<rect x="-42" y="-12" width="84" height="22" rx="4" fill="rgba(14,116,144,0.95)" stroke="#22d3ee" stroke-width="1.5"/>' +
        '<text x="0" y="3" fill="#ffffff" font-size="9" font-weight="800" text-anchor="middle">🚪 SHELTERED DOOR</text>' +
      '</g>' +
      '<g id="pgAnnotWindward" transform="translate(' + tentAnchor.x + ', ' + (tentAnchor.y + 85) + ')">' +
        '<rect x="-48" y="-10" width="96" height="20" rx="4" fill="rgba(153,27,27,0.95)" stroke="#f87171" stroke-width="1.5"/>' +
        '<text x="0" y="4" fill="#fca5a5" font-size="8" font-weight="800" text-anchor="middle">🛡️ WINDWARD BEVEL</text>' +
      '</g>' +

      // 8. Compass rose with live wind arrow
      '<g transform="translate(720, 85)">' +
        '<circle cx="0" cy="0" r="32" fill="rgba(11,18,33,0.9)" stroke="rgba(255,255,255,0.15)" stroke-width="1.5"/>' +
        '<line x1="0" y1="-28" x2="0" y2="28" stroke="rgba(255,255,255,0.25)" stroke-width="1"/>' +
        '<line x1="-28" y1="0" x2="28" y2="0" stroke="rgba(255,255,255,0.25)" stroke-width="1"/>' +
        '<text x="0" y="-18" fill="#f87171" font-size="10" font-weight="900" text-anchor="middle">N</text>' +
        '<text x="20" y="3" fill="rgba(255,255,255,0.6)" font-size="8" font-weight="700" text-anchor="middle">E</text>' +
        '<text x="0" y="24" fill="rgba(255,255,255,0.6)" font-size="8" font-weight="700" text-anchor="middle">S</text>' +
        '<text x="-20" y="3" fill="rgba(255,255,255,0.6)" font-size="8" font-weight="700" text-anchor="middle">W</text>' +
        '<g id="pgCompassArrow" transform="rotate(' + cur.windDeg + ')">' +
          '<line x1="0" y1="26" x2="0" y2="-22" stroke="#f87171" stroke-width="2.5" marker-end="url(#pgArrowWindRed)"/>' +
          '<circle cx="0" cy="0" r="3" fill="#f87171"/>' +
        '</g>' +
      '</g>' +

      // 9. Ambient lighting filter (tinted by time of day)
      '<rect id="pgAmbientOverlay" width="100%" height="100%" fill="url(#pgAmbientGrad)" pointer-events="none" opacity="0.35"/>' +
    '</svg>';
}

function _pgBuildHtml() {
  var days = _pgGetItineraryDays();
  var cur = days[_activeDayIndex] || days[0];
  var hasLive = !!days.hasLive;
  if (!hasLive || !cur) {
    return '<div class="pg-panel-wrap pg-no-data" role="status" aria-live="polite">' +
      '<div class="pg-empty-title">' + _pgEsc(_pgT('widget.pitch.noData.title', 'Live pitch conditions unavailable')) + '</div>' +
      '<div class="pg-empty-body">' + _pgEsc(_pgT('widget.pitch.noData.body', 'Connect live weather data to evaluate wind, rain, and temperature at camp.')) + '</div>' +
    '</div>';
  }
  var tentAnchor = _pgTentAnchor();
  var surface = SURFACE_SCENARIOS[_activeSurface] || SURFACE_SCENARIOS.rocky;

  // Timeline pills (date + elevation + gust per day)
  var timelineHtml = '';
  for (var di = 0; di < days.length; di++) {
    var d = days[di];
    var activeClass = di === _activeDayIndex ? ' active' : '';
    timelineHtml += '' +
      '<button type="button" class="pg-day-card' + activeClass + '" data-pg-day="' + di + '" aria-pressed="' + (di === _activeDayIndex ? 'true' : 'false') + '">' +
        '<div class="pg-day-head">' +
          '<span>' + _pgEsc(d.label) + ' · ' + _pgEsc(d.dateLabel) + '</span>' +
          '<span class="pg-day-score" style="background:rgba(16,185,129,0.12);color:' + _pgScoreColor(d.score) + ';">' + d.score + '/100</span>' +
        '</div>' +
        '<div class="pg-day-title">' + _pgEsc(d.campName) + '</div>' +
        '<div class="pg-day-meta">' +
          '<span>' + _pgEsc(d.elev) + '</span>' +
        '</div>' +
        '<div class="pg-day-meta">' +
          '<span>💨 ' + d.windSpeed + ' km/h ' + _pgEsc(d.windDir) + '</span>' +
          '<span>🌡️ ' + d.temp + '°C</span>' +
          '<span>💨 ' + d.gust + 'k</span>' +
        '</div>' +
      '</button>';
  }

  // Tactical advice (day advice + surface advice)
  var adviceItems = (cur.advice || []).concat((surface.advice || []));
  var adviceHtml = '';
  for (var ai = 0; ai < adviceItems.length; ai++) {
    var a = adviceItems[ai];
    adviceHtml += '' +
      '<div class="pg-advice-item">' +
        '<span class="pg-advice-ico pg-adv-' + _pgEsc(a.type || 'blue') + '" aria-hidden="true">' + (a.ico || '•') + '</span>' +
        '<div class="pg-advice-body">' +
          '<strong class="pg-advice-title">' + _pgEsc(a.title) + ':</strong> ' +
          '<span class="pg-advice-desc">' + _pgEsc(a.desc) + '</span>' +
        '</div>' +
      '</div>';
  }

  // 6-factor quality breakdown
  var f = cur.factors;
  var factorDefs = [
    { key: 'wind', name: _pgT('widget.pitch.factor.wind', 'Wind Aerodynamics') },
    { key: 'shelter', name: _pgT('widget.pitch.factor.shelter', 'Natural Shelter Buffer') },
    { key: 'ground', name: _pgT('widget.pitch.factor.ground', 'Ground Anchoring Security') },
    { key: 'drainage', name: _pgT('widget.pitch.factor.drainage', 'Drainage & Flood Safety') },
    { key: 'condensation', name: _pgT('widget.pitch.factor.condensation', 'Condensation Management') },
    { key: 'lnt', name: _pgT('widget.pitch.factor.lnt', 'LNT & Hazard Clearance') }
  ];
  var factorHtml = '';
  if (f) {
    for (var fi = 0; fi < factorDefs.length; fi++) {
      var fk = factorDefs[fi].key;
      var fv = f[fk] != null ? f[fk] : 70;
      var fColor = fv >= 80 ? '#10b981' : fv >= 60 ? '#f59e0b' : '#ef4444';
      factorHtml += '' +
        '<div class="pg-factor-row">' +
          '<span class="pg-factor-name">' + _pgEsc(factorDefs[fi].name) + '</span>' +
          '<div class="pg-factor-track"><div class="pg-factor-fill" style="width:' + fv + '%;background:' + fColor + ';"></div></div>' +
          '<span class="pg-factor-val">' + fv + '%</span>' +
        '</div>';
    }
  }

  // Env badges (terrain/water/bugs from surface; moon from day)
  var envHtml = '' +
    '<div class="pg-env-card"><div class="pg-env-label">' + _pgT('widget.pitch.env.terrain', 'Terrain & Surface') + '</div>' +
      '<div id="pgEnvTerrain" class="pg-env-val"><span>🏔️</span> ' + _pgEsc(surface.env.terrain) + '</div>' +
      '<div id="pgEnvTerrainSub" class="pg-env-sub">' + _pgEsc(surface.env.terrainSub) + '</div></div>' +
    '<div class="pg-env-card"><div class="pg-env-label">' + _pgT('widget.pitch.env.water', 'Water Proximity') + '</div>' +
      '<div id="pgEnvWater" class="pg-env-val"><span>💧</span> ' + _pgEsc(surface.env.water) + '</div>' +
      '<div id="pgEnvWaterSub" class="pg-env-sub">' + _pgEsc(surface.env.waterSub) + '</div></div>' +
    '<div class="pg-env-card"><div class="pg-env-label">' + _pgT('widget.pitch.env.moon', 'Overnight Moon') + '</div>' +
      '<div id="pgEnvMoon" class="pg-env-val"><span>🌓</span> ' + _pgEsc(cur.moon) + '</div>' +
      '<div class="pg-env-sub">' + _pgT('widget.pitch.env.moonSub', 'Good camp light · Sleep mask ok') + '</div></div>' +
    '<div class="pg-env-card"><div class="pg-env-label">' + _pgT('widget.pitch.env.bugs', 'Bug Activity') + '</div>' +
      '<div id="pgEnvBugs" class="pg-env-val" style="color:' + surface.env.bugsColor + ';"><span>🦟</span> ' + _pgEsc(surface.env.bugs) + '</div>' +
      '<div id="pgEnvBugsSub" class="pg-env-sub">' + _pgEsc(surface.env.bugsSub) + '</div></div>';

  // Live/sample sync badge — honest label (implementation win over mockup)
  var syncBadge = hasLive
    ? '<div class="pg-live-badge pg-live-on"><span class="pg-pulse-dot"></span><span>' + _pgT('widget.pitch.live', 'LIVE WEATHER SYNC') + '</span></div>'
    : '<div class="pg-live-badge pg-live-sample"><span>🧪</span><span>' + _pgT('widget.pitch.sample', 'SAMPLE DATA') + '</span></div>';

  var demoBanner = '';
  if (!hasLive) {
    demoBanner = '<div class="pg-demo-banner">' +
      '<span>🎭 ' + _pgT('widget.pitch.demo.unavailable', 'Live weather is unavailable right now. Sample conditions are shown.') + '</span>' +
      '</div>';
  }

  var simControls = '' +
    '<div class="pg-sim-controls">' +
      syncBadge +
      '<div class="pg-picker">' +
        '<span class="pg-picker-label">⛺ ' + _pgT('widget.pitch.shelter', 'Shelter') + '</span>' +
        '<select id="pgShelterSelect" aria-label="' + _pgT('widget.pitch.shelterAria', 'Shelter model') + '">' +
          '<option value="bivy"' + (_activeShelter === 'bivy' ? ' selected' : '') + '>Bivy · 420g</option>' +
          '<option value="tarp"' + (_activeShelter === 'tarp' ? ' selected' : '') + '>Tarp · 280g</option>' +
          '<option value="normal"' + (_activeShelter === 'normal' ? ' selected' : '') + '>Normal Tent (Lanshan 1 Pro) · 740g</option>' +
          '<option value="big"' + (_activeShelter === 'big' ? ' selected' : '') + '>Big Dome · 2,400g</option>' +
        '</select>' +
      '</div>' +
      '<div class="pg-picker">' +
        '<span class="pg-picker-label">🏔️ ' + _pgT('widget.pitch.surface', 'Surface') + '</span>' +
        '<select id="pgSurfaceSelect" aria-label="' + _pgT('widget.pitch.surfaceAria', 'Campsite surface scenario') + '">' +
          '<option value="rocky"' + (_activeSurface === 'rocky' ? ' selected' : '') + '>Rocky Terrain</option>' +
          '<option value="grass"' + (_activeSurface === 'grass' ? ' selected' : '') + '>Alpine Grass</option>' +
          '<option value="river"' + (_activeSurface === 'river' ? ' selected' : '') + '>Riverbank Gravel</option>' +
          '<option value="shale"' + (_activeSurface === 'shale' ? ' selected' : '') + '>Shale Slope</option>' +
          '<option value="dirt"' + (_activeSurface === 'dirt' ? ' selected' : '') + '>Exposed Dirt</option>' +
        '</select>' +
      '</div>' +
      '<div class="pg-overflow">' +
        '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" id="pgBtnLayerOverflow" aria-haspopup="true" aria-expanded="false">' +
          '<span aria-hidden="true">🗺️</span> ' + _pgT('widget.pitch.layers', 'Layers') + ' ▾' +
        '</button>' +
        '<div class="pg-overflow-dropdown pg-overflow-down" id="pgLayersDropdown">' +
          '<button type="button" class="pg-overflow-item' + (_showWindlines ? ' active' : '') + '" id="pgToggleWind"><span>💨</span> ' + _pgT('widget.pitch.layer.wind', 'Windlines') + '</button>' +
          '<button type="button" class="pg-overflow-item' + (_showCelestial ? ' active' : '') + '" id="pgToggleSun"><span>☀️/🌙</span> ' + _pgT('widget.pitch.layer.sun', 'Sun & Moon') + '</button>' +
          '<button type="button" class="pg-overflow-item' + (_showHazards ? ' active' : '') + '" id="pgToggleHazards"><span>⚠️</span> ' + _pgT('widget.pitch.layer.lnt', 'LNT Buffers') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  var timePresets = '' +
    '<button type="button" class="pg-time-preset" data-pg-time="6.5" aria-pressed="false"><span aria-hidden="true">🌅</span> ' + _pgT('widget.pitch.time.dawn', 'Dawn') + '</button>' +
    '<button type="button" class="pg-time-preset" data-pg-time="18.5" aria-pressed="false"><span aria-hidden="true">🌇</span> ' + _pgT('widget.pitch.time.golden', 'Golden') + '</button>' +
    '<button type="button" class="pg-time-preset active" data-pg-time="20" aria-pressed="true"><span aria-hidden="true">🏕️</span> ' + _pgT('widget.pitch.time.camp', 'Camp') + '</button>' +
    '<button type="button" class="pg-time-preset" data-pg-time="23.5" aria-pressed="false"><span aria-hidden="true">🌙</span> ' + _pgT('widget.pitch.time.night', 'Night') + '</button>';

  var presetsMenu = '' +
    '<button type="button" class="pg-overflow-item" id="pgAimSunrise"><span>🌅</span> ' + _pgT('widget.pitch.aimSunrise', 'Aim Door at Sunrise') + '</button>' +
    '<button type="button" class="pg-overflow-item" id="pgAimSunset"><span>🌇</span> ' + _pgT('widget.pitch.aimSunset', 'Aim Door at Sunset') + '</button>' +
    '<div class="pg-overflow-sep"></div>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="storm"><span>⛈️</span> ' + _pgT('widget.pitch.preset.storm', 'Storm Pitch (Low Taper)') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="vent"><span>🌬️</span> ' + _pgT('widget.pitch.preset.vent', 'High Airflow Breezeway') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="scenic"><span>🏔️</span> ' + _pgT('widget.pitch.preset.scenic', 'Scenic Valley View') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="perpendicular"><span>⚠️</span> ' + _pgT('widget.pitch.preset.perp', 'Crosswind Warning Check') + '</button>';

  return '' +
    '<div class="pg-panel-wrap">' +
      demoBanner +
      '<div class="pg-timeline-ribbon">' + timelineHtml + '</div>' +

      '<div class="pg-sim-container">' +
        '<div class="pg-sim-head">' +
          '<div class="pg-sim-title-group">' +
            '<span class="pg-sim-ico" aria-hidden="true">🧭</span>' +
            '<div>' +
              '<div class="pg-sim-title">' + _pgT('widget.pitch.sim.title', 'Interactive Campsite Blueprint & Aerodynamic Field') + '</div>' +
              '<div class="pg-sim-sub">' + _pgT('widget.pitch.sim.subtitle', 'Top-down campsite vector map · Upright clean labels · Sun & Moon lighting') + '</div>' +
            '</div>' +
          '</div>' +
          simControls +
        '</div>' +

        // Time of day bar
        '<div class="pg-time-bar">' +
          '<div class="pg-time-badge"><span id="pgTimeIcon">🏕️</span><span id="pgTimeText">20:00 (Camp Pitch)</span></div>' +
          '<input type="range" id="pgTimeSlider" class="time-slider" min="0" max="24" step="0.5" value="' + _activeTimeOfDay + '" aria-label="' + _pgT('widget.pitch.timeAria', 'Time of day') + '">' +
          '<div class="pg-time-presets">' + timePresets + '</div>' +
        '</div>' +

        // Canvas with HUDs
        '<div class="pg-canvas-wrap" id="pgCanvasWrap">' +
          '<div class="pg-hud-tl">' +
            '<div class="pg-hud-label">' + _pgT('widget.pitch.hud.wind', 'WIND SOURCE & GUSTS') + '</div>' +
            '<div class="pg-hud-value pg-hud-value--wind" id="pgHudWind">' + _pgEsc(cur.windDir) + ' (' + cur.windDeg + '°) · ' + cur.windSpeed + ' km/h</div>' +
            '<div class="pg-hud-sub" id="pgHudLoc">' + _pgEsc(cur.campName) + ' · ' + _pgEsc(cur.elev) + '</div>' +
          '</div>' +

          '<div class="pg-hud-tr">' +
            '<div>' +
              '<div class="pg-hud-label">' + _pgT('widget.pitch.hud.heading', 'TENT ORIENTATION') + '</div>' +
              '<div class="pg-hud-value pg-hud-value--accent" id="pgHeadingDisplay">' + _activeRotation + '° (' + _pgWindDirName(_activeRotation) + ')</div>' +
            '</div>' +
            '<div class="pg-hud-divider" aria-hidden="true"></div>' +
            '<div class="pg-hud-aero">' +
              '<span class="pg-hud-aero-label">' + _pgT('widget.pitch.hud.aero', 'Aerodynamics:') + '</span>' +
              '<span id="pgAeroBadge" class="pg-aero-badge" style="color:#10b981;background:rgba(16,185,129,0.15);">OPTIMAL (98%)</span>' +
            '</div>' +
          '</div>' +

          '<div class="pg-hud-bl" id="pgCelestialHud">' +
            '<span class="pg-hud-cel-sun" id="pgHudSun">☀️ Sun: Below Horizon</span>' +
            '<span class="pg-hud-cel-sep" aria-hidden="true">|</span>' +
            '<span class="pg-hud-cel-moon" id="pgHudMoon">🌙 Moon: SE (135°) · 72% Illum</span>' +
          '</div>' +

          '<div class="pg-hud-br" id="pgStakingHud">' +
            '<button type="button" class="pg-staking-head" id="pgStakingHudHead" aria-expanded="false">' +
              '<span aria-hidden="true">📌</span><span>' + _pgT('widget.pitch.stakingKit', 'Staking & Guyline Kit') + '</span>' +
              '<span class="pg-ground-pill" id="pgStakingGroundType">' + _pgEsc(surface.groundType) + '</span>' +
              '<span class="pg-caret" aria-hidden="true">▼</span>' +
            '</button>' +
            '<div class="pg-staking-body"><p id="pgStakingAdviceText">' + surface.adviceText + '</p></div>' +
          '</div>' +

          _pgRenderSvg(cur, tentAnchor) +
        '</div>' +

        // Manual heading slider + presets
        '<div class="pg-slider-strip">' +
          '<span class="pg-slider-label">' + _pgT('widget.pitch.manual', 'Manual Heading:') + ' <strong id="pgSliderDegText" class="pg-slider-deg">' + _activeRotation + '°</strong></span>' +
          '<input type="range" id="pgAngleSlider" class="orient-range" min="0" max="359" value="' + _activeRotation + '" aria-label="' + _pgT('widget.pitch.angleAria', 'Manual tent heading') + '">' +
          '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm pg-tool-btn" id="pgBtnAutoAlign"><span aria-hidden="true">⚡</span> ' + _pgT('widget.pitch.autoAlign', 'Auto-Align Wind') + ' (' + cur.optimalHeading + '° ' + _pgWindDirName(cur.optimalHeading) + ')</button>' +
          '<div class="pg-overflow">' +
            '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" id="pgBtnPresetOverflow" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">⚙️</span> ' + _pgT('widget.pitch.presets', 'Presets') + ' ▾</button>' +
            '<div class="pg-overflow-dropdown" id="pgPresetDropdown">' + presetsMenu + '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // Accordions
      '<div class="pg-accordion open" id="pgAccTactical">' +
        '<button type="button" class="pg-accordion-head" id="pgHeadTactical" aria-expanded="true" aria-controls="pgAccTactical">' +
          '<span class="pg-accordion-title">🎯 ' + _pgT('widget.pitch.tactical', 'Tactical Pitch Recommendations') + '</span>' +
          '<span class="pg-caret" aria-hidden="true">▼</span>' +
        '</button>' +
        '<div class="pg-accordion-body">' +
          '<span class="pg-advice-count" id="pgAdviceCount">' + adviceItems.length + ' TIPS</span>' +
          adviceHtml +
        '</div>' +
      '</div>' +

      '<div class="pg-accordion open" id="pgAccQuality">' +
        '<button type="button" class="pg-accordion-head" id="pgHeadQuality" aria-expanded="true" aria-controls="pgAccQuality">' +
          '<span class="pg-accordion-title">📊 ' + _pgT('widget.pitch.factors', 'Pitch Quality Factor Metrics') + '</span>' +
          '<span class="pg-caret" aria-hidden="true">▼</span>' +
        '</button>' +
        '<div class="pg-accordion-body">' +
          '<div class="pg-factors-list">' + factorHtml + '</div>' +
          '<div class="pg-staking-summary">' +
            '<div class="pg-staking-sum-head"><span aria-hidden="true">📌</span> ' + _pgT('widget.pitch.stakingSpec', 'Staking Specifications') + '</div>' +
            '<div id="pgStakingSummary" class="pg-staking-sum-body">' + (SHELTER_KITS[_activeShelter] || SHELTER_KITS.normal) + '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // Env context footer
      '<div class="pg-env-grid">' + envHtml + '</div>' +
    '</div>';
}

// ── Time of day engine ────────────────────────────────────────────
function _pgSetTimeOfDay(slotEl, hour) {
  _activeTimeOfDay = parseFloat(hour);
  var slider = slotEl.querySelector('#pgTimeSlider');
  if (slider) slider.value = _activeTimeOfDay;

  var hrs = Math.floor(_activeTimeOfDay);
  var mins = Math.round((_activeTimeOfDay - hrs) * 60);
  var timeStr = String(hrs).padStart(2, '0') + ':' + String(mins).padStart(2, '0');

  var presets = slotEl.querySelectorAll('.pg-time-preset');
  for (var pi = 0; pi < presets.length; pi++) {
    var isActive = Math.abs(parseFloat(presets[pi].getAttribute('data-pg-time')) - _activeTimeOfDay) < 0.3;
    presets[pi].classList.toggle('active', isActive);
    if (presets[pi].setAttribute) presets[pi].setAttribute('aria-pressed', isActive ? 'true' : 'false');
  }

  var sunProgress = (_activeTimeOfDay - 6.0) / 13.5;
  var isDay = sunProgress >= 0 && sunProgress <= 1;
  var sunX = 100 + sunProgress * 600;
  var sunY = isDay ? 400 - Math.sin(sunProgress * Math.PI) * 320 : 520;

  var moonProgress = ((_activeTimeOfDay + 6.0) % 24) / 14.0;
  var isMoonVisible = moonProgress >= 0 && moonProgress <= 1;
  var moonX = 150 + moonProgress * 550;
  var moonY = isMoonVisible ? 380 - Math.sin(moonProgress * Math.PI) * 280 : 520;

  var sunEl = slotEl.querySelector('#pgSunEl');
  var moonEl = slotEl.querySelector('#pgMoonEl');
  var sunRay = slotEl.querySelector('#pgSunRay');
  if (sunEl) sunEl.setAttribute('transform', 'translate(' + sunX.toFixed(1) + ', ' + sunY.toFixed(1) + ')');
  if (moonEl) moonEl.setAttribute('transform', 'translate(' + moonX.toFixed(1) + ', ' + moonY.toFixed(1) + ')');
  if (sunRay) {
    if (isDay) {
      sunRay.setAttribute('x1', sunX.toFixed(1));
      sunRay.setAttribute('y1', sunY.toFixed(1));
      sunRay.style.display = 'block';
    } else {
      sunRay.style.display = 'none';
    }
  }

  var anchor = _pgTentAnchor();
  var shadowAngle = 0;
  var shadowLen = 35;
  if (isDay) {
    var dx = anchor.x - sunX;
    var dy = anchor.y - sunY;
    shadowAngle = Math.atan2(dy, dx) * 180 / Math.PI;
    shadowLen = Math.min(70, Math.max(20, Math.abs(dy) * 0.25));
  } else if (isMoonVisible) {
    var mdx = anchor.x - moonX;
    var mdy = anchor.y - moonY;
    shadowAngle = Math.atan2(mdy, mdx) * 180 / Math.PI;
    shadowLen = 25;
  }

  var bShadow = slotEl.querySelector('#pgBoulderShadow');
  var tShadow = slotEl.querySelector('#pgTreeShadow');
  if (bShadow) bShadow.setAttribute('transform', 'rotate(' + shadowAngle.toFixed(1) + ') translate(0, ' + shadowLen.toFixed(1) + ')');
  if (tShadow) tShadow.setAttribute('transform', 'rotate(' + shadowAngle.toFixed(1) + ') translate(0, ' + shadowLen.toFixed(1) + ')');

  var ambient1 = 'rgba(10, 18, 36, 0.3)';
  var ambient2 = 'rgba(5, 10, 20, 0.4)';
  var canvasBg = '#14223d';
  var icon = '🏕️';
  var label = timeStr + ' (Camp Pitch)';

  if (_activeTimeOfDay >= 5.5 && _activeTimeOfDay < 8.0) {
    icon = '🌅'; label = timeStr + ' (Dawn Sunrise)';
    ambient1 = 'rgba(251, 146, 60, 0.25)'; ambient2 = 'rgba(56, 189, 248, 0.15)'; canvasBg = '#1c2e4a';
  } else if (_activeTimeOfDay >= 8.0 && _activeTimeOfDay < 17.0) {
    icon = '☀️'; label = timeStr + ' (Midday Sun)';
    ambient1 = 'rgba(255, 255, 255, 0.08)'; ambient2 = 'rgba(56, 189, 248, 0.05)'; canvasBg = '#22385c';
  } else if (_activeTimeOfDay >= 17.0 && _activeTimeOfDay < 19.5) {
    icon = '🌇'; label = timeStr + ' (Golden Hour)';
    ambient1 = 'rgba(249, 115, 22, 0.35)'; ambient2 = 'rgba(168, 85, 247, 0.2)'; canvasBg = '#1f2a45';
  } else if (_activeTimeOfDay >= 19.5 && _activeTimeOfDay < 22.0) {
    icon = '🏕️'; label = timeStr + ' (Camp Pitch)';
    ambient1 = 'rgba(14, 25, 48, 0.35)'; ambient2 = 'rgba(7, 12, 24, 0.45)'; canvasBg = '#121f36';
  } else {
    icon = '🌙'; label = timeStr + ' (Night Sky)';
    ambient1 = 'rgba(4, 8, 18, 0.65)'; ambient2 = 'rgba(2, 4, 10, 0.75)'; canvasBg = '#0a1324';
  }

  var iconEl = slotEl.querySelector('#pgTimeIcon');
  var textEl = slotEl.querySelector('#pgTimeText');
  if (iconEl) iconEl.textContent = icon;
  if (textEl) textEl.textContent = label;
  var wrap = slotEl.querySelector('#pgCanvasWrap');
  if (wrap) wrap.style.background = canvasBg;
  var stop1 = slotEl.querySelector('#pgAmbientStop1');
  var stop2 = slotEl.querySelector('#pgAmbientStop2');
  if (stop1) stop1.setAttribute('stop-color', ambient1);
  if (stop2) stop2.setAttribute('stop-color', ambient2);

  var days = _pgGetItineraryDays();
  var cur = days[_activeDayIndex] || days[0];
  var sunStatus = isDay
    ? '☀️ Sun: Altitude ' + Math.round(Math.sin(sunProgress * Math.PI) * 65) + '° (' + (_activeTimeOfDay < 13 ? 'Rising East' : 'Setting West') + ')'
    : '☀️ Sun: Below Horizon (Night)';
  var moonStatus = isMoonVisible
    ? '🌙 Moon: SE (135°) · ' + (cur.moonIllum != null ? cur.moonIllum : 72) + '% Illum'
    : '🌙 Moon: ' + (cur.moon || '—');
  var hudSun = slotEl.querySelector('#pgHudSun');
  var hudMoon = slotEl.querySelector('#pgHudMoon');
  if (hudSun) hudSun.textContent = sunStatus;
  if (hudMoon) hudMoon.textContent = moonStatus;
}

// ── Rotation + aerodynamic scoring ────────────────────────────────
function _pgAeroStatus(deg, idealHeading) {
  var diff = Math.abs(deg - idealHeading);
  if (diff > 180) diff = 360 - diff;
  var aero = Math.max(25, Math.round(100 - (diff / 180) * 80));
  if (aero >= 85) return { pct: aero, label: 'OPTIMAL (' + aero + '%)', color: '#10b981', bg: 'rgba(16,185,129,0.15)' };
  if (aero >= 60) return { pct: aero, label: 'MODERATE (' + aero + '%)', color: '#f59e0b', bg: 'rgba(245,158,11,0.15)' };
  return { pct: aero, label: 'POOR — WIND IN DOOR (' + aero + '%)', color: '#f87171', bg: 'rgba(239,68,68,0.15)' };
}

function _pgSetTentRotation(slotEl, deg) {
  _activeRotation = Math.round(((deg % 360) + 360) % 360);
  var anchor = _pgTentAnchor();

  var tent = slotEl.querySelector('#pgInteractiveTent');
  if (tent) tent.setAttribute('transform', 'translate(' + anchor.x + ', ' + anchor.y + ') rotate(' + _activeRotation + ')');

  var radDoor = (_activeRotation - 90) * Math.PI / 180;
  var doorX = anchor.x + Math.cos(radDoor) * 85;
  var doorY = anchor.y + Math.sin(radDoor) * 85;
  var doorAnnot = slotEl.querySelector('#pgAnnotDoor');
  if (doorAnnot) doorAnnot.setAttribute('transform', 'translate(' + doorX.toFixed(1) + ', ' + doorY.toFixed(1) + ')');

  var radWind = (_activeRotation + 90) * Math.PI / 180;
  var windX = anchor.x + Math.cos(radWind) * 85;
  var windY = anchor.y + Math.sin(radWind) * 85;
  var windAnnot = slotEl.querySelector('#pgAnnotWindward');
  if (windAnnot) windAnnot.setAttribute('transform', 'translate(' + windX.toFixed(1) + ', ' + windY.toFixed(1) + ')');

  var slider = slotEl.querySelector('#pgAngleSlider');
  if (slider) slider.value = _activeRotation;
  var degTxt = slotEl.querySelector('#pgSliderDegText');
  if (degTxt) degTxt.textContent = _activeRotation + '°';
  var hdgTxt = slotEl.querySelector('#pgHeadingDisplay');
  if (hdgTxt) hdgTxt.textContent = _activeRotation + '° (' + _pgWindDirName(_activeRotation) + ')';

  var days = _pgGetItineraryDays();
  var cur = days[_activeDayIndex] || days[0];
  var aero = _pgAeroStatus(_activeRotation, cur.optimalHeading);
  var badge = slotEl.querySelector('#pgAeroBadge');
  if (badge) {
    badge.textContent = aero.label;
    badge.style.color = aero.color;
    badge.style.background = aero.bg;
  }
}

// ── Mount / unmount ───────────────────────────────────────────────
function pitchGuidePanelMount(slotEl, props) {
  if (!slotEl) return;
  slotEl.innerHTML = _pgBuildHtml();

  var days = _pgGetItineraryDays();
  if (!days.hasLive || !days.length) return;

  // Day tabs
  var dayTabs = slotEl.querySelectorAll('[data-pg-day]');
  for (var i = 0; i < dayTabs.length; i++) {
    (function (idx) {
      dayTabs[idx].addEventListener('click', function () {
        _activeDayIndex = idx;
        _activeRotation = days[idx].optimalHeading;
        pitchGuidePanelMount(slotEl, props);
      });
    })(i);
  }

  // Shelter picker
  var shelterSelect = slotEl.querySelector('#pgShelterSelect');
  if (shelterSelect) {
    shelterSelect.addEventListener('change', function (e) {
      _activeShelter = e.target.value;
      pitchGuidePanelMount(slotEl, props);
    });
  }

  // Surface scenario picker
  var surfaceSelect = slotEl.querySelector('#pgSurfaceSelect');
  if (surfaceSelect) {
    surfaceSelect.addEventListener('change', function (e) {
      _activeSurface = e.target.value;
      _activeRotation = days[_activeDayIndex].optimalHeading;
      pitchGuidePanelMount(slotEl, props);
    });
  }

  // Layer toggles (Layers overflow menu)
  function bindLayerToggle(id, flagName) {
    var btn = slotEl.querySelector('#' + id);
    if (!btn) return;
    btn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (flagName === 'wind') _showWindlines = !_showWindlines;
      else if (flagName === 'sun') _showCelestial = !_showCelestial;
      else _showHazards = !_showHazards;
      pitchGuidePanelMount(slotEl, props);
    });
  }
  bindLayerToggle('pgToggleWind', 'wind');
  bindLayerToggle('pgToggleSun', 'sun');
  bindLayerToggle('pgToggleHazards', 'hazards');

  // Overflow menus (Layers + Presets)
  function bindOverflow(btnId, ddId) {
    var btn = slotEl.querySelector('#' + btnId);
    var dd = slotEl.querySelector('#' + ddId);
    if (btn && dd) {
      btn.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var open = dd.classList.toggle('show');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
    return dd;
  }
  bindOverflow('pgBtnLayerOverflow', 'pgLayersDropdown');
  bindOverflow('pgBtnPresetOverflow', 'pgPresetDropdown');

  // Time slider + presets
  var timeSlider = slotEl.querySelector('#pgTimeSlider');
  if (timeSlider) {
    timeSlider.addEventListener('input', function (e) {
      _pgSetTimeOfDay(slotEl, parseFloat(e.target.value));
    });
  }
  var timePresets = slotEl.querySelectorAll('.pg-time-preset');
  for (var tp = 0; tp < timePresets.length; tp++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        _pgSetTimeOfDay(slotEl, parseFloat(btn.getAttribute('data-pg-time')));
      });
    })(timePresets[tp]);
  }

  // Rotation slider
  var angleSlider = slotEl.querySelector('#pgAngleSlider');
  if (angleSlider) {
    angleSlider.addEventListener('input', function (e) {
      _pgSetTentRotation(slotEl, parseInt(e.target.value, 10));
    });
  }

  // Auto-align
  var btnAutoAlign = slotEl.querySelector('#pgBtnAutoAlign');
  if (btnAutoAlign) {
    btnAutoAlign.addEventListener('click', function () {
      _activeRotation = days[_activeDayIndex].optimalHeading;
      pitchGuidePanelMount(slotEl, props);
    });
  }

  // Preset overflow items (aim sunrise/sunset + pitch presets)
  var presetItems = slotEl.querySelectorAll('#pgPresetDropdown .pg-overflow-item');
  for (var pm = 0; pm < presetItems.length; pm++) {
    (function (item) {
      item.addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        var data = days[_activeDayIndex];
        var preset = item.getAttribute('data-pg-preset');
        if (item.id === 'pgAimSunrise') { _activeRotation = 90; }
        else if (item.id === 'pgAimSunset') { _activeRotation = 270; }
        else if (preset === 'storm') { _activeRotation = data.optimalHeading; }
        else if (preset === 'vent') { _activeRotation = (data.optimalHeading + 45) % 360; }
        else if (preset === 'scenic') { _activeRotation = 90; }
        else if (preset === 'perpendicular') { _activeRotation = (data.windDeg + 90) % 360; }
        pitchGuidePanelMount(slotEl, props);
      });
    })(presetItems[pm]);
  }

  // Staking HUD collapsible (native button head — aria-expanded kept in sync)
  var stakingHead = slotEl.querySelector('#pgStakingHudHead');
  var stakingHud = slotEl.querySelector('#pgStakingHud');
  if (stakingHead && stakingHud) {
    stakingHead.addEventListener('click', function () {
      var open = stakingHud.classList.toggle('open');
      if (stakingHead.setAttribute) stakingHead.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // Accordions — heads are native <button>s (AGENTS.md §5.2), so
  // Enter/Space already fire click; no manual keydown re-dispatch.
  function bindAcc(headId, accId) {
    var h = slotEl.querySelector('#' + headId);
    var a = slotEl.querySelector('#' + accId);
    if (h && a) {
      h.addEventListener('click', function () {
        var open = a.classList.toggle('open');
        if (h.setAttribute) h.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
  }
  bindAcc('pgHeadTactical', 'pgAccTactical');
  bindAcc('pgHeadQuality', 'pgAccQuality');

  // Close overflow menus on outside click
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', function closeOverflow() {
      var ldd = slotEl.querySelector('#pgLayersDropdown');
      var pdd = slotEl.querySelector('#pgPresetDropdown');
      if (ldd) ldd.classList.remove('show');
      if (pdd) pdd.classList.remove('show');
      document.removeEventListener('click', closeOverflow);
    });
  }

  // Init live widgets
  _pgSetTimeOfDay(slotEl, _activeTimeOfDay);
  _pgSetTentRotation(slotEl, _activeRotation);
}

function pitchGuidePanelUnmount(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

function pitchGuidePanelRefresh(slotEl, props) {
  pitchGuidePanelMount(slotEl, props);
}

// ── Full-screen simulator modal (rail-tab opener) ─────────────────────
// Mirrors the Gear Pack edit-modal pattern (gp-em): the Active Trip
// sidebar ⛺ Pitch Guide tab opens the FULL Campsite Simulator panel
// directly (user request — "same thing we do with the gear pack"), not
// the compact drawer. A full-screen overlay gives the blueprint canvas +
// simulator the width it needs; mount-time defaults that pass
// { noModal: true } (reloads/early boot) fall through to the side-panel
// drawer instead.

function pitchGuideCloseFullPanel() {
  if (!__pgFullModalEl) return;
  try { __pgFullModalEl.parentNode.removeChild(__pgFullModalEl); } catch (_) {}
  __pgFullModalEl = null;
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('keydown', _pgFullModalKeyHandler);
  }
  // AGENTS.md §5.2 — restore focus to the trigger (rail tab / CTA).
  if (__pgFullModalTrigger && __pgFullModalTrigger.focus) {
    try { __pgFullModalTrigger.focus(); } catch (_) {}
  }
  __pgFullModalTrigger = null;
}

function _pgFullModalKeyHandler(e) {
  if (e && e.key === 'Escape') {
    if (e.stopPropagation) e.stopPropagation();
    pitchGuideCloseFullPanel();
  }
}

function pitchGuideOpenFullPanel(slotEl, props) {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return false;
  if (__pgFullModalEl) return true; // already open — never stack a second
  var title = _pgT('widget.title.pitchGuide', 'Pitch Guide');
  var closeAria = _pgT('widget.pitch.full.close', 'Close pitch guide');
  var ov = document.createElement('div');
  ov.className = 'pg-full-modal';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', title);
  ov.innerHTML =
    '<div class="pg-full-modal-head">' +
      '<div class="pg-full-modal-title"><span class="pg-full-modal-ico" aria-hidden="true">⛺</span> ' + _pgEsc(title) + '</div>' +
      '<button type="button" class="pg-full-modal-close" data-pg-full-close aria-label="' + _pgEsc(closeAria) + '">✕</button>' +
    '</div>' +
    '<div class="pg-full-modal-body" data-pg-full-body></div>';
  try { document.body.appendChild(ov); } catch (_) { return false; }
  __pgFullModalEl = ov;
  // Record the trigger so close can restore keyboard focus to it.
  __pgFullModalTrigger = (typeof document.activeElement !== 'undefined' && document.activeElement) ? document.activeElement : null;
  var bodyEl = ov.querySelector ? ov.querySelector('[data-pg-full-body]') : null;
  if (bodyEl) {
    try { pitchGuidePanelMount(bodyEl, props || {}); } catch (_) {}
  }
  var closeBtn = ov.querySelector ? ov.querySelector('[data-pg-full-close]') : null;
  if (closeBtn && typeof closeBtn.addEventListener === 'function') {
    closeBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      pitchGuideCloseFullPanel();
    });
  }
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', _pgFullModalKeyHandler);
  }
  return true;
}

var PitchGuidePanel = {
  id: 'pitch-guide',
  mount: pitchGuidePanelMount,
  unmount: pitchGuidePanelUnmount,
  refresh: pitchGuidePanelRefresh,
  getContent: function (props) {
    return _pgBuildHtml();
  }
};

if (typeof window !== 'undefined') {
  window.PitchGuidePanel = PitchGuidePanel;
  window.pitchGuideOpenFullPanel = pitchGuideOpenFullPanel;
  window.pitchGuideCloseFullPanel = pitchGuideCloseFullPanel;
  // Self-registration is a fallback for hosts that include this module
  // without the explicit index-shell registration; the shell registers it
  // under 'pitch-guide' (the AT rail 'pitch' tab routes through
  // atRoutePanelToSideInspector -> pitchGuideOpenFullPanel).
  if (window.globalRightInspector && typeof window.globalRightInspector.registerPanel === 'function') {
    try { window.globalRightInspector.registerPanel('pitch-guide', PitchGuidePanel); } catch (_) {}
  }
}

export { PitchGuidePanel, pitchGuidePanelMount, pitchGuidePanelUnmount, pitchGuidePanelRefresh, pitchGuideOpenFullPanel, pitchGuideCloseFullPanel };
