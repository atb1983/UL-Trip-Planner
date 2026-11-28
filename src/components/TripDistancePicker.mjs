/**
 * TripDistancePicker.mjs — CANONICAL Trip Distance Picker.
 * =====================================================================
 * 1:1 port of the "Distance" demo from
 * proposal/trip_start_picker_mockup.html: a 2-column preset grid (5 km
 * Short hike · 10 km Day hike · 21 km Half Marathon · 42 km Marathon ·
 * 50 km Ultra · 100 km Century, each with icon + label + sub), a
 * 1–100 km slider (km is the display unit — the km/mi unit toggle was
 * removed per user request), a gradient hero readout, and a Cancel /
 * Confirm footer. Renders inline by design (host embeds the panel and
 * owns the popover/dialog chrome — see the Trip Designer Details
 * section).
 *
 * Component contract (mirrors src/components/TripDurationPicker.mjs):
 *   globalGetTripDistancePickerHtml(opts)          → html string
 *   globalInitTripDistancePicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripDistancePicker(prefix)        → cleanup
 *
 * callbacks: { onChange(km), onConfirm(km), onCancel() }
 * opts:      { prefix, label, initial: km (number), value: km,
 *              unit: 'km' | 'mi' (LEGACY display unit — the km/mi toggle
 *              was removed per user request, so 'mi' would render without
 *              a way to switch back; the UI always uses km) }
 * api:       { getValue() → km (number), setValue(km), destroy() }
 *   The API boundary is numeric KILOMETERS (the Trip Designer's state
 *   unit); internally the picker keeps the mockup's { value, unit }
 *   display model and converts on the way out/in.
 *
 * Pure helpers exposed on window for unit tests:
 *   _tripDistanceChips()              → [{ km, icon, label, subKm, subMi }]
 *   _tripDistanceConvert(v, from, to) → converted number
 *   _tripDistanceFormat(km, unit)     → '12 km' / '7.5 mi'
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline). User-facing strings are fixed en (labels pass via opts).
 *
 * Tests: src/components/TripDistancePicker.tests.js
 */

