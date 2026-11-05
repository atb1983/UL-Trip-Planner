/**
 * JournalFullWidget.mjs — Side-panel companion inspector widget for the Trip Journal.
 * ===================================================================================
 * Aligned 1:1 with Trip Journal canvas widget schema & harmonic chromatic spectrum.
 *
 * Companion Features (Non-redundant synthesis):
 *   - Trip Overview Card with active day badge & live cover photo sync.
 *   - Overall 9-Section Progress & Readiness Gauge (e.g. 5/9 Completed).
 *   - Interactive Quick-Jump Chromatic Section Pills (1. Vibe .. 9. Hydration)
 *     that jump directly to and focus the corresponding section on the main canvas!
 *   - Key Synthesis Snapshot:
 *       • Movement (Distance, Elevation gain, Moving pace)
 *       • Gear Plan vs Actual Delta (+/- variance alert)
 *       • Water & Hydration log
 *       • Weather reality check (Forecast vs Actual condition & temp)
 *       • Morale & Energy state
 *   - Highlights Stream: Recent trail moments with time chips.
 *   - Direct Quick-Log input from the companion panel.
 *   - Export / Copy Day Summary to Clipboard tool for fast sharing.
 *
 * Public API:
 *   mountJournalFull(slotEl, props) -> fills slot.innerHTML + wires handlers
 *   unmountJournalFull(slotEl) -> clears slot
 */

'use strict';

// Gear pack state, read through GearPackCore's OWN seams. The journal used to
// read nothing and print an empty card; the temptation is to read the
// `td_gear_*` keys directly, which is the ownership violation
// `audit:gear-storage-ownership` exists to catch — the checklist is keyed by the
// item's OWN name while these helpers normalize, so a raw read reports a packed
// item as unpacked. `_mergeGhostRows` is part of the same rule: the
// packed-but-not-in-closet rows live in their own key, and a card that reads
// only the closet drops them from a pack the user can see.
/* THE ROW'S OWN VOCABULARY, from the same module the checklist reads: a summary
   that re-derives the category, the glyph or the role is a second opinion about
   the same bag, which is how this tab came to list categories in first-seen
   order, print no glyphs, name no role and count worn items in the pack's
   weight (user report). The last eight are that vocabulary. */
import {
  _getPackedState as _gpGetPackedState,
  _getGearItems as _gpGetGearItems,
  _packedKeySet as _gpPackedKeySet,
  _normGearName as _gpNormGearName,
  gearRowWeight as _gpGearRowWeight,
  _getUsedState as _gpGetUsedState,
  _mergeGhostRows as _gpMergeGhostRows,
  _planBaseKeyOf as _gpPlanBaseKey,
  gearPackPlanRowNames as _gpPlanRowNames,
  _catOfItem as _gpCatOfItem,
  _catKey as _gpCatKey,
  _catLabel as _gpCatLabel,
  _catIcon as _gpCatIcon,
  _catRank as _gpCatRank,
  _checklistSubRank as _gpChecklistSubRank,
  _countsAs as _gpCountsAs,
  _itemVisual as _gpItemVisual,
} from '/js/widgets/GearPackCore.mjs';

// The AFTERCARE rules and their tick store, from the one module that owns both
// (js/gear-care.mjs): the wrap hub's card, the PDF's care page and this tab must
// answer the same question the same way, and a local copy would let them drift.
import {
  factsFromTrip as gcFactsFromTrip,
  plan as gcCarePlan,
  doneMap as gcCareDoneMap,
  setDone as gcCareSetDone,
  clearDone as gcCareClearDone,
  progressOf as gcCareProgress,
  stepId as gcCareStepId,
  itemProgress as gcCareItemProgress,
  tripKeyOf as gcCareTripKey,
} from '/js/gear-care.mjs';

var STORAGE_KEY = 'td_active_trip_journal';
var CURRENT_SCHEMA_VERSION = 1;
// Historical Trip Details tab (Briefing / Gear Packed / Journal) — session
// scope, defaulting to the briefing first (mirrors the Active Trip flow).
var _jfHistTab = 'briefing';


// Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs).
// This file had `distance → km` in one place and a seed order of
// `estimatedDistance → distance → distanceKm → km → mp.*` in another.
function _jfwTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}
function _readState() {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.readJournalState === 'function') {
    return window.JournalService.readJournalState();
  }
  var state = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) state = JSON.parse(raw);
    }
  } catch (_) {}

  if (!state || !state.days) {
    state = {
      version: CURRENT_SCHEMA_VERSION,
      tripName: '',
      tripDesc: '',
      tripPhotoUrl: '',
      activeDay: 'D0',
      days: { D0: {} }
    };
  }
  return state;
}

function _saveState(state) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.saveJournalState === 'function') {
    window.JournalService.saveJournalState(state);
    return;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      state.version = CURRENT_SCHEMA_VERSION;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch (_) {}
}

function _esc(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _formatNumber(val) {
  if (val === '' || val == null) return null;
  var clean = String(val).replace(/[^0-9.-]/g, '').trim();
  if (!clean) return null;
  var num = parseFloat(clean);
  return isNaN(num) ? null : num;
}

function _formatUnit(val, unit, fallback) {
  fallback = fallback || 'Not set';
  var n = _formatNumber(val);
  if (n === null) return fallback;
  return n + (unit ? ' ' + unit : '');
}

function _formatElevation(val, fallback) {
  fallback = fallback || 'Not set';
  var n = _formatNumber(val);
  if (n === null) return fallback;
  var sign = n > 0 ? '+' : '';
  return sign + Number(n).toLocaleString() + ' m';
}

function _formatTime(val, fallback) {
  fallback = fallback || 'Not set';
  var n = _formatNumber(val);
  if (n === null) return fallback;
  var h = Math.floor(n);
  var m = Math.round((n - h) * 60);
  return h + 'h ' + (m < 10 ? '0' : '') + m + 'm';
}

function _calculateDelta(planned, actual) {
  if (typeof window !== 'undefined' && window.JournalService && typeof window.JournalService.calculateGearDelta === 'function') {
    return window.JournalService.calculateGearDelta(planned, actual);
  }
  var p = _formatNumber(planned);
  var a = _formatNumber(actual);
  if (p === null || a === null) return '';
  var diff = a - p;
  var sign = diff > 0 ? '+' : '';
  return sign + diff.toFixed(1) + ' kg';
}

function _jfPluginEnabled(id) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      return !!window.globalIsPluginEnabled(id);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('plugin_' + id) !== 'false';
    }
  } catch (_) {}
  return true;
}

// Mirror of the editor's moment meta (JournalWidget._momentMetaHtml): moments
// now carry the best-effort trip location + day date when logged, and every
// moment list (editor rows, summary drawer, companion feed) shows them the
// same way so the data never disappears in read-only surfaces.
function _jfMomentMeta(m) {
  if (!m) return '';
  var location = String(m.location || '').trim();
  var date = String(m.date || '').trim();
  if (!location && !date) return '';
  return '<span class="moment-meta">' + (location ? '📍 ' + _esc(location) + (date ? ' · ' : '') : '') + (date ? '📅 ' + _esc(date) : '') + '</span>';
}

// Display label for a stored day key. The journal shows human 1-based day
// numbers, and the codebase keeps TWO key spaces: the live editor stores
// days as "D0", "D1", … (first day = D0 → "Day 1"), while archived trips
// are re-keyed 1-based ("D1", "D2", … → "Day 1", "Day 2"). Pass
// zeroBased=true for the live D0 space, false for archived D1 keys.
function _jfDayLabel(dayKey, zeroBased) {
  var s = String(dayKey || '');
  var n = parseInt(s.replace(/[^0-9]/g, ''), 10);
  if (isNaN(n)) return s;
  if (zeroBased == null) zeroBased = /^D0(\D|$)/.test(s);
  return 'Day ' + (zeroBased ? n + 1 : n);
}

// Detect the day-key space of an enumerated day list: live D0-based keys
// contain a "D0" entry; archived D1-based lists never do. Empty lists
// default to the live D0 space (the editor's own default day).
function _jfZeroBasedDayKeys(keys) {
  keys = keys || [];
  for (var i = 0; i < keys.length; i++) {
    if (/^D0(\D|$)/.test(String(keys[i]))) return true;
  }
  return keys.length === 0;
}

// Ordering mirrors the editor (moments first) and respects plugin gates so
// the companion pills always match the sections actually rendered.
// Chroma per section, indexed by the canonical render order. Kept here (not in
// the service) because it is presentation, and the service is browser-safe
// pure data.
var JF_SECTION_CHROMA = [
  'var(--td-chroma-1, #06b6d4)',
  'var(--td-chroma-2, #38bdf8)',
  'var(--td-chroma-3, #6366f1)',
  'var(--td-chroma-4, #a855f7)',
  'var(--td-chroma-5, #ec4899)',
  'var(--td-chroma-6, #ef4444)',
  'var(--td-chroma-7, #f97316)',
  'var(--td-chroma-8, #f59e0b)',
  'var(--td-chroma-9, #10b981)',
  'var(--text-secondary, #94a3b8)'
];

// Section completeness comes from the ONE canonical model
// (JournalService.sectionStatusForDay). This used to be a second, independent
// implementation with its own predicates, its own plugin-filtered denominator
// and no title section, so the same day reported a different state here and in
// the Active-Trip chip (audit 2026-09 J3). The `gearOn` argument is retained
// for call-site compatibility and folds into the plugin predicate.
/**
 * Scroll the journal to ONE section and flash it — the single jump
 * implementation, used by the quick-jump pills AND by a host that opened the
 * panel AT a section (`props.jumpSec`, e.g. the Active Trip's completion ring,
 * so "6/9" lands on the section that would make it 7).
 *
 * A host-supplied id becomes a CSS selector, so it is squeezed to the shape
 * every anchor actually uses (`sec-<num>`): the value crosses a boundary, and a
 * selector built from arbitrary text is how one surface's data reaches
 * another's DOM. Returns true when a target was found.
 */
function _jfJumpToSection(secId) {
  var safe = String(secId == null ? '' : secId).replace(/[^A-Za-z0-9_-]/g, '');
  if (!safe || typeof document === 'undefined' || typeof document.querySelector !== 'function') return false;
  var target = document.querySelector('#' + safe);
  if (!target) return false;
  if (target.classList && target.classList.contains('collapsed')) {
    target.classList.remove('collapsed');
    var head = target.querySelector('.jcard-head');
    if (head && head.setAttribute) head.setAttribute('aria-expanded', 'true');
  }
  if (typeof target.scrollIntoView === 'function') {
    try { target.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) { /* no smooth scroll */ }
  }
  if (target.style) {
    target.style.outline = '2px solid var(--accent, #06b6d4)';
    target.style.boxShadow = '0 0 24px rgba(6, 182, 212, 0.4)';
    setTimeout(function () {
      target.style.outline = '';
      target.style.boxShadow = '';
    }, 1400);
  }
  return true;
}

function _evaluateSectionsStatus(dayData, gearOn) {
  var svc = (typeof window !== 'undefined' && window.JournalService) ? window.JournalService : null;
  if (!svc || typeof svc.sectionStatusForDay !== 'function') {
    // Pre-load race (or a sandboxed harness): report nothing logged rather
    // than guessing with a divergent rule set.
    return { items: [], completedCount: 0, total: 0 };
  }
  var status = svc.sectionStatusForDay(dayData || {}, function (id) {
    if (id === 'gearManager' && gearOn === false) return false;
    return _jfPluginEnabled(id);
  });
  var items = [];
  for (var i = 0; i < status.sections.length; i++) {
    var s = status.sections[i];
    // The NUMBER and the jump target are the section's canonical position, not
    // this (filtered) array's index: the anchors are #sec-1…#sec-10 in
    // JOURNAL_SECTIONS order, so renumbering the survivors sent the pill for
    // Hydration to the Weather article as soon as a plugin was off (user
    // report: a pill labelled "7. Hydration" whose target was #sec-7).
    var num = (typeof s.num === 'number') ? s.num : (i + 1);
    items.push({
      num: num,
      id: 'sec-' + num,
      key: s.key,
      label: s.label,
      chroma: JF_SECTION_CHROMA[num - 1] || JF_SECTION_CHROMA[JF_SECTION_CHROMA.length - 1],
      done: s.done,
      gate: s.gate
    });
  }
  return { items: items, completedCount: status.done, total: status.total };
}

function _mountJournalFullEdit(slotEl, props, state, activeDayKey, dayData) {
  // ARCHIVED EDIT (user request: "I do want to be able to modify the journal
  // when the trip is in the summary mode, not just adding notes"). When this
  // editor was opened over a FINISHED trip's archived record, its save writes
  // back INTO that record. It must never touch the live journal state: the
  // finish teardown already cleared it, so writing there would both lose the
  // edit and plant a finished trip's day on the next trip's journal.
  var _archiveEntry = (props && props._archiveEntry && typeof props._archiveEntry === 'object')
    ? props._archiveEntry : null;
  var tripName = state.tripName || '';
  var ratingVal = Number(dayData.rating) || 0;
  var distNum = _formatNumber(dayData.distance);
  var elevNum = _formatNumber(dayData.elevation);
  var movingNum = _formatNumber(dayData.movingTime);
  var waterNum = _formatNumber(dayData.waterConsumed);
  var electroNum = _formatNumber(dayData.electrolytes);
  var calNum = _formatNumber(dayData.nutritionCalories);
  var protNum = _formatNumber(dayData.nutritionProtein);
  var foodNum = _formatNumber(dayData.nutritionFoodKg);
  var plannedWt = _formatNumber(dayData.plannedWeight);
  var actualWt = _formatNumber(dayData.actualWeight);
  var moodStr = dayData.mood || '';
  var sleepStr = dayData.sleep || '';
  var energyVal = dayData.energy || '';
  var notesStr = dayData.notes || '';
  var weatherCond = dayData.weatherCondition || dayData.actualCondition || '';
  var maxTemp = dayData.actualMaxTemp || '';
  var minTemp = dayData.actualMinTemp || '';
  var crewMorale = dayData.crewMorale || '';
  var crewNotes = dayData.crewNotes || '';
  var gearNotes = dayData.gearNotes || '';
  var weatherNotes = dayData.weatherNotes || '';
  var hydrationNotes = dayData.hydrationNotes || '';

  function _numVal(v) { return v != null ? v : ''; }

  var html = '<div class="jf-card journal-full-widget jf-trip-summary jfs-edit-mode">' +
    '<div class="drawer-chrome-head">' +
      '<div class="drawer-title-group">' +
        '<span class="icon">✏️</span>' +
        '<h3>Edit Trip Log</h3>' +
      '</div>' +
      '<div class="drawer-actions">' +
        '<button type="button" class="drawer-btn" data-jfe-action="cancel">✕ Cancel</button>' +
      '</div>' +
    '</div>' +
    '<div class="drawer-content" style="padding:14px;">' +
      '<form id="jfe-form" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="jfe-field-group">' +
          '<label class="jfe-label">Trail Mood & Morale</label>' +
          '<input type="text" class="jfe-input" name="mood" value="' + _esc(moodStr) + '" placeholder="e.g. Epic, Tired, Energized" />' +
        '</div>' +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Rating (1-5)</label>' +
            '<input type="number" class="jfe-input" name="rating" min="0" max="5" step="0.5" value="' + _numVal(ratingVal) + '" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Sleep (hrs)</label>' +
            '<input type="number" class="jfe-input" name="sleep" min="0" max="24" step="0.5" value="' + _numVal(_formatNumber(sleepStr)) + '" placeholder="8" />' +
          '</div>' +
        '</div>' +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Energy (0-10)</label>' +
            '<input type="number" class="jfe-input" name="energy" min="0" max="10" step="1" value="' + _numVal(_formatNumber(energyVal)) + '" placeholder="8" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Moving Time (hrs)</label>' +
            '<input type="number" class="jfe-input" name="movingTime" min="0" step="0.1" value="' + _numVal(movingNum) + '" placeholder="5.5" />' +
          '</div>' +
        '</div>' +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Distance (km)</label>' +
            '<input type="number" class="jfe-input" name="distance" min="0" step="0.1" value="' + _numVal(distNum) + '" placeholder="14.2" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Elevation (m)</label>' +
            '<input type="number" class="jfe-input" name="elevation" min="0" value="' + _numVal(elevNum) + '" placeholder="650" />' +
          '</div>' +
        '</div>' +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Planned Wt (kg)</label>' +
            '<input type="number" class="jfe-input" name="plannedWeight" min="0" step="0.1" value="' + _numVal(plannedWt) + '" placeholder="5.8" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Actual Pack (kg)</label>' +
            '<input type="number" class="jfe-input" name="actualWeight" min="0" step="0.1" value="' + _numVal(actualWt) + '" placeholder="7.2" />' +
          '</div>' +
        '</div>' +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Water (L)</label>' +
            '<input type="number" class="jfe-input" name="waterConsumed" min="0" step="0.1" value="' + _numVal(waterNum) + '" placeholder="2.5" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Electrolytes (tabs)</label>' +
            '<input type="number" class="jfe-input" name="electrolytes" min="0" step="1" value="' + _numVal(electroNum) + '" placeholder="4" />' +
          '</div>' +
        '</div>' +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Calories (kcal)</label>' +
            '<input type="number" class="jfe-input" name="nutritionCalories" min="0" step="50" value="' + _numVal(calNum) + '" placeholder="2400" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Protein (g)</label>' +
            '<input type="number" class="jfe-input" name="nutritionProtein" min="0" step="5" value="' + _numVal(protNum) + '" placeholder="70" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Food weight (kg)</label>' +
            '<input type="number" class="jfe-input" name="nutritionFoodKg" min="0" step="0.1" value="' + _numVal(foodNum) + '" placeholder="1.2" />' +
          '</div>' +
        '</div>' +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Weather Condition</label>' +
            '<input type="text" class="jfe-input" name="weatherCondition" value="' + _esc(weatherCond) + '" placeholder="Clear, Rain" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Crew Morale</label>' +
            '<input type="text" class="jfe-input" name="crewMorale" value="' + _esc(crewMorale) + '" placeholder="Great, Tired" />' +
          '</div>' +
        '</div>' +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Max Temp (°C)</label>' +
            '<input type="number" class="jfe-input" name="actualMaxTemp" step="1" value="' + _numVal(maxTemp) + '" placeholder="18" />' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Min Temp (°C)</label>' +
            '<input type="number" class="jfe-input" name="actualMinTemp" step="1" value="' + _numVal(minTemp) + '" placeholder="4" />' +
          '</div>' +
        '</div>' +
        '<div class="jfe-field-group">' +
          '<label class="jfe-label">Field Reflections & Notes</label>' +
          '<textarea class="jfe-input" name="notes" rows="4" style="resize:vertical;">' + _esc(notesStr) + '</textarea>' +
        '</div>' +
        '<div class="jfe-field-group">' +
          '<label class="jfe-label">Crew Notes</label>' +
          '<textarea class="jfe-input" name="crewNotes" rows="2" style="resize:vertical;">' + _esc(crewNotes) + '</textarea>' +
        '</div>' +
        (props._gearOn !== false ? '<div class="jfe-field-group">' +
          '<label class="jfe-label">Gear Notes</label>' +
          '<textarea class="jfe-input" name="gearNotes" rows="2" style="resize:vertical;">' + _esc(gearNotes) + '</textarea>' +
        '</div>' : '') +
        '<div class="jfe-grid">' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Weather Notes</label>' +
            '<textarea class="jfe-input" name="weatherNotes" rows="2" style="resize:vertical;">' + _esc(weatherNotes) + '</textarea>' +
          '</div>' +
          '<div class="jfe-field-group">' +
            '<label class="jfe-label">Hydration Notes</label>' +
            '<textarea class="jfe-input" name="hydrationNotes" rows="2" style="resize:vertical;">' + _esc(hydrationNotes) + '</textarea>' +
          '</div>' +
        '</div>' +
        '<div class="jfe-actions">' +
          '<button type="submit" class="jf-btn jf-btn-primary" data-jfe-action="save">💾 Save Changes</button>' +
          '<button type="button" class="jf-btn jf-btn-secondary" data-jfe-action="cancel">Cancel</button>' +
          '<button type="button" class="jf-export-btn" id="jf-export-btn">📤 Export journal</button>' +
        '</div>' +
      '</form>' +
    '</div>' +
  '</div>';

  slotEl.innerHTML = html;

  // Wire Cancel
  var cancelBtns = slotEl.querySelectorAll('[data-jfe-action="cancel"]');
  for (var c = 0; c < cancelBtns.length; c++) {
    cancelBtns[c].addEventListener('click', function() {
      mountJournalFull(slotEl, Object.assign({}, props, { mode: 'summary', readOnly: true }));
    });
  }

  // Wire Export Journal — full-journal PDF via the shared print feature
  // (js/print-export.mjs), with the plain-text download as the fallback when
  // the print window can't open. The text is the WHOLE journal (every day),
  // through the one serializer both export sites share.
  var editExportBtn = slotEl.querySelector('#jf-export-btn');
  if (editExportBtn && editExportBtn.addEventListener) {
    editExportBtn.addEventListener('click', function () {
      // Pass the archived trip through when present so the PDF header can
      // carry its real name / description / cover photo / tags / pitch.
      var exportTrip = props && (props.trip || props.tripObj || null);
      if (!_jfExportJournalPdf(state, exportTrip)) {
        _jfDownloadJournalText(state, exportTrip);
      }
    });
  }

  // Wire Form Save
  var form = slotEl.querySelector('#jfe-form');
  if (form) {
    form.addEventListener('submit', function(e) {
      if (e && e.preventDefault) e.preventDefault();
      var formData = new FormData(form);

      function _num(name, fallback) {
        var raw = formData.get(name);
        if (raw === '' || raw === null || raw === undefined) return fallback;
        var n = parseFloat(raw);
        return isNaN(n) ? fallback : n;
      }

      dayData.mood = formData.get('mood') || moodStr;
      dayData.rating = _num('rating', ratingVal);
      dayData.sleep = _num('sleep', _formatNumber(sleepStr));
      dayData.energy = _num('energy', _formatNumber(energyVal));
      dayData.movingTime = _num('movingTime', movingNum);
      dayData.distance = _num('distance', distNum);
      dayData.elevation = _num('elevation', elevNum);
      dayData.plannedWeight = _num('plannedWeight', plannedWt);
      dayData.actualWeight = _num('actualWeight', actualWt);
      dayData.waterConsumed = _num('waterConsumed', waterNum);
      dayData.electrolytes = _num('electrolytes', electroNum);
      dayData.nutritionCalories = _num('nutritionCalories', calNum);
      dayData.nutritionProtein = _num('nutritionProtein', protNum);
      dayData.nutritionFoodKg = _num('nutritionFoodKg', foodNum);
      dayData.weatherCondition = formData.get('weatherCondition') || weatherCond;
      dayData.actualCondition = formData.get('weatherCondition') || weatherCond;
      dayData.actualMaxTemp = _num('actualMaxTemp', _formatNumber(maxTemp));
      dayData.actualMinTemp = _num('actualMinTemp', _formatNumber(minTemp));
      dayData.crewMorale = formData.get('crewMorale') || crewMorale;
      dayData.crewNotes = formData.get('crewNotes') || '';
      dayData.gearNotes = formData.get('gearNotes') || '';
      dayData.weatherNotes = formData.get('weatherNotes') || '';
      dayData.hydrationNotes = formData.get('hydrationNotes') || '';
      dayData.notes = formData.get('notes') || '';

      // The user just submitted this day's form, so every value on it is theirs
      // now — drop the app's prefill provenance so the section pills count what
      // they filled in. Without this a seeded 2.5 L (or a forecast temperature
      // they accepted) stayed "app-seeded" forever, and the journal's summary
      // cards disagreed with the pills about the same day (user report).
      try {
        if (typeof window !== 'undefined' && window.JournalService &&
            typeof window.JournalService.claimPrefilledValues === 'function') {
          window.JournalService.claimPrefilledValues(dayData);
        }
      } catch (_) { /* provenance is best-effort — never block a save */ }

      if (_archiveEntry) {
        _jfSaveArchivedDay(slotEl, props, _archiveEntry, activeDayKey, dayData);
        return;
      }

      state.days[activeDayKey] = dayData;
      _saveState(state);

      if (typeof window !== 'undefined') {
        if (typeof window.globalShowToast === 'function') {
          try { window.globalShowToast('Trip log saved ✓'); } catch (_) {}
        }
        if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          try { window.dispatchEvent(new CustomEvent('journal:saved', { detail: { day: activeDayKey, data: dayData } })); } catch (_) {}
        }
      }

      mountJournalFull(slotEl, Object.assign({}, props, { mode: 'summary', readOnly: true }));
    });
  }
}

/**
 * Write ONE edited day back into an ARCHIVED trip record and repaint.
 *
 * The write goes through `window.atUpdateArchivedTrip` — ActiveTripView's own
 * seam, which replaces the entry in BOTH history stores (`mission_history_logs`
 * and `trip_dialed_pastLogs_cache`) by the record's `timestamp`, in place, and
 * returns how many stores it reached. That is deliberate: this widget must not
 * learn a second way to write history, and a save that reached nobody must be
 * reported as a failure rather than painted as done.
 *
 * Only the edited DAY is replaced (`days[dayKey]`) — the record's stats, score,
 * review and notes are the trip's own facts and an edit to one day's log has no
 * business rewriting them.
 */
function _jfSaveArchivedDay(slotEl, props, entry, dayKey, dayData) {
  var updater = (typeof window !== 'undefined' && typeof window.atUpdateArchivedTrip === 'function')
    ? window.atUpdateArchivedTrip : null;
  function toast(msg) {
    try { if (typeof window.globalShowToast === 'function') window.globalShowToast(msg); } catch (_) {}
  }
  if (!updater) { toast('This trip record cannot be edited here.'); return false; }
  var next = {};
  for (var k in entry) { if (Object.prototype.hasOwnProperty.call(entry, k)) next[k] = entry[k]; }
  var days = (entry.days && typeof entry.days === 'object' && !Array.isArray(entry.days)) ? entry.days : {};
  var daysNext = {};
  for (var dk in days) { if (Object.prototype.hasOwnProperty.call(days, dk)) daysNext[dk] = days[dk]; }
  daysNext[dayKey] = dayData;
  next.days = daysNext;
  var wrote = 0;
  try { wrote = Number(updater(next, entry)) || 0; } catch (_) { wrote = 0; }
  if (!wrote) {
    // Never leave the editor looking saved: nothing was written.
    toast('Could not save — this trip record was not found in history.');
    return false;
  }
  try {
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('trip:record-updated', { detail: { entry: next, day: dayKey } }));
    }
  } catch (_) {}
  toast('Trip log saved \u2713');
  mountJournalFull(slotEl, Object.assign({}, props, {
    mode: 'summary',
    readOnly: true,
    _archiveEntry: next,
    trip: next,
    tripObj: null
  }));
  return true;
}

// ── Historical Trip Details tabs (user request) ────────────────────────
// Trip Details (HistoryPanel) now mirrors the Active
// Trip: 📋 Briefing (facts, route/map, weather, links), 🎒 Gear Packed,
// 📓 Journal (the per-day log). Only http(s) links render (AGENTS.md §3.6).

/** Weight, printed the two-step way every surface in this app reads it. */
function _jfReviewWt(g) {
  var n = Math.max(0, Math.round(Number(g) || 0));
  if (n >= 1000) {
    var s = (n / 1000).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return s + ' kg';
  }
  return n + ' g';
}

/**
 * The review record captured when the trip was finished (`entry.review`):
 * what the pack carried and what went unused, plus the HNP plan and log.
 *
 * Read-only and EMPTY when the entry has no record (a trip finished before the
 * record existed), so Trip Details never invents a pack. Every value is the
 * record's own — this card reports, it does not recompute.
 */
function _jfRecordedReviewHtml(trip) {
  var rev = (trip && trip.review && typeof trip.review === 'object') ? trip.review : null;
  if (!rev) return '';
  var gear = Array.isArray(rev.gear) ? rev.gear : [];
  var hnp = (rev.hnp && typeof rev.hnp === 'object') ? rev.hnp : null;
  var rows = '';
  if (gear.length) {
    var totalG = 0, unusedN = 0;
    for (var i = 0; i < gear.length; i++) {
      totalG += Number(gear[i].g) || 0;
      if (gear[i].unused) unusedN++;
    }
    rows += '<div class="jfd-row"><span class="jfd-lbl">🎒 ' + _esc(_jfT('widget.journal.review.pack', 'Pack carried')) +
      '</span><span class="jfd-val">' + gear.length + ' · ' + _esc(_jfReviewWt(totalG)) + '</span></div>';
    rows += '<div class="jfd-row"><span class="jfd-lbl">⚖️ ' + _esc(_jfT('widget.journal.review.dead', 'Dead weight')) +
      '</span><span class="jfd-val">' + (unusedN
        ? unusedN + ' · ' + _esc(_jfReviewWt(Math.round((Number(rev.deadWeightKg) || 0) * 1000)))
        : _esc(_jfT('widget.journal.review.none', 'None recorded'))) + '</span></div>';
  }
  // The HNP rows report the HYDRATION & NUTRITION plugin's record, so they go
  // with that plugin: a user who switched it off was still shown "🍽️ Meals
  // planned · 0 servings" and "💧 Items logged · 0" for a capability they do
  // not have (user report 2026-11: "do not show the meal related rows if that
  // plugin is disabled"). The pack rows above are the gear audit's own record
  // and stay.
  if (hnp && _jfPluginEnabled('hydrationNutrition')) {
    var meals = Array.isArray(hnp.meals) ? hnp.meals : [];
    var days = Array.isArray(hnp.days) ? hnp.days : [];
    rows += '<div class="jfd-row"><span class="jfd-lbl">🍽️ ' + _esc(_jfT('widget.journal.review.meals', 'Meals planned')) +
      '</span><span class="jfd-val">' + meals.length + ' · ' + (Number(hnp.servings) || 0) + ' ' +
      _esc(_jfT('widget.journal.review.servings', 'servings')) + '</span></div>';
    rows += '<div class="jfd-row"><span class="jfd-lbl">💧 ' + _esc(_jfT('widget.journal.review.logged', 'Items logged')) +
      '</span><span class="jfd-val">' + (Number(hnp.consumed) || 0) +
      (days.length ? ' · ' + days.length + ' ' + _esc(_jfT('widget.journal.review.days', 'days')) : '') +
      '</span></div>';
  }
  if (!rows) return '';
  return '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">📋 ' +
    _esc(_jfT('widget.journal.review.title', 'Recorded at finish')) + '</span>' +
    '<span class="jfd-chip">' + _esc(_jfT('widget.journal.review.chip', 'This trip')) + '</span></div>' +
    rows + '</div>';
}

