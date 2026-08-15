/**
 * TodayWidget.mjs — active trip Today's Plan overview card.
 * ==================================================================
 *
 * Shows day badge, segment name, note, stats grid (distance, ascent,
 * time, camp), and elevation sparkline. Reads draft from localStorage.
 *
 * Mount contract:
 *   window.mountTodayWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es'
 *   window.unmountTodayWidget(slotEl) → clears slot
 *
 * Conventions:
   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext
 */

  'use strict';

  var TEMPLATE =
    window.BaseWidget.container(
      window.BaseWidget.header('📋', 'Today\'s Plan', null, {
        titleId: 'today-title',
        metaHtml: '<span class="w-meta accent" id="ov-today-badge" data-bind="ov-today-badge">--</span>',
        i18nKey: 'widget.title.todaysPlan'
      }) +
      '<div class="ov-today-hero">' +
        '<div class="ov-today-daybadge">' +
          '<span class="dn" id="ov-today-daynum" data-bind="ov-today-daynum">--</span>' +
          '<span class="dl" id="ov-today-dayof" data-bind="ov-today-dayof">--</span>' +
        '</div>' +
        '<div class="ov-today-lead">' +
          '<div class="ov-today-seg" id="ov-today-seg" data-bind="ov-today-seg">--</div>' +
          '<div class="ov-today-note" id="ov-today-note" data-bind="ov-today-note">--</div>' +
        '</div>' +
      '</div>' +
      '<div class="ov-today-elev" id="ov-today-elev" aria-hidden="true">' +
        '<svg viewBox="0 0 200 40" preserveAspectRatio="none">' +
          '<defs>' +
            '<linearGradient id="at-today-grad" x1="0" y1="0" x2="0" y2="1">' +
              '<stop offset="0%" stop-color="#a78bfa" stop-opacity="0.25"/>' +
              '<stop offset="100%" stop-color="#a78bfa" stop-opacity="0.05"/>' +
            '</linearGradient>' +
          '</defs>' +
          '<polyline id="ov-today-spark" fill="url(#at-today-grad)" stroke="#a78bfa" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points=""/>' +
        '</svg>' +
      '</div>' +
      '<div class="ov-today-stats" id="ov-today-stats">' +
        '<div class="ov-today-stat"><div class="k">Distance</div><div class="v" id="ov-today-dist" data-bind="ov-today-dist">--</div></div>' +
        '<div class="ov-today-stat"><div class="k">Ascent</div><div class="v" id="ov-today-ascent" data-bind="ov-today-ascent">--</div></div>' +
        '<div class="ov-today-stat"><div class="k">Est. time</div><div class="v" id="ov-today-time" data-bind="ov-today-time">--</div></div>' +
        '<div class="ov-today-stat"><div class="k">Camp</div><div class="v" id="ov-today-camp" data-bind="ov-today-camp">--</div></div>' +
      '</div>' +
      // Mini version (data-widget-state="mini") — compact stat row shown
      // when the widget is collapsed via the ⋯ menu. Hidden by default.
      '<div class="widget-mini-preview today-mini">' +
        '<span class="mp-ico" aria-hidden="true">📅</span>' +
        '<span class="mp-k">Day</span><span class="mp-v" data-bind="ov-mp-today-day">--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-ico" aria-hidden="true">🚶</span>' +
        '<span class="mp-v" data-bind="ov-mp-today-dist">--</span>' +
        '<span class="mp-sep" aria-hidden="true">·</span>' +
        '<span class="mp-ico" aria-hidden="true">⛰️</span>' +
        '<span class="mp-v" data-bind="ov-mp-today-asc">--</span>' +
      '</div>' +
      '<button type="button" class="ul-cta ul-cta--outline ov-open-link" id="ov-today-expand">' +
        'Open today\'s plan <span class="arw" aria-hidden="true">→</span>' +
      '</button>',
      'today-widget',
      { labelledBy: 'today-title' }
    );

  function setBind(slotEl, key, value) {
    if (value == null) return;
    var el = slotEl.querySelector('[data-bind="' + key + '"]');
    if (el) el.textContent = value;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function readTripDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  function mountTodayWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = TEMPLATE;

    var draft = props.draft || readTripDraft() || {};

    // Day badge
    var dayNum = draft.todayDay != null ? draft.todayDay : 1;
    var totalDays = draft.duration || draft.totalDays || '?';
    setBind(slotEl, 'ov-today-daynum', dayNum);
    setBind(slotEl, 'ov-today-dayof', 'of ' + totalDays);
    setBind(slotEl, 'ov-today-badge', 'Day ' + dayNum);
    setBind(slotEl, 'ov-mp-today-day', dayNum + ' / ' + totalDays);

    // Segment + note
    var seg = draft.todaySegment || (draft.origin || '') + (draft.destination ? ' → ' + draft.destination : '');
    setBind(slotEl, 'ov-today-seg', seg || 'Plan your first segment');
    setBind(slotEl, 'ov-today-note', draft.todayNote || 'No route notes yet');

    // Stats grid
    setBind(slotEl, 'ov-today-dist', draft.todayDist || (draft.distance || '--'));
    setBind(slotEl, 'ov-today-ascent', draft.todayAscent || (draft.ascent || '--'));
    setBind(slotEl, 'ov-today-time', draft.todayTime || (draft.estTime || '--'));
    setBind(slotEl, 'ov-today-camp', draft.todayCamp || (draft.campElev || '--'));
    setBind(slotEl, 'ov-mp-today-dist', draft.todayDist || (draft.distance || '--'));
    setBind(slotEl, 'ov-mp-today-asc', draft.todayAscent || (draft.ascent || '--'));

    // Elevation sparkline
    var spark = slotEl.querySelector('#ov-today-spark');
    if (spark && typeof spark.setAttribute === 'function') {
      var pts = draft.elevationPoints || '0,35 50,20 100,10 150,25 200,15';
      spark.setAttribute('points', pts);
    }

    // ── Wire: Open today's plan button ──────────────────────────────
    var expandBtn = slotEl.querySelector('#ov-today-expand');
    if (expandBtn && typeof expandBtn.getAttribute === 'function' && expandBtn.getAttribute('data-wired-today') === null) {
      expandBtn.setAttribute('data-wired-today', '');
      expandBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalShowPanel === 'function') window.globalShowPanel('today');
        } catch (_) {}
      });
    }
  }

  function unmountTodayWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTodayWidget = mountTodayWidget;
    window.unmountTodayWidget = unmountTodayWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Today', {
        mount: mountTodayWidget,
        unmount: unmountTodayWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTodayWidget, unmountTodayWidget };
