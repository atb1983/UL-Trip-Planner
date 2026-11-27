/**
 * TripWeightPicker.mjs — CANONICAL weight picker (trip kg/lb + gear g/oz).
 * =====================================================================
 * Sibling of TripDistancePicker, ported from the "Pack Weight" demo in
 * proposal/trip_start_picker_mockup.html: a 2-column preset grid (kg mode),
 * a slider, a hero readout, and a Cancel / Confirm footer (hideFooter for
 * inline hosts). Units have no inline toggle — they follow Preferences.
 *
 * TWO unit systems (opts.unitSystem, default 'kg'):
 *   'kg' — trip pack weight: presets 5–30 kg, slider 1–40 kg, kg/lb units,
 *          API boundary KILOGRAMS (Trip Designer state unit). Presets shown.
 *   'g'  — gear item weight: NO presets, slider 0–10000 g (configurable
 *          min/max), g/oz units, API boundary GRAMS (gear closet state).
 *          Built for the create/edit gear dialog's weight popover so small
 *          items (a 200 g sleeping pad) are expressible.
 *   'l'  — volume (pack capacity): NO presets, whole-litre steppers, slider
 *          1–200 L, unit 'L', API boundary LITRES. Used by the gear dialog's
 *          capacity popover so capacity reads exactly like the weight picker
 *          (steppers, typable readout, ruler) instead of a bare range row.
 *
 * Component contract (mirrors src/components/TripDistancePicker.mjs):
 *   globalGetTripWeightPickerHtml(opts)          → html string
 *   globalInitTripWeightPicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripWeightPicker(prefix)        → cleanup
 *
 * callbacks: { onChange(internal), onConfirm(internal), onCancel() }
 *   `internal` is the API-boundary unit (kg in 'kg' mode, grams in 'g' mode).
 * opts:      { prefix, label, value/initial: internal unit (number),
 *              unitSystem: 'kg'|'g'|'l', unit: display unit ('kg'|'lb' for kg,
 *              'g'|'oz' for g), min, max, hideFooter, hidePresets,
 *              hideLabel, showTicks, steppers, doc }
 *   min/max are in the INTERNAL unit and default per system:
 *   'kg': 1–40 · 'g': 0–10000 · 'l': 1–200. `doc` lets iframe hosts point lookups at the
 *   document that actually mounts the picker (defaults to `document`).
 *   steppers: − / + fine-tune buttons flank the readout by default;
 *   pass steppers:false to omit them.
 *   hideLabel omits the `.twt-label` (hosts whose chrome already titles the
 *   surface, e.g. the gear dialog's popover header). showTicks renders a
 *   labeled 5-tick ruler under the slider (endpoints + midpoint labels in
 *   the display unit) plus a keyboard hint — opt-in so trip pickers keep
 *   their compact layout.
 *
 * The hero readout is an editable `<input type="text" inputmode="decimal">`
 * (user request: "allow to type the number directly"), so typing 240 g is
 * one gesture instead of 20 clicks. Typing commits on every keystroke
 * (onChange fires live) and normalizes/clamps on blur or Enter. The − / +
 * steppers are FINE-TUNE (user request: "the − and + button shouldn't jump
 * too much"): 1 g / 0.1 oz in gear mode, 0.1 kg / 0.5 lb in trip mode —
 * 0.5 lb is the finest lb step that survives the 0.1 kg storage
 * resolution (≈0.22 lb), so a smaller step would round away and the button
 * would look dead.
 *
 * UNITS COME FROM PREFERENCES ONLY (user request): there is no inline
 * kg/lb or g/oz toggle. The display unit resolves from the user's stored
 * weight-unit preference (Storage.agm.getWeightUnit, falling back to the
 * legacy pref_unit key, default 'g') — 'g' system uses g/oz directly, 'kg'
 * system maps oz→lb / g→kg. An explicit `opts.unit` remains an escape
 * hatch for callers that must force a unit; omit it to follow Preferences.
 *
 * api:       { getValue() → internal, setValue(internal), destroy() }
 *
 * Pure helpers exposed on window for unit tests (kg/lb domain):
 *   _tripWeightChips()               → [{ kg, icon, label, subKg, subLb }]
 *   _tripWeightConvert(v, from, to)  → converted number
 *   _tripWeightFormat(kg, unit)      → '12 kg' / '26.5 lb'
 *   _tripWeightPrefUnit()            → user's preferred weight unit ('g'|'oz')
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline). User-facing strings are fixed en (labels pass via opts).
 *
 * Tests: src/components/TripWeightPicker.tests.js
 */