function _jfSafeUrl(url) {
  var s = String(url || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

// Format a raw "lat, lon" coordinate string to a 2-decimal display label
// ('' when not coordinates) — coords-only trips must never show raw
// 4-decimal coordinates in Trip Details.
// A raw coordinate label, at the 2 decimals this briefing prints. Returns ''
// for anything that is not one, so the caller falls through to the raw value.
// The DECISION is the owner's (`RouteUiHelpers.coordinatePair`); only the
// rounding is local, because the briefing's own type size has always shown two
// decimals and the owner's answer is four. The old copy also capped latitude at
// two and longitude at three digits, so it disagreed with every other surface
// about which strings were coordinates — the same split the shared parse exists
// to end. The range guard stays because the owner deliberately does not range
// check a LABEL: "123.456, 789.1" is a string, and a briefing should not
// reformat nonsense as if it were a place.
function _jfCoordLabel(value) {
  var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  if (!RU || typeof RU.coordinatePair !== 'function') return '';
  var pair = RU.coordinatePair(value);
  if (!pair) return '';
  if (!(pair.lat >= -90 && pair.lat <= 90 && pair.lon >= -180 && pair.lon <= 180)) return '';
  return pair.lat.toFixed(2) + ', ' + pair.lon.toFixed(2);
}

// Resolve a trip's crew field (comma-separated member IDs, e.g.
// "__self__,prt-1788764523760-5t1o") into display chips with real names
// + avatar initials/emojis. Falls back to the raw value when members can't
// be read (offline / old archive) so the crew row never vanishes.
function _jfCrewChips(crewVal) {
  var out = { chips: '', count: 0 };
  if (!crewVal) return out;
  var ids = String(crewVal).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!ids.length) return out;
  // THE TRIP'S OWNER LEADS (user report: the row listed the pet before the
  // person). The archived field is written in collection order, and a companion
  // added later sorts ahead of the member who owns the trip. `__self__` is the
  // one fixed id, so it ranks first; the sort is STABLE, so everyone else keeps
  // the order they were added in rather than being re-alphabetised.
  ids.sort(function (a, b) {
    return ((a === '__self__') ? 0 : 1) - ((b === '__self__') ? 0 : 1);
  });
  var members = [];
  try {
    if (typeof window !== 'undefined' && window.appDataStore && typeof window.appDataStore.getCrewMembers === 'function') {
      members = window.appDataStore.getCrewMembers() || [];
    } else if (typeof window !== 'undefined' && window.localStorage) {
      var rawExp = window.localStorage.getItem('crew_explorers_list');
      if (rawExp) { var e = JSON.parse(rawExp); if (Array.isArray(e)) members = members.concat(e); }
      var rawPrt = window.localStorage.getItem('crew_partners_list');
      if (rawPrt) { var p = JSON.parse(rawPrt); if (Array.isArray(p)) members = members.concat(p); }
    }
  } catch (_) {}
  var byId = {};
  for (var mi = 0; mi < members.length; mi++) {
    var m = members[mi] || {};
    var mid = String(m.memberId || m.id || '').trim();
    if (mid) byId[mid] = m;
  }
  var chips = '';
  var unique = {};
  for (var ci = 0; ci < ids.length; ci++) {
    var id = ids[ci];
    var mem = byId[id];
    var name = (mem && mem.name) ? String(mem.name).trim()
      : (id === '__self__' ? _jfTT('You', 'Tú') : id);
    if (unique[name]) continue;
    unique[name] = 1;
    var avatar = (mem && (mem.emoji || mem.avatar)) ? String(mem.emoji || mem.avatar) : String(name).charAt(0).toUpperCase();
    var bg = (mem && mem.bg) ? String(mem.bg) : '';
    chips += '<span class="jfd-crew-chip"' + (bg ? ' style="--crew-bg:' + _esc(bg) + ';"' : '') + '>' +
      '<span class="jfd-crew-ava" aria-hidden="true">' + _esc(avatar) + '</span>' +
      '<span>' + _esc(name) + '</span>' +
      '</span>';
  }
  out.chips = chips;
  out.count = ids.length;
  return out;
}

/**
 * The active locale — canonical source is `localStorage.td_locale`, the same
 * key js/i18n-bridge.mjs::tdGetLocale reads.
 * @returns {'en'|'es'}
 */
function _jfLocale() {
  try {
    if (typeof window !== 'undefined') {
      if (window.localStorage) {
        var saved = window.localStorage.getItem('td_locale');
        if (saved === 'es' || saved === 'en') return saved;
      }
      if (window.currentLang === 'es' || window.currentLang === 'en') return window.currentLang;
    }
  } catch (_) { /* no localStorage — fall through to English */ }
  return 'en';
}

/**
 * Resolve the caller's own EN/ES pair against the active locale.
 *
 * The previous body routed through `globalT(en)` and then a hardcoded
 * crew-chip dictionary key that exists in no dictionary. globalT returns the
 * KEY when a lookup misses, so every path returned the English string —
 * meaning the `es` argument was unreachable and its one caller
 * (`_jfTT('You', 'Tú')`) showed English to Spanish users (audit 2026-09 J5).
 * @param {string} en
 * @param {string} [es]
 * @returns {string}
 */
function _jfTT(en, es) {
  if (_jfLocale() === 'es' && es) return es;
  return en;
}

/** The summary hero's TITLE: the trip's own name, never a placeholder.
 *  "Trip Journal" / "Trip" / "Viaje" are what a nameless record renders, so they
 *  are rejected in favour of the archived title/name (user report: a finished
 *  trip's hero read "Trip Journal" instead of the trip). */
function _jfHeroTripName(trip, fallbackName) {
  var candidates = [fallbackName, trip && trip.title, trip && trip.name, trip && trip.tripName];
  for (var i = 0; i < candidates.length; i++) {
    var v = candidates[i];
    var s = (v === null || v === undefined) ? '' : String(v).trim();
    if (!s) continue;
    if (/^(trip journal|trip|viaje|diario de viaje)$/i.test(s)) continue;
    return s;
  }
  return _jfTT('Trip', 'Viaje');
}

/** The first NON-EMPTY string among the alternates. A record is read through
 *  several shapes (the archive entry's flattened fields, its `missionParams`, a
 *  pre-built journal log entry), and a field that is present-but-empty in one of
 *  them must not stop the read — `a || b` does exactly that when `a` is `''`.
 *  (User report: Trip Facts printed "Activity —" for a trip that had one.) */
function _jfFirstText() {
  for (var i = 0; i < arguments.length; i++) {
    var v = arguments[i];
    if (v === null || v === undefined) continue;
    var s = String(v).trim();
    if (s) return s;
  }
  return '';
}

/** WHICH WEATHER A DAY HAS: what was LOGGED, else what the plan FORECAST.
 *
 * The Weather Reality card used to read `weather.current` only, so a record whose
 * forecast was stored flat (`weather.tempHigh` / `tempLow` / `condition`) or per
 * day (`weather.days`) — which is how the planner and the archive write it —
 * opened on three dashes (user report: "the forecast is missing"). This is the
 * one resolver, with the alternates laid out in the order the sources know them:
 * logged number → the record's own per-day entry → the plan's per-day forecast →
 * the trip snapshot → the plan's flat fields.
 */
function _jfWeatherForDay(trip, mp, dayData, dayKey) {
  mp = (mp && typeof mp === 'object') ? mp : {};
  trip = (trip && typeof trip === 'object') ? trip : {};
  var plan = (mp.weather && typeof mp.weather === 'object' && !Array.isArray(mp.weather)) ? mp.weather : {};
  var rec = (trip.weather && typeof trip.weather === 'object' && !Array.isArray(trip.weather)) ? trip.weather : {};
  var cur = plan.current || rec.current || plan;
  var tripCur = (trip.weather && trip.weather.current) || {};
  var bf = (mp.briefing && typeof mp.briefing === 'object' && !Array.isArray(mp.briefing)) ? mp.briefing : {};
  var idx = /^D(\d+)$/.test(String(dayKey || '')) ? Number(String(dayKey).slice(1)) : 0;
  function dayOf(src) {
    if (!src || typeof src !== 'object') return {};
    if (Array.isArray(src)) return (src[idx] && typeof src[idx] === 'object') ? src[idx] : {};
    return (src[dayKey] && typeof src[dayKey] === 'object') ? src[dayKey] : {};
  }
  var fDay = dayOf(plan.days);
  var bDay = dayOf(bf.days);
  var d = (dayData && typeof dayData === 'object') ? dayData : {};
  var logged = (trip.days && trip.days[dayKey] && typeof trip.days[dayKey] === 'object') ? trip.days[dayKey] : {};
  return {
    condA: _jfFirstText(d.weatherCondition, d.actualCondition, logged.actualCondition),
    condP: _jfFirstText(
      logged.predictedCondition,
      fDay.condition, fDay.cond, fDay.desc, fDay.summary,
      bDay.condition, bDay.cond, bDay.desc, bDay.summary,
      cur.condition, tripCur.condition, plan.condition, rec.condition,
      mp.condition, trip.condition),
    loA: _jfFirstNum(d.actualMinTemp, logged.actualMinTemp),
    hiA: _jfFirstNum(d.actualMaxTemp, logged.actualMaxTemp),
    loP: _jfFirstNum(
      logged.predictedMinTemp,
      fDay.low, fDay.lo, fDay.min, fDay.tempMin, fDay.lowC,
      bDay.low, bDay.lo, bDay.min,
      cur.lo, plan.tempLow, rec.tempLow, mp.tempLow, trip.tempLow),
    hiP: _jfFirstNum(
      logged.predictedMaxTemp,
      fDay.high, fDay.hi, fDay.max, fDay.tempMax, fDay.highC,
      bDay.high, bDay.hi, bDay.max,
      cur.temp, cur.hi, plan.tempHigh, rec.tempHigh, mp.tempHigh, trip.tempHigh)
  };
}

/** The first FINITE number among the alternates — and `0` counts as a value,
 *  not as "absent" (an elevation gain of 0 m is a fact; `x || null` turned it
 *  into an em dash). */
function _jfFirstNum() {
  for (var i = 0; i < arguments.length; i++) {
    var v = arguments[i];
    if (v === null || v === undefined || v === '') continue;
    var n = Number(v);
    if (isFinite(n)) return n;
  }
  return null;
}

/** How long the trip spent on the trail, from the record's own window. Days and
 *  hours only — a summary is not a stopwatch — and '' when the record has no
 *  usable pair, so the row is skipped instead of reading "0 min". */
function _jfTripElapsedText(trip, mp) {
  try {
    function firstMs() {
      for (var i = 0; i < arguments.length; i++) {
        var v = arguments[i];
        if (v == null || v === '') continue;
        var n = (typeof v === 'number') ? v : Date.parse(String(v));
        if (!isFinite(n) || n <= 0) continue;
        return n < 1e12 ? n * 1000 : n;
      }
      return null;
    }
    var from = firstMs(trip && trip.startTs, trip && trip.startDate,
      trip && trip.missionParams && trip.missionParams.startDate,
      mp && mp.startTs, mp && mp.startDate);
    var to = firstMs(trip && trip.endTs, trip && trip.completedAt, trip && trip.timestamp,
      mp && mp.endTs, mp && mp.completedAt);
    if (from == null || to == null || to <= from) return '';
    var mins = Math.round((to - from) / 60000);
    if (mins < 60) return mins + ' min';
    var hrs = Math.floor(mins / 60);
    var remMin = mins % 60;
    if (hrs < 24) return hrs + ' h' + (remMin ? ' ' + remMin + ' min' : '');
    var d = Math.floor(hrs / 24);
    var remH = hrs % 24;
    return d + ' d' + (remH ? ' ' + remH + ' h' : '');
  } catch (_) { return ''; }
}

function _jfFormatDateTime(val, withTime) {
  if (!val) return '';
  // EPOCH UNITS ARE DECIDED ONCE, and a numeric STRING is an epoch too: the
  // archive stores `startTs`/`completedAt` as MILLISECONDS, and this used to
  // only apply the seconds heuristic to a real number, so a stringified ms value
  // was multiplied by 1000 twice and printed "May 5, 58719" (found by mounting
  // the real summary in a browser). Anything below 1e12 is seconds, anything at
  // or above it is milliseconds.
  function _epochMs(n) { return n < 1e12 ? n * 1000 : n; }
  var ms = val;
  if (typeof val === 'number') {
    ms = _epochMs(val);
  } else if (val instanceof Date) {
    ms = val.getTime();
  } else {
    var s = String(val).trim();
    if (/^\d+$/.test(s)) {
      ms = _epochMs(Number(s));
    } else {
      var d0 = new Date(s);
      ms = isNaN(d0.getTime()) ? NaN : d0.getTime();
    }
  }
  var dt = new Date(ms);
  if (isNaN(dt.getTime())) return '';
  var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var base = months[dt.getMonth()] + ' ' + dt.getDate() + ', ' + dt.getFullYear();
  if (!withTime) return base;
  var hh = dt.getHours();
  var mm = dt.getMinutes();
  var hh12 = hh % 12 || 12;
  return base + ' · ' + hh12 + ':' + (mm < 10 ? '0' : '') + mm + ' ' + (hh < 12 ? 'AM' : 'PM');
}

/* The props a score reads: the mount's own, plus the trip's ARCHIVED snapshot
 * when the mount carries none. The score is a statement about conditions the
 * trip actually met, so the snapshot is the input even when the mount props
 * only carry the route.
 */
function _jfScoreProps(mp, trip) {
  mp = mp || {};
  if (mp.weather && mp.weather.current) return mp;
  var wx = (trip && trip.weather) || null;
  if (!wx) return mp;
  var merged = {};
  for (var k in mp) {
    if (Object.prototype.hasOwnProperty.call(mp, k)) merged[k] = mp[k];
  }
  merged.weather = wx;
  return merged;
}

// ONE source of truth for the DECISION (`js/trip-record.mjs`, loaded by the
// shell). These two helpers are the widget's own entry points to it; the local
// math below is only the early-boot fallback for a page where the bridge has
// not landed yet, so a missing script degrades to the previous behaviour rather
// than to a blank card.
function _jfTripScore(mp) {
  mp = mp || {};
  // The FULL engine first (weather + route pacing + night safety + headlamp +
  // hydration + seasonal + pitch + pack weight). `atComputeWeatherScore` answers
  // the weather question only, so a trip whose real deductions were darkness, a
  // missing headlamp and tick season came back 100 from it while the score
  // widget beside it read 77 (user report: "the score is 77" — Trip Insight
  // still read 100/100). An engine that states `score: null` (no captured
  // forecast) is believed, not overruled by a weather-only guess.
  try {
    if (typeof window !== 'undefined' && typeof window.atComputeTripScore === 'function') {
      var full = window.atComputeTripScore(mp);
      if (typeof full === 'number' && isFinite(full)) return Math.max(0, Math.min(100, Math.round(full)));
      if (full && typeof full.score === 'number' && isFinite(full.score)) return Math.max(0, Math.min(100, Math.round(full.score)));
      if (full && typeof full === 'object') return null;
    }
  } catch (_) { /* no engine (HistoryPanel before Active Trip boots) — keep going */ }
  try {
    if (typeof window !== 'undefined' && window.TripRecord && typeof window.TripRecord.weatherScore === 'function') {
      return window.TripRecord.weatherScore(mp);
    }
  } catch (_) { /* bridge absent or threw — fall through to the local math */ }
  try {
    // A SCORE NEEDS A FORECAST (user report: "the trip score seems to be always
    // 100"). `atComputeWeatherScore` answers 100 when it has no weather to
    // deduct from (`hasLive` false), so asking it about a trip whose snapshot
    // never arrived painted a perfect score on every summary. With no forecast
    // this falls through to null — the chips stand down, the same rule the
    // fallback below already keeps.
    var hasForecast = !!(mp.weather && mp.weather.current);
    if (hasForecast && typeof window !== 'undefined' && typeof window.atComputeWeatherScore === 'function') {
      var sc = window.atComputeWeatherScore(mp);
      if (typeof sc === 'number' && !isNaN(sc)) return Math.max(0, Math.min(100, Math.round(sc)));
    }
  } catch (_) {}
  // Self-contained fallback so the score chip renders outside the Active
  // Trip context (HistoryPanel, tests) ONLY when the archived entry embeds
  // a REAL weather snapshot — scoring a captured forecast is honest, but
  // an intensity-only estimate with no forecast is misleading (user
  // request 2026-09: hide the score when no forecast is available).
  try {
    mp = mp || {};
    var wx = (mp.weather && mp.weather.current) ? mp.weather.current : null;
    if (!wx) return null;
    var score = mp.intensity === 'low' ? 92 : (mp.intensity === 'high' ? 72 : 82);
    var wind = typeof wx.wind === 'number' ? wx.wind : 0;
    var rain = typeof wx.rain === 'number' ? wx.rain : 0;
    var temp = typeof wx.temp === 'number' ? wx.temp : NaN;
    if (typeof window !== 'undefined' && typeof window.computeWindPenalty === 'function') score -= window.computeWindPenalty(wind, 30);
    else if (wind >= 30) score -= Math.max(0, Math.round((wind - 25) * 1.2));
    if (typeof window !== 'undefined' && typeof window.computeRainPenalty === 'function') score -= window.computeRainPenalty(rain, 30);
    else if (rain >= 20) score -= Math.round(rain / 5);
    if (!isNaN(temp) && (temp <= 0 || temp >= 35)) score -= 25;
    score = (typeof window !== 'undefined' && typeof window.clampScore === 'function')
      ? window.clampScore(score)
      : Math.max(0, Math.min(100, Math.round(score)));
    return score;
  } catch (_) {}
  return null;
}

// The score the trip RECORDED, wherever its shape put it.
//
// A finished trip's number lives on the archive entry (`score`, written by
// `atComposeArchiveEntry` while the live draft still existed), and a prebuilt
// JournalView entry may carry it under `missionParams` or inside the finish
// review. Reading only `trip.score` therefore fell through to the DERIVED score
// for every entry whose shape differed — and the derived score is
// `atComputeWeatherScore`, which knows weather and nothing else. A route that
// took real deductions for pacing, darkness or water came back 100/100 "Well
// dialed" in the Trip Insight card while the trip's own record said otherwise
// (user report: "here it is not showing the real trip score").
//
// Returns null when the record states no number at all — callers may then fall
// back to a derivation, but they must not invent one here.
function _jfRecordedScore(trip) {
  if (!trip || typeof trip !== 'object') return null;
  // The shape list is the module's (`js/trip-record.mjs`) — one owner for "where
  // a recorded score may live", so this widget cannot start counting a field
  // the other surfaces do not.
  try {
    if (typeof window !== 'undefined' && window.TripRecord && typeof window.TripRecord.recordedScore === 'function') {
      return window.TripRecord.recordedScore(trip);
    }
  } catch (_) { /* bridge absent — the bootstrap list below answers */ }
  var candidates = [trip.score, trip.recordedScore, trip.missionScore];
  if (trip.missionParams && typeof trip.missionParams === 'object') {
    candidates.push(trip.missionParams.score, trip.missionParams.tripScore);
  }
  if (trip.review && typeof trip.review === 'object') candidates.push(trip.review.score);
  for (var i = 0; i < candidates.length; i++) {
    var n = candidates[i];
    if (typeof n === 'number' && isFinite(n)) return Math.max(0, Math.min(100, Math.round(n)));
    // A persisted string is still a record (some exports round-trip it).
    if (typeof n === 'string' && n.trim() !== '' && !isNaN(Number(n))) {
      return Math.max(0, Math.min(100, Math.round(Number(n))));
    }
  }
  return null;
}

// The ONE order — record first, derivation last — asked of the module so every
// surface answers it the same way. The local chain below is the bootstrap path.
function _jfResolveScore(trip, mp) {
  try {
    if (typeof window !== 'undefined' && window.TripRecord && typeof window.TripRecord.resolve === 'function') {
      var r = window.TripRecord.resolve(trip, {
        missionParams: mp,
        weatherScoreFn: (typeof window.atComputeWeatherScore === 'function') ? window.atComputeWeatherScore : null,
        tripScoreFn: (typeof window.atComputeTripScore === 'function') ? window.atComputeTripScore : null
      });
      if (r && r.score != null) return r.score;
      // A record-less, forecast-less trip is honestly unscored: say so rather
      // than letting the fallback invent one.
      return null;
    }
  } catch (_) { /* bridge absent — the bootstrap chain below answers */ }
  var rec = _jfRecordedScore(trip);
  return rec != null ? rec : _jfTripScore(_jfScoreProps(mp, trip));
}

/* ── Gear care (the aftercare tab) ─────────────────────────────────────────
 *
 * WHAT the kit needs after this trip is `js/gear-care.mjs`'s answer; this file
 * only states it. The tab is TICKABLE for the same reason the wrap hub's plan
 * is: the steps happen over the days after the trip, so a list you cannot tick
 * is advice you have to remember. Ticks live in that module's store (per trip),
 * so a step ticked in the wrap hub arrives here already ticked, and the PDF
 * keeps printing the same plan.
 */
var JF_CARE_CSS = ''
  + '.jfc-care{padding:2px 0}'
  + '.jfd-care-lead{margin:0 0 10px;font-size:11.5px;line-height:1.5;color:var(--text-secondary,#94a3b8)}'
  + '.jfd-care-empty{margin:0;padding:10px 0;font-size:11.5px;line-height:1.5;color:var(--text-tertiary,#94a3b8)}'
  + '.jfd-care-progress{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 12px}'
  + '.jfd-care-bar{flex:1 1 120px;min-width:80px;height:6px;border-radius:999px;background:rgba(255,255,255,.09);overflow:hidden}'
  + '.jfd-care-bar > span{display:block;height:100%;border-radius:inherit;background:var(--accent,#06b6d4);transition:width .2s ease}'
  + '.jfd-care-count{font:800 11px/1.3 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);font-variant-numeric:tabular-nums}'
  + '.jfd-care-reset{margin:0;min-height:44px;padding:6px 12px;border-radius:8px;border:1px solid rgba(148,163,184,.3);background:rgba(255,255,255,.05);color:var(--text-primary,#f8fafc);font:800 11px/1.2 Inter,system-ui,sans-serif;cursor:pointer}'
  + '.jfd-care-reset:hover{filter:brightness(1.15)}'
  + '.jfd-care-reset:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.jfd-care-item{margin:0 0 14px}'
  + '.jfd-care-item:last-child{margin-bottom:0}'
  // The head is the DISCLOSURE (user request: "by default this should be
  // collapsed … the user can click and expand it so it can see all the steps").
  // A real <button>, so Enter/Space and the focus ring are native, and a 44px
  // target because it is the only thing to hit on a phone.
  // Scoped to .jf-card on purpose: the widget's own button reset
  // (`.journal-full-widget button { width:auto }` in JournalWidget.css) is MORE
  // specific than a bare `.jfd-care-head`, so a `width:100%` there lost the
  // cascade and the disclosure only spanned its text (user report: "take the
  // whole available width").
  + '.jf-card .jfd-care-head{display:flex;align-items:center;gap:6px;width:100%;min-height:44px;margin:0;padding:6px 0;border:0;background:none;font:800 11.5px/1.3 Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc);text-align:left;cursor:pointer}'
  + '.jfd-care-head:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;border-radius:8px}'
  + '.jfd-care-chev{flex:0 0 auto;font-size:10px;line-height:1;color:var(--text-tertiary,#64748b)}'
  + '.jfd-care-body[hidden]{display:none}'
  + '.jfd-care-pct{margin-left:auto;font:800 10px/1 Inter,system-ui,sans-serif;color:var(--text-tertiary,#94a3b8);font-variant-numeric:tabular-nums}'
  + '.jfd-care-why{margin:4px 0 6px;font-size:11px;line-height:1.45;color:var(--text-tertiary,#94a3b8);font-style:italic}'
  + '.jfd-care-steps{margin:0 0 0 16px;padding:0;display:flex;flex-direction:column;gap:5px}'
  + '.jfd-care-step{display:flex;align-items:flex-start;gap:8px;width:100%;min-height:44px;margin:0;padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.02);color:var(--text-secondary,#cbd5e1);font:500 11.5px/1.45 Inter,system-ui,sans-serif;text-align:left;cursor:pointer}'
  + '.jfd-care-step:hover{background:rgba(255,255,255,.05)}'
  + '.jfd-care-step:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
  + '.jfd-care-step.is-done{opacity:.72}'
  + '.jfd-care-step.is-done .jfd-care-txt{text-decoration:line-through}'
  + '.jfd-care-box{flex:0 0 auto;width:16px;height:16px;margin-top:1px;border-radius:5px;border:1.5px solid rgba(148,163,184,.55);display:grid;place-items:center;font-size:11px;font-weight:900;color:transparent}'
  + '.jfd-care-step.is-done .jfd-care-box{background:var(--success,#10b981);border-color:var(--success,#10b981);color:#04150d}'
  + '.jfd-care-txt{flex:1 1 auto;min-width:0}'
  + '@media (prefers-reduced-motion:reduce){.jfd-care-step,.jfd-care-bar > span{transition:none}}';

/** Every gear NAME the record carries, in whichever of the three shapes the
 *  archive uses. Only names matter to the plan (a care step is about materials,
 *  not mass), so nothing is parsed out of them here. */
function _jfCareGearNames(trip, mp) {
  var names = [];
  var add = function (arr) {
    if (!Array.isArray(arr)) return;
    for (var i = 0; i < arr.length; i++) {
      var g = arr[i];
      if (g == null) continue;
      if (typeof g === 'string') { if (g) names.push(g); }
      else if (g.name) names.push(String(g.name));
    }
  };
  add(trip && trip.review && trip.review.gear);
  add(mp && (mp.gear || mp.gearItems));
  add(trip && (trip.gear || trip.gearItems));
  return names;
}

/** Did this trip get rained on? Read from the record's own fields; a shell in
 *  the pack list already asks for membrane care, so a miss costs one step. */
function _jfCareWasWet(trip, mp) {
  var d = (mp && typeof mp === 'object') ? mp : {};
  var t = (trip && typeof trip === 'object') ? trip : {};
  if (d.rain === true || d.wet === true || t.rain === true) return true;
  var pct = Number(d.rainPercent != null ? d.rainPercent : t.rainPercent);
  if (isFinite(pct) && pct >= 40) return true;
  var w = String(d.weather || d.forecast || '').toLowerCase();
  return /rain|shower|storm|downpour|lluvia|tormenta/.test(w);
}

function _jfCarePlanFor(trip, mp) {
  try {
    var draft = Object.assign({}, (mp && typeof mp === 'object') ? mp : {}, {
      activity: (mp && mp.activity) || (trip && trip.activity) || ''
    });
    return gcCarePlan(gcFactsFromTrip({
      draft: draft,
      gearNames: _jfCareGearNames(trip, mp),
      wet: _jfCareWasWet(trip, mp)
    })) || [];
  } catch (_) { return []; }
}

// Which care items the user has OPENED. Kept on the module rather than the DOM:
// ticking a step remounts this tab, and a disclosure that slammed shut on every
// tick would be a worse surface than the flat list it replaced. Every item starts
// CLOSED (user request: "by default this should be collapsed").
var _jfCareOpen = Object.create(null);

function _jfBuildCareTab(trip, mp) {
  var items = _jfCarePlanFor(trip, mp);
  var tripKey = gcCareTripKey(trip || mp || {});
  var done = {};
  try { done = gcCareDoneMap(tripKey) || {}; } catch (_) { done = {}; }
  var prog = { done: 0, total: 0, pct: 0 };
  try { prog = gcCareProgress(items, tripKey) || prog; } catch (_) { /* totals stay zero */ }

  var html = '<div class="jfc-care" data-jfc-care="' + _esc(tripKey) + '">';
  html += '<p class="jfd-care-lead">' + _esc(_jfT('wrapHub.care.lead',
    'What the kit you used needs before it goes back in the closet. Nothing here changes the trip’s record.')) + '</p>';
  if (!items.length) {
    return html + '<p class="jfd-care-empty">' + _esc(_jfT('wrapHub.care.empty',
      'No gear on this trip needs special care — air it, check it, put it away.')) + '</p></div>';
  }

  html += '<div class="jfd-care-progress">' +
    '<div class="jfd-care-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + prog.pct +
      '" aria-label="' + _esc(_jfT('wrapHub.care.progressAria', 'Care plan progress')) + '"><span style="width:' + prog.pct + '%"></span></div>' +
    '<span class="jfd-care-count" aria-live="polite">' +
      _esc(_jfT('wrapHub.care.progress', '{done} of {total} steps done')
        .replace('{done}', String(prog.done)).replace('{total}', String(prog.total))) +
    '</span>' +
    (prog.done > 0
      ? '<button type="button" class="jfd-care-reset" data-jfc-care-reset="1">' + _esc(_jfT('wrapHub.care.reset', 'Reset')) + '</button>'
      : '') +
  '</div>';

  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var steps = Array.isArray(it.steps) ? it.steps : [];
    var itemProg = { done: 0, total: steps.length };
    try { itemProg = gcCareItemProgress(it, done) || itemProg; } catch (_) { /* header keeps its total */ }
    var lis = '';
    for (var s = 0; s < steps.length; s++) {
      var id = gcCareStepId(it.id, s);
      var on = !!done[id];
      lis += '<li><button type="button" class="jfd-care-step' + (on ? ' is-done' : '') + '"' +
        ' data-jfc-care-step="' + _esc(id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span class="jfd-care-box" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
        '<span class="jfd-care-txt">' + _esc(_jfT(steps[s].key, steps[s].text)) + '</span>' +
      '</button></li>';
    }
    var itemId = String(it.id == null ? ('item' + i) : it.id);
    var bodyId = 'jfd-care-body-' + itemId.replace(/[^A-Za-z0-9_-]/g, '');
    var open = _jfCareOpen[itemId] === true;
    html += '<section class="jfd-care-item">' +
      '<button type="button" class="jfd-care-head"' +
        ' data-jfc-care-toggle="' + _esc(itemId) + '"' +
        ' aria-expanded="' + (open ? 'true' : 'false') + '"' +
        ' aria-controls="' + bodyId + '">' +
        '<span aria-hidden="true">' + _esc(it.icon || '') + '</span>' +
        '<span>' + _esc(_jfT(it.titleKey, it.title)) + '</span>' +
        (steps.length ? '<span class="jfd-care-pct">' + itemProg.done + ' / ' + itemProg.total + '</span>' : '') +
        '<span class="jfd-care-chev" aria-hidden="true">' + (open ? '\u25BE' : '\u25B8') + '</span>' +
      '</button>' +
      '<div class="jfd-care-body" id="' + bodyId + '"' + (open ? '' : ' hidden') + '>' +
        '<p class="jfd-care-why">' + _esc(_jfT(it.whyKey, it.why)) + '</p>' +
        (lis ? '<ol class="jfd-care-steps">' + lis + '</ol>' : '') +
      '</div>' +
    '</section>';
  }
  return html + '</div>';
}

function _jfTabBarHtml(activeTab, includeJournal, includeGear, includeHnp, includeCare) {
  var tabs = [
    { id: 'briefing', icon: '📋', label: 'Briefing' }
  ];
  tabs.push({ id: 'route', icon: '🗺️', label: _jfT('widget.journal.route.title', 'Route') });
  // Hydration & Nutrition sits IMMEDIATELY after Briefing (user report: "its
  // order is incorrect, it should be shown after the briefing"). The order is
  // the SUBJECT order the Active Trip footer and the hydration panel already
  // run — conditions, then food and water, then the pack, then the journal —
  // so a reader moving between surfaces reads the same sequence twice. It used
  // to be appended last, after Gear and Journal.
  // Hydration & Nutrition is the Hydration plugin's domain, so the tab is
  // omitted when that plugin is disabled (user request 2026-11: "we need to
  // hide that tab if that plugin is disabled") — same rule as Gear/Journal.
  if (includeHnp !== false) {
    tabs.push({ id: 'hnp', icon: '💧', label: _jfT('widget.journal.hnp.title', 'Hydration & Nutrition') });
  }
  // User request: with the Gear Manager plugin disabled the Gear Packed
  // tab is omitted from Trip Details entirely (same rule as the Journal
  // tab below).
  if (includeGear !== false) {
    tabs.push({ id: 'gear', icon: '🎒', label: 'Gear Packed' });
  }
  // User request: with the Journal plugin disabled the Journal tab is
  // omitted from Trip Details entirely.
  if (includeJournal !== false) {
    tabs.push({ id: 'journal', icon: '📓', label: 'Journal' });
  }
  // GEAR CARE last: it is what happens after the trip, so it reads after the
  // record. The rules are js/gear-care.mjs's — the same module the wrap hub's
  // card and the PDF's care page ask — so the summary cannot tell a different
  // story about a down bag than the wrap-up did.
  // …and Gear care is the Gear Manager's domain (user request 2026-11: hide it
  // with the gear-manager plugin disabled).
  if (includeCare !== false) {
    tabs.push({ id: 'care', icon: '🧼', label: _jfT('widget.journal.care.title', 'Gear care') });
  }
  var html = '<div class="jfd-tabs" role="tablist" aria-label="Trip details">';
  for (var i = 0; i < tabs.length; i++) {
    var tb = tabs[i];
    var active = tb.id === activeTab;
    html += '<button type="button" class="jfd-tab' + (active ? ' active' : '') + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '" data-jfd-tab="' + tb.id + '">'
      + tb.icon + ' ' + tb.label + '</button>';
  }
  html += '</div>';
  return html;
}

// Pad a day-key list up to the trip's planned duration (user request
// 2026-09): a multi-day trip must expose a tab for EVERY planned day, even
// when the archive only carries logged keys. Continues the existing key
// convention (D0-based live state, D1-based archived) from the highest
// index seen.
function _jfPadDayKeys(keys, planned) {
  keys = keys || [];
  var out = keys.slice();
  var maxIdx = -1;
  for (var i = 0; i < out.length; i++) {
    var m = /^D(\d+)$/.exec(String(out[i]));
    if (m) maxIdx = Math.max(maxIdx, parseInt(m[1], 10));
  }
  var next = maxIdx + 1;
  while (out.length < planned) out.push('D' + (next++));
  return out;
}

// Second-level day-tab row rendered directly BELOW the main Trip Details
// tabs (user request 2026-09): All / D1 / D2 … so the user can read the
// trip's info for each day. Keys are padded to the planned duration (a
// 3-day trip with only D1 logged still exposes D2/D3). Rendered only when
// there is more than one day. Active pill drives the briefing tab's
// briefDay narrowing via the existing [data-jfd-bday] remount wiring.
function _jfBriefDayTabsHtml(trip, mp, briefDay) {
  mp = mp || {};
  var keys = [];
  if (trip) {
    if (trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
      keys = Object.keys(trip.days);
    } else if (Array.isArray(trip.days) && trip.days.length) {
      for (var kdi = 0; kdi < trip.days.length; kdi++) keys.push('D' + (kdi + 1));
    }
  }
  var planned = (mp && typeof mp.durationDays === 'number') ? Math.max(1, Math.round(mp.durationDays))
    : ((trip && typeof trip.durationDays === 'number') ? Math.max(1, Math.round(trip.durationDays)) : 0);
  if (planned > 0) keys = _jfPadDayKeys(keys, planned);
  if (keys.length <= 1) return '';
  var zero = _jfZeroBasedDayKeys(keys);
  var active = (briefDay && briefDay !== '__all') ? briefDay : null;
  var html = '<div class="jfs-day-pills jfc-brief-pills" role="group" aria-label="Trip day tabs">';
  html += '<button type="button" class="jfs-pill-btn' + (!active ? ' active' : '') + '" data-jfd-bday="__all">All</button>';
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    html += '<button type="button" class="jfs-pill-btn' + (k === active ? ' active' : '') + '" data-jfd-bday="' + _esc(k) + '">' + _esc(_jfDayLabel(k, zero)) + '</button>';
  }
  html += '</div>';
  return html;
}

// ── The route: points + its map preview ──────────────────────────────
// ONE extractor for the two surfaces that show a route (the Briefing's Route &
// Waypoints card and the Route tab), so they cannot disagree about which stops
// the trip has. Points come from whatever the record carries — the mount props,
// the archived trip's own `waypoints`, or its saved line geometry — and the
// projection is the SHARED RouteUiHelpers.projectRouteSvg (the one bounds
// implementation every route surface uses, per AGENTS §8); the inline fallback
// below mirrors it for a bare harness with no bridge, and is honest about it.
/** A place value as TEXT. A record stores places as strings, as
 *  `{ name | label | city }` objects, and as coordinate pairs. */
function _jfPlaceWord(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'object') return _jfFirstText(v.name, v.label, v.title, v.place, v.city, v.locationName);
  return '';
}

/** The trip's START POINT, through every shape a record is read in.
 *
 * The origin is mandatory on a trip, so "No route recorded" over a record that
 * carries one is the answer this card must never give. The read walks the plan
 * (props + `missionParams`), the entry's own flattened fields, the first stop of
 * a route list — and, last, the place the archive states in its description line
 * ("Walk · Ciudad Real, ES"), which is the only trace a dashboard quick trip
 * left behind when nothing else was flattened into the entry (user report: the
 * Route card said "No route recorded" over a trip that started in Ciudad Real:
 * "at least it should show the start location of the trip").
 */
function _jfTripStart(trip, mp) {
  var m = mp || {};
  var t = trip || {};
  var inner = (t.missionParams && typeof t.missionParams === 'object') ? t.missionParams : {};
  var direct = _jfFirstText(
    _jfPlaceWord(m.origin), _jfPlaceWord(m.startLocation), _jfPlaceWord(m.cityInput),
    _jfPlaceWord(m.locationName), _jfPlaceWord(m.location),
    _jfPlaceWord(inner.origin), _jfPlaceWord(inner.startLocation), _jfPlaceWord(inner.cityInput),
    _jfPlaceWord(inner.locationName), _jfPlaceWord(inner.location),
    _jfPlaceWord(t.origin), _jfPlaceWord(t.startLocation), _jfPlaceWord(t.routeStart),
    _jfPlaceWord(t.cityInput), _jfPlaceWord(t.locationName), _jfPlaceWord(t.location)
  );
  if (direct) return _jfCoordLabel(direct) || direct;
  var src = m.route || m.routePoints || m.waypoints || m.stops
    || inner.route || inner.routePoints || inner.waypoints || inner.stops
    || t.waypoints || t.stops || null;
  if (Array.isArray(src) && src.length) {
    var first = _jfPlaceWord(src[0]);
    if (first) return _jfCoordLabel(first) || first;
  }
  // …and the archive's own descriptive line, in the shape the archiver writes:
  // "<Activity> · <Place>, <REGION>". Only a tail that states a region CODE is
  // believed — a free-text description is a sentence, not a location, and a
  // sentence under "Start" would be an invented fact.
  var desc = _jfFirstText(t.desc, t.description, m.desc, m.description, inner.desc);
  if (desc && desc.indexOf('·') !== -1) {
    var segs = desc.split('·');
    var tail = String(segs[segs.length - 1] || '').trim();
    if (tail.indexOf(',') !== -1 && /,\s*[A-Z]{2}\s*$/.test(tail)) return tail;
  }
  return '';
}

function _jfRouteData(trip, mp) {
  mp = mp || {};
  // THE ARCHIVE KEEPS THE PLAN UNDER `missionParams`. `atComposeArchiveEntry`
  // writes the finished plan there (plus a few flattened facts), so a Trip
  // Details Route tab that only looked for `trip.waypoints` reported "No route
  // recorded" over a trip whose route was loaded (user report) — the very same
  // trip the live widget draws. Both shapes are read here, so a caller that
  // hands over a flat route AND an archived record resolve to one answer.
  var inner = (trip && trip.missionParams && typeof trip.missionParams === 'object') ? trip.missionParams : {};
  var src = mp.route || mp.routePoints || mp.waypoints || mp.stops || mp.destinations
    || inner.route || inner.routePoints || inner.waypoints || inner.stops || inner.destinations
    || (trip && (trip.waypoints || trip.stops || trip.destinations)) || null;
  var wpList = [];
  if (Array.isArray(src)) {
    for (var i = 0; i < src.length; i++) {
      var rp = src[i];
      if (typeof rp === 'string') wpList.push({ name: rp });
      else if (rp && typeof rp === 'object') {
        wpList.push({
          name: rp.name || rp.title || rp.label || '',
          lat: rp.lat,
          lng: (rp.lng != null ? rp.lng : rp.lon)
        });
      }
    }
  }
  var pts = [];
  for (var pi = 0; pi < wpList.length; pi++) {
    if (typeof wpList[pi].lat === 'number' && typeof wpList[pi].lng === 'number') {
      pts.push({ x: wpList[pi].lng, y: wpList[pi].lat });
    }
  }
  // No drawn chain but real geometry (a calculated route): the line IS the
  // route, so the preview is drawn from it rather than left empty.
  var feat = mp.routeFeature || inner.routeFeature || (trip && trip.routeFeature) || null;
  if (pts.length < 2 && feat && feat.geometry && Array.isArray(feat.geometry.coordinates)) {
    var coords = feat.geometry.coordinates;
    for (var ci = 0; ci < coords.length; ci++) {
      var c = coords[ci];
      if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') {
        pts.push({ x: c[0], y: c[1] });
      }
    }
  }
  // START and DESTINATION are facts even when no waypoint was ever drawn: the
  // origin is MANDATORY on a trip, so "No route recorded" over a trip with a
  // start point is the one answer this card must never give (user report). Both
  // are read from the plan shapes the archive uses, and the coordinates are
  // pulled in so a trip that never got waypoints can still show a start → finish
  // preview — but only when the map plugin is on (user request: "if the map
  // plugin is enabled we could include a map of the route").
  var origin = _jfTripStart(trip, mp);
  var destRaw = _jfFirstText(_jfPlaceWord(mp.destination), _jfPlaceWord(mp.dest),
    _jfPlaceWord(inner.destination), _jfPlaceWord(inner.dest),
    _jfPlaceWord(trip && trip.destination), _jfPlaceWord(trip && trip.dest));
  var dest = _jfCoordLabel(destRaw) || destRaw;
  // The gate reads the MODULE-level seam (`_jfPluginEnabled`), not the briefing
  // builder's local `_briefPluginOn` — that local is declared inside
  // `_jfBuildBriefingTab`, so it does not exist in this scope.
  var _mapOn = false;
  try { _mapOn = !!_jfPluginEnabled('map'); } catch (_) { _mapOn = false; }
  if (!pts.length && _mapOn) {
    var oLat = _jfFirstNum(mp.originLat, inner.originLat, trip && trip.originLat,
      mp.originObj && mp.originObj.lat, inner.originObj && inner.originObj.lat);
    var oLng = _jfFirstNum(mp.originLon, inner.originLon, trip && trip.originLon,
      mp.originObj && mp.originObj.lon, inner.originObj && inner.originObj.lon);
    var dLat = _jfFirstNum(mp.destLat, mp.destinationLat, inner.destLat, inner.destinationLat,
      trip && trip.destLat);
    var dLng = _jfFirstNum(mp.destLon, mp.destinationLon, inner.destLon, inner.destinationLon,
      trip && trip.destLon);
    if (oLat != null && oLng != null) {
      pts.push({ x: oLng, y: oLat });
      if (dLat != null && dLng != null) pts.push({ x: dLng, y: dLat });
    }
  }
  return { wpList: wpList, pts: pts, mapSvg: _jfRouteMapSvg(pts), origin: origin, dest: dest };
}

