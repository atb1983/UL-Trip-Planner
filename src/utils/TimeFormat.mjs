/**
 * TimeFormat — single source of truth for user-facing time-of-day display.
 *
 * Preference:
 *   - localStorage key: `td_clock_24h`
 *   - only the string `'0'` means 12-hour AM/PM
 *   - absent / any other value means 24-hour (default)
 *
 * The footer datetime pill (`#footer-datetime`, ChromeMounts) is the owner/toggle UI
 * for this preference. All user-facing clock/time rendering should route through here
 * so surfaces stay consistent when the user toggles 12h/24h.
 *
 * NOTE: Canonical data/provider normalization may still use 24h strings internally;
 * this module is for display formatting.
 */
(function (global) {
  'use strict';

  var KEY = 'td_clock_24h';

  function safeStorage() {
    try {
      if (typeof global !== 'undefined' && global.localStorage) return global.localStorage;
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    } catch (_) {}
    return null;
  }

  function is24h() {
    try {
      var s = safeStorage();
      if (!s) return true;
      return s.getItem(KEY) !== '0';
    } catch (_) {
      return true;
    }
  }

  function set24h(use24) {
    try {
      var s = safeStorage();
      if (!s) return false;
      s.setItem(KEY, use24 ? '1' : '0');
      return true;
    } catch (_) {
      return false;
    }
  }

  function toggle() {
    var next = !is24h();
    set24h(next);
    return next;
  }

  function pad2(n) {
    n = Math.abs(parseInt(n, 10) || 0);
    return n < 10 ? '0' + n : String(n);
  }

  function normalizeHM(h, m) {
    h = parseInt(h, 10);
    m = parseInt(m, 10);
    if (!isFinite(h)) h = 0;
    if (!isFinite(m)) m = 0;
    h = ((h % 24) + 24) % 24;
    m = ((m % 60) + 60) % 60;
    return { h: h, m: m };
  }

  function normalizeHMS(h, m, s) {
    h = parseInt(h, 10);
    m = parseInt(m, 10);
    s = parseInt(s, 10);
    if (!isFinite(h)) h = 0;
    if (!isFinite(m)) m = 0;
    if (!isFinite(s)) s = 0;
    h = ((h % 24) + 24) % 24;
    m = ((m % 60) + 60) % 60;
    s = ((s % 60) + 60) % 60;
    return { h: h, m: m, s: s };
  }

  function formatHM(h, m) {
    var hm = normalizeHM(h, m);
    if (is24h()) {
      return pad2(hm.h) + ':' + pad2(hm.m);
    }
    var ampm = hm.h >= 12 ? 'PM' : 'AM';
    var h12 = hm.h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ':' + pad2(hm.m) + ' ' + ampm;
  }

  function formatHMS(h, m, s) {
    var t = normalizeHMS(h, m, s);
    if (is24h()) {
      return pad2(t.h) + ':' + pad2(t.m) + ':' + pad2(t.s);
    }
    var ampm = t.h >= 12 ? 'PM' : 'AM';
    var h12 = t.h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ':' + pad2(t.m) + ':' + pad2(t.s) + ' ' + ampm;
  }

  function formatMinutes(mins) {
    mins = parseInt(mins, 10);
    if (!isFinite(mins)) return '';
    mins = ((mins % 1440) + 1440) % 1440;
    return formatHM(Math.floor(mins / 60), mins % 60);
  }

  function formatHours(decimalHr) {
    var n = Number(decimalHr);
    if (!isFinite(n)) return '';
    var h = Math.floor(n);
    var m = Math.round((n - h) * 60);
    if (m >= 60) { h += Math.floor(m / 60); m = m % 60; }
    return formatHM(h, m);
  }

  function toDate(value) {
    if (value == null || value === '') return null;
    var d = value instanceof Date ? value : new Date(value);
    return (d && typeof d.getTime === 'function' && isFinite(d.getTime())) ? d : null;
  }

  function formatDate(value, opts) {
    opts = opts || {};
    var d = toDate(value);
    if (!d) return '';
    if (opts.withSeconds) return formatHMS(d.getHours(), d.getMinutes(), d.getSeconds());
    return formatHM(d.getHours(), d.getMinutes());
  }

  function formatClock(ms) {
    return formatDate(ms, { withSeconds: false });
  }

  function formatClockSeconds(ms) {
    return formatDate(ms, { withSeconds: true });
  }

  // Parse "H:MM", "HH:MM", "h:mm AM/PM" into { h, m } (24h integers) or null.
  function parseHM(raw) {
    var txt = String(raw == null ? '' : raw).trim();
    var m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i.exec(txt);
    if (!m) return null;
    var h = parseInt(m[1], 10);
    var mm = parseInt(m[2], 10);
    if (!isFinite(h) || !isFinite(mm) || mm < 0 || mm > 59) return null;
    var ap = m[3] ? m[3].toUpperCase() : '';
    if (ap === 'PM' && h !== 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    if (h < 0 || h > 23) return null;
    return { h: h, m: mm };
  }

  // Format an arbitrary time string/value in the user's preferred display format.
  // Accepts "HH:MM", "H:MM AM/PM", Date, or ms timestamp.
  function formatAny(value, opts) {
    opts = opts || {};
    var d = toDate(value);
    if (d) return opts.withSeconds ? formatHMS(d.getHours(), d.getMinutes(), d.getSeconds()) : formatHM(d.getHours(), d.getMinutes());
    var p = parseHM(value);
    if (p) return formatHM(p.h, p.m);
    return String(value == null ? '' : value).trim();
  }

  var api = {
    KEY: KEY,
    is24h: is24h,
    set24h: set24h,
    toggle: toggle,
    formatHM: formatHM,
    formatHMS: formatHMS,
    formatMinutes: formatMinutes,
    formatHours: formatHours,
    formatDate: formatDate,
    formatClock: formatClock,
    formatClockSeconds: formatClockSeconds,
    formatAny: formatAny,
    parseHM: parseHM
  };

  global.TimeFormat = api;
  try { if (typeof window !== 'undefined') window.TimeFormat = api; } catch (_) {}
  try { if (typeof globalThis !== 'undefined') globalThis.TimeFormat = api; } catch (_) {}

})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
