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

function _pgIcon(name, fallbackEmoji) {
  try {
    if (name && typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS[name]) {
      return window.UL_ICONS[name];
    }
  } catch (_) {}
  return fallbackEmoji || '';
}

function _pgIconSpan(name, fallbackEmoji, cls, style) {
  var svg = _pgIcon(name, fallbackEmoji);
  if (!svg) return '';
  return '<span class="' + (cls || 'pg-ui-ico') + '" aria-hidden="true"' + (style ? ' style="' + style + '"' : '') + '>' + svg + '</span>';
}

// A bug mark for the night-pressure row. The registry has no insect, and this
// row is the one place it is needed, so the geometry lives here as a stroke
// path (a font glyph is not guaranteed and rendered as a boxed hex code on a
// machine without an emoji font).
var _PG_BUG_SVG = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<ellipse cx="12" cy="13" rx="3.5" ry="5"></ellipse><path d="M12 8V5"></path>'
  + '<path d="M8.5 11 5 8"></path><path d="M15.5 11 19 8"></path>'
  + '<path d="M8.5 15 5 17"></path><path d="M15.5 15 19 17"></path>'
  + '<path d="M9 18l-1 3"></path><path d="M15 18l1 3"></path></svg>';

// Derived advice records store an emoji token (other surfaces read the same
// records), so the panel maps the token to the shared stroke mark here and
// falls back to the token as plain text when the registry has not loaded.
var _PG_ADVICE_ICONS = {
  '✨': 'svgSparkle', '🪨': 'svgMountain', '⛏️': 'svgRuler', '🌱': 'svgMountain',
  '🌲': 'svgCamp', '🏞️': 'svgDroplet', '🪱': 'svgRuler', '🗻': 'svgMountain',
  '⚠️': 'svgAlert', '🪵': 'svgRuler', '❄️': 'svgSnowflake', '🧊': 'svgSnowflake',
  '🌬️': 'svgWind', '💨': 'svgWind', '⚡': 'svgAlert', '🥶': 'svgSnowflake',
  '🌧️': 'svgCloudRain', '💧': 'svgDroplet', '🌕': 'svgMoon'
};
function _pgAdviceIco(ico) {
  var name = _PG_ADVICE_ICONS[String(ico || '')];
  var svg = name ? _pgIcon(name, '') : '';
  if (svg) return '<span class="pg-ui-ico" aria-hidden="true">' + svg + '</span>';
  return _pgEsc(ico || '•');
}

function _pgCampDaySet(draft) {
  // ONE resolver (js/trip-itinerary-schedule.mjs → campDaySet): the saved
  // schedule, else the derived one — so the panel and the card and the camp
  // checklist agree about which days are departure mornings.
  try {
    var api = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
    if (api && typeof api.campDaySet === 'function') return api.campDaySet(draft);
  } catch (_) { /* fall through to the local read */ }
  var camps = (draft && draft.itinerarySchedule && Array.isArray(draft.itinerarySchedule.overnightCamps))
    ? draft.itinerarySchedule.overnightCamps : null;
  if (!camps || !camps.length) return null;
  var set = {};
  for (var i = 0; i < camps.length; i++) {
    var c = camps[i]; if (!c) continue;
    var day = Number(c.dayIndex);
    if (!isFinite(day)) day = Number(c.nightIndex);
    if (isFinite(day)) set[day] = true;
  }
  return set;
}

function _pgDepartTimeForDay(draft, dayIndex) {
  var t = '';
  try {
    var sched = (draft && draft.itinerarySchedule && Array.isArray(draft.itinerarySchedule.stops))
      ? draft.itinerarySchedule
      : ((typeof window !== 'undefined' && window.TripItinerarySchedule && typeof window.TripItinerarySchedule.readTripItinerarySchedule === 'function')
        ? window.TripItinerarySchedule.readTripItinerarySchedule(draft || {}) : null);
    var stops = (sched && Array.isArray(sched.stops)) ? sched.stops : [];
    var best = null;
    for (var i = 0; i < stops.length; i++) {
      var st = stops[i]; if (!st) continue;
      var di = Number(st.dayIndex);
      if (isFinite(di) && di !== dayIndex) continue;
      var dep = st.plannedDepartureAt || st.departureAt || null;
      if (!dep) continue;
      if (!best || String(dep) < String(best)) best = dep;
    }
    if (best) {
      if (typeof window !== 'undefined' && window.TripItinerarySchedule && typeof window.TripItinerarySchedule.formatScheduleTime === 'function') {
        t = window.TripItinerarySchedule.formatScheduleTime(best) || '';
      }
      if (!t) {
        var m = String(best).match(/T(\d{2}:\d{2})/);
        if (m) t = m[1];
      }
    }
  } catch (_) {}
  if (!t && draft && draft.startTime) t = String(draft.startTime).trim();
  return t || _pgT('widget.pitch.departureStart.planned', 'Planned start');
}

// i18n — English fallbacks; real EN/ES entries live in js/i18n-dict.mjs.
function _pgT(key, fallback, vars) {
  var s = fallback || key;
  if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
    try {
      var t = window.globalT(key);
      if (t) s = t;
    } catch (_) { /* keep fallback */ }
  }
  if (vars) {
    for (var vk in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, vk)) {
        s = s.split('{' + vk + '}').join(String(vars[vk]));
      }
    }
  }
  return s;
}

// Overnight gate: Pitch Guide is overnight-only. A day trip has none of
// the standard overnight signals (mirrors GearPackCore + RailMounts).
function _pgIsOvernightTrip(draft) {
  if (!draft) return false;
  if (draft.isOvernight || draft.stayOvernight || draft.overnight) return true;
  if (draft.tripType === 'overnight' || draft.duration === 'overnight') return true;
  if (typeof draft.nights === 'number' && draft.nights > 0) return true;
  if (typeof draft.durationDays === 'number' && draft.durationDays > 1) return true;
  if (typeof draft.durationHours === 'number' && draft.durationHours >= 18) return true;
  return false;
}

// ── Canonical pitch scorer ────────────────────────────────────────
// Mirrors the widget/full scorers. Delegates to the shared window bridge
// (PitchWidget exposes `window._computePitchScore`) so every surface
// grades the same camp conditions.
function _pgLocalPitchScore(d) {
  try {
    if (typeof window !== 'undefined' && window._computePitchScore && typeof window._computePitchScore === 'function') {
      return window._computePitchScore(d);
    }
  } catch (_) {}
  var score = 100;
  if (!d) return 100;
  if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
  else if (d.windSpeed > 15) score -= 8;
  if (d.rain > 50) score -= 20;
  else if (d.rain > 30) score -= 10;
  else if (d.rain > 15) score -= 4;
  if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
  else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
  if (d.temp < 0) score -= 15;
  else if (d.temp < 5) score -= 8;
  if (d.temp > 36) score -= 22;
  else if (d.temp > 32) score -= 14;
  else if (d.temp > 28) score -= 7;
  return Math.max(15, Math.min(100, Math.round(score)));
}

function _pgComputePitchScore(d) {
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
      water: 'Near seasonal creek',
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
      water: 'Dry meadow crown',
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
      water: 'Riverbank site — pitch high',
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
      water: 'No water at the site',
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
      water: 'No water at the site',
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
  // An owned pole-free shelter: same six stakes, NO trekking pole. The CAD
  // model that draws it (a generic 1P mid tent) is not evidence that the real
  // shelter is pole-based, and inheriting that kit is what told a Zpacks
  // Duplex to carry a pole it has no use for.
  freestanding: '• 6× Total Stakes: 4 Corners + 1 Windward Apex Anchor + 1 Vestibule Peak · Freestanding frame — no trekking poles needed.',
  big: '• 10-12× Heavy-Duty Stakes · 3-4 Crossing Geodesic DAC Aluminum Poles.'
};

// ── Scenario numeric site model + blueprint labels ─────────────────
// Numeric site characteristics per surface scenario drive the derived
// quality factors, bug-pressure model and the (non-elevation) blueprint
// captions. Elevation is NOT invented: the old fixed "2,420m …" texts are
// gone — labels describe the chosen scenario, never the trip's site.
var PG_SITE = {
  rocky: { stakeHold: 74, ground: 70, drainage: 82, lnt: 92, shelterLee: 42, bugHabitat: 0 },
  grass: { stakeHold: 96, ground: 92, drainage: 74, lnt: 84, shelterLee: 80, bugHabitat: 1 },
  river: { stakeHold: 72, ground: 66, drainage: 16, lnt: 38, shelterLee: 52, bugHabitat: 2 },
  shale: { stakeHold: 52, ground: 56, drainage: 84, lnt: 88, shelterLee: 44, bugHabitat: 0 },
  dirt:  { stakeHold: 62, ground: 58, drainage: 58, lnt: 86, shelterLee: 24, bugHabitat: 0 }
};
var PG_CANVAS_LABELS = {
  rocky: { a: 'Granite shoulder', b: 'Campsite bench', c: 'Rocky apron' },
  grass: { a: 'Meadow shelf', b: 'Campsite bench', c: 'Loam slope' },
  river: { a: 'Gravel bar rim', b: 'Campsite bench', c: 'High-water shelf' },
  shale: { a: 'Shale apron', b: 'Campsite bench', c: 'Fractured slabs' },
  dirt:  { a: 'Exposed bench', b: 'Campsite bench', c: 'Loose-dirt slope' }
};

// ── Scenario content lookups (i18n keys with the model EN fallback) ──
function _pgSurfT(surfaceId, field, fallback) {
  return _pgT('widget.pitch.surf.' + surfaceId + '.' + field, fallback);
}

function _pgKitT(shelterId) {
  return _pgT('widget.pitch.kit.' + shelterId, SHELTER_KITS[shelterId] || SHELTER_KITS.normal);
}

// Staking specifications for the ACTIVE selection: an owned shelter states
// itself (name + its carried weight + whether this trip's pack holds it)
// above the kit its CAD model uses.
function _pgStakingKitHtml() {
  var own = _pgOwnedShelterByKey(_activeShelter);
  var kit = _pgKitT(_pgStakingKitKey());
  if (!own) return kit;
  var line = _pgT('widget.pitch.kitOwned', 'Your shelter: {name}', { name: own.name });
  if (own.grams != null) line += ' · ' + own.grams + ' g';
  if (own.packed) line += ' · ' + _pgT('widget.pitch.shelterPacked', 'In pack');
  return '<p class="pg-staking-own">' + _pgEsc(line) + '</p>' + kit;
}

// ── Trip draft ────────────────────────────────────────────────────
// The draft the panel has always rendered from: the strict AT gate first,
// then the raw designer draft (its auto-save is a no-op, so the two
// diverge) — falling back to the raw draft keeps the panel on the REAL
// trip origin instead of 'Current Location', which the weather bridge
// cannot locate.
function _pgReadDraft() {
  var draft = null;
  if (typeof window !== 'undefined' && window.atReadTripDraft) {
    try { draft = window.atReadTripDraft(); } catch (_) {}
  }
  if (!draft && typeof window !== 'undefined' && window.localStorage) {
    try {
      var dRaw = window.localStorage.getItem('td_shell_designer_draft');
      if (dRaw) draft = JSON.parse(dRaw);
    } catch (_) {}
  }
  return draft;
}

// A "lat, lon" label is a coordinate, never a place name.
// Human label for the trip's start point. Prefers the designer's own
// canonical resolver (`tdOriginLabel`) so the panel names the place exactly
// like the trip surfaces do — the raw draft origin can be a bare
// "38.9840,-3.9298" (the HUD used to print that instead of the place).
//
// Everything after that is `RouteUiHelpers.tripPlaceLabel`, the ONE place-name
// reader: a real name, else a typed non-coordinate label, else the coordinates
// a bare draft carries. This panel used to re-answer all three with its own
// `_pgLooksLikeCoords`, whose rule (no space separator) differed from the
// owner's — so a home base the rest of the app names could come out of the
// guide as raw numbers. The bare-fields line is the degraded answer for a boot
// where the bridge has not loaded; it names no rule of its own.
function _pgOriginLabel(draft) {
  try {
    if (typeof window !== 'undefined' && typeof window.tdOriginLabel === 'function') {
      var lbl = window.tdOriginLabel(draft || {});
      if (lbl) return lbl;
    }
  } catch (_) { /* fall through to the shared reader */ }
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (RU && typeof RU.tripPlaceLabel === 'function') {
    return RU.tripPlaceLabel(draft || {}, 'origin');
  }
  return draft ? String(draft.originName || draft.origin || '') : '';
}

// Every location the guide can describe: the trip's own start point (the
// panel's historical sole source, and the value the weather bridge has
// always been asked for) plus each PLACED stop the trip names — enumerated
// through the canonical RouteUiHelpers.orderedTripPoints so a coordinate
// label never becomes a "place name". Deduped case-insensitively.
function _pgTripLocations(draft) {
  var d = draft || _pgReadDraft();
  var out = [];
  var seen = {};
  function push(label, query) {
    var n = String(label == null ? '' : label).trim();
    if (!n) return;
    var key = n.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    out.push({ label: n, query: String(query || n) });
  }
  push(_pgOriginLabel(d), (d && (d.origin || d.originName)) || '');
  try {
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    var pts = (RU && typeof RU.orderedTripPoints === 'function') ? (RU.orderedTripPoints(d) || []) : [];
    for (var i = 0; i < pts.length; i++) {
      if (pts[i] && pts[i].name) push(pts[i].name, pts[i].name);
    }
  } catch (_) { /* the origin alone is still a valid answer */ }
  return out;
}

// The location this panel describes. '' = the trip's own start point.
var _activeLocationId = '';

function _pgActiveLocation(draft, listHint) {
  var list = listHint || _pgTripLocations(draft);
  if (_activeLocationId) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].label === _activeLocationId) return list[i];
    }
  }
  return list[0] || { label: '', query: 'Current Location' };
}

// Does this payload carry live daily rows? The ONE gate the guide's location
// read and its nearby-reuse fallback both use, so they cannot disagree about
// what "we have a forecast" means.
function _pgPayloadHasLive(wx) {
  return !!(wx && wx.current && Array.isArray(wx.days) && wx.days.length);
}

// The weather the guide should describe for `loc`.
//
// The trip's forecast is fetched per weather CLUSTER, not per label: two trip
// places within the owner's reuse radius (50 km, `tdTripEnvelopeClusters`)
// share ONE reading, so the second place has no payload under its own name
// even though the forecast for it exists. Asking the service for the picked
// label alone therefore declared a nearby place unforecastable (user report
// 2026-11-17: "we did have the forecast for that location — both locations
// were close enough to reuse the forecast from the first location"). Read the
// picked place first; only when that is empty, read a trip place in the SAME
// reuse cluster. The cluster seam owns the radius — this code keeps no copy
// of it. Returns { wx, sharedFrom }; `sharedFrom` is '' when the pick's own
// payload answered.
function _pgReadLocationWeather(ws, draft, loc, locList) {
  var read = function (query) {
    try { return ws.getWeatherData(query || 'Current Location', false, 'live'); } catch (_) { return null; }
  };
  var own = read(loc && loc.query);
  if (_pgPayloadHasLive(own)) return { wx: own, sharedFrom: '' };
  var w = (typeof window !== 'undefined') ? window : null;
  var RU = w && w.RouteUiHelpers;
  var cluster = (w && typeof w.tdTripEnvelopeClusters === 'function') ? w.tdTripEnvelopeClusters : null;
  if (!w || !cluster || !RU || typeof RU.orderedTripPoints !== 'function') {
    return { wx: own, sharedFrom: '' };
  }
  var pts = [];
  try { pts = RU.orderedTripPoints(draft || {}) || []; } catch (_) { pts = []; }
  var findPt = function (label) {
    var want = String(label || '').trim().toLowerCase();
    if (!want) return null;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') continue;
      if (String(p.name || '').trim().toLowerCase() === want) return p;
    }
    return null;
  };
  var activePt = findPt(loc && loc.label);
  if (!activePt) {
    // The default location IS the trip's start, which orderedTripPoints names
    // first; a label the picker cannot match still describes that point.
    activePt = (pts[0] && typeof pts[0].lat === 'number' && typeof pts[0].lon === 'number') ? pts[0] : null;
  }
  if (!activePt) return { wx: own, sharedFrom: '' };
  var candidates = Array.isArray(locList) ? locList : [];
  for (var c = 0; c < candidates.length; c++) {
    var cand = candidates[c];
    if (!cand || cand.label === (loc && loc.label)) continue;
    var candPt = findPt(cand.label);
    if (!candPt) continue;
    var sameCell = false;
    try {
      var groups = cluster([
        { lat: activePt.lat, lon: activePt.lon },
        { lat: candPt.lat, lon: candPt.lon }
      ]) || [];
      sameCell = groups.length === 1;
    } catch (_) { sameCell = false; }
    if (!sameCell) continue;
    var shared = read(cand.query);
    if (_pgPayloadHasLive(shared)) return { wx: shared, sharedFrom: cand.label };
  }
  return { wx: own, sharedFrom: '' };
}

// What the guide says when the reading came from a nearby trip place instead
// of the picked place's own forecast.
function _pgSharedForecastNoticeHtml(loc, from) {
  return '<div class="pg-location-notice" role="status">' + _pgIconSpan('svgAlert', '') + ' ' +
    _pgEsc(_pgT('widget.pitch.locationShared',
      'No separate forecast for {loc} — using {from}, the same weather within 50 km.',
      { loc: loc || '—', from: from || '—' })) + '</div>';
}

// The location picker: the place the guide (and its forecast) describes. Only
// drawn when the trip names more than one place; the active one is selected.
function _pgLocationPickerHtml(locChoices) {
  var list = Array.isArray(locChoices) ? locChoices : [];
  if (list.length < 2) return '';
  var activeLoc = _pgActiveLocation(null, list);
  var opts = '';
  for (var i = 0; i < list.length; i++) {
    opts += '<option value="' + _pgEsc(list[i].label) + '"' +
      (list[i].label === activeLoc.label ? ' selected' : '') + '>' +
      _pgEsc(list[i].label) + '</option>';
  }
  return '<div class="pg-picker">' +
    '<span class="pg-picker-label">' + _pgIconSpan('svgPin', '') + ' ' + _pgT('widget.pitch.location', 'Location') + '</span>' +
    '<select id="pgLocationSelect" aria-label="' + _pgT('widget.pitch.locationAria', 'Trip location the guide describes') + '">' +
      opts +
    '</select>' +
  '</div>';
}

// The no-forecast state. The location picker STAYS when the trip names more
// than one place: without it a location that cannot be forecast left the
// panel with no way back to one that can.
function _pgEmptyStateHtml(locChoices) {
  return '<div class="pg-panel-wrap pg-no-data" role="status" aria-live="polite">' +
    _pgLocationPickerHtml(locChoices) +
    '<div class="pg-empty-title">' + _pgEsc(_pgT('widget.pitch.noData.title', 'Live pitch conditions unavailable')) + '</div>' +
    '<div class="pg-empty-body">' + _pgEsc(_pgT('widget.pitch.noData.body', 'Connect live weather data to evaluate wind, rain, and temperature at camp.')) + '</div>' +
  '</div>';
}

// One owner for the picker's change wiring (the full guide and its empty state
// both draw the control).
function _pgBindLocationSelect(slotEl, props, locChoices) {
  var sel = slotEl.querySelector('#pgLocationSelect');
  if (!sel || typeof sel.addEventListener !== 'function') return;
  sel.addEventListener('change', function (e) {
    var val = (e && e.target) ? e.target.value : '';
    var chosen = (locChoices || []).filter(function (l) { return l.label === val; })[0];
    _activeLocationId = chosen ? chosen.label : '';
    _pgWritePrefs();
    pitchGuidePanelMount(slotEl, props);
  });
}

// ── Weather severity grading (canonical WeatherGrades palette) ─────
// This module is include-pipeline (no ESM imports), so it reads the shared
// window.WeatherGrades bridge with an inline mirror of its thresholds as the
// pre-boot fallback — the same contract PitchWidget / PitchFullWidget / the
// designer env card use. The bridge is the SINGLE grading for the app: wind,
// gusts, temperature and rain all resolve through it, so a 30 °C camp hour
// reads the same amber here as it does on the Conditions card.
function _pgWeatherColor(kind, value) {
  if (typeof value !== 'number' || !isFinite(value)) return null;
  var WG = (typeof window !== 'undefined' && window.WeatherGrades) || null;
  var name = kind + 'Color';
  var fn = (WG && typeof WG[name] === 'function') ? WG[name] : null;
  if (fn) {
    try {
      var graded = fn(value);
      if (graded) return graded;
    } catch (_) { /* a throwing grader falls through to the mirrors below */ }
  }
  // Mirrors of WeatherGrades' thresholds, for the pre-boot window.
  if (kind === 'wind') {
    if (value < 12) return '#6ee7b7';   // green  — calm
    if (value < 25) return '#fcd34d';   // amber  — moderate
    if (value < 40) return '#fb923c';   // orange — strong
    return '#f87171';                    // red    — extreme
  }
  if (kind === 'rain') {
    if (value <= 10) return '#93c5fd';  // light blue — low chance
    if (value < 30) return '#60a5fa';   // blue       — possible
    if (value < 60) return '#38bdf8';   // sky blue   — likely
    return '#2563eb';                    // deep blue  — heavy
  }
  if (kind === 'temp') {
    if (value <= 0) return '#93c5fd';
    if (value <= 8) return '#67e8f9';
    if (value < 15) return '#6ee7b7';
    if (value <= 30) return '#e2e8f0';  // the band's own text colour: a "fine"
    if (value <= 34) return '#facc15';  // night is not a heat warning
    if (value <= 36) return '#fb923c';
    if (value <= 38) return '#ef4444';
    return '#dc2626';
  }
  return null;
}

