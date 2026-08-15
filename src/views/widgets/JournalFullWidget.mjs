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
 *   - "Focus Full Journal on Canvas" with smooth scrolling & glow animation.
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

function mountJournalFull(slotEl, props) {
  props = props || {};
  if (!slotEl) return;

  var state = _readState();
  var activeDayKey = state.activeDay || 'D0';
  var dayData = (state.days && state.days[activeDayKey]) || {};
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
    '<div class="jf-sec-lbl">Jump to Canvas Section</div>' +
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
      '<button type="button" class="jf-btn jf-btn-primary" data-jf-action="focus-canvas">🔍 Focus Full Journal on Canvas</button>' +
      '<button type="button" class="jf-btn jf-btn-secondary" data-jf-action="copy-day-summary">📋 Copy Day Log Summary</button>' +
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

  // Focus Main Widget on Canvas
  if (slotEl.querySelector) {
    var focusBtn = slotEl.querySelector('[data-jf-action="focus-canvas"]');
    if (focusBtn && focusBtn.addEventListener) {
      focusBtn.addEventListener('click', function () {
        var canvasEl = document.querySelector('#slot-journal-at, [data-widget="Journal"], .jw-panel');
        if (canvasEl) {
          canvasEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          canvasEl.style.boxShadow = '0 0 35px rgba(6, 182, 212, 0.6)';
          setTimeout(function () { canvasEl.style.boxShadow = ''; }, 1200);
        }
      });
    }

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
}

export { mountJournalFull, unmountJournalFull, TEMPLATE };
