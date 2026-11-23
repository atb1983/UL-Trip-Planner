/**
 * TripDatePicker.mjs — CANONICAL Calendar Date Picker.
 * =====================================================================
 * 1:1 port of the "Start Date" calendar demo from
 * proposal/trip_start_picker_mockup.html (month nav, weekday header, day
 * grid with today ring + selected fill, other-month dimming, Today +
 * Confirm footer). Works in two modes:
 *
 *   - popover: a trigger button + anchored popover (mockup-faithful)
 *   - inline:  the bare calendar panel, embedded by the host (used by the
 *              Trip Designer When section's inline Trip Start picker)
 *
 * Component contract (mirrors src/components/SetLocationPicker.mjs):
 *   globalGetTripDatePickerHtml(opts)    → html string (prefix-able ids)
 *   globalInitTripDatePicker(prefix, cbs, opts) → instance api
 *   globalDestroyTripDatePicker(prefix)  → cleanup convenience
 *
 * callbacks: { onChange(isoDate), onConfirm(isoDate) } where isoDate is
 * 'YYYY-MM-DD' (local time — never UTC-shifted).
 * opts:      { initial: 'YYYY-MM-DD', popover: bool, minDate: 'YYYY-MM-DD',
 *              label: 'Start Date' }
 * api:       { getValue(), setValue(iso), open(), close(), isOpen(),
 *              destroy() }
 *
 * Pure helpers are exposed on window for unit tests:
 *   _tripDatePickerMonthTitle(y, m)
 *   _tripDatePickerBuildCells(y, m, selectedISO, todayISO)
 *   _tripDatePickerFormatValue(iso)
 *
 * Conventions (AGENTS.md §1.3 / §4.1): NO imports/exports (GAS include
 * pipeline); every user-facing string is data-i18n-able via the host or
 * comes from fixed en constants here (the host passes labels via opts).
 *
 * Tests: src/components/TripDatePicker.tests.js
 */

