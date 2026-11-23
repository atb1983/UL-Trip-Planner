/**
 * TripDurationPicker.mjs — CANONICAL Trip Duration Picker.
 * =====================================================================
 * 1:1 port of the "Duration" demo from
 * proposal/trip_start_picker_mockup.html: a 2-column preset grid (1 Hour
 * · 2 Hours · Half Day · Full Day · Weekend · Week Long, each with an
 * icon + label + sub), a 1–24h slider with live readout, a custom
 * number input with HRS/DAYS unit toggle ("Up to 365 days"), and a
 * Cancel / Confirm footer. Renders inline by design (the Trip Designer
 * When section's Trip Duration CUSTOM pill reveals it in the body).
 *
 * Component contract (mirrors src/components/SetLocationPicker.mjs):
 *   globalGetTripDurationPickerHtml(opts)           → html string
 *   globalInitTripDurationPicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripDurationPicker(prefix)         → cleanup
 *
 * callbacks: { onChange(days), onConfirm(days), onCancel() }
 * opts:      { prefix, label, initial: days (number),
 *              min, max (hours — slider bounds) }
 * api:       { getValue() → days, setValue(days), destroy() }
 *   The API boundary is numeric DAYS (the Trip Designer's state unit);
 *   internally the picker keeps the mockup's { value, unit } model
 *   ('hour' | 'day') and converts on the way out (hours/24).
 *
 * Pure helpers exposed on window for unit tests:
 *   _tripDurationChips()   → [{ value, unit, icon, label, sub }]
 *   _tripDurationHours(d)  → compact '6h' / '3d' summary string
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline). User-facing strings are fixed en (the pre-existing timing
 * panel they replace was hardcoded English too; labels pass via opts).
 *
 * Tests: src/components/TripDurationPicker.tests.js
 */

