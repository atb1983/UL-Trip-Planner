/**
 * TripWeightPicker.mjs — CANONICAL Trip Pack Weight Picker.
 * =====================================================================
 * Sibling of TripDistancePicker, ported from the "Pack Weight" demo in
 * proposal/trip_start_picker_mockup.html: a 2-column preset grid (5 kg
 * UL Daypack · 10 kg Lightweight · 15 kg Standard · 20 kg Heavy ·
 * 25 kg Expedition · 30 kg Hauler, each with icon + label + sub that
 * re-labels for pounds), a 1–40 kg slider, a kg/lb unit toggle with
 * live conversion, a gradient hero readout, and a Cancel / Confirm
 * footer. Renders inline by design (the host embeds the panel and owns
 * the popover/dialog chrome).
 *
 * Component contract (mirrors src/components/TripDistancePicker.mjs):
 *   globalGetTripWeightPickerHtml(opts)          → html string
 *   globalInitTripWeightPicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripWeightPicker(prefix)        → cleanup
 *
 * callbacks: { onChange(kg), onConfirm(kg), onCancel() }
 * opts:      { prefix, label, initial: kg (number), value: kg,
 *              unit: 'kg' | 'lb' (display unit) }
 * api:       { getValue() → kg (number), setValue(kg), destroy() }
 *   The API boundary is numeric KILOGRAMS (the Trip Designer's pack
 *   weight state unit); internally the picker keeps the mockup's
 *   { value, unit } display model and converts on the way out/in.
 *
 * Pure helpers exposed on window for unit tests:
 *   _tripWeightChips()               → [{ kg, icon, label, subKg, subLb }]
 *   _tripWeightConvert(v, from, to)  → converted number
 *   _tripWeightFormat(kg, unit)      → '12 kg' / '26.5 lb'
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline). User-facing strings are fixed en (labels pass via opts).
 *
 * Tests: src/components/TripWeightPicker.tests.js
 */

