/**
 * TripTimePicker.mjs — CANONICAL Time Picker.
 * =====================================================================
 * 1:1 port of the "Start Time" demo from
 * proposal/trip_start_picker_mockup.html: an interactive analog clock
 * (inner ring = hour, outer ring = minute), 9 quick presets, sunrise /
 * sunset pills (driven by the host via setSunTimes), manual hour + minute
 * inputs with AM/PM, a Now shortcut, and Cancel / Confirm. Works in two
 * modes:
 *
 *   - popover: a trigger button + anchored popover (mockup-faithful)
 *   - inline:  the bare time panel, embedded by the host (used by the
 *              Trip Designer When section's inline Trip Start picker)
 *
 * Component contract (mirrors src/components/SetLocationPicker.mjs):
 *   globalGetTripTimePickerHtml(opts)          → html string (prefixed ids)
 *   globalInitTripTimePicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripTimePicker(prefix)        → cleanup convenience
 *
 * callbacks: { onChange('HH:MM' 24h), onConfirm('HH:MM' 24h) }
 * opts:      { initial: 'HH:MM', popover: bool,
 *              sunTimes: { sunrise: 'HH:MM', sunset: 'HH:MM' },
 *              label: 'Start Time' }
 * api:       { getValue(), setValue('HH:MM'), setSunTimes(sr, ss),
 *              open(), close(), isOpen(), destroy() }
 *
 * Pure helpers exposed on window for unit tests:
 *   _tripTimePickerTo12(h24)                → { h12, ampm }
 *   _tripTimePickerTo24(h12, m, ampm)       → 'HH:MM'
 *   _tripTimePickerHandAngle(h24, minute)   → { hourDeg, minuteDeg }
 *   _tripTimePickerTimeFromClock(dx, dy, r) → { type, value }
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline). Time values crossing the API boundary are 24h 'HH:MM'.
 *
 * Tests: src/components/TripTimePicker.tests.js
 */