(function () {
  'use strict';

  var DEFAULT_MIN_HOURS = 1;
  var DEFAULT_MAX_HOURS = 24;
  var DEFAULT_MAX_DAYS = 30;

  window._tripDurationChips = function () {
    return [
      { value: 1,  unit: 'hour', icon: '🥾', label: '1 Hour',    sub: 'Quick hike' },
      { value: 2,  unit: 'hour', icon: '🚶', label: '2 Hours',   sub: 'Short walk' },
      { value: 4,  unit: 'hour', icon: '🏕️', label: 'Half Day',  sub: '4 hours' },
      { value: 8,  unit: 'hour', icon: '🥇', label: 'Full Day',  sub: '8 hours' },
      { value: 3,  unit: 'day',  icon: '🗺️', label: 'Weekend',   sub: '3 days' },
      { value: 7,  unit: 'day',  icon: '🏔️', label: 'Week Long', sub: '7 days' }
    ];
  };

  /** Compact summary string from numeric days ('6h' / '3d' / '—'). */
  window._tripDurationHours = function (days) {
    if (days === null || days === undefined || days === '') return '—';
    days = Number(days);
    if (isNaN(days) || days < 0) return '—';
    if (days < 1) {
      var hrs = Math.max(1, Math.round(days * 24));
      return hrs + 'h';
    }
    return (days % 1 === 0 ? String(days) : String(Math.round(days * 10) / 10)) + 'd';
  };

  /** '3 days' / '8 hrs' — the mockup's slider readout format. */
  function formatReadout(value, unit) {
    if (unit === 'hour') {
      return value + (value === 1 ? ' hr' : ' hrs');
    }
    return value + (value === 1 ? ' day' : ' days');
  }

  // ── HTML ──────────────────────────────────────────────────────────────
  // opts: { prefix, label, value (days), min (hours), max (hours) }
  function globalGetTripDurationPickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'tdur';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || 'Trip Duration';
    var minH = opts.min !== undefined ? opts.min : DEFAULT_MIN_HOURS;
    var maxH = opts.max !== undefined ? opts.max : DEFAULT_MAX_HOURS;
    var days = typeof opts.value === 'number' ? opts.value
      : (typeof opts.initial === 'number' ? opts.initial : 1);

    // Seed { value, unit } from days.
    var unit = days < 1 ? 'hour' : 'day';
    var value = unit === 'hour' ? Math.max(1, Math.round(days * 24)) : Math.round(days) || 1;

    var presets = window._tripDurationChips().map(function (c) {
      var active = c.value === value && c.unit === unit;
      return '<button type="button" class="tdur-preset' + (active ? ' active' : '') + '" data-dur="' + c.value + '" data-unit="' + c.unit + '" aria-pressed="' + (active ? 'true' : 'false') + '">'
        + '<span class="tdur-ico" aria-hidden="true">' + c.icon + '</span>'
        + '<span><span class="tdur-label">' + c.label + '</span><span class="tdur-sub">' + c.sub + '</span></span>'
        + '</button>';
    }).join('');

    var sliderMax = unit === 'hour' ? maxH : DEFAULT_MAX_DAYS;

    return '<div class="tdur-root" id="' + id('root') + '">'
      + '<div class="tdur-label">' + label + '</div>'
      + '<div class="tdur-presets" role="group" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('widget.tripDuration.quickDuration')!=='widget.tripDuration.quickDuration')?window.globalT('widget.tripDuration.quickDuration'):'Quick duration') + '">' + presets + '</div>'
      + '<div class="tdur-slider-row">'
        + '<input type="range" class="tdur-slider" id="' + id('range') + '" min="' + minH + '" max="' + sliderMax + '" step="1" value="' + value + '" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('widget.tripDuration.slider')!=='widget.tripDuration.slider')?window.globalT('widget.tripDuration.slider'):'Duration slider') + '">'
        + '<span class="tdur-readout" id="' + id('readout') + '">' + formatReadout(value, unit) + '</span>'
      + '</div>'
      + '<div class="tdur-custom">'
        + '<input type="number" class="tdur-input" id="' + id('input') + '" value="' + value + '" min="1" max="365" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('widget.tripDuration.custom')!=='widget.tripDuration.custom')?window.globalT('widget.tripDuration.custom'):'Custom duration') + '">'
        + '<button type="button" class="tdur-unit' + (unit === 'hour' ? ' active' : '') + '" data-unit="hour" aria-pressed="' + (unit === 'hour' ? 'true' : 'false') + '">HRS</button>'
        + '<button type="button" class="tdur-unit' + (unit === 'day' ? ' active' : '') + '" data-unit="day" aria-pressed="' + (unit === 'day' ? 'true' : 'false') + '">DAYS</button>'
      + '</div>'
      + '<div class="tdur-note">Up to 365 days via custom input</div>'
      + '<div class="tdur-footer">'
        + '<button type="button" class="tdur-cancel" id="' + id('cancel') + '">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.cancel', 'Cancel')) || 'Cancel') + '</button>'
        + '<button type="button" class="tdur-confirm" id="' + id('confirm') + '">Confirm</button>'
      + '</div>'
    + '</div>';
  }
  window.globalGetTripDurationPickerHtml = globalGetTripDurationPickerHtml;

  // ── Instance wiring ──────────────────────────────────────────────────
  var _instances = {};

  function globalInitTripDurationPicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };
    var minH = opts.min !== undefined ? opts.min : DEFAULT_MIN_HOURS;
    var maxH = opts.max !== undefined ? opts.max : DEFAULT_MAX_HOURS;

    var days = typeof opts.initial === 'number' ? opts.initial
      : (typeof opts.value === 'number' ? opts.value : 1);
    var unit = days < 1 ? 'hour' : 'day';
    var value = unit === 'hour' ? Math.max(1, Math.round(days * 24)) : Math.round(days) || 1;

    var root = (typeof document !== 'undefined') ? document.getElementById(id('root')) : null;
    var destroyFns = [];

    function unitMax() { return unit === 'hour' ? maxH : DEFAULT_MAX_DAYS; }

    function clamp(v) {
      v = Number(v);
      if (isNaN(v)) return value;
      return Math.max(1, Math.min(unitMax(), v));
    }

    function daysOf(v, u) { return u === 'hour' ? v / 24 : v; }

    function syncUI() {
      if (!root) return;
      var rangeEl = document.getElementById(id('range'));
      var readoutEl = document.getElementById(id('readout'));
      var inputEl = document.getElementById(id('input'));
      var sliderMax = unitMax();

      if (rangeEl) {
        rangeEl.min = String(minH);
        rangeEl.max = String(sliderMax);
        rangeEl.value = String(value);
      }
      if (readoutEl) readoutEl.textContent = formatReadout(value, unit);
      if (inputEl) inputEl.value = String(value);

      var presetBtns = document.querySelectorAll('#' + prefix + '-root .tdur-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        var match = Number(presetBtns[i].getAttribute('data-dur')) === value
          && presetBtns[i].getAttribute('data-unit') === unit;
        presetBtns[i].classList.toggle('active', match);
        presetBtns[i].setAttribute('aria-pressed', match ? 'true' : 'false');
      }
      var unitBtns = document.querySelectorAll('#' + prefix + '-root .tdur-unit');
      for (var u = 0; u < unitBtns.length; u++) {
        var on = unitBtns[u].getAttribute('data-unit') === unit;
        unitBtns[u].classList.toggle('active', on);
        unitBtns[u].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    function set(valueIn, unitIn, emit) {
      var next = clamp(valueIn);
      var changed = next !== value || unitIn !== unit;
      value = next;
      if (unitIn) unit = unitIn;
      syncUI();
      if (changed && emit !== false && callbacks.onChange) callbacks.onChange(daysOf(value, unit));
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn) {
        if (!el) return;
        el.addEventListener(evt, fn);
        destroyFns.push(function () { el.removeEventListener(evt, fn); });
      };

      var presetBtns = document.querySelectorAll('#' + prefix + '-root .tdur-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        (function (btn) {
          on(btn, 'click', function () {
            set(Number(btn.getAttribute('data-dur')), btn.getAttribute('data-unit'));
          });
        })(presetBtns[i]);
      }

      var rangeEl = document.getElementById(id('range'));
      if (rangeEl) on(rangeEl, 'input', function () { set(Number(rangeEl.value), unit); });

      var inputEl = document.getElementById(id('input'));
      if (inputEl) on(inputEl, 'input', function () { set(Number(inputEl.value), unit); });

      var unitBtns = document.querySelectorAll('#' + prefix + '-root .tdur-unit');
      for (var u = 0; u < unitBtns.length; u++) {
        (function (btn) {
          on(btn, 'click', function () {
            var newUnit = btn.getAttribute('data-unit');
            if (newUnit === unit) return;
            // Keep the numeric value within the target unit's slider range.
            unit = newUnit;
            value = clamp(value);
            syncUI();
            if (callbacks.onChange) callbacks.onChange(daysOf(value, unit));
          });
        })(unitBtns[u]);
      }

      var cancelBtn = document.getElementById(id('cancel'));
      if (cancelBtn) on(cancelBtn, 'click', function () {
        if (callbacks.onCancel) callbacks.onCancel();
      });

      var confirmBtn = document.getElementById(id('confirm'));
      if (confirmBtn) on(confirmBtn, 'click', function () {
        var d = daysOf(value, unit);
        if (callbacks.onConfirm) callbacks.onConfirm(d);
      });
    }

    bind();
    syncUI();

    var api = {
      getValue: function () { return Math.round(daysOf(value, unit) * 100) / 100; },
      setValue: function (daysIn) {
        daysIn = Number(daysIn);
        if (isNaN(daysIn)) return;
        var newUnit = daysIn < 1 ? 'hour' : 'day';
        var newValue = newUnit === 'hour' ? Math.max(1, Math.round(daysIn * 24)) : Math.round(daysIn) || 1;
        set(newValue, newUnit, false);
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
  window.globalInitTripDurationPicker = globalInitTripDurationPicker;

  function globalDestroyTripDurationPicker(prefix) {
    var inst = _instances[prefix];
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  }
  window.globalDestroyTripDurationPicker = globalDestroyTripDurationPicker;
})();
