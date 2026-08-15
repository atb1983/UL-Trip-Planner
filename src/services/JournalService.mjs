/**
 * JournalService.mjs — Shared state, validation, and storage schema for Trip Journal.
 * =================================================================================
 *
 * Provides:
 *   - Versioned localStorage persistence ('td_active_trip_journal', schema v1)
 *   - Migration from legacy schema formats
 *   - Clean default day state (no fake hardcoded numbers)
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

    // Migrate fields & legacy names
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
    activeDay: activeDay,
    days: days
  };
}

/**
 * Reads journal state from storage with migration and designer draft integration.
 * @returns {object}
 */
function readJournalState() {
  var state = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        state = migrateJournalState(parsed);
      }
    }
  } catch (_) {}

  if (!state) {
    state = migrateJournalState(null);
  }

  // Check if trip designer has destination / name
  if (!state.tripName) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var draftRaw = window.localStorage.getItem('td_shell_designer_draft');
        if (draftRaw) {
          var draft = JSON.parse(draftRaw);
          if (draft) {
            state.tripName = draft.name || draft.locationName || draft.destination || '';
          }
        }
      }
    } catch (_) {}
  }

  return state;
}

/**
 * Saves journal state to storage.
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
 * @returns {string} e.g. '-0.3 kg' or '+0.5 kg'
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
 * Counts how many sections need attention in a day's journal.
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

// Global attachment for script/browser compatibility
if (typeof window !== 'undefined') {
  window.JournalService = {
    STORAGE_KEY: STORAGE_KEY,
    CURRENT_SCHEMA_VERSION: CURRENT_SCHEMA_VERSION,
    generateId: generateId,
    createEmptyDay: createEmptyDay,
    migrateJournalState: migrateJournalState,
    readJournalState: readJournalState,
    saveJournalState: saveJournalState,
    calculateGearDelta: calculateGearDelta,
    countSectionsNeedingAttention: countSectionsNeedingAttention
  };
}

export {
  STORAGE_KEY,
  CURRENT_SCHEMA_VERSION,
  generateId,
  createEmptyDay,
  migrateJournalState,
  readJournalState,
  saveJournalState,
  calculateGearDelta,
  countSectionsNeedingAttention
};
