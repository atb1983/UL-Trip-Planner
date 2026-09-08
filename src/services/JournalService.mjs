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

var STORAGE_KEY = 'td_active_trip_journal';
var CURRENT_SCHEMA_VERSION = 1;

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
    sectionsCollapsed: [],
    pitchGround: '',
    pitchWind: '',
    pitchNoise: '',
    pitchSleep: '',
    pitchNotes: ''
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

    empty.moments = [];
    if (Array.isArray(src.moments)) {
      for (var m = 0; m < src.moments.length; m++) {
        var mom = src.moments[m];
        if (mom && typeof mom === 'object') {
          empty.moments.push({
            id: mom.id || generateId('mom'),
            icon: mom.icon || '📍',
            text: mom.text || '',
            time: mom.time || ''
          });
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
 * True when the stored journal carries no trip identity AND no user data —
 * the only state hydration may seed from the trip draft. A user who has
 * written anything (or set a name/title) keeps their journal untouched.
 * @param {object} state
 * @returns {boolean}
 */
function _isJournalPristine(state) {
  if (!state || typeof state !== 'object') return false;
  if (state.tripName || state.tripDesc || state.tripPhotoUrl) return false;
  var days = state.days || {};
  var keys = Object.keys(days);
  if (keys.length > 1) return false;
  var day = days[keys[0]];
  if (!day || typeof day !== 'object') return true;
  if (day.title || day.rating || day.mood || day.sleep || day.energy ||
      day.crewMorale || day.crewNotes || day.distance || day.elevation ||
      day.movingTime || day.avgPace || day.terrain || day.waterConsumed ||
      day.electrolytes || day.springsFound || day.hydrationNotes ||
      day.nutritionCalories || day.nutritionProtein || day.nutritionFoodKg ||
      day.plannedWeight || day.actualWeight || day.gearDelta || day.gearNotes ||
      day.predictedCondition || day.predictedMinTemp || day.predictedMaxTemp ||
      day.actualCondition || day.actualMinTemp || day.actualMaxTemp ||
      day.weatherNotes || day.notes ||
      (Array.isArray(day.tags) && day.tags.length) ||
      (Array.isArray(day.links) && day.links.length) ||
      (Array.isArray(day.moments) && day.moments.length)) return false;
  return true;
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
 * Fetch the trip's forecast ONCE from the shared weather service
 * (window.__tdWeatherService, the same seam ActiveTripView uses). Returns
 * the raw daily array (today-anchored) or null when unavailable so
 * hydration degrades gracefully ("if available"). Fetched a single time
 * per hydration — mapping N day entries must never fire N provider calls.
 * @param {object} draft
 * @returns {Array|null}
 */
function _journalDailyForecast(draft) {
  try {
    if (typeof window === 'undefined' || !window.__tdWeatherService ||
        typeof window.__tdWeatherService.getWeatherData !== 'function') return null;
    var origin = draft.origin || draft.originName || '';
    if (!origin) return null;
    var fcSource = draft.forecastSource || 'live';
    var wd = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
    if (!wd || !Array.isArray(wd.daily) || wd.daily.length === 0) return null;
    return wd.daily;
  } catch (_) { return null; }
}

/** Map one weather-service daily entry onto the journal's predicted fields. */
function _journalForecastFromDaily(day) {
  if (!day || typeof day !== 'object') return null;
  var peak = day.peak || {};
  var cold = day.cold || {};
  var hi = (typeof day.actualHigh === 'number') ? day.actualHigh : peak.temp;
  var lo = (typeof day.actualLow === 'number') ? day.actualLow : cold.temp;
  var condition = peak.condition || (day.start && day.start.condition) || '';
  return {
    condition: String(condition),
    minTemp: (typeof lo === 'number' && isFinite(lo)) ? String(Math.round(lo)) : '',
    maxTemp: (typeof hi === 'number' && isFinite(hi)) ? String(Math.round(hi)) : ''
  };
}

/**
 * Seeds a pristine journal from the current trip draft (user request):
 * trip name/description/cover, a day entry per planned duration day (D0..Dn)
 * with day + date titles, planned base pack weight, the hydration plan, and
 * the per-day predicted forecast — every field "if available". Never touches
 * a journal the user has already started writing in.
 * @param {object} state
 * @returns {object}
 */
function hydrateJournalFromTrip(state) {
  if (!state || typeof state !== 'object') return state;
  if (!_isJournalPristine(state)) return state;
  var draft = _readTripDraftForJournal();
  if (!draft) return state;
  try {
    // Trip identity.
    if (!state.tripName) {
      state.tripName = draft.tripName || draft.routeName || draft.destinationName ||
        draft.destination || draft.originName || draft.origin || '';
    }
    if (!state.tripDesc) {
      var parts = [];
      if (draft.activity) {
        var act = String(draft.activity);
        parts.push(act.charAt(0).toUpperCase() + act.slice(1));
      }
      var origin = draft.originName || draft.origin;
      var dest = draft.destinationName || draft.destination;
      if (origin) parts.push(origin);
      if (dest && dest !== origin) parts.push(dest);
      state.tripDesc = parts.join(' · ');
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
    var count = 1;
    if (typeof draft.durationDays === 'number' && isFinite(draft.durationDays)) {
      count = Math.max(1, Math.min(14, Math.round(draft.durationDays)));
    }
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
      if (typeof window !== 'undefined' && window.HydrationScenarioCalculator &&
          typeof window.HydrationScenarioCalculator.calculate === 'function') {
        var scIn = (typeof window.HydrationScenarioCalculator.tripDraftScenario === 'function')
          ? window.HydrationScenarioCalculator.tripDraftScenario(draft)
          : draft;
        hydPlan = window.HydrationScenarioCalculator.calculate(scIn) || null;
      }
    } catch (_) { hydPlan = null; }
    var daily = _journalDailyForecast(draft);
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
      if (!day.plannedWeight && typeof draft.packWeight === 'number' && draft.packWeight > 0) {
        day.plannedWeight = String(draft.packWeight);
      }
      // Hydration plan pieces that map 1:1 onto journal fields. The plan
      // carries per-day totals (L / tabs / kcal / g / kg) — prefill the
      // day so the section opens with the widget's numbers.
      if (!day.waterConsumed && hydPlan && hydPlan.totalWater) {
        day.waterConsumed = String(Math.round(hydPlan.totalWater * 10) / 10);
      } else if (!day.waterConsumed && typeof draft.hydrationTarget === 'number' && draft.hydrationTarget > 0) {
        day.waterConsumed = String(Math.round(draft.hydrationTarget * 10) / 10);
      }
      if (!day.electrolytes && draft.electrolytes) {
        day.electrolytes = String(draft.electrolytes);
      } else if (!day.electrolytes && hydPlan && hydPlan.electrolytes) {
        day.electrolytes = String(hydPlan.electrolytes);
      }
      if (hydPlan) {
        if (!day.nutritionCalories && (hydPlan.humanCalories || hydPlan.totalCalories)) {
          var kcal = Math.round(hydPlan.humanCalories || hydPlan.totalCalories);
          if (kcal > 0) day.nutritionCalories = String(kcal);
        }
        if (!day.nutritionProtein && hydPlan.protein) {
          day.nutritionProtein = String(hydPlan.protein);
        }
        if (!day.nutritionFoodKg && hydPlan.foodKg) {
          day.nutritionFoodKg = String(Math.round(hydPlan.foodKg * 100) / 100);
        }
      }
      var fc = (daily && Array.isArray(daily)) ? _journalForecastFromDaily(daily[d] || daily[0]) : null;
      if (fc) {
        if (!day.predictedCondition && fc.condition) day.predictedCondition = fc.condition;
        if (!day.predictedMinTemp && fc.minTemp) day.predictedMinTemp = fc.minTemp;
        if (!day.predictedMaxTemp && fc.maxTemp) day.predictedMaxTemp = fc.maxTemp;
        // Forecast prefill (user request): seed the ACTUAL weather rows from
        // the forecast too, so the Weather section opens with the plan's
        // numbers the user can correct after the trip.
        if (!day.actualCondition && fc.condition) day.actualCondition = fc.condition;
        if (!day.actualMinTemp && fc.minTemp) day.actualMinTemp = fc.minTemp;
        if (!day.actualMaxTemp && fc.maxTemp) day.actualMaxTemp = fc.maxTemp;
      }
      days[key] = day;
    }
    state.days = days;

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
        }
      }
    }
    return state;
  } catch (_) { return state; }
}

