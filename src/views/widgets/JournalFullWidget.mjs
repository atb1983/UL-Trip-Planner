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

var STORAGE_KEY = 'td_active_trip_journal';
var CURRENT_SCHEMA_VERSION = 1;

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

function _evaluateSectionsStatus(dayData) {
  dayData = dayData || {};
  var s1 = !!(Number(dayData.rating) > 0 || dayData.mood || dayData.sleep || dayData.energy);
  var s2 = !!(_formatNumber(dayData.distance) != null || _formatNumber(dayData.elevation) != null || _formatNumber(dayData.movingTime) != null);
  var s3 = !!(Array.isArray(dayData.moments) && dayData.moments.length > 0);
  var s4 = !!(dayData.crewMorale || dayData.crewNotes);
  var s5 = !!(Array.isArray(dayData.links) && dayData.links.length > 0);
  var s6 = !!(dayData.notes && dayData.notes.trim().length > 0);
  var s7 = !!(dayData.actualCondition || dayData.weatherNotes || _formatNumber(dayData.actualMinTemp) != null || _formatNumber(dayData.actualMaxTemp) != null);
  var s8 = !!(_formatNumber(dayData.plannedWeight) != null || _formatNumber(dayData.actualWeight) != null || dayData.gearNotes);
  var s9 = !!(_formatNumber(dayData.waterConsumed) != null || _formatNumber(dayData.electrolytes) != null || dayData.hydrationNotes);

  var items = [
    { num: 1, id: 'sec-1', label: 'Vibe', chroma: 'var(--td-chroma-1, #06b6d4)', done: s1 },
    { num: 2, id: 'sec-2', label: 'Activity', chroma: 'var(--td-chroma-2, #38bdf8)', done: s2 },
    { num: 3, id: 'sec-3', label: 'Moments', chroma: 'var(--td-chroma-3, #6366f1)', done: s3 },
    { num: 4, id: 'sec-4', label: 'Crew', chroma: 'var(--td-chroma-4, #a855f7)', done: s4 },
    { num: 5, id: 'sec-5', label: 'Links', chroma: 'var(--td-chroma-5, #ec4899)', done: s5 },
    { num: 6, id: 'sec-6', label: 'Story', chroma: 'var(--td-chroma-6, #ef4444)', done: s6 },
    { num: 7, id: 'sec-7', label: 'Weather', chroma: 'var(--td-chroma-7, #f97316)', done: s7 },
    { num: 8, id: 'sec-8', label: 'Gear', chroma: 'var(--td-chroma-8, #f59e0b)', done: s8 },
    { num: 9, id: 'sec-9', label: 'Hydration', chroma: 'var(--td-chroma-9, #10b981)', done: s9 }
  ];

  var completedCount = items.filter(function (x) { return x.done; }).length;
  return { items: items, completedCount: completedCount, total: items.length };
}

