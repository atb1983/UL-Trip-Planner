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
  return 100;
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
      waterSub: 'LNT guideline: keep 60m+ from water sources',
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
      waterSub: 'No water at the site — lake lies below the meadow',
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
      waterSub: 'LNT: keep 60m+ from water; gravel bars flood fast',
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
      // Water-carry advice belongs to the trip's hydration surface, not to a
      // campsite card that cannot see the plan (user request: "remove the
      // water recommendation"). The card states what the site IS; an empty
      // sub line renders no line at all.
      waterSub: '',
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
      waterSub: '',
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
 *  `tdFormatLocation` (home base → "My location", raw pairs shortened) with the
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
      var raw = window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('td_all_gear');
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

/** Colour for a wind speed — the canonical grader (the same one the Conditions
 *  card's wind tile and the AT panels read), with its documented fallback. */
function _pgWindColor(kph) {
  if (typeof kph !== 'number' || !isFinite(kph)) return null;
  var WG = (typeof window !== 'undefined' && window.WeatherGrades) || null;
  if (WG && typeof WG.windColor === 'function') {
    try {
      var c = WG.windColor(kph);
      if (c) return c;
    } catch (_) { /* keep the fallback ladder */ }
  }
  if (kph < 12) return '#6ee7b7';
  if (kph < 25) return '#fcd34d';
  if (kph < 40) return '#fb923c';
  return '#f87171';
}

/**
 * Paint the HUD's wind line for the SELECTED day and hour (user request: "we
 * need color gradign for the wind. also if available, we need to show the wind
 * related to the selected time and day").
 *
 * The day's own hourly rows answer; the day record's camp-hour figures stay the
 * fallback, so a payload with no hourly coverage still states the wind it does
 * carry. An hour with no measurement leaves the line as rendered rather than
 * inventing one. The tent-heading advice (Auto-Align / the aero badge) stays
 * keyed to the camp hour on purpose: it is the pitch you set up and sleep in.
 */
function _pgApplyHudWind(slotEl, day, minsOfDay) {
  var hud = (slotEl && slotEl.querySelector) ? slotEl.querySelector('#pgHudWind') : null;
  if (!hud || !day) return;
  var speed = (typeof day.windSpeed === 'number') ? day.windSpeed : null;
  var gust = (typeof day.gust === 'number') ? day.gust : null;
  var deg = (typeof day.windDeg === 'number') ? day.windDeg : null;
  var row = _pgNearestHourly(day.hourly, minsOfDay);
  if (row) {
    var slot = (row.slot && typeof row.slot === 'object') ? row.slot : row;
    if (slot) {
      if (typeof slot.wind === 'number') speed = Math.round(slot.wind);
      if (typeof slot.gust === 'number') gust = Math.round(slot.gust);
      var d = (typeof slot.windDeg === 'number') ? slot.windDeg
        : ((typeof slot.windDirection === 'number') ? slot.windDirection : null);
      if (d != null) deg = d;
    }
  }
  if (speed == null) return;
  var txt = (deg != null ? _pgWindDirName(deg) + ' (' + deg + '\u00B0) \u00B7 ' : '')
    + speed + ' km/h' + (gust != null ? ' \u00B7 gusts ' + gust + ' km/h' : '');
  if (hud.textContent !== txt) hud.textContent = txt;
  var color = _pgWindColor(speed);
  if (color && hud.style) hud.style.color = color;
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
  var draft = null;
  if (typeof window !== 'undefined' && window.atReadTripDraft) {
    try { draft = window.atReadTripDraft(); } catch (_) {}
  }
  // Same fallback as the compact Pitch widget: the strict AT draft gate
  // (origin + activity + startDate) can fail while a real trip exists in
  // the designer draft (its auto-save is a no-op, so the two diverge).
  // Falling back to the raw draft keeps the panel on the REAL trip origin
  // instead of 'Current Location' — which the weather bridge cannot
  // locate, leaving the panel on the no-forecast / mock path.
  if (!draft && typeof window !== 'undefined' && window.localStorage) {
    try {
      var dRaw = window.localStorage.getItem('td_shell_designer_draft');
      if (dRaw) draft = JSON.parse(dRaw);
    } catch (_) {}
  }

  var wx = null;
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
      try {
        var origin = (draft && draft.origin) || 'Current Location';
        wx = ws.getWeatherData(origin, false, 'live');
      } catch (_) {}
    }
  }

  if (!wx || !wx.current || !Array.isArray(wx.days) || !wx.days.length) {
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
      campName: _pgLocationName(draft && draft.origin) || _pgT('widget.pitch.day', 'Day {n}', { n: i + 1 }),
      elev: null,
      windSpeed: Math.round(src.wind),
      windDeg: windDeg,
      windDir: _pgWindDirName(windDeg),
      optimalHeading: ((windDeg + 180) % 360),
      temp: Math.round(src.temp),
      rain: Math.round(src.rain),
      gust: typeof src.gust === 'number' ? Math.round(src.gust) : null,
      moon: null,
      moonIllum: null,
      moonEmoji: '🌙',
      campMin: null,
      // The provider's own hourly rows for this day, kept so the HUD's wind line
      // can follow the SELECTED hour (user request: "if available, we need to
      // show the wind related to the selected time and day"). Nothing is
      // derived from them beyond picking the row nearest that hour.
      hourly: Array.isArray(wd.hourly) ? wd.hourly : null,
      lowTemp: null,
      lowAtMin: null,
      amMin: null,
      amWind: null,
      amWindDir: null,
      amTemp: null,
      amRain: null,
      advice: null,
      factors: null
    };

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

    // Date labels derived from the trip start date, not the provider.
    if (startIso) {
      try {
        var start = new Date(startIso);
        if (!isNaN(start.getTime())) {
          var dd = new Date(start);
          dd.setDate(start.getDate() + i);
          day.dateLabel = MONTHS[dd.getMonth()] + ' ' + dd.getDate();
        }
      } catch (_) {}
    }

    // Next-morning outlook: the weather around the NEXT day's sunrise (the
    // campers wake to it). Uses that day's own hourly row nearest to its
    // real sunrise. A day with no following morning in the horizon states THAT
    // (the card keeps the same rows as its neighbours), and a following morning
    // the payload does not cover states the missing forecast.
    day.nextDayExists = i + 1 < horizon.length;
    var nextW = horizon[i + 1];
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
    var low = _pgOvernightLow(horizon, i, day);
    if (low) {
      day.lowTemp = low.temp;
      day.lowAtMin = low.atMin;
    }

    // Per-day pill = rounded average of this day's six quality metrics
    // (same model the active factors breakdown uses), so the itinerary
    // score and the factor bars always tell one story.
    day.score = _pgFactorMetrics(day, _activeSurface).avg;

    days.push(day);
  }

  if (!days.length) {
    days.hasLive = false;
    return days;
  }
  // Expose the trip start date to render helpers — the bug-card
  // tick-season gate must use the TRIP's own month, not today's.
  days._tripStartIso = startIso || null;
  days.hasLive = true;
  return days;
}