function _jfRouteMapSvg(pts) {
  if (!Array.isArray(pts) || pts.length < 2) return '';
  var W = 260, H = 90, pad = 12;
  var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
  if (RU && typeof RU.projectRouteSvg === 'function') {
    try {
      var proj = RU.projectRouteSvg(
        pts.map(function (p) { return { lat: p.y, lon: p.x }; }),
        { width: W, height: H, pad: pad, aspect: 'meet' });
      if (proj && proj.pathD && !proj.empty) {
        var dots = '';
        var marks = Array.isArray(proj.dots) && proj.dots.length
          ? proj.dots : [proj.start, proj.end];
        for (var d = 0; d < marks.length; d++) {
          var m = marks[d];
          if (!m || typeof m.x !== 'number' || typeof m.y !== 'number') continue;
          dots += '<circle cx="' + m.x.toFixed(1) + '" cy="' + m.y.toFixed(1) + '" r="3" fill="var(--accent,#06b6d4)"/>';
        }
        return '<svg class="jfd-map" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Route map preview">'
          + '<path d="' + proj.pathD + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'
          + dots + '</svg>';
      }
    } catch (_) { /* fall through to the inline mirror */ }
  }
  var xs = pts.map(function (p) { return p.x; });
  var ys = pts.map(function (p) { return p.y; });
  var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
  var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
  var spanX = (maxX - minX) || 1, spanY = (maxY - minY) || 1;
  var scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
  var ox = (W - spanX * scale) / 2 - minX * scale;
  var oy = (H - spanY * scale) / 2 + maxY * scale;
  var poly = pts.map(function (p) { return ((p.x * scale + ox).toFixed(1)) + ',' + ((oy - p.y * scale).toFixed(1)); }).join(' ');
  var dotHtml = '';
  for (var di = 0; di < pts.length; di++) {
    dotHtml += '<circle cx="' + (pts[di].x * scale + ox).toFixed(1) + '" cy="' + (oy - pts[di].y * scale).toFixed(1) + '" r="3" fill="var(--accent,#06b6d4)"/>';
  }
  return '<svg class="jfd-map" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Route map preview">'
    + '<polyline points="' + poly + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2" stroke-linecap="round"/>' + dotHtml + '</svg>';
}

// The Route tab (user request: "we need another tab for the route"). It owns
// the whole route read — the same map preview the Briefing carries, plus the
// measured distance and the full stop list — so the briefing stays a briefing.
function _jfBuildRouteTab(trip, mp) {
  mp = mp || {};
  var r = _jfRouteData(trip, mp);
  // The distance chain reads the archive's OWN field too: the entry flattens
  // `distance` (not `distanceKm`) out of the plan, so the tab used to print the
  // map without the one number beside it.
  var km = (typeof mp.distanceKm === 'number') ? mp.distanceKm
    : ((trip && typeof trip.distanceKm === 'number') ? trip.distanceKm
      : ((trip && typeof trip.distance === 'number') ? trip.distance
        : ((mp && typeof mp.distance === 'number') ? mp.distance : null)));
  var head = '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🗺️ Route</span>'
    + (r.wpList.length ? '<span class="jfd-chip">' + r.wpList.length + ' points</span>' : '')
    + '</div>';
  // The START leads the card (user request: "it should say at the very least the
  // start point as this is mandatory"), then the destination, then the preview,
  // distance and stops. "No route recorded" now means the record carries none of
  // the three — not that it merely has no waypoints.
  var _routeRows = '';
  if (r.origin) {
    _routeRows += '<div class="jfd-row"><span class="jfd-lbl">🚩 Start</span><span class="jfd-val">' +
      _esc(r.origin) + '</span></div>';
  }
  if (r.dest) {
    _routeRows += '<div class="jfd-row"><span class="jfd-lbl">🏁 Destination</span><span class="jfd-val">' +
      _esc(r.dest) + '</span></div>';
  }
  if (!r.wpList.length && !r.mapSvg && !_routeRows) {
    return head + '<div class="jfd-row"><span class="jfd-lbl">No route recorded</span><span class="jfd-val">—</span></div></div>';
  }
  var body = _routeRows + (r.mapSvg || '');
  if (km != null) {
    body += '<div class="jfd-row"><span class="jfd-lbl">📏 Distance</span><span class="jfd-val">'
      + _esc(String(Math.round(km * 10) / 10)) + ' km</span></div>';
  }
  if (r.wpList.length) {
    body += '<div class="jfd-wp-list">';
    for (var i = 0; i < r.wpList.length; i++) {
      body += '<div class="jfd-wp"><span class="jfd-wp-dot"></span><span class="jfd-wp-name">'
        + _esc(r.wpList[i].name || ('Stop ' + (i + 1))) + '</span></div>';
    }
    body += '</div>';
  }
  return head + body + '</div>';
}

function _jfBuildBriefingTab(trip, mp, dayData, briefDayKey) {
  mp = mp || {};
  // Per-day tabs (user request 2026-09): the Briefing tab can be narrowed to
  // ONE trip day via the day-tab row below the main tabs — the Forecast card
  // then shows only that day's graded min/max, and a Day Detail card adds
  // that day's distance/duration + a per-day lunar phase. null (default) =
  // all days (previous behaviour). Keys are padded to the planned duration
  // so a 3-day trip with only D1 logged still exposes D2/D3 tabs.
  var _briefDayKeys = [];
  if (trip) {
    if (trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
      _briefDayKeys = Object.keys(trip.days);
    } else if (Array.isArray(trip.days) && trip.days.length) {
      for (var _bdki = 0; _bdki < trip.days.length; _bdki++) _briefDayKeys.push('D' + (_bdki + 1));
    }
  }
  var _briefPlanned = (mp && typeof mp.durationDays === 'number') ? Math.max(1, Math.round(mp.durationDays))
    : ((trip && typeof trip.durationDays === 'number') ? Math.max(1, Math.round(trip.durationDays)) : 0);
  if (_briefPlanned > 0) _briefDayKeys = _jfPadDayKeys(_briefDayKeys, _briefPlanned);
  var _briefDayZero = _jfZeroBasedDayKeys(_briefDayKeys);
  if (briefDayKey && _briefDayKeys.indexOf(briefDayKey) === -1) briefDayKey = null;
  var _briefDayData = null;
  if (briefDayKey && trip && trip.days && typeof trip.days === 'object') {
    _briefDayData = trip.days[briefDayKey] || null;
  }
  // ONE start-point read for every surface (the Briefing's route line, the Route
  // tab and the hero pill all go through `_jfTripStart`).
  var origin = _jfTripStart(trip, mp);
  var dest = mp.destination || mp.dest || '';
  var region = mp.region || trip.region || '';
  // Same rule as elevation: an EMPTY `mp.activity` would end the `||` chain even
  // when the entry's own top-level `activity` is set (user report: "we are losing
  // the activity here in the summary" — Trip Facts printed "—"). The custom
  // activity NAME is the last resort, because "other" is not an answer.
  var activity = _jfFirstText(
    mp.activity, trip.activity,
    trip.missionParams && trip.missionParams.activity,
    trip.activityName, trip.customActivityName, mp.customActivityName, mp.activityName,
    // A record composed from the server RESULT carries no activity of its own
    // (the compose step copied it from the same empty field), so the planner
    // object and the journal copy are read too — the fact exists in one of them
    // or the trip genuinely never had one.
    mp.plan && mp.plan.activity, trip.plan && trip.plan.activity,
    trip.stats && trip.stats.activity, mp.stats && mp.stats.activity);
  var crew = mp.crew || trip.crew || '';
  var crewInfo = _jfCrewChips(crew);
  var dist = _jfwTripKm(trip, null);
  if (dist === null && typeof mp.distanceKm === 'number') dist = mp.distanceKm;
  // Elevation reads EVERY shape the archive uses. The finish path flattens the
  // planner's `ascent` onto the entry as BOTH `ascent` and `elevationGain`, but
  // older entries (and a pre-built journal log entry) only carry one of them,
  // and `missionParams` carries its own — the chain used to stop at two names,
  // so Trip Facts printed "Elevation Gain —" for a trip that recorded 940 m.
  var elev = _jfFirstNum(
    trip && trip.elevation, trip && trip.elevationGain, trip && trip.ascent, trip && trip.tripAscent,
    mp.elevationGain, mp.ascent, mp.tripAscent);
  var days = (typeof mp.durationDays === 'number') ? mp.durationDays : (trip.durationDays || null);
  var duration = '';
  if (typeof window !== 'undefined' && typeof window.tdFormatDuration === 'function') {
    duration = window.tdFormatDuration(days);
  } else if (typeof days === 'number' && days > 0) {
    duration = days < 1 ? Math.round(days * 24) + 'h' : days + 'd';
  }

  var score = _jfResolveScore(trip, mp);

  // Archived weather snapshot + advisories (fall back to a light derivation
  // mirroring BriefingPanel so a bare trip still gets a weather card).
  var w = mp.weather || trip.weather || {};
  var cur = (w && w.current) || {};
  var cond = cur.condition || w.condition || '';
  var temp = typeof cur.temp === 'number' ? Math.round(cur.temp) + '°C' : (w.tempHigh != null ? Math.round(w.tempHigh) + '°C' : '');
  var lo = typeof cur.lo === 'number' ? Math.round(cur.lo) + '°C' : (w.tempLow != null ? Math.round(w.tempLow) + '°C' : '');
  var wind = typeof cur.wind === 'number' ? cur.wind + ' km/h' : (w.wind != null ? w.wind + ' km/h' : '');
  var rain = typeof cur.rain === 'number' ? cur.rain + '%' : (w.rain != null ? w.rain + '%' : '');
  var advisories = (Array.isArray(w.advisories) && w.advisories.length) ? w.advisories : null;
  if (!advisories) {
    var intensity = mp.intensity || 'mod';
    advisories = [intensity === 'high'
      ? { icon: '🚩', label: 'High wind on ridges', severity: 'high' }
      : (intensity === 'low' ? { icon: '🌤️', label: 'Mild conditions', severity: 'low' }
        : { icon: '🌬️', label: 'Moderate gusts forecast', severity: 'med' })];
  }
  var advHtml = '';
  for (var ai = 0; ai < advisories.length; ai++) {
    var ad = advisories[ai] || {};
    var sevCls = ad.severity === 'high' ? 'jfd-adv-high' : (ad.severity === 'med' ? 'jfd-adv-med' : 'jfd-adv-low');
    advHtml += '<div class="jfd-adv ' + sevCls + '"><span class="jfd-adv-ico">' + _esc(ad.icon || 'ℹ️') + '</span><span>' + _esc(ad.label || ad.title || '') + '</span></div>';
  }

  // Route AND its map preview (user request: "in the briefing include the map
  // preview of the route as well, as it is quite pretty"). Extracted so the
  // Briefing card and the Route tab read ONE set of points — the tab can never
  // state a route the briefing does not have.
  var _jfRoute = _jfRouteData(trip, mp);
  var wpList = _jfRoute.wpList;
  var mapSvg = _jfRoute.mapSvg;

  // Wikipedia link for the place + any links the user added.
  var wiki = _jfSafeUrl(mp.wikiUrl || trip.wikiUrl || mp.wiki || trip.wiki || mp.placeWiki || trip.placeWiki || '');
  var links = (Array.isArray(trip.links) ? trip.links : [])
    .concat(Array.isArray(mp.links) ? mp.links : [])
    .concat(Array.isArray(dayData.links) ? dayData.links : []);
  var linkHtml = '';
  var linkCount = 0;
  for (var li = 0; li < links.length; li++) {
    var lk = links[li];
    var lurl = _jfSafeUrl(typeof lk === 'string' ? lk : (lk && lk.url));
    if (!lurl) continue;
    linkCount++;
    linkHtml += '<a class="jfd-link" href="' + _esc(lurl) + '" target="_blank" rel="noopener noreferrer">'
      + _esc(typeof lk === 'string' ? lk : (lk.title || lurl)) + ' ↗</a>';
  }
  if (wiki) {
    linkCount++;
    linkHtml = '<a class="jfd-link jfd-link-wiki" href="' + _esc(wiki) + '" target="_blank" rel="noopener noreferrer">🌐 Wikipedia ↗</a>' + linkHtml;
  }

  // Lunar phase snapshot: archived trips now embed it at finish
  // (atComposeArchiveEntry → logEntry.lunarPhase); fall back to a live
  // computation from the plan startDate so old/imported entries still get
  // the moon shown (same celestial gate the planner applies).
  var lunar = mp.lunarPhase || trip.lunarPhase || null;
  if (!lunar && typeof window !== 'undefined' && typeof window.atComputeLunarPhase === 'function') {
    try {
      lunar = window.atComputeLunarPhase(mp);
      if (lunar && typeof lunar === 'object') {
        lunar = { phaseName: lunar.phaseName || lunar.phase || '', illumination: (typeof lunar.illumination === 'number') ? lunar.illumination : null };
      }
    } catch (_) { lunar = null; }
  }
  var lunarRow = '';
  if (lunar && (lunar.phaseName || lunar.illumination != null)) {
    lunarRow = '<div class="jfd-row jfd-row-lunar"><span class="jfd-lbl">🌙 Lunar Phase</span>'
      + '<span class="jfd-val">' + _esc(lunar.phaseName || 'Moon') + (lunar.illumination != null ? ' · ' + lunar.illumination + '% illum' : '') + '</span></div>';
  }

  var html = '';
  // Trip Facts is deliberately SLIM (user request 2026-09: don't repeat
  // the summary data — the hero already carries route/distance/days/score
  // as at-a-glance pills, so this card keeps only the facts the hero does
  // not show: activity, region, crew, elevation, lunar.
  html += '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🎯 Trip Facts</span></div>'
    + '<div class="jfd-row"><span class="jfd-lbl">🏷️ Activity</span><span class="jfd-val">' + _esc(activity || '—') + '</span></div>'
    + (region ? '<div class="jfd-row"><span class="jfd-lbl">🗺️ Region</span><span class="jfd-val">' + _esc(region) + '</span></div>' : '')
    + (crewInfo.count > 0 ? '<div class="jfd-row jfd-row-crew"><span class="jfd-lbl">👥 Crew</span><span class="jfd-val">' + (crewInfo.chips || _esc(crew)) + '</span></div>' : (crew ? '<div class="jfd-row"><span class="jfd-lbl">👥 Crew</span><span class="jfd-val">' + _esc(crew) + '</span></div>' : ''))
    + '<div class="jfd-row"><span class="jfd-lbl">⛰️ Elevation Gain</span><span class="jfd-val">' + (elev != null ? '+' + elev + ' m' : '—') + '</span></div>'
    + lunarRow
    + '</div>';

  // THE TRIP'S OWN RECORD (per archived entry). The finish path attaches a
  // `review` to every entry it writes — the pack it carried with its dead
  // weight, and the HNP plan and consumption log — so Trip Details can show THIS
  // trip's data after the per-trip stores were cleared. Reading the live stores
  // here instead (what the cards below do for the live trip) is exactly how an
  // archived trip showed the next trip's empty pack.
  html += _jfRecordedReviewHtml(trip);

  // Per-day tab facts (user request 2026-09): when the Briefing tab is
  // narrowed to one day, Trip Facts gains a Day Detail card with THAT day's
  // own distance/duration and a per-day lunar phase (computed from the
  // trip start + day offset — the archive only stores one lunar snapshot).
  if (briefDayKey && _briefDayData && typeof _briefDayData === 'object') {
    var _bdDist = (_briefDayData.distance != null && _briefDayData.distance !== '')
      ? _jfwTripKm(_briefDayData, null) : null;
    var _bdMove = (_briefDayData.movingTime != null && _briefDayData.movingTime !== '')
      ? _briefDayData.movingTime : (_briefDayData.duration != null ? _briefDayData.duration : null);
    var _bdLunar = '';
    try {
      if (typeof window !== 'undefined' && typeof window.atComputeLunarPhase === 'function' && mp.startDate) {
        var _bdIdx = _briefDayKeys.indexOf(briefDayKey);
        var _bdStart = new Date(mp.startDate);
        if (!isNaN(_bdStart.getTime()) && _bdIdx > 0) {
          _bdStart.setDate(_bdStart.getDate() + _bdIdx);
          var _bdMoon = window.atComputeLunarPhase({ startDate: _bdStart.toISOString() });
          if (_bdMoon && (_bdMoon.phaseName || _bdMoon.illumination != null)) {
            _bdLunar = ' · 🌙 ' + _esc(_bdMoon.phaseName || 'Moon')
              + (_bdMoon.illumination != null ? ' ' + _bdMoon.illumination + '%' : '');
          }
        }
      }
    } catch (_) { /* best-effort */ }
    if (_bdDist != null || _bdMove != null || _bdLunar) {
      var _bdVal = (_bdDist != null ? '📏 ' + _esc(String(_bdDist)) + ' km' : '')
        + (_bdDist != null && _bdMove != null ? ' · ' : '')
        + (_bdMove != null ? '⏱️ ' + _esc(String(_bdMove)) + ' h' : '')
        + (_bdLunar || '');
      html += '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">📅 Day Detail</span><span class="jfd-chip">' + _esc(_jfDayLabel(briefDayKey, _briefDayZero)) + '</span></div>'
        + '<div class="jfd-row"><span class="jfd-lbl">' + _esc(_jfDayLabel(briefDayKey, _briefDayZero)) + '</span><span class="jfd-val">' + _bdVal + '</span></div>'
        + '</div>';
    }
  }

  if (wpList.length) {
    html += '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🧭 Route &amp; Waypoints</span><span class="jfd-chip">' + wpList.length + ' points</span></div>'
      + (mapSvg || '')
      + '<div class="jfd-wp-list">';
    for (var wi = 0; wi < wpList.length; wi++) {
      html += '<div class="jfd-wp"><span class="jfd-wp-dot"></span><span class="jfd-wp-name">' + _esc(wpList[wi].name || ('Stop ' + (wi + 1))) + '</span></div>';
    }
    html += '</div></div>';
  }

  if (cur && (cond || temp || wind || rain)) {
    html += '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🌤️ Weather</span>'
      + (temp ? '<span class="jfd-chip jfd-chip-cyan">' + _esc(temp) + '</span>' : '') + '</div>'
      + (cond ? '<div class="jfd-row"><span class="jfd-lbl">📊 Conditions</span><span class="jfd-val">' + _esc(cond) + '</span></div>' : '')
      + (lo ? '<div class="jfd-row"><span class="jfd-lbl">🌙 Night Low</span><span class="jfd-val">' + _esc(lo) + '</span></div>' : '')
      + (wind ? '<div class="jfd-row"><span class="jfd-lbl">💨 Wind</span><span class="jfd-val">' + _esc(wind) + '</span></div>' : '')
      + (rain ? '<div class="jfd-row"><span class="jfd-lbl">🌧️ Precip</span><span class="jfd-val">' + _esc(rain) + '</span></div>' : '')
      + (advHtml ? '<div class="jfd-adv-list">' + advHtml + '</div>' : '')
      + '</div>';
  }

  // FORECAST (user request: "we need class=\"jfd-card\" with the forecast for the
  // trip. min and max temperatures, wind, rain etc"). The Weather card above is
  // the trip's SNAPSHOT — one set of conditions; this one is the WINDOW, one row
  // per day the archived payload covers, so a three-day trip is not summarised by
  // its first hour. Every value is the payload's own day entry; a day that
  // carries none is skipped rather than drawn with dashes, and the chip is the
  // range across the whole window (coldest low → warmest high).
  var _fcDays = (w && Array.isArray(w.days)) ? w.days : [];
  var _fcRows = '';
  var _fcLo = null, _fcHi = null;
  // Precip AMOUNT and GUSTS ride beside their percentage/speed (user request):
  // "55%" says a shower is likely, "2.4 mm" says how wet that is — and a 30
  // km/h wind with 55 km/h gusts is a different day from a steady 30.
  function _jfMmVal(v) {
    if (v == null) return '';
    var n = Math.round(Number(v) * 10) / 10;
    return isFinite(n) ? n + ' mm' : '';
  }
  for (var _fi = 0; _fi < _fcDays.length; _fi++) {
    var _fd = _fcDays[_fi] || {};
    var _fPeak = _fd.peak || {};
    var _fCold = _fd.cold || {};
    var _fHi = _jfFirstNum(_fPeak.temp, _fd.actualHigh, _fd.tempHigh, _fd.hi);
    var _fLo = _jfFirstNum(_fCold.temp, _fd.actualLow, _fd.tempLow, _fd.lo);
    var _fWind = _jfFirstNum(_fPeak.wind, _fPeak.windSpeed, _fd.wind, _fd.windSpeed);
    var _fGust = _jfFirstNum(_fPeak.gust, _fPeak.gustSpeed, _fPeak.gusts, _fd.gust, _fd.gusts, _fd.gustSpeed);
    var _fRain = _jfFirstNum(_fPeak.rainPct, _fPeak.rain, _fd.rainPct, _fd.rain, _fd.precip);
    var _fMm = _jfFirstNum(_fPeak.precipMm, _fPeak.rainMm, _fPeak.mm, _fd.precipMm, _fd.rainMm, _fd.mm);
    var _fCond = _jfFirstText(_fPeak.condition, _fPeak.sky, _fd.condition, _fd.sky);
    if (_fHi == null && _fLo == null && _fWind == null && _fRain == null && _fGust == null && _fMm == null) continue;
    if (_fHi != null && (_fcHi == null || _fHi > _fcHi)) _fcHi = _fHi;
    if (_fLo != null && (_fcLo == null || _fLo < _fcLo)) _fcLo = _fLo;
    var _fBits = [];
    if (_fHi != null || _fLo != null) {
      _fBits.push('🌡️ ' + (_fHi != null ? Math.round(_fHi) + '°' : '—') + ' / ' +
        (_fLo != null ? Math.round(_fLo) + '°' : '—'));
    }
    if (_fCond) _fBits.push(_esc(_fCond));
    if (_fWind != null || _fGust != null) {
      _fBits.push('💨 ' + (_fWind != null ? Math.round(_fWind) + ' km/h' : '—') +
        (_fGust != null ? ' (' + _esc(_jfT('widget.journal.forecast.gusts', 'gusts')) + ' ' + Math.round(_fGust) + ')' : ''));
    }
    if (_fRain != null || _fMm != null) {
      var _fRainTxt = (_fRain != null ? Math.round(_fRain) + '%' : '');
      var _fMmTxt = _jfMmVal(_fMm);
      _fBits.push('🌧️ ' + (_fRainTxt && _fMmTxt ? _fRainTxt + ' · ' + _fMmTxt : (_fRainTxt || _fMmTxt)));
    }
    _fcRows += '<div class="jfd-row"><span class="jfd-lbl">📅 ' +
      _esc(_jfDayLabel('D' + (_fi + 1), false)) + '</span><span class="jfd-val">' +
      _fBits.join(' · ') + '</span></div>';
  }
  // ONE-ROW FALLBACK (user request): a record that carries only the trip's
  // SNAPSHOT — no per-day window — rendered no Forecast card at all, so the
  // Briefing tab lost the one weather it had. The row is labelled as the trip's
  // day and prints whatever the snapshot states; nothing is invented for a
  // field it does not carry.
  if (!_fcRows) {
    var _snap = (w && w.current && typeof w.current === 'object') ? w.current : null;
    if (_snap) {
      var _sHi = _jfFirstNum(_snap.temp, _snap.tempMax, _snap.max, _snap.hi);
      var _sLo = _jfFirstNum(_snap.lo, _snap.low, _snap.tempMin, _snap.min, _snap.nightLow);
      var _sWind = _jfFirstNum(_snap.wind, _snap.windSpeed);
      var _sGust = _jfFirstNum(_snap.gust, _snap.gusts, _snap.gustSpeed);
      var _sRain = _jfFirstNum(_snap.rain, _snap.rainPct, _snap.precip);
      var _sMm = _jfFirstNum(_snap.precipMm, _snap.rainMm, _snap.mm);
      var _sCond = _jfFirstText(_snap.condition, _snap.sky, _snap.summary);
      var _sBits = [];
      if (_sHi != null || _sLo != null) {
        _sBits.push('🌡️ ' + (_sHi != null ? Math.round(_sHi) + '°' : '—') + ' / ' +
          (_sLo != null ? Math.round(_sLo) + '°' : '—'));
      }
      if (_sCond) _sBits.push(_esc(_sCond));
      if (_sWind != null || _sGust != null) {
        _sBits.push('💨 ' + (_sWind != null ? Math.round(_sWind) + ' km/h' : '—') +
          (_sGust != null ? ' (' + _esc(_jfT('widget.journal.forecast.gusts', 'gusts')) + ' ' + Math.round(_sGust) + ')' : ''));
      }
      if (_sRain != null || _sMm != null) {
        var _sRainTxt = (_sRain != null ? Math.round(_sRain) + '%' : '');
        var _sMmTxt = _jfMmVal(_sMm);
        _sBits.push('🌧️ ' + (_sRainTxt && _sMmTxt ? _sRainTxt + ' · ' + _sMmTxt : (_sRainTxt || _sMmTxt)));
      }
      if (_sBits.length) {
        _fcRows = '<div class="jfd-row"><span class="jfd-lbl">📅 ' +
          _esc(_jfT('widget.journal.forecast.snapshotDay', 'Trip day')) +
          '</span><span class="jfd-val">' + _sBits.join(' · ') + '</span></div>';
        _fcLo = _sLo;
        _fcHi = _sHi;
      }
    }
  }
  if (_fcRows) {
    var _fcRange = (_fcHi != null || _fcLo != null)
      ? '<div class="jfd-chip">' + (_fcLo != null ? Math.round(_fcLo) + '°' : '—') + ' → ' +
        (_fcHi != null ? Math.round(_fcHi) + '°' : '—') + '</div>'
      : '';
    html += '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🌤️ ' +
      _esc(_jfT('widget.journal.forecast.title', 'Forecast')) + '</span>' + _fcRange + '</div>' +
      _fcRows + '</div>';
  }

  if (linkHtml) {
    html += '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🔗 Links</span><span class="jfd-chip">' + linkCount + '</span></div>'
      + '<div class="jfd-link-list">' + linkHtml + '</div></div>';
  }

  // ── Per-plugin collapsible sections (user request 2026-09) ────────────
  // The briefing tab is the Trip Details home for each plugin's data. These
  // cards are gated by the owning plugin and by REAL data (a card with no
  // content never renders), and use the same dsc-head/dsc-body collapse
  // affordance as the journal-tab sections (wired by _jfWireSummary).
  var _briefPluginOn = function (id) { try { return _jfPluginEnabled(id); } catch (_) { return false; } };
  var _collapsibleCard = function (cls, title, chip, bodyHtml) {
    if (!bodyHtml) return '';
    return '<div class="drawer-section-card ' + cls + ' jfs-collapsible">'
      + '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">'
      + '<span class="dsc-title ' + cls + '">' + title + '</span>'
      + '<span class="dsc-head-right"><span style="font-size:10px;color:var(--text-muted);">' + chip + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>'
      + '</button>'
      + '<div class="dsc-body">' + bodyHtml + '</div></div>';
  };

  // Trip Insight (insights plugin): the archived score + verdict, and the
  // SERIOUS (high-severity) hazards the user should still weigh. The score
  // already rides the hero; this card explains it + the hazards. The
  // archived advisory list (logEntry.advisories — snapshot at finish) is
  // the preferred source; older entries fall back to the weather snapshot.
  if (_briefPluginOn('insights')) {
    var _insScore = _jfResolveScore(trip, mp);
    var _insBody = '';
    // WHEN the trip ran (user request: "we should also include the date and time
    // for that past trip insight"). The archived entry records the planned start
    // (`startDate` / `startTs`) and the moment it was finished (`completedAt` /
    // `timestamp`); the start is what the insight is about, the completion is the
    // honest fallback for an entry that only has one.
    var _insWhen = _jfFormatDateTime(_jfFirstText(
      mp.startDate, trip && trip.startDate, trip && trip.startTs,
      trip && trip.date, trip && trip.timestamp), true);
    if (_insWhen) {
      _insBody += '<div class="jfd-row"><span class="jfd-lbl">📅 ' +
        _esc(_jfT('widget.journal.insight.when', 'When')) +
        '</span><span class="jfd-val">' + _esc(_insWhen) + '</span></div>';
    }
    if (_insScore != null) {
      var _verdict = _insScore >= 80 ? 'Well dialed' : (_insScore >= 60 ? 'Some caution needed' : 'Challenging conditions');
      _insBody += '<div class="jfd-row"><span class="jfd-lbl">🎯 Trip Score</span><span class="jfd-val">' + _insScore + '/100 · ' + _esc(_verdict) + '</span></div>';
    }
    // "Which advisories are THIS trip's, and which are serious" has one owner
    // too (`js/trip-record.mjs`): archived snapshot first, the live derivation
    // as the fallback. A surface that re-implements that order is a surface
    // that can disagree about it, which is how this card and the hero ended up
    // describing different trips. The local branch is the bootstrap fallback.
    var _hz = null;
    try {
      if (typeof window !== 'undefined' && window.TripRecord && typeof window.TripRecord.hazards === 'function') {
        _hz = window.TripRecord.hazards(trip, advisories);
      }
    } catch (_) { _hz = null; }
    var _serious = _hz ? _hz.serious : [];
    if (!_hz) {
      var _archAdv = (trip && Array.isArray(trip.advisories) && trip.advisories.length) ? trip.advisories : null;
      if (_archAdv) {
        for (var _aa = 0; _aa < _archAdv.length; _aa++) {
          var _adA = _archAdv[_aa] || {};
          if (_adA.severity === 'high' && (_adA.title || _adA.label)) _serious.push(_adA);
        }
      } else if (advisories) {
        for (var _sa = 0; _sa < advisories.length; _sa++) {
          var _ad = advisories[_sa] || {};
          if (_ad.severity === 'high' && (_ad.title || _ad.label)) _serious.push(_ad);
        }
      }
    }
    if (_serious.length) {
      var _serHtml = '';
      for (var _si = 0; _si < _serious.length; _si++) {
        var _s = _serious[_si];
        _serHtml += '<div class="jfd-adv jfd-adv-high"><span class="jfd-adv-ico">🚩</span><span>' + _esc(_s.label || _s.title || '') + '</span></div>';
      }
      _insBody += '<div class="jfd-adv-list" style="margin-top:4px;">' + _serHtml + '</div>';
    } else if (_insBody) {
      _insBody += '<div class="jfd-row"><span class="jfd-lbl">🚩 Serious hazards</span><span class="jfd-val">None flagged</span></div>';
    }
    // PAST hazards (user request 2026-09): hazards the user actually
    // experienced. Read from the archived trip when a producer stores them
    // (trip.pastHazards / trip.hazardsEncountered, or per-day hazards in
    // trip.days[Dn].hazards) — never fabricated when absent.
    var _pastHaz = [];
    if (trip && Array.isArray(trip.pastHazards) && trip.pastHazards.length) _pastHaz = trip.pastHazards;
    else if (trip && Array.isArray(trip.hazardsEncountered) && trip.hazardsEncountered.length) _pastHaz = trip.hazardsEncountered;
    if (!_pastHaz.length && trip && trip.days && typeof trip.days === 'object') {
      for (var _phk in trip.days) {
        var _phd = trip.days[_phk];
        if (_phd && Array.isArray(_phd.hazards) && _phd.hazards.length) {
          for (var _phi = 0; _phi < _phd.hazards.length; _phi++) {
            var _ph = _phd.hazards[_phi];
            if (!_ph) continue;
            _pastHaz.push({
              day: _phk,
              label: (typeof _ph === 'string' ? _ph : (_ph.label || _ph.name || _ph.title || '')),
              icon: (_ph && _ph.icon) || '🚩'
            });
          }
        }
      }
    }
    if (_pastHaz.length) {
      var _pastHtml = '';
      for (var _pai = 0; _pai < _pastHaz.length; _pai++) {
        var _pa = _pastHaz[_pai] || {};
        _pastHtml += '<div class="jfd-adv jfd-adv-high"><span class="jfd-adv-ico">' + _esc(_pa.icon || '🚩') + '</span><span>' + _esc(_pa.label || '')
          + (_pa.day ? ' <em style="opacity:0.6;font-style:normal;">(' + _esc(String(_pa.day)) + ')</em>' : '') + '</span></div>';
      }
      _insBody += '<div class="jfd-adv-list" style="margin-top:4px;">' + _pastHtml + '</div>';
    }
    html += _collapsibleCard('insight', '🚩 Trip Insight', _insScore != null ? _insScore + '/100' : 'Overview', _insBody);
  }

  // Color-graded temperature helpers (user request 2026-09): each day's
  // min/max gets a chip tinted on a fixed −10..40 °C blue→teal→amber→red
  // scale, and conditions get a small icon. No canvas/emoji font tricks —
  // plain chips with the degree text.
  var _tempStop = function (c) {
    var t = Math.max(-10, Math.min(40, Number(c)));
    var f = (t + 10) / 50; // 0..1 across the scale
    var stops = [[59, 130, 246], [20, 184, 166], [245, 158, 11], [239, 68, 68]];
    var seg = f * (stops.length - 1);
    var i0 = Math.min(stops.length - 2, Math.floor(seg));
    var fr = seg - i0;
    var a = stops[i0], b = stops[i0 + 1];
    var r = Math.round(a[0] + (b[0] - a[0]) * fr);
    var g = Math.round(a[1] + (b[1] - a[1]) * fr);
    var bl = Math.round(a[2] + (b[2] - a[2]) * fr);
    return { r: r, g: g, b: bl };
  };
  var _tempChipStyle = function (c) {
    if (c == null || c === '' || isNaN(Number(c))) return '';
    var s = _tempStop(Number(c));
    return 'style="color:rgb(' + s.r + ',' + s.g + ',' + s.b + ');background:rgba(' + s.r + ',' + s.g + ',' + s.b + ',0.14);border-color:rgba(' + s.r + ',' + s.g + ',' + s.b + ',0.55);"';
  };
  var _condMeta = function (txt) {
    var s = String(txt || '').toLowerCase();
    var lbl = String(txt || '');
    if (!s) return { ico: '🌡️', lbl: lbl };
    if (s.indexOf('thunder') !== -1 || s.indexOf('storm') !== -1) return { ico: '⛈️', lbl: lbl };
    if (s.indexOf('snow') !== -1) return { ico: '🌨️', lbl: lbl };
    if (s.indexOf('rain') !== -1 || s.indexOf('shower') !== -1 || s.indexOf('drizzle') !== -1 || s.indexOf('wet') !== -1) return { ico: '🌧️', lbl: lbl };
    if (s.indexOf('fog') !== -1 || s.indexOf('mist') !== -1) return { ico: '🌫️', lbl: lbl };
    if (s.indexOf('wind') !== -1 || s.indexOf('gust') !== -1) return { ico: '💨', lbl: lbl };
    if (s.indexOf('heat') !== -1 || s.indexOf('hot') !== -1) return { ico: '🔥', lbl: lbl };
    if (s.indexOf('cloud') !== -1 || s.indexOf('overcast') !== -1) return { ico: '☁️', lbl: lbl };
    if (s.indexOf('clear') !== -1 || s.indexOf('sun') !== -1 || s.indexOf('fair') !== -1) return { ico: '☀️', lbl: lbl };
    return { ico: '🌡️', lbl: lbl };
  };

  // Forecast by Day (weather plugin): the predicted (and actual, once
  // logged) min/max + condition per trip day, from the archived per-day
  // journal state — the plan's numbers the user logged against. Every day
  // row now shows BOTH bounds as colour-graded temperature chips plus the
  // condition icon (user request: min/max with color grading + icons).
  if (_briefPluginOn('weather')) {
    var _fcKeys = _briefDayKeys.slice();
    var _fcZero = _jfZeroBasedDayKeys(_fcKeys);
    // Per-day tab: only the selected day's forecast renders.
    if (briefDayKey) _fcKeys = [briefDayKey];
    var _fcBody = '';
    var _fcCount = 0;
    for (var _fk = 0; _fk < _fcKeys.length; _fk++) {
      var _dk = _fcKeys[_fk];
      var _fday = (trip && trip.days && typeof trip.days === 'object') ? trip.days[_dk] : null;
      if (!_fday || typeof _fday !== 'object') _fday = {};
      var _pLo = _fday.predictedMinTemp, _pHi = _fday.predictedMaxTemp;
      var _pCond = _fday.predictedCondition;
      var _aLo = _fday.actualMinTemp, _aHi = _fday.actualMaxTemp;
      var _aCond = _fday.actualCondition;
      if (!_pLo && !_pHi && !_aLo && !_aHi && !_pCond && !_aCond) continue;
      _fcCount++;
      // Actual (logged) numbers win over the predicted plan; the row shows
      // the chosen pair so a logged day reads as the real report.
      var _useA = (_aLo != null && _aLo !== '') || (_aHi != null && _aHi !== '');
      var _rLo = _useA ? _aLo : _pLo;
      var _rHi = _useA ? _aHi : _pHi;
      var _condTxt = _pCond || _aCond || '';
      var _cMeta = _condMeta(_condTxt);
      // NO PLACEHOLDER RANGE. A day whose archive carries only a CONDITION (the
      // editor's weather pill, with its temperature sliders left alone) printed
      // "--° → --°": two dashes dressed as a measurement (user report: "fix
      // this … <span class=\"jfc-temp-muted\">--° → --°</span>"). The row still
      // states the condition it DOES know; it states no range it does not.
      var _hasRange = (_rLo != null && _rLo !== '') || (_rHi != null && _rHi !== '');
      var _rngHtml = _hasRange
        ? '<span class="jfc-temp-chip" ' + _tempChipStyle(_rLo) + '>' + (_rLo != null && _rLo !== '' ? _esc(String(_rLo)) + '°' : '--°') + '</span>'
          + '<span class="jfc-temp-arrow" aria-hidden="true">→</span>'
          + '<span class="jfc-temp-chip" ' + _tempChipStyle(_rHi) + '>' + (_rHi != null && _rHi !== '' ? _esc(String(_rHi)) + '°' : '--°') + '</span>'
        : '';
      _fcBody += '<div class="jfc-day-row">'
        + '<span class="jfc-day-lbl">' + _esc(_jfDayLabel(_dk, _fcZero)) + (_useA ? ' <em class="jfc-logged-tag">actual</em>' : '') + '</span>'
        + '<span class="jfc-day-cond">' + _cMeta.ico + (_condTxt ? ' <span>' + _esc(_condTxt) + '</span>' : '') + '</span>'
        + '<span class="jfc-day-range">' + _rngHtml + '</span>'
        + '</div>';
    }
    if (!_fcCount && dayData && !briefDayKey) {
      // No per-day archive → fall back to the active day's numbers so a
      // single-day summary still shows the forecast it stored. When the
      // user narrowed to a specific planned day with no logged numbers,
      // stay honest (empty card) instead of showing another day's data.
      var _dd = dayData || {};
      var _condF = _dd.predictedCondition || _dd.actualCondition || _dd.weatherCondition || '';
      var _loF = (_dd.actualMinTemp != null && _dd.actualMinTemp !== '') ? _dd.actualMinTemp : _dd.predictedMinTemp;
      var _hiF = (_dd.actualMaxTemp != null && _dd.actualMaxTemp !== '') ? _dd.actualMaxTemp : _dd.predictedMaxTemp;
      if (_condF || _loF || _hiF) {
        _fcCount = 1;
        var _cMetaF = _condMeta(_condF);
        // Same rule as the per-day rows: a range is stated only when a bound
        // exists. The fallback exists for a stored forecast, and a stored day
        // can equally be a condition with no numbers.
        var _hasRangeF = (_loF != null && _loF !== '') || (_hiF != null && _hiF !== '');
        _fcBody += '<div class="jfc-day-row">'
          + '<span class="jfc-day-lbl">Day 1</span>'
          + '<span class="jfc-day-cond">' + _cMetaF.ico + (_condF ? ' <span>' + _esc(_condF) + '</span>' : '') + '</span>'
          + (_hasRangeF
            ? '<span class="jfc-day-range">'
              + '<span class="jfc-temp-chip" ' + _tempChipStyle(_loF) + '>' + (_loF != null && _loF !== '' ? _esc(String(_loF)) + '°' : '--°') + '</span>'
              + '<span class="jfc-temp-arrow" aria-hidden="true">→</span>'
              + '<span class="jfc-temp-chip" ' + _tempChipStyle(_hiF) + '>' + (_hiF != null && _hiF !== '' ? _esc(String(_hiF)) + '°' : '--°') + '</span>'
              + '</span>'
            : '')
          + '</div>';
      }
    }
    html += _collapsibleCard('forecast', '🌤️ Forecast by Day', _fcCount ? (_fcCount + (_fcCount === 1 ? ' day' : ' days')) : 'Forecast', _fcBody);
  }

  // Pitch Guide (pitch plugin): prefers the archived pitch snapshot
  // (score + weather factors + recommended departure, persisted at finish);
  // falls back to deriving the score from the captured weather snapshot
  // (same _computePitchScore seam the planner uses). Hidden when no data.
  if (_briefPluginOn('pitch')) {
    var _pitchBody = '';
    var _pSnap = trip.pitch || mp.pitch || null;
    var _pTmp = null, _pWind = null, _pRain = null, _pScore = null, _pDepart = null, _pCampT = null;
    if (_pSnap && typeof _pSnap === 'object') {
      _pScore = (typeof _pSnap.score === 'number') ? _pSnap.score : null;
      _pTmp = (typeof _pSnap.temp === 'number') ? _pSnap.temp : null;
      _pWind = (typeof _pSnap.wind === 'number') ? _pSnap.wind : null;
      _pRain = (typeof _pSnap.rain === 'number') ? _pSnap.rain : null;
      _pDepart = _pSnap.recommendedDeparture || null;
      // Future-proofing for the ideal-camping-window snapshot (not yet
      // written at finish): show it the moment a producer stores it.
      _pCampT = _pSnap.campTime || _pSnap.bestCampTime || _pSnap.idealCamp || _pSnap.campWindow || null;
    }
    try {
      if (_pTmp == null && _pWind == null && _pRain == null) {
        var _pW = w && w.current ? w.current : w;
        _pTmp = typeof _pW.temp === 'number' ? _pW.temp : null;
        _pWind = typeof _pW.wind === 'number' ? _pW.wind : (typeof _pW.windSpeed === 'number' ? _pW.windSpeed : null);
        _pRain = typeof _pW.rain === 'number' ? _pW.rain : (typeof _pW.precip === 'number' ? _pW.precip : null);
      }
      if (_pScore == null && (_pTmp != null || _pWind != null || _pRain != null)) {
        if (typeof window !== 'undefined' && typeof window._computePitchScore === 'function') {
          try { _pScore = window._computePitchScore({ temp: _pTmp, windSpeed: _pWind, rain: _pRain }); } catch (_) {}
        }
      }
    } catch (_) {}
    if (_pScore != null || _pTmp != null || _pWind != null || _pRain != null || _pDepart) {
      // Two-line summary (user request 2026-09): score + best depart/camp on
      // line one; the weather factors condensed to ONE chip row instead of
      // the old Wind/Rain/Temp rows.
      var _pDepartTxt = _pDepart ? _esc(_jfFormatDateTime(_pDepart, true)) : '';
      var _pCampTxt = _pCampT ? _esc(_jfFormatDateTime(_pCampT, true)) : '';
      if (_pScore != null || _pDepartTxt || _pCampTxt) {
        _pitchBody += '<div class="jfc-pitch-top">'
          + (_pScore != null ? '<span class="jfc-pitch-score">⛺ <b>' + _esc(String(_pScore)) + '</b>/100</span>' : '')
          + (_pCampTxt ? '<span class="jfc-pitch-camp">🏕️ Best camp <b>' + _pCampTxt + '</b></span>' : '')
          + (_pDepartTxt ? '<span class="jfc-pitch-depart">🧭 Best depart <b>' + _pDepartTxt + '</b></span>' : '')
          + '</div>';
      }
      var _pChips = '';
      if (_pWind != null) _pChips += '<span class="jfc-cond-chip">💨 ' + _esc(String(_pWind)) + ' km/h</span>';
      if (_pRain != null) _pChips += '<span class="jfc-cond-chip">🌧️ ' + _esc(String(_pRain)) + '%</span>';
      if (_pTmp != null) _pChips += '<span class="jfc-cond-chip" ' + _tempChipStyle(_pTmp) + '>🌡️ ' + _esc(String(_pTmp)) + '°C</span>';
      if (_pChips) _pitchBody += '<div class="jfc-cond-row">' + _pChips + '</div>';
    }
    html += _collapsibleCard('pitch', '⛺ Pitch Guide', 'Campsite quality', _pitchBody);
  }

  // TRIP RECORDS (user request: "it would be nice having records … time spent in
  // the trip, kms done, days"). Every number is read from THIS record — no
  // goals, no comparison to other trips — and a missing one is omitted rather
  // than printed as a dash: a record card that ranks the user is a different
  // feature, and one that shows five dashes is not a record.
  if (_briefPluginOn('insights')) {
    var _recRows = '';
    var _recTime = _jfTripElapsedText(trip, mp);
    if (_recTime) {
      _recRows += '<div class="jfd-row"><span class="jfd-lbl">⏱️ ' +
        _esc(_jfT('widget.journal.records.time', 'Time on trail')) +
        '</span><span class="jfd-val">' + _esc(_recTime) + '</span></div>';
    }
    if (dist != null && dist > 0) {
      _recRows += '<div class="jfd-row"><span class="jfd-lbl">📏 ' +
        _esc(_jfT('widget.journal.records.distance', 'Distance')) +
        '</span><span class="jfd-val">' + _esc(String(Math.round(dist * 10) / 10)) + ' km</span></div>';
    }
    if (elev != null) {
      _recRows += '<div class="jfd-row"><span class="jfd-lbl">⛰️ ' +
        _esc(_jfT('widget.journal.records.ascent', 'Ascent')) +
        '</span><span class="jfd-val">+' + _esc(String(elev)) + ' m</span></div>';
    }
    if (days) {
      _recRows += '<div class="jfd-row"><span class="jfd-lbl">🗓️ ' +
        _esc(_jfT('widget.journal.records.days', 'Days')) +
        '</span><span class="jfd-val">' + _esc(String(duration || days)) + '</span></div>';
    }
    if (_recRows) {
      html += _collapsibleCard('records', '📊 ' + _jfT('widget.journal.records.title', 'Trip records'), '', _recRows);
    }
  }

  // Achievements (achievements plugin): THIS trip's badges, never the account's.
  // The flat list of everything ever unlocked answered a question nobody asks on
  // a trip record — the card said "5 earned" over a trip that earned none. The
  // record's own window (startTs/startDate … endTs/completedAt) is the
  // attribution rule, and it has ONE owner: `atArchivedEarnedBadges` in the
  // Active Trip view, which the wrap hub's milestones review already reads. That
  // seam is used when the view is loaded; the local copy below is for the
  // standalone mounts (HistoryPanel, sandbox tests) where it is not, and states
  // the same rule deliberately.
  if (_briefPluginOn('achievements')) {
    function _tripBadgesLocal(entry) {
      var out = { trip: [], earned: 0, total: 0, dated: false };
      try {
        var repo = (typeof window !== 'undefined') ? window.AchievementRepository : null;
        if (!repo || typeof repo.getAll !== 'function') return out;
        var rows = repo.getAll();
        if (!Array.isArray(rows)) return out;
        out.total = rows.length;
        var rec = entry || {};
        var startMs = Number(rec.startTs);
        if (!isFinite(startMs) || startMs <= 0) {
          var sd = rec.startDate || (rec.missionParams && rec.missionParams.startDate);
          startMs = sd ? new Date(sd).getTime() : NaN;
        }
        var endMs = Number(rec.endTs || rec.completedAt || rec.timestamp);
        if (!isFinite(endMs) || endMs <= 0) endMs = Date.now();
        var dated = isFinite(startMs) && startMs > 0 && endMs >= startMs;
        out.dated = dated;
        for (var i = 0; i < rows.length; i++) {
          var b = rows[i];
          if (!b || !b.earned) continue;
          out.earned++;
          if (!dated || !b.earnedAt) continue;
          var at = new Date(b.earnedAt).getTime();
          if (!isFinite(at)) continue;
          if (at >= startMs && at <= endMs) out.trip.push(b);
        }
      } catch (_) { /* a repo that refused leaves the card empty, not wrong */ }
      return out;
    }
    var _ach = null;
    try {
      if (typeof window !== 'undefined' && typeof window.atArchivedEarnedBadges === 'function') {
        _ach = window.atArchivedEarnedBadges(trip);
      }
    } catch (_) { _ach = null; }
    if (!_ach || !_ach.total) _ach = _tripBadgesLocal(trip);
    // The account's level is the one piece of global context worth carrying:
    // it says where these badges sit, without listing badges that predate the
    // trip. Read from the same repository the Achievements panel reads.
    var _achLevel = '';
    try {
      var _us = (typeof window !== 'undefined') ? window.UserStatsRepository : null;
      if (_us && typeof _us.getStats === 'function') {
        var _st = _us.getStats();
        if (_st && _st.level) _achLevel = String(_st.level);
      }
    } catch (_) { _achLevel = ''; }

    if (_ach && _ach.total) {
      var _achBody = '';
      if (_achLevel) {
        _achBody += '<div class="jfd-row"><span class="jfd-lbl">🏅 ' +
          _esc(_jfT('widget.journal.ach.level', 'Level')) +
          '</span><span class="jfd-val">' + _esc(_achLevel) + '</span></div>';
      }
      var _achTrip = Array.isArray(_ach.trip) ? _ach.trip : [];
      for (var _ei = 0; _ei < _achTrip.length; _ei++) {
        var _be = _achTrip[_ei] || {};
        _achBody += '<div class="jfd-row"><span class="jfd-lbl">' +
          _esc(_be.emoji || _be.icon || '🎖️') + ' ' +
          _esc(_be.name || _be.title || 'Badge') +
          '</span><span class="jfd-val">✓</span></div>';
      }
      // The honest half: a dated record that earned nothing says so, and the
      // overall count stays available as context rather than as a trophy list.
      if (_ach.dated && !_achTrip.length) {
        _achBody += '<div class="jfd-row"><span class="jfd-lbl">' +
          _esc(_jfT('widget.journal.ach.none', 'No badge was earned on this trip.')) +
          '</span><span class="jfd-val"></span></div>';
      }
      _achBody += '<div class="jfd-row"><span class="jfd-lbl">🎖️ ' +
        _esc(_jfT('widget.journal.ach.unlocked', 'unlocked overall')) +
        '</span><span class="jfd-val">' + _ach.earned + ' / ' + _ach.total + '</span></div>';
      var _achChip = _achTrip.length
        ? _achTrip.length + ' ' + _jfT('widget.journal.ach.onTrip', 'on this trip')
        : '';
      html += _collapsibleCard('achievements', '🎖️ ' + _jfT('widget.journal.ach.title', 'Achievements'), _achChip, _achBody);
    }
  }

  // Celestial Outlook (celestial plugin): events stored for the trip's
  // range (sun/moon/meteor events snapshot). Only rendered when the archive
  // actually carries them — never fabricated.
  if (_briefPluginOn('celestial')) {
    var _celEvents = mp.celestialEvents || trip.celestialEvents || mp.astroEvents || trip.astroEvents || null;
    if (Array.isArray(_celEvents) && _celEvents.length) {
      var _celBody = '';
      for (var _ci = 0; _ci < _celEvents.length; _ci++) {
        var _ce = _celEvents[_ci] || {};
        var _cn = _ce.name || _ce.title || '';
        if (!_cn) continue;
        _celBody += '<div class="jfd-row"><span class="jfd-lbl">' + _esc(_ce.icon || '🔭') + ' ' + _esc(_cn) + '</span><span class="jfd-val">' + _esc(_ce.date || _ce.when || _ce.time || '') + '</span></div>';
      }
      html += _collapsibleCard('celestial', '🔭 Celestial Outlook', _celEvents.length + ' events', _celBody);
    }
  }

  return html;
}

