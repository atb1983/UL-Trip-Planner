/**
 * TripElevationPicker.mjs — CANONICAL Trip Elevation Gain Picker.
 * =====================================================================
 * Sibling of TripDistancePicker (same mockup pattern: a 2-column preset
 * grid, a slider, a compact hero readout, and a Cancel / Confirm footer),
 * for the one Details number that has no sibling — how much VERTICAL the
 * trip costs. Renders inline by design; the host owns the popover chrome
 * (see the Trip Designer Details section).
 *
 * WHY A SEPARATE COMPONENT AND NOT A FLAG ON THE DISTANCE PICKER:
 * the two differ in unit (metres vs kilometres), in slider step (50 m vs
 * 1 km), and in what their presets mean — a distance preset is a named
 * route length ("Day hike", "Half Marathon"); an ascent preset is a
 * terrain profile ("Flat", "Rolling", "Big climb"). Bolting a second unit
 * system onto the distance picker would have made that component describe
 * two different things, which is the failure the picker family exists to
 * avoid.
 *
 * Component contract (mirrors src/components/TripDistancePicker.mjs):
 *   globalGetTripElevationPickerHtml(opts)          → html string
 *   globalInitTripElevationPicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripElevationPicker(prefix)        → cleanup
 *
 * callbacks: { onChange(m), onConfirm(m), onCancel() }
 * opts:      { prefix, label, initial: metres (number), value: metres,
 *              min, max, hideFooter }
 * api:       { getValue() → metres (number), setValue(m), destroy() }
 *
 * THE API BOUNDARY IS METRES, which is the trip's own unit: the draft key
 * this feeds is `ascent` (metres), the same key a calculated route already
 * writes (js/views/trip-designer/map.mjs). A typed gain and a routed gain
 * are therefore ONE value with one reader, never two numbers to reconcile.
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline). User-facing strings are fixed en (labels pass via opts).
 *
 * Tests: src/components/TripElevationPicker.tests.js
 */