// ── State ────────────────────────────────────────────────────────
var __pgFullModalEl = null;
var __pgFullModalTrigger = null;
var _activeDayIndex = 0; // active itinerary row (0 = first trip day)
var _activeRotation = 160; // replaced by the active day's optimal heading on first open
var _pgRotationInitialized = false; // applied once from the day's optimal heading
var _activeShelter = 'normal'; // 'bivy', 'tarp', 'normal', 'big'
// The user's OWN shelter when one came from the Gear Closet (the picker's badge
// names it; the CAD still draws the nearest kit). Empty = a built-in kit.
var _activeShelterModel = '';
var _pgShelterUserTouched = false; // user changed the shelter picker by hand
var _activeSurface = 'rocky'; // 'rocky', 'grass', 'river', 'shale', 'dirt'
var _activeTimeOfDay = 20.0; // 0-24 (re-seeded to the day's camp hour on first open)
var _pgTimeInitialized = false; // first-open default comes from the real sunset
var _pgTimeUserTouched = false; // user dragged the slider / chose a preset
var _pgRotationUserTouched = false; // user dragged the heading slider
var _pgDayUserTouched = false; // user picked an itinerary day
var _showWindlines = true;
var _showCelestial = true;
var _showHazards = true;
// The simulator ships EXPANDED; collapsing it is a user choice that persists
// with the other selections (user request: "persist it").
var _pgSimOpen = true;

// ── Persisted user selections ──────────────────────────────────────
// Shelter + surface scenario + layer toggles survive panel close/reload
// (user request: "persist selected options (shelter, scenario, etc)"), and so
// do the day / time / rotation once the USER has moved them (user request:
// "all the selections in the pitch guide should be preserved"). The
// distinction matters: a value still seeded from the trip is NOT written, so a
// new trip still opens on its own sunset and optimal heading.
var _PG_PREFS_KEY = 'td_pitch_guide_prefs';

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
      var prefs = {
        surface: _activeSurface,
        shelter: _activeShelter,
        simOpen: _pgSimOpen,
        layers: { wind: _showWindlines, sun: _showCelestial, hazards: _showHazards }
      };
      // Only a selection the user MADE is preserved: an untouched value still
      // belongs to the trip, and pinning it would freeze today's sunset onto
      // every future trip.
      if (_pgTimeUserTouched) prefs.time = _activeTimeOfDay;
      if (_pgRotationUserTouched) prefs.rotation = _activeRotation;
      if (_pgDayUserTouched) prefs.dayIndex = _activeDayIndex;
      if (_activeShelterModel) prefs.shelterModel = _activeShelterModel;
      // Whether the SHELTER was chosen by hand decides if the closet default may
      // take over on the next open.
      if (_pgShelterUserTouched) prefs.shelterTouched = true;
      window.localStorage.setItem(_PG_PREFS_KEY, JSON.stringify(prefs));
    }
  } catch (_) { /* storage full/blocked — non-fatal */ }
}

