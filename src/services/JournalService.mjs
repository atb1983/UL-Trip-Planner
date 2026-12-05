/**
 * JournalService.mjs — Shared state, validation, and storage schema for Trip Journal.
 * =================================================================================
 *
 * Provides:
 *   - Versioned localStorage persistence ('td_active_trip_journal', schema v1)
 *   - Migration from legacy schema formats
 *   - Clean default day state (no fake hardcoded numbers)
 *   - Trip-level metadata (editable tripName, tripDesc, tripPhotoUrl)
 *   - Metric parsing and validation helpers
 *   - Stable ID generation for timeline moments and external links
 */

'use strict';

import { effortGrade } from './EffortGrade.mjs';

var STORAGE_KEY = 'td_active_trip_journal';
// Canonical destination for Active-Trip quick notes. This key belongs to
// ActiveTripView (AT_JOURNAL_NOTES_KEY); JournalService only ever migrates a
// legacy array OUT of its own key and into it, and never reads it back.
var LEGACY_NOTES_KEY = 'td_active_trip_journal_notes';
var CURRENT_SCHEMA_VERSION = 1;

/**
 * The intake log's entry shape, bounded.
 *
 * `kind`, `amountMl` and `label` are OPTIONAL and additive — the log grows a
 * day's shape rather than changing it, so a document written before the log
 * existed keeps working and an entry without a kind renders like any moment.
 * Nothing here invents calories: the app does not know a snack's energy.
 */
function _normalizeIntake(list) {
  var out = [];
  if (!Array.isArray(list)) return out;
  for (var i = 0; i < list.length && i < 200; i++) {
    var raw = list[i];
    if (!raw || typeof raw !== 'object') continue;
    var entry = {
      id: String(raw.id || generateId('intake')),
      // Stored data keeps the time it has; a missing one stays blank rather
      // than being rewritten to "now" every time the day is read.
      time: _intakeTime(raw.time, false),
    };
    if (raw.kind === 'water' || raw.kind === 'food') entry.kind = raw.kind;
    var ml = Number(raw.amountMl);
    if (isFinite(ml) && ml > 0) entry.amountMl = Math.min(5000, Math.round(ml));
    var label = String(raw.label == null ? '' : raw.label).replace(/\s+/g, ' ').trim();
    if (label) entry.label = label.slice(0, 120);
    var source = String(raw.source == null ? '' : raw.source).replace(/\s+/g, ' ').trim();
    if (source) entry.source = source.slice(0, 40);
    // A COUNTED ROW'S SERVINGS (user report 2026-12-05: tapping a x2 meal row
    // updated nothing). `units` survived `appendIntake` but not this normaliser,
    // so every re-read of the day dropped the count and the row went back to
    // looking untouched. Bounded like the other amounts; a non-count carries
    // none, so the key is absent rather than 0.
    var units = Number(raw.units);
    if (isFinite(units) && units > 0) entry.units = Math.min(99, Math.round(units));
    out.push(entry);
  }
  return out;
}

/** 'HH:MM', or the current local time when the caller did not state one. */
function _intakeTime(value, allowNow) {
  var s = String(value == null ? '' : value).trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return s;
  if (allowNow === false) return '';
  var d = new Date();
  var hh = d.getHours();
  var mm = d.getMinutes();
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
}

/**
 * Generates a unique stable ID.
 * @param {string} prefix
 * @returns {string}
 */
function generateId(prefix) {
  prefix = prefix || 'id';
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 7);
}

/**
 * Creates an empty, clean day data structure.
 * @param {string} dayKey - e.g. 'D0', 'D1'
 * @param {string} [title] - Optional title
 * @returns {object}
 */
function createEmptyDay(dayKey, title) {
  dayKey = dayKey || 'D0';
  return {
    title: title || '',
    rating: 0,
    mood: '',
    sleep: '',
    energy: '',
    crewMorale: '',
    crewNotes: '',
    distance: '',
    elevation: '',
    movingTime: '',
    avgPace: '',
    terrain: '',
    waterConsumed: '',
    electrolytes: '',
    springsFound: '',
    hydrationNotes: '',
    nutritionCalories: '',
    nutritionProtein: '',
    nutritionFoodKg: '',
    plannedWeight: '',
    actualWeight: '',
    gearDelta: '',
    gearNotes: '',
    predictedCondition: '',
    predictedMinTemp: '',
    predictedMaxTemp: '',
    actualCondition: '',
    actualMinTemp: '',
    actualMaxTemp: '',
    weatherNotes: '',
    links: [],
    notes: '',
    tags: [],
    moments: [],
    // The day's water/food CHECK-INS, in order. Additive: an entry may carry
    // only a time (the shape the old documents could have had), and a day with
    // no intake reads as an empty list — no migration, no new required field.
    intake: [],
    sectionsCollapsed: [],
    pitchGround: '',
    pitchWind: '',
    pitchNoise: '',
    pitchSleep: '',
    pitchNotes: '',
    // Fields the app seeded from the plan/forecast rather than the user
    // typing them (hydrateJournalFromTrip). Value = the seeded value, so
    // `day[field] !== day.prefilled[field]` means the user has since
    // corrected it. Completeness (sectionStatusForDay) must not count a
    // purely prefilled value as "logged" — the Weather and Hydration
    // sections used to open already ticked (audit 2026-09 J2).
    prefilled: {}
  };
}

/**
 * Migrates older journal storage schemas to current schema v1.
 * @param {object} raw
 * @returns {object}
 */
function migrateJournalState(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      version: CURRENT_SCHEMA_VERSION,
      tripName: '',
      tripDesc: '',
      tripPhotoUrl: '',
      activeDay: 'D0',
      days: { D0: createEmptyDay('D0') }
    };
  }

  var days = {};
  var rawDays = raw.days || {};
  var dayKeys = Object.keys(rawDays);
  if (dayKeys.length === 0) {
    dayKeys = ['D0'];
    rawDays.D0 = {};
  }

  for (var i = 0; i < dayKeys.length; i++) {
    var k = dayKeys[i];
    var src = rawDays[k] || {};
    var empty = createEmptyDay(k, src.title || '');

    empty.title = typeof src.title === 'string' ? src.title : '';
    empty.rating = typeof src.rating === 'number' ? src.rating : (parseFloat(src.rating) || 0);
    empty.mood = src.mood || '';
    empty.sleep = src.sleep || '';
    empty.energy = src.energy || '';
    empty.crewMorale = src.crewMorale || '';
    empty.crewNotes = src.crewNotes || '';
    empty.distance = src.distance || '';
    empty.elevation = src.elevation || '';
    empty.movingTime = src.movingTime || '';
    empty.avgPace = src.avgPace || '';
    empty.terrain = src.terrain || '';
    empty.waterConsumed = src.waterConsumed || '';
    empty.electrolytes = src.electrolytes || '';
    empty.intake = _normalizeIntake(src.intake);
    empty.springsFound = src.springsFound || '';
    empty.hydrationNotes = src.hydrationNotes || '';
    empty.nutritionCalories = src.nutritionCalories || '';
    empty.nutritionProtein = src.nutritionProtein || '';
    empty.nutritionFoodKg = src.nutritionFoodKg || '';
    empty.plannedWeight = src.plannedWeight || '';
    empty.actualWeight = src.actualWeight || '';
    empty.gearDelta = src.gearDelta || '';
    empty.gearNotes = src.gearNotes || '';

    // Weather migration
    empty.predictedCondition = src.predictedCondition || '';
    empty.predictedMinTemp = src.predictedMinTemp || '';
    empty.predictedMaxTemp = src.predictedMaxTemp || '';
    empty.actualCondition = src.actualCondition || src.weatherCondition || '';
    empty.actualMinTemp = src.actualMinTemp || '';
    empty.actualMaxTemp = src.actualMaxTemp || '';
    empty.weatherNotes = src.weatherNotes || '';

    // Arrays with stable IDs
    empty.notes = src.notes || '';
    empty.tags = Array.isArray(src.tags) ? src.tags.slice() : [];

    // Pitch & Camp Comfort (pitch plugin). These five fields were missing from
    // this copy list entirely, so createEmptyDay's '' values won on every read
    // and the next save persisted the blanks — the user's pitch answers could
    // never survive a reload (audit 2026-09 J13).
    empty.pitchGround = src.pitchGround || '';
    empty.pitchWind = src.pitchWind || '';
    empty.pitchNoise = src.pitchNoise || '';
    empty.pitchSleep = src.pitchSleep || '';
    empty.pitchNotes = src.pitchNotes || '';

    // Prefill provenance must survive a read, or the user's own values get
    // reclassified as app-seeded (and so uncounted) on every reload.
    empty.prefilled = (src.prefilled && typeof src.prefilled === 'object' && !Array.isArray(src.prefilled))
      ? src.prefilled : {};

    empty.moments = [];
    if (Array.isArray(src.moments)) {
      for (var m = 0; m < src.moments.length; m++) {
        var mom = src.moments[m];
        if (mom && typeof mom === 'object') {
          var mm = {
            id: mom.id || generateId('mom'),
            icon: mom.icon || '📍',
            text: mom.text || '',
            time: mom.time || ''
          };
          var mts = Number(mom.ts);
          if (isFinite(mts) && mts > 0) mm.ts = mts;
          var mca = Number(mom.createdAt);
          if (isFinite(mca) && mca > 0) mm.createdAt = mca;
          empty.moments.push(mm);
        }
      }
    }

    empty.links = [];
    if (Array.isArray(src.links)) {
      for (var l = 0; l < src.links.length; l++) {
        var lnk = src.links[l];
        if (lnk && typeof lnk === 'object') {
          empty.links.push({
            id: lnk.id || generateId('lnk'),
            provider: lnk.provider || '🔗 Link',
            url: lnk.url || ''
          });
        }
      }
    }

    days[k] = empty;
  }

  var activeDay = raw.activeDay || 'D0';
  if (!days[activeDay]) activeDay = dayKeys[0] || 'D0';

  return {
    version: CURRENT_SCHEMA_VERSION,
    tripName: raw.tripName || '',
    tripDesc: raw.tripDesc || '',
    tripPhotoUrl: raw.tripPhotoUrl || '',
    activeDay: activeDay,
    days: days
  };
}

/**
 * Read the canonical trip draft (td_shell_designer_draft — the same key
 * ActiveTripView/designer write). Returns null when absent/malformed.
 * @returns {object|null}
 */
function _readTripDraftForJournal() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('td_shell_designer_draft');
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) { return null; }
}