function _mountJournalFullEdit(slotEl, props, state, activeDayKey, dayData) {
  var tripName = state.tripName || 'Sierra High Route';
  var ratingVal = Number(dayData.rating) || 5;
  var distNum = _formatNumber(dayData.distance) || '';
  var elevNum = _formatNumber(dayData.elevation) || '';
  var movingNum = _formatNumber(dayData.movingTime) || '';
  var waterNum = _formatNumber(dayData.waterConsumed) || '';
  var plannedWt = _formatNumber(dayData.plannedWeight) || '';
  var actualWt = _formatNumber(dayData.actualWeight) || '';
  var moodStr = dayData.mood || 'Epic';
  var sleepStr = dayData.sleep || '8';
  var energyVal = dayData.energy || '8';
  var notesStr = dayData.notes || '';
  var weatherCond = dayData.weatherCondition || dayData.actualCondition || 'Clear';
  var maxTemp = dayData.actualMaxTemp || '18';
  var minTemp = dayData.actualMinTemp || '4';

  var html = '<div class="jf-card journal-full-widget jf-summary-view jfs-edit-mode">' +
    '<!-- Drawer Header -->' +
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
          '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Trail Mood & Morale</label>' +
          '<input type="text" class="jfe-input" name="mood" value="' + _esc(moodStr) + '" placeholder="e.g. Epic, Tired, Energized" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
          '<div>' +
            '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Rating (1-5 ★)</label>' +
            '<input type="number" class="jfe-input" name="rating" min="1" max="5" step="0.5" value="' + ratingVal + '" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
          '</div>' +
          '<div>' +
            '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Sleep (hrs)</label>' +
            '<input type="text" class="jfe-input" name="sleep" value="' + _esc(sleepStr) + '" placeholder="8" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
          '</div>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
          '<div>' +
            '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Distance (km)</label>' +
            '<input type="number" class="jfe-input" name="distance" step="0.1" value="' + distNum + '" placeholder="14.2" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
          '</div>' +
          '<div>' +
            '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Elevation (m)</label>' +
            '<input type="number" class="jfe-input" name="elevation" value="' + elevNum + '" placeholder="650" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
          '</div>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
          '<div>' +
            '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Planned Wt (kg)</label>' +
            '<input type="number" class="jfe-input" name="plannedWeight" step="0.1" value="' + plannedWt + '" placeholder="5.8" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
          '</div>' +
          '<div>' +
            '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Actual Pack (kg)</label>' +
            '<input type="number" class="jfe-input" name="actualWeight" step="0.1" value="' + actualWt + '" placeholder="7.2" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
          '</div>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
          '<div>' +
            '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Weather Condition</label>' +
            '<input type="text" class="jfe-input" name="weatherCondition" value="' + _esc(weatherCond) + '" placeholder="Clear, Rain" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
          '</div>' +
          '<div>' +
            '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Max / Min (°C)</label>' +
            '<input type="text" class="jfe-input" name="actualMaxTemp" value="' + _esc(maxTemp) + '" placeholder="18" style="width:100%; padding:7px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px;" />' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<label style="font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8);">Field Reflections & Notes</label>' +
          '<textarea class="jfe-input" name="notes" rows="4" style="width:100%; padding:8px 10px; border-radius:6px; background:var(--bg-card,#1e293b); border:1px solid rgba(255,255,255,0.1); color:#fff; font-size:12px; resize:vertical;">' + _esc(notesStr) + '</textarea>' +
        '</div>' +
        '<div style="display:flex; gap:10px; margin-top:8px;">' +
          '<button type="submit" class="jf-btn jf-btn-primary" style="flex:1; padding:10px; font-weight:700; background:#10b981; border-color:#10b981; color:#fff;" data-jfe-action="save">💾 Save Changes</button>' +
          '<button type="button" class="jf-btn jf-btn-secondary" style="flex:1; padding:10px;" data-jfe-action="cancel">Cancel</button>' +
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

  // Wire Form Save
  var form = slotEl.querySelector('#jfe-form');
  if (form) {
    form.addEventListener('submit', function(e) {
      if (e && e.preventDefault) e.preventDefault();
      var formData = new FormData(form);
      dayData.mood = formData.get('mood') || moodStr;
      dayData.rating = parseFloat(formData.get('rating')) || ratingVal;
      dayData.sleep = formData.get('sleep') || sleepStr;
      dayData.distance = parseFloat(formData.get('distance')) || distNum;
      dayData.elevation = parseFloat(formData.get('elevation')) || elevNum;
      dayData.plannedWeight = parseFloat(formData.get('plannedWeight')) || plannedWt;
      dayData.actualWeight = parseFloat(formData.get('actualWeight')) || actualWt;
      dayData.weatherCondition = formData.get('weatherCondition') || weatherCond;
      dayData.actualCondition = formData.get('weatherCondition') || weatherCond;
      dayData.actualMaxTemp = formData.get('actualMaxTemp') || maxTemp;
      dayData.notes = formData.get('notes') || '';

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

function _mountJournalFullSummary(slotEl, props, state, activeDayKey, dayData) {
  var trip = props.trip || props.tripObj || null;
  // Historical/past-trip details (HistoryPanel, LastAdventureWidget) are
  // truly read-only: hide the Edit affordances — the trip is already
  // logged and its journal state is not the live trip's to mutate.
  var isHistorical = !!(props.trip || props.tripObj);
  var tripName = (trip && (trip.name || trip.activity || trip.locationName)) || state.tripName || 'Sierra High Route';
  var ratingVal = (trip && trip.rating) ? Number(trip.rating) : (Number(dayData.rating) || 0);
  var distNum = (trip && typeof trip.distance === 'number') ? trip.distance : ((trip && typeof trip.km === 'number') ? trip.km : _formatNumber(dayData.distance));
  var elevNum = (trip && typeof trip.elevation === 'number') ? trip.elevation : ((trip && typeof trip.elevationGain === 'number') ? trip.elevationGain : _formatNumber(dayData.elevation));
  var movingNum = (trip && typeof trip.duration === 'number') ? trip.duration : ((trip && typeof trip.movingTime === 'number') ? trip.movingTime : _formatNumber(dayData.movingTime));
  var waterNum = _formatNumber(dayData.waterConsumed);
  var deltaVal = _calculateDelta(dayData.plannedWeight || (trip && trip.baseWeight), dayData.actualWeight || (trip && trip.packWeight));
  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  var links = Array.isArray(dayData.links) ? dayData.links : [];
  var notes = (trip && trip.notes) ? trip.notes : (dayData.notes || '');
  var tripPhoto = (trip && (trip.photoUrl || trip.coverPhoto || trip.photo)) || state.tripPhotoUrl || 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=700&q=80';

  // Historical trips (HistoryPanel / LastAdventureWidget) carry their own
  // days/journal — prefer those over the live-trip journal state so the
  // pills reflect the trip being viewed, not the current active trip.
  var tripDayKeys = null;
  if (trip) {
    if (trip.days && typeof trip.days === 'object' && !Array.isArray(trip.days)) {
      tripDayKeys = Object.keys(trip.days);
    } else if (Array.isArray(trip.days) && trip.days.length) {
      tripDayKeys = trip.days.map(function (_, di) { return 'D' + (di + 1); });
    } else if (Array.isArray(trip.journalEntries) && trip.journalEntries.length) {
      tripDayKeys = trip.journalEntries.map(function (_, di) { return 'D' + (di + 1); });
    } else if (Array.isArray(trip.journal) && trip.journal.length) {
      tripDayKeys = trip.journal.map(function (_, di) { return 'D' + (di + 1); });
    }
  }
  var dayKeys = (tripDayKeys && tripDayKeys.length) ? tripDayKeys : Object.keys(state.days || {}).sort();
  if (dayKeys.length === 0) dayKeys = ['D0', 'D1', 'D2'];

  var dayPillsHtml = '<div class="jfs-day-pills">';
  for (var i = 0; i < dayKeys.length; i++) {
    var k = dayKeys[i];
    var isAct = (k === activeDayKey);
    dayPillsHtml += '<button type="button" class="jfs-pill-btn ' + (isAct ? 'active' : '') + '" data-jfs-day="' + _esc(k) + '">' +
      _esc(k) + (isAct ? ' ★' : '') +
      '</button>';
  }
  dayPillsHtml += '</div>';

  var photosGridHtml = '';
  if (links.length > 0) {
    photosGridHtml += '<div class="drawer-photos-grid">';
    for (var p = 0; p < Math.min(links.length, 3); p++) {
      var lk = links[p];
      var url = lk.url || tripPhoto;
      photosGridHtml += '<div class="drawer-photo-item">' +
        '<img src="' + _esc(url) + '" alt="Photo" />' +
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
        '<span>' + _esc(mm.text || '') + '</span>' +
        '</div>';
    }
  } else {
    momentsHtml = '<div style="font-size:11px; color:var(--text-tertiary,#64748b); font-style:italic;">No specific waypoints logged.</div>';
  }

  var html = '<div class="jf-card journal-full-widget jf-summary-view">' +
    '<!-- Drawer Header -->' +
    '<div class="drawer-chrome-head">' +
      '<div class="drawer-title-group">' +
        '<span class="icon">📓</span>' +
        '<h3>Trip Summary</h3>' +
      '</div>' +
      '<div class="drawer-actions">' +
        (isHistorical ? '' : '<button type="button" class="drawer-btn" data-jfs-action="edit" title="Edit Trip Log">✏️ Edit</button>') +
        '<button type="button" class="drawer-btn" data-jfs-action="copy" title="Copy Summary">📋 Copy</button>' +
        '<button type="button" class="drawer-btn" data-jfs-action="close" title="Close Panel">✕</button>' +
      '</div>' +
    '</div>' +

    '<div class="drawer-content">' +
      '<!-- Hero Photo Card -->' +
      '<div class="drawer-hero-card" style="background-image:url(\'' + _esc(tripPhoto) + '\');">' +
        '<div class="drawer-hero-overlay"></div>' +
        '<div class="drawer-hero-text">' +
          '<div>' +
            '<h4>' + _esc(tripName) + '</h4>' +
            '<p>' + _esc(activeDayKey) + ' · Read-Only Summary</p>' +
          '</div>' +
          '<span style="font-size:10px; font-weight:700; color:var(--accent-green,#10b981); background:rgba(16,185,129,0.2); padding:2px 7px; border-radius:99px; border:1px solid rgba(16,185,129,0.4);">Logged ✓</span>' +
        '</div>' +
      '</div>' +

      dayPillsHtml +

      '<!-- Section: Morale & Sleep -->' +
      '<div class="drawer-section-card vibe">' +
        '<div class="dsc-head">' +
          '<span class="dsc-title vibe">⚡ Morale & Sleep</span>' +
          '<span class="jsc-vibe-badge">' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★' : '9/10') + ' Vibe</span>' +
        '</div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🔥 Trail Mood</span><span class="dsc-val">' + _esc(dayData.mood || 'Epic / Energized') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🌙 Sleep Quality</span><span class="dsc-val">' + (dayData.sleep ? _esc(dayData.sleep) + ' hrs' : '8.5 hrs (Restful)') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🔋 Energy Reserves</span><span class="dsc-val">' + (dayData.energy ? _esc(dayData.energy) + '/10' : 'High') + '</span></div>' +
      '</div>' +

      '<!-- Section: Movement & Trail -->' +
      '<div class="drawer-section-card movement">' +
        '<div class="dsc-head">' +
          '<span class="dsc-title movement">📈 Movement & Trail</span>' +
          '<span style="font-size:10px; color:var(--accent-blue,#38bdf8); font-family:monospace;">' + (movingNum != null ? movingNum + 'h moving' : 'Active') + '</span>' +
        '</div>' +
        '<div class="dsc-row"><span class="dsc-lbl">📏 Day Distance</span><span class="dsc-val">' + (distNum != null ? distNum + ' km' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">⛰️ Elevation Gain</span><span class="dsc-val">' + (elevNum != null ? '+' + elevNum + ' m' : '--') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">⏱️ Moving Pace</span><span class="dsc-val">' + (distNum && movingNum ? (distNum / movingNum).toFixed(1) + ' km/h' : '2.8 km/h') + '</span></div>' +
      '</div>' +

      (photosGridHtml ? ('<!-- Section: Field Photos --><div class="drawer-section-card photos"><div class="dsc-head"><span class="dsc-title photos">📸 Field Photos</span><span style="font-size:10px; color:var(--text-muted);">' + links.length + ' Captured</span></div>' + photosGridHtml + '</div>') : '') +

      '<!-- Section: Gear Reality Check -->' +
      '<div class="drawer-section-card gear">' +
        '<div class="dsc-head">' +
          '<span class="dsc-title gear">🎒 Gear & Pack Delta</span>' +
          '<span style="font-size:10.5px; color:var(--accent-green,#10b981); font-weight:700;">' + (deltaVal ? deltaVal : 'On Plan') + '</span>' +
        '</div>' +
        '<div class="dsc-row"><span class="dsc-lbl">⚖️ Planned Base</span><span class="dsc-val">' + (dayData.plannedWeight ? _esc(dayData.plannedWeight) + ' kg' : '5.8 kg') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">🎒 Actual Pack Wt</span><span class="dsc-val">' + (dayData.actualWeight ? _esc(dayData.actualWeight) + ' kg' : '7.2 kg') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">💧 Hydration Log</span><span class="dsc-val">' + (waterNum != null ? waterNum + ' L' : '--') + '</span></div>' +
      '</div>' +

      '<!-- Section: Weather Reality -->' +
      '<div class="drawer-section-card weather">' +
        '<div class="dsc-head">' +
          '<span class="dsc-title weather">🌤️ Weather Reality</span>' +
          '<span style="font-size:10.5px; color:var(--accent-cyan,#06b6d4); font-weight:700;">' + (dayData.actualMaxTemp ? _esc(dayData.actualMaxTemp) + '°C' : 'Clear / 18°C') + '</span>' +
        '</div>' +
        '<div class="dsc-row"><span class="dsc-lbl">📊 Conditions</span><span class="dsc-val">' + _esc(dayData.weatherCondition || 'Matched Forecast') + '</span></div>' +
        '<div class="dsc-row"><span class="dsc-lbl">❄️ Night Low</span><span class="dsc-val">' + (dayData.actualMinTemp ? _esc(dayData.actualMinTemp) + '°C' : '4°C') + '</span></div>' +
      '</div>' +

      '<!-- Section: Highlights & Moments -->' +
      '<div class="drawer-section-card">' +
        '<div class="dsc-head"><span class="dsc-title" style="color:#f43f5e;">📍 Highlights & Notes</span><span style="font-size:10px; color:var(--text-muted);">' + moments.length + ' logged</span></div>' +
        momentsHtml +
      '</div>' +

      (notes ? ('<!-- Section: Field Reflections --><div class="drawer-section-card reflections"><div class="dsc-head"><span class="dsc-title reflections">📝 Day Notes</span></div><div class="dsc-prose">"' + _esc(notes) + '"</div></div>') : '') +

      '<!-- Actions -->' +
      '<div class="jf-actions">' +
        (isHistorical ? '' : '<button type="button" class="jf-btn jf-btn-primary" data-jfs-action="edit-btn">✏️ Edit Trip Log</button>') +
        '<button type="button" class="jf-btn jf-btn-secondary" data-jfs-action="copy-summary">📋 Copy Summary</button>' +
      '</div>' +
    '</div>' +
  '</div>';

  slotEl.innerHTML = html;

  // Day Pill Switching
  var pillBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfs-day]') : [];
  for (var pb = 0; pb < pillBtns.length; pb++) {
    (function(btn) {
      if (btn && btn.addEventListener) {
        btn.addEventListener('click', function() {
          var target = btn.getAttribute('data-jfs-day');
          if (target) {
            state.activeDay = target;
            _saveState(state);
            mountJournalFull(slotEl, Object.assign({}, props, { activeDay: target }));
          }
        });
      }
    })(pillBtns[pb]);
  }

  // Wire Edit Button Clicks
  var editBtns = slotEl.querySelectorAll ? slotEl.querySelectorAll('[data-jfs-action="edit"], [data-jfs-action="edit-btn"]') : [];
  for (var eb = 0; eb < editBtns.length; eb++) {
    editBtns[eb].addEventListener('click', function() {
      _mountJournalFullEdit(slotEl, props, state, activeDayKey, dayData);
    });
  }

  // Action Buttons
  var copyBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="copy-summary"]') : null;
  var copyHeaderBtn = slotEl.querySelector ? slotEl.querySelector('[data-jfs-action="copy"]') : null;
  function handleCopy() {
    var text = '🏔️ ' + tripName + ' — ' + activeDayKey + ' Summary\n' +
      '• Distance: ' + (distNum != null ? distNum + ' km' : '--') + (elevNum != null ? ' (+' + elevNum + 'm)' : '') + '\n' +
      '• Morale: ' + (ratingVal > 0 ? ratingVal.toFixed(1) + ' ★ ' : '') + (dayData.mood || 'Good') + '\n' +
      '• Pack Delta: ' + (deltaVal || 'On Plan') + '\n' +
      (notes ? '• Notes: ' + notes : '');
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(function() {
        if (copyBtn) copyBtn.textContent = '✓ Copied to Clipboard!';
        setTimeout(function() { if (copyBtn) copyBtn.textContent = '📋 Copy Summary'; }, 2000);
      });
    }
  }
  if (copyBtn && copyBtn.addEventListener) copyBtn.addEventListener('click', handleCopy);
  if (copyHeaderBtn && copyHeaderBtn.addEventListener) copyHeaderBtn.addEventListener('click', handleCopy);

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

  var state = _readState();
  var activeDayKey = props.activeDay || state.activeDay || 'D0';
  var dayData = (state.days && state.days[activeDayKey]) || {};

  // ── Edit Mode ──
  if (props.mode === 'edit') {
    _mountJournalFullEdit(slotEl, props, state, activeDayKey, dayData);
    return;
  }

  // ── Summary / Read-Only Mode ──
  if (props.mode === 'summary' || props.readOnly === true || props.summary === true || props.trip || props.tripObj) {
    _mountJournalFullSummary(slotEl, props, state, activeDayKey, dayData);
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
  var deltaVal = _calculateDelta(dayData.plannedWeight, dayData.actualWeight);

  var moments = Array.isArray(dayData.moments) ? dayData.moments : [];
  var links = Array.isArray(dayData.links) ? dayData.links : [];
  var notes = dayData.notes || '';

  var status = _evaluateSectionsStatus(dayData);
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
        '<span class="jf-badge">' + _esc(activeDayKey) + '</span>' +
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
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Gear Delta</div><div class="jf-stat-val ' + (deltaVal ? 'amber' : '') + '">' + (deltaVal ? '⚠️ ' + deltaVal : 'On Plan') + '</div></div>' +
      '<div class="jf-stat-card"><div class="jf-stat-lbl">Hydration</div><div class="jf-stat-val green">' + (waterNum != null ? waterNum + ' L' : '--') + (electroNum != null ? ' (' + electroNum + ' tabs)' : '') + '</div></div>' +
    '</div>' +

    '<!-- Recent Moments Feed -->' +
    '<div class="jf-sec-lbl">Recent Moments (' + moments.length + ')</div>' +
    '<div class="jf-moments-list" id="jf-moments-list-el">';

  if (!moments.length) {
    html += '<div class="jf-moment-row" style="color:var(--text-tertiary,#64748b); font-style:italic;">No moments logged for this day yet.</div>';
  } else {
    for (var mIdx = Math.max(0, moments.length - 3); mIdx < moments.length; mIdx++) {
      var m = moments[mIdx];
      html += '<div class="jf-moment-row">' +
        '<span>' + _esc(m.icon || '📍') + ' ' + _esc(m.text || '') + '</span>' +
        '<span class="jf-moment-time">' + _esc(m.time || '') + '</span>' +
        '</div>';
    }
  }

  html += '</div>';

  if (notes) {
    html += '<div class="jf-sec-lbl">Field Reflections Preview</div>' +
      '<div class="jf-notes-wrap">"' + _esc(notes.length > 100 ? notes.substring(0, 100) + '…' : notes) + '"</div>';
  }

  html += '<!-- Companion Actions -->' +
    '<div class="jf-actions">' +
      '<button type="button" class="jf-btn jf-btn-secondary" data-jf-action="copy-day-summary">📋 Copy Day Log Summary</button>' +
      '<button type="button" class="jf-btn jf-btn-finish" data-jf-action="finish-mission" style="background:linear-gradient(135deg,#10b981,#059669); color:#fff; border:1px solid #34d399; font-weight:800; margin-top:4px;">🏁 Finish Trip</button>' +
    '</div>' +
    '</div>';

  slotEl.innerHTML = html;

  // ── WIRING & INTERACTION ──────────────────────────────────────────

  // Section Jump Click -> Scrolls main canvas and expands target section
  if (slotEl.querySelectorAll) {
    slotEl.querySelectorAll('[data-jump-sec]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var secId = btn.getAttribute('data-jump-sec');
        if (!secId) return;
        var target = document.querySelector('#' + secId);
        if (target) {
          if (target.classList.contains('collapsed')) {
            target.classList.remove('collapsed');
            var head = target.querySelector('.jcard-head');
            if (head) head.setAttribute('aria-expanded', 'true');
          }
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.style.outline = '2px solid var(--accent, #06b6d4)';
          target.style.boxShadow = '0 0 24px rgba(6, 182, 212, 0.4)';
          setTimeout(function () {
            target.style.outline = '';
            target.style.boxShadow = '';
          }, 1400);
        }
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

        if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(function () {
            copyBtn.textContent = '✓ Summary Copied!';
            setTimeout(function () { copyBtn.textContent = '📋 Copy Day Log Summary'; }, 1800);
          });
        } else {
          copyBtn.textContent = '✓ Summary Copied!';
          setTimeout(function () { copyBtn.textContent = '📋 Copy Day Log Summary'; }, 1800);
        }
      });
    }

    // Finish Trip / Complete Mission Action
    var finishBtn = slotEl.querySelector('[data-jf-action="finish-mission"]');
    if (finishBtn && finishBtn.addEventListener) {
      finishBtn.addEventListener('click', function () {
        var _doFinish = function () {
          if (typeof window.globalFinishMission === 'function') {
            try { window.globalFinishMission(); } catch (_) {}
          }
          if (typeof window.globalHandleDebriefStep === 'function') {
            try { window.globalHandleDebriefStep(); } catch (_) {}
          }
          if (typeof window.globalShowPanel === 'function') {
            try { window.globalShowPanel('summary'); } catch (_) {}
          }
          if (typeof window.atApplyStepWidgetLayout === 'function') {
            try {
              var canvas = document.getElementById('at-canvas');
              if (canvas) window.atApplyStepWidgetLayout(canvas, 'summary');
            } catch (_) {}
          }
        };

        if (typeof window.globalShowDeleteConfirmModal === 'function') {
          window.globalShowDeleteConfirmModal({
            title: 'Complete Trip',
            message: 'Mark this trip as complete and view full summary debrief?',
            confirmLabel: 'Complete',
            onConfirm: _doFinish
          });
        } else {
          _doFinish();
        }
      });
    }
  }
}

function unmountJournalFull(slotEl) {
  if (slotEl) slotEl.innerHTML = '';
}

var TEMPLATE = '<div id="at-insp-journal"></div>';

if (typeof window !== 'undefined') {
  window.JournalFullTemplate = TEMPLATE;
  window.mountJournalFull = mountJournalFull;
  window.unmountJournalFull = unmountJournalFull;
  window.mountJournalFullWidget = mountJournalFull;
  window.unmountJournalFullWidget = unmountJournalFull;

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
  // inspector so HistoryPanel / LastAdventureWidget / JournalWidget can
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