(function () {
  'use strict';

  var LB_PER_KG = 2.20462;
  var DEFAULT_MIN_KG = 1;
  var DEFAULT_MAX_KG = 40;
  // Local alias for the window helper (functions defined below reference it
  // by bare name; hoisted here so they resolve at call time).
  var _tripWeightConvert;

  window._tripWeightChips = function () {
    return [
      { kg: 5,   icon: '🎒', label: 'UL Daypack',   subKg: '5 kg',   subLb: '11 lb' },
      { kg: 10,  icon: '🥾', label: 'Lightweight',  subKg: '10 kg',  subLb: '22 lb' },
      { kg: 15,  icon: '⛺', label: 'Standard',     subKg: '15 kg',  subLb: '33 lb' },
      { kg: 20,  icon: '🏔️', label: 'Heavy',        subKg: '20 kg',  subLb: '44 lb' },
      { kg: 25,  icon: '🧗', label: 'Expedition',   subKg: '25 kg',  subLb: '55 lb' },
      { kg: 30,  icon: '🐘', label: 'Hauler',       subKg: '30 kg',  subLb: '66 lb' }
    ];
  };

  /** Convert a weight between kg and lb (no-op for same unit). */
  window._tripWeightConvert = function (val, fromUnit, toUnit) {
    val = Number(val);
    if (isNaN(val)) return 0;
    if (fromUnit === toUnit) return val;
    if (fromUnit === 'kg' && toUnit === 'lb') return parseFloat((val * LB_PER_KG).toFixed(1));
    if (fromUnit === 'lb' && toUnit === 'kg') return parseFloat((val / LB_PER_KG).toFixed(1));
    return val;
  };
  _tripWeightConvert = window._tripWeightConvert;

  /** '12 kg' / '26.5 lb' — the hero + trigger readout format. */
  window._tripWeightFormat = function (kg, unit) {
    var val = (unit === 'lb') ? _tripWeightConvert(kg, 'kg', 'lb') : Number(kg);
    return parseFloat(Number(val).toFixed(1)) + ' ' + unit;
  };

  // ── HTML ──────────────────────────────────────────────────────────────
  // opts: { prefix, label, value (kg), unit }
  function globalGetTripWeightPickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'twt';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || 'Pack Weight';
    var kg = typeof opts.value === 'number' ? opts.value
      : (typeof opts.initial === 'number' ? opts.initial : 10);
    var unit = opts.unit === 'lb' ? 'lb' : 'kg';
    var minKg = opts.min !== undefined ? opts.min : DEFAULT_MIN_KG;
    var hideFooter = !!opts.hideFooter;
    var displayVal = (unit === 'lb') ? _tripWeightConvert(kg, 'kg', 'lb') : kg;

    var presets = window._tripWeightChips().map(function (c) {
      var match = Math.abs(_tripWeightConvert(c.kg, 'kg', unit) - displayVal) < 0.05;
      var sub = unit === 'lb' ? c.subLb : c.subKg;
      return '<button type="button" class="twt-preset' + (match ? ' active' : '') + '" data-weight="' + c.kg + '" data-unit="kg" aria-pressed="' + (match ? 'true' : 'false') + '">'
        + '<span class="twt-ico" aria-hidden="true">' + c.icon + '</span>'
        + '<span><span class="twt-chip-label">' + c.label + '</span><span class="twt-sub">' + sub + '</span></span>'
        + '</button>';
    }).join('');

    return '<div class="twt-root" id="' + id('root') + '">'
      + '<div class="twt-label">' + label + '</div>'
      + '<div class="twt-display" aria-live="polite">'
        + '<span class="twt-value" id="' + id('display-val') + '">' + parseFloat(displayVal.toFixed(1)) + '</span>'
        + '<span class="twt-unit" id="' + id('display-unit') + '">' + unit + '</span>'
      + '</div>'
      + '<input type="range" class="twt-slider" id="' + id('range') + '" min="' + minKg + '" max="' + DEFAULT_MAX_KG + '" step="1" value="' + Math.max(minKg, Math.round(displayVal)) + '" aria-label="Pack weight slider">'
      + '<div class="twt-presets" role="group" aria-label="Quick pack weight">' + presets + '</div>'
      + '<div class="twt-unit-toggle">'
        + '<button type="button" class="twt-unit' + (unit === 'kg' ? ' active' : '') + '" data-unit="kg" aria-pressed="' + (unit === 'kg' ? 'true' : 'false') + '">kg</button>'
        + '<button type="button" class="twt-unit' + (unit === 'lb' ? ' active' : '') + '" data-unit="lb" aria-pressed="' + (unit === 'lb' ? 'true' : 'false') + '">lb</button>'
      + '</div>'
      + (hideFooter ? '' : '<div class="twt-footer">'
        + '<button type="button" class="twt-cancel" id="' + id('cancel') + '">Cancel</button>'
        + '<button type="button" class="twt-confirm" id="' + id('confirm') + '">Confirm</button>'
      + '</div>')
    + '</div>';
  }
  window.globalGetTripWeightPickerHtml = globalGetTripWeightPickerHtml;

  // ── Instance wiring ──────────────────────────────────────────────────
  var _instances = {};

  function globalInitTripWeightPicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };

    var kg = typeof opts.initial === 'number' ? opts.initial
      : (typeof opts.value === 'number' ? opts.value : 10);
    var unit = opts.unit === 'lb' ? 'lb' : 'kg';
    var minKg = opts.min !== undefined ? opts.min : DEFAULT_MIN_KG;
    var value = (unit === 'lb') ? _tripWeightConvert(kg, 'kg', 'lb') : kg;

    var root = (typeof document !== 'undefined') ? document.getElementById(id('root')) : null;
    var destroyFns = [];

    function clamp(v) {
      v = Number(v);
      if (isNaN(v)) return value;
      return Math.max(minKg, Math.min(DEFAULT_MAX_KG, v));
    }

    function kgOf() { return (unit === 'lb') ? _tripWeightConvert(value, 'lb', 'kg') : value; }

    function syncUI() {
      if (!root) return;
      var valEl = document.getElementById(id('display-val'));
      var unitEl = document.getElementById(id('display-unit'));
      var rangeEl = document.getElementById(id('range'));
      if (valEl) valEl.textContent = String(parseFloat(value.toFixed(1)));
      if (unitEl) unitEl.textContent = unit;
      if (rangeEl) rangeEl.value = String(Math.round(clamp(value)));

      var presetBtns = document.querySelectorAll('#' + prefix + '-root .twt-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        var match = Math.abs(_tripWeightConvert(Number(presetBtns[i].getAttribute('data-weight')), 'kg', unit) - value) < 0.05;
        presetBtns[i].classList.toggle('active', match);
        presetBtns[i].setAttribute('aria-pressed', match ? 'true' : 'false');
        var sub = presetBtns[i].querySelector('.twt-sub');
        if (sub) {
          var kgChip = Number(presetBtns[i].getAttribute('data-weight'));
          var chip = window._tripWeightChips().filter(function (c) { return c.kg === kgChip; })[0];
          if (chip) sub.textContent = (unit === 'lb') ? chip.subLb : chip.subKg;
        }
      }
      var unitBtns = document.querySelectorAll('#' + prefix + '-root .twt-unit');
      for (var u = 0; u < unitBtns.length; u++) {
        var on = unitBtns[u].getAttribute('data-unit') === unit;
        unitBtns[u].classList.toggle('active', on);
        unitBtns[u].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    function set(next, emit) {
      var clamped = clamp(next);
      var changed = clamped !== value;
      value = clamped;
      syncUI();
      if (changed && emit !== false && callbacks.onChange) callbacks.onChange(kgOf());
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn) {
        if (!el) return;
        el.addEventListener(evt, fn);
        destroyFns.push(function () { el.removeEventListener(evt, fn); });
      };

      var presetBtns = document.querySelectorAll('#' + prefix + '-root .twt-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        (function (btn) {
          on(btn, 'click', function () {
            set(_tripWeightConvert(Number(btn.getAttribute('data-weight')), 'kg', unit));
          });
        })(presetBtns[i]);
      }

      var rangeEl = document.getElementById(id('range'));
      if (rangeEl) on(rangeEl, 'input', function () {
        set(Number(rangeEl.value));
      });

      var unitBtns = document.querySelectorAll('#' + prefix + '-root .twt-unit');
      for (var u = 0; u < unitBtns.length; u++) {
        (function (btn) {
          on(btn, 'click', function () {
            var newUnit = btn.getAttribute('data-unit');
            if (newUnit === unit) return;
            // Convert the current value to the new display unit.
            value = _tripWeightConvert(value, unit, newUnit);
            unit = newUnit;
            syncUI();
            if (callbacks.onChange) callbacks.onChange(kgOf());
          });
        })(unitBtns[u]);
      }

      var cancelBtn = document.getElementById(id('cancel'));
      if (cancelBtn) on(cancelBtn, 'click', function () {
        if (callbacks.onCancel) callbacks.onCancel();
      });

      var confirmBtn = document.getElementById(id('confirm'));
      if (confirmBtn) on(confirmBtn, 'click', function () {
        if (callbacks.onConfirm) callbacks.onConfirm(kgOf());
      });
    }

    bind();
    syncUI();

    var api = {
      getValue: function () { return parseFloat(kgOf().toFixed(1)); },
      setValue: function (kgIn) {
        kgIn = Number(kgIn);
        if (isNaN(kgIn)) return;
        // The API boundary is KILOGRAMS: clamp in kg before converting to
        // the display unit so min/max hold regardless of unit.
        var clampedKg = Math.max(minKg, Math.min(DEFAULT_MAX_KG, kgIn));
        value = (unit === 'lb') ? _tripWeightConvert(clampedKg, 'kg', 'lb') : clampedKg;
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
  window.globalInitTripWeightPicker = globalInitTripWeightPicker;

  function globalDestroyTripWeightPicker(prefix) {
    var inst = _instances[prefix];
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  }
  window.globalDestroyTripWeightPicker = globalDestroyTripWeightPicker;
})();