function _jfBuildGearTab(trip, mp) {
  mp = mp || {};
  // Every name in this card is compared through the pack's OWN normalizer, called
  // through one guarded resolver: an ARCHIVE row needs the same key the live rows
  // use (the used-state and the checklist are both keyed that way), and a host
  // without the seam must lose the comparison, not the whole card.
  function _normName(name) {
    try { return _gpNormGearName(name) || ''; } catch (_) { return ''; }
  }
  var list = mp.totalList || trip.totalList || null;
  var fromArchive = Array.isArray(list) && list.length > 0;
  // THE FINISH SNAPSHOT FIRST (user report: "here the gear pack shows empty. we
  // are not able to display it correctly when we finish the trip"). `totalList`
  // is a field of the mission PAYLOAD and is absent from most entries, so this
  // tab fell through to the LIVE checklist — which the finish teardown has
  // already emptied, leaving "No gear list recorded" over a pack the user had
  // filled in. `trip.review` is the record the finish path writes onto the entry
  // itself (atBuildTripReviewSnapshot): every packed row with its category, its
  // resolved weight, and whether it was ever used. That is this trip's pack, so
  // it wins over every live read.
  var recordRows = (trip && trip.review && Array.isArray(trip.review.gear)) ? trip.review.gear : null;
  if (recordRows && recordRows.length) {
    var recList = [];
    for (var _ri = 0; _ri < recordRows.length; _ri++) {
      var _rr = recordRows[_ri] || {};
      if (!_rr.name) continue;
      // The row keeps the record's OWN facts: `used`/`worn` are what the trip
      // says (never today's used-state map), and `g` is the weight the pack
      // resolved at finish — already worn/consumable aware. The finish snapshot
      // writes `unused` (the dead-weight flag), so that is read first; `used` is
      // accepted too, so either shape of record answers the same question.
      recList.push({
        name: _rr.name,
        category: _rr.cat,
        weight: _rr.g,
        // The record's ROLE, not a worn boolean standing in for it: the pack has
        // three states and folding them into two printed every consumable as
        // "Carried" (user report: "it marks all as carried. which is not true.
        // we have worn and consumables too").
        _recRole: (_rr.role === 'worn' || _rr.role === 'consumable')
          ? _rr.role : (_rr.worn ? 'worn' : 'carry'),
        _recUsed: _rr.unused === true ? false : (_rr.used !== false),
        _recWorn: !!_rr.worn || _rr.role === 'worn',
        // The item's OWN glyph, recorded at finish, so a meal reads 🥣 rather
        // than the 🍳 its category uses (user report: "make sure the emojis are
        // correct for the meals").
        icon: _rr.ico || '',
        _fromRecord: true
      });
    }
    if (recList.length) {
      list = recList;
      fromArchive = true;
    }
  }
  if (!fromArchive) {
    // THE ARCHIVE IS NOT THE ONLY RECORD OF WHAT WAS PACKED, and it is not the
    // record this card should be reading either: `totalList` is a field of the
    // mission PAYLOAD, and a trip whose record does not carry one printed "No
    // gear list recorded for this trip" over a checklist the user had filled in
    // (user: "this is not showing what we really pakced in the gear checklist").
    //
    // THE CHECKLIST IS THE ROW SET, not the intersection of it with the pack's
    // item list. The previous read walked that list — the current plan ∪ the
    // owned closet — and kept the rows whose name was ALSO ticked, so a checklist
    // the item list did not resolve produced zero rows and the card reported "no
    // gear list recorded" a second time, this time with the data in front of it
    // (user: "it always shows this even if I did packed some items"). Every
    // ticked name is now a row; the item list only ENRICHES it with the real
    // category and weight, and a name it cannot resolve keeps its own spelling
    // with the pack's own weight estimate.
    //
    // Ghost rows are merged first, because a recommendation the user packed
    // straight from the pack has no closet twin: unmerged it arrives with no
    // category and a placeholder weight, which is the blank the pack's own list
    // already fixed by merging them.
    //
    // LABELLED as the live checklist, because this tab also serves FINISHED
    // trips: a historical trip's pack is whatever its record says, and silently
    // substituting today's checklist for a past trip would be a worse lie than
    // an empty card.
    try {
      var _livePacked = _gpGetPackedState() || {};
      var _liveKeys = _gpPackedKeySet(_livePacked);
      var _universe = _gpGetGearItems() || [];
      try { _gpMergeGhostRows(_universe); } catch (_) { /* no ghost store → the plain list */ }
      var _byKey = {};
      for (var _ui0 = 0; _ui0 < _universe.length; _ui0++) {
        var _u0 = _universe[_ui0] || {};
        var _uk0 = _normName(_u0.name || _u0.item || '');
        if (_uk0 && !Object.prototype.hasOwnProperty.call(_byKey, _uk0)) _byKey[_uk0] = _u0;
      }
      var _rows = [];
      var _seenRow = {};
      for (var _pk in _livePacked) {
        if (!Object.prototype.hasOwnProperty.call(_livePacked, _pk)) continue;
        // The pack's OWN normalized index decides membership (`_packedKeySet` is
        // the seam that owns that comparison); the raw key is kept only as the
        // row's own spelling for a name the item list cannot resolve.
        var _pkn = _normName(_pk);
        if (!_pkn || _liveKeys[_pkn] !== true || _seenRow[_pkn]) continue;
        _seenRow[_pkn] = true;
        var _match = Object.prototype.hasOwnProperty.call(_byKey, _pkn) ? _byKey[_pkn] : null;
        var _rowName = (_match && (_match.name || _match.item)) || _pk;
        var _rowItem = _match || { name: _rowName };
        _rows.push({
          name: _rowName,
          item: _rowItem,
          weight: _gpGearRowWeight(_rowItem),
          category: (_match && _match.category) || '',
          subcategory: (_match && _match.subcategory) || ''
        });
      }
      if (_rows.length) list = _rows;
    } catch (_) { /* no pack state (historic trip, pre-boot) → the honest empty card */ }
  }
  if (!Array.isArray(list) || !list.length) {
    return '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">'
      + _esc(_jfT('widget.journal.gear.title', '🎒 Gear Packed')) + '</span></div>'
      + '<div class="jfd-empty">' + _esc(_jfT('widget.journal.gear.empty', 'No gear list recorded for this trip.')) + '</div></div>';
  }
  var checklist = mp.checklist || trip.checklist || null;
  // DEAD WEIGHT — what this trip carried and never used. Read from the used-state
  // the pack's own toggle writes, NORMALIZED exactly as the pack's own Dead
  // Weight tab reads it: the state is keyed by the normalized name, so
  // `used['Down Parka']` is a miss and a flagged item reads as used. That raw read
  // is the class of bug `audit:gear-storage-ownership` exists to prevent, and it
  // is why the first version of this line found no dead weight at all. It is
  // collected in the SAME pass that groups the rows, so the summary line and the
  // per-row marks below cannot disagree.
  var deadKeys = {};
  try {
    var _usedRaw = _gpGetUsedState() || {};
    for (var _uk in _usedRaw) {
      if (!Object.prototype.hasOwnProperty.call(_usedRaw, _uk)) continue;
      var _unk = _normName(_uk);
      if (_unk && _usedRaw[_uk] === false) deadKeys[_unk] = true;
    }
  } catch (_) { /* no used-state (historic trip) → the pack states only what it carried */ }
  /* ONE ROW MODEL, built from the pack's OWN vocabulary — the same seams the
     checklist paints its rows with. This tab used to re-derive all of it, and
     every part it re-derived was wrong in a way the user could see:
       • the category came from whatever spelling the record carried, and the
         groups were emitted as `Object.keys()` of a first-seen map, so the
         order was INSERTION order — Cook & Hydration, Other, Backpack, … —
         while the checklist runs Backpack → Clothing → Cook & Hydration →
         Essentials → Other;
       • no glyph on a row and no glyph on a header, though the checklist has
         both;
       • no role, although every row in the pack IS carried, worn or
         consumable;
       • and one weight total that added worn gear into the bag.
     `_catRank` is the taxonomy index (the checklist's own header order) and
     `_checklistSubRank` the checklist's subcategory sequence, so this list is
     the checklist's sequence, not a second opinion about it. */
  function _gearRowRole(name, item) {
    try {
      if (typeof _gpCountsAs === 'function') {
        var r = _gpCountsAs(name, item);
        if (r === 'worn' || r === 'consumable') return r;
      }
    } catch (_) { /* no worn state yet (bare harness / early boot) → carry */ }
    return 'carry';
  }
  function _gearRowRoleLabel(role) {
    if (role === 'worn') return _jfT('widget.journal.gear.roleWorn', 'Worn');
    if (role === 'consumable') return _jfT('widget.journal.gear.roleConsumable', 'Consumable');
    return _jfT('widget.journal.gear.roleCarry', 'Carried');
  }
  function _gearRowCatKey(item) {
    try {
      if (typeof _gpCatOfItem === 'function' && typeof _gpCatKey === 'function') {
        var k = _gpCatKey(_gpCatOfItem(item));
        if (k) return k;
      }
    } catch (_) { /* fall through to the row's own spelling */ }
    return String((item && item.category) || '').trim() || 'Other';
  }
  function _gearRowCatLabel(key) {
    try { if (typeof _gpCatLabel === 'function') return _gpCatLabel(key) || key; } catch (_) { /* keep the key */ }
    return key;
  }
  function _gearRowCatIcon(key) {
    try { if (typeof _gpCatIcon === 'function') return _gpCatIcon(key) || '📦'; } catch (_) { /* keep the neutral box */ }
    return '📦';
  }
  function _gearRowCatRank(key) {
    try {
      if (typeof _gpCatRank === 'function') {
        var rk = _gpCatRank(key);
        if (typeof rk === 'number' && isFinite(rk)) return rk;
      }
    } catch (_) { /* ranked last, in its own relative order */ }
    return 999;
  }
  function _gearRowSubRank(item) {
    try { if (typeof _gpChecklistSubRank === 'function') return _gpChecklistSubRank(item) || 0; } catch (_) { /* flat */ }
    return 0;
  }
  // The row's glyph, through the ONE visual seam (a real photo wins; otherwise
  // the item's own emoji, then its category's). It returns ESCAPED markup — an
  // `<img>` for a photo, plain text for a glyph — so it is emitted as-is.
  function _gearRowVisual(item, catKey) {
    try {
      if (typeof _gpItemVisual === 'function') {
        var v = _gpItemVisual(item, catKey, { cls: 'jfd-gear-emoji', icon: '' });
        if (typeof v === 'string' && v) return v;
      }
    } catch (_) { /* fall back to the category glyph below */ }
    return _esc(_gearRowCatIcon(catKey));
  }
  var rows = [];
  var deadNames = [];
  var deadG = 0;
  var usedKeys = {};
  try {
    var _usedAll = _gpGetUsedState() || {};
    for (var _uu in _usedAll) {
      if (!Object.prototype.hasOwnProperty.call(_usedAll, _uu)) continue;
      var _uuk = _normName(_uu);
      if (_uuk && _usedAll[_uu] === true) usedKeys[_uuk] = true;
    }
  } catch (_) { /* no used-state → no row claims a use */ }
  for (var i = 0; i < list.length; i++) {
    var it = list[i] || {};
    var nm = it._name || it.name || ('Item ' + (i + 1));
    var wt = _formatNumber(it.weight);
    var dk = _normName(nm);
    // A record row answers for itself; a live row reads the live used-state.
    var isDead = it._fromRecord ? (it._recUsed === false) : !!(dk && deadKeys[dk]);
    if (isDead) {
      deadNames.push(nm);
      var dwt = wt != null ? wt : _formatNumber(_gpGearRowWeight(it));
      if (dwt != null) deadG += dwt;
    }
    var catKey = _gearRowCatKey(it);
    rows.push({
      name: nm,
      wt: wt,
      dead: isDead,
      used: it._fromRecord ? (it._recUsed === true) : !!(dk && usedKeys[dk]),
      // A record written BEFORE roles existed only has the worn flag, which
      // is false for every row that was never classified — and printing a
      // finished truck as all-carried is the report this fixes. With no role in
      // the record, the pack's own heuristic answers from the row's name and
      // category (the same rule the live list uses), so an old trip still reads
      // its garments as worn and its food as consumable.
      role: it._fromRecord
        ? (it._recRole || (it._recWorn ? 'worn' : _gearRowRole(nm, it)))
        : _gearRowRole(nm, it),
      catKey: catKey,
      rank: _gearRowCatRank(catKey),
      subRank: _gearRowSubRank(it),
      visual: _gearRowVisual(it, catKey)
    });
  }
  // Category rank, then the checklist's subcategory sequence, then the name —
  // a total order, so two rows of the same subcategory never swap between
  // renders (Array#sort is stable, but the name tiebreak means the list does
  // not depend on the input order either).
  rows.sort(function (a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.subRank !== b.subRank) return a.subRank - b.subRank;
    return String(a.name).localeCompare(String(b.name));
  });
  /* WEIGHT, SPLIT BY ROLE. A worn item is ON you, not in the bag; adding it to
     the pack's weight overstated every trip that carries a jacket (user report:
     "check the weight. as the worn category shouldn't count"). Consumables DO
     count — food and water are carried. */
  var carriedWt = 0;
  var wornWt = 0;
  for (var w = 0; w < rows.length; w++) {
    if (rows[w].wt == null) continue;
    if (rows[w].role === 'worn') wornWt += rows[w].wt;
    else carriedWt += rows[w].wt;
  }
  var cats = [];
  var byCat = {};
  for (var r = 0; r < rows.length; r++) {
    var ck = rows[r].catKey;
    if (!byCat[ck]) {
      byCat[ck] = { key: ck, label: _gearRowCatLabel(ck), icon: _gearRowCatIcon(ck), items: [] };
      cats.push(ck);
    }
    byCat[ck].items.push(rows[r]);
  }
  var countTxt = _jfTF(
    rows.length === 1 ? 'widget.journal.gear.countOne' : 'widget.journal.gear.count',
    rows.length === 1 ? '{n} item' : '{n} items', { n: rows.length });
  // The chip states the two weights separately, and only the ones it has: a
  // pack with nothing worn reads exactly as before, and a pack that is all
  // worn says "0 packed" by omission rather than by a lie.
  var wtTxt = '';
  if (carriedWt > 0) {
    wtTxt += ' · ' + _jfTF('widget.journal.gear.carriedWt', '{wt} packed', { wt: Math.round(carriedWt) + ' g' });
  }
  if (wornWt > 0) {
    wtTxt += ' · ' + _jfTF('widget.journal.gear.wornWt', '{wt} worn', { wt: Math.round(wornWt) + ' g' });
  }
  // PLAN vs CARRIED, IN KILOGRAMS (user request: "we should have the gear data
  // in kg — that is the planned one"). The record captures the pack's planned
  // weight at finish (`review.packKg`); the rows above already sum what the trip
  // actually carried, split into the bag and the body. The plan half is shown
  // only when the record knows it — an older record has no such fact, and a
  // made-up denominator would be worse than no line at all.
  var planKg = Number(trip && trip.review && trip.review.packKg) || 0;
  var carriedKg = Math.round(carriedWt) / 1000;
  var wornKg = Math.round(wornWt) / 1000;
  var kgLine = '';
  if (carriedKg > 0 || wornKg > 0) {
    var actualKg = Math.round((carriedWt + wornWt) / 1000 * 100) / 100;
    if (planKg > 0) {
      var dKg = Math.round((actualKg - planKg) * 100) / 100;
      var dTxt = (dKg > 0 ? '+' : (dKg < 0 ? '\u2212' : '')) + Math.abs(dKg).toFixed(2) + ' kg';
      kgLine = '<div class="jfd-gear-kg">'
        + '<span class="jfd-gear-kg-ico" aria-hidden="true">\u2696\uFE0F</span>'
        + '<span class="jfd-gear-kg-txt">' + _esc(_jfTF('widget.journal.gear.kgPlan',
          'Plan {plan} kg \u00b7 carried {carried} kg',
          { plan: planKg.toFixed(2), carried: actualKg.toFixed(2) })) + '</span>'
        + '<span class="jfd-gear-kg-delta' + (dKg > 0 ? ' is-over' : (dKg < 0 ? ' is-under' : '')) + '">'
        + _esc(dTxt) + '</span>'
        + '</div>';
    } else {
      kgLine = '<div class="jfd-gear-kg">'
        + '<span class="jfd-gear-kg-ico" aria-hidden="true">\u2696\uFE0F</span>'
        + '<span class="jfd-gear-kg-txt">' + _esc(_jfTF('widget.journal.gear.kgCarried',
          'Carried {carried} kg', { carried: actualKg.toFixed(2) })) + '</span>'
        + '</div>';
    }
  }
  var html = '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">'
    + _esc(_jfT('widget.journal.gear.title', '🎒 Gear Packed')) + '</span>'
    + '<span class="jfd-chip">' + _esc(countTxt + wtTxt) + '</span></div>' + kgLine;
  // The line is shown ONLY when the state has something to say: an untouched
  // audit is not a fact, it is an absence of one. Every counted item is also
  // marked in the list below, so the user sees WHICH row is dead rather than a
  // number they have to reconcile themselves (user: "we need to include any dead
  // weight unused elements in that section").
  if (deadNames.length) {
    html += '<div class="jfd-gear-dw">'
      + '<span class="jfd-gear-dw-ico" aria-hidden="true">⚖️</span>'
      + '<span class="jfd-gear-dw-txt">' + _esc(_jfTF('widget.gearpack.modal.deadweight.total', 'Dead weight: {wt}', { wt: deadG > 0 ? Math.round(deadG) + ' g' : '—' })) + '</span>'
      + '<span class="jfd-gear-dw-names">' + _esc(deadNames.join(', ')) + '</span>'
      + '</div>';
  }
  if (!fromArchive) {
    // Say where these rows came from. This tab serves finished trips too, and a
    // live checklist must never read as a past trip's record.
    html += '<div class="jfd-gear-src">' + _esc(_jfT('widget.journal.gear.source', 'From the current gear checklist.')) + '</div>';
  }
  for (var c = 0; c < cats.length; c++) {
    var grp = byCat[cats[c]];
    var items = grp.items;
    // The header states the category's own glyph, through the taxonomy seam —
    // the same 🎒/🧥/🍳/🧭/📦 the checklist's group headers draw.
    html += '<div class="jfd-gear-cat" data-cat="' + _esc(grp.key) + '">'
      + '<div class="jfd-gear-cat-head"><span class="jfd-gear-cat-lbl">'
      + '<span class="jfd-gear-cat-ico" aria-hidden="true">' + grp.icon + '</span>'
      + _esc(grp.label) + '</span><span>' + items.length + '</span></div>';
    for (var j = 0; j < items.length; j++) {
      var row = items[j];
      var packed = !checklist || checklist[row.name] !== false;
      // A dead-weight row is MARKED in the list as well as counted above. The
      // glyph is decorative and the word beside it is the label, so the state is
      // never carried by colour alone.
      //
      // The ROLE pill is the pack's own three states, named in words (never by
      // colour alone): carried in the bag, worn on the body, or consumed on the
      // way. `title` states the used/never-used fact as TEXT, which is the only
      // place this tab records a use — the mark in the list stays the dead
      // weight's, so one row never wears two state tags.
      var roleCls = row.role === 'worn' ? '--worn' : (row.role === 'consumable' ? '--cons' : '--carry');
      var roleIco = row.role === 'worn' ? '👕' : (row.role === 'consumable' ? '🍵' : '🎒');
      var roleWord = _gearRowRoleLabel(row.role);
      var useNote = row.dead
        ? _jfT('widget.journal.gear.unusedNote', 'Never used — dead weight')
        : (row.used ? _jfT('widget.journal.gear.usedNote', 'Used on this trip') : '');
      html += '<div class="jfd-gear-row' + (row.dead ? ' jfd-gear-row--dw' : '') + '" data-role="' + row.role + '">'
        + '<span class="' + (packed ? 'jfd-gear-check' : 'jfd-gear-uncheck') + '">' + (packed ? '✓' : '⚠️') + '</span>'
        + (row.visual ? '<span class="jfd-gear-visual" aria-hidden="true">' + row.visual + '</span>' : '')
        + '<span class="jfd-gear-name">' + _esc(row.name) + '</span>'
        + '<span class="jfd-gear-role jfd-gear-role' + roleCls + '"' + (useNote ? ' title="' + _esc(useNote) + '"' : '') + '>'
        + '<span class="jfd-gear-role-ico" aria-hidden="true">' + roleIco + '</span>' + _esc(roleWord) + '</span>'
        + (row.wt != null ? '<span class="jfd-gear-wt">' + row.wt + ' g</span>' : '')
        + (row.dead
          ? '<span class="jfd-gear-dw-tag"><span aria-hidden="true">⚖️</span> ' + _esc(_jfT('widget.tripStats.deadWeight', 'Dead weight')) + '</span>'
          : '')
        + '</div>';
    }
    html += '</div>';
  }
  html += '</div>';
  return html;
}