// The grade's CLASS name too (wx-calm / wx-hot / wx-heavy …), read from the
// same bridge. Consumers own the matching CSS, so the class is vocabulary, not
// a second palette: an empty string when the metric is unremarkable.
function _pgWeatherGradeClass(kind, value) {
  if (typeof value !== 'number' || !isFinite(value)) return '';
  var WG = (typeof window !== 'undefined' && window.WeatherGrades) || null;
  var name = kind + 'Grade';
  var fn = (WG && typeof WG[name] === 'function') ? WG[name] : null;
  if (fn) {
    try {
      var g = fn(value);
      if (g) return String(g);
    } catch (_) { /* fall through to the mirror below */ }
  }
  if (kind === 'wind') {
    if (value < 12) return 'wx-calm';
    if (value < 25) return 'wx-moderate';
    if (value < 40) return 'wx-strong';
    return 'wx-extreme';
  }
  if (kind === 'rain') {
    if (value <= 10) return 'wx-low';
    if (value < 30) return 'wx-possible';
    if (value < 60) return 'wx-likely';
    return 'wx-heavy';
  }
  return '';
}

function _pgWindColor(speed) { return _pgWeatherColor('wind', speed); }

// Wind the user is actually looking at: the ACTIVE day's own hourly row
// nearest the selected time, so the HUD follows the day/time the simulator
// is showing. Falls back to the day's camp-hour values when the provider
// ships no hourly rows (honest: `min` stays null and the HUD says so).
function _pgWindAt(day, minOfDay) {
  var out = {
    speed: (day && typeof day.windSpeed === 'number') ? day.windSpeed : null,
    gust: (day && typeof day.gust === 'number') ? day.gust : null,
    deg: (day && typeof day.windDeg === 'number') ? day.windDeg : null,
    min: null
  };
  var row = _pgNearestHourly(day && day._hourly, minOfDay);
  var slot = (row && row.slot) ? row.slot : row;
  if (slot) {
    if (typeof slot.wind === 'number') out.speed = Math.round(slot.wind);
    out.gust = (typeof slot.gust === 'number') ? Math.round(slot.gust) : null;
    var deg = (typeof slot.windDeg === 'number') ? slot.windDeg
      : (typeof slot.windDirection === 'number' ? slot.windDirection : null);
    if (deg != null) out.deg = deg;
    if (typeof row.dt === 'number') out.min = _pgMinutesOfDay(new Date(row.dt * 1000));
  }
  out.dir = _pgWindDirName(out.deg);
  return out;
}

// The payload day FOLLOWING `wd` (matched by identity, so a windowed horizon
// that starts mid-forecast still finds its own successor) — null past the end.
function _pgForecastAfter(days, wd) {
  if (!Array.isArray(days) || !wd) return null;
  for (var i = 0; i < days.length; i++) {
    if (days[i] === wd) return days[i + 1] || null;
  }
  return null;
}

// ── Owned shelters (Gear Closet → the shelter picker) ─────────────
// The picker lists the user's OWN shelters ahead of the four generic
// models, badged Owned / In pack, and one of them is the default: the
// shelter the trip's gear pack holds when there is one, else the first.
var _PG_SHELTER_NAME_RE = /tent|tarp|bivy|bivvy|shelter|groundsheet|ground sheet|footprint|pyramid|tarptent|\bmid\b|stake/i;
var _PG_SHELTER_SUB_TOKENS = ['tent', 'tarp', 'bivy', 'bivvy', 'groundsheet', 'ground sheet', 'footprint', 'stake', 'shelter'];

function _pgNormName(n) {
  return String(n == null ? '' : n).toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Owned closet items (GearRepository → td_gear_closet → td_all_gear), the
// PR-SEP-6c (audit D7): `td_all_gear` is gone from this cascade. Nothing writes
// it, so reading it could surface a stale closet whenever td_gear_closet was
// legitimately empty. gearClosetStore reads it once as a last resort and
// migrates it forward, which is what makes dropping it here safe.
function _pgClosetItems() {
  var closet = [];
  try {
    if (typeof window !== 'undefined' && window.GearRepository && typeof window.GearRepository.getAll === 'function') {
      var all = window.GearRepository.getAll();
      if (Array.isArray(all) && all.length > 0) closet = all.slice();
    }
  } catch (_) {}
  if (!closet.length) {
    try {
      var raw = (typeof window !== 'undefined' && window.localStorage)
        ? (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache')) : null;
      if (raw) closet = JSON.parse(raw) || [];
    } catch (_) {}
  }
  return Array.isArray(closet) ? closet : [];
}

// Is this closet item a shelter? Prefers the canonical GearTaxonomy bridge
// (its Sleep→Shelter reclassification is the one reviewed rule); the mirror
// below is the pre-boot fallback and must keep matching it.
function _pgIsShelterItem(item) {
  if (!item) return false;
  try {
    var GT = (typeof window !== 'undefined' && window.GearTaxonomy) || null;
    if (GT && typeof GT.resolveCategory === 'function') return GT.resolveCategory(item) === 'Shelter';
  } catch (_) { /* fall through to the mirror */ }
  var cat = String(item.category || '').replace(/^\s*\d+\.\s*/, '').trim().toLowerCase();
  var name = String(item.name || item.item || '');
  if (/^shelter/.test(cat) || /^tent/.test(cat)) return true;
  var sub = String(item.subcategory || '').toLowerCase();
  for (var i = 0; i < _PG_SHELTER_SUB_TOKENS.length; i++) {
    if (sub.indexOf(_PG_SHELTER_SUB_TOKENS[i]) >= 0) return true;
  }
  // Only a Sleep row whose filing says nothing may be judged by its NAME (the
  // same rule as GearTaxonomy.resolveCategory): a sub that belongs to Sleep is
  // the reader's decision, and "Survival Emergency Silver Mat/tarp" filed
  // Sleep › Accessories is not pitch geometry (user report 2026-12-10).
  if (/^sleep/.test(cat)) {
    var GT2 = (typeof window !== 'undefined' && window.GearTaxonomy) || null;
    var sleepSubs = (GT2 && GT2.CATEGORIES && GT2.CATEGORIES.Sleep && GT2.CATEGORIES.Sleep.subs) || [];
    var subSeg = sub.indexOf('>') >= 0 ? sub.slice(sub.lastIndexOf('>') + 1).trim() : sub.trim();
    for (var s = 0; s < sleepSubs.length; s++) {
      if (String(sleepSubs[s]).trim().toLowerCase() === subSeg) return false;
    }
    return _PG_SHELTER_NAME_RE.test(name);
  }
  return false;
}

// Packed state from the canonical checklist map (`td_gear_checklist`,
// documented in `docs/AUDIT_SEPT_2026.md` §24 — the checklist & gear pack
// consistency audit, which absorbed the standalone checklist audit in 2026-09
// (that file is in `docs/archive/`; cite this section, not the drawer): a key's
// PRESENCE means in the checklist, `=== true` means packed).
// The legacy array shape is healed the way every pack surface heals it.
function _pgPackedNameSet() {
  var packed = {};
  try {
    var raw = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem('td_gear_checklist') : null;
    if (raw) {
      var cl = JSON.parse(raw) || {};
      if (Array.isArray(cl)) {
        for (var ai = 0; ai < cl.length; ai++) {
          var ak = _pgNormName(cl[ai]);
          if (ak) packed[ak] = true;
        }
      } else {
        for (var key in cl) {
          if (Object.prototype.hasOwnProperty.call(cl, key) && cl[key] === true) {
            var k = _pgNormName(key);
            if (k) packed[k] = true;
          }
        }
      }
    }
  } catch (_) {}
  return packed;
}

// A Shelter GROUP member is not automatically something you can PITCH.
// GearTaxonomy deliberately groups groundsheet / footprint / stakes with the
// tent (they live with it in the closet), and this picker used to read that
// grouping as "is a shelter" — so 'Titanium Stakes' and 'Groundsheet' sat in
// the Shelter dropdown next to real tents (user request: "only add the user's
// truly tent, bivy or tarps … titanium stakes are not really a shelter").
//
// The rule is a VETO, not a whitelist: the closet's own Shelter group is the
// evidence that an item is a shelter, and the accessory list takes it away. A
// whitelist would hide unfamiliar-but-real tents ('Hilleberg Nallo 2', 'Home
// Sweet Home') behind a keyword list, which is the worse failure.
// NB the tokens are specific on purpose: a bare `poles?` would veto 'Trekking
// Pole Tent' and a bare `sacks?` would veto 'Bivy Sack' — hiding a real tent is
// the worse failure, so the accessory words must be the accessory phrase.
var _PG_SHELTER_ACCESSORY_RE = /\b(groundsheets?|ground\s?sheets?|footprints?|stakes?|pegs?|guylines?|guy\s?lines?|spares?|repair|patch|hammock|sleeping\s?(bag|pad|mat)|mattress|liner|stuff\s?sacks?|dry\s?bags?|storage\s?bags?|bug\s?nets?|mesh|mosquito\s?nets?|rain\s?flies|tarps?\s?footprint)\b/i;

// Can this closet item be pitched? (a Shelter group member that is not one of
// the accessories that merely ride along with a tent)
function _pgIsPitchableShelter(item) {
  if (!_pgIsShelterItem(item)) return false;
  var name = String((item && (item.name || item.item)) || '');
  return !_PG_SHELTER_ACCESSORY_RE.test(name);
}

// The user's shelters: { key, name, grams, packed }, packed first.
function _pgOwnedShelters() {
  var items = _pgClosetItems();
  var packed = _pgPackedNameSet();
  var out = [];
  var seen = {};
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    if (!_pgIsPitchableShelter(it)) continue;
    var name = String((it && (it.name || it.item)) || '').trim();
    var key = _pgNormName(name);
    if (!name || !key || seen[key]) continue;
    seen[key] = true;
    var grams = Number(it.weight);
    out.push({
      key: 'own:' + name,
      name: name,
      grams: (isFinite(grams) && grams > 0) ? Math.round(grams) : null,
      packed: packed[key] === true
    });
  }
  out.sort(function (a, b) {
    if (a.packed !== b.packed) return a.packed ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return out;
}

function _pgOwnedShelterByKey(key) {
  if (String(key || '').indexOf('own:') !== 0) return null;
  var want = _pgNormName(String(key).slice(4));
  var list = _pgOwnedShelters();
  for (var i = 0; i < list.length; i++) {
    if (_pgNormName(list[i].name) === want) return list[i];
  }
  return null;
}

function _pgShelterKeyExists(key) {
  if (SHELTER_KITS[key]) return true;
  return !!_pgOwnedShelterByKey(key);
}

// Default shelter: the one this trip's gear pack holds (user request — "the
// user's shelter is the one shown as default … if multiple shelters, see if
// the user has packed a shelter"), else the first owned shelter, else the
// generic 1P mid tent.
function _pgDefaultShelterKey() {
  var list = _pgOwnedShelters();
  for (var i = 0; i < list.length; i++) {
    if (list[i].packed) return list[i].key;
  }
  if (list.length) return list[0].key;
  return 'normal';
}

// Which of the four CAD models draws an owned shelter (name-derived, so a
// 'Zpacks Duplex' pitches as the 1P mid tent and a 'Tarptent' as a tarp).
function _pgShelterModelForName(name) {
  var n = String(name || '').toLowerCase();
  if (/bivy|bivvy/.test(n)) return 'bivy';
  if (/tarp|pyramid|\bmid\b|flat/.test(n)) return 'tarp';
  if (/dome|4p|3p|family|base ?camp|tipi|teepee/.test(n)) return 'big';
  return 'normal';
}

// The CAD model / staking-kit key behind the current selection.
function _pgShelterModel() {
  var own = _pgOwnedShelterByKey(_activeShelter);
  if (own) return _pgShelterModelForName(own.name);
  return SHELTER_KITS[_activeShelter] ? _activeShelter : 'normal';
}
// Pole-FREE shelter designs. The CAD model answers "how do I DRAW this",
// which is not "what does this shelter need" — a freestanding tent drawn as a
// 1P mid tent still needs no trekking pole. These tokens are the design
// families that are pole-free by construction:
//   Zpacks/Durston Duplex · MSR Hubba · Zpacks Half Trail + Slimline ·
//   Sierra Designs (all of them) · Big Agnes · Gatewood · Bearfoot · Quartz
// Deliberately absent: anything whose poles are the POINT (tarp, bivy arch,
// geodesic/3P, Nallo) — those already reach a pole-based kit, and a false
// "pole-free" only under-suggests while a false "pole-based" is this bug.
var _PG_POLE_FREE_RE = /\b(duplex|hubba|half[\s-]?trail|slimline|sierra\s+designs|big\s+agnes|gatewood|bear\s?foot|quartz|single[\s-]?wall)\b/i;

// Is this shelter a pole-free design? Unrecognised names return false, so an
// unfamiliar tent keeps the CAD model's kit exactly as before.
function _pgShelterIsPoleFree(name) {
  return _PG_POLE_FREE_RE.test(String(name || ''));
}

// The staking kit for the current selection. An OWNED shelter is evidence
// about the real shelter, so a pole-free one overrides the CAD stand-in;
// everything else (a CAD pick, a tarp, a bivy, a dome) is unchanged.
function _pgStakingKitKey() {
  var own = _pgOwnedShelterByKey(_activeShelter);
  if (own && _pgShelterIsPoleFree(own.name)) return 'freestanding';
  return _pgShelterModel();
}

// ── Shared helpers ────────────────────────────────────────────────
function _pgClamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function _pgMinutesOfDay(date) {
  return date.getHours() * 60 + date.getMinutes();
}

// Sunrise/sunset of a forecast day in minutes-of-day. The weather payload
// carries sunriseRaw/sunsetRaw (epoch seconds) plus "HH:MM" strings; both
// are accepted. Returns null when the day has no sun data.
function _pgSunWindow(wd) {
  try {
    if (!wd) return null;
    var rise = null;
    var set = null;
    if (typeof wd.sunriseRaw === 'number' && typeof wd.sunsetRaw === 'number') {
      rise = _pgMinutesOfDay(new Date(wd.sunriseRaw * 1000));
      set = _pgMinutesOfDay(new Date(wd.sunsetRaw * 1000));
    } else if (typeof wd.sunrise === 'string' && typeof wd.sunset === 'string') {
      var p1 = wd.sunrise.split(':').map(Number);
      var p2 = wd.sunset.split(':').map(Number);
      if (p1.length === 2 && p2.length === 2 && !isNaN(p1[0]) && !isNaN(p2[0]) && p1[0] >= 0 && p1[0] < 24) {
        rise = p1[0] * 60 + p1[1];
        set = p2[0] * 60 + p2[1];
      }
    }
    if (rise == null || set == null) return null;
    return { riseMin: Math.round(rise / 5) * 5, setMin: Math.round(set / 5) * 5 };
  } catch (_) { return null; }
}

/** Nearest CAD kit for a closet shelter NAME — the picker's four built-ins are
 *  the models the blueprint can draw, so a real closet shelter is rendered with
 *  the closest one while the picker still names the user's own item. */
function _pgShelterKitForName(name) {
  var n = String(name || '').toLowerCase();
  if (/bivy|bivvy/.test(n)) return 'bivy';
  if (/tarp|cuben|pyramid|\bmid\b|trailstar/.test(n)) return 'tarp';
  if (/dome|4p|\b3p\b|basecamp|family/.test(n)) return 'big';
  return 'normal';
}

/** A place as a NAME, never a bare coordinate pair — the designer's canonical
 *  `tdFormatLocation` (home base → its name, else "Home base"; raw pairs
 *  shortened) with the
 *  raw value as the fallback, so a camp card cannot print `38.9840, -3.9298`
 *  where the user already named the place (user request: "if possible show the
 *  locaiton name instead of the coordinates"). */
function _pgLocationName(raw) {
  var v = String(raw == null ? '' : raw).trim();
  if (!v) return '';
  if (typeof window !== 'undefined' && typeof window.tdFormatLocation === 'function') {
    try {
      var out = window.tdFormatLocation(v);
      if (out) return String(out);
    } catch (_) { /* keep the raw value */ }
  }
  return v;
}

/** Norm key for the packed checklist (the gear surfaces' own rule, kept local
 *  because this panel cannot import their module). */
function _pgGearKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * The user's own shelters, read from the Gear Closet (user request: "if the
 * user has shelters in the gear closet, add it to the list of pg-picker. and
 * add a badge. the user´s shelter is the one shown as default. if multiple
 * shelters try to see if the user has packed a shelter in his gear pack. if
 * that is the case show a badge indicating it and that would be the one shown
 * as default").
 *
 * Two-step closet read (GearRepository, else the persisted closet keys) — the
 * same one the gear surfaces use — filtered through the canonical taxonomy
 * (`window.GearTaxonomy.resolveCategory`) so only real Shelter items are added.
 * `packed` comes from this trip's checklist key.
 */
function _pgClosetShelters() {
  var out = [];
  try {
    if (typeof window === 'undefined') return out;
    var closet = [];
    if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
      var all = window.GearRepository.getAll();
      if (Array.isArray(all) && all.length) closet = all;
    }
    if (!closet.length && window.localStorage) {
      var raw = window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) closet = parsed;
      }
    }
    if (!closet.length) return out;
    var packed = {};
    try {
      var cRaw = window.localStorage && window.localStorage.getItem('td_gear_checklist');
      if (cRaw) {
        var cObj = JSON.parse(cRaw);
        for (var k in cObj) { if (cObj[k]) packed[_pgGearKey(k)] = true; }
      }
    } catch (_) { packed = {}; }
    var tax = window.GearTaxonomy;
    var round = [];
    var roundNames = {};
    for (var i = 0; i < closet.length; i++) {
      var it = closet[i];
      if (!it) continue;
      var name = String(it.name || it.item || '').trim();
      if (!name) continue;
      var cat = (tax && typeof tax.resolveCategory === 'function')
        ? tax.resolveCategory(it) : String(it.category || '');
      if (String(cat) !== 'Shelter') continue;
      var key = _pgGearKey(name);
      if (roundNames[key]) continue;
      roundNames[key] = true;
      round.push({
        name: name,
        kit: _pgShelterKitForName(name),
        weight: (typeof it.weight === 'number' && it.weight > 0) ? Math.round(it.weight) : null,
        packed: !!packed[key]
      });
    }
    return round;
  } catch (_) { /* no closet read → no extra options */ }
  return out;
}

/** The closet shelter the picker should open on: the PACKED one first, else the
 *  user's first stored shelter (both user requests), or null when the closet
 *  holds no shelter. */
function _pgDefaultClosetShelter(list) {
  var items = Array.isArray(list) ? list : _pgClosetShelters();
  if (!items.length) return null;
  for (var i = 0; i < items.length; i++) { if (items[i].packed) return items[i]; }
  return items[0];
}

// Hourly row closest to a target minute-of-day (round-the-clock distance).
function _pgNearestHourly(hourly, targetMin) {
  if (!Array.isArray(hourly) || !hourly.length) return null;
  var best = null;
  var bestDist = Infinity;
  for (var i = 0; i < hourly.length; i++) {
    var hs = hourly[i];
    if (!hs || typeof hs.dt !== 'number') continue;
    var slotMin = _pgMinutesOfDay(new Date(hs.dt * 1000));
    var dist = Math.min(Math.abs(slotMin - targetMin), 1440 - Math.abs(slotMin - targetMin));
    if (dist < bestDist) { bestDist = dist; best = hs; }
  }
  return best;
}

// Moon for itinerary date (trip start + dayOffset). Prefers the canonical
// AT lunar seam (PitchWidget / drawer parity); null when unavailable or
// the celestial plugin is off (atComputeLunarPhase then returns null).
function _pgMoonAt(startIso, dayOffset) {
  if (!startIso || typeof window === 'undefined' || typeof window.atComputeLunarPhase !== 'function') return null;
  try {
    var start = new Date(startIso);
    if (isNaN(start.getTime())) return null;
    var d = new Date(start.getTime() + dayOffset * 86400000);
    var iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    var moon = window.atComputeLunarPhase({ startDate: iso + 'T12:00' });
    if (!moon) return null;
    return { phaseName: moon.phaseName, illumination: moon.illumination };
  } catch (_) { return null; }
}

function _pgMoonEmoji(illum, phaseName) {
  if (illum == null) return '🌙';
  var p = phaseName || '';
  if (p.indexOf('New') !== -1) return '🌑';
  if (p.indexOf('Full') !== -1) return '🌕';
  if (p.indexOf('Waxing') !== -1) return illum > 50 ? '🌔' : '🌒';
  if (p.indexOf('Waning') !== -1) return illum > 50 ? '🌖' : '🌘';
  return '🌙';
}

