/**
 * TripRangePicker.mjs — CANONICAL Start / End Range Picker.
 * =====================================================================
 * 1:1 port of the "Start / End" demo from
 * proposal/trip_start_picker_mockup.html (section 7, v1 dual-handle):
 * a 7-day timeline with a start + end handle, day markers + labels, a
 * readout (Start · End · Duration), two preset rows (Start: Now / Today
 * / Tomorrow / +2d; Duration: Quick / Day trip / Weekend / 3-day) plus
 * a ✏️ Custom option in each row, a "Quick select" collapse toggle, and
 * a Cancel / Confirm footer. Renders inline by design (the Trip
 * Designer When section's Start/End pill reveals it in the body).
 *
 * Component contract (mirrors src/components/TripDurationPicker.mjs):
 *   globalGetTripRangePickerHtml(opts)          → html string
 *   globalInitTripRangePicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripRangePicker(prefix)        → cleanup
 *
 * callbacks: { onChange(range), onConfirm(range), onCancel() }
 *   range = { startDate: 'YYYY-MM-DDTHH:MM', endDate: 'YYYY-MM-DDTHH:MM',
 *             durationDays: number, durationKey: string }
 *   durationKey names the duration preset behind the value — 'overnight' when
 *   the pick is "back at tomorrow's sunrise" (the one shape a caller cannot
 *   recover from the start/end pair, because an overnight plan's LENGTH
 *   depends on its start), another preset key otherwise, and '' for a
 *   hand-dragged / Custom range.
 * opts:      { prefix, label, value: { startDate, durationDays, durationKey } |
 *             { startDate, endDate }, minStartDate: ISO, sunTimes:
 *             { sunrise: 'HH:MM', sunset: 'HH:MM' } }
 * api:       { getValue() → range, setValue(range), destroy() }
 *
 * Pure helpers exposed on window for unit tests:
 *   _tripRangeMinutesOf(iso)      → minutes from today-midnight (clamped 0..7d)
 *   _tripRangeISO(minutes)        → 'YYYY-MM-DDTHH:MM' (today-anchored)
 *   _tripRangeDurationDays(a, b)  → fractional days between two ISO datetimes
 *   _tripRangeFormatShort(iso)    → 'Today 06:10' / 'Tomorrow 08:00' / '+2d 08:00'
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline). User-facing strings are fixed en (labels pass via opts).
 *
 * Tests: src/components/TripRangePicker.tests.js
 */