/**
 * One flat preview payload (the shape `tdMapWeatherToPreviewShape` writes and
 * the Conditions card renders: top-level `temp`/`tempMin`/`tempMax`/`condition`
 * plus an optional `days` list) turned into the daily list the journal maps
 * from. Null when the payload carries no reading at all, so an empty cache
 * entry can never make the card claim a forecast.
 */
function _journalForecastFromPreview(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (Array.isArray(payload.days) && payload.days.length) return payload.days;
  function num() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v === '' || v == null) continue;
      var n = Number(String(v).replace(',', '.'));
      // Any finite value — a winter low is negative, so a "positive number"
      // reader (the one below) would drop exactly the readings that matter.
      if (isFinite(n)) return n;
    }
    return null;
  }
  var lo = num(payload.tempMin, payload.low, payload.min, payload.cold && payload.cold.temp);
  var hi = num(payload.tempMax, payload.high, payload.max, payload.temp,
    payload.peak && payload.peak.temp);
  var cond = String(payload.condition || payload.desc || payload.summary || '');
  if (lo == null && hi == null && !cond) return null;
  return [{ actualLow: lo, actualHigh: hi, condition: cond }];
}

/**
 * The trip's forecast as the DESIGNER already holds it — read ONLY, never a
 * fetch and never another surface's write.
 *
 * The Conditions card caches what it fetched in the shared AppCache under
 * `getCurrentWeather`, keyed by the exact payload args it resolved (a NAME
 * string for a name-only place, `{ lat, lon, name }` once a place has
 * coordinates), and keeps the flat preview it rendered in
 * `__tdLastWeatherData`. The journal used to read neither, so an untouched day
 * opened "Not set" with "No forecast recorded" beside it over a trip whose
 * planner was showing a forecast (user report: "set the forecast").
 *
 * Destination FIRST, origin second: the conditions the trip will meet are the
 * destination's, which is also the place the Conditions card is usually
 * previewing.
 */
function _journalDesignerForecast(draft) {
  var d = (draft && typeof draft === 'object') ? draft : {};
  function name(v) { return String(v == null ? '' : v).trim(); }
  var destName = name(d.destinationName || d.destination);
  var origName = name(d.originName || d.origin);
  var keys = [];
  // Name first: a name-only place exists in the cache under its NAME only.
  if (destName) keys.push(destName);
  if (typeof d.destinationLat === 'number' && isFinite(d.destinationLat)
      && typeof d.destinationLon === 'number' && isFinite(d.destinationLon)) {
    // `{ lat, lon, name }` in THAT key order — the AppCache key is a hash of
    // the args, so another order reads a different (empty) entry.
    keys.push({ lat: d.destinationLat, lon: d.destinationLon, name: destName });
  }
  if (origName) keys.push(origName);
  if (typeof d.originLat === 'number' && isFinite(d.originLat)
      && typeof d.originLon === 'number' && isFinite(d.originLon)) {
    keys.push({ lat: d.originLat, lon: d.originLon, name: origName });
  }
  var payload = null;
  try {
    var cache = (typeof window !== 'undefined') ? window.AppCache : null;
    if (cache && typeof cache.get === 'function') {
      for (var i = 0; i < keys.length && !payload; i++) {
        var hit = cache.get('getCurrentWeather', keys[i]);
        if (hit && typeof hit === 'object') payload = hit;
      }
    }
  } catch (_) { payload = null; }
  if (!payload) {
    try {
      var flat = (typeof window !== 'undefined') ? window.__tdLastWeatherData : null;
      if (flat && typeof flat === 'object') payload = flat;
    } catch (_) { /* no designer payload in this env */ }
  }
  return _journalForecastFromPreview(payload);
}

/**
 * Fetch the trip's forecast ONCE from the shared weather service
 * (window.__tdWeatherService, the same seam ActiveTripView uses). Returns
 * the raw daily array (today-anchored) or null when unavailable so
 * hydration degrades gracefully ("if available"). Fetched a single time
 * per hydration — mapping N day entries must never fire N provider calls.
 * @param {object} draft
 * @returns {Array|null}
 */
/**
 * The plan's per-DAY water figure — the SAME number the Hydration & Nutrition
 * panel derives its "Water Carry" row from (the HUMAN share of the scenario's
 * demand, divided across the trip's days), so the journal's Water row and the
 * pack's row cannot state two different plans for one trip.
 *
 * The draft's `hydrationTarget` is deliberately not consulted here: nothing
 * writes that field any more, so a trip that still carries one holds a figure
 * from a plan nobody recalculates — which is exactly how the pack said 0.4 L
 * while the journal said 0.5 L (user report: "they are differing"). The caller
 * uses it only when this returns null.
 * @param {object} hydPlan  a HydrationScenarioCalculator result
 * @returns {number|null}
 */
function _journalPlanWaterDay(hydPlan) {
  if (!hydPlan || typeof hydPlan !== 'object') return null;
  var total = (typeof hydPlan.totalWater === 'number' && hydPlan.totalWater > 0) ? hydPlan.totalWater : null;
  var human = (typeof hydPlan.humanWater === 'number' && hydPlan.humanWater > 0) ? hydPlan.humanWater : null;
  if (human == null) return null;
  // The animals' share is not the human's to drink; the engine's split never
  // exceeds the total, and neither does this clamp.
  if (total != null && human > total) human = total;
  var days = (typeof hydPlan.tripDays === 'number' && hydPlan.tripDays > 1) ? hydPlan.tripDays : 1;
  if (days > 1) {
    return (typeof hydPlan.waterPerDay === 'number' && hydPlan.waterPerDay > 0)
      ? Math.round(hydPlan.waterPerDay * 10) / 10
      : Math.round((human / days) * 10) / 10;
  }
  return Math.round(human * 10) / 10;
}

function _journalDailyForecast(draft) {
  var origin = (draft && (draft.origin || draft.originName)) || '';
  try {
    if (typeof window !== 'undefined' && window.__tdWeatherService &&
        typeof window.__tdWeatherService.getWeatherData === 'function' && origin) {
      var fcSource = draft.forecastSource || 'live';
      var wd = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
      if (wd && Array.isArray(wd.daily) && wd.daily.length) return wd.daily;
      if (wd && Array.isArray(wd.wholeDays) && wd.wholeDays.length) return wd.wholeDays;
    }
  } catch (_) { /* live bridge unavailable — the trip's own payload answers */ }
  // The DESIGNER's cache before the generic payload shapes: the journal and the
  // Conditions card then state ONE forecast instead of the card knowing
  // something the journal cannot see.
  try {
    var designerDays = _journalDesignerForecast(draft);
    if (designerDays) return designerDays;
  } catch (_) { /* cache unavailable — the payload shapes below answer */ }
  // The trip's OWN fetched forecast. A journal opened from the wrap-up (or any
  // mount where the weather bridge has not been built) still has the planner's
  // forecast in hand — the mission payload ActiveTrip holds, its localStorage
  // cache, or the designer draft's weather snapshot. Without this the card
  // reported "No forecast recorded" over a trip the planner had forecast.
  var lists = [];
  try { lists.push(_journalForecastList(_journalLastApiResult())); } catch (_) {}
  try { lists.push(_journalForecastList(draft)); } catch (_) {}
  for (var i = 0; i < lists.length; i++) {
    if (lists[i]) return lists[i];
  }
  return null;
}

/** The mission payload the app already fetched (window copy first, then the
 *  legacy cache). Read-only: hydration must never write another surface's key. */
function _journalLastApiResult() {
  try {
    if (typeof window === 'undefined') return null;
    if (window.lastApiResult && typeof window.lastApiResult === 'object') return window.lastApiResult;
    if (window.localStorage) {
      var raw = window.localStorage.getItem('lastApiResult');
      if (raw) return JSON.parse(raw);
    }
  } catch (_) {}
  return null;
}

/** A forecast array out of a payload, whichever shape it was stored in: the
 *  bridge writes `daily`/`wholeDays`, the planner writes `weather.days`
 *  (keyed D0… or an array), and an archived record repeats the snapshot. */
function _journalForecastList(obj) {
  if (!obj || typeof obj !== 'object') return null;
  var w = (obj.weather && typeof obj.weather === 'object' && !Array.isArray(obj.weather)) ? obj.weather : null;
  var f = (obj.forecast && typeof obj.forecast === 'object' && !Array.isArray(obj.forecast)) ? obj.forecast : null;
  var arrays = [
    // A snapshot LIST rather than a payload object: the designer and some
    // archived records store `weather` as the daily array itself, which the
    // object-shaped read above treated as absent — the card then claimed no
    // forecast over a trip that carried one.
    Array.isArray(obj.weather) ? obj.weather : null,
    Array.isArray(obj.forecast) ? obj.forecast : null,
    obj.wholeDays, obj.daily, obj.days,
    w && w.wholeDays, w && w.daily, w && w.days,
    f && f.daily, f && f.days
  ];
  for (var i = 0; i < arrays.length; i++) {
    if (Array.isArray(arrays[i]) && arrays[i].length) return arrays[i];
  }
  // A keyed day map (weather.days = { D0: …, D1: … }) in day order.
  var maps = [w && w.days, obj.days, f && f.days];
  for (var m = 0; m < maps.length; m++) {
    var map = maps[m];
    if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
    var keys = Object.keys(map).filter(function (k) { return /^D\d+$/.test(k); });
    if (!keys.length) continue;
    keys.sort(function (a, b) { return Number(a.slice(1)) - Number(b.slice(1)); });
    return keys.map(function (k) { return map[k]; });
  }
  return null;
}

/** Map one weather-service daily entry onto the journal's predicted fields. */
function _journalForecastFromDaily(day) {
  if (!day || typeof day !== 'object') return null;
  var peak = day.peak || {};
  var cold = day.cold || {};
  var start = day.start || {};
  // Every spelling the app's forecast sources use for the same two numbers
  // (the bridge's tempMin/tempMax, a payload's high/low, the planner's
  // peak/cold). Reading only one of them is how a forecast in hand looked
  // like "No forecast recorded".
  function num() {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (v === '' || v == null) continue;
      var n = Number(String(v).replace(',', '.'));
      if (isFinite(n)) return n;
    }
    return null;
  }
  var hi = num(day.actualHigh, day.tempMax, day.high, day.hi, day.max, peak.temp);
  var lo = num(day.actualLow, day.tempMin, day.low, day.lo, day.min, cold.temp);
  var condition = peak.condition || start.condition || day.condition || day.desc || day.summary || '';
  if (hi == null && lo == null && !condition) return null;
  return {
    condition: String(condition),
    minTemp: (lo != null) ? String(Math.round(lo)) : '',
    maxTemp: (hi != null) ? String(Math.round(hi)) : ''
  };
}