// Lunar phase names arrive from the provider seam as English data — map
// them to flat i18n keys so the Spanish UI never shows "Last Quarter".
var _PG_MOON_PHASE_MAP = {
  'new moon': { k: 'widget.pitch.moon.new', fb: 'New Moon' },
  'waxing crescent': { k: 'widget.pitch.moon.waxc', fb: 'Waxing Crescent' },
  'first quarter': { k: 'widget.pitch.moon.first', fb: 'First Quarter' },
  'waxing gibbous': { k: 'widget.pitch.moon.waxg', fb: 'Waxing Gibbous' },
  'full moon': { k: 'widget.pitch.moon.full', fb: 'Full Moon' },
  'waning gibbous': { k: 'widget.pitch.moon.wang', fb: 'Waning Gibbous' },
  'last quarter': { k: 'widget.pitch.moon.last', fb: 'Last Quarter' },
  'waning crescent': { k: 'widget.pitch.moon.wanc', fb: 'Waning Crescent' }
};

function _pgPhaseTxt(phaseName) {
  if (!phaseName) return phaseName;
  var spec = _PG_MOON_PHASE_MAP[String(phaseName).trim().toLowerCase()];
  if (!spec) return phaseName;
  return _pgT(spec.k, spec.fb);
}

function _pgMoonLabel(moon) {
  if (!moon || !moon.phaseName) return null;
  return _pgPhaseTxt(moon.phaseName) + ' ' + (moon.illumination != null ? moon.illumination + '%' : '');
}

// ── Itinerary: LIVE forecast × trip window ─────────────────────────
// Builds the per-day pitch rows directly from the live forecast scoped to
// the trip's own calendar window (canonical atTripWindowDays seam — same
// as the compact Pitch widget / drawer). No mockup skeleton: fields come
// from the provider payload, or stay null and are handled honestly.
function _pgGetItineraryDays() {
  var draft = _pgReadDraft();
  // The location this guide describes: the trip's start point by default, or
  // the stop the user picked when the trip names more than one place.
  var locList = _pgTripLocations(draft);
  var loc = _pgActiveLocation(draft, locList);

  var wx = null;
  var sharedFrom = '';
  if (typeof window !== 'undefined') {
    // Route through the canonical AT weather accessor when loaded (same as
    // every AT surface + tdSetWeatherService('live')): it installs or
    // re-claims the live bridge — the REAL server forecast when a valid
    // key exists, honest unavailable otherwise — and never silently serves
    // mock through a legacy keyless service left on the seam.
    var ws = null;
    try {
      if (typeof window.atWxService === 'function') ws = window.atWxService();
    } catch (_) { /* fall through to the legacy chain */ }
    if (!ws) ws = window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null);
    if (ws && typeof ws.getWeatherData === 'function') {
      var wxRead = _pgReadLocationWeather(ws, draft, loc, locList);
      wx = wxRead.wx;
      sharedFrom = wxRead.sharedFrom;
    }
  }

  if (!_pgPayloadHasLive(wx)) {
    var noWeather = [];
    noWeather.hasLive = false;
    return noWeather;
  }

  // Trip-window scope (canonical seam): a 1-day trip shows exactly one
  // itinerary day; a 5-day trip shows five. Providers whose payload has no
  // per-day dt are kept unwindowed (full range). Honest empty window when
  // the forecast horizon doesn't cover the trip dates.
  var horizon = wx.days;
  if (typeof window !== 'undefined' && typeof window.atTripWindowDays === 'function') {
    try {
      var win = window.atTripWindowDays(wx.days, draft || null);
      if (Array.isArray(win)) horizon = win;
    } catch (_) { /* keep the full horizon */ }
  }
  if (!horizon.length) {
    var noWindow = [];
    noWindow.hasLive = false;
    return noWindow;
  }

  var days = [];
  var startIso = (draft && draft.startDate) || null;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  for (var i = 0; i < horizon.length; i++) {
    var wd = horizon[i];
    var src = wd && (wd.current || wd.peak || wd.start);
    var windDeg = src && (typeof src.windDeg === 'number' ? src.windDeg : (typeof src.windDirection === 'number' ? src.windDirection : null));
    if (!src || typeof src.wind !== 'number' || windDeg == null || typeof src.temp !== 'number' || typeof src.rain !== 'number') continue;

    var day = {
      dayNum: i + 1,
      label: _pgT('widget.pitch.day', 'Day {n}', { n: i + 1 }),
      dateLabel: wd.dateLabel || '—',
      // EVERY row describes the SAME place (the location this guide was
      // computed for) — the ribbon states it once, above, instead of
      // repeating a camp name on all N cards.
      campName: loc.label || '',
      elev: null,
      windSpeed: Math.round(src.wind),
      windDeg: windDeg,
      windDir: _pgWindDirName(windDeg),
      optimalHeading: ((windDeg + 180) % 360),
      temp: Math.round(src.temp),
      rain: Math.round(src.rain),
      condition: String((src && src.condition) || ''),
      gust: typeof src.gust === 'number' ? Math.round(src.gust) : null,
      moon: null,
      moonIllum: null,
      moonEmoji: '🌙',
      campMin: null,
      isCamp: true,
      departTime: '',
      // The provider's own hourly rows for this day, kept so the HUD's wind line
      // can follow the SELECTED hour (user request: "if available, we need to
      // show the wind related to the selected time and day"). Nothing is
      // derived from them beyond picking the row nearest that hour.
      hourly: Array.isArray(wd.hourly) ? wd.hourly : null,
      lowTemp: null,
      lowAtMin: null,
      // Which DAY the overnight low falls on. The window is this day's sunset
      // through the NEXT day's sunrise, so the coldest hour can be either
      // side of midnight: a 04:00 low is tomorrow morning, an 11:00 low (a
      // warm, cloud-covered front) is still tonight. Stating only the clock
      // made those two indistinguishable (user report).
      lowOnNextDay: false,
      // The NEXT day's date label, derived from the same trip start as
      // `dateLabel` (never from the provider, for the same reason). The dawn
      // row is by construction the following morning, so it needs it.
      nextDateLabel: null,
      // Whether a successor day exists at all. The dawn placeholder reads it
      // to say "Trip ends" instead of "No hourly forecast" — the field was
      // read but never written, so a missing forecast on the LAST day claimed
      // the trip had no successor when it simply had no data.
      nextDayExists: false,
      amMin: null,
      amWind: null,
      amWindDir: null,
      amTemp: null,
      amRain: null,
      advice: null,
      factors: null
    };

    // This day's own hourly rows — the time slider derives the HUD wind
    // from them (no private re-read of the weather payload).
    day._hourly = (Array.isArray(wd.hourly) && wd.hourly.length) ? wd.hourly : null;

    var sun = _pgSunWindow(wd);
    if (sun) {
      day.sunriseMin = sun.riseMin;
      day.sunsetMin = sun.setMin;
    }

    // Camp-time pick per day: you pitch at the site's own evening
    // (sunset + 30 min, or a 19:00 fallback without sun data) using that
    // day's hourly row when the provider includes one.
    if (Array.isArray(wd.hourly) && wd.hourly.length) {
      var campTarget = (day.sunsetMin != null) ? (day.sunsetMin + 30) % 1440 : 19 * 60;
      var slotRow = _pgNearestHourly(wd.hourly, campTarget);
      var slot = (slotRow && slotRow.slot) ? slotRow.slot : slotRow;
      if (slot) {
        if (typeof slot.wind === 'number') day.windSpeed = Math.round(slot.wind);
        if (typeof slot.gust === 'number') day.gust = Math.round(slot.gust);
        if (typeof slot.temp === 'number') day.temp = Math.round(slot.temp);
        if (typeof slot.rain === 'number') day.rain = Math.round(slot.rain);
        // The condition string is the provider's own snow/sleet report. It is
        // carried (never inferred from temperature) because "cold and wet" is
        // a different shelter hazard from "cold and snowing": snow LOADS a
        // shelter, it does not just wet it.
        if (slot && slot.condition) day.condition = String(slot.condition);
        var slotDeg = slot && (typeof slot.windDeg === 'number' ? slot.windDeg : (typeof slot.windDirection === 'number' ? slot.windDirection : null));
        if (slotDeg != null) {
          day.windDeg = slotDeg;
          day.windDir = _pgWindDirName(slotDeg);
          day.optimalHeading = (slotDeg + 180) % 360;
        }
        // When a camp-hour slot was found, the values above ARE that
        // time's forecast — keep the clock so the card can say so.
        day.campMin = campTarget;
      }
    }

    // Lunar phase for the itinerary date (canonical seam when loaded).
    if (startIso) {
      var moon = _pgMoonAt(startIso, i);
      if (moon) {
        day.moon = _pgMoonLabel(moon);
        day.moonIllum = moon.illumination;
        day.moonEmoji = _pgMoonEmoji(moon.illumination, moon.phaseName);
      }
    }

    // Date labels derived from the trip start date, not the provider. The
    // NEXT day's label comes from the SAME derivation one step further on —
    // two code paths for one calendar would let the day card and the dawn row
    // disagree about which morning the dawn belongs to.
    if (startIso) {
      try {
        var start = new Date(startIso);
        if (!isNaN(start.getTime())) {
          var dd = new Date(start);
          dd.setDate(start.getDate() + i);
          day.dateLabel = MONTHS[dd.getMonth()] + ' ' + dd.getDate();
          var nd = new Date(start);
          nd.setDate(start.getDate() + i + 1);
          day.nextDateLabel = MONTHS[nd.getMonth()] + ' ' + nd.getDate();
        }
      } catch (_) {}
    }
    // No resolvable trip start means it was never derivable, so fall back to
    // the provider's OWN day label — the very string the card header prints
    // for this day, not a second calendar (that disagreement is the bug this
    // row was rebuilt for). The successor is read off the NEXT horizon day
    // directly, so it is the true calendar successor even when that day is
    // skipped upstream for having no wind/temp/rain.
    //
    // Still nothing? The row falls through to a plain word further down
    // ("Tonight" / "Tomorrow"). A weaker answer, but never the old one: a bare
    // clock that cannot say which night it belongs to.
    if (!day.nextDateLabel || day.nextDateLabel === '—') {
      var succ = horizon[i + 1];
      var succLabel = succ && succ.dateLabel;
      if (succLabel && succLabel !== '—') day.nextDateLabel = succLabel;
    }
    // No resolvable trip start means it was never derivable, so fall back to
    // the provider's OWN day label — the very string the card header prints
    // for this day, not a second calendar (that disagreement is the bug this
    // row was rebuilt for). The successor is read off the NEXT horizon day
    // directly, so it is the true calendar successor even when that day is
    // skipped upstream for having no wind/temp/rain.
    //
    // Still nothing? The row falls through to a plain word further down
    // ("Tonight" / "Tomorrow"). A weaker answer, but never the old one: a bare
    // clock that cannot say which night it belongs to.


    // Next-morning outlook: the weather around the NEXT day's sunrise (the
    // campers wake to it). Uses that day's own hourly row nearest to its
    // real sunrise; omitted when data is missing.
    //
    // The trip window is a SLICE of the forecast, so its last day has no
    // successor INSIDE it: looking the next day up in the full payload (by
    // identity, so an offset window still finds its own successor) is what
    // makes every day card state the SAME fields — day 1 used to carry the
    // overnight low + dawn outlook while the last day carried neither (user
    // report: "we need to display the same fields").
    var nextW = horizon[i + 1] || _pgForecastAfter(wx.days, wd);
    // Whether a successor day EXISTS (whether or not it has usable hourly
    // rows). The dawn placeholder reads this to distinguish "no forecast for
    // tomorrow" from "the trip ends here" — the field was read but never
    // written, so the last day of a trip claimed the trip had no successor
    // whenever its dawn reading was missing.
    day.nextDayExists = !!nextW;
    if (nextW) {
      try {
        var nxSun = _pgSunWindow(nextW);
        if (nxSun && Array.isArray(nextW.hourly) && nextW.hourly.length) {
          var amRow = _pgNearestHourly(nextW.hourly, nxSun.riseMin);
          var amSlot = (amRow && amRow.slot) ? amRow.slot : amRow;
          if (amSlot) {
            day.amMin = nxSun.riseMin;
            if (typeof amSlot.wind === 'number') day.amWind = Math.round(amSlot.wind);
            if (typeof amSlot.temp === 'number') day.amTemp = Math.round(amSlot.temp);
            if (typeof amSlot.rain === 'number') day.amRain = Math.round(amSlot.rain);
            var amDeg = amSlot && (typeof amSlot.windDeg === 'number' ? amSlot.windDeg : (typeof amSlot.windDirection === 'number' ? amSlot.windDirection : null));
            if (amDeg != null) day.amWindDir = _pgWindDirName(amDeg);
          }
        }
      } catch (_) { /* morning outlook optional */ }
    }

    // Overnight low: the coldest forecast hour from this day's sunset
    // through the NEXT day's sunrise (the night you sleep in the tent).
    // Honest null when the payload has no hourly coverage for the window.
    var low = _pgOvernightLow(wd, nextW, day);
    if (low) {
      day.lowTemp = low.temp;
      day.lowAtMin = low.atMin;
      day.lowOnNextDay = !!low.onNextDay;
    }

    // Per-day pill = rounded average of this day's six quality metrics
    // (same model the active factors breakdown uses), so the itinerary
    // score and the factor bars always tell one story.
    day.score = _pgFactorMetrics(day, _activeSurface, _activeShelter).avg;

    days.push(day);
  }

  if (!days.length) {
    days.hasLive = false;
    return days;
  }
  // Day type: camp night vs lift/departure (no camp). Derived from the same
  // itinerary schedule contract as the compact/drawer pitch surfaces.
  var campSet = _pgCampDaySet(draft);
  for (var ci = 0; ci < days.length; ci++) {
    var isCampDay = campSet ? !!campSet[ci] : true;
    days[ci].isCamp = isCampDay;
    days[ci].departTime = isCampDay ? '' : _pgDepartTimeForDay(draft, ci);
  }
  // Expose the trip start date to render helpers — the bug-card
  // tick-season gate must use the TRIP's own month, not today's — plus the
  // location these rows describe (the ribbon states it ONCE).
  days._tripStartIso = startIso || null;
  days._location = loc.label || '';
  // Which trip place supplied the reading, when it was not the pick's own
  // forecast ('' = the picked place answered for itself).
  days._sharedFrom = sharedFrom || '';
  days._locations = locList;
  days._campSet = campSet;
  days.hasLive = true;
  return days;
}

// ── State ────────────────────────────────────────────────────────
var __pgFullModalEl = null;
var __pgFullModalTrigger = null;
var _activeDayIndex = 0; // active itinerary row (0 = first trip day)
var _activeRotation = 160; // seeded from the active day's optimal heading (persisted)
var _activeShelter = 'normal'; // a SHELTER_KITS model id, or 'own:<closet shelter name>'
// 'normal' above is a PLACEHOLDER, not a choice: the user's own closet shelter
// is the default (user request). Whether a shelter was actually CHOSEN is
// tracked here — a pick made in this session, OR one a previous session
// recorded via `shelterTouched`. It cannot be inferred from the stored value:
// every release before this one wrote the placeholder `'normal'` on mount, so
// a stored `'normal'` usually means "never chose" — and treating it as a
// choice would leave exactly the users this default exists for stuck on the
// generic model. The one exception is a PRE-FLAG payload (no `shelterTouched`
// key at all) holding something other than `'normal'`: only `'normal'` was
// ever auto-written, so anything else was necessarily picked.
var _pgShelterTouched = false;
var _activeSurface = 'rocky'; // 'rocky', 'grass', 'river', 'shale', 'dirt'
var _activeTimeOfDay = 20.0; // 0-24
var _pgTimeUserTouched = false; // user dragged the slider / chose a preset
var _pgRotationUserTouched = false; // user dragged the heading slider / chose a preset
var _showWindlines = true;
var _showCelestial = true;
var _showHazards = true;
var _showSimulator = true; // blueprint body expanded (persisted)
var _pgTimelineCollapsed = false; // right timeline drawer parked (persisted)

// The itinerary rows the live updaters (time slider, HUD, compass) describe —
// set by mount so a drag never re-queries the weather service per input event.
// `_pgBuildHtml()` (and `getContent()` without a mount) still reads fresh.
var _pgMountDays = null;
// The trip those rows belong to: a location fallback must never show a
// DIFFERENT trip's camps.
var _pgMountTrip = '';
// Inline notice shown when a picked location has no forecast yet (the guide
// keeps the last good one instead of blanking).
var _pgLocationNotice = '';
function _pgLiveDays() {
  return (_pgMountDays && _pgMountDays.length) ? _pgMountDays : _pgGetItineraryDays();
}

// ── Persisted user selections ──────────────────────────────────────
// Key: `td_pitch_guide_prefs` (one panel-owned JSON object).
//   {
//     trip: '<startDate>|<origin>|<durationDays>',   // trip the scoped four belong to
//     surface, shelter, layers{wind,sun,hazards}, sim, // cross-trip preferences
//     day, time, rotation, location                     // trip-scoped selections
//   }
// Every field is optional and additive — a missing/invalid value falls back
// to the trip-derived default, so an older payload keeps working and no key
// is ever renamed or removed. A payload whose `trip` no longer matches the
// open trip re-seeds ONLY the trip-scoped four (a heading tuned for camp A
// must not describe camp B); the preferences survive every trip.
var _PG_PREFS_KEY = 'td_pitch_guide_prefs';
var _pgPrefsTripKey = '';
// Restored trip-scoped values, applied once the trip is known (mount).
var _pgRestored = { day: null, time: null, rotation: null, location: '' };

function _pgReadPrefs() {
  try {
    if (typeof window !== 'undefined' && window.localStorage && typeof window.localStorage.getItem === 'function') {
      var raw = window.localStorage.getItem(_PG_PREFS_KEY);
      if (raw) return JSON.parse(raw) || {};
    }
  } catch (_) { /* corrupt prefs → defaults */ }
  return {};
}

function _pgWritePrefs() {
  try {
    if (typeof window !== 'undefined' && window.localStorage && typeof window.localStorage.setItem === 'function') {
      window.localStorage.setItem(_PG_PREFS_KEY, JSON.stringify({
        trip: _pgPrefsTripKey,
        surface: _activeSurface,
        shelter: _activeShelter,
        layers: { wind: _showWindlines, sun: _showCelestial, hazards: _showHazards },
        sim: _showSimulator,
        shelterTouched: _pgShelterTouched,
        day: _activeDayIndex,
        time: _activeTimeOfDay,
        rotation: _activeRotation,
        location: _activeLocationId,
        timelineCollapsed: _pgTimelineCollapsed
      }));
    }
  } catch (_) { /* storage full/blocked — non-fatal */ }
}

// Restore persisted selections once at module load (validated against the
// scenario/kits keys so a stale pref never produces an unknown surface).
(function () {
  try {
    var p = _pgReadPrefs();
    if (p.surface && SURFACE_SCENARIOS[p.surface]) _activeSurface = p.surface;
    // 'own:<name>' keys are validated against the closet at mount (the closet
    // can change between sessions) — restore them structurally here so a
    // shelter the user owns is never silently dropped for 'normal'.
    if (typeof p.shelter === 'string' && (SHELTER_KITS[p.shelter] || p.shelter.indexOf('own:') === 0)) {
      _activeShelter = p.shelter;
      if (p.shelterTouched === true) {
        _pgShelterTouched = true;
      } else if (p.shelterTouched === undefined && p.shelter !== 'normal') {
        // Pre-flag payload: only 'normal' was ever auto-written, so any other
        // surviving key is a choice the user made — keep it.
        _pgShelterTouched = true;
      }
    }
    if (p.layers && typeof p.layers === 'object') {
      if (typeof p.layers.wind === 'boolean') _showWindlines = p.layers.wind;
      if (typeof p.layers.sun === 'boolean') _showCelestial = p.layers.sun;
      if (typeof p.layers.hazards === 'boolean') _showHazards = p.layers.hazards;
    }
    if (typeof p.sim === 'boolean') _showSimulator = p.sim;
    if (typeof p.timelineCollapsed === 'boolean') _pgTimelineCollapsed = p.timelineCollapsed;
    if (typeof p.day === 'number' && p.day >= 0) _pgRestored.day = Math.floor(p.day);
    if (typeof p.time === 'number' && isFinite(p.time)) _pgRestored.time = _pgClamp(p.time, 0, 24);
    if (typeof p.rotation === 'number' && isFinite(p.rotation)) _pgRestored.rotation = p.rotation;
    if (typeof p.location === 'string') _pgRestored.location = p.location;
    _pgPrefsTripKey = typeof p.trip === 'string' ? p.trip : '';
  } catch (_) { /* keep defaults */ }
})();

// Identity of the trip the trip-scoped selections belong to.
function _pgTripKey(draft) {
  if (!draft) return '';
  return String(draft.startDate || '') + '|' + String(draft.origin || '') + '|' + String(draft.durationDays || '');
}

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
// The blueprint's accessible summary states the same wind the HUD shows (the
// day + time being simulated) and the current tent heading — one builder, so
// the live updates below can keep it true.
function _pgCanvasAria(wind, surfName) {
  var ariaWind = (wind && typeof wind.speed === 'number' && wind.dir)
    ? _pgT('widget.pitch.canvasAriaWind', 'Wind {dir} {speed}, gusts {gust}. ', {
        dir: wind.dir || '—',
        speed: wind.speed + ' km/h',
        gust: (wind.gust != null ? wind.gust : '—') + (wind.gust != null ? ' km/h' : '')
      })
    : '';
  return _pgT('widget.pitch.canvasAria', 'Campsite blueprint: {surface} scenario. {wind}Tent heading {deg} degrees.',
    { surface: surfName, wind: ariaWind, deg: _activeRotation });
}