// Restore persisted selections once at module load (validated against the
// scenario/kits keys so a stale pref never produces an unknown surface).
(function () {
  try {
    var p = _pgReadPrefs();
    if (p.surface && SURFACE_SCENARIOS[p.surface]) _activeSurface = p.surface;
    if (p.shelter && SHELTER_KITS[p.shelter]) _activeShelter = p.shelter;
    if (typeof p.shelterModel === 'string') _activeShelterModel = p.shelterModel;
    if (p.shelterTouched === true) _pgShelterUserTouched = true;
    if (typeof p.simOpen === 'boolean') _pgSimOpen = p.simOpen;
    // A restored day/time/rotation counts as USER-CHOSEN: the flags keep the
    // mount's first-open seeding from overwriting what the user left behind.
    if (typeof p.time === 'number' && isFinite(p.time) && p.time >= 0 && p.time <= 24) {
      _activeTimeOfDay = p.time; _pgTimeUserTouched = true; _pgTimeInitialized = true;
    }
    if (typeof p.rotation === 'number' && isFinite(p.rotation)) {
      _activeRotation = ((p.rotation % 360) + 360) % 360; _pgRotationUserTouched = true; _pgRotationInitialized = true;
    }
    if (typeof p.dayIndex === 'number' && isFinite(p.dayIndex) && p.dayIndex >= 0) {
      _activeDayIndex = Math.floor(p.dayIndex); _pgDayUserTouched = true;
    }
    if (p.layers && typeof p.layers === 'object') {
      if (typeof p.layers.wind === 'boolean') _showWindlines = p.layers.wind;
      if (typeof p.layers.sun === 'boolean') _showCelestial = p.layers.sun;
      if (typeof p.layers.hazards === 'boolean') _showHazards = p.layers.hazards;
    }
  } catch (_) { /* keep defaults */ }
})();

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
  cur = cur || {};
  var waterVisible = _showHazards && _activeSurface === 'river';
  var leeVisible = _activeSurface === 'rocky' || _activeSurface === 'shale';
  var boulderVisible = _activeSurface === 'rocky' || _activeSurface === 'shale' || _activeSurface === 'dirt';
  var treesVisible = _activeSurface === 'grass';
  // Honest captions: blueprint terrain labels describe the chosen surface
  // scenario — never fabricated elevation values for the trip's site.
  var canvasLbl = PG_CANVAS_LABELS[_activeSurface] || PG_CANVAS_LABELS.rocky;
  var surfName = _pgSurfT(_activeSurface, 'label', (SURFACE_SCENARIOS[_activeSurface] || SURFACE_SCENARIOS.rocky).label);
  var ariaWind = (typeof cur.windSpeed === 'number' && cur.windDir)
    ? _pgT('widget.pitch.canvasAriaWind', 'Wind {dir} {speed}, gusts {gust}. ', {
        dir: cur.windDir || '—',
        speed: cur.windSpeed + ' km/h',
        gust: (cur.gust != null ? cur.gust : '—') + (cur.gust != null ? ' km/h' : '')
      })
    : '';
  var ariaSummary = _pgT('widget.pitch.canvasAria', 'Campsite blueprint: {surface} scenario. {wind}Tent heading {deg} degrees.', { surface: surfName, wind: ariaWind, deg: _activeRotation });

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
        '<text x="80" y="350" fill="#fbbf24" font-size="10" font-weight="700">' + _pgT('widget.pitch.cv.lnt', '🛡️ 200ft / 60m LNT Water Buffer (No Pitch Zone)') + '</text>' +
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
          '<text x="35" y="-5" fill="#f8fafc" font-size="11" font-weight="900" text-anchor="middle">' + _pgT('widget.pitch.cv.boulder', '🪨 BOULDER WINDBREAK') + '</text>' +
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
          '<text x="0" y="-30" fill="#fca5a5" font-size="8" font-weight="700" text-anchor="middle">' + _pgT('widget.pitch.cv.branchDrop', '⚠️ Branch Drop Radius') + '</text>' +
        '</g>' +
      '</g>' +

      // 7. Rotating shelter geometry (anchor follows the surface scenario)
      '<g id="pgInteractiveTent" transform="translate(' + tentAnchor.x + ', ' + tentAnchor.y + ') rotate(' + _activeRotation + ')">' +
        _pgRenderShelterCad(_activeShelter) +
      '</g>' +

      // Upright annotations (orbit the anchor as the tent rotates)
      '<g id="pgAnnotDoor" transform="translate(' + tentAnchor.x + ', ' + (tentAnchor.y - 85) + ')">' +
        '<rect x="-42" y="-12" width="84" height="22" rx="4" fill="rgba(14,116,144,0.95)" stroke="#22d3ee" stroke-width="1.5"/>' +
        '<text x="0" y="3" fill="#ffffff" font-size="9" font-weight="800" text-anchor="middle">' + _pgT('widget.pitch.cv.door', '🚪 SHELTERED DOOR') + '</text>' +
      '</g>' +
      '<g id="pgAnnotWindward" transform="translate(' + tentAnchor.x + ', ' + (tentAnchor.y + 85) + ')">' +
        '<rect x="-48" y="-10" width="96" height="20" rx="4" fill="rgba(153,27,27,0.95)" stroke="#f87171" stroke-width="1.5"/>' +
        '<text x="0" y="4" fill="#fca5a5" font-size="8" font-weight="800" text-anchor="middle">' + _pgT('widget.pitch.cv.windward', '🛡️ WINDWARD BEVEL') + '</text>' +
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

// ── Derived quality factors (live conditions × chosen scenario) ─────
// Honest estimates: every numeric metric below is computed from the day's
// forecast values and the surface scenario the user picked — nothing is
// canned per-day flavor. The factors section is labeled as an estimate.
// The itinerary pill (day.score) is the rounded average of these six
// metrics, so the panel's score and its factor breakdown always agree.
function _pgFactorMetrics(day, surfaceKey) {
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

  var factors = { wind: windScore, shelter: shelterScore, ground: groundScore, drainage: drainageScore, condensation: condScore, lnt: lntScore };
  var sum = 0;
  for (var fk in factors) sum += factors[fk];
  return { factors: factors, avg: Math.round(sum / 6) };
}

