/**
 * StatsPanel — inspector-slot adapter for Lifetime Stats.
 * =========================================================================
 * Rewritten (2026-07-30): Matching stats_panel_mockup.html design with
 * canon AGENTS.md patterns — no inline styles, uses design tokens,
 * i18n via S.t(), shared panel builders.
 *
 * 2026-08 split: the Lifetime Metrics plugin was split into `lifetime`
 * (this panel — stats only) and `achievements` (AchievementsPanel.mjs —
 * badges, progress ring, next unlock).
 *
 * 2026-08 redo: level-ring hero with next-tier progress, extended lifetime
 * metrics (nights out, total days, trips per month, yearly totals, longest
 * trips list, base-weight trend), a two-column charts grid, and an upgraded
 * condensed drawer with a mini level track + sparkline.
 *
 * NO import statements — GAS include-pipeline gotcha.
 */

(
function () {
  'use strict';

// Trip distance in km — ONE resolver for the alias family (js/trip-distance.mjs).
// This panel resolved only `km → distanceKm`, so a log carrying plain
// `distance` (what the archive writer actually produces) read as 0 km here while
// five sites in HistoryPanel read it.
// Reached through its frozen bridge because these files are INLINED includes /
// shell-loaded modules that cannot all import it (PR-SEP-91). The guard is a
// LOOKUP, not a second copy of the precedence rule.
function _spTripKm(rec, fallback) {
  // Both, because the two repositories this replaces are dual-published (they
  // attach to `globalThis` AND `window` precisely so they run under Node in tests),
  // and a window-only lookup answers "no bridge" in every Node-hosted suite — which
  // reads as "every trip is 0 km" rather than as a missing module.
  var api = (typeof window !== 'undefined' && window.TripDistance) ? window.TripDistance
    : ((typeof globalThis !== 'undefined' && globalThis.TripDistance) ? globalThis.TripDistance : null);
  if (!api || typeof api.km !== 'function') return fallback;
  return api.km(rec, { fallback: fallback });
}

/**
 * A distance in the user's preferred unit, for the panel's own render sites.
 *
 * The values reaching this panel are already KILOMETRES (`_spTripKm`), so what
 * was hardcoded was only the `' km'` suffix — which is exactly why this file
 * kept reading "km" for an imperial user after PR-TF.23 wired the same numbers
 * through `Units` everywhere else. `Units.formatDistance` takes METRES and
 * divides by `METRES_PER_KM`, so the km figure is scaled up on the way in:
 * `formatDistance(km, { inKm: true })` is the documented metre-or-km entry.
 *
 * Falls back to the historical `<n> km` string when `window.Units` has not
 * loaded (partial boot, Node-hosted suites) — the same fallback every other
 * TF.23 surface uses, so a missing module degrades the panel's units and never
 * its content.
 */
// Trip base weight in KG — the SAME chain the two repositories read
// (`AchievementRepository` / `UserStatsRepository._extractBaseWeight`).
//
// This panel had its own two-field read, so it printed 0 kg for every trip the
// archive recorded properly (an archived entry has no `baseWeight` field; the
// packed figure now lives in `baseWeightG`, and the legacy fallback lives under
// `missionParams`) — "avg base weight 0" beside a badge awarded on 4.2 kg.
// One precedence rule, three readers: packed grams, then the archived kg fields,
// then the designer's typed goal.
function _spBaseWeightKg(lg) {
  if (!lg) return 0;
  var packedG = Number(lg.baseWeightG
    || (lg.missionParams && lg.missionParams.baseWeightG));
  if (isFinite(packedG) && packedG > 0) return packedG / 1000;
  if (typeof lg.baseWeight === 'number') return lg.baseWeight;
  if (typeof lg.packWeight === 'number') return lg.packWeight;
  var mp = lg.missionParams || {};
  if (typeof mp.baseWeight === 'number') return mp.baseWeight;
  if (typeof mp.packWeight === 'number') return mp.packWeight;
  return 0;
}

function _spDist(km) {
  var n = Number(km);
  if (!isFinite(n)) return String(km == null ? '' : km);
  var U = (typeof window !== 'undefined') ? window.Units : null;
  if (U && typeof U.formatDistance === 'function') {
    try { return U.formatDistance(n, { inKm: true }); } catch (_) { /* fall through */ }
  }
  return String(n) + ' km';
}

  var S = (typeof window !== 'undefined' && window._sharedPanel) || {
    t: function (_, f) { return f || ''; },
    // Fallback for partial-shell renders where _shared-panel.mjs hasn't
    // loaded yet (mirrors the canonical builder so getContent never throws).
    buildOpenFullBtn: function (btnId, label, icon) {
      return '<button type="button" class="panel-open-full-btn" id="' + btnId + '"><span aria-hidden="true">' + (icon || '\u26F6') + '</span> ' + label + '</button>';
    }
  };
  function _t(key, fallback) {
    if (typeof S.t === 'function') return S.t(key, fallback || key);
    return fallback || key;
  }

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ── Record wording: counts, lengths and times a person can read ───────
  //
  // The Records tab used to print what the data happened to contain: a
  // coordinate pair as a trip's name ("38.9838, -3.9307"), a Unix timestamp as
  // a date ("1795789460"), a half-day outing as "0.1 días" and "1 viajes".
  // These are the formatters that turn those raw values into copy (user report
  // 2026-11-27).

  /** "1 trip" / "4 trips" — never "1 trips". */
  function _spTripsLabel(n) {
    var count = Number(n) || 0;
    var unit = (count === 1) ? _t('panel.stats.tripOne', 'trip') : _t('panel.stats.trips', 'trips');
    return count + ' ' + unit;
  }

  /** A trip's length as people say it: hours under a day, days above. */
  function _spLengthLabel(days) {
    var d = Number(days);
    if (!isFinite(d) || d <= 0) return '';
    if (d < 1) return Math.max(1, Math.round(d * 24)) + ' h';
    var whole = Math.round(d);
    return whole + ' ' + (whole === 1 ? _t('panel.stats.dayOne', 'day') : _t('panel.stats.days', 'days'));
  }

  /** Minutes as a clock: 21:42, 5:12 (pace), 1:02:03 (a shift). */
  function _spClock(mins) {
    var secs = Math.round((Number(mins) || 0) * 60);
    if (secs <= 0) return '';
    var h = Math.floor(secs / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    var mm = (h > 0 && m < 10) ? '0' + m : String(m);
    var ss = (s < 10 ? '0' : '') + s;
    return h > 0 ? (h + ':' + mm + ':' + ss) : (mm + ':' + ss);
  }

  /** A coordinate pair is a position, not a name ("38.9838, -3.9307"). */
  function _spLooksLikeCoords(s) {
    return /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(String(s == null ? '' : s).trim());
  }

  /**
   * What to call a trip: its name, else its place, else an honest label built
   * from the activity and the date it happened. Never a coordinate pair, never
   * a timestamp.
   */
  function _spTripName(trip, idx) {
    if (!trip) return '';
    var name = String(trip.name || trip.title || '').trim();
    if (name && !_spLooksLikeCoords(name)) return name;
    var place = String(trip.loc || trip.locationName || '').trim();
    if (place && !_spLooksLikeCoords(place)) return place;
    var act = String(trip.activity || '').trim();
    var actLabel = act ? (act.charAt(0).toUpperCase() + act.slice(1)) : _t('panel.stats.adventure', 'Adventure');
    if (trip.dateLabel) return actLabel + ' · ' + trip.dateLabel;
    return actLabel + ' #' + ((Number(idx) || 0) + 1);
  }

  /**
   * Seconds-vs-milliseconds tolerant timestamp.
   *
   * A trip stored as Unix SECONDS (1795789460) read as 1970 in the year buckets
   * and printed as a raw number in "longest trips".
   */
  function _spTs(raw) {
    if (raw == null || raw === '') return null;
    if (typeof raw === 'number') return isFinite(raw) ? (raw < 1e11 ? Math.round(raw * 1000) : raw) : null;
    var n = Number(raw);
    if (!isNaN(n) && n > 100000000) return n < 1e11 ? Math.round(n * 1000) : n;
    var t = new Date(raw).getTime();
    return isNaN(t) ? null : t;
  }

  /**
   * How long the trip really took, in minutes — or null when nothing recorded
   * it. Journal MOVING TIME wins (the user wrote it down, per day); otherwise
   * the archived start → finish window. A window that never closed, or closed
   * weeks later, is not a time, so it answers null instead of an invented
   * number: "no record" is the truthful reading.
   */
  function _spTripMinutes(lg) {
    if (!lg) return null;
    var written = 0;
    try {
      var days = lg.days;
      if (days && typeof days === 'object' && !Array.isArray(days)) {
        var keys = Object.keys(days);
        for (var i = 0; i < keys.length; i++) {
          var day = days[keys[i]];
          var hours = day ? Number(day.movingTime) : 0;
          if (isFinite(hours) && hours > 0) written += hours * 60;
        }
      }
    } catch (_) { written = 0; }
    if (written > 0) return Math.round(written);
    var start = _spTs(lg.startTs);
    var end = _spTs(lg.endTs || lg.completedAt || lg.timestamp);
    if (start && end && end > start) {
      var mins = Math.round((end - start) / 60000);
      if (mins > 0 && mins <= 60 * 24 * 30) return mins;
    }
    return null;
  }

  function _statsSvg(name, fallback) {
    var paths = {
      globe: '<circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14 14 0 0 1 0 18"></path><path d="M12 3a14 14 0 0 0 0 18"></path>',
      ruler: '<path d="M4 20 20 4"></path><path d="M7 17l1 1"></path><path d="M10 14l1 1"></path><path d="M13 11l1 1"></path><path d="M16 8l1 1"></path><path d="M5 15 9 19"></path>',
      backpack: '<path d="M9 6.5V5a3 3 0 0 1 6 0v1.5"></path><path d="M7 8a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3l1 9a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3l1-9z"></path><path d="M9 13h6"></path><path d="M10 10h4"></path>',
      trophy: '<path d="M8 4h8v3a4 4 0 0 1-8 0V4z"></path><path d="M6 4h2v3a3 3 0 0 1-2-2.6V4z"></path><path d="M16 4h2v.4A3 3 0 0 1 16 7V4z"></path><path d="M12 11v3"></path><path d="M9 20h6"></path><path d="M10 17h4v3h-4z"></path>',
      refresh: '<path d="M20 11a8 8 0 1 0-2.2 5.5"></path><path d="M20 4v7h-7"></path>',
      chart: '<path d="M4 19V5"></path><path d="M4 19h16"></path><rect x="7" y="11" width="3" height="6" rx="1"></rect><rect x="12" y="8" width="3" height="9" rx="1"></rect><rect x="17" y="6" width="3" height="11" rx="1"></rect>',
      medal: '<circle cx="12" cy="13" r="4"></circle><path d="M8 3h8l-2 5h-4L8 3z"></path><path d="M10 8 8 3"></path><path d="M14 8l2-5"></path>',
      boot: '<path d="M4 16h9a3 3 0 0 1 3 3v1H4v-4z"></path><path d="M7 16V9a3 3 0 0 1 3-3h1l2 3-2 2 2 2v3"></path><path d="M13 19h4"></path>',
      grid: '<rect x="4" y="4" width="7" height="7" rx="1"></rect><rect x="13" y="4" width="7" height="7" rx="1"></rect><rect x="4" y="13" width="7" height="7" rx="1"></rect><rect x="13" y="13" width="7" height="7" rx="1"></rect>',
      list: '<path d="M8 6h12"></path><path d="M8 12h12"></path><path d="M8 18h12"></path><circle cx="4.5" cy="6" r="1"></circle><circle cx="4.5" cy="12" r="1"></circle><circle cx="4.5" cy="18" r="1"></circle>',
      log: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3z"></path><path d="M8 7h8"></path><path d="M8 11h6"></path>'
    };
    var p = paths[name];
    if (!p) return fallback || '';
    return '<svg class="stats-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }


  // Month labels used by the SVG charts AND the derived-stats summary
  // strip — one source so bucket indexes always line up with labels.
  var MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  /** Current UI locale ('en' | 'es') — mirrors tdGetLocale() in index-shell.html.
   *  Cached per render cycle (_buildHtml resets _localeCache) so the per-trip
   *  date formatters don't hit localStorage on every row (audit 4.6). */
  var _localeCache = null;
  var _monthLabelsCache = {};
  function _statsLocale() {
    if (_localeCache) return _localeCache;
    try {
      var saved = window.localStorage.getItem('td_locale');
      if (saved === 'es' || saved === 'en') { _localeCache = saved; return saved; }
    } catch (_) {}
    return (_localeCache = 'en');
  }

  /** Localized short month name ("Ene"/"Jan") via Intl, English fallback. */
  function _monthName(idx) {
    try {
      return new Intl.DateTimeFormat(_statsLocale(), { month: 'short' }).format(new Date(2000, idx, 1));
    } catch (_) {
      return MONTH_NAMES[idx] || ('M' + (idx + 1));
    }
  }

  /** The 12 localized month labels for chart axes (memoized per locale). */
  function _monthLabels() {
    var loc = _statsLocale();
    if (_monthLabelsCache[loc]) return _monthLabelsCache[loc];
    var out = [];
    for (var ml = 0; ml < 12; ml++) out.push(_monthName(ml));
    _monthLabelsCache[loc] = out;
    return out;
  }

  /** Localized level display name ("Scout" → "Explorador" / "Guía"). */
  function _levelName(name) {
    if (!name) return '';
    return _t('panel.stats.level.' + String(name).toLowerCase(), name);
  }

  // ── Full-view tabs: Overview / Records / Log ─────────────────────────
  // The full sheet used to stack hero → highlights → four charts → yearly /
  // longest → the whole log in one scroll, and its "Toggle charts" control was
  // a second navigation grammar inside a section. Tabs replace both: the tab
  // is a VIEW state, persisted beside the trip-log grid/table choice.
  var STATS_TAB_KEY = 'td_stats_tab';

  function _getStatsTab() {
    try {
      var v = window.localStorage && window.localStorage.getItem(STATS_TAB_KEY);
      return (v === 'records' || v === 'log') ? v : 'overview';
    } catch (_) { return 'overview'; }
  }

  function _setStatsTab(tab) {
    try { if (window.localStorage) window.localStorage.setItem(STATS_TAB_KEY, tab); } catch (_) {}
  }

  // ── Interactive delight helpers (count-up, ring fill, month highlight) ──

  /** 0-11 month index for a trip doc (or -1 when undatable). */
  function _tripMonthIndex(trip) {
    if (!trip) return -1;
    var d = trip.date || trip.timestamp || trip.startTs || trip.completedAt;
    if (!d) return -1;
    try {
      var m = new Date(d).getMonth();
      return isNaN(m) ? -1 : m;
    } catch (_) { return -1; }
  }

  /** Count-up every [data-count-up] number (keeps its suffix, e.g. "km"). */
  function _runCountUps(slotEl) {
    var els = slotEl.querySelectorAll('[data-count-up]');
    if (!els.length) return;
    var reduced = false;
    try { reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) {}
    for (var i = 0; i < els.length; i++) {
      (function (el, delay) {
        var target = parseFloat(el.getAttribute('data-count-up'));
        if (isNaN(target)) return;
        var text = el.textContent || '';
        var m = /^([\d.,]+)(\s*)(.*)$/.exec(text);
        var ws = m ? m[2] : '';
        var rest = m ? m[3] : '';
        var decimals = (String(target).split('.')[1] || '').length;
        var paint = function (val) {
          el.textContent = (decimals ? val.toFixed(decimals) : Math.round(val)) + ws + rest;
        };
        if (reduced) { paint(target); return; }
        var start = null;
        function frame(ts) {
          if (start === null) start = ts;
          var p = Math.min(1, (ts - start) / 650);
          var eased = 1 - Math.pow(1 - p, 3);
          paint(target * eased);
          if (p < 1) requestAnimationFrame(frame);
          else paint(target);
        }
        setTimeout(function () { requestAnimationFrame(frame); }, delay);
      })(els[i], 80 + i * 55);
    }
  }

  /** Fill the hero level ring from empty on mount (transition does the work). */
  function _animateRing(slotEl) {
    var circle = slotEl.querySelector('.stats-hero-ring circle[data-dashoff]');
    if (!circle) return;
    var target = parseFloat(circle.getAttribute('data-dashoff'));
    var circ = parseFloat(circle.getAttribute('data-circ'));
    if (isNaN(target) || isNaN(circ)) return;
    circle.style.transition = 'none';
    circle.style.strokeDashoffset = String(circ);
    void circle.getBoundingClientRect(); // force reflow so the transition restarts
    circle.style.transition = '';
    circle.style.strokeDashoffset = String(target);
  }

  /** Clear the month cross-highlight (charts + trip cards/rows + chip). */
  function _clearMonthHighlight(slotEl) {
    var els = slotEl.querySelectorAll('.sp-chart-dp.is-active, .sp-chart-bar.is-active');
    for (var i = 0; i < els.length; i++) els[i].classList.remove('is-active');
    var tripEls = slotEl.querySelectorAll('.stats-trip--hl');
    for (var j = 0; j < tripEls.length; j++) tripEls[j].classList.remove('stats-trip--hl');
    var chip = slotEl.querySelector('#stats-month-chip');
    if (chip) { chip.hidden = true; chip.innerHTML = ''; }
    slotEl.__statsActiveMonth = null;
  }

  /** Highlight one month across every monthly chart + the matching trips. */
  function _setMonthHighlight(slotEl, idx) {
    if (typeof idx !== 'number' || isNaN(idx)) return;
    var monthLabel = '';
    var els = slotEl.querySelectorAll('.sp-chart-dp, .sp-chart-bar');
    for (var i = 0; i < els.length; i++) {
      var m = els[i].getAttribute('data-idx');
      if (m !== null && parseInt(m, 10) === idx) {
        els[i].classList.add('is-active');
        if (!monthLabel) monthLabel = els[i].getAttribute('data-month') || '';
      } else {
        els[i].classList.remove('is-active');
      }
    }
    var count = 0;
    var tripEls = slotEl.querySelectorAll('[data-trip-month]');
    for (var j = 0; j < tripEls.length; j++) {
      if (parseInt(tripEls[j].getAttribute('data-trip-month'), 10) === idx) {
        tripEls[j].classList.add('stats-trip--hl');
        count++;
      } else {
        tripEls[j].classList.remove('stats-trip--hl');
      }
    }
    slotEl.__statsActiveMonth = idx;
    var chip = slotEl.querySelector('#stats-month-chip');
    if (chip) {
      chip.innerHTML = '';
      if (monthLabel && count > 0) {
        var txt = document.createElement('span');
        txt.className = 'stats-month-chip-txt';
        txt.textContent = _t('panel.stats.tripsInMonth', '{n} trips · {month}')
          .replace(/\{n\}/g, String(count)).replace(/\{month\}/g, monthLabel);
        var clr = document.createElement('button');
        clr.type = 'button';
        clr.className = 'stats-month-chip-clear';
        clr.setAttribute('aria-label', _t('panel.stats.clearHighlight', 'Clear month highlight'));
        clr.textContent = '\u2715';
        clr.addEventListener('click', function () { _clearMonthHighlight(slotEl); });
        chip.appendChild(txt);
        chip.appendChild(clr);
        chip.hidden = false;
      } else {
        chip.hidden = true;
      }
    }
  }

  // ── Level-up celebration (reuses the .td-ach-overlay dialog CSS) ──
  var CELEBRATED_KEY = 'stats_celebrated_levels';

  function _readCelebrated() {
    try {
      var raw = window.localStorage.getItem(CELEBRATED_KEY);
      if (!raw) return [];
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) { return []; }
  }

  function _markCelebrated(level) {
    try {
      var arr = _readCelebrated();
      if (arr.indexOf(level) === -1) arr.push(level);
      window.localStorage.setItem(CELEBRATED_KEY, JSON.stringify(arr));
    } catch (_) {}
  }

  /** Pop the level-up trophy overlay once per tier ever reached. */
  function _maybeCelebrateLevel(slotEl, stats) {
    if (!stats || !stats.levelProgress || !stats.tripsCount) return;
    var level = stats.levelProgress.level;
    if (!level) return;
    var celebrated = _readCelebrated();
    if (celebrated.indexOf(level) !== -1) return;
    _markCelebrated(level);
    var ring = slotEl.querySelector('.stats-hero-ring');
    if (ring) ring.classList.add('pulse');
    var overlay = document.createElement('div');
    overlay.className = 'td-ach-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', _t('panel.stats.levelUp', 'Level up!'));
    overlay.innerHTML = '<div class="td-ach-overlay-backdrop"></div>'
      + '<div class="td-ach-overlay-card">'
      +   '<div class="td-ach-overlay-sparkles" aria-hidden="true">\u{1F3C6} \u2728</div>'
      +   '<div class="td-ach-overlay-tier-badge">' + _esc(_levelName(level)) + '</div>'
      +   '<div class="td-ach-overlay-title">' + _t('panel.stats.levelUp', 'Level up!') + '</div>'
      +   '<div class="td-ach-overlay-sub">' + _t('panel.stats.levelUpSub', 'You reached the {level} tier — keep exploring!').replace(/\{level\}/g, _esc(_levelName(level))) + '</div>'
      +   '<div class="td-ach-overlay-actions">'
      +     '<button type="button" class="td-ach-btn-primary" id="stats-celebrate-close">' + _t('panel.stats.celebrateNice', 'Nice!') + '</button>'
      +   '</div>'
      + '</div>';
    document.body.appendChild(overlay);
    var prevFocus = document.activeElement;
    var autoTimer = 0;
    function dismiss() {
      if (!overlay.parentNode) return;
      window.clearTimeout(autoTimer);
      document.removeEventListener('keydown', escFn);
      overlay.classList.add('fade-out');
      var removed = false;
      function removeNow() {
        if (removed || !overlay.parentNode) return;
        removed = true;
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        if (prevFocus && prevFocus.focus && typeof prevFocus.focus === 'function') prevFocus.focus();
      }
      overlay.addEventListener('transitionend', removeNow, { once: true });
      setTimeout(removeNow, 350); // fallback if transitionend never fires
    }
    function escFn(e) {
      if (e.key === 'Escape') dismiss();
    }
    document.addEventListener('keydown', escFn);
    var closeBtn = overlay.querySelector('#stats-celebrate-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', dismiss);
      try { closeBtn.focus(); } catch (_) {}
    }
    var backdrop = overlay.querySelector('.td-ach-overlay-backdrop');
    if (backdrop) backdrop.addEventListener('click', dismiss);
    autoTimer = setTimeout(dismiss, 5000);
  }

  // Level tiers (trips-based, mirrors UserStatsRepository thresholds).
  var LEVEL_TIERS = [
    { name: 'Scout',       min: 0,  max: 4 },
    { name: 'Pathfinder',  min: 5,  max: 14 },
    { name: 'Pioneer',     min: 15, max: 24 },
    { name: 'Trailblazer', min: 25, max: 49 },
    { name: 'Legend',      min: 50, max: Infinity }
  ];

  /** "Jan 2024" from an ISO/date-ish string (for the hero "active since"). */
  function _fmtMonthYear(iso) {
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString(_statsLocale(), { month: 'short', year: 'numeric' });
    } catch (_) { return ''; }
  }

  /** {level, nextLevel, pct, tripsInto, tripsForLevel} for the hero ring. */
  function _computeLevelProgress(tripsCount) {
    var trips = Math.max(0, Math.round(tripsCount || 0));
    var idx = 0;
    for (var i = 0; i < LEVEL_TIERS.length; i++) {
      if (trips >= LEVEL_TIERS[i].min) idx = i;
    }
    var cur = LEVEL_TIERS[idx];
    if (cur.max === Infinity) {
      return { level: cur.name, nextLevel: null, pct: 100, tripsInto: trips, tripsForLevel: trips };
    }
    var next = LEVEL_TIERS[idx + 1];
    var span = next.max - cur.min + 1;
    var into = Math.min(trips, next.max) - cur.min;
    var pct = Math.round((into / span) * 100);
    return { level: cur.name, nextLevel: next.name, pct: pct, tripsInto: into, tripsForLevel: span };
  }

  function _readStats() {
    var tripsCount = 0, totalDistance = 0, totalElevation = 0, longestTrip = 0, avgBaseWeight = 0;
    var activeSince = null, level = null;
    var monthlyDist = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var monthlyElev = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var hasData = false;
    var trips = [];

    // ── Extended lifetime metrics (2026-08 redo) ──
    var monthlyTrips = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var yearlyMap = {};   // year -> { year, trips, km, elev }
    var tripsArr = [];    // normalized trip docs (for weight trend + longest)
    var totalDays = 0, totalNights = 0;

    if (typeof window !== 'undefined' && window.UserStatsRepository) {
      try {
        var data = window.UserStatsRepository.get();
        if (data && typeof data === 'object') {
          tripsCount = data.tripsCount || 0;
          totalDistance = data.totalDistance || data.totalKm || 0;
          totalElevation = data.totalElevation || 0;
          longestTrip = data.longestTrip || data.longestTripKm || 0;
          if (data.avgBaseWeight) avgBaseWeight = data.avgBaseWeight;
          if (data.level) level = data.level;
          if (data.activeSince) activeSince = data.activeSince;
          if (tripsCount > 0) hasData = true;
        }
      } catch (_) {}
    }

    var logs = null;
    if (typeof window !== 'undefined') {
      try {
        if (window.TripLogsRepository && typeof window.TripLogsRepository.getAll === 'function') {
          logs = window.TripLogsRepository.getAll();
        }
      } catch (_) {}
      if (!Array.isArray(logs) || !logs.length) {
        var keys = ['trip_dialed_pastLogs_cache', 'mission_history_logs', 'td_trips', 'td_trip_logs', 'td_past_trips'];
        for (var ki = 0; ki < keys.length; ki++) {
          try {
            var raw = window.localStorage && window.localStorage.getItem(keys[ki]);
            if (raw) {
              var parsed = JSON.parse(raw);
              if (Array.isArray(parsed) && parsed.length > 0) { logs = parsed; break; }
            }
          } catch (_) {}
        }
      }
    }

    if (Array.isArray(logs) && logs.length > 0) {
      hasData = true;
      trips = logs;
      if (!tripsCount) tripsCount = logs.length;
      var calcKm = 0, calcElev = 0, totalBw = 0, bwCount = 0;
      for (var i = 0; i < logs.length; i++) {
        var lg = logs[i];
        var km = _spTripKm(lg, 0);
        var elev = (typeof lg.elevationGain === 'number') ? lg.elevationGain : (typeof lg.elev === 'number' ? lg.elev : (typeof lg.elevation === 'number' ? lg.elevation : 0));
        var days = (typeof lg.durationDays === 'number') ? lg.durationDays
          : (typeof lg.days === 'number' ? lg.days
          : ((lg.overnight || lg.isOvernight) ? 2 : 1));
        var weight = _spBaseWeightKg(lg);
        var d = _spTs(lg.date || lg.timestamp || lg.startTs || lg.completedAt);
        calcKm += km;
        calcElev += elev;
        if (weight > 0) { totalBw += weight; bwCount++; }
        totalDays += Math.max(1, days);
        totalNights += Math.max(0, days - 1);
        if (km > longestTrip) longestTrip = km;
        tripsArr.push({
          km: km, elev: elev, days: days, weight: weight, ts: d,
          // Recorded time (journal) or the archived window — null when the trip
          // carries neither, so no record is claimed on a guess.
          mins: _spTripMinutes(lg),
          activity: String(lg.activity || lg.type || '').trim().toLowerCase(),
          name: lg.name || lg.title || lg.locationName || '', loc: lg.location || lg.region || lg.area || lg.locationName || '',
          dateLabel: d ? _formatTripDate(d) : ''
        });
        if (d) {
          try {
            var mIdx = new Date(d).getMonth();
            if (!isNaN(mIdx)) {
              monthlyDist[mIdx] += Math.round(km);
              monthlyElev[mIdx] += Math.round(elev);
              monthlyTrips[mIdx] += 1;
              var yr = new Date(d).getFullYear();
              if (!yearlyMap[yr]) yearlyMap[yr] = { year: yr, trips: 0, km: 0, elev: 0 };
              yearlyMap[yr].trips += 1;
              yearlyMap[yr].km += Math.round(km);
              yearlyMap[yr].elev += Math.round(elev);
              var dIso = new Date(d).toISOString();
              if (!activeSince || dIso < activeSince) activeSince = dIso;
            }
          } catch (_) {}
        }
      }
      if (!totalDistance) totalDistance = Math.round(calcKm);
      if (!totalElevation) totalElevation = Math.round(calcElev);
      if (!avgBaseWeight && bwCount > 0) avgBaseWeight = Math.round((totalBw / bwCount) * 10) / 10;
    }

    if (!level) level = _computeLevelProgress(tripsCount).level;

    // ── Chronological weight series (per trip, oldest → newest) ──
    tripsArr.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    var weightSeries = [];
    for (var ws = 0; ws < tripsArr.length; ws++) {
      if (tripsArr[ws].weight > 0) {
        weightSeries.push({ w: tripsArr[ws].weight, label: 'T' + (ws + 1) });
      }
    }

    // ── Top 5 longest trips by distance ──
    var byKm = tripsArr.slice().sort(function (a, b) { return (b.km || 0) - (a.km || 0); });
    var longestTrips = byKm.slice(0, 5).map(function (t, idx) {
      return {
        name: _spTripName(t, idx),
        // A coordinate pair is where the trip was, not what to call it — and
        // when it already names the record it is noise on the next line.
        loc: _spLooksLikeCoords(t.loc) ? '' : String(t.loc || ''),
        km: Math.round((t.km || 0) * 10) / 10,
        dateLabel: t.dateLabel
      };
    });

    // ── Yearly totals (newest year first) ──
    var yearlyTotals = Object.keys(yearlyMap).sort(function (a, b) { return b - a; })
      .map(function (k) { return yearlyMap[k]; });

    // ── Personal records (Records tab): each best, with the trip that set it.
    // Only real readings are kept — a record of 0 km is not a record.
    var records = { longest: null, climb: null, pack: null, days: null, pace: null, year: null };
    for (var ri = 0; ri < tripsArr.length; ri++) {
      var rt = tripsArr[ri];
      var rtName = _spTripName(rt, ri);
      if (rt.km > 0 && (!records.longest || rt.km > records.longest.value)) records.longest = { value: rt.km, name: rtName };
      if (rt.elev > 0 && (!records.climb || rt.elev > records.climb.value)) records.climb = { value: rt.elev, name: rtName };
      if (rt.weight > 0 && (!records.pack || rt.weight > records.pack.value)) records.pack = { value: rt.weight, name: rtName };
      // A length only counts when the number is a reading, not a 1-day default.
      if (rt.days > 0 && (!records.days || rt.days > records.days.value)) records.days = { value: rt.days, name: rtName };
      // Pace needs a recorded time AND a distance worth dividing: 1 km is the
      // floor, below that a rounding error decides the "record".
      if (rt.mins > 0 && rt.km >= 1) {
        var rtPace = rt.mins / rt.km;
        if (!records.pace || rtPace < records.pace.value) records.pace = { value: rtPace, name: rtName, km: rt.km };
      }
    }
    for (var yi = 0; yi < yearlyTotals.length; yi++) {
      if (!records.year || yearlyTotals[yi].km > records.year.value) {
        records.year = { value: yearlyTotals[yi].km, year: yearlyTotals[yi].year, trips: yearlyTotals[yi].trips };
      }
    }

    // ── Top results: the fastest trip over each standard distance ──────
    //
    // Like a running watch's PR list (5K, 10K…), but only where the data can
    // answer honestly: a milestone is listed when a trip COVERED it (within
    // 3%), and the time shown is that whole trip's recorded time — the row
    // names the trip's real distance too. There is no per-kilometre split data,
    // so a faster 12 km hike is never scaled down into an invented 5K time.
    var TOP_MILESTONES = [1, 5, 10, 21.0975];
    var topResults = [];
    for (var mi = 0; mi < TOP_MILESTONES.length; mi++) {
      var targetKm = TOP_MILESTONES[mi];
      var bestAt = null;
      for (var ti2 = 0; ti2 < tripsArr.length; ti2++) {
        var tt = tripsArr[ti2];
        if (!(tt.mins > 0) || !(tt.km > 0)) continue;
        if (Math.abs(tt.km - targetKm) > targetKm * 0.03) continue;
        if (!bestAt || tt.mins < bestAt.mins) {
          bestAt = { mins: tt.mins, km: tt.km, name: _spTripName(tt, ti2), dateLabel: tt.dateLabel };
        }
      }
      if (bestAt) topResults.push(bestAt);
    }

    // Derived "highlights"
    var finalKm = Math.round(totalDistance);
    var finalElev = Math.round(totalElevation);
    var avgKmPerTrip = tripsCount > 0 ? Math.round(finalKm / tripsCount) : 0;
    var avgElevPerTrip = tripsCount > 0 ? Math.round(finalElev / tripsCount) : 0;
    var bestMonthIdx = 0;
    for (var bm = 1; bm < 12; bm++) {
      if (monthlyDist[bm] > monthlyDist[bestMonthIdx]) bestMonthIdx = bm;
    }

    return {
      tripsCount: tripsCount,
      totalDistance: finalKm,
      totalElevation: finalElev,
      longestTrip: Math.round(longestTrip),
      avgBaseWeight: avgBaseWeight,
      activeSince: activeSince,
      level: level,
      monthlyDistance: monthlyDist,
      monthlyElevation: monthlyElev,
      hasData: hasData,
      trips: trips,
      monthlyTrips: monthlyTrips,
      yearlyTotals: yearlyTotals,
      longestTrips: longestTrips,
      records: records,
      topResults: topResults,
      weightSeries: weightSeries,
      totalDays: totalDays,
      totalNights: totalNights,
      levelProgress: _computeLevelProgress(tripsCount),
      avgKmPerTrip: avgKmPerTrip,
      avgElevPerTrip: avgElevPerTrip,
      bestMonth: _monthName(bestMonthIdx),
      bestMonthKm: monthlyDist[bestMonthIdx]
    };
  }

  /** True when at least one bucket of a monthly series carries a reading. */
  function _seriesHasData(series) {
    if (!series || !series.length) return false;
    for (var i = 0; i < series.length; i++) if (Number(series[i]) > 0) return true;
    return false;
  }

  /** A chart with no reading is a one-line note, not a 140px empty plot. */
  function _chartEmptyHtml() {
    return '<div class="sp-chart-empty">' + _t('panel.stats.noSeries', 'No data yet') + '</div>';
  }

  function _renderDistanceSvgChart(monthlyData) {
    var data = (monthlyData && monthlyData.length) ? monthlyData : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var maxVal = Math.max.apply(null, data) || 1;
    var width = 340, height = 80, padLeft = 28, padBottom = 16;
    var chartW = width - padLeft - 8, chartH = height - padBottom - 6;
    var months = _monthLabels();
    var points = [];
    for (var i = 0; i < data.length; i++) {
      var x = padLeft + (i / (data.length - 1)) * chartW;
      var y = (height - padBottom) - (data[i] / maxVal) * chartH;
      points.push({ x: x, y: y, val: data[i], label: months[i] || ('M' + (i + 1)) });
    }
    var pathD = 'M ' + points[0].x + ' ' + points[0].y;
    for (var j = 1; j < points.length; j++) {
      var cx = (points[j - 1].x + points[j].x) / 2;
      pathD += ' C ' + cx + ' ' + points[j - 1].y + ', ' + cx + ' ' + points[j].y + ', ' + points[j].x + ' ' + points[j].y;
    }
    var areaD = pathD + ' L ' + points[points.length - 1].x + ' ' + (height - padBottom) + ' L ' + points[0].x + ' ' + (height - padBottom) + ' Z';
    var uid = '_d' + Math.random().toString(36).slice(2, 6);
    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs><linearGradient id="g' + uid + '" x1="0" y1="0" x2="0" y2="1">'
      +   '<stop offset="0%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.28"/>'
      +   '<stop offset="100%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.0"/>'
      + '</linearGradient></defs>'
      + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + width + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>'
      + '<path d="' + areaD + '" fill="url(#g' + uid + ')"/>'
      + '<path d="' + pathD + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    for (var k = 0; k < points.length; k++) {
      var pt = points[k];
      svg += '<circle class="sp-chart-dp pp-pointer" data-idx="' + k + '" data-month="' + pt.label + '" data-value="' + pt.val + '" cx="' + pt.x + '" cy="' + pt.y + '" r="3" fill="var(--accent,#06b6d4)" stroke="var(--card,#111a2e)" stroke-width="1.5" />'
        + '<text x="' + pt.x + '" y="' + (height - 2) + '" font-size="8" fill="var(--text-tertiary,#64748b)" text-anchor="middle" font-family="Inter,sans-serif" font-weight="500">' + pt.label + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  function _renderElevationSvgBars(monthlyElev) {
    var data = (monthlyElev && monthlyElev.length) ? monthlyElev : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var maxVal = Math.max.apply(null, data) || 1;
    var width = 340, height = 80, padLeft = 16, padBottom = 16;
    var months = _monthLabels();
    var chartW = width - padLeft - 8, chartH = height - padBottom - 6;
    var barW = Math.max(10, (chartW / data.length) - 5);
    var uid = '_e' + Math.random().toString(36).slice(2, 6);
    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs><linearGradient id="g' + uid + '" x1="0" y1="0" x2="0" y2="1">'
      +   '<stop offset="0%" stop-color="var(--warning,#f59e0b)" stop-opacity="0.85"/>'
      +   '<stop offset="100%" stop-color="var(--warning,#d97706)" stop-opacity="0.25"/>'
      + '</linearGradient></defs>'
      + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + width + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>';
    for (var i = 0; i < data.length; i++) {
      var x = padLeft + i * (barW + 5);
      var barH = (data[i] / maxVal) * chartH;
      var y = (height - padBottom) - barH;
      svg += '<rect class="sp-chart-bar pp-pointer" data-idx="' + i + '" data-month="' + months[i] + '" data-value="' + data[i] + '" x="' + x + '" y="' + y + '" width="' + barW + '" height="' + Math.max(2, barH) + '" rx="3" fill="url(#g' + uid + ')" />'
        + '<text x="' + (x + barW / 2) + '" y="' + (height - 2) + '" font-size="8" fill="var(--text-tertiary,#64748b)" font-weight="500" text-anchor="middle" font-family="Inter,sans-serif">' + months[i] + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  /** Trips per month — purple bars (same geometry as elevation bars). */
  function _renderTripsSvgBars(monthlyTrips) {
    var data = (monthlyTrips && monthlyTrips.length) ? monthlyTrips : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var maxVal = Math.max.apply(null, data) || 1;
    var width = 340, height = 80, padLeft = 16, padBottom = 16;
    var months = _monthLabels();
    var chartW = width - padLeft - 8, chartH = height - padBottom - 6;
    var barW = Math.max(10, (chartW / data.length) - 5);
    var uid = '_t' + Math.random().toString(36).slice(2, 6);
    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs><linearGradient id="g' + uid + '" x1="0" y1="0" x2="0" y2="1">'
      +   '<stop offset="0%" stop-color="var(--accent-purple,#a78bfa)" stop-opacity="0.9"/>'
      +   '<stop offset="100%" stop-color="var(--accent-purple,#a78bfa)" stop-opacity="0.3"/>'
      + '</linearGradient></defs>'
      + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + width + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>';
    for (var i = 0; i < data.length; i++) {
      var x = padLeft + i * (barW + 5);
      var barH = (data[i] / maxVal) * chartH;
      var y = (height - padBottom) - barH;
      svg += '<rect class="sp-chart-bar pp-pointer" data-idx="' + i + '" data-month="' + months[i] + '" data-value="' + data[i] + '" data-unit="trips" x="' + x + '" y="' + y + '" width="' + barW + '" height="' + Math.max(2, barH) + '" rx="3" fill="url(#g' + uid + ')" />'
        + '<text x="' + (x + barW / 2) + '" y="' + (height - 2) + '" font-size="8" fill="var(--text-tertiary,#64748b)" font-weight="500" text-anchor="middle" font-family="Inter,sans-serif">' + months[i] + '</text>';
    }
    svg += '</svg>';
    return svg;
  }

  /** Base pack weight over time — chronological line (lightweight progress). */
  function _renderWeightSvgLine(weightSeries) {
    var data = (weightSeries && weightSeries.length) ? weightSeries : [];
    var maxVal = 1;
    for (var mv = 0; mv < data.length; mv++) { if (data[mv].w > maxVal) maxVal = data[mv].w; }
    var width = 340, height = 80, padLeft = 16, padBottom = 16;
    var months = _monthLabels();
    var chartW = width - padLeft - 8, chartH = height - padBottom - 6;
    var uid = '_w' + Math.random().toString(36).slice(2, 6);
    if (data.length === 0) {
      // Nothing to draw — a flat baseline reads better than an empty box.
      return '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
        + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + width + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>'
        + '<text x="' + (width / 2) + '" y="' + (height / 2 + 3) + '" font-size="10" fill="var(--text-tertiary,#64748b)" text-anchor="middle" font-family="Inter,sans-serif">' + _t('panel.stats.noWeightData', 'No base weight logged') + '</text>'
        + '</svg>';
    }
    var points = [];
    for (var i = 0; i < data.length; i++) {
      var x = padLeft + (data.length === 1 ? chartW / 2 : (i / (data.length - 1)) * chartW);
      var y = (height - padBottom) - (data[i].w / maxVal) * chartH;
      points.push({ x: x, y: y, val: data[i].w, label: data[i].label || ('T' + (i + 1)) });
    }
    var pathD = 'M ' + points[0].x + ' ' + points[0].y;
    for (var j = 1; j < points.length; j++) {
      var cx = (points[j - 1].x + points[j].x) / 2;
      pathD += ' C ' + cx + ' ' + points[j - 1].y + ', ' + cx + ' ' + points[j].y + ', ' + points[j].x + ' ' + points[j].y;
    }
    var areaD = pathD + ' L ' + points[points.length - 1].x + ' ' + (height - padBottom) + ' L ' + points[0].x + ' ' + (height - padBottom) + ' Z';
    var svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" style="width:100%;height:auto;overflow:visible;">'
      + '<defs><linearGradient id="g' + uid + '" x1="0" y1="0" x2="0" y2="1">'
      +   '<stop offset="0%" stop-color="var(--success,#10b981)" stop-opacity="0.26"/>'
      +   '<stop offset="100%" stop-color="var(--success,#10b981)" stop-opacity="0.0"/>'
      + '</linearGradient></defs>'
      + '<line x1="' + padLeft + '" y1="' + (height - padBottom) + '" x2="' + width + '" y2="' + (height - padBottom) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>'
      + '<path d="' + areaD + '" fill="url(#g' + uid + ')"/>'
      + '<path d="' + pathD + '" fill="none" stroke="var(--success,#10b981)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    for (var k = 0; k < points.length; k++) {
      var pt = points[k];
      svg += '<circle class="sp-chart-dp pp-pointer" data-month="' + pt.label + '" data-value="' + pt.val + '" data-unit="kg" cx="' + pt.x + '" cy="' + pt.y + '" r="3" fill="var(--success,#10b981)" stroke="var(--card,#111a2e)" stroke-width="1.5" />';
    }
    svg += '</svg>';
    return svg;
  }

  /** Level progress ring for the hero (72×72 viewBox, gradient arc). */
  function _renderLevelRing(progress) {
    var pct = (progress && typeof progress.pct === 'number') ? Math.max(0, Math.min(100, progress.pct)) : 0;
    var r = 30, c = 2 * Math.PI * r;
    var off = c - (pct / 100) * c;
    var uid = '_r' + Math.random().toString(36).slice(2, 6);
    var tripsInfo = (progress && progress.nextLevel)
      ? (progress.tripsInto + '/' + progress.tripsForLevel)
      : '';
    return '<div class="stats-hero-ring" role="img" aria-label="' + _t('panel.stats.levelProgress', 'Level progress') + ' ' + pct + '%">'
      + '<svg viewBox="0 0 72 72" style="width:100%;height:100%;transform:rotate(-90deg);display:block;">'
      +   '<defs><linearGradient id="' + uid + '" x1="0" y1="0" x2="1" y2="1">'
      +     '<stop offset="0%" stop-color="var(--accent,#06b6d4)"/>'
      +     '<stop offset="100%" stop-color="var(--accent-purple,#a78bfa)"/>'
      +   '</linearGradient></defs>'
      +   '<circle cx="36" cy="36" r="' + r + '" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="6"/>'
      +   '<circle data-circ="' + c + '" data-dashoff="' + off + '" cx="36" cy="36" r="' + r + '" fill="none" stroke="url(#' + uid + ')" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + c + '" stroke-dashoffset="' + off + '" style="transition:stroke-dashoffset 1s ease-out;"/>'
      + '</svg>'
      + '<div class="stats-hero-ring-val"><b data-count-up="' + pct + '">' + pct + '%</b>' + (tripsInfo ? '<span>' + tripsInfo + '</span>' : '<span>\u{1F3C6}</span>') + '</div>'
      + '</div>';
  }

  /** Tiny condensed sparkline (12-month distance silhouette). */
  function _renderSparkline(data) {
    var vals = (data && data.length) ? data : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var max = Math.max.apply(null, vals) || 1;
    var w = 120, h = 30, pad = 2;
    var pts = [];
    for (var i = 0; i < vals.length; i++) {
      var x = pad + (i / (vals.length - 1)) * (w - pad * 2);
      var y = (h - pad) - (vals[i] / max) * (h - pad * 2);
      pts.push(x + ',' + y);
    }
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" style="width:100%;height:32px;display:block;" role="img" aria-label="' + _t('panel.stats.chartDistance', 'Distance trend') + '">'
      + '<polyline points="' + pts.join(' ') + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>'
      + '</svg>';
  }

  function _buildYearlyHtml(yearlyTotals) {
    var yearly = (yearlyTotals && yearlyTotals.length) ? yearlyTotals : [];
    if (yearly.length === 0) return '';
    var maxYrKm = 1;
    for (var i = 0; i < yearly.length; i++) { if (yearly[i].km > maxYrKm) maxYrKm = yearly[i].km; }
    var html = '';
    for (var y = 0; y < yearly.length; y++) {
      var row = yearly[y];
      var ybar = Math.max(3, Math.round((row.km / maxYrKm) * 100));
      html += '<div class="stats-year-row">'
        + '<span class="stats-year-lbl">' + row.year + '</span>'
        + '<span class="stats-year-bar"><i style="width:' + ybar + '%;"></i></span>'
        + '<span class="stats-year-val">' + _spTripsLabel(row.trips) + '</span>'
        + '<span class="stats-year-val stats-year-val-cyan">' + _spDist(row.km) + '</span>'
        + '<span class="stats-year-val stats-year-val-amber">' + (row.elev > 1000 ? (row.elev / 1000).toFixed(1) + 'k' : row.elev) + ' m</span>'
        + '</div>';
    }
    return html;
  }

  function _buildLongestHtml(longestTrips) {
    var longest = (longestTrips && longestTrips.length) ? longestTrips : [];
    if (longest.length === 0) return '';
    var medals = ['\u{1F947}', '\u{1F948}', '\u{1F949}'];
    var html = '';
    for (var i = 0; i < longest.length; i++) {
      var lt = longest[i];
      var metaBits = [];
      if (lt.loc) metaBits.push(_esc(lt.loc));
      if (lt.dateLabel) metaBits.push(_esc(lt.dateLabel));
      html += '<div class="stats-longest-row">'
        + '<span class="stats-longest-rank" aria-hidden="true">' + (medals[i] || ('#' + (i + 1))) + '</span>'
        + '<div class="stats-longest-body">'
        +   '<div class="stats-longest-name">' + _esc(lt.name || _t('panel.stats.untitled', 'Untitled')) + '</div>'
        +   (metaBits.length ? '<div class="stats-longest-meta">' + metaBits.join(' · ') + '</div>' : '')
        + '</div>'
        + '<span class="stats-longest-km">' + _spDist(lt.km) + '</span>'
        + '</div>';
    }
    return html;
  }

  /** Records tab: the numbers worth remembering, each tied to the trip that
   *  set it. A card carries value + label + the trip (or year) behind it, so
   *  a record is a reading with context, not a trophy with no owner. */
  function _buildRecordsHtml(records, stats) {
    if (!records) return '';
    var cards = [];
    function card(icon, value, label, name) {
      if (!value) return;
      cards.push('<div class="stats-record-card">'
        + '<span class="stats-record-ico" aria-hidden="true">' + icon + '</span>'
        + '<div class="stats-record-value">' + value + '</div>'
        + '<div class="stats-record-label">' + label + '</div>'
        + (name ? '<div class="stats-record-name">' + _esc(name) + '</div>' : '')
        + '</div>');
    }
    card('\u{1F4CF}', records.longest ? _spDist(records.longest.value) : '',
      _t('panel.stats.recLongest', 'Longest trip'), records.longest && records.longest.name);
    card('\u26F0\uFE0F', records.climb ? Math.round(records.climb.value) + ' m' : '',
      _t('panel.stats.recClimb', 'Biggest climb'), records.climb && records.climb.name);
    card('\u{1F392}', records.pack ? records.pack.value.toFixed(1) + ' kg' : '',
      _t('panel.stats.recPack', 'Heaviest pack'), records.pack && records.pack.name);
    // A 2-hour outing is "2 h", not "0.1 días" (user report 2026-11-27).
    card('\u{1F5D3}\uFE0F', records.days ? _spLengthLabel(records.days.value) : '',
      _t('panel.stats.recDays', 'Longest trip length'), records.days && records.days.name);
    card('\u26A1', records.pace ? _spClock(records.pace.value) + ' /km' : '',
      _t('panel.stats.recPace', 'Fastest pace'), records.pace && records.pace.name);
    card('\u2B50', records.year ? String(records.year.year) : '',
      _t('panel.stats.recYear', 'Biggest year'),
      records.year ? _spTripsLabel(records.year.trips) + ' · ' + _spDist(records.year.value) : '');
    card('\u{1F4C5}', stats && stats.bestMonthKm > 0 ? _esc(stats.bestMonth) : '',
      _t('panel.stats.bestMonth', 'Best month'), stats && stats.bestMonthKm > 0 ? stats.bestMonthKm + ' km' : '');
    if (!cards.length) return '';
    return '<div class="stats-records-head">' + _t('panel.stats.recordsTitle', 'Personal records') + '</div>'
      + '<div class="stats-records-grid">' + cards.join('') + '</div>';
  }

  /**
   * Top results: the fastest trip covering each standard distance.
   *
   * The list is the honest version of a watch's PR screen: a milestone only
   * appears when a trip actually covered it, and each row states the trip's own
   * distance beside its whole recorded time. With no recorded time (or no trip
   * near the distance) the section simply does not render — "if available",
   * never invented.
   */
  function _buildTopResultsHtml(topResults) {
    var list = (topResults && topResults.length) ? topResults : [];
    if (!list.length) return '';
    var rows = '';
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      var meta = [r.name, r.dateLabel].filter(Boolean).join(' · ');
      rows += '<li class="stats-topresults-row">'
        + '<span class="stats-topresults-medal" aria-hidden="true">' + _statsSvg('medal', '\u{1F3C5}') + '</span>'
        + '<span class="stats-topresults-body">'
        +   '<span class="stats-topresults-dist">' + _esc(_spDist(r.km)) + '</span>'
        +   (meta ? '<span class="stats-topresults-meta">' + _esc(meta) + '</span>' : '')
        + '</span>'
        + '<span class="stats-topresults-time">' + _esc(_spClock(r.mins)) + '</span>'
        + '</li>';
    }
    return '<div class="stats-topresults" role="group" aria-label="' + _esc(_t('panel.stats.topResults', 'Top results')) + '">'
      + '<div class="stats-topresults-head">'
      +   '<span class="stats-topresults-title">' + _statsSvg('trophy', '\u{1F3C6}') + ' ' + _esc(_t('panel.stats.topResults', 'Top results')) + '</span>'
      +   '<span class="stats-topresults-hint">' + _esc(_t('panel.stats.topResultsHint', 'Fastest trip at each distance')) + '</span>'
      + '</div>'
      + '<ul class="stats-topresults-list">' + rows + '</ul>'
      + '</div>';
  }

  function _formatTripDate(raw) {
    if (!raw) return '\u2014';
    try {
      var ts = 0;
      if (typeof raw === 'number') {
        ts = raw * (raw < 1e11 ? 1000 : 1);
      } else {
        var parsed = Number(raw);
        if (!isNaN(parsed) && parsed > 100000000) {
          ts = parsed * (parsed < 1e11 ? 1000 : 1);
        } else {
          ts = new Date(raw).getTime();
        }
      }
      if (!isNaN(ts) && ts > 0) {
        return new Date(ts).toLocaleDateString(_statsLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
      }
    } catch (_) {}
    return String(raw).slice(0, 10);
  }

  function _resolveTripName(t, idx) {
    var n = t.name || t.title || t.locationName || t.destination || '';
    if (!n || /^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(String(n).trim())) {
      var act = t.activity || t.type || '';
      var actName = act ? (act.charAt(0).toUpperCase() + act.slice(1)) : _t('panel.stats.adventure', 'Adventure');
      n = actName + ' #' + (idx + 1);
    }
    return n;
  }

  function _openTripDetailSubpanel(trip) {
    if (!trip || typeof window === 'undefined') return;
    var insp = window.globalRightInspector;
    if (insp && typeof insp.openSubPanel === 'function') {
      try {
        insp.openSubPanel('journal', {
          title: _t('panel.stats.tripDetails', 'Trip Details'),
          icon: '\u{1F4D3}',
          props: { mode: 'summary', readOnly: true, trip: trip }
        });
        return;
      } catch (_) {}
    }
    if (insp && typeof insp.mountPanel === 'function') {
      try {
        insp.mountPanel('journal', { mode: 'summary', readOnly: true, trip: trip });
        return;
      } catch (_) {}
    }
  }

  function _buildHtml(props) {
    _localeCache = null; // fresh locale per render (locale can change in Settings)
    var stats = _readStats();
    var level = stats.level || 'Trailblazer';
    var prog = stats.levelProgress || _computeLevelProgress(stats.tripsCount);
    var toNext = (prog.nextLevel) ? (prog.tripsForLevel - prog.tripsInto) : 0;
    var hasData = !!stats.hasData;

    // ── Condensed view ──
    var html = '<div class="sheet-condensed stats-container">'
      + '<div class="panel-data-status stats-data-status" role="status" aria-live="polite">'
      + _esc(_t('panel.stats.localSummary', 'Local summary — totals may be pending sync'))
      + '</div>';

    html += '<div class="stats-condensed-hero panel-hero-tinted panel-hero-tint--purple">'
      + '<div class="stats-condensed-top">'
      +   '<span class="stats-condensed-icon" aria-hidden="true">' + _statsSvg('globe','🌍') + '</span>'
      +   '<div class="stats-condensed-title">' + _t('panel.stats.title', 'Lifetime Stats') + '</div>'
      // No level chip / progress track for an account with no trips: "Scout
      // Level · 15 trips to Pathfinder" beside "No trips yet" is placeholder
      // chrome, not a reading (user request: do not show placeholders).
      +   (hasData ? '<span class="stats-condensed-level">' + _esc(_levelName(prog.level)) + '</span>' : '')
      + '</div>'
      + (hasData
        ? '<div class="stats-condensed-sub">'
          + _t('panel.stats.levelLabel', '{level} Level').replace('{level}', _esc(_levelName(prog.level)))
          + (prog.nextLevel ? ' · ' + toNext + ' ' + _t('panel.stats.tripsTo', 'trips to') + ' ' + _esc(prog.nextLevel) : '')
          + '</div>'
          + '<div class="stats-cd-track" role="presentation"><span class="stats-cd-fill" style="width:' + prog.pct + '%;"></span></div>'
        : '')
      + '</div>';

    // Mini metrics (3-across) — only when they are real readings. A row of
    // 0 / 0 / 0.0 above the empty state read as data that had failed to load.
    if (hasData) {
      // Shared 3-up metric row (.panel-mini-stats) — the same primitive
      // Favourites, Discovery, Calendar and Celestial render, instead of a
      // panel-private copy of the same tile.
      html += '<div class="panel-mini-stats">'
        + '<div class="panel-mini-stat"><div class="v v--accent">' + stats.tripsCount + '</div><div class="l">' + _t('panel.stats.trips', 'Trips') + '</div></div>'
        + '<div class="panel-mini-stat"><div class="v">' + stats.totalDistance + '</div><div class="l">' + _t('panel.stats.km', 'Km') + '</div></div>'
        + '<div class="panel-mini-stat"><div class="v v--warning">' + stats.avgBaseWeight.toFixed(1) + '</div><div class="l">' + _t('panel.stats.baseWt', 'Base kg') + '</div></div>'
        + '</div>';
    }

    // Distance sparkline when there is real data
    if (stats.hasData) {
      html += '<div class="stats-condensed-spark">' + _renderSparkline(stats.monthlyDistance) + '</div>';
    }

    // Empty state
    if (!stats.hasData) {
      html += '<div class="stats-empty">'
        + '<div class="stats-empty-icon">\u{1F30D}</div>'
        + '<div class="stats-empty-title">' + _t('panel.stats.noTrips', 'No trips yet') + '</div>'
        + '<div class="stats-empty-desc">' + _t('panel.stats.noTripsDesc', 'Log your first trip to see lifetime stats.') + '</div>'
        + '</div>';
    }

    // CTA — canonical open-full button (shared builder, ⛶ icon). Hidden when
    // there is nothing to expand into.
    if (hasData) {
      html += S.buildOpenFullBtn('stats-panel-open-full', _t('panel.stats.openFull', 'Open Full Stats'));
    }
    html += '</div>'; // end condensed

    // ── Full-only view — only with data. With none, the condensed empty state
    // above is the whole panel; painting a second "No trips yet" under a hero
    // of zero pills was the duplication (user request).
    if (hasData) {
    html += '<div class="sheet-full-only"><div class="stats-manager">';

    // ── MAIN ──

    // ── Canonical tinted hero: level ring + title/sub + stat pills, with
    // the ⋯ overflow menu in the hero zone (matches other panels). The
    // stat pills live IN the hero (replacing the old separate mini-tiles
    // row) so the full panel opens with the same hero-banner grammar as
    // Celestial/Discovery/Favourites.
    html += '<div class="stats-hero-zone panel-hero-tint--purple">'
      + '<div class="stats-hero stats-hero-v2 panel-hero-tinted panel-hero-tint--purple">'
      +   '<div class="stats-hero-ring-wrap">'
      +     _renderLevelRing(prog)
      +   '</div>'
      +   '<div class="stats-hero-body">'
      +     '<h1 class="stats-title">' + _t('panel.stats.title', 'Lifetime Stats') + '</h1>'
      +     '<div class="stats-sub">' + _t('panel.stats.levelLabel', '{level} Level').replace('{level}', _esc(_levelName(prog.level))) + (stats.activeSince ? ' · ' + _t('panel.stats.activeSince', 'Active since') + ' ' + _esc(_fmtMonthYear(stats.activeSince)) : '') + '</div>'
      +     '<div class="stats-hero-pills">'
      +       '<button type="button" class="stats-hero-stat stats-hs-cyan" data-stat="trips">' + _statsSvg('globe','🌍') + ' <strong data-count-up="' + stats.tripsCount + '">' + stats.tripsCount + '</strong> ' + _t('panel.stats.pillTrips', 'Trips') + '</button>'
      +       '<button type="button" class="stats-hero-stat stats-hs-green" data-stat="distance">' + _statsSvg('ruler','📏') + ' <strong data-count-up="' + stats.totalDistance + '">' + stats.totalDistance + '</strong> ' + _t('panel.stats.pillKm', 'Km') + '</button>'
      +       '<button type="button" class="stats-hero-stat stats-hs-amber" data-stat="elevation">' + ((window.UL_ICONS || {}).svgMountain || '') + ' <strong data-count-up="' + (stats.totalElevation > 1000 ? (stats.totalElevation / 1000) : stats.totalElevation) + '">' + (stats.totalElevation > 1000 ? (stats.totalElevation / 1000).toFixed(1) + 'k' : stats.totalElevation) + '</strong> ' + _t('panel.stats.pillElev', 'Elev') + '</button>'
      +       '<button type="button" class="stats-hero-stat stats-hs-purple" data-stat="weight">' + _statsSvg('backpack','🎒') + ' <strong data-count-up="' + stats.avgBaseWeight.toFixed(1) + '">' + stats.avgBaseWeight.toFixed(1) + '</strong> ' + _t('panel.stats.pillBase', 'Base') + '</button>'
      +     '</div>'
      +     (prog.nextLevel
      ?       '<div class="stats-hero-next"><b>' + toNext + '</b> ' + _t('panel.stats.tripsTo', 'trips to') + ' ' + _esc(prog.nextLevel)
      +         '<span class="stats-hero-track"><span class="stats-hero-fill" style="width:' + prog.pct + '%;"></span></span></div>'
      :       '<div class="stats-hero-next stats-hero-next-max">' + _statsSvg('trophy','🏆') + ' ' + _t('panel.stats.maxLevel', 'Max level reached') + '</div>')
      +   '</div>'
      + '</div>'
      + '<div class="panel-overflow-wrap" id="stats-overflow-wrap">'
      +   '<button class="panel-btn panel-btn-ghost panel-btn-sm panel-overflow-btn" id="stats-overflow-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-label="' + _t('panel.stats.moreOptions', 'More options') + '">⋯</button>'
      +   '<div class="panel-overflow-popover" id="stats-overflow-popover" hidden>'
      +     '<div class="panel-overflow-section">'
      +       '<button class="panel-overflow-action" id="stats-refresh-btn" type="button">' + _statsSvg('refresh','🔄') + ' ' + _t('panel.stats.refresh', 'Refresh') + '</button>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '</div>';

    // ── Tabs: Overview · Records · Log ──────────────────────────────
    // `hidden` (not display:none classes) keeps the panels out of the a11y
    // tree while inactive; the active tab owns the roving tabindex.
    var statsTab = _getStatsTab();
    var tabDefs = [
      { id: 'overview', label: _t('panel.stats.tabOverview', 'Overview') },
      { id: 'records', label: _t('panel.stats.tabRecords', 'Records') },
      { id: 'log', label: _t('panel.stats.tabLog', 'Log') }
    ];
    html += '<div class="stats-tabs" role="tablist" aria-label="' + _t('panel.stats.sections', 'Stats sections') + '">';
    for (var ti = 0; ti < tabDefs.length; ti++) {
      var tabOn = (tabDefs[ti].id === statsTab);
      html += '<button type="button" class="stats-tab' + (tabOn ? ' active' : '') + '" role="tab"'
        + ' id="stats-tab-btn-' + tabDefs[ti].id + '" aria-selected="' + (tabOn ? 'true' : 'false') + '"'
        + ' aria-controls="stats-tab-' + tabDefs[ti].id + '" data-stats-tab="' + tabDefs[ti].id + '"'
        + ' tabindex="' + (tabOn ? '0' : '-1') + '">' + tabDefs[ti].label + '</button>';
    }
    html += '</div>';
    html += '<div class="stats-tab-panel" id="stats-tab-overview" role="tabpanel" aria-labelledby="stats-tab-btn-overview"'
      + (statsTab === 'overview' ? '' : ' hidden') + '>';

    // ── Highlights strip — useful derived stats (when there is data) ──
    if (stats.hasData && stats.tripsCount > 0) {
      html += '<div class="stats-summary-strip" aria-label="' + _t('panel.stats.highlights', 'Highlights') + '">'
        + '<div class="stats-summary-item stats-ss-cyan"><span class="stats-ss-ico" aria-hidden="true">' + _statsSvg('ruler','📏') + '</span><div class="stats-ss-body"><b data-count-up="' + stats.avgKmPerTrip + '">' + _spDist(stats.avgKmPerTrip) + '</b><span class="stats-ss-lbl">' + _t('panel.stats.avgPerTrip', 'Avg / trip') + '</span></div></div>'
        + '<div class="stats-summary-item stats-ss-green"><span class="stats-ss-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span><div class="stats-ss-body"><b data-count-up="' + stats.avgElevPerTrip + '">' + stats.avgElevPerTrip + ' m</b><span class="stats-ss-lbl">' + _t('panel.stats.avgElevPerTrip', 'Avg climb / trip') + '</span></div></div>'
        + '<div class="stats-summary-item stats-ss-amber"><span class="stats-ss-ico" aria-hidden="true">' + _statsSvg('medal','🏅') + '</span><div class="stats-ss-body"><b>' + (stats.bestMonthKm > 0 ? _esc(stats.bestMonth) : '\u2014') + '</b><span class="stats-ss-lbl">' + _t('panel.stats.bestMonth', 'Best month') + (stats.bestMonthKm > 0 ? ' \u00b7 ' + stats.bestMonthKm + ' km' : '') + '</span></div></div>'
        + '<div class="stats-summary-item stats-ss-purple"><span class="stats-ss-ico" aria-hidden="true">' + _statsSvg('boot','🥾') + '</span><div class="stats-ss-body">' + (stats.longestTrip ? '<b data-count-up="' + stats.longestTrip + '">' + stats.longestTrip + ' km</b>' : '<b>\u2014</b>') + '<span class="stats-ss-lbl">' + _t('panel.stats.longestTrip', 'Longest trip') + '</span></div></div>'
        + (stats.totalNights > 0 ? '<div class="stats-summary-item stats-ss-cyan"><span class="stats-ss-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCamp || '') + '</span><div class="stats-ss-body"><b data-count-up="' + stats.totalNights + '">' + stats.totalNights + '</b><span class="stats-ss-lbl">' + _t('panel.stats.nights', 'Nights out') + '</span></div></div>' : '')
        + '</div>';
    }

    // ── Charts grid + yearly/longest (only with real data) ──
    if (stats.hasData) {
      // Canonical collapsible section: header + ⌄ toggle (persisted state),
      // mirroring the Skytime elevation-section pattern.
      html += '<section class="stats-chart-section" id="stats-chart-section" aria-label="' + _t('panel.stats.chartSection', 'Trends') + '">'
        + '<div class="stats-chart-section-head">'
        +   '<h2 class="stats-chart-section-title">' + _statsSvg('chart','📊') + ' ' + _t('panel.stats.chartSection', 'Trends') + '</h2>'
        +   '<span class="stats-month-chip" id="stats-month-chip" hidden></span>'
        + '</div>'
        + '<div class="stats-chart-grid" id="stats-chart-grid">'
        + '<div class="sp-chart-card">'
        +   '<div class="sp-chart-head"><h2 class="sp-chart-title">' + _t('panel.stats.chartDistance', 'Distance Trend') + '</h2><div class="sp-chart-total sp-chart-total-cyan">' + stats.totalDistance + ' km ' + _t('panel.stats.total', 'Total') + '</div></div>'
        +   (_seriesHasData(stats.monthlyDistance) ? _renderDistanceSvgChart(stats.monthlyDistance) : _chartEmptyHtml())
        + '</div>'
        + '<div class="sp-chart-card">'
        +   '<div class="sp-chart-head"><h2 class="sp-chart-title">' + _t('panel.stats.chartElevation', 'Elevation Trend') + '</h2><div class="sp-chart-total sp-chart-total-amber">' + stats.totalElevation + ' m ' + _t('panel.stats.climbed', 'Climbed') + '</div></div>'
        +   (_seriesHasData(stats.monthlyElevation) ? _renderElevationSvgBars(stats.monthlyElevation) : _chartEmptyHtml())
        + '</div>'
        + '<div class="sp-chart-card">'
        +   '<div class="sp-chart-head"><h2 class="sp-chart-title">' + _t('panel.stats.chartTrips', 'Trips per Month') + '</h2><div class="sp-chart-total">' + _spTripsLabel(stats.tripsCount) + '</div></div>'
        +   (_seriesHasData(stats.monthlyTrips) ? _renderTripsSvgBars(stats.monthlyTrips) : _chartEmptyHtml())
        + '</div>'
        + '<div class="sp-chart-card">'
        +   '<div class="sp-chart-head"><h2 class="sp-chart-title">' + _t('panel.stats.chartWeight', 'Base Weight Trend') + '</h2><div class="sp-chart-total" style="color:var(--success,#10b981);">' + stats.avgBaseWeight.toFixed(1) + ' kg</div></div>'
        +   (stats.weightSeries && stats.weightSeries.length ? _renderWeightSvgLine(stats.weightSeries) : _chartEmptyHtml())
        + '</div>'
        + '</div>'
        + '</section>';
    }
    html += '</div>'; // end overview panel

    // ── Records tab: personal bests + the yearly / longest tables ──────
    html += '<div class="stats-tab-panel" id="stats-tab-records" role="tabpanel" aria-labelledby="stats-tab-btn-records"'
      + (statsTab === 'records' ? '' : ' hidden') + '>';
    if (stats.hasData) {
      html += _buildTopResultsHtml(stats.topResults);
      html += _buildRecordsHtml(stats.records, stats);
      html += '<div class="stats-extras-grid">'
        + '<div class="sp-chart-card stats-yearly-card">'
        +   '<div class="sp-chart-head"><h2 class="sp-chart-title">' + _t('panel.stats.yearly', 'Yearly Totals') + '</h2></div>'
        +   (_buildYearlyHtml(stats.yearlyTotals) || '<div class="stats-extras-empty">' + _t('panel.stats.noYearly', 'No dated trips yet') + '</div>')
        + '</div>'
        + '<div class="sp-chart-card stats-longest-card">'
        +   '<div class="sp-chart-head"><h2 class="sp-chart-title">' + _t('panel.stats.longestList', 'Longest Trips') + '</h2></div>'
        +   (_buildLongestHtml(stats.longestTrips) || '<div class="stats-extras-empty">' + _t('panel.stats.noTrips', 'No trips yet') + '</div>')
        + '</div>'
        + '</div>';
    }
    html += '</div>'; // end records panel

    // ── Log tab: adventure log (grid & table) ──
    html += '<div class="stats-tab-panel" id="stats-tab-log" role="tabpanel" aria-labelledby="stats-tab-btn-log"'
      + (statsTab === 'log' ? '' : ' hidden') + '>';
    html += '<div id="stats-trips-view">';
    var trips = stats.trips || [];
    if (trips.length > 0) {
      var viewMode = 'grid';
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          var saved = window.localStorage.getItem('td_stats_trip_view');
          if (saved === 'table' || saved === 'grid') viewMode = saved;
        }
      } catch (_) {}

      html += '<div class="stats-trip-toolbar">'
        + '<h2 class="stats-trip-section-title">' + _statsSvg('log','🏔️') + ' ' + _t('panel.stats.logTitle', 'Adventure Log') + ' <span class="stats-trip-section-count">' + trips.length + '</span></h2>'
        + '<div class="stats-view-toggle">'
        +   '<button type="button" class="stats-view-chip' + (viewMode === 'grid' ? ' active' : '') + '" id="stats-view-grid-btn" data-view="grid" title="' + _t('panel.stats.gridView', 'Grid') + '">' + _statsSvg('grid','▦') + ' ' + _t('panel.stats.gridView', 'Grid') + '</button>'
        +   '<button type="button" class="stats-view-chip' + (viewMode === 'table' ? ' active' : '') + '" id="stats-view-table-btn" data-view="table" title="' + _t('panel.stats.tableView', 'Table') + '">' + _statsSvg('list','☰') + ' ' + _t('panel.stats.tableView', 'Table') + '</button>'
        + '</div>'
        + '</div>';

      // ── Grid View ──
      html += '<div id="stats-view-grid-wrap" class="stats-trip-grid" style="' + (viewMode === 'grid' ? '' : 'display:none;') + '">';
      for (var gi = 0; gi < trips.length; gi++) {
        var gt = trips[gi];
        var gIcon = gt.icon || (gt.activity === 'bike' ? '\u{1F6B4}' : (gt.activity === 'run' ? '\u{1F3C3}' : (gt.activity === 'ski' ? '\u26F7' : '\u{1F97E}')));
        var gName = _resolveTripName(gt, gi);
        var gLoc = gt.location || gt.region || gt.area || '';
        if (/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(String(gLoc).trim())) gLoc = '';
        var gDate = _formatTripDate(gt.date || gt.timestamp || gt.startTs || gt.completedAt);
        var gKm = _spTripKm(gt, 0);
        var gElev = (typeof gt.elevationGain === 'number') ? gt.elevationGain : (typeof gt.elev === 'number' ? gt.elev : (typeof gt.elevation === 'number' ? gt.elevation : 0));
        var gWt = gt.baseWeight || gt.baseWt || gt.packWeight || 0;
        var gStage = gt.activity === 'bike' ? 'stats-trip-stage--bike' : (gt.activity === 'run' ? 'stats-trip-stage--run' : (gt.activity === 'ski' ? 'stats-trip-stage--ski' : 'stats-trip-stage--hike'));

        html += '<div class="stats-trip-card trip-item-clickable" data-trip-idx="' + gi + '" data-trip-month="' + _tripMonthIndex(gt) + '" role="button" tabindex="0">'
          + '<div class="stats-trip-card-stage ' + gStage + '">'
          +   '<div class="stats-trip-card-emoji">' + gIcon + '</div>'
          +   (gDate !== '\u2014' ? '<div class="stats-trip-card-date">' + _esc(gDate) + '</div>' : '')
          + '</div>'
          + '<div class="stats-trip-card-body">'
          +   '<div class="stats-trip-card-name">' + _esc(gName) + '</div>'
          +   (gLoc ? '<div class="stats-trip-card-loc">\u{1F4CD} ' + _esc(gLoc) + '</div>' : '')
          + '</div>'
          + '<div class="stats-trip-card-tiles">'
          +   '<div class="stats-trip-card-tile" title="' + _t('panel.stats.distance', 'Distance') + '">\u{1F4CF} ' + (gKm ? _spDist(gKm) : '\u2014') + '</div>'
          +   '<div class="stats-trip-card-tile" title="' + _t('panel.stats.elevationShort', 'Elevation') + '">\u26F0 ' + (gElev ? gElev + ' m' : '\u2014') + '</div>'
          +   (gWt ? '<div class="stats-trip-card-tile" title="' + _t('panel.stats.baseWeight', 'Base Weight') + '">\u{1F392} ' + gWt + ' kg</div>' : '')
          + '</div>'
          + '<div class="stats-trip-card-footer">'
          +   '<span class="stats-trip-card-cta">' + _t('panel.stats.inspect', 'Inspect') + ' \u2192</span>'
          +   (gt.badgeCount ? '<span class="stats-trip-card-badges">\u{1F3C5} ' + gt.badgeCount + '</span>' : '')
          + '</div>'
          + '</div>';
      }
      html += '</div>';

      // ── Table View ──
      html += '<div id="stats-view-table-wrap" style="' + (viewMode === 'table' ? '' : 'display:none;') + '">';
      html += '<table class="stats-table">'
        + '<thead><tr>'
        + '<th>' + _t('panel.stats.trip', 'Trip') + '</th>'
        + '<th>' + _t('panel.stats.date', 'Date') + '</th>'
        + '<th>' + _t('panel.stats.distance', 'Distance') + '</th>'
        + '<th>' + _t('panel.stats.elevation', 'Elevation') + '</th>'
        + '<th>' + _t('panel.stats.baseWt', 'Base Wt') + '</th>'
        + '<th class="stats-th-badges">' + _t('panel.stats.badgeCount', 'Badges') + '</th>'
        + '</tr></thead><tbody>';
      for (var tr = 0; tr < trips.length; tr++) {
        var t = trips[tr];
        var tIcon = t.icon || '\u{1F97E}';
        var tName = _resolveTripName(t, tr);
        var tLoc = t.location || t.region || t.area || '';
        if (/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(String(tLoc).trim())) tLoc = '';
        var tDateFormatted = _formatTripDate(t.date || t.timestamp || t.startTs || t.completedAt);
        var tKm = _spTripKm(t, 0);
        var tElev = (typeof t.elevationGain === 'number') ? t.elevationGain : (typeof t.elev === 'number' ? t.elev : (typeof t.elevation === 'number' ? t.elevation : 0));
        var tWt = t.baseWeight || t.baseWt || '';
        html += '<tr class="trip-item-clickable" data-trip-idx="' + tr + '" data-trip-month="' + _tripMonthIndex(t) + '" role="button" tabindex="0">'
          + '<td><div class="stats-row-flex"><div class="stats-trip-icon">' + tIcon + '</div><div><div class="stats-trip-name">' + _esc(tName) + '</div>' + (tLoc ? '<div class="stats-trip-date">' + _esc(tLoc) + '</div>' : '') + '</div></div></td>'
          + '<td>' + (tDateFormatted !== '\u2014' ? '<div class="stats-trip-stat-label">' + _t('panel.stats.start', 'Start') + '</div><div class="stats-trip-stat-value">' + _esc(tDateFormatted) + '</div>' : '\u2014') + '</td>'
          + '<td><div class="stats-trip-stat-value">' + (tKm ? _spDist(tKm) : '\u2014') + '</div></td>'
          + '<td><div class="stats-trip-stat-value">' + (tElev ? tElev + ' m' : '\u2014') + '</div></td>'
          + '<td><div class="stats-trip-stat-value">' + (tWt ? tWt + ' kg' : '\u2014') + '</div></td>'
          + '<td><div class="stats-badge-cell">' + (t.badgeCount || t.earnedBadges || '\u2014') + '</div></td>'
          + '</tr>';
      }
      html += '</tbody></table></div>';
    } else {
      html += '<div class="stats-empty">'
        + '<div class="stats-empty-icon">\u{1F30D}</div>'
        + '<div class="stats-empty-title">' + _t('panel.stats.noTrips', 'No trips yet') + '</div>'
        + '<div class="stats-empty-desc">' + _t('panel.stats.noTripsDesc', 'Log your first trip to see lifetime stats.') + '</div>'
        + '</div>';
    }
    html += '</div>'; // end trips view
    html += '</div>'; // end log panel

    html += '</div></div>'; // end stats-manager / sheet-full-only
    }
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    // Drop the previous mount's document-level popover listeners before
    // re-rendering (remount/replace produces a fresh popover + button).
    if (typeof slotEl.__statsPopoverCleanup === 'function') {
      slotEl.__statsPopoverCleanup();
      slotEl.__statsPopoverCleanup = null;
    }
    // Drop the previous mount's chart-tooltip listeners (they attach to
    // slotEl itself, so they'd stack on every remount — audit 2.2).
    if (typeof slotEl.__statsChartCleanup === 'function') {
      slotEl.__statsChartCleanup();
      slotEl.__statsChartCleanup = null;
    }
    slotEl.innerHTML = _buildHtml(props);

    // Motion pass: numbers count up, the level ring fills from empty, and
    // the pills/highlights/charts stagger in (CSS entrance animations).
    _runCountUps(slotEl);
    _animateRing(slotEl);

    var stats = _readStats();
    var trips = stats.trips || [];

    // Open full btn
    var cta = slotEl.querySelector('#stats-panel-open-full');
    if (cta && typeof S.wireOpenFullBtn === 'function') {
      S.wireOpenFullBtn(slotEl, 'stats-panel-open-full');
    } else if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Overflow (⋯) menu wiring — mirrors the canonical panel pattern ──
    var ovWrap = slotEl.querySelector('#stats-overflow-wrap');
    if (ovWrap) {
      var ovBtn = slotEl.querySelector('#stats-overflow-btn');
      var ovPopover = slotEl.querySelector('#stats-overflow-popover');
      if (ovBtn && ovPopover) {
        function _toggleStatsPopover(forceOpen) {
          var open = (typeof forceOpen === 'boolean') ? forceOpen : ovPopover.hidden;
          ovPopover.hidden = !open;
          if (ovBtn) ovBtn.setAttribute('aria-expanded', String(!ovPopover.hidden));
        }
        ovBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          _toggleStatsPopover();
        });
        function closeStatsPopover(e) {
          if (ovPopover.hidden) return;
          if (!ovWrap.contains(e.target)) _toggleStatsPopover(false);
        }
        function statsEscClose(e) {
          if (e.key === 'Escape' && !ovPopover.hidden) _toggleStatsPopover(false);
        }
        document.addEventListener('click', closeStatsPopover);
        document.addEventListener('keydown', statsEscClose);
        slotEl.__statsPopoverCleanup = function () {
          document.removeEventListener('click', closeStatsPopover);
          document.removeEventListener('keydown', statsEscClose);
        };
      }
    }

    // Refresh action (lives inside the ⋯ menu now) — actually re-aggregates
    // via UserStatsRepository.refresh() (async) before remounting, so the
    // toast isn't a lie (audit 3.5). Falls back to a straight remount when
    // the async path is unavailable.
    var refreshBtn = slotEl.querySelector('#stats-refresh-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        var popover = slotEl.querySelector('#stats-overflow-popover');
        if (popover) popover.hidden = true;
        var ovBtnEl = slotEl.querySelector('#stats-overflow-btn');
        if (ovBtnEl) ovBtnEl.setAttribute('aria-expanded', 'false');
        var originalHtml = refreshBtn.innerHTML;
        refreshBtn.disabled = true;
        refreshBtn.innerHTML = _statsSvg('refresh','⏳') + ' ' + _t('panel.stats.refreshing', 'Refreshing…');
        function finishRefresh() {
          mount(slotEl, props);
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('panel.stats.refreshed', 'Stats refreshed'), 'info');
          }
        }
        if (window.UserStatsRepository && typeof window.UserStatsRepository.refresh === 'function') {
          var p = null;
          try { p = window.UserStatsRepository.refresh(); } catch (_) { p = null; }
          if (p && typeof p.then === 'function') {
            p.then(finishRefresh, function () { finishRefresh(); });
          } else {
            finishRefresh();
          }
        } else {
          finishRefresh();
        }
      });
    }

    // ── Tabs (Overview / Records / Log) — a VIEW state, persisted like the
    // trip-log grid/table choice. Roving tabindex + arrow/Home/End keys follow
    // the WAI-ARIA tabs pattern, so the control is fully keyboard-operable.
    var tabButtons = slotEl.querySelectorAll('.stats-tab');
    function applyStatsTab(tab, focus) {
      for (var ti2 = 0; ti2 < tabButtons.length; ti2++) {
        var tabBtnEl = tabButtons[ti2];
        var on = tabBtnEl.getAttribute('data-stats-tab') === tab;
        if (on) tabBtnEl.classList.add('active'); else tabBtnEl.classList.remove('active');
        tabBtnEl.setAttribute('aria-selected', on ? 'true' : 'false');
        tabBtnEl.setAttribute('tabindex', on ? '0' : '-1');
        var tabPanelEl = slotEl.querySelector('#stats-tab-' + tabBtnEl.getAttribute('data-stats-tab'));
        if (tabPanelEl) tabPanelEl.hidden = !on;
        if (on && focus && typeof tabBtnEl.focus === 'function') tabBtnEl.focus();
      }
      _setStatsTab(tab);
    }
    for (var tabIdx = 0; tabIdx < tabButtons.length; tabIdx++) {
      (function (tabBtnEl, idx) {
        tabBtnEl.addEventListener('click', function () {
          applyStatsTab(tabBtnEl.getAttribute('data-stats-tab'), false);
        });
        tabBtnEl.addEventListener('keydown', function (e) {
          var key = e && e.key;
          if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'Home' && key !== 'End') return;
          e.preventDefault();
          var next = key === 'Home' ? 0
            : (key === 'End' ? tabButtons.length - 1
              : (idx + (key === 'ArrowRight' ? 1 : -1) + tabButtons.length) % tabButtons.length);
          applyStatsTab(tabButtons[next].getAttribute('data-stats-tab'), true);
        });
      })(tabButtons[tabIdx], tabIdx);
    }

    // ── Month cross-highlight: click a chart month to highlight that month
    // across every monthly chart + the matching trips in the Adventure Log. ──
    var chartGrid = slotEl.querySelector('#stats-chart-grid');
    if (chartGrid) {
      chartGrid.addEventListener('click', function (e) {
        var el = e.target && e.target.closest ? e.target.closest('.sp-chart-dp, .sp-chart-bar') : null;
        if (!el) return;
        var idxAttr = el.getAttribute('data-idx');
        if (idxAttr === null || idxAttr === '') return; // weight points are chronological, not monthly
        var idx = parseInt(idxAttr, 10);
        if (slotEl.__statsActiveMonth === idx) {
          _clearMonthHighlight(slotEl);
        } else {
          _setMonthHighlight(slotEl, idx);
        }
      });
    }

    // Hero stat pills → scroll to the matching section
    var heroPills = slotEl.querySelectorAll('.stats-hero-stat');
    for (var hpi = 0; hpi < heroPills.length; hpi++) {
      (function (pill) {
        pill.addEventListener('click', function () {
          var stat = pill.getAttribute('data-stat');
          var target = null;
          if (stat === 'trips') {
            target = slotEl.querySelector('#stats-trips-view');
          } else if (stat === 'distance' || stat === 'elevation') {
            target = slotEl.querySelector('#stats-chart-section') || slotEl.querySelector('.stats-chart-grid');
          } else if (stat === 'weight') {
            var weightCard = slotEl.querySelectorAll('.sp-chart-card');
            target = weightCard[3] || slotEl.querySelector('#stats-chart-section') || slotEl.querySelector('.stats-chart-grid');
          }
          if (target && typeof target.scrollIntoView === 'function') {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      })(heroPills[hpi]);
    }

    // Wire trip clicks (grid cards & table rows) + keyboard activation
    // (Enter/Space — same contract as the other panels' clickable items).
    var tripsView = slotEl.querySelector('#stats-trips-view');
    if (tripsView) {
      function openTripItem(e, item) {
        var idx = parseInt(item.getAttribute('data-trip-idx'), 10);
        if (!isNaN(idx) && trips[idx]) {
          _openTripDetailSubpanel(trips[idx]);
        }
      }
      tripsView.addEventListener('click', function (e) {
        var item = e.target && e.target.closest ? e.target.closest('.trip-item-clickable') : null;
        if (!item) return;
        openTripItem(e, item);
      });
      tripsView.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var item = e.target && e.target.closest ? e.target.closest('.trip-item-clickable') : null;
        if (!item) return;
        e.preventDefault();
        openTripItem(e, item);
      });
    }

    // Wire view toggle (Grid / Table)
    var gridBtn = slotEl.querySelector('#stats-view-grid-btn');
    var tableBtn = slotEl.querySelector('#stats-view-table-btn');
    var gridWrap = slotEl.querySelector('#stats-view-grid-wrap');
    var tableWrap = slotEl.querySelector('#stats-view-table-wrap');

    function applyTripView(v) {
      if (gridWrap) gridWrap.style.display = v === 'grid' ? '' : 'none';
      if (tableWrap) tableWrap.style.display = v === 'table' ? '' : 'none';
      if (gridBtn) {
        if (v === 'grid') gridBtn.classList.add('active');
        else gridBtn.classList.remove('active');
      }
      if (tableBtn) {
        if (v === 'table') tableBtn.classList.add('active');
        else tableBtn.classList.remove('active');
      }
      try { window.localStorage.setItem('td_stats_trip_view', v); } catch (_) {}
    }

    if (gridBtn) gridBtn.addEventListener('click', function () { applyTripView('grid'); });
    if (tableBtn) tableBtn.addEventListener('click', function () { applyTripView('table'); });

    // Chart tooltip logic
    var tooltip = null;
    function createTooltip() {
      if (tooltip) return;
      // Remounts (e.g. ⟳ Refresh) must not stack duplicate tooltip nodes.
      var existing = document.querySelector('.sp-chart-tooltip');
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      tooltip = document.createElement('div');
      tooltip.className = 'sp-chart-tooltip';
      tooltip.setAttribute('role', 'tooltip');
      document.body.appendChild(tooltip);
    }
    function showTooltip(ev, label, value, unit) {
      createTooltip();
      tooltip.innerHTML = '<div class="tt-label">' + _esc(label) + '</div><div class="tt-value">' + _esc(value) + (unit ? ' ' + _esc(unit) : '') + '</div>';
      tooltip.classList.add('visible');
      tooltip.style.left = (ev.clientX + 12) + 'px';
      tooltip.style.top = (ev.clientY - 40) + 'px';
    }
    function hideTooltip() { if (tooltip) tooltip.classList.remove('visible'); }

    function onChartMouseover(ev) {
      var dp = ev.target.closest('.sp-chart-dp');
      if (dp) {
        showTooltip(ev,
          dp.getAttribute('data-label') || dp.getAttribute('data-month') || '\u2014',
          dp.getAttribute('data-value'),
          dp.getAttribute('data-unit') || 'km');
        return;
      }
      var bar = ev.target.closest('.sp-chart-bar');
      if (bar) {
        showTooltip(ev, bar.getAttribute('data-month') || '\u2014', bar.getAttribute('data-value'), bar.getAttribute('data-unit') || 'm');
      }
    }
    function onChartMouseout(ev) {
      if (ev.target.closest('.sp-chart-dp') || ev.target.closest('.sp-chart-bar')) hideTooltip();
    }
    function onChartMousemove(ev) {
      if (tooltip && tooltip.classList.contains('visible')) {
        tooltip.style.left = (ev.clientX + 12) + 'px';
        tooltip.style.top = (ev.clientY - 40) + 'px';
      }
    }
    slotEl.addEventListener('mouseover', onChartMouseover);
    slotEl.addEventListener('mouseout', onChartMouseout);
    slotEl.addEventListener('mousemove', onChartMousemove);
    slotEl.__statsChartCleanup = function () {
      slotEl.removeEventListener('mouseover', onChartMouseover);
      slotEl.removeEventListener('mouseout', onChartMouseout);
      slotEl.removeEventListener('mousemove', onChartMousemove);
      if (tooltip && tooltip.parentNode) tooltip.parentNode.removeChild(tooltip);
      tooltip = null;
    };

    // Level-up celebration — once per tier ever reached (trophy overlay + ring pulse).
    _maybeCelebrateLevel(slotEl, stats);
  }

  function unmount(slotEl) {
    if (slotEl && typeof slotEl.__statsPopoverCleanup === 'function') {
      slotEl.__statsPopoverCleanup();
      slotEl.__statsPopoverCleanup = null;
    }
    if (slotEl && typeof slotEl.__statsChartCleanup === 'function') {
      slotEl.__statsChartCleanup();
      slotEl.__statsChartCleanup = null;
    }
  }
  function refresh(slotEl, props) { mount(slotEl, props); }

  var StatsPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.StatsPanel = StatsPanel;
  }
})();