/**
 * The forecast for ONE journal day, from the same resolution the hydration
 * uses — the ONE seam an editor can call at mount so its card and the seeded
 * day agree. `draft` is the designer's draft; `dayIndex` is 0-based.
 * @param {object} draft
 * @param {number} [dayIndex]
 * @returns {{condition: string, minTemp: string, maxTemp: string}|null}
 */
function tripWeatherSeed(draft, dayIndex) {
  var daily = null;
  try { daily = _journalDesignerForecast(draft); } catch (_) { daily = null; }
  if (!daily) {
    try { daily = _journalDailyForecast(draft); } catch (_) { daily = null; }
  }
  if (!Array.isArray(daily) || !daily.length) return null;
  var idx = Math.round(Number(dayIndex) || 0);
  idx = Math.max(0, Math.min(daily.length - 1, idx));
  return _journalForecastFromDaily(daily[idx] || daily[0]);
}

/**
 * The first positive number in `list` (string or numeric), else null. Used by
 * the prefill so a value the draft carries as text (an imported GPX's '12.4')
 * seeds exactly like a numeric one.
 */
function _firstNumber(list) {
  for (var i = 0; i < list.length; i++) {
    var v = list[i];
    if (v === '' || v == null) continue;
    var n = Number(String(v).replace(',', '.'));
    if (isFinite(n) && n > 0) return n;
  }
  return null;
}

/**
 * The gear pack's packed-and-confirmed weight in KG, through the pack's
 * published bridge (`gearPackChecklistProgress.packedWeightKg`, with fallback
 * to `packWeightKg` for older bridges).
 *
 * The journal's Gear: Plan card compares plan vs actual and should only count
 * items packed and confirmed in the gear checklist. Absent bridge → 0: the
 * prefill invents nothing.
 * @returns {number} kg, or 0 when the pack is not readable
 */
function _gearPackPlannedKg() {
  try {
    if (typeof window === 'undefined') return 0;
    var bridge = window.gearPackChecklistProgress;
    if (bridge && typeof bridge.packedWeightKg === 'function') {
      var packedKg = Number(bridge.packedWeightKg());
      if (isFinite(packedKg) && packedKg > 0) return packedKg;
      // If packedWeightKg exists but is 0, respect it (nothing packed/confirmed).
      if (isFinite(packedKg)) return 0;
    }
    if (bridge && typeof bridge.packWeightKg === 'function') {
      var kg = Number(bridge.packWeightKg());
      if (isFinite(kg) && kg > 0) return kg;
    }
  } catch (_) { /* no pack yet → no seeded weight */ }
  return 0;
}

/**
 * The trip's own estimated moving time in HOURS (the journal's unit), from the
 * draft's route record (a routed `duration` is in SECONDS — see
 * RouteUiHelpers.routeDurationDisplay) or an explicit durationHours/duration.
 * Null when the trip carries no estimate — the prefill never invents a time.
 */
function _draftDurationHours(draft) {
  var route = (draft && draft.route && typeof draft.route === 'object') ? draft.route : null;
  var secs = route ? Number(route.duration) : NaN;
  if (isFinite(secs) && secs > 0) return secs / 3600;
  var list = [draft && draft.durationHours, draft && draft.estimatedHours,
    route && route.durationHours];
  for (var i = 0; i < list.length; i++) {
    var h = Number(list[i]);
    if (isFinite(h) && h > 0) return h;
  }
  return null;
}

// Overnight plan: fractional duration (< 1 day) that crosses midnight and
// ends early morning spans two calendar days (e.g. 20:12 → 08:23 next day),
// so the journal needs D0 and D1 even when durationDays rounds to 1.
function _isOvernightJournalDraft(draft) {
  if (!draft || typeof draft !== 'object') return false;
  if (draft.durationSource === 'overnight' || draft.tripType === 'overnight' ||
      draft.duration === 'overnight' || draft.isOvernight || draft.stayOvernight) return true;
  var days = draft.durationDays;
  if (typeof days !== 'number' || !isFinite(days) || days <= 0 || days >= 1) return false;
  if (!draft.startDate) return false;
  var start = new Date(draft.startDate);
  if (isNaN(start.getTime())) return false;
  var end = new Date(start.getTime() + Math.round(days * 1440) * 60000);
  var sameDay = end.getFullYear() === start.getFullYear() &&
    end.getMonth() === start.getMonth() && end.getDate() === start.getDate();
  return !sameDay && end.getHours() >= 4 && end.getHours() < 12;
}

function _plannedJournalDayCount(draft) {
  var count = 1;
  if (draft && typeof draft.durationDays === 'number' && isFinite(draft.durationDays)) {
    count = Math.max(1, Math.min(14, Math.round(draft.durationDays)));
  }
  if (_isOvernightJournalDraft(draft)) count = Math.max(count, 2);
  return count;
}

/**
 * Seeds a journal from the current trip draft (user request): build the trip's
 * identity and plan into every field the user has NOT written — a pristine
 * journal and a half-written one are the same case now, because no seed ever
 * overwrites a non-empty value:
 * trip name/description/cover, a day entry per planned duration day (D0..Dn)
 * with day + date titles, the trip's own distance / elevation / estimated
 * duration, planned base pack weight, the hydration plan, and the per-day
 * predicted forecast — every field "if available". Never touches a journal
 * the user has already started writing in.
 *
 * Everything seeded here is recorded in `day.prefilled`, so it shows as the
 * app's plan rather than as the user's own measurement (audit 2026-09 J2);
 * `claimPrefilledValues` is how a value becomes the user's when they edit it.
 * @param {object} state
 * @returns {object}
 */