// ── Hydration & Nutrition tab (user request) ─────────────────────────────
// Read-only summary of the trip day's hydration & nutrition totals, drawn
// from the per-day journal state (water, electrolytes, calories, protein,
// food weight, notes). Mirrors the Briefing tab's collapsible HNP section
// but as its own dedicated tab so the numbers can't be missed.
function _jfBuildHNPTab(trip, mp, dayData, activeDayKey) {
  mp = mp || {};
  dayData = dayData || {};
  var waterNum = _formatNumber(dayData.waterConsumed);
  var electroNum = _formatNumber(dayData.electrolytes);
  var calNum = _formatNumber(dayData.nutritionCalories);
  var protNum = _formatNumber(dayData.nutritionProtein);
  var foodNum = _formatNumber(dayData.nutritionFoodKg);
  var notes = dayData.hydrationNotes || '';
  var hasData = (waterNum != null || electroNum != null || calNum != null || protNum != null || foodNum != null || notes !== '');
  // The PLAN's own numbers, through the seam the PDF page already uses: an
  // archived day with nothing logged used to hide this whole tab even though
  // the trip has a water/food requirement.
  var _hnpPayload = null;
  try { _hnpPayload = _jfHydrationPayload(trip); } catch (_) { _hnpPayload = null; }
  var _hnpScen = (_hnpPayload && _hnpPayload.scenario) ? _hnpPayload.scenario : null;
  var _hnpMeals = (_hnpPayload && _hnpPayload.meals) || [];
  if (waterNum == null && _hnpScen) waterNum = _formatNumber(_hnpScen.totalWater);
  if (electroNum == null && _hnpScen) electroNum = _formatNumber(_hnpScen.electrolytes);
  if (calNum == null && _hnpScen) calNum = _formatNumber(_hnpScen.totalCalories);
  if (foodNum == null && _hnpScen) foodNum = _formatNumber(_hnpScen.foodKg);
  hasData = (waterNum != null || electroNum != null || calNum != null || protNum != null || foodNum != null || notes !== '');

  // ── Meals (consumption status from the HNP store) ─────────────────────
  // Reads the same selection the planner/w panel writes, then checks each
  // picked meal's consumed flag for this day via window.hnpConsumptionStore.
  var hnpDateIso = (function () {
    var s = String(activeDayKey || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var n = parseInt(s.replace(/[^0-9]/g, ''), 10);
    if (isNaN(n)) return '';
    var start = (mp && mp.startDate) ? String(mp.startDate).slice(0, 10) : '';
    if (!start) return '';
    var d = new Date(start);
    if (isNaN(d.getTime())) return '';
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })();

  // ── THE FINISH RECORD FIRST (user report: "when I open the hydration and
  // nutrition everything seems reset — I cannot review the trip's data").
  // Both stores below are keyed by the CURRENT planner trip. A finished trip
  // has already been torn down (the next trip owns the bucket), so reading them
  // here answered with the next trip's empty plan — the data looked reset when
  // it was simply no longer in the bucket this surface was asking. The record
  // the finish path writes onto the entry (`trip.review.hnp`) is THIS trip's
  // plan and log, so it wins, exactly as `trip.review.gear` does for the pack.
  var _recHnp = (trip && trip.review && trip.review.hnp && typeof trip.review.hnp === 'object')
    ? trip.review.hnp : null;
  var _recMeals = (_recHnp && Array.isArray(_recHnp.meals)) ? _recHnp.meals : [];
  var _recDays = (_recHnp && Array.isArray(_recHnp.days)) ? _recHnp.days : [];
  var fromRecord = !!(_recMeals.length || _recDays.length);
  // What the record says was logged on the day this tab is showing. A record
  // whose dates this surface cannot resolve gets the whole trip's log instead of
  // nothing — for a finished trip that is the true answer, and an empty card
  // would be the same lie the live read was telling.
  var _recDayItems = [];
  if (fromRecord) {
    for (var _rd = 0; _rd < _recDays.length; _rd++) {
      var _rdRow = _recDays[_rd] || {};
      if (String(_rdRow.date || '') !== String(hnpDateIso || '')) continue;
      _recDayItems = Array.isArray(_rdRow.items) ? _rdRow.items.slice() : [];
      break;
    }
    if (!_recDayItems.length) {
      for (var _rd2 = 0; _rd2 < _recDays.length; _rd2++) {
        var _it2 = (_recDays[_rd2] || {}).items;
        if (Array.isArray(_it2)) _recDayItems = _recDayItems.concat(_it2);
      }
    }
  }

  var mealRows = '';
  var mealStore = (typeof window !== 'undefined' && window.MealLibrary) ? window.MealLibrary : null;
  var consumeStore = (typeof window !== 'undefined' && window.hnpConsumptionStore) ? window.hnpConsumptionStore : null;
  if (fromRecord && _recMeals.length) {
    // The record's own picks. "Consumed" is answered from the record's log by
    // name (that is how the store keys it too), so a meal the trip never logged
    // reads as not consumed — not as unknown, and never as today's state.
    var _recItems = '';
    var _recDone = 0;
    for (var _rm = 0; _rm < _recMeals.length; _rm++) {
      var _rMeal = _recMeals[_rm] || {};
      var _rName = String(_rMeal.name || '');
      if (!_rName) continue;
      var _rAte = _recDayItems.indexOf(_rName) !== -1;
      if (_rAte) _recDone++;
      _recItems += '<div class="jfd-row"><span class="jfd-lbl">' + _esc(_rMeal.icon || '\uD83C\uDF7D\uFE0F') + ' ' + _esc(_rName) +
        (Number(_rMeal.servings) > 1 ? ' <span class="jfd-chip">× ' + _esc(String(Number(_rMeal.servings))) + '</span>' : '') +
        '</span><span class="jfd-val">' + _esc(_rAte
          ? _jfT('widget.journal.hnp.mealConsumed', 'Consumed')
          : _jfT('widget.journal.hnp.mealNotConsumed', 'Not consumed')) + '</span></div>';
    }
    if (_recItems) {
      mealRows = '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🍽️ ' +
        _esc(_jfT('widget.journal.hnp.meals', 'Meals')) + '</span><span class="jfd-chip">' +
        _recDone + ' / ' + _recMeals.length + '</span></div>' + _recItems + '</div>';
    }
  }
  if (!fromRecord && mealStore && typeof mealStore.getSelection === 'function' && typeof mealStore.listLibrary === 'function' && consumeStore) {
    var tripKey = '';
    try { tripKey = mealStore.surfaceTripKey ? mealStore.surfaceTripKey(mp || trip || {}) : ''; } catch (_) { tripKey = ''; }
    if (!tripKey) {
      var t = trip || mp || {};
      var id = t._id || t.id || t.tripId || t.routeId || '';
      if (id) tripKey = 'id:' + String(id);
      else {
        var parts = [String(t.origin || ''), String(t.destination || ''), String(t.startDate || mp.startDate || '')].join('|');
        tripKey = (parts === '||') ? '' : 'fp:' + parts;
      }
    }
    var chosen = tripKey ? mealStore.getSelection(tripKey) : {};
    var lib = mealStore.listLibrary() || [];
    var libById = {};
    for (var li = 0; li < lib.length; li++) {
      var m = lib[li];
      if (m && m.id) libById[String(m.id)] = m;
    }
    var state = consumeStore.getConsumption(hnpDateIso) || {};
    var ids = Object.keys(chosen).filter(function (id) { return Number(chosen[id]) > 0; });
    if (ids.length) {
      var mealConsumed = 0;
      var mealItems = '';
      for (var mi = 0; mi < ids.length; mi++) {
        var entry = libById[String(ids[mi])];
        if (!entry) continue;
        var name = String((typeof entry.en === 'object' && entry.en.name) ? entry.en.name : (entry.name || 'Untitled meal'));
        var consumed = state[name] === true;
        if (consumed) mealConsumed++;
        var stateKey = consumed ? 'widget.journal.hnp.mealConsumed' : 'widget.journal.hnp.mealNotConsumed';
        mealItems += '<div class="jfd-row"><span class="jfd-lbl">' + _esc(entry.icon || '🍽️') + ' ' + _esc(name) + '</span><span class="jfd-val">' + _esc(_jfT(stateKey, consumed ? 'Consumed' : 'Not consumed')) + '</span></div>';
      }
      if (mealItems) {
        var mealLabel = _jfT('widget.journal.hnp.meals', 'Meals');
        var mealSub = mealConsumed + ' / ' + ids.length;
        mealRows = '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🍽️ ' + _esc(mealLabel) + '</span><span class="jfd-chip">' + _esc(mealSub) + '</span></div>' + mealItems + '</div>';
      }
    }
  }

  // ── Meal fallback: the PAYLOAD's picks ──────────────────────────────
  // The store read above needs a key that resolves for THIS surface; an
  // archived trip or a summary mounted outside the planner can answer empty
  // while the trip still has a plan (user report: "meals seem to be missing").
  // The payload reads through the store's own `surfaceTripKey` rule, so it is
  // the same bucket when the bucket exists and a real answer when it does not.
  // NOT for a recorded trip: the payload reads the live bucket, which is exactly
  // the bucket that made this tab look reset.
  if (!mealRows && !fromRecord && _hnpMeals.length) {
    var _pState = {};
    try {
      var _pConsume = (typeof window !== 'undefined' && window.hnpConsumptionStore) ? window.hnpConsumptionStore : null;
      _pState = (_pConsume && hnpDateIso) ? (_pConsume.getConsumption(hnpDateIso) || {}) : {};
    } catch (_) { _pState = {}; }
    var _pItems = '';
    var _pDone = 0;
    for (var _pi = 0; _pi < _hnpMeals.length; _pi++) {
      var _pm = _hnpMeals[_pi];
      var _pAte = _pState[_pm.name] === true;
      if (_pAte) _pDone++;
      _pItems += '<div class="jfd-row"><span class="jfd-lbl">' + _esc(_pm.icon || '🍽️') + ' ' + _esc(_pm.name) +
        (_pm.servings > 1 ? ' <span class="jfd-chip">× ' + _esc(String(_pm.servings)) + '</span>' : '') +
        '</span><span class="jfd-val">' + _esc(_pAte
          ? _jfT('widget.journal.hnp.mealConsumed', 'Consumed')
          : _jfT('widget.journal.hnp.mealNotConsumed', 'Not consumed')) + '</span></div>';
    }
    mealRows = '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🍽️ ' +
      _esc(_jfT('widget.journal.hnp.meals', 'Meals')) + '</span><span class="jfd-chip">' +
      _pDone + ' / ' + _hnpMeals.length + '</span></div>' + _pItems + '</div>';
  }

  // ── Shopping list (user request: "we need the shopping list … section") ─
  // Derived from the picks' own ingredient lines, minus the shelf, so this tab
  // and the planner's list answer with one rule. Only what is STILL TO BUY is
  // listed: a summary is not a shopping trip.
  var _shopHtml = '';
  try {
    var _shopList = [];
    var _seenShop = {};
    var _pantry = {};
    var _MA = (typeof window !== 'undefined') ? window.MealLibrary : null;
    if (_MA && typeof _MA.getPantry === 'function' && typeof _MA.surfaceTripKey === 'function') {
      var _pKey = '';
      try { _pKey = _MA.surfaceTripKey(trip || {}); } catch (_) { _pKey = ''; }
      if (_pKey) _pantry = _MA.getPantry(_pKey) || {};
    }
    for (var _si = 0; _si < _hnpMeals.length; _si++) {
      var _ings = _hnpMeals[_si].ingredients || [];
      for (var _ii = 0; _ii < _ings.length; _ii++) {
        var _line = String(_ings[_ii] || '').trim();
        if (!_line) continue;
        var _norm = _line.toLowerCase();
        try {
          if (_MA && typeof _MA.normalizeItemKey === 'function') _norm = _MA.normalizeItemKey(_line);
        } catch (_) { _norm = _line.toLowerCase(); }
        if (_pantry[_norm] || _seenShop[_norm]) continue;
        _seenShop[_norm] = true;
        _shopList.push(_line);
      }
    }
    // NOT for a finished trip: nobody is going shopping for it, and its picks
    // are the record's, which carry no ingredient lines to derive one from.
    if (_shopList.length && !fromRecord) {
      var _shopItems = '';
      for (var _sq = 0; _sq < _shopList.length && _sq < 8; _sq++) {
        _shopItems += '<div class="jfd-row"><span class="jfd-lbl">🛒 ' + _esc(_shopList[_sq]) + '</span></div>';
      }
      _shopHtml = '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🛒 ' +
        _esc(_jfT('widget.journal.hnp.shopping', 'Shopping list')) + '</span><span class="jfd-chip">' +
        _shopList.length + ' ' + _esc(_jfT('widget.journal.hnp.toBuy', 'to buy')) + '</span></div>' +
        _shopItems + '</div>';
    }
  } catch (_) { _shopHtml = ''; }

  // ── Consumption log (user request: "the logs (consumption) section") ────
  // What the day actually LOGGED, plus how many days of the trip carry a log.
  var _consumeHtml = '';
  try {
    var _C = (typeof window !== 'undefined') ? window.hnpConsumptionStore : null;
    if (fromRecord) {
      // THE RECORD'S LOG, not the store's: a finished trip's day log is in the
      // entry, so the card can never show today's (empty) consumption over a
      // trip that logged meals.
      var _rRows = '';
      for (var _rn = 0; _rn < _recDayItems.length && _rn < 10; _rn++) {
        var _rname = String(_recDayItems[_rn]);
        var _rico = /water/i.test(_rname) ? '💧' : (/tab|electro/i.test(_rname) ? '🧂' : '🍽️');
        _rRows += '<div class="jfd-row"><span class="jfd-lbl">' + _rico + ' ' + _esc(_rname) +
          '</span><span class="jfd-val">✓</span></div>';
      }
      if (_recDayItems.length || _recDays.length) {
        _consumeHtml = '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">✅ ' +
          _esc(_jfT('widget.journal.hnp.consumption', 'Consumption')) + '</span><span class="jfd-chip">' +
          _recDayItems.length + ' ' + _esc(_jfT('widget.journal.hnp.loggedToday', 'logged today')) +
          '</span></div>' + (_rRows ||
          '<div class="jfd-empty">' + _esc(_jfT('widget.journal.hnp.nothingLogged', 'Nothing logged for this day.')) + '</div>') +
          '<div class="jfd-row"><span class="jfd-lbl">📅 ' + _esc(_jfT('widget.journal.hnp.daysLogged', 'Days logged')) +
          '</span><span class="jfd-val">' + _recDays.length + '</span></div></div>';
      }
    } else if (_C) {
      var _dayState = hnpDateIso ? (_C.getConsumption(hnpDateIso) || {}) : {};
      var _consumedNames = [];
      for (var _ck in _dayState) {
        if (!Object.prototype.hasOwnProperty.call(_dayState, _ck)) continue;
        if (_dayState[_ck] === true) _consumedNames.push(_ck);
      }
      var _allState = (typeof _C.getConsumptionState === 'function') ? (_C.getConsumptionState() || {}) : {};
      var _loggedDays = 0;
      for (var _dk in _allState) {
        if (!Object.prototype.hasOwnProperty.call(_allState, _dk)) continue;
        var _ds = _allState[_dk] || {};
        for (var _dk2 in _ds) {
          if (_ds[_dk2] === true) { _loggedDays++; break; }
        }
      }
      if (_consumedNames.length || _loggedDays) {
        var _cRows = '';
        for (var _cn = 0; _cn < _consumedNames.length && _cn < 10; _cn++) {
          var _cname = _consumedNames[_cn];
          var _cico = /water/i.test(_cname) ? '💧' : (/tab|electro/i.test(_cname) ? '🧂' : '🍽️');
          _cRows += '<div class="jfd-row"><span class="jfd-lbl">' + _cico + ' ' + _esc(_cname) +
            '</span><span class="jfd-val">✓</span></div>';
        }
        _consumeHtml = '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">✅ ' +
          _esc(_jfT('widget.journal.hnp.consumption', 'Consumption')) + '</span><span class="jfd-chip">' +
          _consumedNames.length + ' ' + _esc(_jfT('widget.journal.hnp.loggedToday', 'logged today')) +
          '</span></div>' + (_cRows ||
          '<div class="jfd-empty">' + _esc(_jfT('widget.journal.hnp.nothingLogged', 'Nothing logged for this day.')) + '</div>') +
          '<div class="jfd-row"><span class="jfd-lbl">📅 ' + _esc(_jfT('widget.journal.hnp.daysLogged', 'Days logged')) +
          '</span><span class="jfd-val">' + _loggedDays + '</span></div></div>';
      }
    }
  } catch (_) { _consumeHtml = ''; }

  if (!hasData && !mealRows && !_shopHtml && !_consumeHtml) {
    return '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">' + _esc(_jfT('widget.journal.hnp.title', 'Hydration & Nutrition')) + '</span></div>'
      + '<div class="jfd-empty">' + _esc(_jfT('widget.journal.hnp.empty', 'No hydration & nutrition data recorded for this trip.')) + '</div></div>';
  }

  var html = '';
  if (fromRecord) {
    // Say where these rows came from — the same honesty the pack tab's source
    // line carries, so a record never reads as a live plan.
    html += '<div class="jfd-gear-src">' +
      _esc(_jfT('widget.journal.hnp.fromRecord', 'Recorded when you finished this trip — the live plan has moved on.')) +
      '</div>';
  }
  if (hasData) {
    html += '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">💧 ' + _esc(_jfT('widget.journal.hnp.title', 'Hydration & Nutrition')) + '</span></div>';
    html += '<div class="jfd-row"><span class="jfd-lbl">💧 ' + _esc(_jfT('widget.journal.hnp.water', 'Water')) + '</span><span class="jfd-val">' + (waterNum != null ? waterNum + ' L' : '--') + '</span></div>';
    html += '<div class="jfd-row"><span class="jfd-lbl">🧂 ' + _esc(_jfT('widget.journal.hnp.electrolytes', 'Electrolytes')) + '</span><span class="jfd-val">' + (electroNum != null ? electroNum + ' tabs' : '--') + '</span></div>';
    html += '<div class="jfd-row"><span class="jfd-lbl">🔥 ' + _esc(_jfT('widget.journal.hnp.calories', 'Calories')) + '</span><span class="jfd-val">' + (calNum != null ? calNum + ' kcal' : '--') + '</span></div>';
    html += '<div class="jfd-row"><span class="jfd-lbl">🥩 ' + _esc(_jfT('widget.journal.hnp.protein', 'Protein')) + '</span><span class="jfd-val">' + (protNum != null ? protNum + ' g' : '--') + '</span></div>';
    html += '<div class="jfd-row"><span class="jfd-lbl">🍞 ' + _esc(_jfT('widget.journal.hnp.food', 'Food')) + '</span><span class="jfd-val">' + (foodNum != null ? foodNum + ' kg' : '--') + '</span></div>';
    if (notes !== '') {
      html += '<div class="jfd-row"><span class="jfd-lbl">📝 ' + _esc(_jfT('widget.journal.hnp.notes', 'Notes')) + '</span><span class="jfd-val">' + _esc(notes) + '</span></div>';
    }
    html += '</div>';
  }
  if (mealRows) html += mealRows;
  html += _shopHtml + _consumeHtml;
  if (!mealRows && hasData) {
    html += '<div class="jfd-card"><div class="jfd-card-head"><span class="jfd-card-title">🍽️ ' + _esc(_jfT('widget.journal.hnp.meals', 'Meals')) + '</span></div>'
      + '<div class="jfd-empty">' + _esc(_jfT('widget.journal.hnp.mealsNone', 'No meals planned')) + '</div></div>';
  }
  return html;
}

// ── Trip-history delete + PDF export (user request) ────────────────────
// Stable identity for a history entry across the two localStorage stores
// (mission_history_logs + trip_dialed_pastLogs_cache) so Delete removes
// the exact trip. Prefers the Mongo _id/id when present (also used for a
// best-effort server-side deleteById), else falls back to title+timestamp.
function _jfTripSignature(t) {
  if (!t || typeof t !== 'object') return '';
  var id = t._id || t.id;
  if (id) return 'id:' + String(id);
  var ts = t.completedAt || t.endTs || t.timestamp || t.startTs || t.date || '';
  return 'trip:' + String(t.title || t.name || t.locationName || '') + ':' + String(ts);
}

function _jfDeleteHistoricalTrip(trip) {
  if (!trip) return;
  // Best-effort server-side delete (Mongo TripLogsRepository shim).
  try {
    if ((trip._id || trip.id) && typeof window !== 'undefined' && window.TripLogsRepository &&
        typeof window.TripLogsRepository.deleteById === 'function') {
      window.TripLogsRepository.deleteById(trip._id || trip.id);
    }
  } catch (_) { /* local removal still applies */ }
  var sig = _jfTripSignature(trip);
  if (!sig) return;
  var keys = ['mission_history_logs', 'trip_dialed_pastLogs_cache'];
  for (var k = 0; k < keys.length; k++) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var raw = window.localStorage.getItem(keys[k]);
      if (!raw) continue;
      var list = JSON.parse(raw);
      if (!Array.isArray(list)) continue;
      var next = [];
      for (var i = 0; i < list.length; i++) {
        if (_jfTripSignature(list[i]) !== sig) next.push(list[i]);
      }
      window.localStorage.setItem(keys[k], JSON.stringify(next));
    } catch (_) { /* best-effort per store */ }
  }
}

/* ── Plan similar trip ────────────────────────────────────────────────────
 * The summary's footer action used to be a SECOND Copy affordance — the same
 * text its drawer header already copies (data-jfs-action="copy"). It now
 * carries what a finished trip actually invites: plan another one like it,
 * with WHERE / WHAT / WHEN — and the distance — filled in from the trip on
 * screen.
 *
 * The handoff is the app's EXISTING "described trip → designer draft" seam,
 * the one the Inspiration widget ships: write a designer draft, set
 * window.__tdInspirationDraft so the next mount HYDRATES it instead of
 * mounting blank (the mount consumes + clears the flag on the same tick it
 * reads it), then flip the shell to 'designing'. No new designer API and no
 * second hydrator — tdHydrateInspirationDraft already restores both ends
 * (label + position, via tdRestorePointCoords), the activity (its
 * tdMapInspirationActivity accepts a canonical id OR a display name), the
 * length, the distance and the name, and expands the roadmap.
 *
 * The seed builder and the exit sequence live in ONE place — `tripDesignerSeed`
 * / `planTripFromRecord` on window._sharedPanel — because the trip-detail view's
 * "Start trip" is the same handoff. It used to keep a private copy here and
 * its own in _shared-panel, and the panel's copy wrote `last_mission_params`
 * (a key no live surface reads) instead of the draft: Replan said "replan" and
 * the designer came up blank. This widget still owns the SUBJECT (a live summary
 * is about the draft on screen) and resolves it BEFORE the gate, whose teardown
 * (atClearActiveTripState) clears that very draft when an active trip is
 * discarded. The gate itself is not optional: planning a similar trip over an
 * ACTIVE one must confirm first, and it is the same gate every Plan-Trip entry
 * point uses.
 */

/**
 * The app-wide resolver (window.globalT) for this widget's own copy, with the
 * shared `|| fallback` shape used across the widgets. `v !== key` is the extra
 * guard that shape needs: lookupKey returns the RAW KEY when a key is missing
 * in both locales, so `globalT(key) || fallback` would paint
 * "widget.journal.planSimilar" on the button instead of English.
 */
function _jfT(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* dict unavailable */ }
  return fallback;
}

/**
 * `_jfT` with the repo's `{var}` substitution (the shape the pack edit modal's
 * `tFormat` uses), so a localized line stays ONE string in the dictionary
 * instead of a sentence assembled from fragments in a word order only English
 * has.
 */
function _jfTF(key, fallback, vars) {
  var out = _jfT(key, fallback);
  var names = Object.keys(vars || {});
  for (var i = 0; i < names.length; i++) {
    out = out.split('{' + names[i] + '}').join(String(vars[names[i]]));
  }
  return out;
}

/** The live designer draft (the trip this widget's live summary is about). */
function _jfLiveTripDraft() {
  try {
    // The draft key's ONE reader (tdDraftKey in mount.mjs); the literal is the
    // pre-module fallback the designer itself uses.
    var key = (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function')
      ? window.tdDraftKey() : 'td_shell_designer_draft';
    var raw = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem(key) : null;
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : null;
  } catch (_) { return null; }
}

/**
 * Open the Trip Designer seeded from `trip` (null = the live trip's draft).
 *
 * The seed builder and the handoff itself are `window._sharedPanel`'s — the SAME
 * implementation the trip-detail view's "Start trip" uses. A private copy here
 * is exactly how Replan came to write a key no mount reads: two
 * implementations of one seam, only one of them exercised. This widget still
 * owns the SUBJECT resolution (a live summary is about the draft on screen) and
 * resolves it BEFORE the gate, whose teardown clears that very draft.
 */
function _jfPlanSimilarTrip(trip) {
  if (typeof window === 'undefined') return;
  var subject = trip || _jfLiveTripDraft();
  var S = window._sharedPanel;
  // No local fallback: a second seed builder would be a second definition of
  // this seam, and the missing module is a build-order defect that must show up
  // as a dead button (and a failing suite), not as a different draft.
  if (!S || typeof S.planTripFromRecord !== 'function') {
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast(_jfT('widget.journal.planSimilarUnavailable', 'Could not open the Trip Designer — reload and try again.'), 'error'); } catch (_) {}
    }
    return;
  }
  S.planTripFromRecord(subject, {});
}

// Print-isolated stylesheet for the trip-details summary (Export PDF).
// Mirrors the GearOptimizerPanel @media print pattern: hide every other
// element, make only the summary card visible, and force light surfaces
// so the browser's Save-as-PDF output is legible.
var JF_PRINT_CSS = '@media print {' +
  'body>*:not(.je-em):not(.journal-full-widget):not(.journal-full-widget *){display:none !important}' +
  '.at-shell-header,.at-shell-rail,.at-shell-canvas,.at-shell-inspector,.at-side-panel,.insp-subpanel-overlay,.jf-card+.jf-card,.drawer-actions,.jf-actions{display:none !important}' +
  '.journal-full-widget{position:static !important;inset:auto !important;width:100% !important;max-width:none !important;margin:0 !important;border:none !important;box-shadow:none !important;border-radius:0 !important;background:#ffffff !important;color:#000000 !important;backdrop-filter:none !important;overflow:visible !important;height:auto !important}' +
  '.journal-full-widget *{background:transparent !important;color:#000000 !important;border-color:#cccccc !important;box-shadow:none !important}' +
  '.drawer-chrome-head{display:none !important}' +
  '.drawer-section-card,.jfd-card{background:#ffffff !important;color:#000000 !important;border:1px solid #cccccc !important}' +
  '.dsc-lbl{color:#555555 !important}' +
  '.dsc-val,.jfd-card-title,.jfd-gear-name,.drawer-hero-text h4{color:#000000 !important}' +
  '.drawer-hero-card{background-size:cover !important;background-position:center !important;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important}' +
  '.drawer-hero-overlay{background:rgba(0,0,0,0.4) !important}' +
  '.drawer-hero-text{color:#ffffff !important}' +
  '.jf-btn,.drawer-btn{display:none !important}' +
  '}@media print and (prefers-reduced-motion:reduce){.journal-full-widget *{transition:none !important}}';