/**
 * Reads journal state from storage with safe fallback and migration. A
 * pristine journal is auto-seeded from the trip draft (hydrateJournalFromTrip)
 * so the field log opens pre-filled with the trip's available information.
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

  return hydrateJournalFromTrip(migrateJournalState(raw));
}

/**
 * Saves journal state to storage with schema version stamped.
 * @param {object} state
 */
function saveJournalState(state) {
  if (!state || typeof state !== 'object') return;
  state.version = CURRENT_SCHEMA_VERSION;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch (_) {}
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

/**
 * Evaluates how many sections have not been filled out for the day.
 * @param {object} dayData
 * @returns {number}
 */
function countSectionsNeedingAttention(dayData) {
  if (!dayData) return 10;
  var pending = 0;
  if (!dayData.title && !dayData.rating) pending++;
  if (!dayData.mood && !dayData.sleep && !dayData.energy) pending++;
  if (!dayData.moments || dayData.moments.length === 0) pending++;
  if (!dayData.crewMorale && !dayData.crewNotes) pending++;
  if (!dayData.distance && !dayData.elevation && !dayData.movingTime) pending++;
  if (!dayData.waterConsumed && !dayData.electrolytes && !dayData.nutritionCalories) pending++;
  if (!dayData.actualWeight && !dayData.gearNotes) pending++;
  if (!dayData.actualCondition && !dayData.weatherNotes) pending++;
  if (!dayData.links || dayData.links.length === 0) pending++;
  if (!dayData.notes && (!dayData.tags || dayData.tags.length === 0)) pending++;
  return pending;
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
  var intensity = draft.intensity || 'mod';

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

  // Mission score: mirror the AT heuristic (intensity-based + weather
  // deductions when lastApiResult carries a current observation).
  var score = intensity === 'low' ? 92 : (intensity === 'high' ? 65 : 78);
  var c = lastApiResult && lastApiResult.current;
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
  score = Math.max(0, Math.min(100, score));
  var scoreColor = _shareScoreColor(score);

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
        '<span style="background:rgba(8,12,24,0.55);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:5px 12px;border-radius:999px;font-size:10px;font-weight:800;border:1px solid rgba(255,255,255,0.20);color:' + scoreColor + ';box-shadow:0 4px 14px rgba(0,0,0,0.35);">&#128737;&#65039; ' + score + '/100</span>' +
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
    calculateGearDelta: calculateGearDelta,
    countSectionsNeedingAttention: countSectionsNeedingAttention,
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
  calculateGearDelta,
  countSectionsNeedingAttention,
  generateSocialShareHtml,
  STORAGE_KEY,
  CURRENT_SCHEMA_VERSION
};