function hydrateJournalFromTrip(state) {
  if (!state || typeof state !== 'object') return state;
  // FILL THE BLANKS, never the user's own values (user report: "we should fill
  // the journal with the data available — name, distance, elevation…"). This
  // used to bail out unless the journal was COMPLETELY pristine, which made the
  // prefill all-or-nothing: one seeded title (or one logged rating) switched it
  // off for good, and the field log then opened empty over a fully planned trip.
  // Every seed below already refuses to overwrite a non-empty field, so running
  // it against a journal the user has started is safe — their numbers stay,
  // the trip's plan fills the rows they left alone.
  var draft = _readTripDraftForJournal();
  if (!draft) return state;
  try {
    // Trip identity.
    if (!state.tripName) {
      state.tripName = draft.tripName || draft.routeName || draft.destinationName ||
        draft.destination || draft.originName || draft.origin || '';
    }
    // The designer's free-text description IS the trip description (user
    // request): the Details field drafts `notes`, and that is what the
    // journal's description box shows and the Trip Summary prints. The
    // composed "<activity> · <origin> · <destination>" line is only the
    // fallback for a trip whose description was left empty — it restates data
    // the header already carries, it is not something the user wrote.
    var authored = String(draft.desc || draft.notes || '').trim();
    var parts = [];
    if (draft.activity) {
      var act = String(draft.activity);
      parts.push(act.charAt(0).toUpperCase() + act.slice(1));
    }
    var origin = draft.originName || draft.origin;
    var dest = draft.destinationName || draft.destination;
    if (origin) parts.push(origin);
    if (dest && dest !== origin) parts.push(dest);
    var composed = parts.join(' · ');
    var tripDescIsStaleComposed = false;
    if (state.tripDesc && state.tripDesc !== composed && state.tripDesc !== authored) {
      var tdParts = String(state.tripDesc).split(' · ').map(function (s) { return s.trim(); }).filter(Boolean);
      var knownParts = parts.map(function (s) { return String(s).trim(); });
      if (tdParts.length > 0 && tdParts.every(function (p) { return knownParts.indexOf(p) !== -1; })) {
        tripDescIsStaleComposed = true;
      }
    }
    if (!state.tripDesc) {
      state.tripDesc = authored || composed;
    } else if (authored && (state.tripDesc === composed || tripDescIsStaleComposed)) {
      // Older/stale auto-composed description: replace with authored designer
      // description. User-typed journal descriptions are preserved.
      state.tripDesc = authored;
    }
    if (!state.tripPhotoUrl) {
      var photo = draft.coverPhotoUrl || draft.tripPhotoUrl || draft.photoUrl;
      if (photo && (photo.indexOf('http://') === 0 || photo.indexOf('https://') === 0 ||
          photo.indexOf('data:image/') === 0)) {
        state.tripPhotoUrl = photo;
      }
    }

    // Duration → one day entry per planned day (capped at 14 for sanity).
    var days = state.days || {};
    var count = _plannedJournalDayCount(draft);
    var startMs = Date.parse(draft.startDate || '');
    var hasStart = !isNaN(startMs);
    // Fetch the forecast exactly ONCE and index into it per day — calling
    // the weather service per day would multiply provider work/log lines.
    // Hydration & nutrition plan from the same single-source-of-truth
    // HydrationScenario service the Hydration & Nutrition widget uses
    // (window.HydrationScenarioCalculator — the sanctioned bridge). The
    // result carries per-day totalWater (L), electrolytes (tabs), calories,
    // protein and food weight, so the journal's day can open pre-filled
    // with the plan the user already built. Absent bridge → graceful skip
    // (draft-level values below still apply).
    var hydPlan = null;
    try {
      var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      if (hsc) {
        // `tripPlanResult`: the frozen plan a started trip recommends, else the
        // engine on the draft. Journal entries are created for a trip that may
        // already be deployed, so pre-filling them from a live recomputation
        // would open the day with a different plan than the trip states.
        if (typeof hsc.tripPlanResult === 'function') {
          hydPlan = hsc.tripPlanResult(draft) || null;
        } else if (typeof hsc.calculate === 'function') {
          var scIn = (typeof hsc.tripDraftScenario === 'function')
            ? hsc.tripDraftScenario(draft)
            : draft;
          hydPlan = hsc.calculate(scIn) || null;
        }
      }
    } catch (_) { hydPlan = null; }
    var daily = _journalDailyForecast(draft);
    // The trip's own figures (user request): a loaded route carries distance,
    // ascent and (usually) a routing ETA, and those belong in the field log
    // instead of blank rows. The app has no per-day split for a multi-day
    // trip, so the total is divided across the planned days — rounded, and
    // marked prefilled, so every seeded row reads as the plan the user is
    // expected to correct after the walk.
    var route = (draft.route && typeof draft.route === 'object') ? draft.route : null;
    var totalKm = _firstNumber([draft.distance, route && route.distance, draft.tripDistance]);
    var totalAscent = _firstNumber([draft.ascent, route && route.ascent, draft.elevationGain]);
    var totalHours = _draftDurationHours(draft);
    var perKm = (totalKm != null) ? Math.round((totalKm / count) * 10) / 10 : null;
    var perAscent = (totalAscent != null) ? Math.round(totalAscent / count) : null;
    // The planned pack weight, in kg, read ONCE for every day: the designer's
    // own field when it carries one, else the gear pack's total.
    var packKg = (typeof draft.packWeight === 'number' && draft.packWeight > 0)
      ? draft.packWeight : _gearPackPlannedKg();
    // What the pack weighs RIGHT NOW, read once for the whole journal. Unlike
    // `packKg` this never falls back to the designer's typed goal: an actual
    // weight has to describe the pack, not the wish.
    var packNowKg = _gearPackPlannedKg();
    var perHours = (totalHours != null) ? Math.round((totalHours / count) * 10) / 10 : null;
    for (var d = 0; d < count; d++) {
      var key = 'D' + d;
      var day = days[key] || createEmptyDay(key);
      if (!day.title) {
        var label = 'Day ' + (d + 1);
        if (hasStart) {
          var dd = new Date(startMs + d * 86400000);
          label += ' · ' + (dd.getMonth() + 1) + '/' + dd.getDate();
        }
        day.title = label;
      }
      // Planned base pack weight (kg — same unit as the journal's slider).
      // Seeded from the plan, so it is marked prefilled: the Gear section
      // asks plan vs ACTUAL, and a plan-only day has not been logged.
      if (!day.plannedWeight && packKg > 0) {
        day.plannedWeight = String(Math.round(packKg * 100) / 100);
        if (!day.prefilled || typeof day.prefilled !== 'object' || Array.isArray(day.prefilled)) {
          day.prefilled = {};
        }
        day.prefilled.plannedWeight = day.plannedWeight;
      }
      // Every seeded value below is the APP's guess, not the user's
      // observation, so it is recorded in day.prefilled. A prefilled value
      // still renders (the section opens with the plan's numbers, as
      // requested) but `sectionStatusForDay` does not count it as logged —
      // previously the Weather and Hydration sections opened already ticked
      // on an untouched day (audit 2026-09 J2).
      if (!day.prefilled || typeof day.prefilled !== 'object' || Array.isArray(day.prefilled)) {
        day.prefilled = {};
      }
      var seed = function (field, value) {
        if (day[field] || value === '' || value == null) return;
        day[field] = value;
        day.prefilled[field] = value;
      };
      // The ACTUAL slider opens at the pack's own current weight instead of at
      // zero (user request: "this should be filled in with the actual gear info
      // … so the user can do the delta"). That figure is the only real gear
      // weight the app holds before someone weighs the bag, and it comes from
      // the pack's own seam — never the designer's `packWeight`, which is the
      // goal rather than what was carried. Marked prefilled, so the Gear
      // section still reads "not logged" until the user confirms or corrects
      // it, and a value the user has changed is never replaced.
      if (packNowKg > 0) seed('actualWeight', String(Math.round(packNowKg * 100) / 100));
      // Hydration plan pieces that map 1:1 onto journal fields. The plan
      // carries per-day totals (L / tabs / kcal / g / kg) — prefill the
      // day so the section opens with the widget's numbers.
      // ONE water number, from the surface that OWNS the plan: the scenario the
      // Hydration & Nutrition panel's Water Carry row is derived from. The
      // stored `hydrationTarget` is only a fallback (nothing writes it any
      // more), and the trip total is the last resort for a trip the engine
      // cannot read — otherwise the journal and the pack stated 0.5 L and 0.4 L
      // for the same trip (user report: "they are differing").
      var waterTarget = (typeof draft.hydrationTarget === 'number' && draft.hydrationTarget > 0)
        ? Math.round(draft.hydrationTarget * 10) / 10 : null;
      var scenarioWater = (hydPlan && hydPlan.totalWater)
        ? Math.round(hydPlan.totalWater * 10) / 10 : null;
      var planWater = _journalPlanWaterDay(hydPlan);
      if (planWater == null) planWater = waterTarget;
      if (planWater == null) planWater = scenarioWater;
      if (planWater != null) {
        seed('waterConsumed', String(planWater));
        // A value that is still exactly the app's seed is not the user's
        // measurement, so a plan change replaces it (this is how a day seeded
        // by an older rule catches up). Anything the user entered no longer
        // matches its seed and stays.
        if (day.prefilled.waterConsumed != null
            && String(day.waterConsumed) === String(day.prefilled.waterConsumed)
            && String(day.waterConsumed) !== String(planWater)) {
          day.waterConsumed = String(planWater);
          day.prefilled.waterConsumed = day.waterConsumed;
        }
      }
      if (draft.electrolytes) {
        seed('electrolytes', String(draft.electrolytes));
      } else if (hydPlan && hydPlan.electrolytes) {
        seed('electrolytes', String(hydPlan.electrolytes));
      }
      if (perKm) seed('distance', String(perKm));
      if (perAscent) seed('elevation', String(perAscent));
      if (perHours) seed('movingTime', String(perHours));
      if (hydPlan) {
        if (hydPlan.humanCalories || hydPlan.totalCalories) {
          var kcal = Math.round(hydPlan.humanCalories || hydPlan.totalCalories);
          if (kcal > 0) seed('nutritionCalories', String(kcal));
        }
        if (hydPlan.protein) seed('nutritionProtein', String(hydPlan.protein));
        if (hydPlan.foodKg) seed('nutritionFoodKg', String(Math.round(hydPlan.foodKg * 100) / 100));
      }
      var fc = (daily && Array.isArray(daily)) ? _journalForecastFromDaily(daily[d] || daily[0]) : null;
      if (fc) {
        // The predicted* rows ARE the forecast — that is their contract, so
        // they are not marked as prefilled. The user is expected to correct
        // only the actual* rows.
        if (!day.predictedCondition && fc.condition) day.predictedCondition = fc.condition;
        if (!day.predictedMinTemp && fc.minTemp) day.predictedMinTemp = fc.minTemp;
        if (!day.predictedMaxTemp && fc.maxTemp) day.predictedMaxTemp = fc.maxTemp;
        // Forecast prefill (user request): seed the ACTUAL weather rows from
        // the forecast too, so the Weather section opens with the plan's
        // numbers the user can correct after the trip.
        seed('actualCondition', fc.condition);
        seed('actualMinTemp', fc.minTemp);
        seed('actualMaxTemp', fc.maxTemp);
      }
      days[key] = day;
    }
    state.days = days;

    // Re-bucket moments to the calendar day they happened (trip start = D0).
    // Quick-log moments carry their timestamp in id "ql-<ms>" (and may carry
    // ts/createdAt); if one was saved to the wrong day (e.g. active day stayed
    // D0 past midnight), move it so the journal shows it on the correct day.
    if (hasStart) {
      var _startBase = new Date(startMs);
      _startBase = new Date(_startBase.getFullYear(), _startBase.getMonth(), _startBase.getDate()).getTime();
      var _momentMs = function (mom) {
        if (!mom || typeof mom !== 'object') return NaN;
        var ms = Number(mom.ts);
        if (isFinite(ms) && ms > 0) return ms;
        ms = Number(mom.createdAt);
        if (isFinite(ms) && ms > 0) return ms;
        var id = String(mom.id || '');
        var m = /^ql-(\d{10,})$/.exec(id);
        return m ? Number(m[1]) : NaN;
      };
      var _dayKeys = Object.keys(state.days || {});
      for (var ki = 0; ki < _dayKeys.length; ki++) {
        var sk = _dayKeys[ki];
        var sday = state.days[sk];
        if (!sday || !Array.isArray(sday.moments) || !sday.moments.length) continue;
        var keep = [];
        for (var mi = 0; mi < sday.moments.length; mi++) {
          var mom = sday.moments[mi];
          var ms = _momentMs(mom);
          if (!isFinite(ms)) { keep.push(mom); continue; }
          var mdt = new Date(ms);
          var dayMs = new Date(mdt.getFullYear(), mdt.getMonth(), mdt.getDate()).getTime();
          var idx = Math.floor((dayMs - _startBase) / 86400000);
          if (!isFinite(idx) || idx < 0) idx = 0;
          if (idx > 13) idx = 13;
          var target = 'D' + idx;
          if (target === sk) { keep.push(mom); continue; }
          if (!state.days[target] || typeof state.days[target] !== 'object') {
            state.days[target] = createEmptyDay(target);
            var tl = 'Day ' + (idx + 1);
            var tdd = new Date(_startBase + idx * 86400000);
            tl += ' · ' + (tdd.getMonth() + 1) + '/' + tdd.getDate();
            state.days[target].title = tl;
          }
          if (!Array.isArray(state.days[target].moments)) state.days[target].moments = [];
          state.days[target].moments.push(mom);
        }
        sday.moments = keep;
      }
    }

    // Hydration plan summary on day 1 (visible in the Hydration section).
    if (draft.hydrationTarget || draft.waterSources || draft.electrolytes) {
      var planParts = [];
      if (typeof draft.hydrationTarget === 'number') planParts.push(draft.hydrationTarget + ' L/day target');
      if (draft.electrolytes) planParts.push('electrolytes: ' + draft.electrolytes);
      if (draft.waterSources) planParts.push('sources: ' + draft.waterSources);
      if (planParts.length) {
        var firstDay = state.days['D0'];
        if (firstDay && !firstDay.hydrationNotes) {
          firstDay.hydrationNotes = 'Plan · ' + planParts.join(' · ');
          // The plan summary is the app's text, not the user's note — mark it
          // so the Hydration section does not open ticked on day 1.
          if (!firstDay.prefilled || typeof firstDay.prefilled !== 'object' ||
              Array.isArray(firstDay.prefilled)) {
            firstDay.prefilled = {};
          }
          firstDay.prefilled.hydrationNotes = firstDay.hydrationNotes;
        }
      }
    }
    return state;
  } catch (_) { return state; }
}

/**
 * The trip's start for labelling journal days: the archived trip's own start
 * when one is passed (Trip Details opened from the history surfaces), else the
 * live designer draft's. '' when neither carries one — a day label then shows
 * no date rather than a made-up one.
 * @param {object} [trip]
 * @returns {string}
 */
function readTripStartRaw(trip) {
  var t = (trip && typeof trip === 'object') ? trip : null;
  var raw = t ? (t.startDate || t.startTs || t.date || '') : '';
  if (!raw) {
    var draft = _readTripDraftForJournal();
    raw = (draft && (draft.startDate || draft.startTs)) || '';
  }
  return String(raw == null ? '' : raw);
}