(function () {
  'use strict';

  var KM_PER_MI = 1.609344;
  var DEFAULT_MIN_KM = 1;
  var DEFAULT_MAX_KM = 100;
  // Local alias for the window helper (functions defined below reference it
  // by bare name; hoisted here so they resolve at call time).
  var _tripDistanceConvert;
  function _t(key, fallback) {
    try { return (typeof window !== 'undefined' && window.globalT && window.globalT(key, fallback)) || fallback; }
    catch (_) { return fallback; }
  }

  // Per-activity preset catalogs (TODO item: "make the chips more relevant
  // to the activity selected and the intensity"). run → 5k/10k/half/full,
  // cycle → ride-friendly distances, everything else (walk/hike/custom)
  // keeps the general hiking catalog.
  var _CHIP_CATALOGS = {
    run: [
      { km: 5,   icon: '🏃', label: '5 km',          subKm: '5k run',         subMi: '3.1 mi',  subKey: 'widget.tripDistance.run5k' },
      { km: 10,  icon: '🎽', label: '10 km',         subKm: '10k run',        subMi: '6.2 mi',  subKey: 'widget.tripDistance.run10k' },
      { km: 21,  icon: '🏅', label: 'Half Marathon', labelKey: 'widget.tripDistance.halfMarathon', subKm: '21.1 km', subMi: '13.1 mi' },
      { km: 42,  icon: '🏆', label: 'Marathon',      labelKey: 'widget.tripDistance.marathon',      subKm: '42.2 km', subMi: '26.2 mi' }
    ],
    cycle: [
      { km: 10,  icon: '🚴', label: '10 km',         subKm: 'Quick ride',     subMi: '6.2 mi',  subKey: 'widget.tripDistance.quickRide' },
      { km: 25,  icon: '🚵', label: '25 km',         subKm: 'Leisure ride',   subMi: '15.5 mi', subKey: 'widget.tripDistance.leisureRide' },
      { km: 50,  icon: '🏅', label: '50 km',         subKm: 'Sportive',       subMi: '31 mi',   subKey: 'widget.tripDistance.sportive' },
      { km: 100, icon: '🌍', label: '100 km',        subKm: 'Century',        subMi: '62 mi',   subKey: 'widget.tripDistance.century' }
    ],
    default: [
      { km: 5,   icon: '🚶', label: '5 km',            subKm: 'Short hike',    subMi: '3.1 mi',  subKey: 'widget.tripDistance.shortHike' },
      { km: 10,  icon: '🥾', label: '10 km',           subKm: 'Day hike',      subMi: '6.2 mi',  subKey: 'widget.tripDistance.dayHike' },
      { km: 21,  icon: '🏃', label: 'Half Marathon',   labelKey: 'widget.tripDistance.halfMarathon', subKm: '21 km', subMi: '13.1 mi' },
      { km: 42,  icon: '🏅', label: 'Marathon',        labelKey: 'widget.tripDistance.marathon',      subKm: '42 km', subMi: '26.2 mi' },
      { km: 50,  icon: '🏔️', label: '50 km',           subKm: 'Ultra',         subMi: '31 mi',   subKey: 'widget.tripDistance.ultra' },
      { km: 100, icon: '🌍', label: '100 km',          subKm: 'Century',       subMi: '62 mi',   subKey: 'widget.tripDistance.century' }
    ]
  };

  /** Preset catalog for an activity (run/cycle → their own sets, else general). */
  window._tripDistanceChips = function (activity) {
    if (activity === 'run' || activity === 'cycle') return _CHIP_CATALOGS[activity].slice();
    return _CHIP_CATALOGS.default.slice();
  };

  /** Convert a distance between km and mi (no-op for same unit). */
  window._tripDistanceConvert = function (val, fromUnit, toUnit) {
    val = Number(val);
    if (isNaN(val)) return 0;
    if (fromUnit === toUnit) return val;
    if (fromUnit === 'km' && toUnit === 'mi') return parseFloat((val / KM_PER_MI).toFixed(1));
    if (fromUnit === 'mi' && toUnit === 'km') return parseFloat((val * KM_PER_MI).toFixed(1));
    return val;
  };
  _tripDistanceConvert = window._tripDistanceConvert;

  /** '12 km' / '7.5 mi' — the hero + trigger readout format. */
  window._tripDistanceFormat = function (km, unit) {
    var display = parseFloat(Number(km).toFixed(1));
    var val = (unit === 'mi') ? _tripDistanceConvert(display, 'km', 'mi') : display;
    return parseFloat(val.toFixed(1)) + ' ' + unit;
  };

  // ── HTML ──────────────────────────────────────────────────────────────
  // opts: { prefix, label, value (km), unit, min, hideFooter }
  function globalGetTripDistancePickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'tdist';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || _t('widget.tripDistance.label', 'Distance');
    var km = typeof opts.value === 'number' ? opts.value
      : (typeof opts.initial === 'number' ? opts.initial : 10);
    var unit = opts.unit === 'mi' ? 'mi' : 'km';
    var minKm = opts.min !== undefined ? opts.min : DEFAULT_MIN_KM;
    var hideFooter = !!opts.hideFooter;
    var displayVal = (unit === 'mi') ? _tripDistanceConvert(km, 'km', 'mi') : km;

    var presets = window._tripDistanceChips(opts.activity).map(function (c) {
      var match = Math.abs(_tripDistanceConvert(c.km, 'km', unit) - displayVal) < 0.05;
      var chipLabel = c.labelKey ? _t(c.labelKey, c.label) : c.label;
      var sub = unit === 'mi' ? c.subMi : (c.subKey ? _t(c.subKey, c.subKm) : c.subKm);
      return '<button type="button" class="tdist-preset' + (match ? ' active' : '') + '" data-dist="' + c.km + '" data-unit="km" aria-pressed="' + (match ? 'true' : 'false') + '">'
        + '<span class="tdist-ico" aria-hidden="true">' + c.icon + '</span>'
        + '<span><span class="tdist-chip-label">' + chipLabel + '</span><span class="tdist-sub">' + sub + '</span></span>'
        + '</button>';
    }).join('');

    // Compact header row (user request): the label and the big value share
    // ONE row — label left, value right — instead of two stacked rows
    // (label + 27px hero readout) that left the popover feeling tall and
    // empty. The value keeps the gradient + id contract (tdist-display-val
    // is still read by tests + the designer), just smaller (20px) and
    // inline with the label.
    return '<div class="tdist-root" id="' + id('root') + '">'
      + '<div class="tdist-head">'
        + '<div class="tdist-label">' + label + '</div>'
        + '<div class="tdist-display" aria-live="polite">'
          + '<span class="tdist-value" id="' + id('display-val') + '">' + parseFloat(displayVal.toFixed(1)) + '</span>'
          + '<span class="tdist-unit" id="' + id('display-unit') + '">' + unit + '</span>'
        + '</div>'
      + '</div>'
      + '<input type="range" class="tdist-slider" id="' + id('range') + '" min="' + minKm + '" max="' + DEFAULT_MAX_KM + '" step="1" value="' + Math.max(minKm, Math.round(displayVal)) + '" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('widget.tripDistance.slider')!=='widget.tripDistance.slider')?window.globalT('widget.tripDistance.slider'):'Distance slider') + '">'
      + '<div class="tdist-presets" role="group" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('widget.tripDistance.quickDistance')!=='widget.tripDistance.quickDistance')?window.globalT('widget.tripDistance.quickDistance'):'Quick distance') + '">' + presets + '</div>'
      + (hideFooter ? '' : '<div class="tdist-footer">'
        + '<button type="button" class="tdist-cancel" id="' + id('cancel') + '">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.cancel', 'Cancel')) || 'Cancel') + '</button>'
        + '<button type="button" class="tdist-confirm" id="' + id('confirm') + '">' + _t('widget.tripDistance.confirm', 'Confirm') + '</button>'
      + '</div>')
    + '</div>';
  }
  window.globalGetTripDistancePickerHtml = globalGetTripDistancePickerHtml;

  // ── Instance wiring ──────────────────────────────────────────────────
  var _instances = {};

  function globalInitTripDistancePicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };

    var km = typeof opts.initial === 'number' ? opts.initial
      : (typeof opts.value === 'number' ? opts.value : 10);
    var unit = opts.unit === 'mi' ? 'mi' : 'km';
    var minKm = opts.min !== undefined ? opts.min : DEFAULT_MIN_KM;
    var value = (unit === 'mi') ? _tripDistanceConvert(km, 'km', 'mi') : km;
    var activity = opts.activity || ''; // run/cycle get their own preset sets

    var root = (typeof document !== 'undefined') ? document.getElementById(id('root')) : null;
    var destroyFns = [];

    function clamp(v) {
      v = Number(v);
      if (isNaN(v)) return value;
      return Math.max(minKm, Math.min(DEFAULT_MAX_KM, v));
    }

    function kmOf() { return (unit === 'mi') ? _tripDistanceConvert(value, 'mi', 'km') : value; }

    function syncUI() {
      if (!root) return;
      var valEl = document.getElementById(id('display-val'));
      var unitEl = document.getElementById(id('display-unit'));
      var rangeEl = document.getElementById(id('range'));
      if (valEl) valEl.textContent = String(parseFloat(value.toFixed(1)));
      if (unitEl) unitEl.textContent = unit;
      if (rangeEl) {
        rangeEl.min = String(minKm);
        rangeEl.value = String(Math.max(minKm, Math.round(clamp(value))));
      }

      var presetBtns = document.querySelectorAll('#' + prefix + '-root .tdist-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        var match = Math.abs(_tripDistanceConvert(Number(presetBtns[i].getAttribute('data-dist')), 'km', unit) - value) < 0.05;
        presetBtns[i].classList.toggle('active', match);
        presetBtns[i].setAttribute('aria-pressed', match ? 'true' : 'false');
        var sub = presetBtns[i].querySelector('.tdist-sub');
        if (sub) {
          var kmChip = Number(presetBtns[i].getAttribute('data-dist'));
          var chip = window._tripDistanceChips(activity).filter(function (c) { return c.km === kmChip; })[0];
          if (chip) {
            sub.textContent = unit === 'mi' ? chip.subMi : (chip.subKey ? _t(chip.subKey, chip.subKm) : chip.subKm);
          }
        }
      }
    }

    function set(next, emit) {
      var clamped = clamp(next);
      var changed = clamped !== value;
      value = clamped;
      syncUI();
      if (changed && emit !== false && callbacks.onChange) callbacks.onChange(kmOf());
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn) {
        if (!el) return;
        el.addEventListener(evt, fn);
        destroyFns.push(function () { el.removeEventListener(evt, fn); });
      };

      var presetBtns = document.querySelectorAll('#' + prefix + '-root .tdist-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        (function (btn) {
          on(btn, 'click', function () {
            set(_tripDistanceConvert(Number(btn.getAttribute('data-dist')), 'km', unit));
          });
        })(presetBtns[i]);
      }

      var rangeEl = document.getElementById(id('range'));
      if (rangeEl) on(rangeEl, 'input', function () {
        set(Number(rangeEl.value));
      });

      var cancelBtn = document.getElementById(id('cancel'));
      if (cancelBtn) on(cancelBtn, 'click', function () {
        if (callbacks.onCancel) callbacks.onCancel();
      });

      var confirmBtn = document.getElementById(id('confirm'));
      if (confirmBtn) on(confirmBtn, 'click', function () {
        if (callbacks.onConfirm) callbacks.onConfirm(kmOf());
      });
    }

    bind();
    syncUI();

    var api = {
      getValue: function () { return parseFloat(kmOf().toFixed(1)); },
      setValue: function (kmIn) {
        kmIn = Number(kmIn);
        if (isNaN(kmIn)) return;
        // The API boundary is KILOMETERS: clamp in km before converting to
        // the display unit so min/max hold regardless of unit (e.g. setValue(0)
        // with a mi display still clamps to minKm km, not minKm miles).
        var clampedKm = Math.max(minKm, Math.min(DEFAULT_MAX_KM, kmIn));
        value = (unit === 'mi') ? _tripDistanceConvert(clampedKm, 'km', 'mi') : clampedKm;
        syncUI();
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
  window.globalInitTripDistancePicker = globalInitTripDistancePicker;

  function globalDestroyTripDistancePicker(prefix) {
    var inst = _instances[prefix];
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  }
  window.globalDestroyTripDistancePicker = globalDestroyTripDistancePicker;
})();