(function () {
  'use strict';

  // 0 m is a real answer ("a flat walk"), so the floor is 0, not the
  // distance picker's 1 — clamping a genuine 0 up to 1 m would make a flat
  // trip unrepresentable.
  var DEFAULT_MIN_M = 0;
  var DEFAULT_MAX_M = 4000;
  var STEP_M = 50;
  var M_PER_FT = 0.3048;

  // Preset catalog, per activity the way the distance picker does. The
  // label names the TERRAIN, not the distance — that is what a user picking
  // an ascent is actually choosing.
  var _CHIP_CATALOGS = {
    run: [
      { m: 0,    icon: '🏞️', label: 'Flat',     sub: 'No climbing' },
      { m: 200,  icon: '🌄', label: '200 m',    sub: 'Rolling' },
      { m: 500,  icon: '⛰️', label: '500 m',    sub: 'Hilly' },
      { m: 1000, icon: '🏔️', label: '1,000 m',  sub: 'Mountain' }
    ],
    cycle: [
      { m: 0,    icon: '🏞️', label: 'Flat',     sub: 'No climbing' },
      { m: 300,  icon: '🌄', label: '300 m',    sub: 'Rolling' },
      { m: 800,  icon: '⛰️', label: '800 m',    sub: 'Col climbs' },
      { m: 1600, icon: '🏔️', label: '1,600 m',  sub: 'Alpine' }
    ],
    default: [
      { m: 0,    icon: '🏞️', label: 'Flat',     sub: 'No climbing' },
      { m: 300,  icon: '🌄', label: '300 m',    sub: 'Rolling hills' },
      { m: 700,  icon: '⛰️', label: '700 m',    sub: 'A big day' },
      { m: 1500, icon: '🏔️', label: '1,500 m',  sub: 'Alpine' },
      { m: 2500, icon: '🏔️', label: '2,500 m',  sub: 'High alpine' },
      { m: 3500, icon: '🏔️', label: '3,500 m',  sub: 'Extreme' }
    ]
  };

  /** Preset catalog for an activity (run/cycle → their own sets, else general). */
  window._tripElevationChips = function (activity) {
    if (activity === 'run' || activity === 'cycle') return _CHIP_CATALOGS[activity].slice();
    return _CHIP_CATALOGS.default.slice();
  };

  /** '850 m' — the hero readout + the pill label format. */
  window._tripElevationFormat = function (m) {
    var n = Number(m);
    if (isNaN(n)) n = 0;
    return Math.round(n).toLocaleString('en-US') + ' m';
  };
  /** Feet equivalent, for the preset sub-label only (display hint, never the API). */
  window._tripElevationFormatFt = function (m) {
    var n = Number(m);
    if (isNaN(n)) n = 0;
    return Math.round(n / M_PER_FT).toLocaleString('en-US') + ' ft';
  };

  function _bounds(opts) {
    var min = opts.min !== undefined && !isNaN(Number(opts.min)) ? Number(opts.min) : DEFAULT_MIN_M;
    var max = opts.max !== undefined && !isNaN(Number(opts.max)) ? Number(opts.max) : DEFAULT_MAX_M;
    if (max <= min) max = min + STEP_M;
    return { min: min, max: max };
  }

  function _clamp(v, b) {
    v = Number(v);
    if (isNaN(v)) return b.min;
    // Rounded to the slider step so a typed value and a dragged value can
    // never land on two different numbers for one trip.
    var snapped = Math.round(v / STEP_M) * STEP_M;
    return Math.max(b.min, Math.min(b.max, snapped));
  }

  // ── HTML ──────────────────────────────────────────────────────────────
  function globalGetTripElevationPickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'telev';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || 'Elevation gain';
    var b = _bounds(opts);
    var m = typeof opts.value === 'number' ? opts.value
      : (typeof opts.initial === 'number' ? opts.initial : 0);
    var cur = _clamp(m, b);
    var hideFooter = !!opts.hideFooter;

    var presets = window._tripElevationChips(opts.activity).map(function (c) {
      var match = Math.abs(c.m - cur) < 1;
      return '<button type="button" class="telev-preset' + (match ? ' active' : '') + '" data-elev="' + c.m + '" aria-pressed="' + (match ? 'true' : 'false') + '">'
        + '<span class="telev-ico" aria-hidden="true">' + c.icon + '</span>'
        + '<span><span class="telev-chip-label">' + c.label + '</span><span class="telev-sub">' + c.sub + '</span></span>'
        + '</button>';
    }).join('');

    // Same compact header row as the distance picker: label left, value right,
    // so the popover is one row shorter and does not read as an empty box.
    return '<div class="telev-root" id="' + id('root') + '">'
      + '<div class="telev-head">'
        + '<div class="telev-label">' + label + '</div>'
        + '<div class="telev-display" aria-live="polite">'
          + '<span class="telev-value" id="' + id('display-val') + '">' + window._tripElevationFormat(cur).replace(/\s*m$/, '') + '</span>'
          + '<span class="telev-unit" id="' + id('display-unit') + '">m</span>'
        + '</div>'
      + '</div>'
      + '<input type="range" class="telev-slider" id="' + id('range') + '" min="' + b.min + '" max="' + b.max + '" step="' + STEP_M + '" value="' + cur + '" aria-label="Elevation gain slider" data-i18n-aria-label="component.tripElevation.sliderAria">'
      + '<div class="telev-presets" role="group" aria-label="Quick elevation gain" data-i18n-aria-label="component.tripElevation.presetsAria">' + presets + '</div>'
      + (hideFooter ? '' : '<div class="telev-footer">'
        + '<button type="button" class="telev-cancel" id="' + id('cancel') + '">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.cancel', 'Cancel')) || 'Cancel') + '</button>'
        + '<button type="button" class="telev-confirm" id="' + id('confirm') + '">Confirm</button>'
      + '</div>')
    + '</div>';
  }
  window.globalGetTripElevationPickerHtml = globalGetTripElevationPickerHtml;

  // ── Instance wiring ──────────────────────────────────────────────────
  var _instances = {};

  function globalInitTripElevationPicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };
    var b = _bounds(opts);
    var value = _clamp(
      typeof opts.initial === 'number' ? opts.initial
        : (typeof opts.value === 'number' ? opts.value : 0),
      b);
    var activity = opts.activity || '';

    var root = (typeof document !== 'undefined') ? document.getElementById(id('root')) : null;
    var destroyFns = [];

    function syncUI() {
      if (!root) return;
      var valEl = document.getElementById(id('display-val'));
      var unitEl = document.getElementById(id('display-unit'));
      var rangeEl = document.getElementById(id('range'));
      if (valEl) valEl.textContent = window._tripElevationFormat(value).replace(/\s*m$/, '');
      if (unitEl) unitEl.textContent = 'm';
      if (rangeEl) {
        rangeEl.min = String(b.min);
        rangeEl.max = String(b.max);
        rangeEl.value = String(value);
      }
      // Scoped through the prefix+root selector (not root.querySelectorAll)
      // for the same reason the Distance picker does it that way: one lookup
      // key, and the canonical shape the shared component test harness parses.
      var presetBtns = document.querySelectorAll('#' + prefix + '-root .telev-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        var match = Math.abs(Number(presetBtns[i].getAttribute('data-elev')) - value) < 1;
        presetBtns[i].classList.toggle('active', match);
        presetBtns[i].setAttribute('aria-pressed', match ? 'true' : 'false');
      }
    }

    function set(next, emit) {
      var clamped = _clamp(next, b);
      var changed = clamped !== value;
      value = clamped;
      syncUI();
      if (changed && emit !== false && callbacks.onChange) callbacks.onChange(value);
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn) {
        if (!el) return;
        el.addEventListener(evt, fn);
        destroyFns.push(function () { el.removeEventListener(evt, fn); });
      };
      var presetBtns = document.querySelectorAll('#' + prefix + '-root .telev-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        (function (btn) {
          on(btn, 'click', function () { set(Number(btn.getAttribute('data-elev'))); });
        })(presetBtns[i]);
      }
      var rangeEl = document.getElementById(id('range'));
      if (rangeEl) on(rangeEl, 'input', function () { set(Number(rangeEl.value)); });
      var cancelBtn = document.getElementById(id('cancel'));
      if (cancelBtn) on(cancelBtn, 'click', function () {
        if (callbacks.onCancel) callbacks.onCancel();
      });
      var confirmBtn = document.getElementById(id('confirm'));
      if (confirmBtn) on(confirmBtn, 'click', function () {
        if (callbacks.onConfirm) callbacks.onConfirm(value);
      });
    }

    bind();
    syncUI();

    var api = {
      getValue: function () { return value; },
      setValue: function (mIn) {
        var n = Number(mIn);
        if (isNaN(n)) return;
        set(n, false);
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
  window.globalInitTripElevationPicker = globalInitTripElevationPicker;

  function globalDestroyTripElevationPicker(prefix) {
    var inst = _instances[prefix];
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  }
  window.globalDestroyTripElevationPicker = globalDestroyTripElevationPicker;
})();