/**
 * The calendar date of a stored day key as 'Sat 19' — the day-nav subtext and
 * the PDF day pill read it, so both surfaces can never disagree about which day
 * of the week a trip day is (user request: "we got D1 so we need to add a
 * subtext 'Sat 19'"). `D0` is the trip's first day; the offset is the same
 * start + index * 24 h arithmetic the day titles use.
 *
 * Returns '' when the trip has no readable start (no fabricated weekday).
 * @param {string} dayKey   'D0' | 'D1' | …
 * @param {string|number} startRaw  the trip start (ISO string, epoch ms)
 * @param {string} [locale]  'en' | 'es'; defaults to the app's persisted locale
 * @returns {string}
 */
// The date a stored day key lands on, or null when the trip has no readable
// start. ONE parse + offset for both the user-facing 'Sat 19' label and the
// ISO filename form, so they can never drift apart.
function _dayDateObject(dayKey, startRaw) {
  var idx = parseInt(String(dayKey == null ? '' : dayKey).replace(/[^0-9]/g, ''), 10);
  var ms = NaN;
  if (typeof startRaw === 'number') ms = startRaw;
  else {
    var s = String(startRaw == null ? '' : startRaw).trim();
    // Epoch milliseconds arrive as a bare digit string (archived startTs).
    ms = /^\d{10,}$/.test(s) ? Number(s) : Date.parse(s);
  }
  if (isNaN(idx) || isNaN(ms)) return null;
  var d = new Date(ms + idx * 86400000);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * The calendar date of a stored day key as '2026-07-14' — the machine-readable
 * sibling of dayDateLabel, used where a label would not do (export
 * filenames). Local time, matching the label's own day arithmetic, so a trip
 * that starts 'Sat 19' also names its file with the 19th. Returns '' when the
 * trip has no readable start (no fabricated date).
 * @param {string} dayKey   'D0' | 'D1' | …
 * @param {string|number} startRaw  the trip start (ISO string, epoch ms)
 * @returns {string}
 */
function dayDateISO(dayKey, startRaw) {
  var d = _dayDateObject(dayKey, startRaw);
  if (!d) return '';
  var mo = d.getMonth() + 1;
  var da = d.getDate();
  return d.getFullYear() + '-' + (mo < 10 ? '0' : '') + mo + '-' + (da < 10 ? '0' : '') + da;
}

function dayDateLabel(dayKey, startRaw, locale) {
  var d = _dayDateObject(dayKey, startRaw);
  if (!d) return '';
  var lang = locale;
  if (lang !== 'en' && lang !== 'es') {
    lang = 'en';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var saved = window.localStorage.getItem('td_locale');
        if (saved === 'es' || saved === 'en') lang = saved;
      }
    } catch (_) { /* default to English */ }
  }
  var wd = '';
  try {
    wd = d.toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', { weekday: 'short' });
  } catch (_) {
    wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
  }
  wd = String(wd || '').replace(/\.$/, '');
  return wd ? (wd + ' ' + d.getDate()) : '';
}

/**
 * Reads journal state from storage with safe fallback and migration. The stored
 * journal is filled from the trip draft (hydrateJournalFromTrip) on EVERY read:
 * blanks take the trip's plan, the user's own values are left alone, so the
 * field log opens pre-filled without ever rewriting what was written.
 * @returns {object}
 */
function readJournalState() {
  var raw = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var str = window.localStorage.getItem(STORAGE_KEY);
      if (str) raw = JSON.parse(str);
    }
  } catch (_) {}

  // J1 (audit 2026-09): the shared key has held TWO shapes — the legacy
  // Active-Trip quick-notes array ([{text, createdAt}]) and the structured
  // journal object. ActiveTripView.atReadJournalNotes rehomes the array, but
  // only if it runs first: migrateJournalState sees an array as an object,
  // finds no `days`, and flattens it to an empty D0, after which the next
  // save overwrites the key and the notes are unrecoverable. Rehome here too
  // so the migration is lossless in EITHER mount order.
  if (Array.isArray(raw)) {
    _rehomeLegacyQuickNotes(raw);
    raw = null;
  }

  return hydrateJournalFromTrip(migrateJournalState(raw));
}

/**
 * Move a legacy quick-notes array out of the structured-journal key and into
 * the canonical notes key (LAYOUT: the same destination
 * ActiveTripView.atReadJournalNotes uses). Idempotent: entries already present
 * in the destination are not appended twice, so a re-run after a partial
 * write cannot duplicate the user's notes.
 * @param {Array} notes
 */
function _rehomeLegacyQuickNotes(notes) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!Array.isArray(notes) || notes.length === 0) return;
    var dest = [];
    try {
      var existing = window.localStorage.getItem(LEGACY_NOTES_KEY);
      var parsed = existing ? JSON.parse(existing) : null;
      if (Array.isArray(parsed)) dest = parsed;
    } catch (_) { /* malformed destination — start from the legacy entries */ }
    var seen = {};
    var i;
    for (i = 0; i < dest.length; i++) {
      seen[_noteSignature(dest[i])] = true;
    }
    for (i = 0; i < notes.length; i++) {
      var n = notes[i];
      if (!n || typeof n !== 'object') continue;
      var sig = _noteSignature(n);
      if (seen[sig]) continue;
      seen[sig] = true;
      dest.push(n);
    }
    window.localStorage.setItem(LEGACY_NOTES_KEY, JSON.stringify(dest));
    // The structured journal now owns the shared key; the notes were moved,
    // not dropped.
    window.localStorage.removeItem(STORAGE_KEY);
  } catch (_) { /* best-effort migration — never block a read */ }
}

/** Stable identity for a quick note, used to de-duplicate a re-run migration. */
function _noteSignature(note) {
  var n = note || {};
  return String(n.createdAt || '') + '\u0000' + String(n.text || '');
}

/**
 * Saves journal state to storage with schema version stamped.
 *
 * The INTAKE LOG is MERGED with what is already on disk before the write. The
 * journal editor holds the whole state in memory and writes it whole, so a
 * check-in appended while the editor was open (or on another surface, or by a
 * backgrounded tab) would be silently dropped by the next save. The editor's
 * own entry wins on an id collision — it is the copy the reader is looking at —
 * but an id it does not know about is brought forward, never discarded.
 *
 * A REMOVAL is the one write that must not merge: `removeIntake` read the log,
 * took an entry out and is saving exactly that, so bringing the stored copy
 * forward would put the drink back (the clear-log path and the Nearby Trails
 * plan row both depend on the removal sticking). `skipIntakeMerge` is set by
 * that writer alone — every editor's whole-state save keeps the protection.
 *
 * @param {object} state
 * @param {{skipIntakeMerge?: boolean}=} opts
 */
function saveJournalState(state, opts) {
  if (!state || typeof state !== 'object') return;
  state.version = CURRENT_SCHEMA_VERSION;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var stored = null;
      try {
        var raw = window.localStorage.getItem(STORAGE_KEY);
        stored = raw ? JSON.parse(raw) : null;
      } catch (_) { stored = null; }
      if (!(opts && opts.skipIntakeMerge)) _mergeIntakeFromStored(state, stored);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch (_) {}
}

/** Bring forward any intake entry the incoming state does not name. */
function _mergeIntakeFromStored(state, stored) {
  if (!state || !stored || typeof stored !== 'object') return;
  var days = state.days;
  var storedDays = stored.days;
  if (!days || typeof days !== 'object' || !storedDays || typeof storedDays !== 'object') return;
  var keys = Object.keys(days);
  for (var i = 0; i < keys.length; i++) {
    var day = days[keys[i]];
    var prev = storedDays[keys[i]];
    if (!day || typeof day !== 'object' || !prev || typeof prev !== 'object') continue;
    var prevIntake = _normalizeIntake(prev.intake);
    if (!prevIntake.length) continue;
    var mine = _normalizeIntake(day.intake);
    var seen = {};
    for (var m = 0; m < mine.length; m++) seen[mine[m].id] = true;
    for (var p = 0; p < prevIntake.length; p++) {
      if (!seen[prevIntake[p].id]) { mine.push(prevIntake[p]); seen[prevIntake[p].id] = true; }
    }
    // Chronological, so a merged log still reads as a day.
    mine.sort(function (a, b) { return String(a.time).localeCompare(String(b.time)); });
    day.intake = mine;
  }
}

/** Resolve the journal day key for "now" (trip start = D0), falling back to
 * the state's active day when the trip start is unavailable. */
function _inferIntakeDayKey(state) {
  try {
    var draft = _readTripDraftForJournal();
    var startMs = Date.parse(draft && draft.startDate || '');
    if (isFinite(startMs)) {
      var now = new Date();
      var startD = new Date(startMs);
      var base = new Date(startD.getFullYear(), startD.getMonth(), startD.getDate()).getTime();
      var dayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      var idx = Math.floor((dayMs - base) / 86400000);
      if (isFinite(idx) && idx >= 0) {
        if (idx > 13) idx = 13;
        return 'D' + idx;
      }
    }
  } catch (_) { /* fall back to active day */ }
  return String((state && state.activeDay) || 'D0');
}

/**
 * Announce an intake write.
 *
 * `appendIntake` / `removeIntake` are the ONE writers for the day's log, and a
 * surface that shows it (the HNP consumption card's water rows, the Active Trip
 * timeline) has no other way to learn that a DIFFERENT surface logged something
 * — a quick-add in the Nearby Trails widget used to leave the panel's card
 * stating yesterday's figures until the next unrelated repaint. The log is
 * saved first; the announcement is best-effort.
 */
function _announceIntake(dayKey) {
  try {
    var detail = { dayKey: String(dayKey || '') };
    if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function'
        && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('td:intake-changed', { detail: detail }));
    }
    if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function'
        && typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
      document.dispatchEvent(new window.CustomEvent('td:intake-changed', { detail: detail }));
    }
  } catch (_) { /* a host with no event seam still reads the log on its next render */ }
}

/**
 * Append one water/food check-in to a day's log and save it.
 *
 * The ONE writer for the log: the dialer's cards and any future surface call
 * this, and `saveJournalState` is what puts it on disk. A water entry also adds
 * its amount to the day's `waterConsumed` litres, so the journal's own hydration
 * tile reflects the check-ins — but the dialer always reads the EVENTS, never
 * the editable slider, so a hand-edited figure can never fabricate a reminder.
 *
 * @param {{kind?: 'water'|'food', amountMl?: number, grams?: number, units?: number, label?: string, time?: string, dayKey?: string, source?: string}} entry
 * @returns {?object} the stored entry
 */