(function () {
  'use strict';

  var LB_PER_KG = 2.20462;
  var OZ_PER_G = 0.035274;
  var DEFAULT_MIN_KG = 1;
  var DEFAULT_MAX_KG = 40;
  var GEAR_MIN_G = 0;
  var GEAR_MAX_G = 10000;
  var VOLUME_MIN_L = 1;
  var VOLUME_MAX_L = 200;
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

  /** '12 kg' / '26.5 lb' — the hero + trigger readout format (kg domain). */
  window._tripWeightFormat = function (kg, unit) {
    var val = (unit === 'lb') ? _tripWeightConvert(kg, 'kg', 'lb') : Number(kg);
    return parseFloat(Number(val).toFixed(1)) + ' ' + unit;
  };

  /**
   * The user's preferred weight unit — single source of truth (Preferences
   * → Units). Storage.agm.getWeightUnit() is canonical; the legacy flat
   * pref_unit key (written by UnitsPanel/_unitsApply) is the fallback.
   * Returns 'g' | 'oz'. Safe when Storage/localStorage are unavailable.
   */
  window._tripWeightPrefUnit = function () {
    try {
      if (typeof Storage !== 'undefined' && Storage.agm && typeof Storage.agm.getWeightUnit === 'function') {
        var u = Storage.agm.getWeightUnit();
        if (u === 'oz' || u === 'g') return u;
      }
    } catch (_) { /* fall through to the legacy preference */ }
    try {
      var legacy = (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function')
        ? localStorage.getItem('pref_unit') : null;
      return legacy === 'oz' ? 'oz' : 'g';
    } catch (_) { return 'g'; }
  };

  // ── Unit-system plumbing (private — no new window globals) ────────────
  // Internal = API boundary (kg in 'kg' mode, grams in 'g' mode). Display =
  // what the hero/slider/toggle show (kg/lb or g/oz).

  /** Convert an INTERNAL value to its display-unit number. */
  function _toDisplay(v, unit, unitSystem) {
    v = Number(v); if (isNaN(v)) v = 0;
    if (unitSystem === 'l') return v;
    if (unitSystem === 'g') return (unit === 'oz') ? parseFloat((v * OZ_PER_G).toFixed(2)) : v;
    return (unit === 'lb') ? _tripWeightConvert(v, 'kg', 'lb') : v;
  }

  /** Convert a display-unit number back to the INTERNAL unit. */
  function _toInternal(v, unit, unitSystem) {
    v = Number(v); if (isNaN(v)) v = 0;
    if (unitSystem === 'l') return v;
    if (unitSystem === 'g') return (unit === 'oz') ? parseFloat((v / OZ_PER_G).toFixed(1)) : v;
    return (unit === 'lb') ? _tripWeightConvert(v, 'lb', 'kg') : v;
  }

  /** Round a display number for the hero/slider (oz gets 2 decimals). */
  function _round(v, unitSystem, unit) {
    return parseFloat(Number(v).toFixed(unitSystem === 'g' && unit === 'oz' ? 2 : 1));
  }

  function _stepOf(unitSystem, unit) {
    if (unitSystem === 'l') return 1;
    return (unitSystem === 'g' && unit === 'oz') ? 0.1 : 1;
  }

  /** Plain text → attribute-safe text. A text attribute is TEXT, never markup. */
  function _escAttr(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** The hero readout's accessible name (plain text; the caller escapes it). */
  function _wtAriaTxt(r) {
    var what = r.ariaNoun
      ? r.ariaNoun
      : (r.isVolume ? 'Capacity' : (r.isGear ? 'Item weight' : 'Pack weight'));
    return what + ' in ' + r.unit;
  }

  function _resolveOpts(opts) {
    opts = opts || {};
    var unitSystem = opts.unitSystem === 'g' ? 'g' : (opts.unitSystem === 'l' ? 'l' : 'kg');
    var isGear = unitSystem === 'g';
    var isVolume = unitSystem === 'l';
    // No inline unit toggle (user request): the display unit resolves from
    // the user's Preferences unit unless the caller forces one explicitly.
    var prefUnit = window._tripWeightPrefUnit();
    var unit;
    if (isVolume) {
      // Capacity has exactly one display unit — no conversion, no preference.
      unit = 'L';
    } else if (isGear) {
      unit = (opts.unit === 'oz' || opts.unit === 'g') ? opts.unit : prefUnit;
    } else {
      unit = (opts.unit === 'lb' || opts.unit === 'kg') ? opts.unit : (prefUnit === 'oz' ? 'lb' : 'kg');
    }
    var min = opts.min !== undefined ? opts.min : (isVolume ? VOLUME_MIN_L : (isGear ? GEAR_MIN_G : DEFAULT_MIN_KG));
    var max = opts.max !== undefined ? opts.max : (isVolume ? VOLUME_MAX_L : (isGear ? GEAR_MAX_G : DEFAULT_MAX_KG));
    var internal = typeof opts.value === 'number' ? opts.value
      : (typeof opts.initial === 'number' ? opts.initial : (isVolume ? 40 : (isGear ? 0 : 10)));
    return { unitSystem: unitSystem, isGear: isGear, isVolume: isVolume, unit: unit, min: min, max: max, internal: internal, ariaNoun: opts.ariaNoun || '', sliderAriaLabel: opts.sliderAriaLabel || '' };
  }

  // ── HTML ──────────────────────────────────────────────────────────────
  // opts: { prefix, label, value (internal), unit, unitSystem, min, max,
  //        hideFooter, hidePresets, hideLabel, showTicks }

  /** Format a tick label in the display unit ('0 g', '2.5 kg', '11 lb'). */
  function _tickLabel(v, unitSystem, unit) {
    var d = _toDisplay(v, unit, unitSystem);
    return parseFloat(Number(d).toFixed(1)) + ' ' + unit;
  }

  /**
   * Optional labeled 5-tick ruler under the slider: endpoint + midpoint
   * labels (in the display unit) with minor ticks between, plus a keyboard
   * hint (the range input natively fine-tunes with arrow keys). Marks the
   * user's current range so long sliders (gear 0–5 kg) stay scannable.
   */
  function _tickRulerHtml(prefix, r, displayMin, displayMax) {
    var marks = '';
    // Endpoint labels derive from the actual min/max (display unit), so the
    // ruler stays correct for any range a host opts into — not just 0–5 kg.
    var minLabel = _tickLabel(r.min, r.unitSystem, r.unit);
    var midLabel = _tickLabel((r.min + r.max) / 2, r.unitSystem, r.unit);
    var maxLabel = _tickLabel(r.max, r.unitSystem, r.unit);
    for (var i = 0; i < 5; i++) {
      marks += '<span class="twt-tick" aria-hidden="true">'
        + '<span class="twt-tick-mark"></span>'
        + '<span class="twt-tick-lbl">' + (i === 0 ? minLabel : (i === 2 ? midLabel : (i === 4 ? maxLabel : '&nbsp;'))) + '</span>'
        + '</span>';
    }
    var fineTuneHint = (typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.arrowKeysFineTune', '← → arrow keys fine-tune') : '← → arrow keys fine-tune';
    return '<div class="twt-ticks" id="' + prefix + '-ticks">' + marks + '</div>'
      + '<div class="twt-kbd-hint" aria-hidden="true">' + fineTuneHint + '</div>';
  }

  function globalGetTripWeightPickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'twt';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || 'Pack Weight';
    var r = _resolveOpts(opts);
    var hideFooter = !!opts.hideFooter;
    var hideLabel = !!opts.hideLabel;
    var showTicks = !!opts.showTicks;
    // Gear mode has no presets; trips can opt out explicitly too.
    var hidePresets = !!opts.hidePresets || r.isGear || r.isVolume;
    var displayVal = _toDisplay(r.internal, r.unit, r.unitSystem);
    var displayMin = _toDisplay(r.min, r.unit, r.unitSystem);
    var displayMax = _toDisplay(r.max, r.unit, r.unitSystem);

    var presets = hidePresets ? '' : window._tripWeightChips().map(function (c) {
      var match = Math.abs(_toDisplay(c.kg, r.unit, 'kg') - displayVal) < 0.05;
      var sub = r.unit === 'lb' ? c.subLb : c.subKg;
      return '<button type="button" class="twt-preset' + (match ? ' active' : '') + '" data-weight="' + c.kg + '" data-unit="kg" aria-pressed="' + (match ? 'true' : 'false') + '">'
        + '<span class="twt-ico" aria-hidden="true">' + c.icon + '</span>'
        + '<span><span class="twt-chip-label">' + c.label + '</span><span class="twt-sub">' + sub + '</span></span>'
        + '</button>';
    }).join('');

    var displayHtml = '<div class="twt-display">'
      + '<input type="text" class="twt-value twt-value-input" id="' + id('display-val') + '"'
      + ' value="' + _round(displayVal, r.unitSystem, r.unit) + '"'
      + ' inputmode="decimal" autocomplete="off" spellcheck="false"'
      + ' aria-label="' + _escAttr(_wtAriaTxt(r)) + '">'
      + '<span class="twt-unit" id="' + id('display-unit') + '">' + r.unit + '</span>'
    + '</div>';
    if (opts.steppers !== false) {
      // − / + fine-tune steppers (user request): nudge the value by a small
      // step around the current readout. Hidden when a host opts out
      // (opts.steppers === false).
      var fineTuneNoun = r.isVolume ? ((typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.capacity', 'capacity') : 'capacity') : ((typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.weight', 'weight') : 'weight');
      var fineTuneLabel = ((typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.fineTune', 'Fine-tune {noun}') : 'Fine-tune {noun}').replace('{noun}', fineTuneNoun);
      var decreaseLabel = ((typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.decrease', 'Decrease {noun}') : 'Decrease {noun}').replace('{noun}', fineTuneNoun);
      var increaseLabel = ((typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.increase', 'Increase {noun}') : 'Increase {noun}').replace('{noun}', fineTuneNoun);
      displayHtml = '<div class="twt-steppers" role="group" aria-label="' + _escAttr(fineTuneLabel) + '">'
        + '<button type="button" class="twt-step twt-step--minus" id="' + id('step-minus') + '" aria-label="' + _escAttr(decreaseLabel) + '">−</button>'
        + displayHtml
        + '<button type="button" class="twt-step twt-step--plus" id="' + id('step-plus') + '" aria-label="' + _escAttr(increaseLabel) + '">+</button>'
      + '</div>';
    }

    var sliderLabel = r.sliderAriaLabel || (r.isVolume
      ? ((typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.capacitySlider', 'Capacity slider') : 'Capacity slider')
      : (r.isGear
        ? ((typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.itemWeightSlider', 'Item weight slider') : 'Item weight slider')
        : ((typeof window !== 'undefined' && window.globalT) ? window.globalT('weightPicker.packWeightSlider', 'Pack weight slider') : 'Pack weight slider')));
    return '<div class="twt-root" id="' + id('root') + '">'
      + (hideLabel ? '' : '<div class="twt-label">' + label + '</div>')
      + displayHtml
      + '<input type="range" class="twt-slider" id="' + id('range') + '" min="' + displayMin + '" max="' + displayMax + '" step="' + _stepOf(r.unitSystem, r.unit) + '" value="' + _round(displayVal, r.unitSystem, r.unit) + '" aria-label="' + _escAttr(sliderLabel) + '">'
      + (showTicks ? _tickRulerHtml(prefix, r, displayMin, displayMax) : '')
      + presets
      + (hideFooter ? '' : '<div class="twt-footer">'
        + '<button type="button" class="twt-cancel" id="' + id('cancel') + '">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.cancel', 'Cancel')) || 'Cancel') + '</button>'
        + '<button type="button" class="twt-confirm" id="' + id('confirm') + '">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.confirm', 'Confirm')) || 'Confirm') + '</button>'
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
    var r = _resolveOpts(opts);
    var unitSystem = r.unitSystem, isGear = r.isGear, min = r.min, max = r.max;
    var unit = r.unit;
    // Display-space value (converted from the internal initial).
    var value = _toDisplay(r.internal, unit, unitSystem);
    // Hosts that mount the picker in a different document (iframe patterns)
    // pass opts.doc; default is the document the script runs in.
    var rootDoc = (opts.doc && typeof opts.doc.getElementById === 'function') ? opts.doc : document;
    var root = (typeof rootDoc !== 'undefined') ? rootDoc.getElementById(id('root')) : null;
    var destroyFns = [];

    function internalOf() { return parseFloat(_toInternal(value, unit, unitSystem).toFixed(1)); }

    function clampInternal(v) {
      v = Number(v); if (isNaN(v)) return internalOf();
      return Math.max(min, Math.min(max, v));
    }

    function displayBounds() {
      return {
        min: _toDisplay(min, unit, unitSystem),
        max: _toDisplay(max, unit, unitSystem)
      };
    }

    function syncUI() {
      if (!root) return;
      var valEl = rootDoc.getElementById(id('display-val'));
      var unitEl = rootDoc.getElementById(id('display-unit'));
      var rangeEl = rootDoc.getElementById(id('range'));
      // Never clobber what the user is typing: the field is rewritten only
      // while it is unfocused (typed input normalizes on blur/Enter).
      if (valEl && rootDoc.activeElement !== valEl) valEl.value = String(_round(value, unitSystem, unit));
      if (unitEl) unitEl.textContent = unit;
      if (rangeEl) {
        var b = displayBounds();
        rangeEl.min = String(b.min);
        rangeEl.max = String(b.max);
        rangeEl.step = String(_stepOf(unitSystem, unit));
        rangeEl.value = String(_round(Math.max(b.min, Math.min(b.max, value)), unitSystem, unit));
      }

      var presetBtns = rootDoc.querySelectorAll('#' + prefix + '-root .twt-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        var match = Math.abs(_toDisplay(Number(presetBtns[i].getAttribute('data-weight')), unit, 'kg') - value) < 0.05;
        presetBtns[i].classList.toggle('active', match);
        presetBtns[i].setAttribute('aria-pressed', match ? 'true' : 'false');
        var sub = presetBtns[i].querySelector('.twt-sub');
        if (sub) {
          var kgChip = Number(presetBtns[i].getAttribute('data-weight'));
          var chip = window._tripWeightChips().filter(function (c) { return c.kg === kgChip; })[0];
          if (chip) sub.textContent = (unit === 'lb') ? chip.subLb : chip.subKg;
        }
      }
    }

    /** Set from an INTERNAL value (clamped); emits onChange when changed. */
    function setInternal(internalVal, emit) {
      var clamped = clampInternal(internalVal);
      var changed = clamped !== internalOf();
      value = _toDisplay(clamped, unit, unitSystem);
      syncUI();
      if (changed && emit !== false && callbacks.onChange) callbacks.onChange(internalOf());
    }

    /** Fine-tune step for the − / + steppers, in DISPLAY units (user
     *  request: "the − and + button shouldn't jump too much"). Kept at or
     *  above the picker's display resolution so a click always moves the
     *  readout: 0.5 lb is the finest step the 0.1 kg storage resolution
     *  can show; 0.1 g would round away in the 1-decimal g readout. */
    function stepSize() {
      if (unitSystem === 'l') return 1;
      if (unitSystem === 'g') return (unit === 'oz') ? 0.1 : 1;
      return (unit === 'lb') ? 0.5 : 0.1;
    }

    /** Parse a typed display value ('240', ' 7,05 ', '240 g') → number. */
    function parseTyped(raw) {
      var s = String(raw == null ? '' : raw).replace(/,/g, '.').replace(/[^0-9.\-]/g, '');
      var n = parseFloat(s);
      return isFinite(n) ? n : NaN;
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn) {
        if (!el) return;
        el.addEventListener(evt, fn);
        destroyFns.push(function () { el.removeEventListener(evt, fn); });
      };

      var presetBtns = rootDoc.querySelectorAll('#' + prefix + '-root .twt-preset');
      for (var i = 0; i < presetBtns.length; i++) {
        (function (btn) {
          on(btn, 'click', function () {
            // Presets are kg-domain; convert to the current display unit.
            setInternal(Number(btn.getAttribute('data-weight')));
          });
        })(presetBtns[i]);
      }

      var rangeEl = rootDoc.getElementById(id('range'));
      if (rangeEl) on(rangeEl, 'input', function () {
        setInternal(_toInternal(Number(rangeEl.value), unit, unitSystem));
      });

      // Typed hero readout (user request): commit live while typing, then
      // normalize + clamp the field on blur / Enter.
      var valEl = rootDoc.getElementById(id('display-val'));
      if (valEl) {
        on(valEl, 'focus', function () {
          try { if (typeof valEl.select === 'function') valEl.select(); } catch (_) {}
        });
        // A WEIGHT FIELD HOLDS A NUMBER. `parseTyped` already ignored stray
        // characters on commit, so typing "12k g" left the keystrokes on screen
        // and only snapped back on blur — the field said one thing while the
        // pack had another (user request: "don't allow to type non numbers").
        // The value is cleaned as it is typed: digits and at most one decimal
        // separator, which is also what a paste lands on.
        var sanitizeTyped = function () {
          var raw = String(valEl.value == null ? '' : valEl.value);
          var cleaned = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '');
          var dot = cleaned.indexOf('.');
          if (dot !== -1) {
            cleaned = cleaned.slice(0, dot + 1) + cleaned.slice(dot + 1).replace(/\./g, '');
          }
          if (cleaned !== raw) valEl.value = cleaned;
          return cleaned;
        };
        on(valEl, 'input', function () {
          var typed = parseTyped(sanitizeTyped());
          if (isNaN(typed)) return;
          setInternal(_toInternal(typed, unit, unitSystem));
        });
        var commitTyped = function () {
          var typed = parseTyped(valEl.value);
          if (!isNaN(typed)) setInternal(_toInternal(typed, unit, unitSystem));
          // Re-write the field from the model: normalizes decimals and shows
          // the clamped value after an out-of-range entry.
          if (valEl) valEl.value = String(_round(value, unitSystem, unit));
        };
        on(valEl, 'blur', commitTyped);
        on(valEl, 'change', commitTyped);
        on(valEl, 'keydown', function (ev) {
          var key = ev && (ev.key || ev.keyCode);
          if (key === 'Enter' || key === 13) {
            commitTyped();
            try { if (typeof valEl.blur === 'function') valEl.blur(); } catch (_) {}
          }
        });
      }

      var minusEl = rootDoc.getElementById(id('step-minus'));
      if (minusEl) on(minusEl, 'click', function () {
        setInternal(_toInternal(parseFloat((value - stepSize()).toFixed(2)), unit, unitSystem));
      });
      var plusEl = rootDoc.getElementById(id('step-plus'));
      if (plusEl) on(plusEl, 'click', function () {
        setInternal(_toInternal(parseFloat((value + stepSize()).toFixed(2)), unit, unitSystem));
      });

      var cancelBtn = rootDoc.getElementById(id('cancel'));
      if (cancelBtn) on(cancelBtn, 'click', function () {
        if (callbacks.onCancel) callbacks.onCancel();
      });

      var confirmBtn = rootDoc.getElementById(id('confirm'));
      if (confirmBtn) on(confirmBtn, 'click', function () {
        if (callbacks.onConfirm) callbacks.onConfirm(internalOf());
      });
    }

    bind();
    syncUI();

    var api = {
      getValue: function () { return internalOf(); },
      setValue: function (internalVal) {
        internalVal = Number(internalVal);
        if (isNaN(internalVal)) return;
        // API boundary is the internal unit: clamp in internal space so
        // min/max hold regardless of the display unit.
        value = _toDisplay(clampInternal(internalVal), unit, unitSystem);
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