(function () {
  'use strict';

  var PRESET_TIMES = ['05:00', '06:52', '07:30', '08:00', '09:00', '12:00', '18:00', '20:00', '22:00'];
  var PRESET_DEFAULT = '06:52';

  function _ttpT(k,f){ try{ if(typeof window!=='undefined'&&window.globalT){ var v=window.globalT(k); if(v&&v!==k) return v; } }catch(_){} return f; }

  function pad(n) { return String(n).padStart(2, '0'); }

  /** 24h hour → { h12 (1-12), ampm }. */
  window._tripTimePickerTo12 = function (h24) {
    var h = Number(h24);
    if (isNaN(h)) h = 8;
    var ampm = h >= 12 ? 'PM' : 'AM';
    var h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return { h12: h12, ampm: ampm };
  };

  /** 12h hour + minute + ampm → 'HH:MM' (24h). */
  window._tripTimePickerTo24 = function (h12, m, ampm) {
    var h = Number(h12) % 12;
    if (ampm === 'PM') h += 12;
    return pad(h) + ':' + pad(Number(m) || 0);
  };

  /** Analog clock hand angles for a 24h time. */
  window._tripTimePickerHandAngle = function (h24, minute) {
    var hourDeg = (Number(h24) % 12) * 30 + Number(minute) * 0.5;
    var minuteDeg = Number(minute) * 6;
    return { hourDeg: hourDeg, minuteDeg: minuteDeg };
  };

  /**
   * Map a click offset (dx, dy from the clock center, r = clock radius) to
   * a clock selection: the inner ring sets the hour, the outer ring sets
   * the minute (mockup's timeFromClickOnClock math, pure).
   * Returns { type: 'hour' | 'minute', value }.
   */
  window._tripTimePickerTimeFromClock = function (dx, dy, r) {
    var angle = Math.atan2(dy, dx) * (180 / Math.PI);
    angle = (angle + 90 + 360) % 360; // 0° at top, clockwise
    var minute = Math.round(angle / 6) % 60;
    var hour12 = Math.round(angle / 30) % 12 || 12;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var innerRadius = r * 0.45;
    if (dist < innerRadius) return { type: 'hour', value: hour12 };
    return { type: 'minute', value: minute };
  };

  // ── HTML ──────────────────────────────────────────────────────────────
  // opts: { prefix, label, value('HH:MM'), popover(bool),
  //         sunTimes: { sunrise, sunset } }
  function globalGetTripTimePickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'ttp';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || 'Start Time';
    var value = opts.value || PRESET_DEFAULT;
    var popover = !!opts.popover;
    // Combined-mode opt (mockup section 3): the host renders its own
    // Cancel/✓ Apply footer, so the panel keeps only the clock + pills +
    // presets + manual inputs (no "Select Time / Now" head, no footer).
    var hideFooter = !!opts.hideFooter;
    var sun = opts.sunTimes || { sunrise: '06:15', sunset: '20:30' };
    var h12 = window._tripTimePickerTo12(Number(value.split(':')[0]));

    // Analog clock hour ticks (12 markers, major every 3h) — mockup's
    // addHourMarkers renders these statically here so the component needs
    // no extra DOM creation pass.
    var markers = '';
    for (var mi = 0; mi < 12; mi++) {
      markers += '<div class="ttp-hour-marker' + (mi % 3 === 0 ? ' major' : '') + '" style="transform:rotate(' + (mi * 30) + 'deg) translateY(-76px)"></div>';
    }

    var trigger = popover
      ? '<button type="button" class="ttp-trigger" id="' + id('trigger') + '" aria-haspopup="dialog" aria-expanded="false" aria-label="'+_ttpT('tripTimePicker.pickStart','Pick a start time')+'">'
          + '<span class="ttp-trigger-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgClock || '🕐') + '</span>'
          + '<span class="ttp-trigger-val" id="' + id('val') + '">' + h12.h12 + ':' + (value.split(':')[1] || '00') + ' ' + h12.ampm + '</span>'
          + '<span class="ttp-trigger-caret" aria-hidden="true">▾</span>'
        + '</button>'
      : '';

    var presets = PRESET_TIMES.map(function (t) {
      var active = t === value;
      return '<button type="button" class="ttp-preset' + (active ? ' active' : '') + '" data-time="' + t + '">' + t + '</button>';
    }).join('');

    var panel =
      '<div class="ttp-panel' + (popover ? ' ttp-popover' : '') + '" id="' + id('panel') + '" role="' + (popover ? 'dialog' : 'group') + '" aria-label="'+_ttpT('tripTimePicker.aria','Time picker')+'">'
        + (popover ? '' : '<div class="ttp-label">' + label + '</div>')
        + (hideFooter ? '' : '<div class="ttp-head">'
          + '<div class="ttp-head-title">'+_ttpT('tripTimePicker.selectTime','Select Time')+'</div>'
          + '<button type="button" class="ttp-now-btn" id="' + id('now') + '">' + _ttpT('tripTimePicker.now','Now') + '</button>'
        + '</div>')
        + '<div class="ttp-clock" id="' + id('clock') + '" role="img" aria-label="'+_ttpT('tripTimePicker.clockAria','Clock: click the inner ring for the hour, outer ring for the minute')+'">'
          + '<div class="ttp-clock-center"></div>'
          + markers
          + '<div class="ttp-hand ttp-hand-hour" id="' + id('hour-hand') + '"></div>'
          + '<div class="ttp-hand ttp-hand-minute" id="' + id('minute-hand') + '"></div>'
        + '</div>'
        + '<div class="ttp-pills">'
          + '<button type="button" class="ttp-pill sunrise" data-time="' + sun.sunrise + '">' + '🌅 ' + _ttpT('tripTimePicker.sunrise','Sunrise') + ' ' + sun.sunrise + '</button>'
          + '<button type="button" class="ttp-pill sunset" data-time="' + sun.sunset + '">' + '🌇 ' + _ttpT('tripTimePicker.sunset','Sunset') + ' ' + sun.sunset + '</button>'
        + '</div>'
        + '<div class="ttp-presets">' + presets + '</div>'
        + '<div class="ttp-manual">'
          + '<input type="number" class="ttp-input" id="' + id('hour') + '" value="' + h12.h12 + '" min="1" max="12" aria-label="'+_ttpT('tripTimePicker.hour','Hour')+'">'
          + '<span class="ttp-sep" aria-hidden="true">:</span>'
          + '<input type="number" class="ttp-input" id="' + id('minute') + '" value="' + (value.split(':')[1] || '00') + '" min="0" max="59" aria-label="'+_ttpT('tripTimePicker.minute','Minute')+'">'
          + '<div class="ttp-ampm">'
            + '<button type="button" class="ttp-ampm-btn' + (h12.ampm === 'AM' ? ' active' : '') + '" data-ampm="AM">AM</button>'
            + '<button type="button" class="ttp-ampm-btn' + (h12.ampm === 'PM' ? ' active' : '') + '" data-ampm="PM">PM</button>'
          + '</div>'
        + '</div>'
        + (hideFooter ? '' : '<div class="ttp-footer">'
          + '<button type="button" class="ttp-cancel" id="' + id('cancel') + '">' + _ttpT('common.cancel','Cancel') + '</button>'
          + '<button type="button" class="ttp-confirm" id="' + id('confirm') + '">' + _ttpT('common.confirm','Confirm') + '</button>'
        + '</div>')
      + '</div>';

    return (popover ? '<div class="ttp-root">' + trigger + panel + '</div>' : panel);
  }
  window.globalGetTripTimePickerHtml = globalGetTripTimePickerHtml;

  // ── Instance wiring ──────────────────────────────────────────────────
  var _instances = {};

  function globalInitTripTimePicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };
    var popover = !!opts.popover;

    var initialHM = (opts.initial && /^\d{2}:\d{2}$/.test(opts.initial)) ? opts.initial : PRESET_DEFAULT;
    var h24 = Number(initialHM.split(':')[0]);
    var min = Number(initialHM.split(':')[1]);

    var root = (typeof document !== 'undefined') ? document.getElementById(id('panel')) : null;
    var destroyFns = [];
    var isOpen = false;
    var sunTimes = { sunrise: '06:15', sunset: '20:30' };
    if (opts.sunTimes && opts.sunTimes.sunrise && opts.sunTimes.sunset) {
      sunTimes = { sunrise: opts.sunTimes.sunrise, sunset: opts.sunTimes.sunset };
    }

    function syncUI() {
      if (!root) return;
      var to12 = window._tripTimePickerTo12(h24);
      var angles = window._tripTimePickerHandAngle(h24, min);
      var hourHand = document.getElementById(id('hour-hand'));
      var minuteHand = document.getElementById(id('minute-hand'));
      var hourInput = document.getElementById(id('hour'));
      var minuteInput = document.getElementById(id('minute'));
      var valEl = document.getElementById(id('val'));
      var hour24 = pad(h24);
      var min24 = pad(min);

      if (hourHand) hourHand.style.transform = 'rotate(' + angles.hourDeg + 'deg)';
      if (minuteHand) minuteHand.style.transform = 'rotate(' + angles.minuteDeg + 'deg)';
      if (hourInput) hourInput.value = String(to12.h12);
      if (minuteInput) minuteInput.value = min24;
      if (valEl) valEl.textContent = to12.h12 + ':' + min24 + ' ' + to12.ampm;

      var ampmBtns = document.querySelectorAll('#' + prefix + '-panel .ttp-ampm-btn');
      for (var a = 0; a < ampmBtns.length; a++) {
        var on = ampmBtns[a].getAttribute('data-ampm') === to12.ampm;
        ampmBtns[a].classList.toggle('active', on);
      }
      var presetBtns = document.querySelectorAll('#' + prefix + '-panel .ttp-preset');
      for (var p = 0; p < presetBtns.length; p++) {
        var isMatch = presetBtns[p].getAttribute('data-time') === hour24 + ':' + min24;
        presetBtns[p].classList.toggle('active', isMatch);
      }
      var pillBtns = document.querySelectorAll('#' + prefix + '-panel .ttp-pill');
      for (var s = 0; s < pillBtns.length; s++) {
        var isPill = pillBtns[s].getAttribute('data-time') === hour24 + ':' + min24;
        pillBtns[s].classList.toggle('active', isPill);
      }
    }

    function emitChange() {
      if (callbacks.onChange) callbacks.onChange(window._tripTimePickerTo24(h24, min, window._tripTimePickerTo12(h24).ampm));
    }

    function setH(h) { h24 = ((Number(h) - 1 + 12) % 12) + 1; syncUI(); emitChange(); }
    function setMin(m) { min = Math.max(0, Math.min(59, Number(m) || 0)); syncUI(); emitChange(); }

    function applyClockHit(hit) {
      if (hit.type === 'hour') setH(hit.value);
      else setMin(hit.value);
    }

    function applyNow() {
      var now = new Date();
      h24 = now.getHours();
      min = now.getMinutes();
      syncUI();
      emitChange();
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn) {
        if (!el) return;
        el.addEventListener(evt, fn);
        destroyFns.push(function () { el.removeEventListener(evt, fn); });
      };

      var clock = document.getElementById(id('clock'));
      var confirmBtn = document.getElementById(id('confirm'));
      var cancelBtn = document.getElementById(id('cancel'));
      var nowBtn = document.getElementById(id('now'));
      var hourInput = document.getElementById(id('hour'));
      var minuteInput = document.getElementById(id('minute'));
      var trigger = document.getElementById(id('trigger'));

      if (clock) {
        // Drag-to-set clock: mousedown/touchstart starts the drag, then
        // document mousemove/touchmove applies while dragging.
        var dragging = false;
        function apply(e) {
          var rect = clock.getBoundingClientRect();
          var cx = rect.left + rect.width / 2;
          var cy = rect.top + rect.height / 2;
          var clientX = e.touches ? e.touches[0].clientX : e.clientX;
          var clientY = e.touches ? e.touches[0].clientY : e.clientY;
          var r = Math.max(1, rect.width / 2);
          applyClockHit(window._tripTimePickerTimeFromClock(clientX - cx, clientY - cy, r));
        }
        on(clock, 'mousedown', function (e) { dragging = true; apply(e); });
        on(clock, 'touchstart', function (e) { dragging = true; apply(e); });
        on(document, 'mousemove', function (e) { if (dragging) apply(e); });
        on(document, 'touchmove', function (e) { if (dragging) apply(e); });
        on(document, 'mouseup', function () { dragging = false; });
        on(document, 'touchend', function () { dragging = false; });
      }

      on(confirmBtn, 'click', function () {
        var hm = window._tripTimePickerTo24(h24, min, window._tripTimePickerTo12(h24).ampm);
        if (callbacks.onConfirm) callbacks.onConfirm(hm);
        emitChange();
        if (popover) close();
      });
      on(cancelBtn, 'click', function () { if (popover) close(); });

      on(nowBtn, 'click', applyNow);

      if (hourInput) on(hourInput, 'input', function () { setH(hourInput.value); });
      if (minuteInput) on(minuteInput, 'input', function () { setMin(minuteInput.value); });

      var ampmBtns = document.querySelectorAll('#' + prefix + '-panel .ttp-ampm-btn');
      for (var a = 0; a < ampmBtns.length; a++) {
        (function (btn) {
          on(btn, 'click', function () {
            var to12 = window._tripTimePickerTo12(h24);
            h24 = Number(window._tripTimePickerTo24(to12.h12, min, btn.getAttribute('data-ampm')).split(':')[0]);
            syncUI();
            emitChange();
          });
        })(ampmBtns[a]);
      }

      var presetBtns = document.querySelectorAll('#' + prefix + '-panel .ttp-preset');
      for (var p = 0; p < presetBtns.length; p++) {
        (function (btn) {
          on(btn, 'click', function () {
            var parts = String(btn.getAttribute('data-time') || '08:00').split(':');
            h24 = Number(parts[0]);
            min = Number(parts[1]);
            syncUI();
            emitChange();
          });
        })(presetBtns[p]);
      }

      var pillBtns = document.querySelectorAll('#' + prefix + '-panel .ttp-pill');
      for (var s = 0; s < pillBtns.length; s++) {
        (function (btn) {
          on(btn, 'click', function () {
            var parts = String(btn.getAttribute('data-time') || '06:15').split(':');
            h24 = Number(parts[0]);
            min = Number(parts[1]);
            syncUI();
            emitChange();
          });
        })(pillBtns[s]);
      }

      if (popover && trigger) {
        on(trigger, 'click', function () { isOpen ? close() : open(); });
        on(trigger, 'keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); isOpen ? close() : open(); }
        });
        on(document, 'click', function (ev) {
          if (!isOpen) return;
          var t = ev && ev.target;
          var inside = t && typeof t.closest === 'function' && t.closest('.ttp-root, .ttp-popover');
          if (!inside) close();
        });
        on(document, 'keydown', function (ev) {
          if (ev.key === 'Escape') close();
        });
      }
    }

    function open() {
      isOpen = true;
      if (root) {
        root.classList.add('open');
        var trigger = document.getElementById(id('trigger'));
        if (trigger) trigger.setAttribute('aria-expanded', 'true');
      }
    }

    function close() {
      isOpen = false;
      if (root) {
        root.classList.remove('open');
        var trigger = document.getElementById(id('trigger'));
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
      }
    }

    bind();
    syncUI();

    var api = {
      getValue: function () { return window._tripTimePickerTo24(h24, min, window._tripTimePickerTo12(h24).ampm); },
      setValue: function (hm) {
        if (!hm || !/^\d{1,2}:\d{1,2}$/.test(String(hm))) return;
        var parts = String(hm).split(':');
        h24 = Number(parts[0]);
        min = Number(parts[1]);
        syncUI();
      },
      setSunTimes: function (sunrise, sunset) {
        if (sunrise) sunTimes.sunrise = sunrise;
        if (sunset) sunTimes.sunset = sunset;
        if (!root) return;
        var pills = document.querySelectorAll('#' + prefix + '-panel .ttp-pill');
        for (var i = 0; i < pills.length; i++) {
          var isRise = pills[i].classList.contains('sunrise');
          var isSet = pills[i].classList.contains('sunset');
          if (isRise) {
            pills[i].textContent = '🌅 ' + _ttpT('tripTimePicker.sunrise','Sunrise') + ' ' + sunTimes.sunrise;
            pills[i].setAttribute('data-time', sunTimes.sunrise);
          } else if (isSet) {
            pills[i].textContent = '🌇 ' + _ttpT('tripTimePicker.sunset','Sunset') + ' ' + sunTimes.sunset;
            pills[i].setAttribute('data-time', sunTimes.sunset);
          }
        }
        syncUI();
      },
      open: open,
      close: close,
      isOpen: function () { return isOpen; },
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
  window.globalInitTripTimePicker = globalInitTripTimePicker;

  function globalDestroyTripTimePicker(prefix) {
    var inst = _instances[prefix];
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  }
  window.globalDestroyTripTimePicker = globalDestroyTripTimePicker;
})();
