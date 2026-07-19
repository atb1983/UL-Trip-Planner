/**
 * TripPrepWidget.mjs — active-trip dashboard widget.
 * =====================================================================
 *
 * Shows a live "Active Trip" prep card while a trip is in progress
 * (proposal/dashboard_mockup.html .trip-prep-widget). Surfaces:
 *   - packing progress (real, from td_gear_checklist)
 *   - countdown to departure (from draft.startDate)
 *   - trailhead conditions (best-effort from draft)
 *   - next milestone + gear-check alert
 *
 * Mount contract (SRP, mirrors sibling widgets + DashboardView.mjs):
 *   window.mountTripPrepWidget(slotEl, props) → fills slot.innerHTML
 *     props.draft:  the active designer draft object (or null)
 *     props.canvas: the #shell-canvas root (for class scoping)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountTripPrepWidget(slotEl)     → clears slot
 *
 * Conventions (mirrors sibling widgets + AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 */

(function () {
  'use strict';

  var TEMPLATE =
    '<div class="widget featured trip-prep-widget" role="region" aria-labelledby="tp-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">🚀</span>' +
        '<span class="w-title" id="tp-title" data-i18n="dashboard.widget.tripPrep.title"></span>' +
        '<span class="w-meta" data-bind="tp-day"></span>' +
      '</div>' +
      '<div class="tp-progress">' +
        '<div class="tp-bar"><i data-bind="tp-progress-fill" style="width:0%"></i></div>' +
        '<span class="tp-pct" data-bind="tp-progress-pct">0/0 packed</span>' +
      '</div>' +
      '<div class="tp-grid">' +
        '<div class="tp-cell tp-countdown"><div class="k" data-i18n="dashboard.widget.tripPrep.departs"></div><div class="v" data-bind="tp-departs">—</div></div>' +
        '<div class="tp-cell"><div class="k" data-i18n="dashboard.widget.tripPrep.trailhead"></div><div class="v" data-bind="tp-trailhead">—</div></div>' +
        '<div class="tp-cell"><div class="k" data-i18n="dashboard.widget.tripPrep.milestone"></div><div class="v" data-bind="tp-milestone">—</div></div>' +
        '<div class="tp-cell"><div class="k" data-i18n="dashboard.widget.tripPrep.gearCheck"></div><div class="v" data-bind="tp-gearcheck">—</div></div>' +
      '</div>' +
      '<button type="button" class="widget-cta" id="tp-gearcheck-btn" data-i18n="dashboard.widget.tripPrep.reviewCta"></button>' +
    '</div>';

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_m, tag, b, key, a, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + b + a + '>' + value + '</' + tag + '>';
      }
    );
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

  function readGearChecklist() {
    if (typeof window === 'undefined' || !window.localStorage) return { packed: 0, total: 0 };
    try {
      var raw = window.localStorage.getItem('td_gear_checklist');
      if (!raw) return { packed: 0, total: 0 };
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return { packed: 0, total: 0 };
      var packed = arr.filter(function (i) { return i && i.packed; }).length;
      return { packed: packed, total: arr.length };
    } catch (_) { return { packed: 0, total: 0 }; }
  }

  function daysUntil(iso) {
    if (!iso) return null;
    try {
      var ms = Date.parse(iso);
      if (isNaN(ms)) return null;
      var diff = ms - Date.now();
      if (diff <= 0) return 0;
      return Math.max(1, Math.round(diff / 86400000));
    } catch (_) { return null; }
  }

  function setBind(slot, key, value) {
    if (!slot) return;
    var el = slot.querySelector('[data-bind="' + key + '"]');
    if (el && value != null) el.textContent = String(value);
  }

  function mountTripPrepWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    slotEl.innerHTML = applyI18n(TEMPLATE, locale);

    var draft = props.draft || null;

    // Packing progress (real).
    var gc = readGearChecklist();
    var pct = gc.total > 0 ? Math.round(gc.packed / gc.total * 100) : 0;
    setBind(slotEl, 'tp-progress-fill', pct + '%');
    setBind(slotEl, 'tp-progress-pct', gc.packed + '/' + gc.total + ' packed');

    // Trip title + day.
    var tripName = draft ? (draft.origin || draft.activity || 'Active Trip') : 'Active Trip';
    setBind(slotEl, 'tp-day', 'Day 1');

    // Departs countdown.
    var departs = '—';
    var d = daysUntil(draft && draft.startDate);
    if (d === 0) departs = 'Today';
    else if (typeof d === 'number') departs = d + 'd left';
    setBind(slotEl, 'tp-departs', departs);

    // Trailhead conditions (best-effort).
    var trailhead = (draft && draft.origin) ? (draft.origin + (draft.destination ? ' → ' + draft.destination : '')) : '—';
    setBind(slotEl, 'tp-trailhead', trailhead);

    // Next milestone — summit window if a duration exists.
    var milestone = '—';
    if (draft && draft.startDate && draft.durationDays) {
      try {
        var startMs = Date.parse(draft.startDate);
        var peak = new Date(startMs + (draft.durationDays / 2) * 86400000);
        var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        milestone = 'Summit window · ' + months[peak.getUTCMonth()] + ' ' + peak.getUTCDate();
      } catch (_) {}
    }
    setBind(slotEl, 'tp-milestone', milestone);

    // Gear check alert.
    var needsAttention = Math.max(0, gc.total - gc.packed);
    setBind(slotEl, 'tp-gearcheck', needsAttention > 0 ? (needsAttention + ' items need attention') : 'All set');

    // CTA → jump back into the active trip workspace.
    var cta = slotEl.querySelector('#tp-gearcheck-btn');
    if (cta && typeof cta.addEventListener === 'function') {
      cta.addEventListener('click', function () {
        if (typeof window !== 'undefined' && window.globalShellMode &&
            typeof window.globalShellMode.set === 'function') {
          try { window.globalShellMode.set('deployed'); } catch (_) {}
        }
      });
    }
  }

  function unmountTripPrepWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountTripPrepWidget = mountTripPrepWidget;
    window.unmountTripPrepWidget = unmountTripPrepWidget;
  }
})();
