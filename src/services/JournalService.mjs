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
    moments: []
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
 * Reads journal state from storage with safe fallback and migration.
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

  return migrateJournalState(raw);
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
  if (!dayData.waterConsumed && !dayData.electrolytes) pending++;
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
// (dark navy surface, Inter/Outfit, cyan→blue accent gradient, rounded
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
    if (wind >= 30) ded += Math.round((wind - 25) * 1.2);
    if (rain >= 20) ded += Math.round(rain / 5);
    if (temp <= 0 || temp >= 35) ded += (temp <= 0 ? 10 : 8);
    if (typeof c.uvi === 'number' && c.uvi >= 8) ded += 5;
    if (intensity === 'high') ded += 10;
    else if (intensity === 'low') ded -= 5;
    score = Math.max(0, Math.min(100, 100 - ded));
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
  // accent), Outfit display type over the hero photo (fallback: tri-color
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
        '<span style="font-family:Outfit,Inter,sans-serif;font-weight:800;letter-spacing:0.14em;font-size:11px;color:rgba(255,255,255,0.92);text-shadow:0 1px 6px rgba(0,0,0,0.45);">TRIP DIALED</span>' +
        '<span style="background:rgba(8,12,24,0.55);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:5px 12px;border-radius:999px;font-size:10px;font-weight:800;border:1px solid rgba(255,255,255,0.20);color:' + scoreColor + ';box-shadow:0 4px 14px rgba(0,0,0,0.35);">&#128737;&#65039; ' + score + '/100</span>' +
      '</div>' +
      '<div style="width:100%;">' +
        '<div style="font-family:Outfit,Inter,sans-serif;font-weight:800;font-size:23px;line-height:1.18;color:#ffffff;text-transform:uppercase;letter-spacing:0.6px;text-shadow:0 2px 10px rgba(0,0,0,0.5);">' + escTitle + '</div>' +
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
  readJournalState,
  saveJournalState,
  calculateGearDelta,
  countSectionsNeedingAttention,
  generateSocialShareHtml,
  STORAGE_KEY,
  CURRENT_SCHEMA_VERSION
};
