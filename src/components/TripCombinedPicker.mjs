/**
 * TripCombinedPicker.mjs — CANONICAL Combined Date + Time Picker.
 * =====================================================================
 * Port of the "Combined Date + Time" demo in
 * proposal/trip_start_picker_mockup.html (section 3): the canonical
 * TripDatePicker calendar and TripTimePicker clock side by side with a
 * single Cancel / ✓ Apply footer. Composes the two canonical components
 * (same global surface) rather than duplicating their panels.
 *
 * Component contract:
 *   globalGetTripCombinedPickerHtml(opts)           → html string
 *   globalInitTripCombinedPicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripCombinedPicker(prefix)         → cleanup
 *
 * callbacks: { onChange(iso), onConfirm(iso), onCancel() }
 * opts:      { prefix, label, value: 'YYYY-MM-DDTHH:MM', minDate,
 *              sunTimes: { sunrise, sunset } }
 * api:       { getValue() → 'YYYY-MM-DDTHH:MM', setValue(iso),
 *              destroy() }
 *   The API boundary is a datetime string 'YYYY-MM-DDTHH:MM' (no
 *   seconds) — the same shape tdFormatDateToISO produces in the Trip
 *   Designer.
 *
 * Renders a host wrapper with two sub-hosts:
 *   #{prefix}-root  → .tdc-hosts → #{prefix}-date-host + #{prefix}-time-host
 *                     .tdc-footer → Cancel / ✓ Apply
 * The date + time pickers are mounted with sub-prefixes
 * #{prefix}-date / #{prefix}-time (hideConfirm / hideFooter, since the
 * combined footer owns Apply/Cancel).
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline). Requires TripDatePicker + TripTimePicker included BEFORE
 * this module in src/views/index-shell.html (they are).
 *
 * Tests: src/components/TripCombinedPicker.tests.js
 */