(function () {
  'use strict';

  var TOTAL_DAYS = 7;
  var TOTAL_MINS = TOTAL_DAYS * 1440;
  var MIN_GAP_MINS = 60;

  /** minutes from today-midnight (local) for an ISO datetime. */
  window._tripRangeMinutesOf = function (iso) {
    if (!iso) return 0;
    var d = new Date(String(iso).length >= 10 ? String(iso) : null);
    if (isNaN(d.getTime())) return 0;
    var base = new Date();
    var todayMidnight = new Date(base.getFullYear(), base.getMonth(), base.getDate()).getTime();
    return Math.round((d.getTime() - todayMidnight) / 60000);
  };

  /** ISO 'YYYY-MM-DDTHH:MM' for N minutes from today-midnight. */
  window._tripRangeISO = function (minutes) {
    var base = new Date();
    var d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    d.setMinutes(d.getMinutes() + Math.round(minutes));
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };

  /**
   * Fractional days from start to end (ISO datetimes), to 3 dp.
   *
   * 3 dp is 1.44-minute granularity; 2 dp (14.4 minutes) cannot express this
   * picker's OWN minimum span. A 1-hour range is 0.0417 d, which rounds to
   * 0.04 = 57.6 min at 2 dp — BELOW both the 60-minute handle gap below and
   * the designer's 1-hour duration floor, so the confirmed plan would be
   * shorter than the one the readout just stated.
   */
  window._tripRangeDurationDays = function (startISO, endISO) {
    var a = new Date(startISO).getTime();
    var b = new Date(endISO).getTime();
    if (isNaN(a) || isNaN(b) || b <= a) return 0;
    return Math.round(((b - a) / 86400000) * 1000) / 1000;
  };

  /** 'Today 06:10' / 'Tomorrow 08:00' / '+2d 08:00' for an ISO datetime. */
  window._tripRangeFormatShort = function (iso) {
    if (!iso) return '—';
    var mins = window._tripRangeMinutesOf(iso);
    var day = Math.floor(mins / 1440);
    var h = Math.floor((mins % 1440) / 60);
    var m = mins % 60;
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var dayLabel = day === 0 ? 'Today' : day === 1 ? 'Tomorrow' : '+' + day + 'd';
    return dayLabel + ' ' + pad(h) + ':' + pad(m);
  };

  // ── HTML ──────────────────────────────────────────────────────────────
  // opts: { prefix, label, value: { startDate, durationDays }, sunTimes }
  function globalGetTripRangePickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'trng';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || 'Start & End';
    var sun = opts.sunTimes || { sunrise: '06:15', sunset: '20:30' };

    var startPresets = [
      { row: 'start', key: 'custom', icon: '✏️', label: 'Custom' },
      { row: 'start', key: 'now', icon: '⏱️', label: 'Now', active: true },
      { row: 'start', key: 'today', icon: '🌅', label: 'Today' },
      { row: 'start', key: 'tomorrow', icon: '🗓️', label: 'Tomorrow' },
      { row: 'start', key: 'after-tomorrow', icon: '📅', label: '+2d' }
    ];
    // Overnight sits before 2-Day (user request): one night out, back at the
    // next day's sunrise — the option between a single day and a 2-day trip.
    var durPresets = [
      { row: 'duration', key: 'custom', icon: '✏️', label: 'Custom' },
      { row: 'duration', key: 'quick', icon: '🥾', label: 'Quick' },
      { row: 'duration', key: 'daytrip', icon: '🥇', label: 'Day trip', active: true },
      { row: 'duration', key: 'overnight', icon: '🌙', label: 'Overnight' },
      { row: 'duration', key: 'weekend', icon: '🗺️', label: '2-Day' },
      { row: 'duration', key: '3day', icon: '🏔️', label: '3-day' }
    ];

    function rowHtml(presets) {
      return presets.map(function (p) {
        return '<button type="button" class="trng-preset' + (p.active ? ' active' : '') + (p.key === 'custom' ? ' trng-custom' : '') + '" data-row="' + p.row + '" data-key="' + p.key + '" aria-pressed="' + (p.active ? 'true' : 'false') + '">'
          + '<span class="trng-preset-ico" aria-hidden="true">' + p.icon + '</span>'
          + '<span class="trng-preset-label">' + p.label + '</span>'
          + '</button>';
      }).join('');
    }

    return '<div class="trng-root" id="' + id('root') + '">'
      + '<div class="trng-label">' + label + '</div>'
      + '<div class="trng-display">'
        + '<div class="trng-display-col">'
          + '<div class="trng-display-label">Start</div>'
          + '<div class="trng-display-val" id="' + id('start-val') + '">—</div>'
        + '</div>'
        + '<div class="trng-display-arrow" aria-hidden="true">→</div>'
        + '<div class="trng-display-col">'
          + '<div class="trng-display-label">End</div>'
          + '<div class="trng-display-val" id="' + id('end-val') + '">—</div>'
        + '</div>'
        + '<div class="trng-display-col trng-display-dur">'
          + '<div class="trng-display-label">Duration</div>'
          + '<div class="trng-display-val" id="' + id('dur-val') + '">—</div>'
        + '</div>'
      + '</div>'
      + '<div class="trng-bar-wrap" id="' + id('bar') + '">'
        + '<div class="trng-track"></div>'
        + '<div class="trng-fill" id="' + id('fill') + '"></div>'
        + '<div class="trng-day-markers" id="' + id('markers') + '"></div>'
        + '<div class="trng-handle trng-handle-start" id="' + id('handle-start') + '" role="slider" aria-label="Start" tabindex="0"></div>'
        + '<div class="trng-handle trng-handle-end" id="' + id('handle-end') + '" role="slider" aria-label="End" tabindex="0"></div>'
      + '</div>'
      + '<div class="trng-day-labels" id="' + id('day-labels') + '"></div>'
      + '<button type="button" class="trng-toggle" id="' + id('toggle') + '" aria-expanded="false">'
        + '<span class="trng-toggle-arrow" aria-hidden="true">▼</span>'
        + '<span class="trng-toggle-label">Quick select</span>'
      + '</button>'
      // Collapsed by default: the Quick select rows (and their divider)
      // start hidden; the toggle's click wiring flips aria-expanded +
      // the hidden attributes (TripPicker.css pins the [hidden] override).
      + '<div class="trng-presets-start" id="' + id('presets-start') + '" hidden>' + rowHtml(startPresets) + '</div>'
      + '<div class="trng-divider" aria-hidden="true" hidden></div>'
      + '<div class="trng-presets-duration" id="' + id('presets-duration') + '" hidden>' + rowHtml(durPresets) + '</div>'
      + '<div class="trng-footer">'
        + '<button type="button" class="trng-cancel" id="' + id('cancel') + '">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.cancel', 'Cancel')) || 'Cancel') + '</button>'
        + '<button type="button" class="trng-confirm" id="' + id('confirm') + '">Confirm</button>'
      + '</div>'
    + '</div>';
  }
  window.globalGetTripRangePickerHtml = globalGetTripRangePickerHtml;

  // ── Instance wiring ──────────────────────────────────────────────────
  var _instances = {};

  function globalInitTripRangePicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };
    var sun = opts.sunTimes || { sunrise: '06:15', sunset: '20:30' };
    function hhmmToMins(hhmm) {
      var s = String(hhmm || '06:15').split(':');
      return Number(s[0]) * 60 + Number(s[1]);
    }
    var SUNRISE = hhmmToMins(sun.sunrise);
    var SUNSET = hhmmToMins(sun.sunset);

    var root = (typeof document !== 'undefined') ? document.getElementById(id('root')) : null;
    var destroyFns = [];

    // Model: startMins / endMins in minutes from today-midnight.
    var todayMins = new Date().getHours() * 60 + new Date().getMinutes();

    var value = opts.value || {};
    // Which duration BESIDE length shaped the value (see the range doc):
    // 'overnight' survives handle drags only as long as the drag hasn't
    // redefined the range, hence the clear in selectCustomBothRows.
    var activeDurKey = value.durationKey || '';
    var startMins, endMins;
    if (value.startDate) {
      startMins = clamp(window._tripRangeMinutesOf(value.startDate), todayMins, TOTAL_MINS - MIN_GAP_MINS);
      endMins = value.endDate
        ? clamp(window._tripRangeMinutesOf(value.endDate), startMins + MIN_GAP_MINS, TOTAL_MINS)
        : clamp(startMins + (typeof value.durationDays === 'number' ? value.durationDays * 1440 : MIN_GAP_MINS), startMins + MIN_GAP_MINS, TOTAL_MINS);
    } else {
      startMins = clamp(todayMins + 10, todayMins, TOTAL_MINS - MIN_GAP_MINS - 60);
      endMins = clamp(SUNSET, startMins + MIN_GAP_MINS, TOTAL_MINS);
    }
    if (endMins < startMins + MIN_GAP_MINS) endMins = startMins + MIN_GAP_MINS;

    function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

    function startISO() { return window._tripRangeISO(startMins); }
    function endISO() { return window._tripRangeISO(endMins); }

    function rangeOf() {
      return {
        startDate: startISO(),
        endDate: endISO(),
        durationDays: window._tripRangeDurationDays(startISO(), endISO()),
        durationKey: activeDurKey
      };
    }

    function syncUI() {
      if (!root) return;
      var startPct = startMins / TOTAL_MINS;
      var endPct = endMins / TOTAL_MINS;
      var sHandle = document.getElementById(id('handle-start'));
      var eHandle = document.getElementById(id('handle-end'));
      var fill = document.getElementById(id('fill'));
      if (sHandle) {
        sHandle.style.left = (startPct * 100) + '%';
        sHandle.setAttribute('aria-valuenow', String(startMins));
        sHandle.setAttribute('aria-valuemin', String(todayMins));
        sHandle.setAttribute('aria-valuemax', String(TOTAL_MINS));
      }
      if (eHandle) {
        eHandle.style.left = (endPct * 100) + '%';
        eHandle.setAttribute('aria-valuenow', String(endMins));
        eHandle.setAttribute('aria-valuemin', String(startMins + MIN_GAP_MINS));
        eHandle.setAttribute('aria-valuemax', String(TOTAL_MINS));
      }
      if (fill) {
        fill.style.left = (startPct * 100) + '%';
        fill.style.width = ((endPct - startPct) * 100) + '%';
      }
      var sVal = document.getElementById(id('start-val'));
      var eVal = document.getElementById(id('end-val'));
      var dVal = document.getElementById(id('dur-val'));
      if (sVal) sVal.textContent = window._tripRangeFormatShort(startISO());
      if (eVal) eVal.textContent = window._tripRangeFormatShort(endISO());
      if (dVal) {
        var days = rangeOf().durationDays;
        dVal.textContent = days >= 1 ? days + 'd' : Math.max(1, Math.round(days * 24)) + 'h';
      }
    }

    function renderDayMarkers() {
      if (!root) return;
      var markers = document.getElementById(id('markers'));
      var labels = document.getElementById(id('day-labels'));
      if (!markers || !labels) return;
      markers.innerHTML = '';
      labels.innerHTML = '';
      var now = new Date();
      for (var i = 0; i <= TOTAL_DAYS; i++) {
        var marker = document.createElement('div');
        marker.className = 'trng-day-marker';
        marker.style.left = ((i / TOTAL_DAYS) * 100) + '%';
        markers.appendChild(marker);
        var label = document.createElement('div');
        var d = new Date(now);
        d.setDate(d.getDate() + i);
        var pad = function (n) { return String(n).padStart(2, '0'); };
        label.textContent = i === 0 ? 'Today' : pad(d.getMonth() + 1) + '/' + pad(d.getDate());
        labels.appendChild(label);
      }
    }

    /** Minutes-from-today-midnight of the NEXT day's sunrise for a start:
     *  the anchor an OVERNIGHT pick promises. A start already past that
     *  sunrise rolls to the following one, exactly like the day-trip preset's
     *  own "floor past the promise" rule. */
    function overnightEndFor(startM) {
      var day = Math.floor(startM / 1440);
      var candidate = (day + 1) * 1440 + SUNRISE;
      if (candidate < startM + MIN_GAP_MINS) candidate = (day + 2) * 1440 + SUNRISE;
      return clamp(candidate, startM + MIN_GAP_MINS, TOTAL_MINS);
    }

    function setRange(nextStart, nextEnd, emit) {
      startMins = clamp(nextStart, todayMins, TOTAL_MINS - MIN_GAP_MINS);
      endMins = clamp(nextEnd, startMins + MIN_GAP_MINS, TOTAL_MINS);
      syncUI();
      if (emit !== false && callbacks.onChange) callbacks.onChange(rangeOf());
    }

    function selectCustomBothRows() {
      // Single-select contract per row (user report): only ONE preset may
      // stay highlighted in each row. Clear every preset in the row FIRST
      // (the previously active Now/Today/Tomorrow/Quick/… chip included),
      // then mark that row's Custom chip — so Now + Custom can never be
      // highlighted together, and a handle drag flips both rows to Custom.
      // A drag is a hand-made range, so it also retires the overnight shape.
      activeDurKey = '';
      var rows = ['start', 'duration'];
      for (var r = 0; r < rows.length; r++) {
        var rowBtns = document.querySelectorAll('#' + prefix + '-root .trng-preset[data-row="' + rows[r] + '"]');
        for (var i = 0; i < rowBtns.length; i++) {
          rowBtns[i].classList.remove('active');
          rowBtns[i].setAttribute('aria-pressed', 'false');
        }
        var btn = document.querySelector('#' + prefix + '-root .trng-custom[data-row="' + rows[r] + '"]');
        if (btn) {
          btn.classList.add('active');
          btn.setAttribute('aria-pressed', 'true');
        }
      }
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn, passive) {
        if (!el) return;
        el.addEventListener(evt, fn, passive);
        destroyFns.push(function () { el.removeEventListener(evt, fn, passive); });
      };

      function bindHandle(handleId, isStart) {
        var handle = document.getElementById(handleId);
        if (!handle) return;
        var dragging = false;
        function apply(e) {
          var bar = document.getElementById(id('bar'));
          if (!bar) return;
          var rect = bar.getBoundingClientRect();
          var clientX = e.touches ? e.touches[0].clientX : e.clientX;
          var pct = clamp((clientX - rect.left) / (rect.width || 1), 0, 1);
          var mins = Math.round(pct * TOTAL_MINS);
          if (isStart) {
            setRange(mins, endMins);
          } else {
            setRange(startMins, mins);
          }
          selectCustomBothRows();
        }
        function startDrag(e) {
          dragging = true;
          apply(e);
        }
        function moveDrag(e) {
          if (!dragging) return;
          apply(e);
        }
        function endDrag() { dragging = false; }
        on(handle, 'mousedown', startDrag);
        on(handle, 'touchstart', startDrag, true);
        if (typeof document !== 'undefined') {
          on(document, 'mousemove', moveDrag);
          on(document, 'touchmove', moveDrag, true);
          on(document, 'mouseup', endDrag);
          on(document, 'touchend', endDrag);
        }
        on(handle, 'keydown', function (e) {
          var step = e.shiftKey ? 60 : 15;
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            if (isStart) setRange(startMins - step, endMins);
            else setRange(startMins, endMins - step);
            selectCustomBothRows();
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (isStart) setRange(startMins + step, endMins);
            else setRange(startMins, endMins + step);
            selectCustomBothRows();
          }
        });
      }

      bindHandle(id('handle-start'), true);
      bindHandle(id('handle-end'), false);

      var toggleBtn = document.getElementById(id('toggle'));
      var startRow = document.getElementById(id('presets-start'));
      var durRow = document.getElementById(id('presets-duration'));
      var divider = document.querySelector('#' + prefix + '-root .trng-divider');
      if (toggleBtn) on(toggleBtn, 'click', function () {
        var expanded = toggleBtn.getAttribute('aria-expanded') !== 'true';
        toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        if (startRow) startRow.hidden = !expanded;
        if (durRow) durRow.hidden = !expanded;
        if (divider) divider.hidden = !expanded;
      });

      var presetBtns = document.querySelectorAll('#' + prefix + '-root .trng-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        (function (btn) {
          on(btn, 'click', function () {
            var row = btn.getAttribute('data-row');
            var key = btn.getAttribute('data-key');
            if (btn.classList.contains('trng-custom')) {
              selectCustomBothRows();
              return;
            }
            // Clear the row's active preset, then mark this one.
            var rowBtns = document.querySelectorAll('#' + prefix + '-root .trng-preset[data-row="' + row + '"]');
            for (var r = 0; r < rowBtns.length; r++) {
              rowBtns[r].classList.remove('active');
              rowBtns[r].setAttribute('aria-pressed', 'false');
            }
            btn.classList.add('active');
            btn.setAttribute('aria-pressed', 'true');

            if (row === 'start') {
              var next;
              if (key === 'now') next = todayMins + 10;
              else if (key === 'today') next = todayMins + 120;
              else if (key === 'tomorrow') next = 1440 + SUNRISE;
              else if (key === 'after-tomorrow') next = 2 * 1440 + SUNRISE;
              else return;
              startMins = clamp(next, todayMins, TOTAL_MINS - MIN_GAP_MINS);
              if (endMins <= startMins + MIN_GAP_MINS) {
                endMins = clamp(startMins + 120, startMins + MIN_GAP_MINS, TOTAL_MINS);
              }
              // An overnight plan must keep meaning "tomorrow's sunrise": a
              // new start DAY moves that sunrise with it instead of leaving
              // the old day's end time attached to the new departure.
              if (activeDurKey === 'overnight') {
                endMins = overnightEndFor(startMins);
              }
              syncUI();
            } else if (row === 'duration') {
              activeDurKey = key;
              var startDay = Math.floor(startMins / 1440);
              var candidate;
              // Each preset promises a LENGTH, and its end is anchored to a
              // sunset (~20:30). The old flat 120-minute floor let a
              // late-evening start collapse that promise: "Today" puts the
              // start at now + 2h, so clicking "2-Day" at 20:30 produced an
              // end of tomorrow's sunset — a 22h trip, under the single day
              // the label sells. Multi-day presets are floored at their own
              // day count so the span always matches the label; daytime
              // starts keep the plain start-day + N calendar shape.
              var minSpanMins = key === 'weekend' ? 1440 : (key === '3day' ? 2880 : 120);
              if (key === 'quick') candidate = startMins + 180;
              else if (key === 'overnight') {
                candidate = overnightEndFor(startMins);
              }
              else if (key === 'daytrip') {
                candidate = startDay * 1440 + SUNSET;
                if (candidate < startMins + minSpanMins) candidate = (startDay + 1) * 1440 + SUNSET;
              } else if (key === 'weekend') {
                candidate = (startDay + 1) * 1440 + SUNSET;
                if (candidate < startMins + minSpanMins) candidate = (startDay + 2) * 1440 + SUNSET;
              } else if (key === '3day') {
                candidate = (startDay + 2) * 1440 + SUNSET;
                if (candidate < startMins + minSpanMins) candidate = (startDay + 3) * 1440 + SUNSET;
              } else return;
              endMins = clamp(candidate, startMins + MIN_GAP_MINS, TOTAL_MINS);
              syncUI();
            }
            if (callbacks.onChange) callbacks.onChange(rangeOf());
          });
        })(presetBtns[i]);
      }

      var cancelBtn = document.getElementById(id('cancel'));
      if (cancelBtn) on(cancelBtn, 'click', function () {
        if (callbacks.onCancel) callbacks.onCancel();
      });
      var confirmBtn = document.getElementById(id('confirm'));
      if (confirmBtn) on(confirmBtn, 'click', function () {
        if (callbacks.onConfirm) callbacks.onConfirm(rangeOf());
      });
    }

    renderDayMarkers();
    bind();
    syncUI();

    var api = {
      getValue: function () { return rangeOf(); },
      setValue: function (v) {
        v = v || {};
        // Re-seeding with an explicit durationKey keeps the overnight shape
        // (a caller restoring a saved pick); seeding without one clears it.
        if (typeof v.durationKey === 'string') activeDurKey = v.durationKey;
        if (v.startDate) {
          startMins = clamp(window._tripRangeMinutesOf(v.startDate), todayMins, TOTAL_MINS - MIN_GAP_MINS);
          endMins = v.endDate
            ? clamp(window._tripRangeMinutesOf(v.endDate), startMins + MIN_GAP_MINS, TOTAL_MINS)
            : clamp(startMins + (typeof v.durationDays === 'number' ? v.durationDays * 1440 : MIN_GAP_MINS), startMins + MIN_GAP_MINS, TOTAL_MINS);
          syncUI();
        }
      },
      destroy: function () {
        for (var i = 0; i < destroyFns.length; i++) {
          try { destroyFns[i](); } catch (_) {}
        }
        destroyFns = [];
        if (_instances[prefix] === api) delete _instances[prefix];
      }
    };

    _instances[prefix] = api;
    return api;
  }
  window.globalInitTripRangePicker = globalInitTripRangePicker;

  function globalDestroyTripRangePicker(prefix) {
    var inst = _instances[prefix];
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  }
  window.globalDestroyTripRangePicker = globalDestroyTripRangePicker;
})();