function _pgRenderSvg(cur, tentAnchor) {
  cur = cur || {};
  var waterVisible = _showHazards && _activeSurface === 'river';
  var leeVisible = _activeSurface === 'rocky' || _activeSurface === 'shale';
  var boulderVisible = _activeSurface === 'rocky' || _activeSurface === 'shale' || _activeSurface === 'dirt';
  var treesVisible = _activeSurface === 'grass';
  // Honest captions: blueprint terrain labels describe the chosen surface
  // scenario — never fabricated elevation values for the trip's site.
  var canvasLbl = PG_CANVAS_LABELS[_activeSurface] || PG_CANVAS_LABELS.rocky;
  var surfName = _pgSurfT(_activeSurface, 'label', (SURFACE_SCENARIOS[_activeSurface] || SURFACE_SCENARIOS.rocky).label);
  var ariaSummary = _pgCanvasAria(_pgWindAt(cur, Math.round(_activeTimeOfDay * 60)), surfName);

  return '' +
    '<svg class="pg-canvas-svg" role="img" aria-label="' + _pgEsc(ariaSummary) + '" viewBox="0 0 800 460">' +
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
        '<text x="700" y="145" fill="rgba(255,255,255,0.3)" font-size="10" font-weight="600">' + _pgEsc(_pgT('widget.pitch.cv.' + _activeSurface + '.a', canvasLbl.a)) + '</text>' +
        '<path d="M -50 210 Q 220 250 420 200 T 850 270" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.8"/>' +
        '<text x="700" y="265" fill="rgba(255,255,255,0.4)" font-size="10" font-weight="700">' + _pgEsc(_pgT('widget.pitch.cv.' + _activeSurface + '.b', canvasLbl.b)) + '</text>' +
        '<path d="M -50 330 Q 250 360 450 320 T 850 380" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1.5" stroke-dasharray="4 4"/>' +
        '<text x="700" y="375" fill="rgba(255,255,255,0.3)" font-size="10" font-weight="600">' + _pgEsc(_pgT('widget.pitch.cv.' + _activeSurface + '.c', canvasLbl.c)) + '</text>' +
        '<g opacity="0.6" transform="translate(670, 290)"><line x1="0" y1="0" x2="20" y2="40" stroke="#38bdf8" stroke-width="2" stroke-dasharray="3 3"/><text x="25" y="30" fill="#38bdf8" font-size="9" font-weight="600">' + _pgT('widget.pitch.cv.drainage', 'Cold air drainage') + '</text></g>' +
      '</g>' +

      // 2. Water & LNT buffer (river scenario only)
      '<g id="pgWaterZone" style="display:' + (waterVisible ? 'block' : 'none') + '">' +
        '<path d="M -20 410 Q 90 380 150 470" fill="none" stroke="rgba(56,189,248,0.4)" stroke-width="24" stroke-linecap="round"/>' +
        '<path d="M -20 410 Q 90 380 150 470" fill="none" stroke="#0284c7" stroke-width="12" stroke-linecap="round"/>' +
        '<text x="35" y="435" fill="#e0f2fe" font-size="11" font-weight="800">' + _pgT('widget.pitch.cv.creek', 'Alpine Creek') + '</text>' +
        '<path d="M 0 330 Q 150 320 260 460" fill="none" stroke="rgba(245,158,11,0.45)" stroke-width="2" stroke-dasharray="6 4"/>' +
        '<text x="80" y="350" fill="#fbbf24" font-size="10" font-weight="700">' + _pgT('widget.pitch.cv.lnt', '200ft / 60m LNT Water Buffer (No Pitch Zone)') + '</text>' +
      '</g>' +

      // 3. Wind shelter shadows (lee area created by granite shield)
      '<g id="pgShelterShadows" style="display:' + (leeVisible ? 'block' : 'none') + '">' +
        '<ellipse cx="410" cy="235" rx="140" ry="90" fill="url(#pgRockShelterGrad)"/>' +
        '<rect x="330" y="160" width="160" height="22" rx="4" fill="rgba(11,18,33,0.85)" stroke="rgba(16,185,129,0.5)" stroke-width="1.5"/>' +
        '<text x="410" y="175" fill="#34d399" font-size="9" font-weight="800" text-anchor="middle">' + _pgT('widget.pitch.cv.lee', '★ OPTIMAL LEE SHELTER ZONE') + '</text>' +
      '</g>' +

      // 4. Celestial tracking — sun & moon moved by the time engine
      '<g id="pgCelestialGroup">' +
        '<path d="M 100 420 Q 400 40 700 420" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" stroke-dasharray="4 6"/>' +
        '<g id="pgSunEl" transform="translate(620, 280)">' +
          '<circle cx="0" cy="0" r="16" fill="rgba(251,191,36,0.25)"/>' +
          '<circle cx="0" cy="0" r="10" fill="#fbbf24" stroke="#ffffff" stroke-width="1.5" style="filter:drop-shadow(0 0 10px #fbbf24);"/>' +
          '<line x1="-16" y1="0" x2="16" y2="0" stroke="#fef08a" stroke-width="1.5"/>' +
          '<line x1="0" y1="-16" x2="0" y2="16" stroke="#fef08a" stroke-width="1.5"/>' +
          '<text x="0" y="24" fill="#fbbf24" font-size="9" font-weight="800" text-anchor="middle">' + _pgT('widget.pitch.cv.sun', 'SUN') + '</text>' +
        '</g>' +
        '<g id="pgMoonEl" transform="translate(220, 180)">' +
          '<circle cx="0" cy="0" r="14" fill="rgba(147,197,253,0.2)"/>' +
          '<circle cx="0" cy="0" r="9" fill="#bfdbfe" stroke="#ffffff" stroke-width="1.5" style="filter:drop-shadow(0 0 8px #93c5fd);"/>' +
          '<path d="M -3 -8 A 8 8 0 0 0 -3 8 A 6 6 0 0 1 -3 -8 Z" fill="#1e3a8a"/>' +
          '<text x="0" y="22" fill="#bfdbfe" font-size="9" font-weight="800" text-anchor="middle">' + _pgT('widget.pitch.cv.moon', 'MOON') + '</text>' +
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
          '<text x="35" y="-5" fill="#f8fafc" font-size="11" font-weight="900" text-anchor="middle">' + _pgT('widget.pitch.cv.boulder', 'BOULDER WINDBREAK') + '</text>' +
          '<text x="35" y="10" fill="#cbd5e1" font-size="9" font-weight="700" text-anchor="middle">' + _pgT('widget.pitch.cv.leeNote', 'Illustrative lee — scenario detail') + '</text>' +
        '</g>' +
      '</g>' +
      '<g id="pgTrees" style="display:' + (treesVisible ? 'block' : 'none') + '">' +
        '<g transform="translate(190, 145)">' +
          '<ellipse id="pgTreeShadow" cx="15" cy="35" rx="45" ry="20" fill="url(#pgShadowGrad)"/>' +
          '<circle cx="0" cy="0" r="26" fill="rgba(6,78,59,0.85)" stroke="#10b981" stroke-width="2.5"/>' +
          '<circle cx="0" cy="0" r="16" fill="#047857"/>' +
          '<circle cx="0" cy="0" r="5" fill="#a7f3d0"/>' +
          '<text x="0" y="34" fill="#a7f3d0" font-size="9" font-weight="800" text-anchor="middle">' + _pgT('widget.pitch.cv.spruce', 'Subalpine Spruce') + '</text>' +
          '<circle cx="30" cy="24" r="20" fill="rgba(6,78,59,0.85)" stroke="#10b981" stroke-width="2"/>' +
          '<circle cx="30" cy="24" r="12" fill="#047857"/>' +
          '<circle cx="0" cy="0" r="42" fill="none" stroke="rgba(239,68,68,0.4)" stroke-width="1.5" stroke-dasharray="3 3"/>' +
          '<text x="0" y="-30" fill="#fca5a5" font-size="8" font-weight="700" text-anchor="middle">' + _pgT('widget.pitch.cv.branchDrop', 'Branch Drop Radius') + '</text>' +
        '</g>' +
      '</g>' +

      // 7. Rotating shelter geometry (anchor follows the surface scenario)
      '<g id="pgInteractiveTent" transform="translate(' + tentAnchor.x + ', ' + tentAnchor.y + ') rotate(' + _activeRotation + ')">' +
        _pgRenderShelterCad(_pgShelterModel()) +
      '</g>' +

      // Upright annotations (orbit the anchor as the tent rotates)
      '<g id="pgAnnotDoor" transform="translate(' + tentAnchor.x + ', ' + (tentAnchor.y - 85) + ')">' +
        '<rect x="-42" y="-12" width="84" height="22" rx="4" fill="rgba(14,116,144,0.95)" stroke="#22d3ee" stroke-width="1.5"/>' +
        '<text x="0" y="3" fill="#ffffff" font-size="9" font-weight="800" text-anchor="middle">' + _pgT('widget.pitch.cv.door', 'SHELTERED DOOR') + '</text>' +
      '</g>' +
      '<g id="pgAnnotWindward" transform="translate(' + tentAnchor.x + ', ' + (tentAnchor.y + 85) + ')">' +
        '<rect x="-48" y="-10" width="96" height="20" rx="4" fill="rgba(153,27,27,0.95)" stroke="#f87171" stroke-width="1.5"/>' +
        '<text x="0" y="4" fill="#fca5a5" font-size="8" font-weight="800" text-anchor="middle">' + _pgT('widget.pitch.cv.windward', 'WINDWARD BEVEL') + '</text>' +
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

// ── Wind HUD content (active day × selected time) ─────────────────
// ONE source for the canvas wind read-out, used by the initial markup AND
// by every live update (time slider, day change), so the two can never state
// different winds. `min` is the hour the values came from (null when the
// provider ships no hourly rows and the day's camp-hour values stand in).
function _pgWindHudContent(day) {
  if (!day) return null;
  var minOfDay = Math.round(_activeTimeOfDay * 60);
  var wind = _pgWindAt(day, minOfDay);
  var timeTag = (wind.min != null) ? _pgClock(wind.min)
    : (day.campMin != null ? _pgClock(day.campMin) : _pgT('widget.pitch.night.daySum', 'Day summary'));
  var locLabel = _pgActiveLocation().label || day.campName || '';
  // Location → the moment these values describe → the day they belong to: the
  // HUD follows the day + time the simulator is showing (user request).
  var sub = [locLabel, timeTag, day.dateLabel].filter(Boolean).join(' · ');
  var value = (wind.dir || '—') + ' (' + (wind.deg != null ? Math.round(wind.deg) : '—') + '°)' +
    ' · ' + (wind.speed != null ? wind.speed + ' km/h' : '—') +
    (wind.gust != null ? ' · ' + _pgT('widget.pitch.night.gusts', 'Gusts') + ' ' + wind.gust + ' km/h' : '');
  return { wind: wind, value: value, sub: sub, color: _pgWindColor(wind.speed) };
}

// Keep the blueprint's accessible summary true after a live change (wind
// slider or heading) — screen readers get the same reading the canvas shows.
function _pgUpdateCanvasAria(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  var svg = slotEl.querySelector('.pg-canvas-svg');
  if (!svg || !svg.setAttribute) return;
  var days = _pgLiveDays();
  var cur = days[_activeDayIndex] || days[0];
  if (!cur) return;
  var surfName = _pgSurfT(_activeSurface, 'label', (SURFACE_SCENARIOS[_activeSurface] || SURFACE_SCENARIOS.rocky).label);
  svg.setAttribute('aria-label', _pgCanvasAria(_pgWindAt(cur, Math.round(_activeTimeOfDay * 60)), surfName));
}

// Paint the live canvas HUDs from the day/time the user is simulating.
function _pgUpdateWindHud(slotEl) {
  if (!slotEl || typeof slotEl.querySelector !== 'function') return;
  var days = _pgLiveDays();
  var cur = days[_activeDayIndex] || days[0];
  var content = _pgWindHudContent(cur);
  if (!content) return;
  var windEl = slotEl.querySelector('#pgHudWind');
  if (windEl) {
    windEl.textContent = content.value;
    if (windEl.setAttribute) windEl.setAttribute('data-grad', 'wind');
    if (content.color && windEl.style && windEl.style.setProperty) windEl.style.setProperty('--gx', content.color);
  }
  var locEl = slotEl.querySelector('#pgHudLoc');
  if (locEl) locEl.textContent = content.sub;
  // The compass rose reads the same wind as the HUD text (the vane used to
  // keep pointing at the day's camp-hour wind while the slider moved on).
  var arrow = slotEl.querySelector('#pgCompassArrow');
  if (arrow && content.wind.deg != null && arrow.setAttribute) {
    arrow.setAttribute('transform', 'rotate(' + content.wind.deg + ')');
  }
  _pgUpdateCanvasAria(slotEl);
}

// ── Derived quality factors (live conditions × chosen scenario) ─────
// Honest estimates: every numeric metric below is computed from the day's
// forecast values and the surface scenario the user picked — nothing is
// canned per-day flavor. The factors section is labeled as an estimate.
// The itinerary pill (day.score) is the rounded average of these six
// metrics, so the panel's score and its factor breakdown always agree.
// ── Shelter adequacy: the pitch score answers "is this pitch viable", and a
// bivy is not a tent. The score used to be computed from the SITE and the
// WEATHER alone — the shelter picker only chose what to DRAW on the
// blueprint — so a Bivy Sack and a Big Dome scored IDENTICALLY on the same
// night. Pitching a bivy in heavy snow and a hard frost is a genuinely
// dangerous plan, and the card said the same 70-something it would say for
// the dome (user report).
//
// Each shelter gets a CAPABILITY: how much of a hazard it can absorb, 0-100,
// per hazard. These are the design facts, not tuning: a bivy sack is a bag
// around you (no fly, no structure, no floor), a tarp sheds rain when
// pitched well but drafts, pools and SNAPS under snow load, a 1P mid tent
// handles ordinary weather, a big dome handles bad weather.
//
// The numbers are deliberately asymmetric: shelter is what decides whether
// an otherwise perfect site survives a bad night, so the spread has to be
// wide enough that a bivy in a snowstorm and a dome in a snowstorm cannot
// land in the same band.
var PG_SHELTER_CAP = {
  // wind = resistance to gusts · precip = sheds rain/snow and keeps a floor
  // dry · cold = holds warmth against a cold night
  bivy:  { wind: 8,  precip: 3,  cold: 14 },
  tarp:  { wind: 22, precip: 20, cold: 20 },
  normal: { wind: 58, precip: 62, cold: 55 },
  big:   { wind: 82, precip: 82, cold: 74 }
};

// The capability of the ACTIVE selection. An owned shelter is resolved to
// its nearest CAD model by name, exactly as the blueprint already draws it,
// so "my Bivy Sack" and the bivy CAD model are scored as the same shelter.
//
// An unrecognised model — including `freestanding`, which is a STAKING-kit
// name rather than a shelter (a persisted pref can still carry one) — falls
// through to the 1P tent capability, which is the safe default: a real
// pole-free tent is a tent, and scoring it as a bivy would punish the very
// shelter the user chose to be light.
function _pgShelterCapability(shelterKey) {
  var key = _activeShelter;
  if (typeof shelterKey === 'string' && shelterKey) key = shelterKey;
  var own = (String(key).indexOf('own:') === 0) ? _pgOwnedShelterByKey(key) : null;
  var model = own ? _pgShelterModelForName(own.name) : key;
  return { model: model, cap: PG_SHELTER_CAP[model] || PG_SHELTER_CAP.normal };
}

// A shelter family NAME for copy (the advice has to say "a bivy", not
// "model: bivy").
function _pgShelterName(model) {
  if (model === 'bivy') return _pgT('widget.pitch.shelterName.bivy', 'Bivy');
  if (model === 'tarp') return _pgT('widget.pitch.shelterName.tarp', 'Tarp');
  if (model === 'big') return _pgT('widget.pitch.shelterName.big', 'Big dome');
  return _pgT('widget.pitch.shelterName.normal', 'Tent');
}

// Hazard severity, 0-1, for the three things a shelter can or cannot absorb.
//
// Precipitation reads the provider's own condition string for snow. The day
// payload carries a precipitation PROBABILITY and a condition label, not a
// snow depth, so "freezing precipitation" here means "precipitation at or
// below freezing" — a documented proxy, never an invented measurement.
function _pgHazardSeverity(day) {
  var w = (day && typeof day.windSpeed === 'number') ? day.windSpeed : 0;
  var g = (day && typeof day.gust === 'number') ? day.gust : null;
  // Gusts decide what a shelter has to STAND, so the exposure uses the worst
  // of steady and gust rather than the steady wind alone.
  var drive = (g != null && g > w) ? g : w;
  var windSev = drive <= 10 ? 0 : drive <= 20 ? 0.3 : drive <= 30 ? 0.6 : drive <= 45 ? 0.85 : 1;

  var r = (day && typeof day.rain === 'number') ? day.rain : 0;
  var precipSev = r <= 10 ? 0 : r <= 30 ? 0.3 : r <= 60 ? 0.6 : 1;
  // The temperature that matters is the one the tent spends the NIGHT at,
  // not the camp-hour reading, so the overnight low is preferred when the
  // hourly coverage produced one (the same reading the low chip shows).
  var t = (day && typeof day.lowTemp === 'number') ? day.lowTemp
    : (day && typeof day.temp === 'number') ? day.temp : 10;
  var snowing = _pgIsSnowing(day);

  // Snow loads a shelter: a tarp is the classic failure (the fabric sags
  // onto the camper) and a bivy has nothing to shed it from, so freezing
  // precipitation is a STRUCTURAL hazard, not just a wet one.
  if (snowing && t <= 1) precipSev = Math.max(precipSev, r <= 10 ? 0.5 : 0.85);

  var coldSev = t >= 8 ? 0 : t >= 2 ? 0.3 : t >= -4 ? 0.6 : t >= -12 ? 0.85 : 1;
  return { wind: windSev, precip: precipSev, cold: coldSev, drive: drive, temp: t, snowing: snowing };
}

// Is the provider reporting snow? The hourly slot and the day both carry the
// OWM-style `condition` string ("Snow", "Heavy snow", "Sleet"); a numeric
// snow field is used too when a provider supplies one.
function _pgIsSnowing(day) {
  if (!day) return false;
  if (typeof day.snow === 'number' && day.snow > 0) return true;
  var c = String(day.condition || '').toLowerCase();
  return c.indexOf('snow') !== -1 || c.indexOf('sleet') !== -1;
}

// How badly the chosen shelter is mismatched to tonight, 0-100, and the
// SEVENTH quality factor it feeds.
//
// The factor set was six SITE-and-WEATHER factors, averaged. An average is
// the right shape for a good night, but it lets five fine factors outvote
// one catastrophic one: a bivy in a snowstorm on a perfect site still
// averaged 61 while a dome on the same night averaged 77, and 61 reads as
// "fine, slightly amber" — which is precisely the plan the user called very
// risky. So shelter adequacy is not a modifier on the average and not a
// hidden cap either (a cap would break the panel's own contract that the
// pill IS the average of the bars): it is a real factor with its own bar, and
// the average of seven is the score. A bivy in a snowstorm drops a bar to
// single digits, which is visible, explicable, and lands the score in the red.
function _pgShelterRisk(day, shelterKey) {
  var sc = _pgShelterCapability(shelterKey);
  var sev = _pgHazardSeverity(day);
  var cap = sc.cap;
  // Each hazard asks how much of itself the shelter cannot absorb.
  var gaps = {
    wind: sev.wind * (100 - cap.wind),
    precip: sev.precip * (100 - cap.precip),
    cold: sev.cold * (100 - cap.cold)
  };
  var worst = Math.max(gaps.wind, gaps.precip, gaps.cold);
  // The binding hazard is the one that decides the verdict, so the advice can
  // name it instead of saying "risky" with no reason.
  var driver = gaps.precip >= gaps.wind && gaps.precip >= gaps.cold ? 'precip'
    : (gaps.cold >= gaps.wind ? 'cold' : 'wind');
  // 100 = the shelter absorbs tonight entirely; single digits = it absorbs
  // essentially none of the binding hazard. A shelter that is simply not
  // chosen yet still scores 100, so nothing changes for an untouched card.
  var score = _pgClamp(Math.round(100 - worst), 0, 100);
  return {
    model: sc.model, name: _pgShelterName(sc.model), cap: cap,
    gaps: gaps, worst: worst, driver: driver, score: score,
    sev: sev
  };
}

function _pgFactorMetrics(day, surfaceKey, shelterKey) {
  var site = PG_SITE[surfaceKey] || PG_SITE.rocky;
  var w = (day && typeof day.windSpeed === 'number') ? day.windSpeed : 0;
  var g = (day && typeof day.gust === 'number') ? day.gust : null;
  var t = (day && typeof day.temp === 'number') ? day.temp : 10;
  var r = (day && typeof day.rain === 'number') ? day.rain : 0;
  var gDelta = (g != null && g > w) ? (g - w) : 0;

  // 1. Wind aerodynamics — live wind + gusts, reduced by scenario lee.
  var windScore = 100;
  if (w <= 8) windScore = 96;
  else if (w <= 15) windScore = 86;
  else if (w <= 25) windScore = 68;
  else if (w <= 35) windScore = 44;
  else windScore = 26;
  windScore = _pgClamp(Math.round(windScore - gDelta * 0.9 - (100 - site.shelterLee) * 0.1), 15, 99);

  // 2. Natural shelter buffer — scenario lee + wind relief.
  var shelterScore = _pgClamp(Math.round(site.shelterLee + (w <= 8 ? 14 : 0) + (g != null && g > 30 ? -12 : 0)), 15, 99);

  // 3. Ground anchoring — scenario stake-hold, softened by heavy rain.
  var groundScore = _pgClamp(Math.round(site.stakeHold + (r > 60 ? -14 : r > 30 ? -7 : 0)), 15, 99);

  // 4. Drainage & flood safety — scenario drainage, stressed by rain.
  var drainageScore = _pgClamp(Math.round(site.drainage + (r > 40 ? -14 : r > 20 ? -7 : 0)), 10, 99);

  // 5. Condensation management — damp/cool nights condense; wind dries.
  var condScore = 88;
  if (t < 8 && r > 10) condScore -= 30;
  else if (t < 14 && r > 20) condScore -= 18;
  if (t > 22 && r < 10) condScore += 6;
  if (g != null && g > 25) condScore += 8;
  condScore = _pgClamp(Math.round(condScore), 15, 99);

  // 6. LNT & hazard clearance — scenario buffers.
  var lntScore = _pgClamp(Math.round(site.lnt), 15, 99);

  // ── The chosen SHELTER, as its own factor ────────────────────────
  // The six factors above are the SITE and the WEATHER; this one is the TENT.
  // It is a separate bar rather than a deduction from the other six so the
  // breakdown says WHY in one glance, and so it can drag the average as hard
  // as it deserves. The site-lee `shelter` factor stays untouched: "Natural
  // Shelter Buffer" is TERRAIN lee, and merging the two would make one bar
  // mean both a hillside and a bivy sack.
  var shelter = _pgShelterRisk(day, shelterKey);

  var factors = {
    wind: windScore, shelter: shelterScore, ground: groundScore,
    drainage: drainageScore, condensation: condScore, lnt: lntScore,
    shelterFit: shelter.score
  };
  var sum = 0;
  var count = 0;
  for (var fk in factors) { sum += factors[fk]; count++; }
  // The average of SEVEN, so the score and the bars are still one number —
  // the contract the panel already documents and its test pins.
  return { factors: factors, avg: Math.round(sum / count), shelter: shelter };
}

function _pgDerivedAnalysis(day, surfaceKey) {
  var w = (day && typeof day.windSpeed === 'number') ? day.windSpeed : 0;
  var g = (day && typeof day.gust === 'number') ? day.gust : null;
  var t = (day && typeof day.temp === 'number') ? day.temp : 10;
  var r = (day && typeof day.rain === 'number') ? day.rain : 0;
  var m = (day && typeof day.moonIllum === 'number') ? day.moonIllum : null;
  var gDelta = (g != null && g > w) ? (g - w) : 0;
  var fm = _pgFactorMetrics(day, surfaceKey, _activeShelter);

  // ── Derived tactical advice (risk-ordered, honest conditions copy) ──
  var advice = [];
  function pushAdvice(sev, item) { advice.push({ sev: sev, item: item }); }
  // The SHELTER mismatch is stated FIRST and at the top severity, because a
  // score that dropped for a reason nobody can see is a score nobody trusts —
  // and because it is the one hazard the site and the forecast cannot fix.
  // The copy names the binding hazard and the shelter, never a bare "risky".
  // Bands are calibrated to the CAPABILITY SPREAD, not to round numbers: a
  // 1P tent cannot exceed a 45-point gap even in the worst forecast, so
  // "marginal" at 40 means "this tent is at its limit tonight", while a bivy
  // in snow (97) or a tarp under snow load (80) clears the 55 bar decisively.
  var sr = fm.shelter;
  if (sr && sr.worst >= 55) {
    if (sr.driver === 'precip') {
      pushAdvice(3, {
        ico: '❄️',
        title: _pgT('widget.pitch.adv.shelterPrecip.title', 'This shelter cannot take tonight\u2019s precipitation'),
        desc: _pgT('widget.pitch.adv.shelterPrecip.desc', 'A {shelter} has no fly or floor to keep {what} off you. Switch to a tent, or expect to be wet and cold by morning.', { shelter: sr.name.toLowerCase(), what: sr.sev.snowing ? _pgT('widget.pitch.adv.shelterPrecip.snow', 'snow load and meltwater') : _pgT('widget.pitch.adv.shelterPrecip.rain', 'rain') }),
        type: 'rose'
      });
    } else if (sr.driver === 'cold') {
      pushAdvice(3, {
        ico: '🧊',
        title: _pgT('widget.pitch.adv.shelterCold.title', 'Too cold for this shelter tonight'),
        desc: _pgT('widget.pitch.adv.shelterCold.desc', 'Down to {t} with a {shelter} \u2014 not enough enclosure to hold warmth. Move to a tent or make it a low, short night.', { t: t, shelter: sr.name.toLowerCase() }),
        type: 'rose'
      });
    } else {
      pushAdvice(3, {
        ico: '🌬️',
        title: _pgT('widget.pitch.adv.shelterWind.title', 'This shelter will not stand up to tonight\u2019s wind'),
        desc: _pgT('widget.pitch.adv.shelterWind.desc', '{gusts} km/h gusts against a {shelter} \u2014 it will deform or collapse. A tent is the safe call tonight.', { gusts: sr.sev.drive, shelter: sr.name.toLowerCase() }),
        type: 'rose'
      });
    }
  } else if (sr && sr.worst >= 40) {
    pushAdvice(2, {
      ico: '⚠️',
      title: _pgT('widget.pitch.adv.shelterMarginal.title', 'Shelter is marginal for tonight'),
      desc: _pgT('widget.pitch.adv.shelterMarginal.desc', 'A {shelter} is workable here, but it is carrying the night \u2014 confirm the pitch and keep a warm layer within reach.', { shelter: sr.name.toLowerCase() }),
      type: 'amber'
    });
  }
  if (w >= 25) {
    pushAdvice(3, { ico: '🌬️', title: _pgT('widget.pitch.adv.windHigh.title', 'High wind'), desc: _pgT('widget.pitch.adv.windHigh.desc', 'Use the storm pitch — lowest taper into the wind, fly flush, all guylines tensioned.'), type: 'rose' });
  } else if (w >= 15) {
    pushAdvice(2, { ico: '💨', title: _pgT('widget.pitch.adv.windMod.title', 'Breezy evening'), desc: _pgT('widget.pitch.adv.windMod.desc', 'Orient the taper into the wind and lock the windward vestibule.'), type: 'amber' });
  }
  if (gDelta >= 15) {
    pushAdvice(2, { ico: '⚡', title: _pgT('widget.pitch.adv.gust.title', 'Gust risk'), desc: _pgT('widget.pitch.adv.gust.desc', 'Gusts run well above the steady wind — weight guylines and drop pole height.'), type: 'amber' });
  }
  if (t <= 0) {
    pushAdvice(3, { ico: '🧊', title: _pgT('widget.pitch.adv.freeze.title', 'Freezing night'), desc: _pgT('widget.pitch.adv.freeze.desc', 'Below-zero campout — keep the apex vent open but seal the bathtub floor against drafts.'), type: 'rose' });
  } else if (t <= 4 && w >= 15) {
    pushAdvice(2, { ico: '🥶', title: _pgT('widget.pitch.adv.chill.title', 'Cold wind-chill'), desc: _pgT('widget.pitch.adv.chill.desc', 'Cold plus wind — pitch in the lee of the chosen surface and face the door away from the breeze.'), type: 'amber' });
  }
  if (r >= 40) {
    pushAdvice(2, { ico: '🌧️', title: _pgT('widget.pitch.adv.rain.title', 'Rain soak'), desc: _pgT('widget.pitch.adv.rain.desc', 'Heavy rain forecast — bathtub floor staked taut, vestibule sealed, drip line clear.'), type: 'amber' });
  } else if (r >= 15 && t < 10) {
    pushAdvice(1, { ico: '💧', title: _pgT('widget.pitch.adv.damp.title', 'Cold and damp'), desc: _pgT('widget.pitch.adv.damp.desc', 'Cool with showers — keep the vestibule flaps cracked for airflow.'), type: 'blue' });
  }
  if (m != null && m >= 85) {
    pushAdvice(1, { ico: '🌕', title: _pgT('widget.pitch.adv.moon.title', 'Bright moon'), desc: _pgT('widget.pitch.adv.moon.desc', 'Nearly full moon overnight — pack a sleep mask.'), type: 'blue' });
  }
  if (!advice.length && w <= 8 && r < 15) {
    pushAdvice(0, { ico: '✨', title: _pgT('widget.pitch.adv.calm.title', 'Calm night'), desc: _pgT('widget.pitch.adv.calm.desc', 'Settled conditions — a standard pitch with full headroom is fine.'), type: 'green' });
  }
  advice.sort(function (a, b) { return b.sev - a.sev; });
  advice = advice.slice(0, 4).map(function (a) { return a.item; });

  return {
    factors: fm.factors,
    advice: advice
  };
}

// ── Derived bug-pressure model (habitat × live conditions) ────────
function _pgBugPressure(day, surfaceKey) {
  var site = PG_SITE[surfaceKey] || PG_SITE.rocky;
  var habitat = site.bugHabitat; // 0 low · 1 moderate · 2 high
  var w = (day && typeof day.windSpeed === 'number') ? day.windSpeed : 0;
  var t = (day && typeof day.temp === 'number') ? day.temp : 10;
  var r = (day && typeof day.rain === 'number') ? day.rain : 0;
  var tier = habitat;
  if (t < 5) tier -= 1;              // cold suppresses mosquitoes
  if (w > 30) tier -= 1;             // wind keeps them grounded
  if (tier >= 1 && r > 35) tier += 1; // standing pools after rain
  if (tier >= 1 && t >= 16 && r >= 15 && r <= 35) tier += 1; // warm + damp
  tier = _pgClamp(tier, 0, 2);
  if (tier === 0) return { label: _pgT('widget.pitch.bug.none', 'None'), sub: _pgT('widget.pitch.bug.noneSub', 'Cold or windy — little mosquito pressure'), color: '#10b981' };
  if (tier === 1) return { label: _pgT('widget.pitch.bug.low', 'Low'), sub: _pgT('widget.pitch.bug.lowSub', 'Mild pressure — repellent at dusk'), color: '#10b981' };
  return { label: _pgT('widget.pitch.bug.high', 'High'), sub: _pgT('widget.pitch.bug.highSub', 'Warm and damp — repellent mandatory at dusk'), color: '#f87171' };
}

// Tick-season gate for the bug card — mirrors the trip Insights and the
// canonical season scorer (Mar(2)–Oct(9) by the TRIP start month, active
// when the camp temp is unknown or > 4°C). Sharing the rule means the card
// can never claim "no insects" while the trip insight warns that tick
// season is active (user report: card said Ninguna, insight said ticks).
function _pgTickSeasonActive(days, day) {
  var month = -1;
  var iso = (days && days._tripStartIso) || null;
  if (iso) { try { month = new Date(iso).getMonth(); } catch (_) { month = -1; } }
  if (month < 0) { try { month = new Date().getMonth(); } catch (_) { month = -1; } }
  if (month < 2 || month > 9) return false;
  var t = (day && typeof day.temp === 'number') ? day.temp : null;
  return t == null || t > 4;
}

// HTML sub-line appended under the mosquito row when tick season is on.
// Reuses the trip insight's own copy so both surfaces always agree.
function _pgTickLine(days, day) {
  if (!_pgTickSeasonActive(days, day)) return '';
  var title = _pgT('widget.insights.adv.tickSeason', 'Tick season is active');
  var sub = _pgT('widget.insights.adv.tickSeasonSub', 'Perform regular body checks. Treat clothing with Permethrin if passing through brush or tall grass.');
  return '<div class="pg-env-sub pg-env-sub--tick"><span aria-hidden="true">' + _PG_BUG_SVG + '</span> ' + _pgEsc(title + '. ' + sub) + '</div>';
}

// ── Time presets / camp-hour helpers (real sun) ───────────────────
function _pgRoundHalf(h) {
  return Math.max(0, Math.min(24, Math.round(h * 2) / 2));
}

// Camp hour = 30 min after the site's real sunset (fallback 20:00).
function _pgCampHour(day) {
  if (day && day.sunsetMin != null) return _pgRoundHalf(day.sunsetMin / 60 + 0.5);
  return 20.0;
}

// Per-day time presets derived from the actual sunrise/sunset.
// Returns [{ hour, ico, key, fallback }].
function _pgPresetSpecs(day) {
  var rise = (day && day.sunriseMin != null) ? day.sunriseMin / 60 : 6.5;
  var set = (day && day.sunsetMin != null) ? day.sunsetMin / 60 : 19.75;
  var night = Math.min(23.5, set + 4);
  var golden = Math.max(1, set - 2.5);
  return [
    { hour: _pgRoundHalf(rise), ico: 'svgSunrise', key: 'widget.pitch.time.dawn', fallback: 'Dawn' },
    { hour: _pgRoundHalf(golden), ico: 'svgSunset', key: 'widget.pitch.time.golden', fallback: 'Golden' },
    { hour: _pgRoundHalf(set + 0.5), ico: 'svgCamp', key: 'widget.pitch.time.camp', fallback: 'Camp' },
    { hour: _pgRoundHalf(Math.max(night, set + 1.5)), ico: 'svgMoon', key: 'widget.pitch.time.night', fallback: 'Night' }
  ];
}

// ── Itinerary HUD helpers ─────────────────────────────────────────
function _pgSunRangeLabel(day) {
  if (!day || day.sunriseMin == null || day.sunsetMin == null) return null;
  return _pgClock(day.sunriseMin) + ' – ' + _pgClock(day.sunsetMin);
}

// Minute-of-day → "HH:MM" clock string (— when unknown).
function _pgClock(min) {
  if (min == null) return '—';
  var h = Math.floor(min / 60);
  var mm = Math.round(min % 60);
  if (mm === 60) { h += 1; mm = 0; }
  return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

// Overnight low for an itinerary day: the coldest forecast hour from this
// day's sunset through the NEXT day's sunrise (the night you sleep in the
// tent). Scans the two neighboring days' hourly rows — evening rows of
// the current day plus pre-dawn rows of the next day up to its real
// sunrise — mirroring how the dawn outlook is picked. Returns null when
// the payload has no usable hourly coverage for the window (honest — no
// fabricated low).
//
// Both days are passed in (the caller owns the window + lookahead rule), so
// the low and the dawn outlook can never describe different nights.
function _pgOvernightLow(wd, nextW, day) {
  if (!wd || !Array.isArray(wd.hourly) || !wd.hourly.length) return null;
  if (day == null || day.sunsetMin == null) return null;
  var nextSun = nextW ? _pgSunWindow(nextW) : null;
  if (!nextSun || nextSun.riseMin == null) return null;

  var bestTemp = null;
  var bestMin = null;
  // Which calendar day the winning row came from: the window spans this
  // day's sunset through the NEXT day's sunrise, so the coldest hour can sit
  // on either side of midnight. The row is stamped here rather than guessed
  // from the clock, because a clock alone cannot tell 04:00 tomorrow from
  // 04:00 tonight (user report: the low read "08:00" with no indication of
  // which day it belonged to).
  var bestOnNextDay = false;
  function considerRow(row, onNextDay) {
    if (!row || typeof row.dt !== 'number') return;
    var slot = (row.slot) ? row.slot : row;
    if (!slot || typeof slot.temp !== 'number') return;
    var minute = _pgMinutesOfDay(new Date(row.dt * 1000));
    if (bestTemp == null || slot.temp < bestTemp) {
      bestTemp = slot.temp;
      bestMin = minute;
      bestOnNextDay = !!onNextDay;
    }
  }

  // This day's evening rows from sunset to midnight.
  for (var a = 0; a < wd.hourly.length; a++) {
    var hs = wd.hourly[a];
    if (hs && typeof hs.dt === 'number' &&
        _pgMinutesOfDay(new Date(hs.dt * 1000)) >= day.sunsetMin) {
      considerRow(hs, false);
    }
  }
  // The next day's pre-dawn rows up to its sunrise.
  if (nextW && Array.isArray(nextW.hourly)) {
    for (var b = 0; b < nextW.hourly.length; b++) {
      var hs2 = nextW.hourly[b];
      if (hs2 && typeof hs2.dt === 'number' &&
          _pgMinutesOfDay(new Date(hs2.dt * 1000)) <= nextSun.riseMin) {
        considerRow(hs2, true);
      }
    }
  }
  if (bestTemp == null) return null;
  return { temp: Math.round(bestTemp), atMin: bestMin, onNextDay: bestOnNextDay };
}

// One graded metric pill (tinted stroke SVG icon + graded value).
function _pgMetricChip(ico, label, value, kind, metric) {
  var color = _pgWeatherColor(kind, metric);
  var grade = _pgWeatherGradeClass(kind, metric);
  var icoHtml = (ico && String(ico).indexOf('<svg') !== -1)
    ? '<span class="pg-chip-ico" aria-hidden="true">' + ico + '</span>'
    : (ico ? '<span aria-hidden="true">' + _pgEsc(ico) + '</span>' : '');
  return '<span class="pg-night-chip pg-night-chip--' + kind + (grade ? ' ' + grade : '') + '"'
    + (color ? ' style="--gx:' + color + ';"' : '') + '>'
    + icoHtml + ' ' + label + ' <span class="pg-night-val">' + value + '</span></span>';
}

// Night/camp or lift/departure block for a timeline day card.
function _pgNightHtml(d) {
  var windW = _pgEsc(_pgT('widget.pitch.night.wind', 'Wind'));
  var gustW = _pgEsc(_pgT('widget.pitch.night.gusts', 'Gusts'));
  var tempW = _pgEsc(_pgT('widget.pitch.night.temp', 'Temp'));
  var rainW = _pgEsc(_pgT('widget.pitch.night.rain', 'Rain'));
  var icoCamp = _pgIcon('svgCamp', '');
  var icoWind = _pgIcon('svgWind', '');
  var icoTemp = _pgIcon('svgThermometer', '');
  var icoRain = _pgIcon('svgCloudRain', '');
  var icoMoon = _pgIcon('svgMoon', '');

  if (d && d.isCamp === false) {
    var dep = d.departTime || _pgT('widget.pitch.departureStart.planned', 'Planned start');
    var liftRow = '<div class="pg-night pg-night-lift">' +
      '<div class="pg-night-row">' +
        '<span class="pg-night-tag pg-night-tag--primary pg-night-tag--lift">' + _pgIconSpan('svgBox', '') + ' ' + _pgEsc(_pgT('widget.pitch.lift.title', 'Lift camp and depart')) + '</span>' +
        '<span class="pg-night-chip pg-night-chip--depart">' + _pgIconSpan('svgClock', '') + ' ' + _pgEsc(_pgT('widget.pitch.departureStart', 'Recommended departure')) + ' <span class="pg-night-val">' + _pgEsc(dep) + '</span></span>' +
      '</div>' +
      '<div class="pg-night-row">' +
        _pgMetricChip(icoWind, windW, d.windSpeed + ' km/h' + (d.windDir ? ' ' + _pgEsc(d.windDir) : ''), 'wind', d.windSpeed) +
        (d.gust != null ? _pgMetricChip(icoWind, gustW, d.gust + ' km/h', 'wind', d.gust) : '') +
        _pgMetricChip(icoTemp, tempW, d.temp + '°C', 'temp', d.temp) +
        _pgMetricChip(icoRain, rainW, d.rain + '%', 'rain', d.rain) +
      '</div>' +
    '</div>';
    return liftRow;
  }

  var campTag = (d.campMin != null)
    ? _pgT('widget.pitch.night.campAt', 'Camp {t}', { t: _pgClock(d.campMin) })
    : _pgT('widget.pitch.night.daySum', 'Day summary');

  var row = '<div class="pg-night">' +
    '<div class="pg-night-row">' +
      '<span class="pg-night-tag pg-night-tag--primary">' + _pgIconSpan('svgCamp', '') + ' ' + _pgEsc(campTag) + '</span>' +
      _pgMetricChip(icoWind, windW, d.windSpeed + ' km/h' + (d.windDir ? ' ' + _pgEsc(d.windDir) : ''), 'wind', d.windSpeed) +
      (d.gust != null ? _pgMetricChip(icoWind, gustW, d.gust + ' km/h', 'wind', d.gust) : '') +
      _pgMetricChip(icoTemp, tempW, d.temp + '°C', 'temp', d.temp) +
      _pgMetricChip(icoRain, rainW, d.rain + '%', 'rain', d.rain) +
    '</div>';

  // ── The same FIELDS on every day card (user report: "if multiple days, we
  // need to display the same fields. currently we show more info in the day 1
  // than in day 2"). Each of the three rows always renders; a value the payload
  // does not cover says so in place, rather than deleting the row and leaving
  // two cards that cannot be compared. Nothing is ever invented: a missing
  // reading is a placeholder, never a zero.
  //
  // The rows read TOP DOWN AS A NIGHT: moon (this day) → overnight low →
  // dawn (the next morning). The moon row used to sit BELOW the low, which
  // wedged the one reading that is unambiguously this day's between the camp
  // hour and the reading it is not (user request).
  //
  // Both night readings now name the DAY they belong to, not just the clock.
  // The overnight window spans this day's sunset through the NEXT day's
  // sunrise — so a bare "08:00" could be tonight or tomorrow morning — and
  // the dawn row is by construction tomorrow. On a multi-day ribbon the same
  // clock then appears on several cards (user report). The date comes from the
  // SAME trip-start derivation as the card's own `dateLabel`, never from the
  // provider, and `lowOnNextDay` is STAMPED by the scan that picked the row —
  // the clock alone cannot tell 04:00 tomorrow from 04:00 tonight.
  // Which NIGHT a reading belongs to, in two grades, so the row is never left
  // answering only "what time?":
  //   1. the calendar date (trip-start derived, or the provider's own day
  //      label — the same string the card header prints);
  //   2. the plain night it is, "Tonight" / "Tomorrow", when no date is
  //      derivable at all. Grade 2 always answers, so the date-less label
  //      this row used to fall back to is gone: the user saw "Overnight low
  //      08:00" with no way to tell which night the 08:00 belonged to.
  var _pgTonight = function () { return _pgT('widget.pitch.night.tonight', 'Tonight'); };
  var _pgTomorrow = function () { return _pgT('widget.pitch.night.tomorrow', 'Tomorrow'); };
  var _pgDayOf = function (label) {
    return (label && label !== '—') ? label : null;
  };
  // The low is stamped with WHICH side of midnight it fell on by the scan that
  // picked it, so this is not a guess from the clock: a row whose coldest hour
  // fell after midnight belongs to tomorrow, whatever the clock says.
  var lowDayLabel = _pgDayOf(d.lowOnNextDay ? d.nextDateLabel : d.dateLabel)
    || (d.lowOnNextDay ? _pgTomorrow() : _pgTonight());
  var lowTag = _pgT('widget.pitch.night.lowTagOn', 'Overnight low · {d}', { d: lowDayLabel });

  row += '<div class="pg-night-row">' +
    '<span class="pg-night-chip pg-night-chip--moon">' + _pgIconSpan('svgMoon', '') + ' ' +
      (d.moon
        ? _pgEsc(_pgT('widget.pitch.night.moonLabel', 'Moon · {m}', { m: d.moon }))
        : _pgEsc(_pgT('widget.pitch.env.moonNone', 'No lunar data — phase is not shown'))) +
    '</span>' +
  '</div>';

  row += '<div class="pg-night-row">' +
    '<span class="pg-night-tag">' + _pgIconSpan('svgSnowflake', _pgIcon('svgThermometer','')) + ' ' + _pgEsc(lowTag) + '</span>' +
    ((d.lowTemp != null && d.lowAtMin != null)
      ? '<span class="pg-night-chip pg-night-chip--low pg-night-chip--temp"'
        + (_pgWeatherColor('temp', d.lowTemp) ? ' style="--gx:' + _pgWeatherColor('temp', d.lowTemp) + ';"' : '') + '>'
        + _pgIconSpan('svgThermometer','') + ' <span class="pg-night-val">' + d.lowTemp + '°C · ' + _pgClock(d.lowAtMin) + '</span></span>'
      : '<span class="pg-night-chip pg-night-chip--none">' + _pgEsc(_pgT('widget.pitch.night.noData', 'No hourly forecast')) + '</span>') +
  '</div>';

  // The dawn row is the NEXT morning and now says which one, so a dawn on
  // Day 1 cannot be read as the same clock on Day 2. With no trip dates at
  // all it still reads "next morning" — the fact the row is reporting —
  // rather than a bare clock.
  var dawnDayLabel = _pgDayOf(d.nextDateLabel);
  var dawnTag = d.amMin != null
    // With a real date the row can name the calendar day outright. With only
    // the word, "Next day · Tomorrow" reads as a stutter, so the word variant
    // carries the day word alone: "Tomorrow · Dawn 06:00".
    ? (dawnDayLabel
        ? _pgT('widget.pitch.night.morningOn', 'Next day · {d} · Dawn {t}', { d: dawnDayLabel, t: _pgClock(d.amMin) })
        : _pgT('widget.pitch.night.morningWord', '{d} · Dawn {t}', { d: _pgTomorrow(), t: _pgClock(d.amMin) }))
    : _pgT('widget.pitch.night.morningNext', 'Next morning');
  row += '<div class="pg-night-row">' +
    '<span class="pg-night-tag">' + _pgIconSpan('svgSunrise','') + ' ' + _pgEsc(dawnTag) + '</span>' +
    ((d.amWind != null && d.amTemp != null)
      ? _pgMetricChip(_pgIcon('svgWind',''), windW, d.amWind + ' km/h' + (d.amWindDir ? ' ' + _pgEsc(d.amWindDir) : ''), 'wind', d.amWind) +
        _pgMetricChip(_pgIcon('svgThermometer',''), tempW, d.amTemp + '°C', 'temp', d.amTemp) +
        _pgMetricChip(_pgIcon('svgCloudRain',''), rainW, (d.amRain != null ? d.amRain : 0) + '%', 'rain', d.amRain != null ? d.amRain : 0)
      : '<span class="pg-night-chip pg-night-chip--none">' +
        _pgEsc(d.nextDayExists
          ? _pgT('widget.pitch.night.noData', 'No hourly forecast')
          : _pgT('widget.pitch.night.tripEnds', 'Trip ends — no later morning')) + '</span>') +
  '</div>';

  return row + '</div>';
}

function _pgSideDrawerApi() {
  return (typeof window !== 'undefined' && window.SideDrawer) ? window.SideDrawer : null;
}

function _pgTimelineLayoutClass() {
  var sd = _pgSideDrawerApi();
  if (sd && typeof sd.layoutClass === 'function') {
    return sd.layoutClass({ right: true, open: true, collapsed: _pgTimelineCollapsed });
  }
  return 'td-side-drawer-layout td-side-drawer-layout--right ' + (_pgTimelineCollapsed
    ? 'td-side-drawer-layout--collapsed'
    : 'td-side-drawer-layout--open');
}

function _pgTimelineDrawerClass() {
  var sd = _pgSideDrawerApi();
  if (sd && typeof sd.drawerClass === 'function') {
    return sd.drawerClass({ collapsed: _pgTimelineCollapsed });
  }
  return 'td-side-drawer' + (_pgTimelineCollapsed ? ' td-side-drawer--collapsed' : '');
}

// `dayRows` is the caller's already-computed itinerary (mount passes its own
// read so a mount never queries the weather service twice); a direct call
// (`getContent()`) reads fresh.
function _pgBuildHtml(dayRows) {
  var days = dayRows || _pgGetItineraryDays();
  var hasLive = !!days.hasLive;
  if (!hasLive || !days.length) {
    return '<div class="pg-panel-wrap pg-no-data" role="status" aria-live="polite">' +
      '<div class="pg-empty-title">' + _pgEsc(_pgT('widget.pitch.noData.title', 'Live pitch conditions unavailable')) + '</div>' +
      '<div class="pg-empty-body">' + _pgEsc(_pgT('widget.pitch.noData.body', 'Connect live weather data to evaluate wind, rain, and temperature at camp.')) + '</div>' +
    '</div>';
  }
  var cur = days[_activeDayIndex] || days[0];

  // Derived analysis — quality factors + tactical advice estimated from the
  // live forecast × chosen scenario (never canned per-day flavor).
  var analysis = _pgDerivedAnalysis(cur, _activeSurface);
  cur.advice = analysis.advice;
  cur.factors = analysis.factors;
  var bug = _pgBugPressure(cur, _activeSurface);
  var tickLineHtml = _pgTickLine(days, cur);
  var aero = _pgAeroStatus(_activeRotation, cur.optimalHeading);

  var tentAnchor = _pgTentAnchor();
  var surface = SURFACE_SCENARIOS[_activeSurface] || SURFACE_SCENARIOS.rocky;

  // Timeline ribbon — the trip's location stated ONCE, then one card per trip
  // day carrying the SAME field set (day + date, score, camp-hour wind /
  // gusts / temp / rain, overnight low, moon, next-morning outlook). Repeating
  // the location on every card said nothing the ribbon head does not.
  var timelineHtml = '';
  for (var di = 0; di < days.length; di++) {
    var d = days[di];
    var activeClass = di === _activeDayIndex ? ' active' : '';
    timelineHtml += '' +
      // ONE score colour for the whole card: the rail, the chip's text and the
      // chip's tint all read --gs. The pill used to hardcode an emerald
      // background while the text took the graded colour, so a 58/100 card
      // rendered red type on a green pill.
      '<button type="button" class="pg-day-card' + activeClass + '" data-pg-day="' + di + '" aria-pressed="' + (di === _activeDayIndex ? 'true' : 'false') + '" style="--gs:' + _pgScoreColor(d.score) + ';">' +
        '<div class="pg-day-head">' +
          '<span class="pg-day-label">' + _pgEsc(d.label) + ' <span class="pg-day-date">' + _pgEsc(d.dateLabel) + '</span></span>' +
          '<span class="pg-day-score">' + d.score + '/100</span>' +
        '</div>' +
        _pgNightHtml(d) +
      '</button>';
  }
  var activeIsLift = !!(cur && cur.isCamp === false);
  var checklistLabel = activeIsLift ? _pgT('widget.pitch.liftChecklist', 'Break Camp Checklist') : _pgT('widget.pitch.campChecklist', 'Camp Checklist');
  var checklistIcon = activeIsLift ? _pgIcon('svgBox','') : _pgIcon('svgCheck','');
  var campChecklistBtn = '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn pg-camp-checklist-btn" data-pg-camp-checklist data-cc-day="' + _activeDayIndex + '">' +
    '<span class="pg-ui-ico" aria-hidden="true">' + checklistIcon + '</span> ' +
    _pgEsc(checklistLabel) +
  '</button>';
  var timelineToggleLabel = _pgT('widget.pitch.timeline.toggle', 'Show or hide trip days');
  var timelineDrawerLabel = _pgT('widget.pitch.timeline.title', 'Trip timeline');
  var timelineToggle = '<button type="button" class="pg-timeline-toggle td-side-drawer__toggle"' +
    ' data-pg-timeline-toggle data-td-side-drawer="' + (_pgTimelineCollapsed ? 'expand' : 'collapse') + '"' +
    ' aria-expanded="' + (_pgTimelineCollapsed ? 'false' : 'true') + '"' +
    ' aria-controls="pgTimelineBody"' +
    ' aria-label="' + _pgEsc(timelineToggleLabel) + '" title="' + _pgEsc(timelineToggleLabel) + '"></button>';
  var ribbonHead = '<div class="td-side-drawer__top pg-ribbon-head">' +
    '<div class="td-side-drawer__title-wrap">' +
      '<span class="td-side-drawer__title pg-ribbon-loc">' +
        (days._location ? _pgIconSpan('svgPin','') + ' <span class="pg-ribbon-loc-text">' + _pgEsc(days._location) + '</span>' : '') +
      '</span>' +
    '</div>' +
    '<div class="td-side-drawer__actions">' + timelineToggle + '</div>' +
  '</div>';
  var timelineDrawer = '<aside class="' + _pgTimelineDrawerClass() + ' pg-timeline-drawer" id="pgTimelineDrawer" aria-label="' + _pgEsc(timelineDrawerLabel) + '">' +
    ribbonHead +
    '<div class="td-side-drawer__body pg-timeline-body" id="pgTimelineBody"' + (_pgTimelineCollapsed ? ' hidden' : '') + '>' +
      '<div class="pg-timeline-actions">' + campChecklistBtn + '</div>' +
      '<div class="pg-timeline-ribbon">' + timelineHtml + '</div>' +
    '</div>' +
  '</aside>';

  // Tactical advice (day advice + localized surface advice)
  var surfAdvice = (surface.advice || []).map(function (it, idx) {
    var tn = idx === 0 ? 'tip1' : 'tip2';
    return {
      ico: it.ico,
      type: it.type,
      title: _pgSurfT(_activeSurface, tn, it.title),
      desc: _pgSurfT(_activeSurface, tn + 'd', it.desc)
    };
  });
  var adviceItems = (cur.advice || []).concat(surfAdvice);
  function _pgAdviceTint(a) {
    var type = String((a && a.type) || '').toLowerCase();
    var t = String((a && a.title) || '').toLowerCase();
    var d = String((a && a.desc) || '').toLowerCase();
    var text = t + ' ' + d;
    if (/shelter|bivy|tarp|tent|mismatch|inadequate|marginal|risky/.test(text)) return { fg: '#f87171', bg: 'rgba(248,113,113,0.12)', bd: 'rgba(248,113,113,0.26)' };
    if (/wind|gust|breez|storm|aero|crosswind/.test(text)) return { fg: '#38bdf8', bg: 'rgba(56,189,248,0.12)', bd: 'rgba(56,189,248,0.26)' };
    if (/rain|wet|damp|soak|drip|shower|precip|snow load|flood|drain/.test(text)) return { fg: '#60a5fa', bg: 'rgba(96,165,250,0.12)', bd: 'rgba(96,165,250,0.26)' };
    if (/freez|cold|chill|snow|ice|frost|winter/.test(text)) return { fg: '#67e8f9', bg: 'rgba(103,232,249,0.12)', bd: 'rgba(103,232,249,0.26)' };
    if (/heat|hot|warm|sun|uv/.test(text)) return { fg: '#fb923c', bg: 'rgba(251,146,60,0.12)', bd: 'rgba(251,146,60,0.26)' };
    if (/moon|dark|night|stargaz|sleep mask/.test(text)) return { fg: '#a78bfa', bg: 'rgba(167,139,250,0.12)', bd: 'rgba(167,139,250,0.26)' };
    if (/terrain|stake|anchor|ground|rock|grass|river|shale|dirt|lnt|buffer|drainage|condens/.test(text)) return { fg: '#34d399', bg: 'rgba(52,211,153,0.12)', bd: 'rgba(52,211,153,0.26)' };
    if (/calm|clear|settled|excellent|good/.test(text) || type === 'green') return { fg: '#34d399', bg: 'rgba(52,211,153,0.12)', bd: 'rgba(52,211,153,0.26)' };
    if (type === 'rose') return { fg: '#f87171', bg: 'rgba(248,113,113,0.12)', bd: 'rgba(248,113,113,0.26)' };
    if (type === 'amber') return { fg: '#f59e0b', bg: 'rgba(245,158,11,0.12)', bd: 'rgba(245,158,11,0.26)' };
    if (type === 'blue') return { fg: '#60a5fa', bg: 'rgba(96,165,250,0.12)', bd: 'rgba(96,165,250,0.26)' };
    return { fg: '#06b6d4', bg: 'rgba(6,182,212,0.12)', bd: 'rgba(6,182,212,0.26)' };
  }

  var adviceHtml = '';
  for (var ai = 0; ai < adviceItems.length; ai++) {
    var a = adviceItems[ai];
    var atint = _pgAdviceTint(a);
    adviceHtml += '' +
      '<div class="pg-advice-item" style="border-left:3px solid ' + atint.fg + ';background:' + atint.bg + ';border-color:' + atint.bd + ';">' +
        '<span class="pg-advice-ico pg-adv-' + _pgEsc(a.type || 'blue') + '" aria-hidden="true" style="color:' + atint.fg + ';">' + _pgAdviceIco(a.ico) + '</span>' +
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
    { key: 'lnt', name: _pgT('widget.pitch.factor.lnt', 'LNT & Hazard Clearance') },
    // The seventh bar: is the chosen SHELTER equal to tonight. Kept separate
    // from "Natural Shelter Buffer" (terrain lee) so neither bar has to mean
    // two things.
    { key: 'shelterFit', name: _pgT('widget.pitch.factor.shelterFit', 'Shelter Adequacy') }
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

  // Env badges: terrain/water describe the chosen surface SCENARIO; moon
  // and bugs are derived — moon from the real lunar phase when available,
  // bugs from habitat × the live night conditions.
  var moonSub = !cur.moon
    ? _pgT('widget.pitch.env.moonNone', 'No lunar data — phase is not shown')
    : (cur.moonIllum >= 85
      ? _pgT('widget.pitch.env.moonBright', 'Very bright — sleep mask recommended')
      : (cur.moonIllum >= 40
        ? _pgT('widget.pitch.env.moonSub', 'Good camp light · Sleep mask ok')
        : _pgT('widget.pitch.env.moonDark', 'Dark night — headlamp handy')));
  var surfKey = _activeSurface;
  var envTintTerrain = { fg: '#34d399', bg: 'rgba(52,211,153,0.10)', bd: 'rgba(52,211,153,0.24)' };
  var envTintWater   = { fg: '#38bdf8', bg: 'rgba(56,189,248,0.10)', bd: 'rgba(56,189,248,0.24)' };
  var envTintMoon    = { fg: '#a78bfa', bg: 'rgba(167,139,250,0.10)', bd: 'rgba(167,139,250,0.24)' };
  var envTintBug     = { fg: (bug && bug.color) || '#f59e0b', bg: 'rgba(245,158,11,0.10)', bd: 'rgba(245,158,11,0.24)' };
  var envHtml = '' +
    '<div class="pg-env-card" style="border-left:3px solid ' + envTintTerrain.fg + ';background:' + envTintTerrain.bg + ';border-color:' + envTintTerrain.bd + ';"><div class="pg-env-label">' + _pgT('widget.pitch.env.terrain', 'Terrain & Surface') + '</div>' +
      '<div id="pgEnvTerrain" class="pg-env-val" style="color:' + envTintTerrain.fg + ';"><span>' + ((window.UL_ICONS || {}).svgMountain || '') + '</span> ' + _pgEsc(_pgSurfT(surfKey, 'terrain', surface.env.terrain)) + '</div>' +
      '<div id="pgEnvTerrainSub" class="pg-env-sub">' + _pgEsc(_pgSurfT(surfKey, 'terrainSub', surface.env.terrainSub)) + '</div></div>' +
    // Water PROXIMITY only (user request: "remove the water recommendation").
    // The card states where water is relative to the chosen scenario; the
    // carry/LNT guidance it used to append is gone — the panel does not
    // know this site's water, and a recommendation read as if it did.
    '<div class="pg-env-card" style="border-left:3px solid ' + envTintWater.fg + ';background:' + envTintWater.bg + ';border-color:' + envTintWater.bd + ';"><div class="pg-env-label">' + _pgT('widget.pitch.env.water', 'Water Proximity') + '</div>' +
      '<div id="pgEnvWater" class="pg-env-val" style="color:' + envTintWater.fg + ';">' + _pgIconSpan('svgDroplet','') + ' ' + _pgEsc(_pgSurfT(surfKey, 'water', surface.env.water)) + '</div></div>' +
    '<div class="pg-env-card" style="border-left:3px solid ' + envTintMoon.fg + ';background:' + envTintMoon.bg + ';border-color:' + envTintMoon.bd + ';"><div class="pg-env-label">' + _pgT('widget.pitch.env.moon', 'Overnight Moon') + '</div>' +
      '<div id="pgEnvMoon" class="pg-env-val" style="color:' + envTintMoon.fg + ';">' + _pgIconSpan('svgMoon','') + ' ' + _pgEsc(cur.moon || '—') + '</div>' +
      '<div class="pg-env-sub">' + moonSub + '</div></div>' +
    '<div class="pg-env-card" style="border-left:3px solid ' + envTintBug.fg + ';background:' + envTintBug.bg + ';border-color:' + envTintBug.bd + ';"><div class="pg-env-label">' + _pgT('widget.pitch.env.bugs', 'Bug Activity') + '</div>' +
      '<div id="pgEnvBugs" class="pg-env-val" style="color:' + envTintBug.fg + ';"><span aria-hidden="true">' + _PG_BUG_SVG + '</span> ' + _pgEsc(bug.label) + '</div>' +
      '<div id="pgEnvBugsSub" class="pg-env-sub">' + _pgEsc(bug.sub) + '</div>' + tickLineHtml + '</div>';

  // Live sync badge. The sample/demo variants that used to sit here were
  // unreachable: this builder returns the no-data state above whenever the
  // forecast is not live, so those branches could only produce markup that
  // nothing had a path to show.
  var syncBadge = '<div class="pg-live-badge pg-live-on"><span class="pg-pulse-dot"></span><span>' + _pgT('widget.pitch.live', 'LIVE WEATHER SYNC') + '</span></div>';

  // Location picker — only when the trip actually names more than one place
  // (start point + placed stops). The chosen location is the one the forecast
  // is fetched for, so the guide describes the place the user picked.
  var locChoices = days._locations || _pgTripLocations();
  var locationPicker = _pgLocationPickerHtml(locChoices);

  // Shelter picker — the user's OWN closet shelters first (badged), then the
  // four generic models. The selection is a SHELTER_KITS model id or
  // 'own:<closet shelter name>'; the default is the shelter this trip's gear
  // pack holds, else the first owned one, else the generic 1P mid tent.
  // Mount owns the fallback for a shelter that left the closet; the render
  // only reports the current selection (never mutates state).
  var ownedShelters = _pgOwnedShelters();
  var ownActive = _pgOwnedShelterByKey(_activeShelter);
  function shelterStatusLabel(isPacked) {
    return _pgT(isPacked ? 'widget.pitch.shelterPacked' : 'widget.pitch.shelterOwned',
      isPacked ? 'In pack' : 'Owned');
  }
  var shelterOpts = '';
  for (var oi = 0; oi < ownedShelters.length; oi++) {
    var os = ownedShelters[oi];
    shelterOpts += '<option value="' + _pgEsc(os.key) + '"' + (_activeShelter === os.key ? ' selected' : '') + '>' +
      _pgEsc(os.name) + ' · ' + _pgEsc(shelterStatusLabel(os.packed)) + '</option>';
  }
  // Two OPTGROUPs, so the native control draws the separation itself: the
  // user's own shelters above, the trip-ready models below (user request: "add
  // a horizontal separation between own and our shelters"). The own group is
  // emitted only when it has rows — an empty optgroup renders as a stray
  // header with nothing under it.
  var ownGroupLabel = _pgT('widget.pitch.shelterBadgeTitle', 'From your gear closet');
  if (shelterOpts) {
    shelterOpts = '<optgroup label="' + _pgEsc(ownGroupLabel) + '">' + shelterOpts + '</optgroup>';
  }
  shelterOpts += '<optgroup label="' +
    _pgEsc(_pgT('widget.pitch.shelterGroupModels', 'Trip-ready models')) + '">' +
    // Native <option> carries plain text only, so the marks are gone here:
    // the picker's LABEL carries the one stroke icon for the control.
    '<option value="bivy"' + (_activeShelter === 'bivy' ? ' selected' : '') + '>' + _pgT('widget.pitch.optShelter.bivy', 'Bivy · 420g') + '</option>' +
    '<option value="tarp"' + (_activeShelter === 'tarp' ? ' selected' : '') + '>' + _pgT('widget.pitch.optShelter.tarp', 'Tarp · 280g') + '</option>' +
    '<option value="normal"' + (_activeShelter === 'normal' ? ' selected' : '') + '>' + _pgT('widget.pitch.optShelter.normal', 'Normal Tent (Lanshan 1 Pro) · 740g') + '</option>' +
    '<option value="big"' + (_activeShelter === 'big' ? ' selected' : '') + '>' + _pgT('widget.pitch.optShelter.big', 'Big Dome · 2,400g') + '</option>' +
  '</optgroup>';
  // A native <select> can only carry text, so the badge for the ACTIVE
  // selection rides beside the control (the closet's own status, stated).
  var shelterBadge = ownActive
    ? '<span class="pg-shelter-badge' + (ownActive.packed ? ' pg-shelter-badge--packed' : '') + '" title="' +
        _pgEsc(_pgT('widget.pitch.shelterBadgeTitle', 'From your gear closet')) + '">' +
        '<span aria-hidden="true">' + _pgIcon(ownActive.packed ? 'svgCheck' : 'svgBox', '') + '</span> ' +
        _pgEsc(shelterStatusLabel(ownActive.packed)) +
      '</span>'
    : '';

  var simControls = '' +
    '<div class="pg-sim-controls">' +
      syncBadge +
      locationPicker +
      '<div class="pg-picker pg-picker--shelter">' +
        '<span class="pg-picker-label">' + _pgIconSpan('svgCamp', '') + ' ' + _pgT('widget.pitch.shelter', 'Shelter') + '</span>' +
        '<select id="pgShelterSelect" aria-label="' + _pgT('widget.pitch.shelterAria', 'Shelter model') + '">' +
          shelterOpts +
        '</select>' +
        shelterBadge +
      '</div>' +
      '<div class="pg-picker">' +
        '<span class="pg-picker-label">' + _pgIconSpan('svgMountain', '') + ' ' + _pgT('widget.pitch.surface', 'Surface') + '</span>' +
        '<select id="pgSurfaceSelect" aria-label="' + _pgT('widget.pitch.surfaceAria', 'Campsite surface scenario') + '">' +
          '<option value="rocky"' + (_activeSurface === 'rocky' ? ' selected' : '') + '>' + _pgSurfT('rocky', 'label', 'Rocky Terrain') + '</option>' +
          '<option value="grass"' + (_activeSurface === 'grass' ? ' selected' : '') + '>' + _pgSurfT('grass', 'label', 'Alpine Grass') + '</option>' +
          '<option value="river"' + (_activeSurface === 'river' ? ' selected' : '') + '>' + _pgSurfT('river', 'label', 'Riverbank Gravel') + '</option>' +
          '<option value="shale"' + (_activeSurface === 'shale' ? ' selected' : '') + '>' + _pgSurfT('shale', 'label', 'Shale Slope') + '</option>' +
          '<option value="dirt"' + (_activeSurface === 'dirt' ? ' selected' : '') + '>' + _pgSurfT('dirt', 'label', 'Exposed Dirt') + '</option>' +
        '</select>' +
      '</div>' +
      '<div class="pg-overflow">' +
        '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" id="pgBtnLayerOverflow" aria-haspopup="true" aria-expanded="false">' +
          '<span aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span> ' + _pgT('widget.pitch.layers', 'Layers') + ' ▾' +
        '</button>' +
        '<div class="pg-overflow-dropdown pg-overflow-down" id="pgLayersDropdown">' +
          '<button type="button" class="pg-overflow-item' + (_showWindlines ? ' active' : '') + '" id="pgToggleWind">' + _pgIconSpan('svgWind', '') + ' ' + _pgT('widget.pitch.layer.wind', 'Windlines') + '</button>' +
          '<button type="button" class="pg-overflow-item' + (_showCelestial ? ' active' : '') + '" id="pgToggleSun">' + _pgIconSpan('svgMoon', '') + ' ' + _pgT('widget.pitch.layer.sun', 'Sun & Moon') + '</button>' +
          '<button type="button" class="pg-overflow-item' + (_showHazards ? ' active' : '') + '" id="pgToggleHazards">' + _pgIconSpan('svgAlert', '') + ' ' + _pgT('widget.pitch.layer.lnt', 'LNT Buffers') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  // Time-of-day menu — the 4 presets collapsed behind a single trigger
  // styled like the Layers overflow. Preset hours are derived from the
  // ACTIVE day's real sunrise/sunset (dawn ≈ sunrise, golden ≈ sunset−2.5h,
  // camp ≈ sunset+30m, night ≈ sunset+4h), not hardcoded clock times.
  var timeSpecs = _pgPresetSpecs(cur);
  function timePresetItem(spec) {
    var near = Math.abs(_activeTimeOfDay - spec.hour) < 0.3;
    return '<button type="button" class="pg-overflow-item' + (near ? ' active' : '') + '" data-pg-time="' + spec.hour + '" aria-pressed="' + (near ? 'true' : 'false') + '">' + _pgIconSpan(spec.ico, '') + ' ' + _pgT(spec.key, spec.fallback) + '</button>';
  }
  var timeMenu = '' +
    '<div class="pg-overflow pg-time-overflow">' +
      '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" id="pgBtnTimeOverflow" aria-haspopup="true" aria-expanded="false">' +
        '<span aria-hidden="true" id="pgTimeMenuIco">' + _pgIcon('svgCamp', '') + '</span> ' + _pgT('widget.pitch.timeMenu', 'Time of day') + ' ▾' +
      '</button>' +
      '<div class="pg-overflow-dropdown pg-overflow-down" id="pgTimeDropdown">' +
        timeSpecs.map(timePresetItem).join('') +
      '</div>' +
    '</div>';

  var presetsMenu = '' +
    '<button type="button" class="pg-overflow-item" id="pgAimSunrise">' + _pgIconSpan('svgSunrise', '') + ' ' + _pgT('widget.pitch.aimSunrise', 'Aim Door at Sunrise') + '</button>' +
    '<button type="button" class="pg-overflow-item" id="pgAimSunset">' + _pgIconSpan('svgSunset', '') + ' ' + _pgT('widget.pitch.aimSunset', 'Aim Door at Sunset') + '</button>' +
    '<div class="pg-overflow-sep"></div>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="storm">' + _pgIconSpan('svgCloudRain', '') + ' ' + _pgT('widget.pitch.preset.storm', 'Storm Pitch (Low Taper)') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="vent">' + _pgIconSpan('svgWind', '') + ' ' + _pgT('widget.pitch.preset.vent', 'High Airflow Breezeway') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="scenic">' + _pgIconSpan('svgMountain', '') + ' ' + _pgT('widget.pitch.preset.scenic', 'Scenic Valley View') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="perpendicular">' + _pgIconSpan('svgAlert', '') + ' ' + _pgT('widget.pitch.preset.perp', 'Crosswind Warning Check') + '</button>';

  // The wind read-out the canvas HUD starts with (live updates repaint it).
  var windHud = _pgWindHudContent(cur) || { value: '', sub: '', color: null };

  return '' +
    '<div class="pg-panel-wrap">' +
      '<div class="pg-timeline-layout ' + _pgTimelineLayoutClass() + '">' +
        '<div class="td-side-drawer-main pg-main-col">' +
      _pgLocationNotice +
      '<div class="pg-sim-container' + (_showSimulator ? '' : ' pg-sim-collapsed') + '" id="pgSimContainer">' +
        '<div class="pg-sim-head">' +
          // The subtitle that used to sit under this title described the
          // mockup ("vector map · clean labels · lighting") rather than the
          // camp, so it is gone: the title names the surface, the pickers
          // beside it name the inputs.
          '<div class="pg-sim-title-group">' +
            '<span class="pg-sim-ico" aria-hidden="true">' + _pgIcon('svgCompass', '') + '</span>' +
            '<div class="pg-sim-title">' + _pgT('widget.pitch.sim.title', 'Interactive Campsite Blueprint & Aerodynamic Field') + '</div>' +
          '</div>' +
          simControls +
          // Collapsible blueprint (user request) — the view's other sections
          // toggle with a caret control; the sim head itself cannot BE that
          // button (it holds the pickers), so the same affordance rides at
          // the end of the row and drives `.pg-sim-collapsed` on the
          // container (never an inline display, which a re-render clears).
          '<button type="button" class="pg-sim-toggle" id="pgBtnSimToggle" aria-controls="pgSimBody" aria-expanded="' + (_showSimulator ? 'true' : 'false') + '" aria-label="' + _pgEsc(_pgT('widget.pitch.sim.toggle', 'Collapse or expand the blueprint simulator')) + '">' +
            '<span aria-hidden="true">' + _pgEsc(_pgT('widget.pitch.sim.toggleShort', 'Blueprint')) + '</span>' +
            '<span class="pg-caret" aria-hidden="true">▼</span>' +
          '</button>' +
        '</div>' +
        '<div class="pg-sim-body" id="pgSimBody">' +

        // Time of day bar
        '<div class="pg-time-bar">' +
          '<div class="pg-time-badge"><span id="pgTimeIcon">' + _pgIcon('svgCamp', '') + '</span><span id="pgTimeText">20:00 (Camp Pitch)</span></div>' +
          '<input type="range" id="pgTimeSlider" class="time-slider" min="0" max="24" step="0.5" value="' + _activeTimeOfDay + '" aria-label="' + _pgT('widget.pitch.timeAria', 'Time of day') + '">' +
          timeMenu +
        '</div>' +

        // Canvas with HUDs
        '<div class="pg-canvas-wrap" id="pgCanvasWrap">' +
          '<div class="pg-hud-tl">' +
            '<div class="pg-hud-label">' + _pgT('widget.pitch.hud.wind', 'WIND SOURCE & GUSTS') + '</div>' +
            // Speed-graded wind (canonical WeatherGrades palette via --gx) for
            // the SELECTED day + time — the sub-line names the location and the
            // moment these values belong to (user request).
            '<div class="pg-hud-value pg-hud-value--wind" id="pgHudWind" data-grad="wind"' +
              (windHud.color ? ' style="--gx:' + windHud.color + ';"' : '') + '>' + _pgEsc(windHud.value) + '</div>' +
            '<div class="pg-hud-sub" id="pgHudLoc">' + _pgEsc(windHud.sub) + '</div>' +
          '</div>' +

          '<div class="pg-hud-tr">' +
            '<div>' +
              '<div class="pg-hud-label">' + _pgT('widget.pitch.hud.heading', 'TENT ORIENTATION') + '</div>' +
              '<div class="pg-hud-value pg-hud-value--accent" id="pgHeadingDisplay">' + _activeRotation + '° (' + _pgWindDirName(_activeRotation) + ')</div>' +
            '</div>' +
            '<div class="pg-hud-divider" aria-hidden="true"></div>' +
            '<div class="pg-hud-aero">' +
              '<span class="pg-hud-aero-label">' + _pgT('widget.pitch.hud.aero', 'Aerodynamics:') + '</span>' +
              '<span id="pgAeroBadge" class="pg-aero-badge" style="color:' + aero.color + ';background:' + aero.bg + ';">' + aero.label + '</span>' +
            '</div>' +
          '</div>' +

          // The marks are siblings of the live text (not inside it): the
          // time engine rewrites #pgHudSun / #pgHudMoon on every slider move,
          // and a textContent write would take an inline icon with it.
          '<div class="pg-hud-bl" id="pgCelestialHud">' +
            '<span class="pg-hud-cel-sun">' + _pgIconSpan('svgSunrise', '') + '<span id="pgHudSun">Sun: —</span></span>' +
            '<span class="pg-hud-cel-sep" aria-hidden="true">|</span>' +
            '<span class="pg-hud-cel-moon">' + _pgIconSpan('svgMoon', '') + '<span id="pgHudMoon">Moon: ' + _pgEsc(cur.moon || '—') + '</span></span>' +
          '</div>' +

          '<div class="pg-hud-br" id="pgStakingHud">' +
            '<button type="button" class="pg-staking-head" id="pgStakingHudHead" aria-expanded="false">' +
              _pgIconSpan('svgPin', '') + '<span>' + _pgT('widget.pitch.stakingKit', 'Staking & Guyline Kit') + '</span>' +
              '<span class="pg-ground-pill" id="pgStakingGroundType">' + _pgEsc(_pgSurfT(surfKey, 'ground', surface.groundType)) + '</span>' +
              '<span class="pg-caret" aria-hidden="true">▼</span>' +
            '</button>' +
            '<div class="pg-staking-body"><p id="pgStakingAdviceText">' + _pgSurfT(surfKey, 'advice', surface.adviceText) + '</p></div>' +
          '</div>' +

          _pgRenderSvg(cur, tentAnchor) +
        '</div>' +

        // Manual heading slider + presets
        '<div class="pg-slider-strip">' +
          '<span class="pg-slider-label">' + _pgT('widget.pitch.manual', 'Manual Heading:') + ' <strong id="pgSliderDegText" class="pg-slider-deg">' + _activeRotation + '°</strong></span>' +
          '<input type="range" id="pgAngleSlider" class="orient-range" min="0" max="359" value="' + _activeRotation + '" aria-label="' + _pgT('widget.pitch.angleAria', 'Manual tent heading') + '">' +
          '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm pg-tool-btn" id="pgBtnAutoAlign">' + _pgIconSpan('svgSparkle', '') + ' ' + _pgT('widget.pitch.autoAlign', 'Auto-Align Wind') + ' (' + cur.optimalHeading + '° ' + _pgWindDirName(cur.optimalHeading) + ')</button>' +
          '<div class="pg-overflow">' +
            '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" id="pgBtnPresetOverflow" aria-haspopup="true" aria-expanded="false">' + _pgIconSpan('svgSettings', '') + ' ' + _pgT('widget.pitch.presets', 'Presets') + ' ▾</button>' +
            '<div class="pg-overflow-dropdown" id="pgPresetDropdown">' + presetsMenu + '</div>' +
          '</div>' +
        '</div>' + // .pg-sim-body
      '</div>' +

      // Accordions
      '<div class="pg-accordion open" id="pgAccTactical">' +
        '<button type="button" class="pg-accordion-head" id="pgHeadTactical" aria-expanded="true" aria-controls="pgAccTactical">' +
          '<span class="pg-acc-head-main">' +
            '<span class="pg-accordion-title"><span class="pg-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1.5"></circle></svg></span> ' + _pgT('widget.pitch.tactical', 'Tactical Pitch Recommendations') + '</span>' +
            '<span class="pg-advice-count" id="pgAdviceCount">' + _pgT('widget.pitch.tipsCount', '{n} TIPS', { n: adviceItems.length }) + '</span>' +
          '</span>' +
          '<span class="pg-caret" aria-hidden="true">▼</span>' +
        '</button>' +
        '<div class="pg-accordion-body">' +
          adviceHtml +
        '</div>' +
      '</div>' +

      '<div class="pg-accordion" id="pgAccQuality">' +
        '<button type="button" class="pg-accordion-head" id="pgHeadQuality" aria-expanded="false" aria-controls="pgAccQuality">' +
          '<span class="pg-accordion-title"><span class="pg-ui-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 19V5"></path><path d="M4 19h16"></path><path d="M8 16v-4"></path><path d="M12 16V8"></path><path d="M16 16v-6"></path></svg></span> ' + _pgT('widget.pitch.factors', 'Pitch Quality Factor Metrics') + '</span>' +
          '<span class="pg-caret" aria-hidden="true">▼</span>' +
        '</button>' +
        '<div class="pg-accordion-body">' +
          '<div class="pg-factors-list">' + factorHtml + '</div>' +
        '</div>' +
      '</div>' +

      // Site & sky context — collapsed by default. Two of these four cards
      // restate a selection made above (the surface scenario, the moon), so
      // this is reference material, not the headline. ONE honesty note sits
      // below the whole panel; it used to be stated twice (here and inside
      // the quality breakdown).
      '<div class="pg-accordion" id="pgAccContext">' +
        '<button type="button" class="pg-accordion-head" id="pgHeadContext" aria-expanded="false" aria-controls="pgAccContext">' +
          '<span class="pg-accordion-title"><span class="pg-ui-ico" aria-hidden="true">' + _pgIcon('svgMountain', '') + '</span> ' + _pgT('widget.pitch.context', 'Site & Sky Context') + '</span>' +
          '<span class="pg-caret" aria-hidden="true">▼</span>' +
        '</button>' +
        '<div class="pg-accordion-body">' +
          '<div class="pg-env-grid">' + envHtml + '</div>' +
        '</div>' +
      '</div>' +

      '<p class="pg-factors-note">' + _pgT('widget.pitch.factorNote', 'Estimated from the forecast plus your chosen surface — planning guidance, not a site survey.') + '</p>' +
        '</div>' +
        timelineDrawer +
      '</div>' +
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

  var presets = slotEl.querySelectorAll('#pgTimeDropdown .pg-overflow-item[data-pg-time]');
  for (var pi = 0; pi < presets.length; pi++) {
    var isActive = Math.abs(parseFloat(presets[pi].getAttribute('data-pg-time')) - _activeTimeOfDay) < 0.3;
    presets[pi].classList.toggle('active', isActive);
    if (presets[pi].setAttribute) presets[pi].setAttribute('aria-pressed', isActive ? 'true' : 'false');
  }

  var minsOfDay = _activeTimeOfDay * 60;
  var days = _pgLiveDays();
  var cur = days[_activeDayIndex] || days[0];

  // Real sun window for the active itinerary day when the forecast carries
  // sunrise/sunset; otherwise generic temperate defaults (6:30 / 19:45).
  var riseMin = (cur && cur.sunriseMin != null) ? cur.sunriseMin : 390;
  var setMin = (cur && cur.sunsetMin != null) ? cur.sunsetMin : 1185;
  var dayLen = Math.max(30, setMin - riseMin);
  var sunFrac = _pgClamp((minsOfDay - riseMin) / dayLen, 0, 1);
  var isDay = minsOfDay >= riseMin && minsOfDay <= setMin;
  var sunX = 100 + sunFrac * 600;
  var sunY = isDay ? 400 - Math.sin(sunFrac * Math.PI) * 320 : 520;

  // Moon is only above the horizon at night (arc across the dark hours).
  var nightLen = (riseMin - setMin + 1440) % 1440;
  var nightFrac = nightLen > 0 ? (((minsOfDay - setMin) % 1440 + 1440) % 1440) / nightLen : 0;
  var isMoonVisible = !isDay;
  var moonX = 150 + nightFrac * 550;
  var moonY = isMoonVisible ? 380 - Math.sin(nightFrac * Math.PI) * 280 : 520;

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

  // Ambient bands keyed to the day's real sunrise/sunset.
  var dawnStart = riseMin - 75;      // first light ≈ 75 min before sunrise
  var morningEnd = riseMin + 75;     // golden dawn ends ~1h15 after sunrise
  var goldenStart = setMin - 150;    // golden hour window before sunset
  var campEnd = setMin + 150;        // camp block until ~2.5h after sunset
  var ambient1 = 'rgba(10, 18, 36, 0.3)';
  var ambient2 = 'rgba(5, 10, 20, 0.4)';
  var canvasBg = '#14223d';
  var bandKey = 'camp';
  var bandFallback = 'Camp Pitch';
  var icon = 'svgCamp';

  if (minsOfDay < dawnStart || minsOfDay >= campEnd) {
    bandKey = 'night'; bandFallback = 'Night Sky'; icon = 'svgMoon';
    ambient1 = 'rgba(4, 8, 18, 0.65)'; ambient2 = 'rgba(2, 4, 10, 0.75)'; canvasBg = '#0a1324';
  } else if (minsOfDay < morningEnd) {
    bandKey = 'dawn'; bandFallback = 'Dawn Sunrise'; icon = 'svgSunrise';
    ambient1 = 'rgba(251, 146, 60, 0.25)'; ambient2 = 'rgba(56, 189, 248, 0.15)'; canvasBg = '#1c2e4a';
  } else if (minsOfDay < goldenStart) {
    bandKey = 'midday'; bandFallback = 'Midday Sun'; icon = 'svgSunrise';
    ambient1 = 'rgba(255, 255, 255, 0.08)'; ambient2 = 'rgba(56, 189, 248, 0.05)'; canvasBg = '#22385c';
  } else if (minsOfDay < setMin) {
    bandKey = 'golden'; bandFallback = 'Golden Hour'; icon = 'svgSunset';
    ambient1 = 'rgba(249, 115, 22, 0.35)'; ambient2 = 'rgba(168, 85, 247, 0.2)'; canvasBg = '#1f2a45';
  } else {
    bandKey = 'camp'; bandFallback = 'Camp Pitch'; icon = 'svgCamp';
    ambient1 = 'rgba(14, 25, 48, 0.35)'; ambient2 = 'rgba(7, 12, 24, 0.45)'; canvasBg = '#121f36';
  }
  var label = timeStr + ' (' + _pgT('widget.pitch.band.' + bandKey, bandFallback) + ')';

  var iconEl = slotEl.querySelector('#pgTimeIcon');
  var textEl = slotEl.querySelector('#pgTimeText');
  if (iconEl) iconEl.innerHTML = _pgIcon(icon, '');
  if (textEl) textEl.textContent = label;
  // The collapsed time-menu trigger mirrors the current time band's icon.
  var menuIco = slotEl.querySelector('#pgTimeMenuIco');
  if (menuIco) menuIco.innerHTML = _pgIcon(icon, '');
  var wrap = slotEl.querySelector('#pgCanvasWrap');
  if (wrap) wrap.style.background = canvasBg;
  var stop1 = slotEl.querySelector('#pgAmbientStop1');
  var stop2 = slotEl.querySelector('#pgAmbientStop2');
  if (stop1) stop1.setAttribute('stop-color', ambient1);
  if (stop2) stop2.setAttribute('stop-color', ambient2);

  // HUDs — honest status: sun from the real window, moon only when the
  // lunar seam actually provided phase data (no more canned "SE 135°").
  var sunStatus;
  if (isDay) {
    var side = (sunFrac < 0.5) ? _pgT('widget.pitch.sunRise', 'Rising East') : _pgT('widget.pitch.sunSet', 'Setting West');
    sunStatus = _pgT('widget.pitch.sunAltitude', 'Sun: Altitude {n}° ({side})', { n: Math.round(Math.sin(sunFrac * Math.PI) * 65), side: side });
  } else {
    sunStatus = _pgT('widget.pitch.sunBelow', 'Sun: Below Horizon (Night)');
  }
  var moonText = (cur && cur.moon) ? cur.moon : (cur && cur.moonEmoji ? cur.moonEmoji : '—');
  var moonStatus;
  if (isMoonVisible) {
    moonStatus = _pgT('widget.pitch.moonVisible', 'Moon: {m}', { m: moonText });
  } else if (moonText && moonText !== '—' && cur && cur.moon) {
    moonStatus = _pgT('widget.pitch.moonHidden', 'Moon: {m} — below horizon', { m: moonText });
  } else {
    moonStatus = _pgT('widget.pitch.moonVisible', 'Moon: {m}', { m: '—' });
  }
  var hudSun = slotEl.querySelector('#pgHudSun');
  var hudMoon = slotEl.querySelector('#pgHudMoon');
  if (hudSun) hudSun.textContent = sunStatus;
  if (hudMoon) hudMoon.textContent = moonStatus;

  // The wind read-out follows the same clock (user request: "show the wind
  // related to the selected time and day").
  _pgUpdateWindHud(slotEl);
}

// ── Rotation + aerodynamic scoring ────────────────────────────────
function _pgAeroStatus(deg, idealHeading) {
  var diff = Math.abs(deg - idealHeading);
  if (diff > 180) diff = 360 - diff;
  var aero = Math.max(25, Math.round(100 - (diff / 180) * 80));
  var vars = { p: aero };
  if (aero >= 85) return { pct: aero, label: _pgT('widget.pitch.aero.optimal', 'OPTIMAL ({p}%)', vars), color: '#10b981', bg: 'rgba(16,185,129,0.15)' };
  if (aero >= 60) return { pct: aero, label: _pgT('widget.pitch.aero.moderate', 'MODERATE ({p}%)', vars), color: '#f59e0b', bg: 'rgba(245,158,11,0.15)' };
  return { pct: aero, label: _pgT('widget.pitch.aero.poor', 'POOR — WIND IN DOOR ({p}%)', vars), color: '#f87171', bg: 'rgba(239,68,68,0.15)' };
}

function _pgSetTentRotation(slotEl, deg) {
  _activeRotation = Math.round(((deg % 360) + 360) % 360);
  var anchor = _pgTentAnchor();

  var tent = slotEl.querySelector('#pgInteractiveTent');
  // SVG-native attribute transforms (like the initial markup + the sun/
  // moon/shadow movers): CSS transforms on SVG children rotate around the
  // viewBox centre because no transform-box/origin is set, so style.
  // transform would swing the tent off its anchor. Clear any stale inline
  // style that would override the attribute.
  if (tent) {
    tent.setAttribute('transform', 'translate(' + anchor.x + ', ' + anchor.y + ') rotate(' + _activeRotation + ')');
    if (tent.style) tent.style.transform = '';
  }

  var radDoor = (_activeRotation - 90) * Math.PI / 180;
  var doorX = anchor.x + Math.cos(radDoor) * 85;
  var doorY = anchor.y + Math.sin(radDoor) * 85;
  var doorAnnot = slotEl.querySelector('#pgAnnotDoor');
  if (doorAnnot) {
    doorAnnot.setAttribute('transform', 'translate(' + doorX.toFixed(1) + ', ' + doorY.toFixed(1) + ')');
    if (doorAnnot.style) doorAnnot.style.transform = '';
  }

  var radWind = (_activeRotation + 90) * Math.PI / 180;
  var windX = anchor.x + Math.cos(radWind) * 85;
  var windY = anchor.y + Math.sin(radWind) * 85;
  var windAnnot = slotEl.querySelector('#pgAnnotWindward');
  if (windAnnot) {
    windAnnot.setAttribute('transform', 'translate(' + windX.toFixed(1) + ', ' + windY.toFixed(1) + ')');
    if (windAnnot.style) windAnnot.style.transform = '';
  }

  var slider = slotEl.querySelector('#pgAngleSlider');
  if (slider) slider.value = _activeRotation;
  var degTxt = slotEl.querySelector('#pgSliderDegText');
  if (degTxt) degTxt.textContent = _activeRotation + '°';
  var hdgTxt = slotEl.querySelector('#pgHeadingDisplay');
  if (hdgTxt) hdgTxt.textContent = _activeRotation + '° (' + _pgWindDirName(_activeRotation) + ')';

  var days = _pgLiveDays();
  var cur = days[_activeDayIndex] || days[0];
  var aero = _pgAeroStatus(_activeRotation, cur.optimalHeading);
  var badge = slotEl.querySelector('#pgAeroBadge');
  if (badge) {
    badge.textContent = aero.label;
    badge.style.color = aero.color;
    badge.style.background = aero.bg;
  }
  // The blueprint's summary names the heading that just moved.
  _pgUpdateCanvasAria(slotEl);
}

// DOM-only state applier for the right timeline drawer. A re-render here would
// rebuild the blueprint canvas; the panel re-mounts on day clicks only.
function _pgSetTimelineCollapsed(slotEl, collapsed) {
  _pgTimelineCollapsed = !!collapsed;
  _pgWritePrefs();
  var layout = slotEl.querySelector('.pg-timeline-layout');
  var drawer = slotEl.querySelector('#pgTimelineDrawer');
  var body = slotEl.querySelector('#pgTimelineBody');
  var toggle = slotEl.querySelector('[data-pg-timeline-toggle]');
  if (layout) {
    layout.classList.toggle('td-side-drawer-layout--open', !_pgTimelineCollapsed);
    layout.classList.toggle('td-side-drawer-layout--collapsed', _pgTimelineCollapsed);
  }
  if (drawer) drawer.classList.toggle('td-side-drawer--collapsed', _pgTimelineCollapsed);
  if (body) body.hidden = _pgTimelineCollapsed;
  if (toggle) {
    toggle.setAttribute('aria-expanded', _pgTimelineCollapsed ? 'false' : 'true');
    toggle.setAttribute('data-td-side-drawer', _pgTimelineCollapsed ? 'expand' : 'collapse');
  }
}

function _pgBindTimelineToggle(slotEl) {
  var toggle = slotEl.querySelector('[data-pg-timeline-toggle]');
  if (toggle && typeof toggle.addEventListener === 'function') {
    toggle.addEventListener('click', function () {
      _pgSetTimelineCollapsed(slotEl, !_pgTimelineCollapsed);
    });
  }
}

// ── Mount / unmount ───────────────────────────────────────────────
function pitchGuidePanelMount(slotEl, props) {
  if (!slotEl) return;

  // Pitch Guide is overnight-only: refuse to render on day trips.
  var pgDraft = (typeof window !== 'undefined' && window.atReadTripDraft) ? window.atReadTripDraft() : null;
  if (pgDraft && !_pgIsOvernightTrip(pgDraft)) {
    slotEl.innerHTML = '';
    return;
  }
  // Mark the Pitch Guide as SHOWN for this trip (td_pitch_guide_shown):
  // the composed PDF only exports the Pitch & Camp Comfort page when the
  // guide was actually opened during the trip (user report). Consumed +
  // cleared by atComposeArchiveEntry at finish.
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('td_pitch_guide_shown', '1');
    }
  } catch (_) { /* best-effort */ }

  // ── Location switch must not blank the guide ───────────────────────────────
  // A picked location the weather bridge has no forecast for made
  // `_pgGetItineraryDays()` return no live days, and this mount replaced the
  // WHOLE panel with the empty state — which also removed the picker, so there
  // was no way back to a place that does have a forecast (user report).
  // Instead: keep the last good forecast for the SAME trip, put the selection
  // back on the location that forecast belongs to, and say what happened.
  var tripDraft = _pgReadDraft();
  var tripKey = _pgTripKey(tripDraft);
  var sameTrip = !!tripKey && tripKey === _pgPrefsTripKey;
  // The persisted LOCATION is applied BEFORE the forecast is read, or a
  // reloaded panel fetches the origin's weather while its picker (and its
  // prefs) claim a different place. The rest of the restore block still runs
  // after the rows exist, because it seeds from `days[0]`.
  if (sameTrip && _pgRestored.location) _activeLocationId = _pgRestored.location;
  var prevDays = _pgMountDays;
  var prevTrip = _pgMountTrip;
  var prevLocLabel = (prevDays && prevDays._location) || '';
  var days = _pgGetItineraryDays();
  var attemptedLoc = _pgActiveLocation(tripDraft).label;
  if (!days.hasLive || !days.length) {
    if (prevDays && prevDays.hasLive && prevDays.length && prevTrip && prevTrip === tripKey) {
      days = prevDays;
      // The rendered rows' own location, NOT the value the handler just set:
      // reverting to `_activeLocationId` would keep the unusable pick.
      _activeLocationId = prevLocLabel;
      var shownLoc = prevLocLabel || _pgActiveLocation(tripDraft).label;
      _pgLocationNotice = '<div class="pg-location-notice" role="status">' + _pgIconSpan('svgAlert', '') + ' ' +
        _pgEsc(_pgT('widget.pitch.locationNoData', 'No live forecast for {loc} yet — still showing {shown}.', {
          loc: attemptedLoc || '—', shown: shownLoc || '—'
        })) + '</div>';
    } else {
      _pgMountDays = null;
      _pgMountTrip = '';
      _pgLocationNotice = '';
      var emptyLocs = _pgTripLocations(tripDraft);
      slotEl.innerHTML = _pgEmptyStateHtml(emptyLocs);
      _pgBindLocationSelect(slotEl, props, emptyLocs);
      return;
    }
  } else {
    // A reading shared from a nearby trip place is a USABLE forecast, so the
    // pick stays — but the guide says which place it came from rather than
    // presenting one place's weather as another's own.
    _pgLocationNotice = (days && days._sharedFrom)
      ? _pgSharedForecastNoticeHtml(attemptedLoc, days._sharedFrom)
      : '';
  }
  _pgMountDays = days;
  _pgMountTrip = tripKey;

  // ── Selection restore (user request: "all the selections in the pitch guide
  // should be preserved") ───────────────────────────────────────────────
  // The trip-scoped four (day / time / heading / location) belong to ONE trip:
  // a heading tuned for camp A must not describe camp B, so they are restored
  // while the same trip is open and re-seeded from the trip when it changes.
  // Surface / shelter / layers / collapsed state are preferences and survive
  // every trip. Runs once per mount; `_pgRestored` is consumed either way.
  _pgPrefsTripKey = tripKey;
  if (sameTrip) {
    if (typeof _pgRestored.day === 'number') _activeDayIndex = _pgRestored.day;
    if (typeof _pgRestored.time === 'number') {
      _activeTimeOfDay = _pgRestored.time;
      _pgTimeUserTouched = true;
    }
    if (typeof _pgRestored.rotation === 'number') {
      _activeRotation = _pgRestored.rotation;
      _pgRotationUserTouched = true;
    }
  } else {
    _activeDayIndex = 0;
    _activeRotation = days[0].optimalHeading;
    _activeTimeOfDay = _pgCampHour(days[0]);
    _activeLocationId = '';
    _pgTimeUserTouched = false;
    _pgRotationUserTouched = false;
  }
  _pgRestored = { day: null, time: null, rotation: null, location: '' };
  // Default shelter (user request: "the user's shelter is the one shown as
  // default … if the user has packed a shelter in his gear pack … that would be
  // the one shown as default"). Resolved against the closet HERE, where it is
  // hydrated: 'normal' only wins when the user owns no shelter at all.
  //  · a CHOSEN shelter wins (this session, or a previous one — see
  //    `_pgShelterTouched`), falling back if it left the closet, so
  //    re-rendering never re-seeds the select under the user;
  //  · anything else (no prefs, or the pre-change placeholder) adopts the
  //    closet default, which is how a returning user finally gets their own
  //    shelter instead of the generic model.
  var shelterDefault = _pgDefaultShelterKey();
  if (_pgShelterTouched) {
    if (!_pgShelterKeyExists(_activeShelter)) _activeShelter = shelterDefault;
  } else {
    _activeShelter = shelterDefault;
  }
  if (_activeDayIndex >= days.length || _activeDayIndex < 0) _activeDayIndex = 0;
  slotEl.innerHTML = _pgBuildHtml(days);
  _pgWritePrefs();
  _pgBindTimelineToggle(slotEl);

  // The Camp Checklist CTA: the one module owns the dialog (items, nights,
  // storage, focus). The guide only hands it the button, so closing restores
  // focus here.
  var campBtn = slotEl.querySelector('[data-pg-camp-checklist]');
  if (campBtn && typeof campBtn.addEventListener === 'function') {
    campBtn.addEventListener('click', function () {
      var api = (typeof window !== 'undefined') ? window.CampChecklist : null;
      if (api && typeof api.open === 'function') api.open({ trigger: campBtn, day: _activeDayIndex });
    });
  }

  // Day tabs
  var dayTabs = slotEl.querySelectorAll('[data-pg-day]');
  for (var i = 0; i < dayTabs.length; i++) {
    (function (idx) {
      dayTabs[idx].addEventListener('click', function () {
        _activeDayIndex = idx;
        // A heading / hour the user chose is theirs — only an untouched
        // simulator re-seeds from the newly selected day.
        if (!_pgRotationUserTouched) _activeRotation = days[idx].optimalHeading;
        if (!_pgTimeUserTouched) _activeTimeOfDay = _pgCampHour(days[idx]);
        _pgWritePrefs();
        pitchGuidePanelMount(slotEl, props);
        var activeCard = slotEl.querySelector('[data-pg-day="' + idx + '"]');
        if (activeCard && typeof activeCard.scrollIntoView === 'function') {
          activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    })(i);
  }
  var shelterSelect = slotEl.querySelector('#pgShelterSelect');
  if (shelterSelect) {
    shelterSelect.addEventListener('change', function (e) {
      _activeShelter = e.target.value;
      _pgShelterTouched = true;
      _pgWritePrefs();
      pitchGuidePanelMount(slotEl, props);
    });
  }

  // Location picker — the place the guide (and its forecast) describes.
  _pgBindLocationSelect(slotEl, props, days._locations || []);

  // Surface scenario picker
  var surfaceSelect = slotEl.querySelector('#pgSurfaceSelect');
  if (surfaceSelect) {
    surfaceSelect.addEventListener('change', function (e) {
      _activeSurface = e.target.value;
      // Only an untouched heading re-seeds — the user's own heading is kept.
      if (!_pgRotationUserTouched) _activeRotation = days[_activeDayIndex].optimalHeading;
      _pgWritePrefs();
      pitchGuidePanelMount(slotEl, props);
    });
  }

  // Collapsible blueprint (persisted — user request). ONE owner for the hide:
  // the `.pg-sim-collapsed` class on the container, so a later re-render (which
  // clears inline styles) can never disagree with the control's state.
  var simToggle = slotEl.querySelector('#pgBtnSimToggle');
  if (simToggle) {
    simToggle.addEventListener('click', function () {
      _showSimulator = !_showSimulator;
      _pgWritePrefs();
      var box = slotEl.querySelector('#pgSimContainer');
      if (box) box.classList.toggle('pg-sim-collapsed', !_showSimulator);
      if (simToggle.setAttribute) simToggle.setAttribute('aria-expanded', _showSimulator ? 'true' : 'false');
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
      _pgWritePrefs();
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
  bindOverflow('pgBtnTimeOverflow', 'pgTimeDropdown');

  // Time slider + collapsed preset menu. The live update runs on every input
  // event; the PREF is written once the drag settles (`change`).
  var timeSlider = slotEl.querySelector('#pgTimeSlider');
  if (timeSlider) {
    timeSlider.addEventListener('input', function (e) {
      _pgTimeUserTouched = true;
      _pgSetTimeOfDay(slotEl, parseFloat(e.target.value));
    });
    timeSlider.addEventListener('change', function () { _pgWritePrefs(); });
  }
  var timeOverflowBtn = slotEl.querySelector('#pgBtnTimeOverflow');
  var timeDropdown = slotEl.querySelector('#pgTimeDropdown');
  var timeItems = slotEl.querySelectorAll('#pgTimeDropdown .pg-overflow-item');
  for (var tp = 0; tp < timeItems.length; tp++) {
    (function (item) {
      item.addEventListener('click', function () {
        _pgTimeUserTouched = true;
        _pgSetTimeOfDay(slotEl, parseFloat(item.getAttribute('data-pg-time')));
        _pgWritePrefs();
        // Choosing a preset closes the menu (the Layers/Presets menus rely
        // on a re-render to close; the time picker updates in place).
        if (timeDropdown) timeDropdown.classList.remove('show');
        if (timeOverflowBtn && timeOverflowBtn.setAttribute) timeOverflowBtn.setAttribute('aria-expanded', 'false');
      });
    })(timeItems[tp]);
  }

  // Rotation slider
  var angleSlider = slotEl.querySelector('#pgAngleSlider');
  if (angleSlider) {
    angleSlider.addEventListener('input', function (e) {
      _pgRotationUserTouched = true;
      _pgSetTentRotation(slotEl, parseInt(e.target.value, 10));
    });
    angleSlider.addEventListener('change', function () { _pgWritePrefs(); });
  }

  // Auto-align
  var btnAutoAlign = slotEl.querySelector('#pgBtnAutoAlign');
  if (btnAutoAlign) {
    btnAutoAlign.addEventListener('click', function () {
      _activeRotation = days[_activeDayIndex].optimalHeading;
      _pgRotationUserTouched = true;
      _pgWritePrefs();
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
        _pgRotationUserTouched = true;
        _pgWritePrefs();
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
  bindAcc('pgHeadContext', 'pgAccContext');

  // Close overflow menus on outside click
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', function closeOverflow() {
      var ldd = slotEl.querySelector('#pgLayersDropdown');
      var pdd = slotEl.querySelector('#pgPresetDropdown');
      var tdd = slotEl.querySelector('#pgTimeDropdown');
      if (ldd) ldd.classList.remove('show');
      if (pdd) pdd.classList.remove('show');
      if (tdd) tdd.classList.remove('show');
      var lbtn = slotEl.querySelector('#pgBtnLayerOverflow');
      var pbtn = slotEl.querySelector('#pgBtnPresetOverflow');
      var tbtn = slotEl.querySelector('#pgBtnTimeOverflow');
      if (lbtn && lbtn.setAttribute) lbtn.setAttribute('aria-expanded', 'false');
      if (pbtn && pbtn.setAttribute) pbtn.setAttribute('aria-expanded', 'false');
      if (tbtn && tbtn.setAttribute) tbtn.setAttribute('aria-expanded', 'false');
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
      '<div class="pg-full-modal-title"><span class="pg-full-modal-ico" aria-hidden="true">' + _pgIcon('svgCamp', '') + '</span> ' + _pgEsc(title) + '</div>' +
      '<button type="button" class="pg-full-modal-close" data-pg-full-close aria-label="' + _pgEsc(closeAria) + '"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg></button>' +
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