function _mountJournalFullSummary(slotEl, props, state, activeDayKey, dayData) {
  var trip = props.trip || props.tripObj || null;
  // Historical/past-trip details (HistoryPanel) are
  // truly read-only: hide the Edit affordances — the trip is already
  // logged and its journal state is not the live trip's to mutate.
  var isHistorical = !!(props.trip || props.tripObj);
  // CAN THIS SUMMARY BE EDITED? A live summary always could — its Edit button
  // writes the live journal. An ARCHIVED trip could not, and the user asked for
  // it ("I do want to be able to modify the journal when the trip is in the
  // summary mode, not just adding notes"). It becomes editable exactly when the
  // ONE write-back seam for archived records exists (ActiveTripView's
  // `atUpdateArchivedTrip`, which replaces the entry in both history stores in
  // place); the capability decides, never a second flag that could claim an edit
  // it cannot save.
  var _archiveEditable = isHistorical
    && typeof window !== 'undefined'
    && typeof window.atUpdateArchivedTrip === 'function';
  // Canvas mount (ActiveTrip summary step) vs drawer mount: the summary
  // rendered directly on the canvas must not offer drawer-only chrome
  // (Copy/Close in the header, Delete Trip in the footer) — those only make
  // sense inside the inspector/history detail surface. The ActiveTrip view
  // signals this with props.summary = true.
  var _onCanvas = !!(props && props.summary === true);
  // Archived trips carry their per-day journal in trip.days — prefer that
  // day's entry over the (possibly empty or other-trip) live journal state
  // so Trip Details shows the notes/moments/links the user actually wrote.
  if (trip && trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
    var tDay = trip.days[activeDayKey];
    if (tDay && typeof tDay === 'object') {
      var merged = {};
      for (var _mk in dayData) { if (Object.prototype.hasOwnProperty.call(dayData, _mk)) merged[_mk] = dayData[_mk]; }
      for (var _tk in tDay) { if (Object.prototype.hasOwnProperty.call(tDay, _tk)) merged[_tk] = tDay[_tk]; }
      dayData = merged;
    }
  }
  // Raw coordinate strings are not trip names — prefer the activity label
  // ("Hike") when one exists, else show the formatted 2-decimal coords.
  // The fallback is the generic journal title, never a made-up place: a
  // hardcoded 'Sierra High Route' used to title a trip the user never named
  // after a location the user may never have visited (audit C1 / J9).
  // The trip's OWN name first, in every spelling the archived entries use
  // (user report: the hero titled a finished trip "Trip"). The history entry
  // stores `tripName`; this chain read `name || title || activity` and skipped
  // it, so an archived trip fell through to the live journal's name or the
  // generic fallback while every other surface showed the real title.
  var _mpName = (trip && trip.missionParams && typeof trip.missionParams === 'object')
    ? trip.missionParams.tripName : '';
  var tripNameRaw = (trip && (trip.tripName || trip.name || trip.title || trip.routeName
      || trip.activity || trip.locationName))
    || _mpName || state.tripName || _jfTT('Trip Journal', 'Diario del viaje');
  // A GENERIC placeholder is not a title (user report: the hero read just
  // "Trip"). The archive writes 'Trip' when the trip was never named, and a
  // banner that says "Trip" is worse than naming the place the trip went: fall
  // through to the plan's destination/origin, then the activity, then the
  // journal's own name. Only a genuinely nameless record keeps the fallback.
  var _genericName = /^(trip|trip journal|untitled|unknown|n\/?a|-+|\u2014)$/i;
  if (!tripNameRaw || _genericName.test(String(tripNameRaw).trim())) {
    var _mpObj = (trip && trip.missionParams && typeof trip.missionParams === 'object')
      ? trip.missionParams : {};
    var _place = _mpObj.destinationName || _mpObj.destination
      || _mpObj.originName || _mpObj.origin || '';
    var _act = String(_mpObj.activity || (trip && trip.activity) || '');
    if (_act) _act = _act.charAt(0).toUpperCase() + _act.slice(1);
    tripNameRaw = (_act && _place ? _act + ' \u00b7 ' + _place : (_place || _act))
      || state.tripName || _jfTT('Trip Journal', 'Diario del viaje');
  }
  var tripNameCoords = _jfCoordLabel(tripNameRaw);
  var tripName = tripNameCoords ? ((trip && trip.activity) ? String(trip.activity) : tripNameCoords) : tripNameRaw;
  var ratingVal = (trip && trip.rating) ? Number(trip.rating) : (Number(dayData.rating) || 0);
  // DAY rows read the DAY's own numbers first. The trip total used to win here,
  // so every day of a multi-day archived trip printed the same distance /
  // elevation / moving time; the trip total is only the fallback for a day the
  // log never recorded. `tripKmVal` stays separate because the HERO pill states
  // the trip, not the day.
  var tripKmVal = (trip && _jfwTripKm(trip, null) !== null) ? _jfwTripKm(trip, null) : null;
  var distNum = _formatNumber(dayData.distance);
  if (distNum == null) distNum = tripKmVal;
  var elevNum = _formatNumber(dayData.elevation);
  if (elevNum == null) elevNum = (trip && typeof trip.elevation === 'number') ? trip.elevation
    : ((trip && typeof trip.elevationGain === 'number') ? trip.elevationGain : null);
  var movingNum = _formatNumber(dayData.movingTime);
  if (movingNum == null) movingNum = (trip && typeof trip.duration === 'number') ? trip.duration
    : ((trip && typeof trip.movingTime === 'number') ? trip.movingTime : null);
  var waterNum = _formatNumber(dayData.waterConsumed);
  var electroNum = _formatNumber(dayData.electrolytes);
  var calNum = _formatNumber(dayData.nutritionCalories);
  var protNum = _formatNumber(dayData.nutritionProtein);
  var foodNum = _formatNumber(dayData.nutritionFoodKg);
  var deltaVal = _calculateDelta(dayData.plannedWeight || (trip && trip.baseWeight), dayData.actualWeight || (trip && trip.packWeight));
  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  var links = Array.isArray(dayData.links) ? dayData.links : [];
  var notes = (trip && trip.notes) ? trip.notes : (dayData.notes || '');
  var tripPhoto = (trip && (trip.photoUrl || trip.coverPhoto || trip.photo)) || state.tripPhotoUrl || 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=700&q=80';

  // Historical Trip Details (user request): show the ACTUAL date/time + score
  // (not just D0/D1) and the Briefing / Gear Packed / Journal tabs that
  // mirror the Active Trip workspace. mp = the plan snapshot the archived
  // entry embeds (missionParams), falling back to the entry itself.
  var mp = (trip && trip.missionParams && typeof trip.missionParams === 'object') ? trip.missionParams : (trip || {});
  var startDisplay = _jfFormatDateTime(mp.startDate || (trip && (trip.startTs || trip.startDate || trip.date)), true);
  var endDisplay = _jfFormatDateTime(trip && (trip.endTs || trip.completedAt || trip.timestamp), true);
  var tripDateLine = '';
  if (startDisplay || endDisplay) {
    var dl = startDisplay || endDisplay;
    if (startDisplay && endDisplay && endDisplay !== startDisplay) dl = startDisplay + ' → ' + endDisplay;
    tripDateLine = '<p class="jfd-hero-date">📅 ' + _esc(dl) + '</p>';
  }
  // The trip's DESCRIPTION (user report: the Trip Details hero showed the name,
  // the dates and the pills but never the story the user wrote). The archived
  // entry carries it as `desc`/`description` (atComposeArchiveEntry copies the
  // journal's `tripDesc`), the plan snapshot as `desc`.
  var tripDescRaw = (trip && (trip.desc || trip.description))
    || mp.desc || mp.description || state.tripDesc || '';
  tripDescRaw = String(tripDescRaw || '').trim();
  var tripDescHtml = tripDescRaw
    ? '<p class="jfd-hero-desc">' + _esc(tripDescRaw) + '</p>'
    : '';
  // The hero badge states the same number the insight card does, from the same
  // record first: a recorded score outranks a derivation here too, or the badge
  // and the card could disagree about one trip.
  var scoreVal = isHistorical ? _jfResolveScore(trip, mp) : null;
  // Is a trip still RUNNING? A live summary belongs to the trip the user is on,
  // so it must not offer to plan another underneath it (user request: "hide the
  // plan similar trip button if there is an active trip"). The state seam is
  // the Active Trip's own; without it a non-historical summary is live by
  // definition.
  var _activeTripRunning = !isHistorical;
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var _tripStateNow = String(window.atDeriveTripState() || '');
      _activeTripRunning = !!_tripStateNow && _tripStateNow !== 'complete';
    }
  } catch (_) { /* no state seam → the isHistorical test stands */ }
  // User request: with the Journal plugin disabled the Trip Details tab bar
  // must NOT show a Journal tab — fall back to the Briefing tab if the
  // session was on the journal tab, and never render the per-day journal
  // sections below.
  var _jrnOn = true;
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      _jrnOn = !!window.globalIsPluginEnabled('journal');
    } else if (typeof window !== 'undefined' && window.localStorage) {
      _jrnOn = window.localStorage.getItem('plugin_journal') !== 'false';
    }
  } catch (_) {}
  // Gear Manager plugin off → no Gear Packed tab in Trip Details.
  var _gearOn = props._gearOn !== false;
  // Plugin-owned tabs (user request 2026-11): the Hydration & Nutrition tab
  // belongs to the hydration plugin and Gear care to the gear manager, so both
  // disappear with their owner instead of showing an orphaned tab.
  var _hnpOn = _jfPluginEnabled('hydrationNutrition');
  var _careOn = _jfPluginEnabled('gearManager');
  // Summary drawer parity with the editor section model: the Weather and
  // Gear Reality cards only render when their plugins are enabled (user
  // request — same gates the editor + companion pills apply).
  var _summaryWeatherOn = _jfPluginEnabled('weather');
  var activeTab = isHistorical ? (props.tab || _jfHistTab || 'briefing') : 'journal';
  if (!_jrnOn && activeTab === 'journal') activeTab = 'briefing';
  if (!_gearOn && activeTab === 'gear') activeTab = 'briefing';
  if (!_hnpOn && activeTab === 'hnp') activeTab = 'briefing';
  if (!_careOn && activeTab === 'care') activeTab = 'briefing';

  // Historical trips (HistoryPanel) carry their own
  // days/journal — prefer those over the live-trip journal state so the
  // pills reflect the trip being viewed, not the current active trip.
  var tripDayKeys = null;
  if (trip) {
    if (trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
      tripDayKeys = Object.keys(trip.days);
    } else if (Array.isArray(trip.days) && trip.days.length) {
      // Archived day lists are re-keyed 1-based ("D1".."Dn") — distinct
      // from the live editor's D0-based keys; labels handle each space.
      tripDayKeys = trip.days.map(function (_, di) { return 'D' + (di + 1); });
    } else if (Array.isArray(trip.journalEntries) && trip.journalEntries.length) {
      tripDayKeys = trip.journalEntries.map(function (_, di) { return 'D' + (di + 1); });
    } else if (Array.isArray(trip.journal) && trip.journal.length) {
      tripDayKeys = trip.journal.map(function (_, di) { return 'D' + (di + 1); });
    }
  }
  var dayKeys = (tripDayKeys && tripDayKeys.length) ? tripDayKeys : Object.keys(state.days || {}).sort();
  if (dayKeys.length === 0) dayKeys = ['D0', 'D1', 'D2'];
  var dayKeysZeroBased = _jfZeroBasedDayKeys(dayKeys);
  // Day count for the hero pill + Days tile (user report: the summary said
  // "1 day" always). dayKeys only counts journal days that exist so far — a
  // planned multi-day trip that has only logged D1 would under-report.
  // Floor it at the trip's planned duration when that is available.
  var _durVal = (mp && typeof mp.durationDays === 'number') ? mp.durationDays
    : ((trip && typeof trip.durationDays === 'number') ? trip.durationDays : 0);
  var _plannedDays = _durVal > 0 ? Math.max(1, Math.round(_durVal)) : 0;
  var _jfDayCount = Math.max(dayKeys.length, _plannedDays);

  // Hero pills (user request 2026-09): at-a-glance chips on the Trip
  // Details hero — route, distance, days, score — so the drawer reads the
  // trip's key facts before opening any section. Route falls back through
  // origin→destination, the location name, and the activity label.
  var heroPillsRow = '';
  var _heroPills = '';
  var _heroRoute = [mp.origin, mp.destination].filter(Boolean).join(' \u2192 ')
    || _jfTripStart(trip, mp) || (trip && trip.activity) || mp.cityInput || '';
  if (_heroRoute) _heroPills += '<span class="jfd-hero-pill jfd-hero-pill-route">📍 ' + _esc(String(_heroRoute).slice(0, 30)) + '</span>';
  // A 0 km pill is not a fact worth a chip (user report: the archived hero read
  // "📏 0 km" over a trip whose route the record never carried): a zero or an
  // unparsable distance now simply omits the chip, like the route chip does.
  var _heroKm = (tripKmVal != null) ? tripKmVal : distNum;
  // ROUNDED, like every other distance in the app (user report: the pill read
  // "📏 18.029156029519324 km" — a raw float, straight from the record). One
  // decimal is the precision the Route card states too, so the hero and the
  // card can never quote the same trip differently.
  if (_heroKm != null && _heroKm !== '' && !isNaN(Number(_heroKm)) && Number(_heroKm) > 0) {
    var _heroKmTxt = Math.round(Number(_heroKm) * 10) / 10;
    _heroPills += '<span class="jfd-hero-pill">📏 ' + _esc(String(_heroKmTxt)) + ' km</span>';
  }
  if (_jfDayCount > 0) _heroPills += '<span class="jfd-hero-pill">🗓️ ' + _jfDayCount + (_jfDayCount === 1 ? ' day' : ' days') + '</span>';
  // The score is NOT repeated here: the hero's own badge states it beside the
  // name (user request: "remove duplicated data"). One number, one place.

  if (_heroPills) heroPillsRow = '<div class="drawer-hero-pills">' + _heroPills + '</div>';

  var dayPillsHtml = '<div class="jfs-day-pills">';
  for (var i = 0; i < dayKeys.length; i++) {
    var k = dayKeys[i];
    var isAct = (k === activeDayKey);
    dayPillsHtml += '<button type="button" class="jfs-pill-btn ' + (isAct ? 'active' : '') + '" data-jfs-day="' + _esc(k) + '">' +
      _esc(_jfDayLabel(k, dayKeysZeroBased)) + (isAct ? ' ★' : '') +
      '</button>';
  }
  dayPillsHtml += '</div>';

  // Helper: only render URLs that look like images (jpg/png/gif/webp/svg)
  function _isImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /\.(jpg|jpeg|png|gif|webp|svg|avif)(\?.*)?$/i.test(url) || /unsplash\.com/i.test(url);
  }

  var photosGridHtml = '';
  var photoLinks = links.filter(function (lk) { return _isImageUrl(lk.url || lk); });
  if (photoLinks.length > 0) {
    photosGridHtml += '<div class="drawer-photos-grid">';
    for (var p = 0; p < photoLinks.length; p++) {
      var lk = photoLinks[p];
      var url = lk.url || lk;
      photosGridHtml += '<div class="drawer-photo-item">' +
        '<img src="' + _esc(url) + '" alt="' + _esc(lk.title || 'Field Photo') + '" loading="lazy" />' +
        '<div class="drawer-photo-caption">' + _esc(lk.title || 'Field Photo') + '</div>' +
        '</div>';
    }
    photosGridHtml += '</div>';
  }

  var momentsHtml = '';
  if (moments.length > 0) {
    for (var m = 0; m < moments.length; m++) {
      var mm = moments[m];
      momentsHtml += '<div class="dsc-moment-item">' +
        '<span class="dsc-moment-time">' + _esc(mm.time || '12:00') + '</span>' +
        '<span>' + _esc(mm.text || '') + _jfMomentMeta(mm) + '</span>' +
        '</div>';
    }
  } else {
    momentsHtml = '<div class="dsc-empty">No specific waypoints logged.</div>';
  }

  var html = '<style>' + JF_PRINT_CSS + JF_CARE_CSS + '</style>' +
    '<div class="jf-card journal-full-widget jf-trip-summary">' +
    '<!-- Drawer Header -->' +
    '<div class="drawer-chrome-head">' +
      '<div class="drawer-title-group">' +
        '<span class="icon">📓</span>' +
        '<h3>Trip Summary</h3>' +
      '</div>' +
      (_onCanvas ? '' : '<div class="drawer-actions">' +
        ((!isHistorical || _archiveEditable) ? '<button type="button" class="drawer-btn" data-jfs-action="edit" title="Edit Trip Log">✏️ Edit</button>' : '') +
        '<button type="button" class="drawer-btn" data-jfs-action="copy" title="Copy Summary">📋 Copy</button>' +
        '<button type="button" class="drawer-btn" data-jfs-action="close" title="Close Panel">✕</button>' +
      '</div>') +
    '</div>' +

    '<div class="drawer-content">' +
      '<!-- Hero Photo Card -->' +
      '<div class="drawer-hero-card" style="background-image:url(\'' + _esc(tripPhoto) + '\');">' +
        '<div class="drawer-hero-overlay"></div>' +
        '<div class="drawer-hero-text">' +
          '<div class="jfd-hero-main">' +
            '<h4>' + _esc(_jfHeroTripName(trip, tripName)) + '</h4>' +
            '<p class="jfd-hero-kicker">' + _esc(_jfDayLabel(activeDayKey, dayKeysZeroBased)) + ' · ' +
              _esc(_jfT('widget.journal.kicker.summary', 'Summary')) + '</p>' +
            tripDateLine +
            tripDescHtml +
            heroPillsRow +
          '</div>' +
          '<div class="drawer-hero-badges">' +
            (scoreVal != null ? '<span class="jfd-hero-score">🎯 ' + scoreVal + '</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +

      // Historical Trip Details tabs: Briefing / Gear Packed / Journal. The
      // journal tab reuses the per-day sections below; briefing/gear tabs
      // render their own content instead.
      (isHistorical ? _jfTabBarHtml(activeTab, _jrnOn, _gearOn, _hnpOn, _careOn) : '') +
      // Day-tab row below the main tabs (user request 2026-09): a
      // second-level tab bar of the trip's available days — padded to the
      // planned duration so a 3-day trip with only D1 logged still exposes
      // D2/D3 — letting the user read each day's forecast/pitch/lunar/
      // duration/distance. Shown only when there is more than one day and
      // on the Briefing tab (Gear is whole-trip; the Journal tab carries
      // its own per-day pills). Scopes via the briefDay prop (same wiring
      // as the old in-content pills).
      (isHistorical && activeTab === 'briefing' ? _jfBriefDayTabsHtml(trip, mp, props && props.briefDay) : '') +
      (isHistorical && activeTab !== 'journal'
        ? (activeTab === 'gear' ? _jfBuildGearTab(trip, mp)
          : (activeTab === 'hnp' ? _jfBuildHNPTab(trip, mp, dayData, activeDayKey)
            : (activeTab === 'route' ? _jfBuildRouteTab(trip, mp)
              : (activeTab === 'care' ? _jfBuildCareTab(trip, mp)
                : _jfBuildBriefingTab(trip, mp, dayData, (props.briefDay && props.briefDay !== '__all') ? props.briefDay : null)))))
        : (dayPillsHtml +

      // Stats strip (user request): a compact at-a-glance row above the day
      // sections so a multi-day summary doesn't lead with a wall of cards.
      // Uses the SAME per-day numbers the Movement card shows below.
      // ONLY the two numbers the hero does not already state (user request:
      // "remove duplicated data and crammed components"). Distance and Days
      // were printed here AND as hero pills four lines above, so the strip is
      // the two facts that exist nowhere else.
      '<div class="jfs-stats-strip jfs-stats-strip--pair">' +
        '<div class="jfs-stat-tile"><span class="jfs-stat-ico">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span><span class="jfs-stat-val">' + (elevNum != null ? '+' + elevNum + ' m' : '--') + '</span><span class="jfs-stat-lbl">Ascent</span></div>' +
        '<div class="jfs-stat-tile"><span class="jfs-stat-ico">⏱️</span><span class="jfs-stat-val">' + (distNum && movingNum ? (distNum / movingNum).toFixed(1) + ' km/h' : '--') + '</span><span class="jfs-stat-lbl">Pace</span></div>' +
      '</div>' +

      '<!-- Section: Highlights & Moments -->' +
      '<div class="drawer-section-card highlights jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title highlights">📍 Highlights & Notes</span>' +
          '<span class="dsc-head-right"><span style="font-size:10px; color:var(--text-muted);">' + moments.length + ' logged</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' + momentsHtml + '</div>' +
      '</div>' +

      (notes ? ('<!-- Section: Field Reflections --><div class="drawer-section-card reflections jfs-collapsible"><button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true"><span class="dsc-title reflections">📝 Day Notes</span><span class="dsc-head-right"><span class="dsc-chev" aria-hidden="true">▾</span></span></button><div class="dsc-body dsc-prose">"' + _esc(notes) + '"</div></div>') : '') +

      '<!-- Section: Morale & Sleep -->' +
      '<div class="drawer-section-card vibe jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title vibe">⚡ Morale & Sleep</span>' +
          '<span class="dsc-head-right"><span class="jsc-vibe-badge">' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★' : '--') + ' Vibe</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        '<div class="dsc-row"><span class="dsc-lbl">🔥 Trail Mood</span><span class="dsc-val">' + _esc(dayData.mood || '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🌙 Sleep Quality</span><span class="dsc-val">' + (dayData.sleep ? _esc(dayData.sleep) + ' hrs' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🔋 Energy Reserves</span><span class="dsc-val">' + (dayData.energy ? _esc(dayData.energy) + '/10' : '--') + '</span></div>' +
        '</div>' +
      '</div>' +

      '<!-- Section: Movement & Trail -->' +
      '<div class="drawer-section-card movement jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title movement">📈 Movement & Trail</span>' +
          '<span class="dsc-head-right"><span style="font-size:10px; color:var(--accent-blue,#38bdf8); font-family:monospace;">' + (movingNum != null ? movingNum + 'h moving' : '--') + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        '<div class="dsc-row"><span class="dsc-lbl">📏 Day Distance</span><span class="dsc-val">' + (distNum != null ? distNum + ' km' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">⛰️ Elevation Gain</span><span class="dsc-val">' + (elevNum != null ? '+' + elevNum + ' m' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">⏱️ Moving Pace</span><span class="dsc-val">' + (distNum && movingNum ? (distNum / movingNum).toFixed(1) + ' km/h' : '--') + '</span></div>' +
        '</div>' +
      '</div>' +

      (photosGridHtml ? ('<!-- Section: Field Photos --><div class="drawer-section-card photos jfs-collapsible"><button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true"><span class="dsc-title photos">📸 Field Photos</span><span class="dsc-head-right"><span style="font-size:10px; color:var(--text-muted);">' + links.length + ' Captured</span><span class="dsc-chev" aria-hidden="true">▾</span></span></button><div class="dsc-body">' + photosGridHtml + '</div></div>') : '') +

      // Crew morale + notes (adventureTeam plugin, mirrors the editor's
      // Section 4 so Trip Details shows what was actually logged).
      ((dayData.crewMorale || dayData.crewNotes) ? ('<!-- Section: Crew -->' +
      '<div class="drawer-section-card crew jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title crew">🤝 Crew & Team</span>' +
          '<span class="dsc-head-right"><span style="font-size:10px; color:var(--text-muted);">' + _esc(dayData.crewMorale || '') + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        (dayData.crewMorale ? '<div class="dsc-row"><span class="dsc-lbl">🔥 Crew Morale</span><span class="dsc-val">' + _esc(dayData.crewMorale) + '</span></div>' : '') +
        (dayData.crewNotes ? '<div class="dsc-note">' + _esc(dayData.crewNotes) + '</div>' : '') +
        '</div>' +
      '</div>') : '') +

      (_gearOn ? ('<!-- Section: Gear Reality Check -->' +
      '<div class="drawer-section-card gear jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title gear">🎒 Gear & Pack Delta</span>' +
          '<span class="dsc-head-right"><span style="font-size:10.5px; color:var(--accent-green,#10b981); font-weight:700;">' + (deltaVal ? deltaVal : 'On Plan') + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        '<div class="dsc-row"><span class="dsc-lbl">⚖️ Planned Base</span><span class="dsc-val">' + (dayData.plannedWeight ? _esc(dayData.plannedWeight) + ' kg' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🎒 Actual Pack Wt</span><span class="dsc-val">' + (dayData.actualWeight ? _esc(dayData.actualWeight) + ' kg' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">💧 Hydration Log</span><span class="dsc-val">' + (waterNum != null ? waterNum + ' L' : '--') + (electroNum != null ? ' · ' + electroNum + ' tabs' : '') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🍽️ Nutrition</span><span class="dsc-val">' + (calNum != null ? calNum + ' kcal' : '--') + (protNum != null ? ' · ' + protNum + ' g' : '') + (foodNum != null ? ' · ' + foodNum + ' kg' : '') + '</span></div>' +
        (dayData.gearNotes ? '<div class="dsc-note">' + _esc(dayData.gearNotes) + '</div>' : '') +
        '</div>' +
      '</div>') : '') +

      (_summaryWeatherOn ? ('<!-- Section: Weather Reality -->' +
      (function () {
        // ACTUAL FIRST, FORECAST AS THE FALLBACK, AND THE DELTA BETWEEN THEM (user
        // report: this card was three dashes). A finished record usually carries
        // the plan's weather but no logged observation — so the card now says
        // WHICH it is showing, and prints the difference wherever both exist,
        // which is the whole point of a "reality" card.
        // ONE RESOLVER, THE SAME ONE THE OTHER WEATHER SURFACES USE
        // (`_jfWeatherForDay`): `weather.current` alone answered three dashes on
        // records whose forecast is stored flat or per day — see the function.
        var _wx = _jfWeatherForDay(trip, mp, dayData, activeDayKey);
        var _condA = _wx.condA;
        var _condP = _wx.condP;
        var _loA = _wx.loA;
        var _hiA = _wx.hiA;
        var _loP = _wx.loP;
        var _hiP = _wx.hiP;
        function _wxTag(hasActual) {
          if (!hasActual && !_condP && _loP == null && _hiP == null) return '';
          return '<span class="jfd-src-tag">' + _esc(hasActual
            ? _jfT('widget.journal.weather.logged', 'logged')
            : _jfT('widget.journal.weather.forecast', 'forecast')) + '</span>';
        }
        function _wxDelta(a, p, unit) {
          if (a == null || p == null) return '';
          var d = Math.round((Number(a) - Number(p)) * 10) / 10;
          if (!isFinite(d)) return '';
          var sign = d > 0 ? '+' : (d < 0 ? '\u2212' : '\u00b1');
          return ' <span class="jfd-delta">' + sign + _esc(String(Math.abs(d))) + unit + '</span>';
        }
        function _wxTemp(a, p) {
          if (a != null) return _esc(String(Math.round(Number(a)))) + '\u00b0C';
          if (p != null) return _esc(String(Math.round(Number(p)))) + '\u00b0C';
          return '--';
        }
        var _condTxt = _condA || _condP;
        var _headTxt = _hiA != null ? Math.round(_hiA) + '\u00b0C'
          : (_hiP != null ? Math.round(_hiP) + '\u00b0C' : '--');
        var _hasLo = _loA != null || _loP != null;
        var _hasHi = _hiA != null || _hiP != null;
        // A row with no number is not a reading — print the rows that have one,
        // and say plainly when the record carries no weather at all.
        var _wxRows = (_condTxt
            ? '<div class="dsc-row"><span class="dsc-lbl">\ud83d\udcca Conditions</span><span class="dsc-val">' +
              _esc(_condTxt) + ' ' + _wxTag(!!_condA) + '</span></div>'
            : '') +
          (_hasLo
            ? '<div class="dsc-row"><span class="dsc-lbl">\u2744\ufe0f Night Low</span><span class="dsc-val">' +
              _wxTemp(_loA, _loP) + _wxDelta(_loA, _loP, '\u00b0') + ' ' + _wxTag(_loA != null) + '</span></div>'
            : '') +
          (_hasHi
            ? '<div class="dsc-row"><span class="dsc-lbl">\u2600\ufe0f Day High</span><span class="dsc-val">' +
              _wxTemp(_hiA, _hiP) + _wxDelta(_hiA, _hiP, '\u00b0') + ' ' + _wxTag(_hiA != null) + '</span></div>'
            : '');
        return '<div class="drawer-section-card weather jfs-collapsible">' +
          '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
            '<span class="dsc-title weather">🌤️ Weather Reality</span>' +
            '<span class="dsc-head-right"><span style="font-size:10.5px; color:var(--accent-cyan,#06b6d4); font-weight:700;">' + _headTxt + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
          '</button>' +
          '<div class="dsc-body">' +
          (_wxRows || '<div class="dsc-note">' + _esc(_jfT('widget.journal.weather.noForecast',
            'No forecast or logged weather for this day.')) + '</div>') +
          (dayData.weatherNotes ? '<div class="dsc-note">' + _esc(dayData.weatherNotes) + '</div>' : '') +
          '</div>' +
        '</div>';
      })()) : '') +

      // Pitch & Camp Comfort (pitch plugin, mirrors the editor's Section 10)
      // so Trip Details shows the campsite rows + night notes the user
      // logged — this was previously only visible in the live editor.
      ((_jfPluginEnabled('pitch') && (dayData.pitchGround || dayData.pitchWind || dayData.pitchNoise || dayData.pitchSleep || dayData.pitchNotes)) ? ('<!-- Section: Pitch & Camp -->' +
      '<div class="drawer-section-card pitch jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title pitch">⛺ Pitch & Camp</span>' +
          '<span class="dsc-head-right"><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        '<div class="dsc-row"><span class="dsc-lbl">⛺ Ground Comfort</span><span class="dsc-val">' + _esc(dayData.pitchGround || '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🌲 Wind Shelter</span><span class="dsc-val">' + _esc(dayData.pitchWind || '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🔕 Night Noise</span><span class="dsc-val">' + _esc(dayData.pitchNoise || '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">😴 Night Sleep</span><span class="dsc-val">' + _esc(dayData.pitchSleep || '--') + '</span></div>' +
        (dayData.pitchNotes ? '<div class="dsc-note">' + _esc(dayData.pitchNotes) + '</div>' : '') +
        '</div>' +
      '</div>') : '') +

      // Hydration & Nutrition detail card (mirrors editor Section 9) —
      // shown once any hydration/nutrition value OR its notes exist.
      ((waterNum != null || electroNum != null || calNum != null || protNum != null || foodNum != null || dayData.hydrationNotes) ? ('<!-- Section: Hydration & Nutrition -->' +
      '<div class="drawer-section-card hydration jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title hydration">💧 Hydration & Nutrition</span>' +
          '<span class="dsc-head-right"><span style="font-size:10px; color:var(--text-muted);">' + (calNum != null ? calNum + ' kcal' : (waterNum != null ? waterNum + ' L' : '')) + '</span><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        (function () {
          // ONE ROW PER METRIC, PLAN → REALITY (user request: "simplify"). The
          // card printed the same numbers twice — five reality rows, then a
          // plan → reality block repeating water / electrolytes / calories /
          // food — and a reader had to pair the halves up by hand. A metric with
          // a planned figure now states plan → reality and its delta on ONE row;
          // a metric with only the logged number states just that, because a
          // delta against a plan this trip never had is arithmetic about nothing.
          var _hp = null;
          try { _hp = _jfHydrationPayload(trip); } catch (_) { _hp = null; }
          var _sc = (_hp && _hp.scenario) ? _hp.scenario : null;
          var _rows = '';
          function _fmtNum(v, digits) {
            var n = digits ? Math.round(v * 10) / 10 : Math.round(v);
            return String(n);
          }
          function _metric(ico, label, actual, planned, unit, digits) {
            var a = (actual == null || actual === '') ? null : Number(actual);
            if (a == null || !isFinite(a)) return;
            var p = (planned == null || planned === '') ? null : Number(planned);
            if (p == null || !isFinite(p)) p = null;
            if (p == null) {
              _rows += '<div class="dsc-row"><span class="dsc-lbl">' + ico + ' ' + _esc(label) +
                '</span><span class="dsc-val">' + _fmtNum(a, digits) + ' ' + _esc(unit) + '</span></div>';
              return;
            }
            var d = Math.round((a - p) * 10) / 10;
            var sign = d > 0 ? '+' : (d < 0 ? '\u2212' : '\u00b1');
            _rows += '<div class="dsc-row"><span class="dsc-lbl">' + ico + ' ' + _esc(label) +
              ' <span class="jfd-src-tag">' + _esc(_jfT('widget.journal.records.planToReality', 'plan \u2192 reality')) + '</span></span>' +
              '<span class="dsc-val">' + _fmtNum(p, digits) + ' \u2192 ' + _fmtNum(a, digits) + ' ' + _esc(unit) +
              ' <span class="jfd-delta">' + sign + _fmtNum(Math.abs(d), digits) + ' ' + _esc(unit) + '</span></span></div>';
          }
          _metric('\uD83E\uDD64', _jfT('widget.journal.records.water', 'Water'), waterNum, _sc && _sc.totalWater, 'L', true);
          _metric('\uD83E\uDDF2', _jfT('widget.journal.records.electro', 'Electrolytes'), electroNum, _sc && _sc.electrolytes, _jfT('widget.journal.records.tabs', 'tabs'), false);
          _metric('\uD83D\uDD25', _jfT('widget.journal.records.calories', 'Calories'), calNum, _sc && _sc.totalCalories, 'kcal', false);
          _metric('\uD83D\uDCAA', _jfT('widget.journal.records.protein', 'Protein'), protNum, _sc && _sc.protein, 'g', false);
          _metric('\uD83C\uDF5E', _jfT('widget.journal.records.food', 'Food weight'), foodNum, _sc && _sc.foodKg, 'kg', true);
          return _rows;
        })() +
        (dayData.hydrationNotes ? '<div class="dsc-note">' + _esc(dayData.hydrationNotes) + '</div>' : '') +
        '</div>' +
      '</div>') : '') +

      // Tags + non-photo links (Section 5 Links + Section 6 story tags) so
      // nothing the user logged is invisible in Trip Details.
      (((Array.isArray(dayData.tags) && dayData.tags.length) || links.length > photoLinks.length) ? ('<!-- Section: Tags & Links -->' +
      '<div class="drawer-section-card tagslinks jfs-collapsible">' +
        '<button type="button" class="dsc-head" data-jfs-collapse="1" aria-expanded="true">' +
          '<span class="dsc-title tagslinks">🏷️ Tags & Links</span>' +
          '<span class="dsc-head-right"><span class="dsc-chev" aria-hidden="true">▾</span></span>' +
        '</button>' +
        '<div class="dsc-body">' +
        ((Array.isArray(dayData.tags) && dayData.tags.length) ? '<div class="dsc-tagrow">' + dayData.tags.map(function (t) { return '<span class="dsc-tag">#' + _esc(String(t)) + '</span>'; }).join(' ') + '</div>' : '') +
        (links.length > photoLinks.length ? '<div class="dsc-linkrow">' + links.filter(function (lk) { return !_isImageUrl(lk.url || lk); }).map(function (lk) {
          var lurl = _jfSafeUrl(typeof lk === 'string' ? lk : (lk && lk.url));
          if (!lurl) return '';
          return '<a class="jfd-link" href="' + _esc(lurl) + '" target="_blank" rel="noopener noreferrer">' + _esc(typeof lk === 'string' ? lk : (lk.title || lurl)) + ' ↗</a>';
        }).join('') : '') +
        '</div>' +
      '</div>') : '') +


      '')
      ) +

      '<!-- Actions -->' +
      '<div class="jf-actions">' +
        // HIDDEN FOR NOW (user request: "hide this for now" — the Edit Trip Log
        // button). The click handler below stays wired: it is the only door to the
        // archived write-back, and removing it here rather than deleting the
        // branch means bringing the button back is a one-line revert, not a
        // reintroduction of the seam.
        '' +
        // Plan similar trip (user request — replaces the footer's duplicate
        // Copy CTA; the drawer header still copies the same text). Opens the
        // Trip Designer seeded from the trip this summary describes.
        // …and only once the trip is OVER: a running trip owns this summary, so
        // offering to plan another one under it is a second, competing action.
        (!_activeTripRunning
          ? '<button type="button" class="jf-btn jf-btn-plan" data-jfs-action="plan-similar">🔁 ' + _esc(_jfT('widget.journal.planSimilar', 'Plan similar trip')) + '</button>'
          : '') +
        // Export PDF works for EVERY summary state (user request: the same
        // export affordance the archived trip had now applies to live
        // summaries + the finish preview). Delete stays history-only.
        // The standalone Export Journal + Share buttons were removed
        // (user request 2026-09) — Export PDF is the single export path.
        '<button type="button" class="jf-btn jf-btn-export" data-jfs-action="export-pdf">🖨️ Export PDF</button>' +
        ((isHistorical && !_onCanvas) ? '<button type="button" class="jf-btn jf-btn-muted" data-jfs-action="delete-trip">🗑️ Delete Trip</button>' : '') +
      '</div>' +
    '</div>' +
  '</div>';

  slotEl.innerHTML = html;

  // GEAR CARE TICKS. Delegated from the slot, installed once: every press
  // re-mounts the widget to repaint the plan, so a listener per row would be a
  // listener more on each tick. The last props are remembered on the slot
  // because the handler outlives this mount and needs the trip it is about.
  if (slotEl) {
    slotEl.__jfLastProps = props;
    if (typeof slotEl.addEventListener === 'function' && !slotEl.__jfCareWired) {
      slotEl.__jfCareWired = true;
      slotEl.addEventListener('click', function (ev) {
        var t = ev && ev.target;
        if (!t || typeof t.closest !== 'function') return;
        var host = t.closest('[data-jfc-care]');
        if (!host) return;
        // Open/close a care item. Done IN PLACE (no remount): the disclosure is
        // pure presentation, and the open set is remembered so a tick's repaint
        // keeps the item open.
        var toggle = t.closest('[data-jfc-care-toggle]');
        if (toggle) {
          var tId = toggle.getAttribute('data-jfc-care-toggle') || '';
          var nowOpen = toggle.getAttribute('aria-expanded') !== 'true';
          if (tId) _jfCareOpen[tId] = nowOpen;
          toggle.setAttribute('aria-expanded', nowOpen ? 'true' : 'false');
          var sec = toggle.parentNode;
          var cbody = sec && sec.querySelector ? sec.querySelector('.jfd-care-body') : null;
          if (cbody) {
            if (nowOpen) cbody.removeAttribute('hidden');
            else cbody.setAttribute('hidden', '');
          }
          var chev = toggle.querySelector ? toggle.querySelector('.jfd-care-chev') : null;
          if (chev) chev.textContent = nowOpen ? '\u25BE' : '\u25B8';
          return;
        }
        var reset = t.closest('[data-jfc-care-reset]');
        var step = reset ? null : t.closest('[data-jfc-care-step]');
        if (!reset && !step) return;
        var key = host.getAttribute('data-jfc-care') || 'current';
        try {
          if (reset) gcCareClearDone(key);
          else gcCareSetDone(key, step.getAttribute('data-jfc-care-step') || '',
            step.getAttribute('aria-pressed') !== 'true');
        } catch (_) { return; /* the store refused — leave the plan as it was */ }
        mountJournalFull(slotEl, Object.assign({}, slotEl.__jfLastProps || {}, { tab: 'care' }));
      });
    }
  }

  // Tab switching (historical Trip Details: Briefing / Gear Packed / Journal)
  if (isHistorical) {
    var tabBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfd-tab]') : [];
    for (var tb = 0; tb < tabBtns.length; tb++) {
      (function (tbtn) {
        if (tbtn && tbtn.addEventListener) {
          tbtn.addEventListener('click', function () {
            var target = tbtn.getAttribute('data-jfd-tab') || 'briefing';
            _jfHistTab = target;
            mountJournalFull(slotEl, Object.assign({}, props, { tab: target }));
          });
        }
      })(tabBtns[tb]);
    }
  }

  // Day Pill Switching. Live trip: remember the day (a user choice). ARCHIVED
  // trip (Trip Details from History): view-only — `state` is the LIVE trip's
  // journal, so persisting here wrote the browsed archived day into the current
  // session's journal, and the live journal then opened on a day the user
  // picked while looking at a closed one.
  var pillBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfs-day]') : [];
  for (var pb = 0; pb < pillBtns.length; pb++) {
    (function(btn) {
      if (btn && btn.addEventListener) {
        btn.addEventListener('click', function() {
          var target = btn.getAttribute('data-jfs-day');
          if (target) {
            if (!isHistorical) {
              state.activeDay = target;
              _saveState(state);
            }
            mountJournalFull(slotEl, Object.assign({}, props, { activeDay: target }));
          }
        });
      }
    })(pillBtns[pb]);
  }

  // Per-day Briefing tabs (user request 2026-09): the Briefing tab's day
  // pills remount with a dedicated briefDay prop (independent of the
  // journal tab's activeDay) — the forecast card narrows to that day and a
  // Day Detail card adds that day's distance/duration/lunar. "__all" (or
  // no prop) returns to the full multi-day view.
  var bdayBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfd-bday]') : [];
  for (var bb = 0; bb < bdayBtns.length; bb++) {
    (function (btn) {
      if (btn && btn.addEventListener) {
        btn.addEventListener('click', function () {
          var target = btn.getAttribute('data-jfd-bday');
          var next = Object.assign({}, props, { tab: props.tab || 'briefing' });
          next.briefDay = target || null;
          mountJournalFull(slotEl, next);
        });
      }
    })(bdayBtns[bb]);
  }

  // Collapsible read-only sections (user request): tapping a section head
  // collapses/expands the body so a long multi-day summary doesn't dump
  // everything at once. Cards start expanded; the chevron flips closed.
  var collapseBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfs-collapse]') : [];
  for (var cb = 0; cb < collapseBtns.length; cb++) {
    (function (h) {
      if (h && h.addEventListener) {
        h.addEventListener('click', function () {
          var card = h.closest ? h.closest('.jfs-collapsible') : null;
          if (!card) return;
          var collapsed = card.classList.toggle('collapsed');
          h.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        });
      }
    })(collapseBtns[cb]);
  }

  // Wire Edit Button Clicks
  var editBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfs-action="edit"], [data-jfs-action="edit-btn"]') : [];
  for (var eb = 0; eb < editBtns.length; eb++) {
    editBtns[eb].addEventListener('click', function() {
      // An ARCHIVED record is edited through its own copy: the save path replaces
      // that entry, so the editor has to know which entry it is sitting over.
      var editProps = _archiveEditable
        ? Object.assign({}, props, { _archiveEntry: trip })
        : props;
      _mountJournalFullEdit(slotEl, editProps, state, activeDayKey, dayData);
    });
  }

  // Action Buttons
  // The footer copy affordance is RETIRED (it duplicated the header's Copy
  // button, user request) — the drawer header owns copying now.
  var copyHeaderBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="copy"]') : null;
  function handleCopy() {
    var text = '🏔️ ' + tripName + ' — ' + activeDayKey + ' Summary\n' +
      '• Distance: ' + (distNum != null ? distNum + ' km' : '--') + (elevNum != null ? ' (+' + elevNum + 'm)' : '') + '\n' +
      '• Morale: ' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★ ' : '') + (dayData.mood || 'Not set') + '\n' +
      '• Pack Delta: ' + (deltaVal || 'On Plan') + '\n' +
      (notes ? '• Notes: ' + notes : '');
    function _copySuccess() {
      if (copyHeaderBtn) copyHeaderBtn.textContent = '✓ Copied!';
      setTimeout(function() {
        if (copyHeaderBtn) copyHeaderBtn.textContent = '📋 Copy';
      }, 2000);
    }
    function _copyFail() {
      if (copyHeaderBtn) copyHeaderBtn.textContent = '✕ Failed';
      setTimeout(function() {
        if (copyHeaderBtn) copyHeaderBtn.textContent = '📋 Copy';
      }, 2000);
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(_copySuccess, _copyFail);
    } else if (typeof document !== 'undefined' && document.execCommand) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? _copySuccess() : _copyFail();
      } catch (_) { _copyFail(); }
    } else {
      _copyFail();
    }
  }
  if (copyHeaderBtn && copyHeaderBtn.addEventListener) copyHeaderBtn.addEventListener('click', handleCopy);

  // Plan similar trip — the drawer header's Copy stays; this CTA hands the
  // trip over to the designer (seeded) instead of copying it.
  var planBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="plan-similar"]') : null;
  if (planBtn && planBtn.addEventListener) {
    planBtn.addEventListener('click', function () { _jfPlanSimilarTrip(trip); });
  }

  // Export PDF — the SINGLE export path for every summary state (live
  // summary, archived Trip Details, finish preview). Routes through the
  // composed trip-pack print feature (user request 2026-09) so ONE document
  // carries the summary stats page plus ONE page per plugin used during the
  // trip (journal / gear pack / pitch) — each page reuses that plugin's own
  // shared renderer (single source of truth). Falls back to printing the
  // visible summary card when the shared feature isn't available.
  var pdfBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="export-pdf"]') : null;
  if (pdfBtn && pdfBtn.addEventListener) {
    pdfBtn.addEventListener('click', function () {
      var exported = _jfExportTripPackPdf(state, trip);
      if (!exported) {
        try { window.print(); } catch (_) {}
        // Confirmation feedback so the tap isn't silent (the actual PDF save
        // happens in the browser's print dialog).
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('🖨️ Use the print dialog to save as PDF.', 'info');
          }
        } catch (_) {}
      }
    });
  }

  // Delete trip — confirm, remove from every history store, close the
  // details overlay and refresh the history panel beneath.
  var delBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="delete-trip"]') : null;
  if (delBtn && delBtn.addEventListener) {
    delBtn.addEventListener('click', function () {
      var doDelete = function () {
        _jfDeleteHistoricalTrip(trip);
        // A deleted trip is gone for good, so it gets the settling low pair
        // (user request: "when deleting or discarding a trip"). Best-effort and
        // respectful of the master toggle — playSound is a no-op when sound is
        // off. Appended AFTER the deletion, so it never sounds over a throw.
        try {
          if (window.NotificationCenter && typeof window.NotificationCenter.playSound === 'function') {
            window.NotificationCenter.playSound('discard');
          }
        } catch (_) { /* no sound surface — the toast still confirms */ }
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('🗑️ Trip deleted from history.', 'success');
          }
        } catch (_) {}
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
            window.globalRightInspector.closeSubPanel();
          }
        } catch (_) {}
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.refreshActive === 'function') {
            window.globalRightInspector.refreshActive();
          }
        } catch (_) {}
      };
      // Deleting a history trip is destructive and permanent — ALWAYS show a
      // confirmation (user request). Prefer the destructive-styled modal;
      // fall back to the shared confirm dialog (same dialog family, supports
      // the opts-object contract) so a missing helper can never make Delete
      // fire instantly.
      var _confirmMsg = 'Remove "' + (tripName || 'this trip') + '" from your trip history? This cannot be undone.';
      if (typeof window.globalShowDeleteConfirmModal === 'function') {
        window.globalShowDeleteConfirmModal({
          title: 'Delete Trip',
          message: _confirmMsg,
          confirmLabel: 'Delete',
          onConfirm: doDelete
        });
      } else if (typeof window.globalShowConfirmDialogV2 === 'function') {
        window.globalShowConfirmDialogV2({
          title: 'Delete Trip',
          message: _confirmMsg,
          confirmLabel: 'Delete',
          cancelLabel: 'Cancel',
          type: 'danger',
          onConfirm: doDelete
        });
      } else {
        doDelete();
      }
    });
  }

  var closeBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="close"]') : null;
  if (closeBtn && closeBtn.addEventListener) {
    closeBtn.addEventListener('click', function() {
      if (typeof window !== 'undefined' && window.globalRightInspector) {
        // When mounted in a nested sub-panel (HistoryPanel opens trip details
        // via openSubPanel so the history sheet stays open beneath), close
        // ONLY the overlay — never the whole inspector.
        if (typeof window.globalRightInspector.closeSubPanel === 'function') {
          var inside = slotEl.closest ? slotEl.closest('.insp-subpanel-overlay') : null;
          if (inside) {
            try { window.globalRightInspector.closeSubPanel(); return; } catch (_) {}
          }
        }
        if (typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
      }
    });
  }

}