(function () {
  'use strict';

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function pad(n) { return String(n).padStart(2, '0'); }

  /** 'YYYY-MM-DD' from a local Date (no UTC shift). */
  function isoFromDate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /** Parse 'YYYY-MM-DD' into a local Date at midnight (invalid → null). */
  function dateFromIso(iso) {
    if (!iso || typeof iso !== 'string') return null;
    var m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  /** 'August 2026' */
  window._tripDatePickerMonthTitle = function (y, m) {
    return MONTHS[m] + ' ' + y;
  };

  /** 'Sat, Aug 8' for a YYYY-MM-DD iso ('' → ''). */
  window._tripDatePickerFormatValue = function (iso) {
    var d = dateFromIso(iso);
    if (!d) return '';
    return DAYS_SHORT[d.getDay()] + ', ' + MONTHS_SHORT[d.getMonth()] + ' ' + d.getDate();
  };

  /**
   * Build the calendar grid for a month.
   * Returns { title, cells } where each cell is
   *   { iso, day, otherMonth, today, selected, disabled, empty }
   * `todayISO`/`selectedISO`/`minDateISO` are 'YYYY-MM-DD' strings.
   */
  window._tripDatePickerBuildCells = function (y, m, selectedISO, todayISO, minDateISO) {
    var firstDay = new Date(y, m, 1).getDay();
    var daysInMonth = new Date(y, m + 1, 0).getDate();
    var daysInPrev = new Date(y, m, 0).getDate();
    var cells = [];
    var i;

    for (i = firstDay - 1; i >= 0; i--) {
      cells.push({ iso: isoFromDate(new Date(y, m - 1, daysInPrev - i)), day: daysInPrev - i, otherMonth: true, today: false, selected: false, disabled: true, empty: false });
    }
    for (i = 1; i <= daysInMonth; i++) {
      var iso = isoFromDate(new Date(y, m, i));
      cells.push({
        iso: iso,
        day: i,
        otherMonth: false,
        today: iso === todayISO,
        selected: !!selectedISO && iso === selectedISO,
        disabled: !!minDateISO && iso < minDateISO,
        empty: false
      });
    }
    var remaining = (firstDay + daysInMonth) % 7;
    if (remaining !== 0) {
      for (i = 1; i <= 7 - remaining; i++) {
        cells.push({ iso: isoFromDate(new Date(y, m + 1, i)), day: i, otherMonth: true, today: false, selected: false, disabled: true, empty: false });
      }
    }
    return { title: window._tripDatePickerMonthTitle(y, m), cells: cells };
  };

  // ── HTML ──────────────────────────────────────────────────────────────
  // opts: { prefix, label, value('YYYY-MM-DD'), popover(bool) }
  function globalGetTripDatePickerHtml(opts) {
    opts = opts || {};
    var prefix = opts.prefix || 'tdp';
    var id = function (suffix) { return prefix + '-' + suffix; };
    var label = opts.label || 'Start Date';
    var value = opts.value || '';
    var popover = !!opts.popover;
    // Combined-mode opt: the host renders its own Cancel/✓ Apply footer
    // (mockup section 3), so the calendar keeps only the Today shortcut.
    var hideConfirm = !!opts.hideConfirm;

    var trigger = popover
      ? '<button type="button" class="tdp-trigger" id="' + id('trigger') + '" aria-haspopup="dialog" aria-expanded="false" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('widget.tripDate.pickStart')!=='widget.tripDate.pickStart')?window.globalT('widget.tripDate.pickStart'):'Pick a start date') + '">'
          // Inline SVG: the 📅 glyph is emoji-only, and a machine without an
          // emoji font draws its boxed hex code in this 13px trigger.
          + '<span class="tdp-trigger-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCalendar || '📅') + '</span>'
          + '<span class="tdp-trigger-val" id="' + id('val') + '">' + window._tripDatePickerFormatValue(value) + '</span>'
          + '<span class="tdp-trigger-caret" aria-hidden="true">▾</span>'
        + '</button>'
      : '';

    var panel =
      '<div class="tdp-panel' + (popover ? ' tdp-popover' : '') + '" id="' + id('panel') + '" role="' + (popover ? 'dialog' : 'group') + '" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('widget.tripDate.picker')!=='widget.tripDate.picker')?window.globalT('widget.tripDate.picker'):'Date picker') + '">'
        + (popover ? '' : '<div class="tdp-label">' + label + '</div>')
        + '<div class="tdp-header">'
          + '<button type="button" class="tdp-nav-btn" id="' + id('prev') + '" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('common.previousMonth')!=='common.previousMonth')?window.globalT('common.previousMonth'):'Previous month') + '">◀</button>'
          + '<div class="tdp-title" id="' + id('title') + '"></div>'
          + '<button type="button" class="tdp-nav-btn" id="' + id('next') + '" aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('common.nextMonth')!=='common.nextMonth')?window.globalT('common.nextMonth'):'Next month') + '">▶</button>'
        + '</div>'
        + '<div class="tdp-weekdays" aria-hidden="true">'
          + DAYS_SHORT.map(function (d) { return '<div class="tdp-weekday">' + d + '</div>'; }).join('')
        + '</div>'
        + '<div class="tdp-days" id="' + id('days') + '"></div>'
        + '<div class="tdp-footer">'
          + '<button type="button" class="tdp-today-btn" id="' + id('today') + '">Today</button>'
          + (hideConfirm ? '' : '<button type="button" class="tdp-confirm" id="' + id('confirm') + '">Confirm</button>')
        + '</div>'
      + '</div>';

    return (popover ? '<div class="tdp-root">' + trigger + panel + '</div>' : panel);
  }
  window.globalGetTripDatePickerHtml = globalGetTripDatePickerHtml;

  // ── Instance wiring ──────────────────────────────────────────────────
  var _instances = {};

  function globalInitTripDatePicker(prefix, callbacks, opts) {
    callbacks = callbacks || {};
    opts = opts || {};
    var id = function (suffix) { return prefix + '-' + suffix; };
    var popover = !!opts.popover;
    var minDateISO = opts.minDate || '';

    // Current view month + selected date (both local midnight Dates).
    var view = dateFromIso(opts.initial || '');
    if (!view) view = new Date();
    view.setDate(1);
    var selected = dateFromIso(opts.initial || '');
    var today = new Date();

    var root = (typeof document !== 'undefined') ? document.getElementById(id('panel')) : null;
    var destroyFns = [];
    var isOpen = false;

    function render() {
      if (!root) return;
      var titleEl = document.getElementById(id('title'));
      var daysEl = document.getElementById(id('days'));
      var valEl = document.getElementById(id('val'));
      var grid = window._tripDatePickerBuildCells(
        view.getFullYear(), view.getMonth(),
        selected ? isoFromDate(selected) : '',
        isoFromDate(today),
        minDateISO
      );
      if (titleEl) titleEl.textContent = grid.title;
      if (daysEl) {
        daysEl.innerHTML = grid.cells.map(function (cell) {
          if (cell.empty) return '<div class="tdp-day empty"></div>';
          var cls = 'tdp-day';
          if (cell.otherMonth) cls += ' other-month';
          if (cell.today) cls += ' today';
          if (cell.selected) cls += ' selected';
          if (cell.disabled) cls += ' disabled';
          var aria = cell.disabled ? ' aria-disabled="true"' : '';
          return '<div class="' + cls + '" data-day="' + cell.iso + '" role="button" tabindex="' + (cell.disabled ? '-1' : '0') + '" aria-label="' + cell.iso + '"' + aria + '>' + cell.day + '</div>';
        }).join('');
      }
      if (valEl) valEl.textContent = window._tripDatePickerFormatValue(selected ? isoFromDate(selected) : '');
    }

    function emitChange() {
      if (callbacks.onChange && selected) callbacks.onChange(isoFromDate(selected));
    }

    function selectDay(iso) {
      if (!iso) return;
      var d = dateFromIso(iso);
      if (!d || (minDateISO && iso < minDateISO)) return;
      selected = d;
      render();
      emitChange();
    }

    function prevMonth() { view.setMonth(view.getMonth() - 1); render(); }
    function nextMonth() { view.setMonth(view.getMonth() + 1); render(); }
    function goToday() {
      selected = new Date();
      view = new Date(selected.getFullYear(), selected.getMonth(), 1);
      render();
      emitChange();
    }

    function bind() {
      if (!root) return;
      var on = function (el, evt, fn) {
        if (!el) return;
        el.addEventListener(evt, fn);
        destroyFns.push(function () { el.removeEventListener(evt, fn); });
      };

      var prevBtn = document.getElementById(id('prev'));
      var nextBtn = document.getElementById(id('next'));
      var todayBtn = document.getElementById(id('today'));
      var confirmBtn = document.getElementById(id('confirm'));
      var daysEl = document.getElementById(id('days'));
      var trigger = document.getElementById(id('trigger'));

      on(prevBtn, 'click', prevMonth);
      on(nextBtn, 'click', nextMonth);
      on(todayBtn, 'click', goToday);
      on(confirmBtn, 'click', function () {
        if (selected && callbacks.onConfirm) callbacks.onConfirm(isoFromDate(selected));
        if (popover) close();
      });
      if (daysEl) {
        on(daysEl, 'click', function (ev) {
          var t = ev && ev.target;
          if (!t || typeof t.getAttribute !== 'function') return;
          var iso = t.getAttribute('data-day');
          if (iso) selectDay(iso);
        });
        on(daysEl, 'keydown', function (ev) {
          var t = ev && ev.target;
          if (!t || typeof t.getAttribute !== 'function') return;
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            var iso = t.getAttribute('data-day');
            if (iso) selectDay(iso);
          }
        });
      }
      if (popover && trigger) {
        on(trigger, 'click', function () { isOpen ? close() : open(); });
        on(trigger, 'keydown', function (ev) {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); isOpen ? close() : open(); }
        });
        // Outside click + Escape close the popover.
        on(document, 'click', function (ev) {
          if (!isOpen) return;
          var t = ev && ev.target;
          var inside = t && typeof t.closest === 'function' && t.closest('.tdp-root, .tdp-popover');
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
    render();

    var api = {
      getValue: function () { return selected ? isoFromDate(selected) : ''; },
      setValue: function (iso) {
        var d = dateFromIso(iso);
        if (!d) return;
        selected = d;
        view = new Date(d.getFullYear(), d.getMonth(), 1);
        render();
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
  window.globalInitTripDatePicker = globalInitTripDatePicker;

  function globalDestroyTripDatePicker(prefix) {
    var inst = _instances[prefix];
    if (inst && typeof inst.destroy === 'function') inst.destroy();
  }
  window.globalDestroyTripDatePicker = globalDestroyTripDatePicker;
})();
