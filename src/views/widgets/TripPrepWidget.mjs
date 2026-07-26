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

  var ACTIVE_TEMPLATE = (function () {
    var h =window.BaseWidget.header('🚀', 'Active Trip', null,
      { titleId: 'tp-title', metaHtml: '<span class="w-meta" data-bind="tp-day" style="color:#10b981;background:rgba(16,185,129,0.12);white-space:nowrap;">—</span>', i18nKey: 'widget.title.activeTrip' });
    return window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview" style="gap:10px;">' +
        '<span style="font-size:18px;" aria-hidden="true">🚀</span>' +
        '<span data-bind="tp-departs" style="font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);">—</span>' +
        '<span data-bind="tp-progress-pct" style="margin-left:auto;font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--accent,#06b6d4);">—</span>' +
      '</div>' +
      '<div class="tp-progress" style="margin-bottom:14px;background:rgba(255,255,255,0.02);padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.04);">' +
        '<div class="tp-bar" style="height:8px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;"><i data-bind="tp-progress-fill" style="display:block;height:100%;width:65%;background:linear-gradient(90deg,#06b6d4,#10b981);border-radius:999px;"></i></div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:6px;"><span class="tp-pct" data-bind="tp-progress-pct" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</span><span style="color:var(--accent,#06b6d4);font-weight:600;white-space:nowrap;flex-shrink:0;">Base: —</span></div>' +
      '</div>' +
      '<div class="tp-grid" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:8px;margin-bottom:14px;">' +
        '<div class="tp-cell tp-countdown" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;min-width:0;"><div class="k" data-i18n="dashboard.widget.tripPrep.departs" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Departs</div><div class="v" data-bind="tp-departs" style="font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</div></div>' +
        '<div class="tp-cell" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;min-width:0;"><div class="k" data-i18n="dashboard.widget.tripPrep.trailhead" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Trailhead</div><div class="v" data-bind="tp-trailhead" style="font-size:12px;font-weight:700;color:var(--accent,#06b6d4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</div></div>' +
        '<div class="tp-cell" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;min-width:0;"><div class="k" data-i18n="dashboard.widget.tripPrep.milestone" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Next Milestone</div><div class="v" data-bind="tp-milestone" style="font-size:12px;font-weight:700;color:#f59e0b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</div></div>' +
        '<div class="tp-cell" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;min-width:0;"><div class="k" data-i18n="dashboard.widget.tripPrep.gearCheck" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Gear Status</div><div class="v" data-bind="tp-gearcheck" style="font-size:12px;font-weight:700;color:#10b981;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</div></div>' +
      '</div>' +
      '<button type="button" class="widget-cta" id="tp-gearcheck-btn" data-i18n="dashboard.widget.tripPrep.reviewCta" style="width:100%;padding:10px 12px;border-radius:8px;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.14);color:var(--accent,#06b6d4);font-size:12px;font-weight:700;cursor:pointer;transition:all 0.15s;">Review Packing Checklist</button>' +
      '<button type="button" id="tp-discard-btn" style="width:100%;margin-top:6px;padding:6px;border:none;background:none;color:var(--critical,#ef4444);font-size:11px;font-weight:700;cursor:pointer;opacity:0.65;transition:opacity 0.15s;" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=0.65">✕ Discard active trip</button>',
      'featured trip-prep-widget',
      { labelledBy: 'tp-title' }
    );
  })();

  var IDLE_TEMPLATE = (function () {
    var h =window.BaseWidget.header('🚀', 'Trip Preparation', null,
      { titleId: 'tp-title', metaHtml: '<span class="w-meta" data-bind="tp-day" style="color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.06);white-space:nowrap;">Idle</span>', i18nKey: 'widget.title.tripPreparation' });
    return window.BaseWidget.container(
      h +
      '<div style="padding:10px 12px;border-radius:8px;border:1px dashed rgba(255,255,255,0.08);background:rgba(255,255,255,0.02);margin-bottom:12px;">' +
        '<div data-i18n="dashboard.widget.tripPrep.idleSubtitle" style="font-size:12px;color:var(--text-secondary,#94a3b8);line-height:1.5;">No active trip planned — start the Trip Designer to build one.</div>' +
      '</div>' +
      '<div class="tp-grid" style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:8px;margin-bottom:14px;">' +
        '<div class="tp-cell tp-countdown" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;min-width:0;"><div class="k" data-i18n="dashboard.widget.tripPrep.departs" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Departs</div><div class="v" data-bind="tp-departs" style="font-size:12px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</div></div>' +
        '<div class="tp-cell" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;min-width:0;"><div class="k" data-i18n="dashboard.widget.tripPrep.trailhead" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Trailhead</div><div class="v" data-bind="tp-trailhead" style="font-size:12px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</div></div>' +
        '<div class="tp-cell" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;min-width:0;"><div class="k" data-i18n="dashboard.widget.tripPrep.milestone" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Next Milestone</div><div class="v" data-bind="tp-milestone" style="font-size:12px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</div></div>' +
        '<div class="tp-cell" style="background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:8px;padding:8px 10px;min-width:0;"><div class="k" data-i18n="dashboard.widget.tripPrep.gearCheck" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:2px;">Gear Status</div><div class="v" data-bind="tp-gearcheck" style="font-size:12px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">—</div></div>' +
      '</div>',
      'featured trip-prep-widget',
      { labelledBy: 'tp-title' }
    );
  })();

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    return rootHtml.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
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
    if (!slot || value == null) return;
    var els = slot.querySelectorAll('[data-bind="' + key + '"]');
    for (var i = 0; i < els.length; i++) els[i].textContent = String(value);
  }

  function mountTripPrepWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    var draft = props.draft || null;

    // Fallback: read the draft from localStorage when not provided via props.
    // The profile system's mountSlots() passes only { locale } — it doesn't
    // inject the draft. Reading directly from localStorage ensures the widget
    // shows the correct active/idle state regardless of how it was mounted.
    if (!draft && typeof window !== 'undefined' && window.localStorage) {
      try {
        var _raw = window.localStorage.getItem('td_shell_designer_draft');
        if (_raw) {
          var _parsed = JSON.parse(_raw);
          if (_parsed && typeof _parsed === 'object' && (_parsed.origin || _parsed.activity)) {
            draft = _parsed;
          }
        }
      } catch (_) {}
    }

    var isIdle = !draft;

    if (isIdle) {
      slotEl.innerHTML = applyI18n(IDLE_TEMPLATE, locale);
      setBind(slotEl, 'tp-departs', '—');
      setBind(slotEl, 'tp-trailhead', '—');
      setBind(slotEl, 'tp-milestone', '—');
      setBind(slotEl, 'tp-gearcheck', '—');
      return;
    }

    slotEl.innerHTML = applyI18n(ACTIVE_TEMPLATE, locale);

    // Packing progress (real).
    var gc = readGearChecklist();
    var pct = gc.total > 0 ? Math.round(gc.packed / gc.total * 100) : 0;
    var fillEl = slotEl.querySelector('[data-bind="tp-progress-fill"]');
    if (fillEl) fillEl.style.width = pct + '%';
    setBind(slotEl, 'tp-progress-pct', gc.total > 0 ? (gc.packed + '/' + gc.total + ' packed (' + pct + '%)') : '0 packed');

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

    // Discard trip button — reuses the existing globalDeleteActiveTrip dialog + cleanup.
    var discardBtn = slotEl.querySelector('#tp-discard-btn');
    if (discardBtn && typeof discardBtn.addEventListener === 'function') {
      discardBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.globalDeleteActiveTrip === 'function') {
          try { window.globalDeleteActiveTrip(ev); } catch (_) {}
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
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripPrep', {
        mount: mountTripPrepWidget,
        unmount: unmountTripPrepWidget
      });
    }
  }
})();