function appendIntake(entry) {
  var raw = entry && typeof entry === 'object' ? entry : {};
  var kind = (raw.kind === 'water' || raw.kind === 'food') ? raw.kind : '';
  var saved = { id: generateId('intake'), time: _intakeTime(raw.time) };
  if (kind) saved.kind = kind;
  var ml = Number(raw.amountMl);
  if (kind === 'water' && isFinite(ml) && ml > 0) saved.amountMl = Math.min(5000, Math.round(ml));
  var label = String(raw.label == null ? '' : raw.label).replace(/\s+/g, ' ').trim();
  if (label) saved.label = label.slice(0, 120);
  // Food states its amount as a number too. A label is prose ("Half a bag of
  // nuts") that no consumer can total; the grams are what the Hydration and
  // Nutrition card covers the plan's meals with.
  var grams = Number(raw.grams);
  if (kind === 'food' && isFinite(grams) && grams > 0) saved.grams = Math.min(5000, Math.round(grams));
  // A COUNTED ROW'S SERVINGS — how many of a x2 pick have been eaten (user
  // report 2026-12-05: the row never showed a used amount). Stored on the entry
  // itself so a surface can total them by row label, the same way grams work.
  var units = Number(raw.units);
  if (isFinite(units) && units > 0) saved.units = Math.min(99, Math.round(units));
  var source = String(raw.source == null ? '' : raw.source).replace(/\s+/g, ' ').trim();
  if (source) saved.source = source.slice(0, 40);

  var state = readJournalState();
  if (!state || !state.days) return null;
  var dayKey = String(raw.dayKey || '') || _inferIntakeDayKey(state);
  var day = state.days[dayKey];
  if (!day) {
    state.days[dayKey] = createEmptyDay(dayKey);
    day = state.days[dayKey];
  }
  day.intake = _normalizeIntake(day.intake);
  day.intake.push(saved);
  if (saved.kind === 'water' && saved.amountMl) {
    var litres = Number(String(day.waterConsumed == null ? '' : day.waterConsumed).replace(/[^0-9.]/g, ''));
    var total = (isFinite(litres) ? litres : 0) + saved.amountMl / 1000;
    day.waterConsumed = String(Math.round(total * 10) / 10);
  }
  saveJournalState(state);
  _announceIntake(dayKey);
  return saved;
}

/**
 * Remove intake entries from a day's log and save it.
 * When dayKey is omitted, resolves to the current trip day (same as append).
 * Criteria (all optional): kind ('water'|'food'), source (string), label
 * (exact), amountMl, id, and `limit` (how many matches to remove).
 * Matching entries are removed; removed water amounts are subtracted from
 * waterConsumed. Returns the number of entries removed.
 */
function removeIntake(criteria) {
  var raw = criteria && typeof criteria === 'object' ? criteria : {};
  var state = readJournalState();
  if (!state || !state.days) return 0;
  var dayKey = String(raw.dayKey || '') || _inferIntakeDayKey(state);
  var day = state.days[dayKey];
  if (!day || !Array.isArray(day.intake) || !day.intake.length) return 0;
  var wantKind = (raw.kind === 'water' || raw.kind === 'food') ? raw.kind : '';
  var wantSource = String(raw.source == null ? '' : raw.source).trim();
  var wantId = String(raw.id == null ? '' : raw.id).trim();
  // A LABEL, so a row can take its own drinks back. The On-trail dialog logs a
  // water carry's parts under the row's name; unticking the row removes those
  // entries and nothing else, even when two rows hold the same amount.
  var wantLabel = String(raw.label == null ? '' : raw.label).trim();
  // AN AMOUNT, so a caller can take back ONE statement of it (the Nearby Trails
  // plan row logs its litres when it is ticked and takes them back when it is
  // unticked) without deleting the day's other drinks. `limit` bounds the sweep;
  // absent, every match is removed, which is what the clear-all path wants.
  var wantMl = Number(raw.amountMl);
  var limit = Math.round(Number(raw.limit));
  var kept = [];
  var removedWaterMl = 0;
  var removed = 0;
  for (var i = 0; i < day.intake.length; i++) {
    var it = day.intake[i];
    if (!it || typeof it !== 'object') { kept.push(it); continue; }
    var match = true;
    if (wantKind && String(it.kind || '') !== wantKind) match = false;
    if (wantSource && String(it.source || '') !== wantSource) match = false;
    if (wantId && String(it.id || '') !== wantId) match = false;
    if (wantLabel && String(it.label || '') !== wantLabel) match = false;
    if (isFinite(wantMl) && wantMl > 0 && Number(it.amountMl) !== wantMl) match = false;
    if (match && limit > 0 && removed >= limit) { kept.push(it); continue; }
    if (match) {
      removed++;
      if (String(it.kind || '') === 'water') {
        var ml = Number(it.amountMl);
        if (isFinite(ml) && ml > 0) removedWaterMl += ml;
      }
    } else {
      kept.push(it);
    }
  }
  if (!removed) return 0;
  day.intake = kept;
  if (removedWaterMl > 0) {
    var litres = Number(String(day.waterConsumed == null ? '' : day.waterConsumed).replace(/[^0-9.]/g, ''));
    var total = Math.max(0, (isFinite(litres) ? litres : 0) - removedWaterMl / 1000);
    day.waterConsumed = String(Math.round(total * 10) / 10);
  }
  saveJournalState(state, { skipIntakeMerge: true });
  _announceIntake(dayKey);
  return removed;
}

/**
 * The day's check-ins, oldest first. Reads through the same migration as every
 * other journal read, so a caller never has to know the storage shape.
 * @param {string=} dayKey
 * @returns {Array}
 */
function readIntake(dayKey) {
  var state = readJournalState();
  if (!state || !state.days) return [];
  var key = String(dayKey || state.activeDay || 'D0');
  var day = state.days[key];
  return day ? _normalizeIntake(day.intake) : [];
}

/**
 * The day's logged FOOD in grams — the ONE total every surface reads.
 *
 * A food entry states `grams`; one written before that field existed states its
 * amount in its label ("100 g"), which is parsed rather than guessed. Entries
 * that state neither are not counted, so an unknown amount can never inflate
 * the total. 0 when nothing is logged.
 *
 * @param {string=} dayKey
 * @returns {number}
 */
function readIntakeFoodGrams(dayKey) {
  var entries = readIntake(dayKey);
  var grams = 0;
  for (var i = 0; i < entries.length; i++) {
    var e = entries[i] || {};
    if (e.kind !== 'food') continue;
    var n = Number(e.grams);
    if (!(isFinite(n) && n > 0)) {
      var m = /(\d+(?:[.,]\d+)?)\s*g\b/i.exec(String(e.label || ''));
      n = m ? Number(String(m[1]).replace(',', '.')) : 0;
    }
    if (isFinite(n) && n > 0) grams += n;
  }
  return grams;
}

/**
 * Calculates pack weight delta between planned and actual.
 * @param {string|number} planned
 * @param {string|number} actual
 * @returns {string} e.g. "+0.4 kg" or "-0.2 kg"
 */
function calculateGearDelta(planned, actual) {
  var p = parseFloat(String(planned || '').replace(/[^0-9.-]/g, ''));
  var a = parseFloat(String(actual || '').replace(/[^0-9.-]/g, ''));
  if (isNaN(p) || isNaN(a)) return '';
  var diff = a - p;
  var sign = diff > 0 ? '+' : '';
  return sign + diff.toFixed(1) + ' kg';
}

// ── The single section-completeness model (audit 2026-09 J3) ─────────────────
//
// Three surfaces used to answer "how complete is this journal?" three different
// ways: the widget's TOC ticks, JournalFullWidget._evaluateSectionsStatus (a
// plugin-filtered denominator of 7-10, no title section) and this module's
// countSectionsNeedingAttention (a fixed denominator of 10 that counted the
// title and ignored actual min/max temp, planned weight and the nutrition
// fields). The same day therefore reported two different states, and because
// the Active-Trip chip divided by a literal 10 it could never reach 100% while
// a plugin was off. JOURNAL_SECTIONS + sectionStatusForDay are now the only
// model; the three surfaces call them.

/**
 * Canonical journal sections, in editor render order. `gate` is the CANONICAL
 * plugin id (fixtures/plugin-surfaces.json5) — not the editor's option name.
 */
var JOURNAL_SECTIONS = [
  { key: 'moments', label: 'Moments', gate: null },
  { key: 'vibe', label: 'Vibe', gate: null },
  { key: 'activity', label: 'Activity', gate: null },
  { key: 'crew', label: 'Crew', gate: 'adventureTeam' },
  { key: 'links', label: 'Links', gate: null },
  { key: 'story', label: 'Story', gate: null },
  { key: 'weather', label: 'Weather', gate: 'weather' },
  { key: 'gear', label: 'Gear', gate: 'gearManager' },
  // Hydration & Springs is the Hydration & Nutrition plan's surface: every row
  // on it is a field that plan seeds (water, electrolytes, calories, protein,
  // food). With the plugin off the editor removes the card, so the canonical
  // model must not count it either — a section that is not on screen must never
  // sit in the denominator, grading a day for fields nobody can fill.
  { key: 'hydration', label: 'Hydration', gate: 'hydrationNutrition' },
  { key: 'pitch', label: 'Pitch', gate: 'pitch' }
];

/** True when the day has a usable number in `field` (string or numeric). */
function _hasNumber(v) {
  if (v === '' || v == null) return false;
  var clean = String(v).replace(/[^0-9.-]/g, '').trim();
  if (!clean) return false;
  return isFinite(parseFloat(clean));
}

/** True when `field` holds a non-empty value the USER is responsible for. */
function _hasText(v) {
  return typeof v === 'string' ? v.trim().length > 0 : (v != null && v !== '');
}

/**
 * True when `field` counts as user-logged. A value equal to the one the app
 * seeded (day.prefilled[field]) does NOT count — otherwise the forecast and
 * the hydration plan would tick the Weather/Hydration sections on a day the
 * user has not written anything in (audit 2026-09 J2).
 */
function _isLoggedField(day, field) {
  if (!day) return false;
  var v = day[field];
  if (v === '' || v == null) return false;
  var p = day.prefilled;
  if (p && typeof p === 'object' && !Array.isArray(p) &&
      Object.prototype.hasOwnProperty.call(p, field)) {
    return String(v) !== String(p[field]);
  }
  return true;
}

/** True when ANY of `fields` counts as user-logged. */
function _anyLogged(day, fields) {
  for (var i = 0; i < fields.length; i++) {
    if (_isLoggedField(day, fields[i])) return true;
  }
  return false;
}