(function () {
  'use strict';

  // ── HTML ──────────────────────────────────────────────────────────────
  // opts: { prefix, label, value: 'YYYY-MM-DDTHH:MM', minDate, sunTimes }
  function globalGetTripCombinedPickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'tdc';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || 'Start';

    return '<div class="tdc-root" id="' + id('root') + '">'
      + '<div class="tdc-label">' + label + '</div>'
      + '<div class="tdc-hosts">'
        + '<div class="tdc-host" id="' + id('date-host') + '"></div>'
        + '<div class="tdc-host" id="' + id('time-host') + '"></div>'
      + '</div>'
      + '<div class="tdc-footer">'
        + '<button type="button" class="tdc-cancel" id="' + id('cancel') + '">' + ((typeof window !== 'undefined' && window.globalT && window.globalT('common.cancel', 'Cancel')) || 'Cancel') + '</button>'
        + '<button type="button" class="tdc-confirm" id="' + id('confirm') + '">✓ Apply</button>'
      + '</div>'
    + '</div>';
  }
  window.globalGetTripCombinedPickerHtml = globalGetTripCombinedPickerHtml;

  // ── Instance wiring ──────────────────────────────────────────────────
  var _instances = {};

  function globalInitTripCombinedPicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };
    var root = (typeof document !== 'undefined') ? document.getElementById(id('root')) : null;
    var destroyFns = [];
    var dateApi = null;
    var timeApi = null;

    var value = opts.value || opts.initial || '';
    var dateISO = String(value).split('T')[0] || '';
    var timeHM = (String(value).split('T')[1] || '08:00').substring(0, 5);

    function isoOf() {
      var d = (dateApi && typeof dateApi.getValue === 'function') ? dateApi.getValue() : '';
      var t = (timeApi && typeof timeApi.getValue === 'function') ? timeApi.getValue() : '';
      if (!d) return '';
      return d + 'T' + (t || '08:00');
    }

    function mount() {
      if (!root) return;
      var dateHost = document.getElementById(id('date-host'));
      var timeHost = document.getElementById(id('time-host'));
      if (!dateHost || !timeHost) return;
      if (dateHost.getAttribute && dateHost.getAttribute('data-mounted') === '1') return;

      dateHost.setAttribute('data-mounted', '1');
      timeHost.setAttribute('data-mounted', '1');

      if (typeof window.globalGetTripDatePickerHtml === 'function') {
        dateHost.innerHTML = window.globalGetTripDatePickerHtml({
          prefix: prefix + '-date', label: 'Date', value: dateISO,
          popover: false, hideConfirm: true, minDate: opts.minDate
        });
      }
      if (typeof window.globalGetTripTimePickerHtml === 'function') {
        timeHost.innerHTML = window.globalGetTripTimePickerHtml({
          prefix: prefix + '-time', label: 'Time', value: timeHM,
          popover: false, hideFooter: true, sunTimes: opts.sunTimes
        });
      }

      if (typeof window.globalInitTripDatePicker === 'function') {
        dateApi = window.globalInitTripDatePicker(prefix + '-date', {
          onChange: function () {},
          onConfirm: function () {}
        }, { initial: dateISO, popover: false, hideConfirm: true, minDate: opts.minDate });
      }
      if (typeof window.globalInitTripTimePicker === 'function') {
        timeApi = window.globalInitTripTimePicker(prefix + '-time', {
          onChange: function () {},
          onConfirm: function () {}
        }, { initial: timeHM, popover: false, hideFooter: true });
        if (timeApi && typeof timeApi.setSunTimes === 'function' && opts.sunTimes) {
          try {
            timeApi.setSunTimes(opts.sunTimes.sunrise, opts.sunTimes.sunset);
          } catch (_) {}
        }
      }
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn) {
        if (!el) return;
        el.addEventListener(evt, fn);
        destroyFns.push(function () { el.removeEventListener(evt, fn); });
      };
      var cancelBtn = document.getElementById(id('cancel'));
      if (cancelBtn) on(cancelBtn, 'click', function () {
        if (callbacks.onCancel) callbacks.onCancel();
      });
      var confirmBtn = document.getElementById(id('confirm'));
      if (confirmBtn) on(confirmBtn, 'click', function () {
        var iso = isoOf();
        if (!iso) {
          if (callbacks.onError) callbacks.onError('Pick a start date first');
          return;
        }
        if (callbacks.onConfirm) callbacks.onConfirm(iso);
      });
    }

    mount();
    bind();

    var api = {
      getValue: function () { return isoOf(); },
      setValue: function (iso) {
        var next = String(iso || '');
        var dISO = next.split('T')[0] || '';
        var tHM = (next.split('T')[1] || '08:00').substring(0, 5);
        if (dateApi && typeof dateApi.setValue === 'function' && dISO) dateApi.setValue(dISO);
        if (timeApi && typeof timeApi.setValue === 'function') timeApi.setValue(tHM);
      },
      destroy: function () {
        for (var i = 0; i < destroyFns.length; i++) {
          try { destroyFns[i](); } catch (_) {}
        }
        destroyFns = [];
        if (typeof window.globalDestroyTripDatePicker === 'function') {
          try { window.globalDestroyTripDatePicker(prefix + '-date'); } catch (_) {}
        }
        if (typeof window.globalDestroyTripTimePicker === 'function') {
          try { window.globalDestroyTripTimePicker(prefix + '-time'); } catch (_) {}
        }
        dateApi = null;
        timeApi = null;
        if (_instances[prefix] === api) delete _instances[prefix];
      }
    };

    _instances[prefix] = api;
    return api;
  }
  window.globalInitTripCombinedPicker = globalInitTripCombinedPicker;

  function globalDestroyTripCombinedPicker(prefix) {
    var inst = _instances[prefix];
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  }
  window.globalDestroyTripCombinedPicker = globalDestroyTripCombinedPicker;
})();