function _pgDerivedAnalysis(day, surfaceKey) {
  var w = (day && typeof day.windSpeed === 'number') ? day.windSpeed : 0;
  var g = (day && typeof day.gust === 'number') ? day.gust : null;
  var t = (day && typeof day.temp === 'number') ? day.temp : 10;
  var r = (day && typeof day.rain === 'number') ? day.rain : 0;
  var m = (day && typeof day.moonIllum === 'number') ? day.moonIllum : null;
  var gDelta = (g != null && g > w) ? (g - w) : 0;
  var fm = _pgFactorMetrics(day, surfaceKey);

  // ── Derived tactical advice (risk-ordered, honest conditions copy) ──
  var advice = [];
  function pushAdvice(sev, item) { advice.push({ sev: sev, item: item }); }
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
  return '<div class="pg-env-sub pg-env-sub--tick"><span aria-hidden="true">🕷️</span> ' + _pgEsc(title + '. ' + sub) + '</div>';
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
    { hour: _pgRoundHalf(rise), ico: '🌅', key: 'widget.pitch.time.dawn', fallback: 'Dawn' },
    { hour: _pgRoundHalf(golden), ico: '🌇', key: 'widget.pitch.time.golden', fallback: 'Golden' },
    { hour: _pgRoundHalf(set + 0.5), ico: '🏕️', key: 'widget.pitch.time.camp', fallback: 'Camp' },
    { hour: _pgRoundHalf(Math.max(night, set + 1.5)), ico: '🌙', key: 'widget.pitch.time.night', fallback: 'Night' }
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
function _pgOvernightLow(horizon, i, day) {
  var wd = horizon[i];
  var nextW = horizon[i + 1];
  if (!wd || !Array.isArray(wd.hourly) || !wd.hourly.length) return null;
  if (day == null || day.sunsetMin == null) return null;
  var nextSun = nextW ? _pgSunWindow(nextW) : null;
  if (!nextSun || nextSun.riseMin == null) return null;

  var bestTemp = null;
  var bestMin = null;
  function considerRow(row) {
    if (!row || typeof row.dt !== 'number') return;
    var slot = (row.slot) ? row.slot : row;
    if (!slot || typeof slot.temp !== 'number') return;
    var minute = _pgMinutesOfDay(new Date(row.dt * 1000));
    if (bestTemp == null || slot.temp < bestTemp) {
      bestTemp = slot.temp;
      bestMin = minute;
    }
  }

  // This day's evening rows from sunset to midnight.
  for (var a = 0; a < wd.hourly.length; a++) {
    var hs = wd.hourly[a];
    if (hs && typeof hs.dt === 'number' &&
        _pgMinutesOfDay(new Date(hs.dt * 1000)) >= day.sunsetMin) {
      considerRow(hs);
    }
  }
  // The next day's pre-dawn rows up to its sunrise.
  if (nextW && Array.isArray(nextW.hourly)) {
    for (var b = 0; b < nextW.hourly.length; b++) {
      var hs2 = nextW.hourly[b];
      if (hs2 && typeof hs2.dt === 'number' &&
          _pgMinutesOfDay(new Date(hs2.dt * 1000)) <= nextSun.riseMin) {
        considerRow(hs2);
      }
    }
  }
  if (bestTemp == null) return null;
  return { temp: Math.round(bestTemp), atMin: bestMin };
}

// Night forecast block for a timeline day card — labeled pills that say
// WHAT each value is (wind / gusts / temp / rain), WHEN it applies (the
// camp hour, i.e. sunset + 30 min), plus the night's moon illumination,
// the overnight low, and the next-morning (sunrise) outlook.
function _pgNightHtml(d) {
  var windW = _pgEsc(_pgT('widget.pitch.night.wind', 'Wind'));
  var gustW = _pgEsc(_pgT('widget.pitch.night.gusts', 'Gusts'));
  var tempW = _pgEsc(_pgT('widget.pitch.night.temp', 'Temp'));
  var rainW = _pgEsc(_pgT('widget.pitch.night.rain', 'Rain'));
  var campTag = (d.campMin != null)
    ? _pgT('widget.pitch.night.campAt', 'Camp {t}', { t: _pgClock(d.campMin) })
    : _pgT('widget.pitch.night.daySum', 'Day summary');

  var row = '<div class="pg-night">' +
    '<div class="pg-night-row">' +
      '<span class="pg-night-tag">🏕️ ' + _pgEsc(campTag) + '</span>' +
      '<span class="pg-night-chip">💨 ' + windW + ' ' + d.windSpeed + ' km/h' + (d.windDir ? ' ' + _pgEsc(d.windDir) : '') + '</span>' +
      (d.gust != null ? '<span class="pg-night-chip">🌬️ ' + gustW + ' ' + d.gust + ' km/h</span>' : '') +
      '<span class="pg-night-chip">🌡️ ' + tempW + ' ' + d.temp + '°C</span>' +
      '<span class="pg-night-chip">🌧️ ' + rainW + ' ' + d.rain + '%</span>' +
    '</div>';

  // ── The same FIELDS on every day card (user report: "if multiple days, we
  // need to display the same fields. currently we show more info in the day 1
  // than in day 2"). Each of the three rows always renders; a value the payload
  // does not cover says so in place, rather than deleting the row and leaving
  // two cards that cannot be compared. Nothing is ever invented: a missing
  // reading is a placeholder, never a zero.
  row += '<div class="pg-night-row">' +
    '<span class="pg-night-tag">❄️ ' + _pgEsc(_pgT('widget.pitch.night.lowTag', 'Overnight low')) + '</span>' +
    ((d.lowTemp != null && d.lowAtMin != null)
      ? '<span class="pg-night-chip pg-night-chip--low">' + d.lowTemp + '°C · ' + _pgClock(d.lowAtMin) + '</span>'
      : '<span class="pg-night-chip pg-night-chip--none">' + _pgEsc(_pgT('widget.pitch.night.noData', 'No hourly forecast')) + '</span>') +
  '</div>';

  row += '<div class="pg-night-row">' +
    '<span class="pg-night-chip pg-night-chip--moon">' + (d.moon ? (d.moonEmoji || '🌙') + ' ' +
      _pgEsc(_pgT('widget.pitch.night.moonLabel', 'Moon · {m}', { m: d.moon })) : '🌙 ' +
      _pgEsc(_pgT('widget.pitch.env.moonNone', 'No lunar data — phase is not shown'))) +
    '</span>' +
  '</div>';

  row += '<div class="pg-night-row">' +
    '<span class="pg-night-tag">🌅 ' + _pgEsc(d.amMin != null
      ? _pgT('widget.pitch.night.morning', 'Dawn {t}', { t: _pgClock(d.amMin) })
      : _pgT('widget.pitch.night.morningNext', 'Next morning')) + '</span>' +
    ((d.amWind != null && d.amTemp != null)
      ? '<span class="pg-night-chip">💨 ' + windW + ' ' + d.amWind + ' km/h' + (d.amWindDir ? ' ' + _pgEsc(d.amWindDir) : '') + '</span>' +
        '<span class="pg-night-chip">🌡️ ' + tempW + ' ' + d.amTemp + '°C</span>' +
        '<span class="pg-night-chip">🌧️ ' + rainW + ' ' + (d.amRain != null ? d.amRain : 0) + '%</span>'
      : '<span class="pg-night-chip pg-night-chip--none">' +
        _pgEsc(d.nextDayExists
          ? _pgT('widget.pitch.night.noData', 'No hourly forecast')
          : _pgT('widget.pitch.night.tripEnds', 'Trip ends — no later morning')) + '</span>') +
  '</div>';

  return row + '</div>';
}

function _pgBuildHtml() {
  var days = _pgGetItineraryDays();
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
        _pgNightHtml(d) +
      '</button>';
  }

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
  // The SCENARIO decides whether the water card has a second line at all: a
  // scene whose copy is a water-carry instruction carries no sub (falling back
  // to the resolved key would print the key itself, see _pgT).
  var waterSubText = surface.env.waterSub
    ? _pgSurfT(surfKey, 'waterSub', surface.env.waterSub)
    : '';
  var envHtml = '' +
    '<div class="pg-env-card"><div class="pg-env-label">' + _pgT('widget.pitch.env.terrain', 'Terrain & Surface') + '</div>' +
      '<div id="pgEnvTerrain" class="pg-env-val"><span>' + ((window.UL_ICONS || {}).svgMountain || '') + '</span> ' + _pgEsc(_pgSurfT(surfKey, 'terrain', surface.env.terrain)) + '</div>' +
      '<div id="pgEnvTerrainSub" class="pg-env-sub">' + _pgEsc(_pgSurfT(surfKey, 'terrainSub', surface.env.terrainSub)) + '</div></div>' +
    // Water proximity states the SOURCE only (user request: "remove the water
    // recommendation"): a scene whose sub line is a water-carry instruction
    // renders no sub line, while genuine site guidance (the LNT setback) still
    // reads. The recommendation itself belongs to the trip's hydration surface,
    // which is the surface that can see the plan.
    '<div class="pg-env-card"><div class="pg-env-label">' + _pgT('widget.pitch.env.water', 'Water Proximity') + '</div>' +
      '<div id="pgEnvWater" class="pg-env-val"><span>💧</span> ' + _pgEsc(_pgSurfT(surfKey, 'water', surface.env.water)) + '</div>' +
      (waterSubText
        ? '<div id="pgEnvWaterSub" class="pg-env-sub">' + _pgEsc(waterSubText) + '</div>'
        : '') +
      '</div>' +
    '<div class="pg-env-card"><div class="pg-env-label">' + _pgT('widget.pitch.env.moon', 'Overnight Moon') + '</div>' +
      '<div id="pgEnvMoon" class="pg-env-val"><span>' + (cur.moonEmoji || '🌙') + '</span> ' + _pgEsc(cur.moon || '—') + '</div>' +
      '<div class="pg-env-sub">' + moonSub + '</div></div>' +
    '<div class="pg-env-card"><div class="pg-env-label">' + _pgT('widget.pitch.env.bugs', 'Bug Activity') + '</div>' +
      '<div id="pgEnvBugs" class="pg-env-val" style="color:' + bug.color + ';"><span>🦟</span> ' + _pgEsc(bug.label) + '</div>' +
      '<div id="pgEnvBugsSub" class="pg-env-sub">' + _pgEsc(bug.sub) + '</div>' + tickLineHtml + '</div>';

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

  // ── The user's own shelters in the picker ────────────────────────────
  // The closet list is read once per render (it is a localStorage/GearRepository
  // read, not a network call) and its PACKED member is badged, so the picker
  // states which shelter the trip is actually carrying (user request).
  var closetShelters = _pgClosetShelters();
  var activeClosetName = '';
  for (var csi = 0; csi < closetShelters.length; csi++) {
    if (_pgGearKey(closetShelters[csi].name) === _pgGearKey(_activeShelterModel)) activeClosetName = closetShelters[csi].name;
  }
  var closetShelterOptionsHtml = closetShelters.map(function (sh) {
    var sel = (activeClosetName && _pgGearKey(sh.name) === _pgGearKey(activeClosetName)) ? ' selected' : '';
    return '<option value="closet:' + _pgEsc(sh.name) + '"' + sel + '>'
      + '🎒 ' + _pgEsc(sh.name) + (sh.weight ? ' · ' + sh.weight + 'g' : '')
      + (sh.packed ? ' · ' + _pgT('widget.pitch.shelterPacked', 'PACKED') : '') + '</option>';
  }).join('');
  var packedClosetShelter = null;
  for (var psi = 0; psi < closetShelters.length; psi++) {
    if (closetShelters[psi].packed) { packedClosetShelter = closetShelters[psi]; break; }
  }
  var shelterBadgeHtml = packedClosetShelter
    ? '<span class="pg-shelter-badge" id="pgShelterBadge" title="'
      + _pgEsc(_pgT('widget.pitch.shelterBadgeTip', 'Packed in this trip\u2019s gear list: {name}', { name: packedClosetShelter.name }))
      + '">✓ ' + _pgEsc(_pgT('widget.pitch.shelterPacked', 'PACKED')) + '</span>'
    : '';

  var simControls = '' +
    '<div class="pg-sim-controls">' +
      syncBadge +
      // Shelter picker: the four CAD kits PLUS the user's own Gear Closet
      // shelters (user request — see _pgClosetShelters). A closet option is
      // selected when it IS the active model, so the built-in kits and the real
      // shelters can never both read as chosen; the packed one is badged.
      '<div class="pg-picker">' +
        '<span class="pg-picker-label">⛺ ' + _pgT('widget.pitch.shelter', 'Shelter') + '</span>' +
        shelterBadgeHtml +
        '<select id="pgShelterSelect" aria-label="' + _pgT('widget.pitch.shelterAria', 'Shelter model') + '">' +
          closetShelterOptionsHtml +
          '<option value="bivy"' + (!_activeShelterModel && _activeShelter === 'bivy' ? ' selected' : '') + '>🛌 ' + _pgT('widget.pitch.optShelter.bivy', 'Bivy · 420g') + '</option>' +
          '<option value="tarp"' + (!_activeShelterModel && _activeShelter === 'tarp' ? ' selected' : '') + '>🌲 ' + _pgT('widget.pitch.optShelter.tarp', 'Tarp · 280g') + '</option>' +
          '<option value="normal"' + (!_activeShelterModel && _activeShelter === 'normal' ? ' selected' : '') + '>⛺ ' + _pgT('widget.pitch.optShelter.normal', 'Normal Tent (Lanshan 1 Pro) · 740g') + '</option>' +
          '<option value="big"' + (!_activeShelterModel && _activeShelter === 'big' ? ' selected' : '') + '>🏕️ ' + _pgT('widget.pitch.optShelter.big', 'Big Dome · 2,400g') + '</option>' +
        '</select>' +
      '</div>' +
      '<div class="pg-picker">' +
        '<span class="pg-picker-label">🏔️ ' + _pgT('widget.pitch.surface', 'Surface') + '</span>' +
        '<select id="pgSurfaceSelect" aria-label="' + _pgT('widget.pitch.surfaceAria', 'Campsite surface scenario') + '">' +
          '<option value="rocky"' + (_activeSurface === 'rocky' ? ' selected' : '') + '>🪨 ' + _pgSurfT('rocky', 'label', 'Rocky Terrain') + '</option>' +
          '<option value="grass"' + (_activeSurface === 'grass' ? ' selected' : '') + '>🌿 ' + _pgSurfT('grass', 'label', 'Alpine Grass') + '</option>' +
          '<option value="river"' + (_activeSurface === 'river' ? ' selected' : '') + '>🏞️ ' + _pgSurfT('river', 'label', 'Riverbank Gravel') + '</option>' +
          '<option value="shale"' + (_activeSurface === 'shale' ? ' selected' : '') + '>⛰️ ' + _pgSurfT('shale', 'label', 'Shale Slope') + '</option>' +
          '<option value="dirt"' + (_activeSurface === 'dirt' ? ' selected' : '') + '>🏜️ ' + _pgSurfT('dirt', 'label', 'Exposed Dirt') + '</option>' +
        '</select>' +
      '</div>' +
      '<div class="pg-overflow">' +
        '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" id="pgBtnLayerOverflow" aria-haspopup="true" aria-expanded="false">' +
          '<span aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span> ' + _pgT('widget.pitch.layers', 'Layers') + ' ▾' +
        '</button>' +
        '<div class="pg-overflow-dropdown pg-overflow-down" id="pgLayersDropdown">' +
          '<button type="button" class="pg-overflow-item' + (_showWindlines ? ' active' : '') + '" id="pgToggleWind"><span>💨</span> ' + _pgT('widget.pitch.layer.wind', 'Windlines') + '</button>' +
          '<button type="button" class="pg-overflow-item' + (_showCelestial ? ' active' : '') + '" id="pgToggleSun"><span>☀️/🌙</span> ' + _pgT('widget.pitch.layer.sun', 'Sun & Moon') + '</button>' +
          '<button type="button" class="pg-overflow-item' + (_showHazards ? ' active' : '') + '" id="pgToggleHazards"><span>⚠️</span> ' + _pgT('widget.pitch.layer.lnt', 'LNT Buffers') + '</button>' +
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
    return '<button type="button" class="pg-overflow-item' + (near ? ' active' : '') + '" data-pg-time="' + spec.hour + '" aria-pressed="' + (near ? 'true' : 'false') + '"><span aria-hidden="true">' + spec.ico + '</span> ' + _pgT(spec.key, spec.fallback) + '</button>';
  }
  var timeMenu = '' +
    '<div class="pg-overflow pg-time-overflow">' +
      '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" id="pgBtnTimeOverflow" aria-haspopup="true" aria-expanded="false">' +
        '<span aria-hidden="true" id="pgTimeMenuIco">' + ((window.UL_ICONS || {}).svgCamp || '') + '</span> ' + _pgT('widget.pitch.timeMenu', 'Time of day') + ' ▾' +
      '</button>' +
      '<div class="pg-overflow-dropdown pg-overflow-down" id="pgTimeDropdown">' +
        timeSpecs.map(timePresetItem).join('') +
      '</div>' +
    '</div>';

  var presetsMenu = '' +
    '<button type="button" class="pg-overflow-item" id="pgAimSunrise"><span>🌅</span> ' + _pgT('widget.pitch.aimSunrise', 'Aim Door at Sunrise') + '</button>' +
    '<button type="button" class="pg-overflow-item" id="pgAimSunset"><span>🌇</span> ' + _pgT('widget.pitch.aimSunset', 'Aim Door at Sunset') + '</button>' +
    '<div class="pg-overflow-sep"></div>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="storm"><span>⛈️</span> ' + _pgT('widget.pitch.preset.storm', 'Storm Pitch (Low Taper)') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="vent"><span>' + ((window.UL_ICONS || {}).svgWind || '') + '️</span> ' + _pgT('widget.pitch.preset.vent', 'High Airflow Breezeway') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="scenic"><span>' + ((window.UL_ICONS || {}).svgMountain || '') + '</span> ' + _pgT('widget.pitch.preset.scenic', 'Scenic Valley View') + '</button>' +
    '<button type="button" class="pg-overflow-item" data-pg-preset="perpendicular"><span>⚠️</span> ' + _pgT('widget.pitch.preset.perp', 'Crosswind Warning Check') + '</button>';

  return '' +
    '<div class="pg-panel-wrap">' +
      demoBanner +
      '<div class="pg-timeline-ribbon">' + timelineHtml + '</div>' +

      // Collapsible simulator (user request: "pg-sim-container needs a
      // collapsable / expandable toggle (other sections of the view also got
      // the same toggle, so copy the style of those) . persist it"). The head
      // keeps the title + tools; only the sim BODY (time bar, canvas, slider
      // strip) folds, and the state rides the prefs key with the other
      // persisted selections. `.collapsed` ships on the container so the
      // first paint is already folded for a user who left it closed.
      '<div class="pg-sim-container' + (_pgSimOpen ? '' : ' collapsed') + '">' +
        '<div class="pg-sim-head">' +
          '<button type="button" class="pg-sim-title-btn" id="pgSimToggle" aria-expanded="' + (_pgSimOpen ? 'true' : 'false') + '" aria-controls="pgSimBody">' +
            '<span class="pg-sim-ico" aria-hidden="true">🧭</span>' +
            '<span class="pg-sim-title-group">' +
              '<span class="pg-sim-title">' + _pgT('widget.pitch.sim.title', 'Interactive Campsite Blueprint & Aerodynamic Field') + '</span>' +
              '<span class="pg-sim-sub">' + _pgT('widget.pitch.sim.subtitle', 'Top-down campsite vector map · Upright clean labels · Sun & Moon lighting') + '</span>' +
            '</span>' +
            '<span class="pg-caret" aria-hidden="true">▼</span>' +
          '</button>' +
          simControls +
        '</div>' +
        '<div class="pg-sim-body" id="pgSimBody">' +

        // Time of day bar
        '<div class="pg-time-bar">' +
          '<div class="pg-time-badge"><span id="pgTimeIcon">' + ((window.UL_ICONS || {}).svgCamp || '') + '</span><span id="pgTimeText">20:00 (Camp Pitch)</span></div>' +
          '<input type="range" id="pgTimeSlider" class="time-slider" min="0" max="24" step="0.5" value="' + _activeTimeOfDay + '" aria-label="' + _pgT('widget.pitch.timeAria', 'Time of day') + '">' +
          timeMenu +
        '</div>' +

        // Canvas with HUDs
        '<div class="pg-canvas-wrap" id="pgCanvasWrap">' +
          '<div class="pg-hud-tl">' +
            '<div class="pg-hud-label">' + _pgT('widget.pitch.hud.wind', 'WIND SOURCE & GUSTS') + '</div>' +
            '<div class="pg-hud-value pg-hud-value--wind" id="pgHudWind">' + _pgEsc(cur.windDir) + ' (' + cur.windDeg + '°) · ' + cur.windSpeed + ' km/h' + (cur.gust != null ? ' · gusts ' + cur.gust + ' km/h' : '') + '</div>' +
            '<div class="pg-hud-sub" id="pgHudLoc">' + _pgEsc(cur.campName) + (cur.elev ? ' · ' + _pgEsc(cur.elev) : '') + '</div>' +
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

          '<div class="pg-hud-bl" id="pgCelestialHud">' +
            '<span class="pg-hud-cel-sun" id="pgHudSun">☀️ Sun: —</span>' +
            '<span class="pg-hud-cel-sep" aria-hidden="true">|</span>' +
            '<span class="pg-hud-cel-moon" id="pgHudMoon">🌙 Moon: ' + _pgEsc(cur.moon || '—') + '</span>' +
          '</div>' +

          '<div class="pg-hud-br" id="pgStakingHud">' +
            '<button type="button" class="pg-staking-head" id="pgStakingHudHead" aria-expanded="false">' +
              '<span aria-hidden="true">📌</span><span>' + _pgT('widget.pitch.stakingKit', 'Staking & Guyline Kit') + '</span>' +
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
          '<button type="button" class="ul-cta ul-cta--primary ul-cta--sm pg-tool-btn" id="pgBtnAutoAlign"><span aria-hidden="true">⚡</span> ' + _pgT('widget.pitch.autoAlign', 'Auto-Align Wind') + ' (' + cur.optimalHeading + '° ' + _pgWindDirName(cur.optimalHeading) + ')</button>' +
          '<div class="pg-overflow">' +
            '<button type="button" class="ul-cta ul-cta--sm pg-tool-btn" id="pgBtnPresetOverflow" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">⚙️</span> ' + _pgT('widget.pitch.presets', 'Presets') + ' ▾</button>' +
            '<div class="pg-overflow-dropdown" id="pgPresetDropdown">' + presetsMenu + '</div>' +
          '</div>' +
        '</div>' +
        '</div>' +
      '</div>' +

      // Accordions
      '<div class="pg-accordion open" id="pgAccTactical">' +
        '<button type="button" class="pg-accordion-head" id="pgHeadTactical" aria-expanded="true" aria-controls="pgAccTactical">' +
          '<span class="pg-acc-head-main">' +
            '<span class="pg-accordion-title">🎯 ' + _pgT('widget.pitch.tactical', 'Tactical Pitch Recommendations') + '</span>' +
            '<span class="pg-advice-count" id="pgAdviceCount">' + _pgT('widget.pitch.tipsCount', '{n} TIPS', { n: adviceItems.length }) + '</span>' +
          '</span>' +
          '<span class="pg-caret" aria-hidden="true">▼</span>' +
        '</button>' +
        '<div class="pg-accordion-body">' +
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
          '<div class="pg-factors-note">' + _pgT('widget.pitch.factorNote', 'Estimated from the forecast plus your chosen surface — planning guidance, not a site survey.') + '</div>' +
          '<div class="pg-staking-summary">' +
            '<div class="pg-staking-sum-head"><span aria-hidden="true">📌</span> ' + _pgT('widget.pitch.stakingSpec', 'Staking Specifications') + '</div>' +
            '<div id="pgStakingSummary" class="pg-staking-sum-body">' + _pgKitT(_activeShelter) + '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      // Env context footer + scenario-honesty note
      '<div class="pg-env-grid">' + envHtml + '</div>' +
      '<p class="pg-sim-note">' + _pgT('widget.pitch.siteNote', 'Terrain, water and surface detail model the surface scenario you chose — combined with the live forecast, not a site survey.') + '</p>' +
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
  var days = _pgGetItineraryDays();
  var cur = days[_activeDayIndex] || days[0];
  _pgApplyHudWind(slotEl, cur, minsOfDay);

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
  var icon = '🏕️';

  if (minsOfDay < dawnStart || minsOfDay >= campEnd) {
    bandKey = 'night'; bandFallback = 'Night Sky'; icon = '🌙';
    ambient1 = 'rgba(4, 8, 18, 0.65)'; ambient2 = 'rgba(2, 4, 10, 0.75)'; canvasBg = '#0a1324';
  } else if (minsOfDay < morningEnd) {
    bandKey = 'dawn'; bandFallback = 'Dawn Sunrise'; icon = '🌅';
    ambient1 = 'rgba(251, 146, 60, 0.25)'; ambient2 = 'rgba(56, 189, 248, 0.15)'; canvasBg = '#1c2e4a';
  } else if (minsOfDay < goldenStart) {
    bandKey = 'midday'; bandFallback = 'Midday Sun'; icon = '☀️';
    ambient1 = 'rgba(255, 255, 255, 0.08)'; ambient2 = 'rgba(56, 189, 248, 0.05)'; canvasBg = '#22385c';
  } else if (minsOfDay < setMin) {
    bandKey = 'golden'; bandFallback = 'Golden Hour'; icon = '🌇';
    ambient1 = 'rgba(249, 115, 22, 0.35)'; ambient2 = 'rgba(168, 85, 247, 0.2)'; canvasBg = '#1f2a45';
  } else {
    bandKey = 'camp'; bandFallback = 'Camp Pitch'; icon = '🏕️';
    ambient1 = 'rgba(14, 25, 48, 0.35)'; ambient2 = 'rgba(7, 12, 24, 0.45)'; canvasBg = '#121f36';
  }
  var label = timeStr + ' (' + _pgT('widget.pitch.band.' + bandKey, bandFallback) + ')';

  var iconEl = slotEl.querySelector('#pgTimeIcon');
  var textEl = slotEl.querySelector('#pgTimeText');
  if (iconEl) iconEl.textContent = icon;
  if (textEl) textEl.textContent = label;
  // The collapsed time-menu trigger mirrors the current time band's icon.
  var menuIco = slotEl.querySelector('#pgTimeMenuIco');
  if (menuIco) menuIco.textContent = icon;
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
    sunStatus = _pgT('widget.pitch.sunAltitude', '☀️ Sun: Altitude {n}° ({side})', { n: Math.round(Math.sin(sunFrac * Math.PI) * 65), side: side });
  } else {
    sunStatus = _pgT('widget.pitch.sunBelow', '☀️ Sun: Below Horizon (Night)');
  }
  var moonText = (cur && cur.moon) ? cur.moon : (cur && cur.moonEmoji ? cur.moonEmoji : '—');
  var moonStatus;
  if (isMoonVisible) {
    moonStatus = _pgT('widget.pitch.moonVisible', '🌙 Moon: {m}', { m: moonText });
  } else if (moonText && moonText !== '—' && cur && cur.moon) {
    moonStatus = _pgT('widget.pitch.moonHidden', '🌙 Moon: {m} — below horizon', { m: moonText });
  } else {
    moonStatus = _pgT('widget.pitch.moonVisible', '🌙 Moon: {m}', { m: '—' });
  }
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

  var days = _pgGetItineraryDays();
  if (!days.hasLive || !days.length) {
    slotEl.innerHTML = '<div class="pg-panel-wrap pg-no-data" role="status" aria-live="polite">' +
      '<div class="pg-empty-title">' + _pgEsc(_pgT('widget.pitch.noData.title', 'Live pitch conditions unavailable')) + '</div>' +
      '<div class="pg-empty-body">' + _pgEsc(_pgT('widget.pitch.noData.body', 'Connect live weather data to evaluate wind, rain, and temperature at camp.')) + '</div>' +
    '</div>';
    return;
  }
  if (_activeDayIndex >= days.length) _activeDayIndex = 0;
  if (!_pgRotationInitialized) {
    _activeRotation = days[_activeDayIndex].optimalHeading;
    _pgRotationInitialized = true;
  }
  if (!_pgTimeInitialized) {
    _activeTimeOfDay = _pgCampHour(days[_activeDayIndex]);
    _pgTimeInitialized = true;
  }

  // Shelter default from the Gear Closet (user request: "the user´s shelter is
  // the one shown as default … if the user has packed a shelter in his gear
  // pack … that would be the one shown as default"). A shelter that has LEFT
  // the closet releases the picker back to the built-in kits, and a model the
  // user chose by hand is never replaced.
  var closetNow = _pgClosetShelters();
  if (_activeShelterModel) {
    var stillThere = false;
    for (var csm = 0; csm < closetNow.length; csm++) {
      if (_pgGearKey(closetNow[csm].name) === _pgGearKey(_activeShelterModel)) { stillThere = true; break; }
    }
    if (!stillThere) _activeShelterModel = '';
  }
  if (!_activeShelterModel && !_pgShelterUserTouched) {
    var closetDefault = _pgDefaultClosetShelter(closetNow);
    if (closetDefault) {
      _activeShelter = closetDefault.kit;
      _activeShelterModel = closetDefault.name;
    }
  }

  slotEl.innerHTML = _pgBuildHtml();

  // Day tabs
  var dayTabs = slotEl.querySelectorAll('[data-pg-day]');
  for (var i = 0; i < dayTabs.length; i++) {
    (function (idx) {
      dayTabs[idx].addEventListener('click', function () {
        _activeDayIndex = idx;
        _pgDayUserTouched = true;
        // A heading (or time) the user set by hand OUTLIVES a day switch, the
        // same rule the time already followed: only an untouched value is
        // re-seeded from the newly selected day.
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
      var val = String(e.target.value || '');
      _pgShelterUserTouched = true;
      if (val.indexOf('closet:') === 0) {
        // One of the user's OWN shelters: the CAD draws the nearest kit, and
        // the picker (plus the badge) keeps naming the real item.
        _activeShelterModel = val.slice('closet:'.length);
        _activeShelter = _pgShelterKitForName(_activeShelterModel);
      } else {
        _activeShelterModel = '';
        _activeShelter = val;
      }
      _pgWritePrefs();
      pitchGuidePanelMount(slotEl, props);
    });
  }

  // Surface scenario picker
  var surfaceSelect = slotEl.querySelector('#pgSurfaceSelect');
  if (surfaceSelect) {
    surfaceSelect.addEventListener('change', function (e) {
      _activeSurface = e.target.value;
      _activeRotation = days[_activeDayIndex].optimalHeading;
      _pgWritePrefs();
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

  // Time slider + collapsed preset menu
  var timeSlider = slotEl.querySelector('#pgTimeSlider');
  if (timeSlider) {
    timeSlider.addEventListener('input', function (e) {
      _pgTimeUserTouched = true;
      _pgSetTimeOfDay(slotEl, parseFloat(e.target.value));
    });
    // Commit (not every drag frame) so the persisted choice is what the user
    // left the slider on.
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

  // Simulator collapse — the same disclosure as the accordions above (native
  // button head, `.collapsed` on the container, caret rotation in CSS), plus
  // the persisted pref so the panel reopens the way the user left it.
  var simToggle = slotEl.querySelector('#pgSimToggle');
  var simBox = slotEl.querySelector('.pg-sim-container');
  if (simToggle && simBox) {
    simToggle.addEventListener('click', function () {
      var collapsed = simBox.classList.toggle('collapsed');
      _pgSimOpen = !collapsed;
      if (simToggle.setAttribute) simToggle.setAttribute('aria-expanded', _pgSimOpen ? 'true' : 'false');
      _pgWritePrefs();
    });
  }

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