/**
 * Hand a day's prefilled values over to the USER: the field(s) they just
 * supplied stop counting as "app-seeded", so their section can be logged.
 *
 * Prefill provenance exists so an untouched day does not open with the
 * Weather / Hydration / Activity sections already ticked (audit 2026-09 J2).
 * The other half of that rule is that the marker must not be PERMANENT, and
 * until now nothing ever dropped it: a seeded 2.5 L stayed uncounted however
 * the value got there, so the journal's summary cards (a presence test, which
 * said "Done") and the section pills (the canonical model, which said not
 * done) disagreed about the same day — the user's report was exactly that,
 * for Hydration.
 *
 * Call this at every point a value the user supplied LANDS on the day: a
 * slider drag, a pill tap, a note being typed, a full-form submit, an explicit
 * autofill. Reading or rendering a day must never call it — that would put
 * the J2 bug back.
 *
 * @param {object} day
 * @param {string[]} [fields]  fields the caller just supplied; omit to claim
 *                            the whole day (a form that submits every field).
 * @returns {object} the same day (chainable)
 */
function claimPrefilledValues(day, fields) {
  if (!day || typeof day !== 'object') return day;
  var p = day.prefilled;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return day;
  var list = Array.isArray(fields) ? fields : Object.keys(p);
  for (var i = 0; i < list.length; i++) {
    var f = list[i];
    if (typeof f !== 'string' || !f) continue;
    if (Object.prototype.hasOwnProperty.call(p, f)) delete p[f];
  }
  return day;
}

/**
 * Completeness of ONE section for one day. The predicate also covers the
 * `sectionsCollapsed` persistence and the pitch/gear/nutrition fields the old
 * three models each handled differently.
 * @param {object} day
 * @param {string} key  one of JOURNAL_SECTIONS[].key
 * @returns {boolean}
 */
function sectionDone(day, key) {
  if (!day || typeof day !== 'object') return false;
  switch (key) {
    case 'moments':
      return Array.isArray(day.moments) && day.moments.length > 0;
    case 'vibe':
      return Number(day.rating) > 0 || _hasText(day.mood) || _hasText(day.sleep) || _hasText(day.energy);
    case 'activity':
      // `_anyLogged` (not `_hasNumber`): the activity rows are now PREFILLED
      // from the loaded route (distance / ascent / estimated time), so a
      // presence test would tick this section on a day the user has not
      // touched — the J2 bug, moved to a new section.
      return _anyLogged(day, ['distance', 'elevation', 'movingTime', 'avgPace']) ||
        _hasText(day.terrain);
    case 'crew':
      return _hasText(day.crewMorale) || _hasText(day.crewNotes);
    case 'links':
      return Array.isArray(day.links) && day.links.length > 0;
    case 'story':
      return _hasText(day.notes) || (Array.isArray(day.tags) && day.tags.length > 0);
    case 'weather':
      return _anyLogged(day, ['actualCondition', 'actualMinTemp', 'actualMaxTemp']) ||
        _hasText(day.weatherNotes);
    case 'gear':
      return _anyLogged(day, ['plannedWeight', 'actualWeight']) || _hasText(day.gearNotes);
    case 'hydration':
      // hydrationNotes joins the fields: the plan summary is written into day
      // 1 as "Plan · 4.4 L/day target …" and marked prefilled, so a presence
      // test would tick Hydration from the app's own plan text.
      return _anyLogged(day, ['waterConsumed', 'electrolytes', 'springsFound',
        'nutritionCalories', 'nutritionProtein', 'nutritionFoodKg', 'hydrationNotes']);
    case 'pitch':
      return _hasText(day.pitchGround) || _hasText(day.pitchWind) ||
        _hasText(day.pitchNoise) || _hasText(day.pitchSleep) || _hasText(day.pitchNotes);
    default:
      return false;
  }
}

/**
 * The canonical completeness result for one day.
 * @param {object} dayData
 * @param {function|object} [enabled]  plugin predicate `(id) => boolean`, or a
 *                                     map `{ id: boolean }`. Omit to include
 *                                     every section.
 * @returns {{ sections: Array, done: number, total: number, pct: number }} where
 *          each section carries its canonical `num` (1-based, JOURNAL_SECTIONS
 *          order) alongside `key`/`label`/`gate`/`done`
 */
function sectionStatusForDay(dayData, enabled) {
  var isOn = function (id) {
    if (!id) return true;
    if (typeof enabled === 'function') {
      try { return enabled(id) !== false; } catch (_) { return true; }
    }
    if (enabled && typeof enabled === 'object') return enabled[id] !== false;
    return true;
  };
  var sections = [];
  for (var i = 0; i < JOURNAL_SECTIONS.length; i++) {
    var def = JOURNAL_SECTIONS[i];
    if (!isOn(def.gate)) continue;
    sections.push({
      // `num` is the CANONICAL position, NOT this array's index: a filtered
      // list renumbers the survivors, and every section anchor in the DOM is a
      // canonical id (the editor's articles are #sec-1…#sec-10 by definition).
      // Renumbering here made the quick-jump pills point at whichever section
      // happened to land on that index — with two plugins off, "7. Hydration"
      // jumped to the Weather article (user report).
      num: i + 1,
      key: def.key,
      label: def.label,
      gate: def.gate,
      done: sectionDone(dayData, def.key)
    });
  }
  var done = 0;
  for (var j = 0; j < sections.length; j++) {
    if (sections[j].done) done++;
  }
  var total = sections.length;
  return {
    sections: sections,
    done: done,
    total: total,
    pct: total > 0 ? Math.round((done / total) * 100) : 0
  };
}

/**
 * Section count (× 10) / percent across EVERY day of a journal state, so the
 * Active-Trip chip and any other "how full is my log?" readout share one
 * denominator instead of a literal 10.
 * @param {object} state
 * @param {function|object} [enabled]
 * @returns {{done: number, total: number, pct: number}|null}
 */
function journalCompletion(state, enabled) {
  var days = (state && state.days && typeof state.days === 'object') ? state.days : null;
  if (!days) return null;
  var keys = Object.keys(days);
  if (keys.length === 0) return null;
  var done = 0;
  var total = 0;
  for (var i = 0; i < keys.length; i++) {
    var st = sectionStatusForDay(days[keys[i]], enabled);
    done += st.done;
    total += st.total;
  }
  if (total === 0) return null;
  return { done: done, total: total, pct: Math.round((done / total) * 100) };
}

/**
 * Sections still needing attention on one day. Delegates to the canonical
 * model; kept for callers that only need the count.
 * @param {object} dayData
 * @param {function|object} [enabled]
 * @returns {number}
 */
function countSectionsNeedingAttention(dayData, enabled) {
  var st = sectionStatusForDay(dayData, enabled);
  return st.total - st.done;
}

// ── Social share card (item 14) ──────────────────────────────────────
// Pure server/browser-safe builder for the ⋯ "Social Share Card" action and
// the Journal's social-card preview. Kept free of window/localStorage so it
// runs in the Node RPC context (server.js delegates generateSocialShareHtml
// to this export). Mirrors the design language of src/views/SocialShareCard.html
// (dark navy surface, Inter/Sora, cyan→blue accent gradient, rounded
// corners) but as a self-contained fragment so no template engine is needed.
function _escHtml(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  });
}

function _shareScoreColor(score) {
  if (score >= 75) return '#10b981';
  if (score >= 50) return '#f59e0b';
  return '#ef4444';
}