function mountJournalFull(slotEl, props) {
  props = props || {};
  if (!slotEl) return;

  // User request: the Trip Journal Companion (live editing surface) is the
  // journal plugin's surface — with the plugin disabled it must not render
  // (same gate the registry applies to the compact Journal widget slot).
  // HISTORICAL Trip Details (props.trip — HistoryPanel / timeline widget)
  // still renders archived trip data, but WITHOUT the Journal tab (handled
  // in _mountJournalFullSummary).
  var _jrnOn = true;
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      _jrnOn = !!window.globalIsPluginEnabled('journal');
    } else if (typeof window !== 'undefined' && window.localStorage) {
      _jrnOn = window.localStorage.getItem('plugin_journal') !== 'false';
    }
  } catch (_) {}
  // THE SUMMARY IS CORE (user request: the trip recap card "is now the trip
  // summary and it is not related to the journal. it should always be shown").
  // The journal toggle withdraws the JOURNAL surfaces — the live editor, the
  // companion, the Journal tab — never the trip's own record: `slot-summary-at`
  // belongs to the system plugin and its gallery entry says so. This gate
  // blanked every summary mount without a `trip` object (the active trip's own
  // recap), which is why turning the journal off took the whole card away.
  var _isSummaryMount = (props.mode === 'summary' || props.readOnly === true ||
    props.summary === true || !!(props.trip || props.tripObj));
  if (!_jrnOn && !_isSummaryMount) {
    slotEl.innerHTML = '';
    return;
  }
  // Gear Manager plugin off → hide gear section in companion + summary.
  var _gearOn = true;
  try {
    if (typeof window !== 'undefined' && typeof window.globalIsPluginEnabled === 'function') {
      _gearOn = !!window.globalIsPluginEnabled('gearManager');
    } else if (typeof window !== 'undefined' && window.localStorage) {
      _gearOn = window.localStorage.getItem('plugin_gearManager') !== 'false';
    }
  } catch (_) {}

  var state = _readState();
  // A CALLER-SUPPLIED JOURNAL IS THE STATE (the Edit modal's companion over a
  // finished trip). It arrives as `journal`, never as `trip`: `trip` means
  // "render the archived Trip Summary recap" below, and the modal's side column
  // is the journal's own synthesis, not the recap (user report: the side card
  // read "Trip Summary" instead of the Trip Journal Companion).
  if (props.journal && typeof props.journal === 'object' && props.journal.days) {
    state = props.journal;
    try {
      if (typeof window !== 'undefined' && window.JournalService &&
          typeof window.JournalService.migrateJournalState === 'function') {
        var _seededState = window.JournalService.migrateJournalState(props.journal);
        if (_seededState && _seededState.days) state = _seededState;
      }
    } catch (_) { /* the raw state still renders every field it carries */ }
  }
  var activeDayKey = props.activeDay || state.activeDay || 'D0';
  // Historical trips (props.trip/tripObj — Trip Details from HistoryPanel)
  // carry their OWN per-day journal in trip.days. Default the visible day
  // to the archived trip's first day when the live-state day isn't part of
  // the archived journal (live state may be empty or another trip's).
  var _histTrip = props.trip || props.tripObj || null;
  if (_histTrip && _histTrip.days && typeof _histTrip.days === 'object' &&
      !Array.isArray(_histTrip.days) && !props.activeDay) {
    var _tkeys = Object.keys(_histTrip.days);
    if (_tkeys.length && !_histTrip.days[activeDayKey]) activeDayKey = _tkeys[0];
  }
  var dayData = (state.days && state.days[activeDayKey]) || {};
  // THE RECORD IS THE DAY SOURCE WHEN ONE IS PASSED (user report: the wrap
  // card's journal opened blank). A finished trip's live journal is cleared at
  // finish, so `state.days[activeDayKey]` is empty and BOTH mounts — the editor
  // and the summary — came up with nothing even though the archived ENTRY
  // carries its own per-day log. The record wins per field, the same merge the
  // summary does further down.
  if (_histTrip && _histTrip.days && typeof _histTrip.days === 'object' && !Array.isArray(_histTrip.days)) {
    var _recDay = _histTrip.days[activeDayKey];
    if (_recDay && typeof _recDay === 'object') {
      var _mergedDay = {};
      for (var _sdk in dayData) { if (Object.prototype.hasOwnProperty.call(dayData, _sdk)) _mergedDay[_sdk] = dayData[_sdk]; }
      for (var _rdk in _recDay) { if (Object.prototype.hasOwnProperty.call(_recDay, _rdk)) _mergedDay[_rdk] = _recDay[_rdk]; }
      dayData = _mergedDay;
    }
  }

  // ── Edit Mode ──
  if (props.mode === 'edit') {
    _mountJournalFullEdit(slotEl, Object.assign({}, props, { _gearOn: _gearOn }), state, activeDayKey, dayData);
    return;
  }

  // ── Summary / Read-Only Mode ──
  if (props.mode === 'summary' || props.readOnly === true || props.summary === true || props.trip || props.tripObj) {
    _mountJournalFullSummary(slotEl, Object.assign({}, props, { _gearOn: _gearOn }), state, activeDayKey, dayData);
    return;
  }

  var title = dayData.title || (activeDayKey + ' — Daily Log');
  var tripName = state.tripName || title;
  var ratingVal = Number(dayData.rating) || 0;

  var distNum = _formatNumber(dayData.distance);
  var elevNum = _formatNumber(dayData.elevation);
  var movingNum = _formatNumber(dayData.movingTime);
  var waterNum = _formatNumber(dayData.waterConsumed);
  var electroNum = _formatNumber(dayData.electrolytes);
  var calNum = _formatNumber(dayData.nutritionCalories);
  var protNum = _formatNumber(dayData.nutritionProtein);
  var foodNum = _formatNumber(dayData.nutritionFoodKg);
  var deltaVal = _calculateDelta(dayData.plannedWeight, dayData.actualWeight);

  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  var links = Array.isArray(dayData.links) ? dayData.links : [];
  var notes = dayData.notes || '';

  var status = _evaluateSectionsStatus(dayData, _gearOn);
  var pct = Math.round((status.completedCount / status.total) * 100);

  var html = '<div class="jf-card journal-full-widget">' +
    '<!-- Header with Active Day & Progress Badge -->' +
    '<div class="jf-header">' +
      '<div class="jf-header-left">' +
        '<span class="emoji">📓</span>' +
        '<h3 class="title">Trip Journal Companion</h3>' +
      '</div>' +
      '<div style="display:flex; gap:6px; align-items:center;">' +
        '<span class="jf-badge ' + (status.completedCount === status.total ? 'success' : (status.completedCount > 0 ? '' : 'warning')) + '">' +
          status.completedCount + '/' + status.total + ' logged' +
        '</span>' +
        '<span class="jf-badge">' + _esc(_jfDayLabel(activeDayKey, _jfZeroBasedDayKeys(Object.keys(state.days || {})))) + '</span>' +
      '</div>' +
    '</div>' +

    '<!-- Progress Bar -->' +
    '<div class="jf-progress-box">' +
      '<div class="jf-progress-head">' +
        '<span>Day Readiness</span>' +
        '<span>' + pct + '%</span>' +
      '</div>' +
      '<div class="jf-progress-bar-wrap">' +
        '<div class="jf-progress-bar-fill" style="width:' + pct + '%;"></div>' +
      '</div>' +
    '</div>' +

    '<!-- Quick-Jump Chromatic Section Tags -->' +
    '<div class="jf-section-pills" id="jf-section-pills-wrap">';

  for (var i = 0; i < status.items.length; i++) {
    var item = status.items[i];
    html += '<button type="button" class="jf-sec-pill ' + (item.done ? 'done' : '') + '" data-jump-sec="' + item.id + '">' +
      '<span class="jf-sec-pill-dot" style="background:' + item.chroma + ';"></span>' +
      '<span>' + item.num + '. ' + item.label + '</span>' +
      (item.done ? '<span>✓</span>' : '') +
      '</button>';
  }

  html += '</div>' +

    '<!-- Synthesis Stats Grid -->' +
    '<div class="jf-sec-lbl">Active Day Synthesis</div>' +
    '<div class="jf-grid">' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Rating / Mood</div><div class="jf-stat-val accent">' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★ ' : '') + _esc(dayData.mood || 'Not set') + '</div></div>' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Distance & Elev</div><div class="jf-stat-val green">' + (distNum != null ? distNum + ' km' : '--') + (elevNum != null ? ' (+' + elevNum + 'm)' : '') + '</div></div>' +
      (_gearOn !== false ? '<div class="jf-stat-card"><div class="jf-stat-lbl">Gear Delta</div><div class="jf-stat-val ' + (deltaVal ? 'amber' : '') + '">' + (deltaVal ? '⚠️ ' + deltaVal : 'On Plan') + '</div></div>' : '') +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Hydration</div><div class="jf-stat-val green">' + (waterNum != null ? waterNum + ' L' : '--') + (electroNum != null ? ' (' + electroNum + ' tabs)' : '') + '</div></div>' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Nutrition</div><div class="jf-stat-val orange">' + (calNum != null ? calNum + ' kcal' : '--') + (protNum != null ? ' · ' + protNum + ' g' : '') + (foodNum != null ? ' · ' + foodNum + ' kg' : '') + '</div></div>' +
    '</div>' +

    '<!-- Recent Moments Feed -->' +
    '<div class="jf-sec-lbl">Moments (' + moments.length + ')</div>' +
    '<div class="jf-moments-list" id="jf-moments-list-el">';

  if (!moments.length) {
    html += '<div class="jf-moment-row" style="color:var(--text-tertiary,#64748b); font-style:italic;">No moments logged for this day yet.</div>';
  } else {
    for (var mIdx = 0; mIdx < moments.length; mIdx++) {
      var m = moments[mIdx];
      html += '<div class="jf-moment-row">' +
        '<span>' + _esc(m.icon || '📍') + ' ' + _esc(m.text || '') + _jfMomentMeta(m) + '</span>' +
        '<span class="jf-moment-time">' + _esc(m.time || '') + '</span>' +
        '</div>';
    }
  }

  html += '</div>';

  if (notes) {
    html += '<div class="jf-sec-lbl">Field Reflections Preview</div>' +
      '<div class="jf-notes-wrap">"' + _esc(notes.length > 100 ? notes.substring(0, 100) + '…' : notes) + '"</div>';
  }

  // User request: the companion no longer offers Finish Trip — completing
  // the trip lives with the Active Trip hero CTA and the Wrap hub, so the
  // journal surfaces stay focused on logging (Copy stays as the share
  // affordance).
  html += '<!-- Companion Actions -->' +
    '<div class="jf-actions jf-actions-row">' +
      '<button type="button" class="jf-btn jf-btn-secondary" data-jf-action="copy-day-summary">📋 Copy to Clipboard</button>' +
      '<button type="button" class="jf-export-btn" id="jf-export-btn">📤 Export journal</button>' +
    '</div>' +
    '</div>';

  slotEl.innerHTML = html;

  // ── WIRING & INTERACTION ──────────────────────────────────────────

  // Section Jump Click -> Scrolls main canvas and expands target section
  if (slotEl.querySelectorAll) {
    slotEl.querySelectorAll('[data-jump-sec]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        // ONE jump implementation (see _jfJumpToSection) — a host that opens
        // this panel at a section and a user tapping a pill must land the same
        // way, expands-and-flashes included.
        _jfJumpToSection(btn.getAttribute('data-jump-sec'));
      });
    });
  }

  if (slotEl.querySelector) {
    // Copy Day Summary to Clipboard
    var copyBtn = slotEl.querySelector('[data-jf-action="copy-day-summary"]');
    if (copyBtn && copyBtn.addEventListener) {
      copyBtn.addEventListener('click', function () {
        var text = '📓 ' + (state.tripName ? state.tripName + ' — ' : '') + activeDayKey + ' Summary\n' +
          '• Rating / Vibe: ' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★ ' : '') + (dayData.mood || 'Not set') + '\n' +
          '• Distance & Elev: ' + (distNum != null ? distNum + ' km, +' + (elevNum || 0) + 'm' : 'Not set') + '\n' +
          '• Gear Weight Delta: ' + (deltaVal || 'On Plan') + '\n' +
          '• Water & Electrolytes: ' + (waterNum != null ? waterNum + ' L' : 'Not set') + (electroNum != null ? ' (' + electroNum + ' tabs)' : '') + '\n' +
          '• Key Moments (' + moments.length + '):\n' +
          (moments.length > 0 ? moments.map(function (m) { return '  - ' + (m.icon || '📍') + ' ' + m.text + ' (' + (m.time || '') + ')'; }).join('\n') : '  - None logged') + '\n' +
          (notes ? '• Notes: ' + notes + '\n' : '');

        function _ok() {
          copyBtn.textContent = '✓ Summary Copied!';
          setTimeout(function () { copyBtn.textContent = '📋 Copy to Clipboard'; }, 1800);
        }
        function _fail() {
          copyBtn.textContent = '✕ Copy failed';
          setTimeout(function () { copyBtn.textContent = '📋 Copy to Clipboard'; }, 1800);
        }

        if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(_ok, _fail);
        } else if (typeof document !== 'undefined' && document.execCommand) {
          try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            var ok = document.execCommand('copy');
            document.body.removeChild(ta);
            ok ? _ok() : _fail();
          } catch (_) { _fail(); }
        } else {
          _fail();
        }
      });
    }

    // Export journal — full-journal PDF via the shared print feature
    // (js/print-export.mjs); the plain-text download stays as the fallback and
    // carries the WHOLE journal (every day), through the same serializer the
    // edit-modal export uses.
    var exportBtn = slotEl.querySelector('#jf-export-btn');
    if (exportBtn && exportBtn.addEventListener) {
      exportBtn.addEventListener('click', function () {
        // Pass the archived trip through when present so the PDF header can
        // carry its real name / description / cover photo / tags / pitch.
        if (!_jfExportJournalPdf(state, _histTrip)) {
          _jfDownloadJournalText(state, _histTrip);
        }
      });
    }
  }

  // Opened AT a section (props.jumpSec): reuse the pills' own jump, deferred by
  // a frame so the panel's show transition has committed its layout —
  // scrollIntoView against a host that is still animating in scrolls to where
  // the section is about to be, not where it is.
  if (props && props.jumpSec) {
    var _jfJump = function () { _jfJumpToSection(props.jumpSec); };
    try {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(_jfJump);
      else setTimeout(_jfJump, 0);
    } catch (_) { _jfJump(); }
  }
}

// Build the display-ready FULL-journal payload for the shared print-export
// feature (PrintExport.openJournalPdf): every day that holds any content,
// mapped to { title, rows, notes, moments, tags } with the widget's own
// unit formatters. Archived Trip Details pass trip.days (props.trip); the
// live journal surfaces pass the journal state.
function _jfJournalDayTitle(key) {
  var m = /^D(\d+)$/.exec(String(key || ''));
  if (m) return 'Day ' + (parseInt(m[1], 10) + 1);
  var n = /^day[-_]?(\d+)$/i.exec(String(key || ''));
  if (n) return 'Day ' + n[1];
  return String(key || 'Day');
}

// The ONE resolver for a journal render (PDF payload and plain-text export):
// which day map to read, what the trip is called, the trip start the day
// labels offset from, and the day keys in calendar order. Archived Trip
// Details carry their own days + name; the live journal surfaces read the
// journal state. Extracted so the two exports can never disagree about which
// days exist or what the record is titled.
function _jfJournalDaySource(state, trip) {
  var mp = (trip && trip.missionParams && typeof trip.missionParams === 'object') ? trip.missionParams : (trip || {});
  var days = null;
  var name = '';
  if (trip && trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
    days = trip.days;
    // Archived entries store the user's name in title/name (journal tripName
    // wins at archive time); fall back to activity / place label.
    name = String(trip.title || trip.name || trip.tripName || trip.activity || trip.locationName || mp.activity || '');
  } else if (state && state.days && typeof state.days === 'object') {
    days = state.days;
    name = String((state && state.tripName) || '');
  }
  var startRaw = '';
  try {
    if (window.JournalService && typeof window.JournalService.readTripStartRaw === 'function') {
      startRaw = window.JournalService.readTripStartRaw(trip);
    }
  } catch (_) { startRaw = ''; }
  var keys = [];
  if (days) {
    keys = Object.keys(days);
    keys.sort(function (a, b) {
      var na = parseInt(String(a).replace(/^D/, ''), 10);
      var nb = parseInt(String(b).replace(/^D/, ''), 10);
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return String(a) < String(b) ? -1 : (String(a) > String(b) ? 1 : 0);
    });
  }
  return { days: days || {}, name: name, startRaw: startRaw, keys: keys };
}

function _jfJournalPdfPayload(state, trip) {
  // mp: the plan snapshot the archived entry embeds (missionParams), else the
  // entry itself — still read here for the pitch snapshot below.
  var mp = (trip && trip.missionParams && typeof trip.missionParams === 'object') ? trip.missionParams : (trip || {});
  var src = _jfJournalDaySource(state, trip);
  var daysSrc = src.days;
  var nameSrc = src.name;
  var keys = src.keys;
  var startRaw = src.startRaw;
  // Trip-level metadata for the PDF header (user request): the real trip
  // name, its description, the cover photo link, trip tags, and the pitch &
  // camp snapshot (archived trip.pitch / missionParams.pitch — score +
  // factors + recommended departure). Live journal state carries
  // tripName/tripDesc/tripPhotoUrl; per-day tags are aggregated when no
  // trip-level tag list exists.
  var tripName = nameSrc || (state && state.tripName) || (trip && (trip.title || trip.name || trip.tripName || trip.activity)) || 'Trip Journal';
  var tripDesc = (trip && (trip.desc || trip.description)) || (state && state.tripDesc) || '';
  var tripPhoto = (trip && (trip.photoUrl || trip.coverPhoto || trip.photo)) || (state && state.tripPhotoUrl) || '';
  var tripTags = [];
  if (trip && Array.isArray(trip.tags)) tripTags = trip.tags.slice();
  if (state && Array.isArray(state.tripTags)) tripTags = tripTags.concat(state.tripTags);
  var pitchSnap = (trip && trip.pitch && typeof trip.pitch === 'object') ? trip.pitch
    : (mp.pitch && typeof mp.pitch === 'object' ? mp.pitch : null);
  var pitch = null;
  if (pitchSnap) {
    var pScore = (typeof pitchSnap.score === 'number') ? pitchSnap.score : null;
    var pTmp = (typeof pitchSnap.temp === 'number') ? pitchSnap.temp : null;
    var pWind = (typeof pitchSnap.wind === 'number') ? pitchSnap.wind : null;
    var pRain = (typeof pitchSnap.rain === 'number') ? pitchSnap.rain : null;
    var pDepart = pitchSnap.recommendedDeparture || pitchSnap.bestDeparture || null;
    if (pScore != null || pTmp != null || pWind != null || pRain != null || pDepart) {
      pitch = { score: pScore, temp: pTmp, wind: pWind, rain: pRain, depart: pDepart };
    }
  }
  // Feature gating for the journal PDF (user request): a plugin the trip never
  // ran must not put its answers in the export. Pitch and Gear are the two the
  // report composes from OTHER surfaces' data (the pitch guide's snapshot, the
  // gear pack's weights), so with those plugins off the section is noise. The
  // Weather and Crew rows stay: those are the user's own field notes, and a
  // journal export that silently drops what someone wrote is worse than an
  // extra row. The trip-pack export gates whole PAGES on the same rule; this is
  // the same rule one level down.
  var pitchOn = _jfPluginEnabled('pitch');
  var gearOn = _jfPluginEnabled('gearManager');

  var days = [];
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var d = (daysSrc && daysSrc[k]) || {};
    if (typeof d !== 'object' || d === null) d = {};
    var rows = [];
    if (d.title) rows.push(['Title', String(d.title)]);
    if (d.mood) rows.push(['Mood', String(d.mood)]);
    var rt = _formatNumber(d.rating);
    if (rt !== null) rows.push(['Rating', rt.toFixed(1) + ' / 5']);
    var dv = _formatUnit(d.distance, 'km', '');
    if (dv) rows.push(['Distance', dv]);
    var ev = _formatElevation(d.elevation, '');
    if (ev) rows.push(['Elevation', ev]);
    var mv = _formatTime(d.movingTime, '');
    if (mv) rows.push(['Moving time', mv]);
    var sv = _formatUnit(d.sleep, 'h', '');
    if (sv) rows.push(['Sleep', sv]);
    var nv = _formatUnit(d.energy, '%', '');
    if (nv) rows.push(['Energy', nv]);
    if (d.crewMorale) rows.push(['Crew morale', String(d.crewMorale)]);
    var wv = _formatUnit(d.waterConsumed, 'L', '');
    if (wv) rows.push(['Water', wv]);
    var xv = _formatUnit(d.electrolytes, 'tabs', '');
    if (xv) rows.push(['Electrolytes', xv]);
    var cv = _formatUnit(d.nutritionCalories, 'kcal', '');
    if (cv) rows.push(['Calories', cv]);
    var ptn = _formatUnit(d.nutritionProtein, 'g', '');
    if (ptn) rows.push(['Protein', ptn]);
    var fdv = _formatUnit(d.nutritionFoodKg, 'kg', '');
    if (fdv) rows.push(['Food weight', fdv]);
    if (gearOn) {
      var pv = _formatUnit(d.actualWeight != null ? d.actualWeight : d.actualPackWeight, 'kg', '');
      if (pv) rows.push(['Pack weight', pv]);
    }
    // The day's WEATHER, planned and actual, in one place (user request: "we
    // need to export the conditions per each day"). The predicted rows are what
    // the trip was planned for; the actual rows are what happened — both are
    // per-day facts the paper copy needs.
    // The FORECAST, through the ONE resolver (`_jfWeatherForDay`): the day's own
    // predicted rows first, then the record's per-day weather, then the plan's
    // per-day forecast, then the snapshot/flat fields. Reading `d.predicted*`
    // alone exported NOTHING for a trip whose forecast lived in the archived
    // record rather than in the journal day — a paper report of a trip that HAD
    // a forecast (user request: "carry the trip forecast into … the PDF
    // export"). The actual rows take the same door for the same reason.
    var wf = _jfWeatherForDay(trip, mp, d, k);
    if (wf.condP) rows.push(['Forecast conditions', String(wf.condP)]);
    var fcLo = _formatUnit(wf.loP, '°C', '');
    if (fcLo) rows.push(['Forecast low', fcLo]);
    var fcHi = _formatUnit(wf.hiP, '°C', '');
    if (fcHi) rows.push(['Forecast high', fcHi]);
    if (wf.condA) rows.push(['Conditions', String(wf.condA)]);
    var tLo = _formatUnit(wf.loA, '°C', '');
    if (tLo) rows.push(['Night low', tLo]);
    var tHi = _formatUnit(wf.hiA, '°C', '');
    if (tHi) rows.push(['Day high', tHi]);
    if (pitchOn) {
      if (d.pitchGround) rows.push(['Ground comfort', String(d.pitchGround)]);
      if (d.pitchWind) rows.push(['Wind shelter', String(d.pitchWind)]);
      if (d.pitchNoise) rows.push(['Night noise', String(d.pitchNoise)]);
      if (d.pitchSleep) rows.push(['Night sleep', String(d.pitchSleep)]);
    }
    var notes = d.notes ? String(d.notes) : '';
    var moments = Array.isArray(d.moments) ? d.moments : [];
    var tags = Array.isArray(d.tags) ? d.tags : [];
    var extraNotes = [];
    if (d.crewNotes) extraNotes.push(['Crew notes', String(d.crewNotes)]);
    if (gearOn && d.gearNotes) extraNotes.push(['Gear notes', String(d.gearNotes)]);
    if (d.weatherNotes) extraNotes.push(['Weather notes', String(d.weatherNotes)]);
    if (d.hydrationNotes) extraNotes.push(['Hydration notes', String(d.hydrationNotes)]);
    if (pitchOn && d.pitchNotes) extraNotes.push(['Pitch notes', String(d.pitchNotes)]);
    if (!rows.length && !notes && !moments.length && !tags.length && !extraNotes.length) continue;
    days.push({
      title: _jfJournalDayTitle(k),
      // The day's calendar date ('Sat 19') as the PDF day pill — the same
      // fact the day nav shows, from the same seam (see JournalService
      // .dayDateLabel). Blank when the trip carries no start.
      meta: _jfDayDateMeta(k, startRaw),
      rows: rows,
      notes: notes,
      moments: moments,
      tags: tags,
      extraNotes: extraNotes
    });
  }
  // Aggregate unique per-day tags when no trip-level tag list exists, so
  // the PDF header still shows the tags the user applied across days.
  var allTags = tripTags.slice();
  if (!allTags.length) {
    var seen = {};
    for (var ti = 0; ti < days.length; ti++) {
      var dTags = days[ti].tags || [];
      for (var tj = 0; tj < dTags.length; tj++) {
        var tg = String(dTags[tj]).trim();
        if (tg && !seen[tg]) { seen[tg] = true; allTags.push(tg); }
      }
    }
  }
  return {
    tripName: tripName,
    sub: days.length + ' day' + (days.length === 1 ? '' : 's'),
    days: days,
    desc: tripDesc,
    photo: tripPhoto,
    tags: allTags,
    pitch: pitchOn ? pitch : null
  };
}

/** The PDF day-pill date for a stored day key, through the shared seam. */
function _jfDayDateMeta(dayKey, startRaw) {
  try {
    if (typeof window !== 'undefined' && window.JournalService &&
        typeof window.JournalService.dayDateLabel === 'function') {
      return window.JournalService.dayDateLabel(dayKey, startRaw) || '';
    }
  } catch (_) { /* no bridge → no date pill */ }
  return '';
}

// Export the FULL journal through the shared print-to-PDF feature. Returns
// true when the print window opened; false means the caller should fall
// back to the per-day text download.
// Build the display-ready mission object for the composed trip-pack PDF
// (summary stats + per-plugin pages). Prefers the archived trip when present
// (its real distance/ascent/days/totalList), else the live journal state.
// Normalize a trip duration into a positive number of days (numeric draft
// shape OR the legacy '2 days' label shape) so the composed PDF never
// renders a double-pluralized or fabricated duration (user report: the
// export always said '2 days' even when the trip had no explicit value).
function _jfToDaysNumber(v) {
  if (v === undefined || v === null || v === '') return null;
  var n = Number(v);
  if (isFinite(n) && n > 0) return n;
  var m = String(v).match(/^\s*(\d+(?:\.\d+)?)/);
  if (m) {
    n = Number(m[1]);
    if (isFinite(n) && n > 0) return n;
  }
  return null;
}

// ── Hydration & Nutrition page data (user request 2026-10) ──────────────────
// "Active Trip → Export PDF … it seems not to include the hydration and
// nutrition." The pack had pages for the journal, the gear, the pitch and the
// load map, and nothing that said how much water and food the trip has to
// carry — even though the Active Trip estimates exactly that.
//
// The numbers are the PLANNER'S, not this module's: `calculateScenario` over the
// draft (the same call the panel, the compact card and the widgets make) and the
// picks read through `MealLibrary` under the store's own `surfaceTripKey`. Two
// consequences worth stating: a scenario carrying a `warning` measured nothing
// (the engine answers a missing nutrition config with zeros), so it returns null
// rather than printing "0 kcal a day" as a requirement; and a page with no
// picks still prints, because the daily targets are the requirement the user
// asked about.
function _jfHydrationPayload(trip) {
  if (typeof window === 'undefined') return null;
  // THE FINISHED TRIP'S OWN RECORD FIRST (user report: the export PDF must carry
  // the trip's meals and its hydration & nutrition data). Both seams below are
  // keyed by the CURRENT trip, so on an archived one they answered with the next
  // trip's plan — or nothing — and the printed page either lost the section or
  // described a different trip. `trip.review.hnp` is what the finish path
  // captured from these same seams, while they still described THIS trip.
  var rec = (trip && trip.review && trip.review.hnp && typeof trip.review.hnp === 'object')
    ? trip.review.hnp : null;
  var scen = (rec && rec.scenario && typeof rec.scenario === 'object' && !rec.scenario.warning)
    ? rec.scenario : null;
  if (!scen) {
    var calc = window.HydrationScenarioCalculator;
    if (!calc || typeof calc.calculate !== 'function' || typeof calc.tripDraftScenario !== 'function') return null;
    try { scen = calc.calculate(calc.tripDraftScenario(trip || {})); } catch (_) { return null; }
  }
  if (!scen || scen.warning) return null;
  var meals = [];
  if (rec && Array.isArray(rec.meals) && rec.meals.length) {
    for (var rr = 0; rr < rec.meals.length; rr++) {
      var rm = rec.meals[rr] || {};
      if (!rm.name) continue;
      meals.push({
        name: String(rm.name),
        servings: Number(rm.servings) || 1,
        kcal: Number(rm.kcal) || 0,
        grams: Number(rm.grams) || 0,
        icon: String(rm.icon || '')
      });
    }
    return { scenario: scen, meals: meals };
  }
  var M = window.MealLibrary;
  if (M && typeof M.surfaceTripKey === 'function' && typeof M.getSelection === 'function'
      && typeof M.listLibrary === 'function') {
    var key = '';
    try { key = M.surfaceTripKey(trip || {}); } catch (_) { key = ''; }
    var chosen = key ? (M.getSelection(key) || {}) : {};
    var lib = [];
    try { lib = M.listLibrary() || []; } catch (_) { lib = []; }
    var byId = {};
    for (var i = 0; i < lib.length; i++) {
      if (lib[i] && lib[i].id) byId[String(lib[i].id)] = lib[i];
    }
    var ids = Object.keys(chosen);
    for (var n = 0; n < ids.length; n++) {
      var servings = Number(chosen[ids[n]]) || 0;
      if (servings <= 0) continue;
      var entry = byId[String(ids[n])];
      if (!entry) continue;
      var name = String((entry.en && entry.en.name) ? entry.en.name : (entry.name || ''));
      if (!name) continue;
      meals.push({
        name: name,
        servings: servings,
        // The planner's own per-serving fields (`_kcalOf` / `_gramsOf`), so the
        // printed kcal is the kcal the plan was ranked on.
        kcal: Number(entry.kcal) || 0,
        grams: Number(entry.grams) || 0,
        // The icon, the id and the ingredient lines travel with the pick so the
        // summary's HNP tab can list the meal and derive its shopping lines
        // from THIS read rather than a second, separately-keyed store lookup.
        id: String(ids[n]),
        icon: entry.icon || '',
        ingredients: (entry.en && Array.isArray(entry.en.ingredients))
          ? entry.en.ingredients.slice()
          : (Array.isArray(entry.ingredients) ? entry.ingredients.slice() : [])
      });
    }
  }
  return { scenario: scen, meals: meals };
}

function _jfPackMission(state, trip) {
  var mp = (trip && trip.missionParams && typeof trip.missionParams === 'object') ? trip.missionParams : (trip || {});
  var jState = state || {};
  // The designer auto-generates placeholder names ("Leisurely Walk
  // Weekend") when the user never types one — the tripNameAuto marker lets
  // the PDF skip them and fall through to the real name / activity / place
  // (user report: the export titled itself with the made-up adjective
  // phrase instead of the trip's name or the right activity).
  var autoNamed = (trip && trip.tripNameAuto === true) || (jState.tripNameAuto === true);
  // `tripName` is the name a DRAFT-shaped subject carries (the active trip's
  // own draft, which the AT export hands in) — without it the PDF fell through
  // to the activity ("hike") whenever the journal had not been named yet.
  var name = (!autoNamed && (trip && (trip.title || trip.name || trip.tripName))) || (!autoNamed && jState.tripName) || mp.activity || '';
  var origin = (trip && trip.origin) || mp.origin || mp.cityInput || '';
  var destination = (trip && trip.destination) || mp.destination || '';
  // The trip's own distance through the one resolver; `mp.distance` is a DIFFERENT
  // record (the designer draft), so it stays this site's own fallback — the seam
  // resolves one record's alias family, it does not merge two records.
  var distance = _jfwTripKm(trip, null) != null
    ? _jfwTripKm(trip, null)
    : (mp.distance != null ? mp.distance : null);
  var ascent = (trip && (trip.ascent != null ? trip.ascent : trip.elevationGain)) != null
    ? (trip.ascent != null ? trip.ascent : trip.elevationGain)
    : (mp.ascent != null ? mp.ascent : null);
  var days = _jfToDaysNumber(trip && (trip.durationDays != null ? trip.durationDays : trip.duration));
  if (days == null) days = _jfToDaysNumber(mp.durationDays);
  if (days == null) days = _jfToDaysNumber(mp.duration);
  var totalList = (trip && Array.isArray(trip.totalList) && trip.totalList.length)
    ? trip.totalList
    : (Array.isArray(mp.totalList) && mp.totalList.length ? mp.totalList : null);
  var weather = (trip && trip.weather) || mp.weather || null;
  var pitchSnap = (trip && trip.pitch && typeof trip.pitch === 'object') ? trip.pitch
    : (mp.pitch && typeof mp.pitch === 'object' ? mp.pitch : null);
  // Hazards/advisories + score deductions ride into the composed PDF so the
  // export NEVER loses the trip's hazards (user report: "we are not
  // exporting hazards!"). The archived entry carries them (see
  // atComposeArchiveEntry); the live report fallback carries them from
  // atBuildExportReport.
  var advisories = (trip && Array.isArray(trip.advisories)) ? trip.advisories
    : (Array.isArray(mp.advisories) ? mp.advisories : null);
  var deductions = (trip && Array.isArray(trip.deductions)) ? trip.deductions
    : (Array.isArray(mp.deductions) ? mp.deductions : null);
  return {
    title: name,
    name: name,
    origin: origin,
    destination: destination,
    activity: (trip && trip.activity) || mp.activity || '',
    distance: distance,
    ascent: ascent,
    durationDays: days,
    // The PDF's score comes from the ONE resolver, not from one field name:
    // `trip.score` alone lost a number stored under `missionParams` or the
    // finish review, and printed no score where the screen showed one.
    score: _jfResolveScore(trip, mp),
    totalList: totalList,
    weather: weather,
    pitch: pitchSnap,
    advisories: advisories,
    deductions: deductions,
    photoUrl: (trip && (trip.photoUrl || trip.coverPhoto || trip.photo)) || jState.tripPhotoUrl || '',
    desc: (trip && (trip.desc || trip.description)) || jState.tripDesc || '',
    tags: (trip && Array.isArray(trip.tags)) ? trip.tags : (Array.isArray(jState.tripTags) ? jState.tripTags : null),
    startDate: (trip && (trip.startDate || trip.startTs)) || mp.startDate || null,
    /* THE CLOCK AND THE ROUTE (user report: the PDF "doesn't export the
       timeline and others either"). `_renderTimeline` prints Start / Weather
       confirmed / Deployed / Completed and `_renderWaypoints` prints the route,
       but this projection only ever handed over `startDate` — so the Timeline
       section printed one row and the Route section never appeared at all,
       however complete the trip. The confirm stamps live on the draft (written
       by atBuildExportReport) or on the archived entry's own record.
       `crew` / `intensity` / `packWeight` / `ulTarget` are the same story in the
       hero: the report shows them, the composed page did not. */
    crew: (trip && trip.crew) || mp.crew || '',
    intensity: (trip && trip.intensity) || mp.intensity || '',
    weight: (trip && trip.weight != null) ? trip.weight
      : ((trip && trip.packWeight != null) ? trip.packWeight
        : ((mp.weight != null) ? mp.weight : null)),
    ulTarget: (trip && trip.ulTarget) || mp.ulTarget || '',
    confirmState: (trip && trip.confirmState) || mp.confirmState || null,
    confirmedAt: (trip && trip.confirmedAt) || mp.confirmedAt || '',
    deployedAt: (trip && trip.deployedAt) || mp.deployedAt || '',
    completedAt: (trip && trip.completedAt) || mp.completedAt || '',
    waypoints: (trip && Array.isArray(trip.waypoints) && trip.waypoints.length) ? trip.waypoints
      : ((mp && Array.isArray(mp.waypoints) && mp.waypoints.length) ? mp.waypoints : null)
  };
}