function generateSocialShareHtml(draft, lastApiResult) {
  draft = draft || {};
  lastApiResult = lastApiResult || {};

  var title = draft.originName || draft.origin || 'Adventure';
  var location = draft.origin || '';
  var activity = draft.activity || '';
  var activityLabel = activity ? activity.charAt(0).toUpperCase() + activity.slice(1) : 'Adventure';
  // The shared effort grade (js/services/EffortGrade.mjs), not the stored
  // mirror: the exported/social score below is graded from this, and a blank
  // mirror on a run (or a stale one beside a renamed activity) published the
  // wrong rating on a share card the user cannot correct afterwards.
  var intensity = effortGrade(draft);

  var date = '';
  if (draft.startDate) {
    try { date = new Date(draft.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch (_) {}
  }
  if (!date) {
    try { date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch (_) {}
  }

  var days = Number(draft.durationDays) || 0;
  var nights = Number(draft.nights) || 0;
  var duration = '';
  if (days > 0) duration = days + (days === 1 ? ' day' : ' days');
  if (nights > 0) duration += (duration ? ' · ' : '') + nights + ' night' + (nights === 1 ? '' : 's');
  if (!duration) duration = 'Day trip';

  var distance = typeof draft.distance === 'number' ? draft.distance : 0;

  // Base pack weight from lastApiResult.totalList (non-worn, non-consumable).
  // When no item carries a packed flag, fall back to summing every item (the
  // share card is a summary, not the live checklist).
  var bpwG = 0;
  var totalList = (lastApiResult && Array.isArray(lastApiResult.totalList)) ? lastApiResult.totalList : [];
  var anyPacked = false;
  var i;
  for (i = 0; i < totalList.length; i++) {
    if (totalList[i] && totalList[i].packed === true) { anyPacked = true; break; }
  }
  for (i = 0; i < totalList.length; i++) {
    var item = totalList[i];
    if (!item) continue;
    var nm = item.name || item.item || item._name || '';
    if (!nm) continue;
    if (anyPacked && item.packed !== true) continue;
    var wt = Number(item.weight || item.weightG) || 0;
    var isWorn = item.weightType === 'worn' || Number(item.weightType) === 1;
    var isCons = item.weightType === 'consumable' || Number(item.weightType) === 2;
    if (!isWorn && !isCons) bpwG += wt;
  }
  var weight = bpwG > 0 ? (bpwG / 1000).toFixed(2) : '0';

  // Mission score: the CANONICAL first. This card used to run an
  // intensity-only heuristic with no canonical call at all, so a trip the
  // scorer marked unscored (score: null — no captured forecast) still shared a
  // number: the same fabrication every score surface removed (user rule: "we
  // cannot say 100 score if we don't have the forecast available"). The
  // heuristic now runs ONLY for a bundle without the canonical (a pre-boot
  // share), and a canonical null stays null — the score badge is omitted.
  var score = null;
  var canonicalAnswered = false;
  try {
    if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') {
      var _shareDraft = (typeof window.tdEnvScoreDraft === 'function')
        ? (window.tdEnvScoreDraft(draft) || draft) : draft;
      var _shareInfo = window.atComputeTripScore(_shareDraft);
      canonicalAnswered = !!_shareInfo;
      if (_shareInfo && typeof _shareInfo.score === 'number' && isFinite(_shareInfo.score)) {
        score = Math.round(_shareInfo.score);
      }
    }
  } catch (_) { canonicalAnswered = false; }
  if (score == null && !canonicalAnswered) {
    score = intensity === 'low' ? 92 : (intensity === 'high' ? 65 : 78);
  }
  // The weather half belongs to the HEURISTIC only: with a canonical number it
  // would re-derive a second, weather-only score and overwrite the answer.
  var c = (!canonicalAnswered && score != null) ? (lastApiResult && lastApiResult.current) : null;
  if (c) {
    var wind = typeof c.wind === 'number' ? c.wind : 0;
    var rain = typeof c.rain === 'number' ? c.rain : 0;
    var temp = typeof c.temp === 'number' ? c.temp : 0;
    var ded = 0;
    if (typeof window !== 'undefined' && typeof window.computeWindPenalty === 'function') ded += window.computeWindPenalty(wind, 30);
    else if (wind >= 30) ded += Math.max(0, Math.round((wind - 25) * 1.2));
    if (typeof window !== 'undefined' && typeof window.computeRainPenalty === 'function') ded += window.computeRainPenalty(rain, 30);
    else if (rain >= 20) ded += Math.round(rain / 5);
    if (temp <= 0 || temp >= 35) ded += (temp <= 0 ? 10 : 8);
    if (typeof c.uvi === 'number' && c.uvi >= 8) {
      if (typeof window !== 'undefined' && typeof window.computeUvPenalty === 'function') ded += window.computeUvPenalty(c.uvi, 8);
      else ded += 5;
    }
    if (typeof window !== 'undefined' && typeof window.applyIntensityAdjustment === 'function') ded = window.applyIntensityAdjustment(ded, intensity);
    else { if (intensity === 'high') ded += 10; else if (intensity === 'low') ded -= 5; }
    score = (typeof window !== 'undefined' && typeof window.clampScore === 'function')
      ? window.clampScore(100 - ded)
      : Math.max(0, Math.min(100, 100 - ded));
  }
  if (score != null) score = Math.max(0, Math.min(100, score));
  var scoreColor = score == null ? 'rgba(226,232,240,0.9)' : _shareScoreColor(score);

  var tags = [];
  if (activityLabel) tags.push(activityLabel);
  if (duration) tags.push(duration);
  if (distance > 0) tags.push(Math.round(distance) + ' km');
  if (bpwG > 0) tags.push(bpwG <= 4500 ? 'UL Dialed' : (bpwG / 1000).toFixed(2) + ' kg');
  // Reskin (polishing pass): tag chips now carry the app's cyan accent
  // (inline-styled — the fragment renders inside a sandboxed iframe, so
  // no external stylesheet is available; the old `sc-tag` class had no
  // CSS anywhere and rendered as unstyled text).
  var tagsHtml = tags.map(function (t) {
    return '<span style="background:rgba(6,182,212,0.12);color:#67e8f9;padding:5px 11px;border-radius:999px;font-size:10px;font-weight:800;border:1px solid rgba(6,182,212,0.28);">' + _escHtml(t) + '</span>';
  }).join('');

  var escTitle = _escHtml(title);
  var escLocation = _escHtml(location);

  // Reskin (polishing pass): mirrors the deployed app language — navy glass
  // surface, cyan→blue→purple tri-color top bar (the Active Trip card
  // accent), Sora display type over the hero photo (fallback: tri-color
  // gradient), glass stat chips with cyan labels, and a brand footer
  // instead of the old #ULAdventurePlanner hashtag. All styles are inline
  // because the fragment renders inside a sandboxed iframe.
  var photoStyle = '';
  if (draft.photoUrl) {
    photoStyle = 'background-image:linear-gradient(rgba(10,16,30,0.25),rgba(10,16,30,0.72)),url(\'' + _escHtml(draft.photoUrl) + '\');background-size:cover;background-position:center;';
  } else {
    photoStyle = 'background:linear-gradient(135deg,#0e7490 0%,#1d4ed8 55%,#6d28d9 100%);';
  }

  return '<div style="box-sizing:border-box;width:100%;max-width:520px;margin:0 auto;border-radius:20px;overflow:hidden;background:#0b1220;border:1px solid rgba(255,255,255,0.10);box-shadow:0 24px 60px rgba(0,0,0,0.55);color:#e2e8f0;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:left;">' +
    '<div style="height:4px;background:linear-gradient(90deg,#06b6d4 0%,#3b82f6 55%,#8b5cf6 100%);"></div>' +
    '<div style="height:190px;' + photoStyle + 'position:relative;display:flex;align-items:flex-end;padding:18px 24px;box-sizing:border-box;">' +
      '<div style="position:absolute;top:16px;left:24px;right:24px;display:flex;justify-content:space-between;align-items:center;">' +
        '<span style="font-family:Sora,Inter,sans-serif;font-weight:800;letter-spacing:0.14em;font-size:11px;color:rgba(255,255,255,0.92);text-shadow:0 1px 6px rgba(0,0,0,0.45);">TRIP DIALED</span>' +
        '<span style="background:rgba(8,12,24,0.55);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:5px 12px;border-radius:999px;font-size:10px;font-weight:800;border:1px solid rgba(255,255,255,0.20);color:' + scoreColor + ';box-shadow:0 4px 14px rgba(0,0,0,0.35);">' + (score == null ? '' : '&#128737;&#65039; ' + score + '/100') + '</span>' +
      '</div>' +
      '<div style="width:100%;">' +
        '<div style="font-family:Sora,Inter,sans-serif;font-weight:800;font-size:23px;line-height:1.18;color:#ffffff;text-transform:uppercase;letter-spacing:0.6px;text-shadow:0 2px 10px rgba(0,0,0,0.5);">' + escTitle + '</div>' +
        '<div style="margin-top:7px;font-size:12px;font-weight:600;color:rgba(255,255,255,0.88);text-shadow:0 1px 6px rgba(0,0,0,0.45);">' + (escLocation ? '&#128205; ' + escLocation + ' &nbsp;&middot;&nbsp; ' : '') + _escHtml(date) + '</div>' +
      '</div>' +
    '</div>' +
    '<div style="padding:22px 24px;">' +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:18px;">' +
        '<div style="background:rgba(255,255,255,0.045);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:12px 8px;text-align:center;">' +
          '<span style="display:block;font-size:9px;letter-spacing:0.14em;font-weight:800;color:#7dd3fc;text-transform:uppercase;margin-bottom:6px;">Distance</span>' +
          '<span style="font-size:16px;font-weight:800;color:#f8fafc;">&#128207; ' + (distance > 0 ? _escHtml(Math.round(distance)) + 'km' : '--') + '</span>' +
        '</div>' +
        '<div style="background:rgba(255,255,255,0.045);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:12px 8px;text-align:center;">' +
          '<span style="display:block;font-size:9px;letter-spacing:0.14em;font-weight:800;color:#7dd3fc;text-transform:uppercase;margin-bottom:6px;">Pack Weight</span>' +
          '<span style="font-size:16px;font-weight:800;color:#f8fafc;">&#9878;&#65039; ' + (bpwG > 0 ? weight + 'kg' : '--') + '</span>' +
        '</div>' +
        '<div style="background:rgba(255,255,255,0.045);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:12px 8px;text-align:center;">' +
          '<span style="display:block;font-size:9px;letter-spacing:0.14em;font-weight:800;color:#7dd3fc;text-transform:uppercase;margin-bottom:6px;">Duration</span>' +
          '<span style="font-size:16px;font-weight:800;color:#f8fafc;">&#128197; ' + _escHtml(duration) + '</span>' +
        '</div>' +
      '</div>' +
      (tagsHtml ? '<div style="display:flex;flex-wrap:wrap;gap:6px;">' + tagsHtml + '</div>' : '') +
      '<div style="margin-top:18px;padding-top:14px;border-top:1px solid rgba(255,255,255,0.08);display:flex;justify-content:space-between;align-items:center;gap:12px;">' +
        '<span style="font-size:9px;letter-spacing:0.24em;text-transform:uppercase;color:rgba(148,163,184,0.75);font-weight:800;">TRIP DIALED</span>' +
        '<span style="font-size:9px;letter-spacing:0.18em;text-transform:uppercase;color:rgba(148,163,184,0.5);font-weight:700;">UL ADVENTURE PLANNER</span>' +
      '</div>' +
    '</div>' +
  '</div>';
}

// ── Global registration for legacy inlining ───────────────────────────────

if (typeof window !== 'undefined') {
  window.JournalService = {
    generateId: generateId,
    createEmptyDay: createEmptyDay,
    migrateJournalState: migrateJournalState,
    hydrateJournalFromTrip: hydrateJournalFromTrip,
    readJournalState: readJournalState,
    saveJournalState: saveJournalState,
    appendIntake: appendIntake,
    readIntake: readIntake,
    readIntakeFoodGrams: readIntakeFoodGrams,
    removeIntake: removeIntake,
    calculateGearDelta: calculateGearDelta,
    countSectionsNeedingAttention: countSectionsNeedingAttention,
    // Canonical completeness model (audit 2026-09 J3) — every surface that
    // reports "N of M logged" or a journal % must call these.
    JOURNAL_SECTIONS: JOURNAL_SECTIONS,
    sectionDone: sectionDone,
    sectionStatusForDay: sectionStatusForDay,
    // The other half of the prefill rule: a value the user supplied belongs to
    // them (see claimPrefilledValues). Every editor calls this where input
    // lands on a day.
    claimPrefilledValues: claimPrefilledValues,
    // The forecast ONE day should open with (user report: the Weather card
    // opened "Not set" over a trip the Conditions card was forecasting). The
    // editor and the hydration seed read this same resolution.
    tripWeatherSeed: tripWeatherSeed,
    // Day labels (user request): the trip start + 'Sat 19' for a day key, ONE
    // implementation for the day nav and the PDF.
    readTripStartRaw: readTripStartRaw,
    dayDateLabel: dayDateLabel,
    dayDateISO: dayDateISO,
    journalCompletion: journalCompletion,
    generateSocialShareHtml: generateSocialShareHtml,
    STORAGE_KEY: STORAGE_KEY,
    CURRENT_SCHEMA_VERSION: CURRENT_SCHEMA_VERSION
  };
}

export {
  generateId,
  createEmptyDay,
  migrateJournalState,
  hydrateJournalFromTrip,
  readJournalState,
  saveJournalState,
  appendIntake,
  readIntakeFoodGrams,
  readIntake,
  removeIntake,
  calculateGearDelta,
  countSectionsNeedingAttention,
  JOURNAL_SECTIONS,
  sectionDone,
  sectionStatusForDay,
  claimPrefilledValues,
  tripWeatherSeed,
  readTripStartRaw,
  dayDateLabel,
  dayDateISO,
  journalCompletion,
  generateSocialShareHtml,
  STORAGE_KEY,
  CURRENT_SCHEMA_VERSION
};