// Export the FULL trip pack PDF (user request 2026-09): ONE document with
// the summary stats page followed by ONE page per plugin used during the
// trip (journal / gear pack / pitch). Each page reuses the SAME shared
// renderer as that plugin's own export (PrintExport), so every plugin has a
// single source of truth for its PDF. Used by the SUMMARY export button;
// the journal editor/companion keep their journal-only export (_jfExportJournalPdf).
/** Did the exported trip get rained on? Only the trip's own recorded weather
 *  fields decide; a shell in the pack list already asks for membrane care, so a
 *  miss here costs one step, never a wrong one. */
function _jfTripWasWet(trip) {
  var t = trip || {};
  if (t.rain === true || t.wet === true) return true;
  var pct = Number(t.rainPercent);
  if (isFinite(pct) && pct >= 40) return true;
  return /rain|shower|storm|downpour|lluvia|tormenta/.test(String(t.weather || t.forecast || '').toLowerCase());
}

function _jfExportTripPackPdf(state, trip) {
  var payload = _jfJournalPdfPayload(state, trip);
  if (typeof window !== 'undefined' && window.PrintExport) {
    try {
      var opened = false;
      if (typeof window.PrintExport.openTripPackPdf === 'function') {
        var mission = _jfPackMission(state, trip);
        /* The gear page is the PACK's own list — the SAME projection the gear
           summary's standalone export renders (`GearPackCore._getGearItems`,
           the plan ∪ the owned closet, deduped by normalized name). It used to
           read `mission.totalList`, which is the trip RESULT: the page could
           therefore list gear the user never packed, and once that result was
           cleared (a live trip sets it to null) the trip export carried NO gear
           page at all while the gear summary's own export was one button away
           (user request: "the gear summary got an export PDF feature, we need to
           use it and embed the generated pdf into our Export PDF").
           `mission.totalList` stays as the FALLBACK for a caller with no pack of
           its own, so a context that only has a result still prints something. */
        var gear = null;
        // THE TRIP'S PACK, not the closet it was chosen from. `_getGearItems()`
        // is the pack's UNIVERSE (the plan ∪ everything owned), so a page built
        // from it listed gear this trip never carried — the whole gear closet in
        // a trip report (user report: "this works but it is exporting the whole
        // gear closet instead of the packed items"). The checklist is the trip's
        // own answer: its keys are filtered against the universe so each row
        // keeps the weight and category the pack resolved, and each carries its
        // own tick so the page can tag a row that is on the list but not packed.
        try {
          var packState = _gpGetPackedState() || {};
          var universe = _gpGetGearItems() || [];
          // Presence in the CHECKLIST, ticked or not: a row the user added and
          // then unticked is still on the trip's list, and the page tags it
          // "not packed" rather than dropping it. The lookup is by normalized
          // name, because a checklist key and a closet name can differ in
          // punctuation ("Trekking Poles" / "Trekking poles").
          var checklistKeyFor = function (name) {
            if (Object.prototype.hasOwnProperty.call(packState, name)) return name;
            var want = _gpNormGearName(name);
            if (!want) return '';
            for (var ck in packState) {
              if (Object.prototype.hasOwnProperty.call(packState, ck) && _gpNormGearName(ck) === want) return ck;
            }
            return '';
          };
          var onList = [];
          for (var pgi = 0; pgi < universe.length; pgi++) {
            var urow = universe[pgi] || {};
            var uname = urow.name || urow.item || '';
            var ckey = checklistKeyFor(uname);
            if (!ckey) continue;
            var copy = {};
            for (var uk in urow) { if (Object.prototype.hasOwnProperty.call(urow, uk)) copy[uk] = urow[uk]; }
            copy.isPacked = packState[ckey] === true;
            onList.push(copy);
          }
          // ONE ROW PER PLAN BASE ON THE PRINTED PAGE TOO (user report: the PDF
          // listed "Water Carry 1.0L" AND "Water Carry 0.7L" while the meal
          // planner stated one amount). A step appends a new spelling while an
          // older checklist entry survives, and iterating the map printed every
          // amount. The plan's authorship list is appended in write order, so
          // the LAST-authored spelling is the current amount — the same rule the
          // pack's own row resolution uses (`_derivedCarriedRow`), so the page
          // cannot state a different water row than the checklist.
          if (onList.length) {
            var _planOrder = [];
            try { _planOrder = _gpPlanRowNames() || []; } catch (_) { _planOrder = []; }
            var _newestOf = {};
            for (var _poi = 0; _poi < _planOrder.length; _poi++) {
              var _pn = _gpNormGearName(_planOrder[_poi]);
              if (_pn) _newestOf[_pn] = _poi;
            }
            var _baseWinner = {};
            var _collapsed = [];
            var _scoreOf = function (row) {
              var nm = _gpNormGearName(row && (row.name || row.item));
              var at = (nm !== '' && Object.prototype.hasOwnProperty.call(_newestOf, nm)) ? _newestOf[nm] : -1;
              return at * 2 + ((row && row.isPacked === true) ? 1 : 0);
            };
            for (var _oli = 0; _oli < onList.length; _oli++) {
              var _orow = onList[_oli];
              var _obase = _gpPlanBaseKey(String((_orow && (_orow.name || _orow.item)) || ''));
              if (!_obase) { _collapsed.push(_orow); continue; }
              var _at = -1;
              for (var _ci = 0; _ci < _collapsed.length; _ci++) {
                if (_gpPlanBaseKey(String((_collapsed[_ci] && (_collapsed[_ci].name || _collapsed[_ci].item)) || '')) === _obase) { _at = _ci; break; }
              }
              if (_at === -1) { _collapsed.push(_orow); continue; }
              if (_scoreOf(_orow) >= _scoreOf(_collapsed[_at])) _collapsed[_at] = _orow;
            }
            gear = _collapsed;
          }
        } catch (_) { /* no pack store → the result list below */ }
        if (!gear && mission && Array.isArray(mission.totalList) && mission.totalList.length) {
          gear = mission.totalList;
        }
        var pitch = mission && mission.pitch ? mission.pitch : null;
        // Feature gating (user request): only include plugin pages for features
        // that were enabled/shown during the active trip. Follows the same
        // atIsPluginEnabled gate the AT deploy row / tabs use, plus the
        // pitch-specific td_pitch_guide_shown marker.
        var _enabled = typeof window.atIsPluginEnabled === 'function' ? window.atIsPluginEnabled : function () { return true; };
        var jrnPayload = _enabled('journal') ? payload : null;
        var gearPayload = _enabled('gearManager') ? gear : null;
        var pitchShown = false;
        try { pitchShown = typeof window.atPitchGuideShown === 'function' && !!window.atPitchGuideShown(); } catch (_) {}
        var pitchPayload = _enabled('pitch') && pitchShown ? pitch : null;
        /* …and WHERE that gear goes: the Pack Load Map follows the gear page's
           OWN gate, because a map page beside a gear page the trip left out would
           answer a question about a list this document does not contain. `true`
           resolves the payload from the map's module at call time (the same
           bridge the Gear Optimizer's summary prints through), and an empty pack
           resolves to no page rather than to an empty bag. */
        var loadMapPayload = gearPayload ? true : null;
        /* …and WHAT THE PACK CARRIES: the trip's water, food and meal plan. Its
           own plugin owns the answer (`hydrationNutrition`), the same way the
           gear page is gated on the gear pack it describes. */
        var hydrationPayload = _enabled('hydrationNutrition') ? _jfHydrationPayload(trip) : null;
        /* WHAT THE KIT NEEDS WHEN YOU GET HOME. The rules are NOT here: they
           live in js/gear-care.mjs (`window.GearCare`), the same module the
           wrap hub's Gear care card reads — so a printed plan and the screen
           cannot disagree about whether a wet trip needs membrane care. This
           hands over the facts the export already has: the trip, the pack's Own
           names and whether that trip was wet. Gated on the gearManager plugin
           like the gear page it follows: with the pack off there is no kit list
           to care for. */
        var carePayload = null;
        if (gearPayload) {
          var careNames = [];
          try {
            for (var cgi = 0; cgi < gear.length; cgi++) {
              var cgRow = gear[cgi];
              if (cgRow && cgRow.name) careNames.push(String(cgRow.name));
            }
          } catch (_) { careNames = []; }
          carePayload = { draft: trip || mission || {}, gearNames: careNames, wet: _jfTripWasWet(trip || mission) };
        }
        /* …and THE SHEET ITSELF: the hydration panel's own food & water payload
           (meals with recipes, packed state, the shopping split and every logged
           day). `PrintExport` renders it with the same builder the panel's print
           uses, so the PDF's nutrition page IS the panel's sheet instead of a
           thinner second version, and the logged days get their own page (user
           request: "add the consumption log pages to the trip PDF"). Data only:
           the panel owns the stores, this module owns the document. */
        var mealsPayload = null;
        if (_enabled('hydrationNutrition')) {
          try {
            if (typeof window.hnpPrintTripReport === 'function'
              && typeof window.hnpPrintTripReport.payload === 'function') {
              mealsPayload = window.hnpPrintTripReport.payload(trip && (trip.id || trip.tripId || trip.tripKey));
            }
          } catch (_) { mealsPayload = null; }
        }
        opened = window.PrintExport.openTripPackPdf(mission, { journal: jrnPayload, gear: gearPayload, pitch: pitchPayload, loadMap: loadMapPayload, hydration: hydrationPayload, care: carePayload, meals: mealsPayload });
      }
      if (!opened && typeof window.PrintExport.openJournalPdf === 'function') {
        opened = window.PrintExport.openJournalPdf(payload);
      }
      if (opened) {
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('🖨️ Use the print dialog to save as PDF.', 'info');
          }
        } catch (_) {}
        return true;
      }
    } catch (_) { /* fall back to the text download */ }
  }
  return false;
}

function _jfExportJournalPdf(state, trip) {
  var payload = _jfJournalPdfPayload(state, trip);
  if (typeof window !== 'undefined' && window.PrintExport
      && typeof window.PrintExport.openJournalPdf === 'function') {
    try {
      var opened = window.PrintExport.openJournalPdf(payload);
      if (opened) {
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('🖨️ Use the print dialog to save as PDF.', 'info');
          }
        } catch (_) {}
        return true;
      }
    } catch (_) { /* fall back to the text download */ }
  }
  return false;
}

// The ONE plain-text journal serializer, shared by both text export sites (the
// full editor and the Edit Journal modal). It renders EVERY day the journal
// holds, not just the day the user happens to be looking at: "Export journal"
// means the record, and a user report on the earlier per-day body was that the
// 4 days they had logged came out as one. Day blocks come from the same
// `_jfJournalDaySource` resolver the PDF payload reads, so text and PDF can
// never disagree about which days exist or what the trip is called.
//
// Returns '' when the journal has no readable day content at all; the caller
// falls back to nothing rather than downloading an empty shell.
function _exportJournalTextFull(state, trip) {
  var src = _jfJournalDaySource(state, trip);
  var lines = [];
  var name = src.name || 'Trip Journal';
  lines.push('Trip Journal — ' + name);
  var range = _jfJournalDateRange(src.keys, src.startRaw);
  if (range) lines.push('Dates: ' + range);
  var desc = (trip && (trip.desc || trip.description)) || (state && state.tripDesc) || '';
  if (desc) lines.push('Description: ' + desc);
  var body = [];
  for (var i = 0; i < src.keys.length; i++) {
    var block = _jfJournalTextDay(src.days[src.keys[i]], src.keys[i], src.startRaw);
    if (block) body.push(block);
  }
  if (!body.length) return '';
  lines.push('');
  lines.push(body.join('\n'));
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

// Does a day hold anything worth exporting? A never-touched day is an object
// with a few empty keys, and an export that lists it would claim the user
// logged something they didn't. Same field set the PDF's own day guard uses,
// plus the per-plugin note fields.
function _jfDayHasContent(d) {
  if (!d || typeof d !== 'object') return false;
  if (d.mood || d.notes || d.title) return true;
  var nums = [d.rating, d.distance, d.elevation, d.movingTime, d.sleep, d.energy, d.actualWeight];
  for (var i = 0; i < nums.length; i++) {
    if (_formatNumber(nums[i]) !== null) return true;
  }
  var lists = [d.moments, d.tags, d.hazards, d.links];
  for (var j = 0; j < lists.length; j++) {
    if (Array.isArray(lists[j]) && lists[j].length) return true;
  }
  var noteFields = [d.crewNotes, d.gearNotes, d.weatherNotes, d.hydrationNotes, d.pitchNotes];
  for (var k = 0; k < noteFields.length; k++) {
    if (noteFields[k]) return true;
  }
  return false;
}

// One day's plain-text block ('' when the day holds nothing). The date comes
// from the SAME seam the day nav / PDF pill reads.
function _jfJournalTextDay(d, dayKey, startRaw) {
  if (!_jfDayHasContent(d)) return '';
  var lines = [];
  var dateMeta = _jfDayDateMeta(dayKey, startRaw);
  lines.push('── ' + _jfJournalDayTitle(dayKey) + (dateMeta ? ' · ' + dateMeta : '') + ' ──');
  lines.push('Mood: ' + (d.mood || '-'));
  lines.push('Rating: ' + (Number(d.rating) || '-') + ' / 5');
  lines.push('Distance: ' + _formatUnit(d.distance, 'km', '-'));
  lines.push('Elevation: ' + _formatElevation(d.elevation, '-'));
  lines.push('Moving time: ' + _formatTime(d.movingTime, '-'));
  lines.push('Sleep: ' + _formatUnit(d.sleep, 'h', '-'));
  lines.push('Energy: ' + _formatUnit(d.energy, '%', '-'));
  lines.push('Actual weight: ' + _formatUnit(d.actualWeight, 'kg', '-'));
  lines.push('Notes: ' + (d.notes || '-'));
  if (Array.isArray(d.moments) && d.moments.length > 0) {
    lines.push('Moments:');
    d.moments.forEach(function(m){ lines.push('  - ' + (m.time || '') + ' ' + (m.icon || '') + ' ' + (m.text || '')); });
  }
  if (Array.isArray(d.hazards) && d.hazards.length > 0) {
    lines.push('Hazards:');
    d.hazards.forEach(function(h){ lines.push('  - 🚩 ' + h); });
  }
  if (Array.isArray(d.tags) && d.tags.length > 0) {
    lines.push('Tags:');
    d.tags.forEach(function(t){ lines.push('  - #' + t); });
  }
  return lines.join('\n') + '\n';
}

// The first and last calendar date a set of day keys spans, as '2026-07-14' /
// '2026-07-14 – 2026-07-18'. '' when the trip carries no readable start (never
// a fabricated date). Uses JournalService.dayDateISO so the arithmetic stays in
// the one place the day labels already live.
function _jfJournalDateSpan(keys, startRaw) {
  if (!keys || !keys.length || !startRaw) return null;
  try {
    if (typeof window === 'undefined' || !window.JournalService ||
        typeof window.JournalService.dayDateISO !== 'function') return null;
    var first = window.JournalService.dayDateISO(keys[0], startRaw);
    var last = window.JournalService.dayDateISO(keys[keys.length - 1], startRaw);
    if (!first) return null;
    return { first: first, last: last || first };
  } catch (_) { return null; }
}

function _jfJournalDateRange(keys, startRaw) {
  var span = _jfJournalDateSpan(keys, startRaw);
  if (!span) return '';
  return span.first === span.last ? span.first : (span.first + ' – ' + span.last);
}

// The download filename for a text export: the trip's own name, slugged, plus
// its date range when one is readable — 'journal-sierra-high-route-2026-07-14
// -to-2026-07-18.txt'. No invented name and no invented date: an unnamed trip
// downloads as 'journal-export.txt' rather than a placeholder title.
function _jfJournalTextFilename(state, trip) {
  var src = _jfJournalDaySource(state, trip);
  var slug = _jfSlug(src.name);
  var parts = ['journal'];
  if (slug) parts.push(slug);
  var span = _jfJournalDateSpan(src.keys, src.startRaw);
  if (span) parts.push(span.first === span.last ? span.first : (span.first + '-to-' + span.last));
  return parts.join('-') + '.txt';
}

// The one text-export side effect: serialize every day and hand the blob to
// the browser under a trip+range filename. A journal with nothing in it says so
// instead of downloading an empty shell.
function _jfDownloadJournalText(state, trip) {
  var text = _exportJournalTextFull(state, trip);
  if (!text) {
    try {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_jfTT('Nothing to export yet — log a day first.',
          'Aún no hay nada que exportar — registra un día primero.'), 'info');
      }
    } catch (_) { /* toast is best-effort */ }
    return;
  }
  _downloadTextBlob(text, _jfJournalTextFilename(state, trip));
}

function _jfSlug(v) {
  var s = String(v == null ? '' : v).toLowerCase();
  s = s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.length > 60 ? s.slice(0, 60).replace(/-+$/, '') : s;
}

function _downloadTextBlob(text, filename) {
  try {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename || 'journal-export.txt';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      try { URL.revokeObjectURL(url); } catch (_) {}
    }, 0);
  } catch (_) {}
}

function unmountJournalFull(slotEl) {
  // If THIS surface's Edit Journal modal is open (teleported to <body> with
  // document keydown + journal:saved listeners), close it FIRST —
  // _closeJournalEditModal removes the body node AND both listeners, so
  // unmounting mid-edit can never leak a global listener or an orphaned modal.
  // Only the OWNER closes it: the modal hangs off the Active Trip journal panel
  // (`at-canvas-inspector-journal`) while the inspector's own 'journal' panel is
  // a different slot, and an unrelated unmount must not tear down the editing
  // session (nor re-mount a slot being torn down).
  if (_jeModalEl && _jeModalOwner === slotEl) {
    try { _closeJournalEditModal(slotEl, null, null); } catch (_) { /* best-effort */ }
  }
  if (slotEl) slotEl.innerHTML = '';
}

// ── Full-screen "Edit Journal" modal (mirrors the Gear Pack edit modal) ──
// Tapping the Journal tool (rail tab / summary Edit)
// opens a viewport modal mounted on <body>: the full interactive journal
// editor in the main canvas and the Trip Journal Companion to the right —
// the same split the Gear Pack edit modal gives the checklist + companions.
// Edits persist LIVE (the editor writes straight to the shared journal
// state), so closing / Done simply re-mounts the source slot with the
// original props — the side panel resolves back to the companion. The
// companion re-mounts on journal:saved so its synthesis reflects edits
// made in the modal main canvas.
var _jeModalEl = null;
var _jeModalEscHandler = null;
var _jeModalCssInjected = false;
var _jeModalSavedHandler = null;
// The surface that opened the modal — its teardown re-mounts that slot, so only
// that slot may close it (see unmountJournalFull).
var _jeModalOwner = null;

function _injectJeModalCss() {
  if (_jeModalCssInjected || typeof document === 'undefined' || !document.head) return;
  _jeModalCssInjected = true;
  var style = document.createElement('style');
  style.id = 'je-edit-modal-styles';
  style.textContent =
    '.je-em{position:fixed;inset:0;z-index:9990;display:flex;flex-direction:column;background:linear-gradient(180deg,rgba(10,16,30,0.985),rgba(8,12,24,0.995));color:var(--text-primary,#f8fafc);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;animation:je-em-in 0.18s ease;}@keyframes je-em-in{from{opacity:0}to{opacity:1}} ' +
    '.je-em-head{display:flex;align-items:center;gap:12px;padding:16px 22px;border-bottom:1px solid rgba(255,255,255,0.10);background:rgba(15,23,42,0.9);} ' +
    '.je-em-title{display:flex;align-items:center;gap:10px;font-family:var(--font-display,Sora,sans-serif);font-weight:850;font-size:16px;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-primary,#f8fafc);} ' +
    '.je-em-ico{font-size:20px;filter:drop-shadow(0 0 10px rgba(16,185,129,0.55));} ' +
    '.je-em-head-note{margin-left:auto;font-size:12px;color:var(--text-tertiary,#94a3b8);} ' +
    '.je-em-close{margin:0;width:auto;flex:0 0 auto;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);font-size:16px;line-height:1;border-radius:10px;padding:8px 12px;cursor:pointer;transition:background 0.2s ease,border-color 0.2s ease;} ' +
    '.je-em-close:hover{background:rgba(255,255,255,0.12);border-color:rgba(255,255,255,0.28);} ' +
    '.je-em-close:focus-visible,.je-em-done:focus-visible{outline:2px solid var(--success,#10b981);outline-offset:2px;} ' +
    '.je-em-body{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:18px;padding:18px 22px;overflow:hidden;} ' +
    '.je-em-main{min-height:0;overflow:auto;border-radius:16px;border:1px solid rgba(255,255,255,0.10);background:rgba(15,23,42,0.6);padding:14px;} ' +
    '.je-em-side{min-height:0;overflow:auto;display:flex;flex-direction:column;gap:14px;} ' +
    '.je-em-side-card{border-radius:16px;border:1px solid rgba(255,255,255,0.10);background:rgba(15,23,42,0.6);padding:14px;} ' +
    '.je-em-foot{display:flex;align-items:center;justify-content:flex-end;gap:14px;padding:14px 22px;border-top:1px solid rgba(255,255,255,0.10);background:rgba(15,23,42,0.95);} ' +
    '.je-em-hint{font-size:12px;color:var(--text-tertiary,#94a3b8);} ' +
    '.je-em-done{margin:0;width:auto;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid rgba(16,185,129,0.55);background:linear-gradient(135deg,#10b981,#059669);color:#fff;font-family:Sora,sans-serif;font-weight:850;font-size:11.5px;letter-spacing:0.5px;border-radius:11px;padding:11px 20px;cursor:pointer;box-shadow:0 0 18px rgba(16,185,129,0.3);transition:all .18s ease;} ' +
    '.je-em-done:hover{transform:translateY(-1px);box-shadow:0 0 24px rgba(16,185,129,0.5);} ' +
    '@media (max-width:900px){.je-em-body{grid-template-columns:1fr;overflow:auto;}.je-em-side{overflow:visible;}.je-em-head-note{display:none;}} ';
  try { document.head.appendChild(style); } catch (_) {}
}

function _refreshJeModalCompanion(ov, activeDay, trip) {
  if (!ov) return;
  var sideEl = ov.querySelector ? ov.querySelector('[data-je-em-side]') : null;
  if (sideEl && window.mountJournalFull) {
    // The companion synthesizes from the same source as the main canvas: a
    // record's own days when the modal was opened over one, the live journal
    // otherwise (a finished trip has no live state left to read). The record
    // arrives as STATE, not `trip` — `trip` asks `mountJournalFull` for the
    // archived Trip Summary recap, which is a different card (user report: the
    // side column showed "Trip Summary" instead of the companion).
    var sideProps = { activeDay: activeDay };
    var sideSeed = _jfArchivedJournalSeed(trip);
    if (sideSeed) sideProps.journal = sideSeed;
    try { sideEl.innerHTML = ''; window.mountJournalFull(sideEl, sideProps); } catch (_) {}
  }
}

function _closeJournalEditModal(slotEl, props, restoreFocus) {
  if (!_jeModalEl) return;
  _jeModalOwner = null;
  try { document.body.removeChild(_jeModalEl); } catch (_) {}
  _jeModalEl = null;
  if (_jeModalEscHandler && typeof document !== 'undefined') {
    try { document.removeEventListener('keydown', _jeModalEscHandler, true); } catch (_) {}
  }
  _jeModalEscHandler = null;
  if (_jeModalSavedHandler && typeof window !== 'undefined') {
    try { window.removeEventListener('journal:saved', _jeModalSavedHandler); } catch (_) {}
  }
  _jeModalSavedHandler = null;
  // Edits were already persisted live — re-mounting the source slot with
  // the original props resolves back to the companion (the pre-modal state).
  if (slotEl && window.mountJournalFull) {
    try { window.mountJournalFull(slotEl, props || {}); } catch (_) {}
  }
  if (restoreFocus && restoreFocus.focus) { try { restoreFocus.focus(); } catch (_) {} }
}

/**
 * THE ARCHIVED RECORD'S JOURNAL, as a state object the LIVE editor can render.
 *
 * The finish path writes the journal under `entry.journal` (its days inside),
 * and a record composed elsewhere nests the same shape under `journalData` /
 * `missionParams` / `review`; an entry already edited here carries a top-level
 * `days`. The card's modal mounts the live editor — the panel the user asked to
 * keep — so this is what fills it with the trip's saved log instead of the
 * (cleared) live key.
 */
function _jfArchivedJournalSeed(entry) {
  if (!entry || typeof entry !== 'object') return null;
  var mp = (entry.missionParams && typeof entry.missionParams === 'object') ? entry.missionParams : null;
  var rv = (entry.review && typeof entry.review === 'object') ? entry.review : null;
  var homes = [entry.journal, entry.journalData, mp && mp.journal, rv && rv.journal];
  var journal = null;
  for (var i = 0; i < homes.length; i++) {
    var h = homes[i];
    if (h && typeof h === 'object' && !Array.isArray(h) &&
        h.days && typeof h.days === 'object' && !Array.isArray(h.days)) {
      journal = h;
      break;
    }
  }
  var days = (journal && journal.days) || entry.days || (mp && mp.days) || (rv && rv.days) || null;
  if (!days || typeof days !== 'object' || Array.isArray(days) || !Object.keys(days).length) return null;
  var seed = {};
  if (journal) {
    for (var k in journal) { if (Object.prototype.hasOwnProperty.call(journal, k)) seed[k] = journal[k]; }
  }
  seed.days = days;
  if (!seed.tripName) seed.tripName = String(entry.tripName || entry.title || entry.name || entry.origin || '');
  if (!seed.tripDesc && entry.tripDesc) seed.tripDesc = String(entry.tripDesc);
  if (!seed.tripPhotoUrl && entry.tripPhotoUrl) seed.tripPhotoUrl = String(entry.tripPhotoUrl);
  if (!seed.activeDay || !days[seed.activeDay]) seed.activeDay = Object.keys(days)[0];
  seed.version = 1;
  return seed;
}

function _openJournalEditModal(slotEl, props, opener) {
  if (typeof document === 'undefined' || !document.body || !document.createElement) return;
  if (_jeModalEl) return; // already open
  _injectJeModalCss();
  var ov = document.createElement('div');
  ov.className = 'je-em';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', 'Edit Journal');
  ov.innerHTML =
    '<div class="je-em-head">' +
      '<div class="je-em-title"><span class="je-em-ico" aria-hidden="true">📓</span> Edit Journal</div>' +
      '<div class="je-em-head-note">Edits save to your journal instantly.</div>' +
      '<button type="button" class="je-em-close" data-je-em-close aria-label="Close edit journal">✕</button>' +
    '</div>' +
    '<div class="je-em-body">' +
      '<div class="je-em-main" data-je-em-main></div>' +
      '<aside class="je-em-side" aria-label="Trip Journal Companion">' +
        '<div class="je-em-side-card" data-je-em-side></div>' +
      '</aside>' +
    '</div>' +
    '<footer class="je-em-foot">' +
      '<span class="je-em-hint">Changes save as you edit.</span>' +
      '<button type="button" class="je-em-done" data-je-em-done><span class="je-em-done-ico" aria-hidden="true">💾</span> Done</button>' +
    '</footer>';
  try { document.body.appendChild(ov); } catch (_) { return; }
  _jeModalEl = ov;
  _jeModalOwner = slotEl || null;

  var activeDay = (props && props.activeDay) || undefined;
  // The record this modal describes, when the caller holds one. It is the
  // companion's source and the editor's state seed — NOT a different surface:
  // the main canvas below is always the live journal editor (user request).
  var archivedRecord = null;
  if (props && props._archiveEntry && props._archiveEntry.days) archivedRecord = props._archiveEntry;
  else if (props && props.trip && props.trip.days) archivedRecord = props.trip;
  var mainEl = ov.querySelector ? ov.querySelector('[data-je-em-main]') : null;
  // THE MAIN CANVAS IS ALWAYS THE LIVE JOURNAL EDITOR (user request: "do not
  // change the panel, just fill it in"). An archived record used to switch
  // this surface to the journal's read-only Summary card — a "Trip Summary"
  // recap — which is not the log the card is a door to. What a record changes
  // is only the editor's STATE: its saved days are handed over, because the
  // live key is cleared at finish (see `_jfArchivedJournalSeed`).
  var mainSeed = _jfArchivedJournalSeed(props && (props._archiveEntry || props.trip));
  if (mainEl && window.mountJournalWidget) {
    try {
      // The side column carries the read-only Trip Journal Companion,
      // mirroring the Gear Pack edit modal's checklist + companions split. The
      // passed props stay untouched for the close re-mount (the pre-modal
      // state), exactly like the Gear Pack modal. fullPanel:true tells the
      // editor this is the chrome-less viewport modal surface — its generic
      // widget header (.w-h), Progressive TOC sidebar, and Finish Trip strip
      // are redundant here (the modal has its own title bar + Done footer)
      // and are omitted (user request).
      var _modalProps = Object.assign({}, props || {}, { mode: 'edit', fullPanel: true });
      if (mainSeed) _modalProps.journal = mainSeed;
      // THE RECORD IS THE WRITE-BACK TARGET (user request). Without it the
      // editor saves to the live journal key only, and a finished trip's edits
      // would never reach the record they belong to. Handed over even when the
      // record carries no journal yet, so the first edit creates it there.
      var _mainRecord = props && (props._archiveEntry || props.trip);
      if (_mainRecord && typeof _mainRecord === 'object') _modalProps._archiveEntry = _mainRecord;
      window.mountJournalWidget(mainEl, _modalProps);
    } catch (_) {}
  }
  _refreshJeModalCompanion(ov, activeDay, archivedRecord);

  // Companion stays in sync: journal:saved is dispatched by both the editor
  // and the companion after a write, so re-mount the companion to reflect
  // the latest synthesis (quick-jump pills, stats, highlights).
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    _jeModalSavedHandler = function () {
      // After a save the live journal IS this trip's state (the editor wrote the
      // whole seeded state there, and the record was written back), so the
      // companion re-reads it and reflects the edit rather than the record as it
      // was when the modal opened.
      if (_jeModalEl) _refreshJeModalCompanion(ov, activeDay);
    };
    try { window.addEventListener('journal:saved', _jeModalSavedHandler); } catch (_) {}
  }

  var closeBtn = ov.querySelector ? ov.querySelector('[data-je-em-close]') : null;
  if (closeBtn && closeBtn.focus) { try { closeBtn.focus(); } catch (_) {} }
  var restoreFocus = opener || (props && props.opener) || null;

  ov.addEventListener('click', function(e) {
    if (!e || !e.target) return;
    if (e.target.closest && e.target.closest('[data-je-em-close]')) { e.stopPropagation(); _closeJournalEditModal(slotEl, props, restoreFocus); return; }
    if (e.target.classList && e.target.classList.contains('je-em')) { _closeJournalEditModal(slotEl, props, restoreFocus); return; }
    if (e.target.closest && e.target.closest('[data-je-em-done]')) { e.stopPropagation(); _closeJournalEditModal(slotEl, props, restoreFocus); return; }
  });

  _jeModalEscHandler = function(e) {
    if (!_jeModalEl || !e) return;
    if (e.key === 'Escape') { if (e.stopPropagation) e.stopPropagation(); _closeJournalEditModal(slotEl, props, restoreFocus); }
  };
  try { document.addEventListener('keydown', _jeModalEscHandler, true); } catch (_) {}
}

var TEMPLATE = '<div id="at-insp-journal"></div>';

if (typeof window !== 'undefined') {
  window.JournalFullTemplate = TEMPLATE;
  window.mountJournalFull = mountJournalFull;
  window.unmountJournalFull = unmountJournalFull;
  window.mountJournalFullWidget = mountJournalFull;
  window.unmountJournalFullWidget = unmountJournalFull;
  // Locked-step / tool surface (Active Trip): open the same full-screen
  // Edit Journal modal the journal Edit action opens. `slotEl` defaults to
  // the AT journal panel host; `props` default to edit mode so the close
  // re-mount restores the panel exactly. Mirrors gearPackOpenEditModal.
  window.journalOpenEditModal = function (slotEl, props) {
    var slot = slotEl || (typeof document !== 'undefined' ? document.getElementById('at-canvas-inspector-journal') : null);
    if (!slot) return false;
    var modalProps = props || { mode: 'edit' };
    _openJournalEditModal(slot, modalProps, modalProps.opener);
    return true;
  };
  // Shared PDF export helpers (user request): the active trip export and
  // any other surface can reuse the SAME journal/gear/pitch PDF builders
  // instead of duplicating the payload assembly. These are consumed by
  // src/utils/GlobalPdf.html → globalDownloadTripSummary.
  window._jfJournalPdfPayload = _jfJournalPdfPayload;
  window._jfPackMission = _jfPackMission;
  window._jfExportTripPackPdf = _jfExportTripPackPdf;
  window._jfExportJournalPdf = _jfExportJournalPdf;
  // State-free door for the surfaces that hold no journal state (the Active
  // Trip wrap hub's PDF Report row). The composed export needs the journal's
  // day source to write the journal page of a LIVE trip, and only this module
  // knows where that state lives (`_readState`); a caller passing `{}` would
  // silently export a document with no journal pages.
  window._jfExportTripPackPdfFor = function (trip) {
    return _jfExportTripPackPdf(_readState(), trip);
  };

  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('JournalFull', {
      name: 'Journal Inspector',
      category: 'planning',
      icon: '📓',
      mount: mountJournalFull,
      unmount: unmountJournalFull
    });
  }

  // Trip-details bridge: register the 'journal' panel with the right
  // inspector so HistoryPanel / JournalWidget can
  // mount this canonical widget as the trip-details view via
  // mountPanel('journal', { mode: 'summary', readOnly: true, trip }).
  // Mirrors the WidgetRegistry FullWidget bridge (_isBridge) so
  // globalShowPanel mounts it in the rail instead of the modal path.
  //
  // Load-order: this module evaluates as a hoisted ESM import BEFORE
  // InspectorSlot.mjs's body sets window.globalRightInspector in the same
  // <script type="module"> block, so an immediate guarded call would be
  // silently dropped (mountPanel('journal') → "panel not registered").
  // Follow the canonical pending-queue pattern (WidgetPanel.mjs /
  // CelestialOutlookPanel.mjs): try registerIfReady immediately, otherwise
  // enqueue {id, loader} on window.__pendingRegistrations, which
  // InspectorSlot drains at the end of its own module evaluation.
  function _journalPanelLoader() {
    return {
      _isBridge: true,
      mount: function (slotEl, props) { mountJournalFull(slotEl, props || {}); },
      unmount: function (slotEl) { unmountJournalFull(slotEl); },
      refresh: function (slotEl, props) { mountJournalFull(slotEl, props || {}); }
    };
  }
  function _journalTryRegister() {
    if (window.globalRightInspector &&
        typeof window.globalRightInspector.registerIfReady === 'function') {
      window.globalRightInspector.registerIfReady('journal', _journalPanelLoader);
      return true;
    }
    window.__pendingRegistrations = window.__pendingRegistrations || [];
    var _jExists = false;
    for (var _ji = 0; _ji < window.__pendingRegistrations.length; _ji++) {
      if (window.__pendingRegistrations[_ji] && window.__pendingRegistrations[_ji].id === 'journal') {
        _jExists = true;
        break;
      }
    }
    if (!_jExists) {
      window.__pendingRegistrations.push({ id: 'journal', loader: _journalPanelLoader });
    }
    return true;
  }
  _journalTryRegister();
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _journalTryRegister);
    } else if (window.globalRightInspector &&
               typeof window.globalRightInspector.registerIfReady === 'function') {
      _journalTryRegister();
    }
  }
}

export { mountJournalFull, unmountJournalFull, TEMPLATE };
