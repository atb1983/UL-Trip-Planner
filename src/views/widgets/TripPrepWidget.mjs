/**
 * TripPrepWidget.mjs — active-trip dashboard widget.
 * =====================================================================
 *
 * Reskin (2026-08): class-based markup driven by a self-contained TP_CSS
 * block scoped to `.tp-*` class names. Design-token colors (no AGENTS.md
 * banned literals); subtle progress-bar shimmer animation respects
 * `@media (prefers-reduced-motion: reduce)`. Public contract unchanged:
 *
 *   window.mountTripPrepWidget(slotEl, props) → fills slot.innerHTML
 *     props.draft:  the active designer draft object (or null)
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountTripPrepWidget(slotEl)     → clears slot
 *
 * Conventions (mirrors sibling widgets + AGENTS.md):
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext.
 */

  'use strict';

  // ── Self-contained TP_CSS (scoped to `.tp-*` class names, design-token only) ──
  // Mirrors the InspirationWidget.mjs / NearEventsWidget.mjs pattern: a single
  // CSS string injected into the slot's `<style>` tag so the widget is portable.
  var TP_CSS = ''
    // Widget chrome — subtle indigo+cyan+green wash on a glass base.
    + '.tp-widget-shell{background:linear-gradient(135deg,rgba(99,102,241,0.10) 0%,rgba(6,182,212,0.06) 50%,rgba(16,185,129,0.04) 100%),var(--glass,#0f172a);border:1px solid rgba(99,102,241,0.22)}'
    // Progress card — thin indigo top accent line via ::before.
    + '.tp-progress-card{position:relative;overflow:hidden;background:rgba(255,255,255,0.025);padding:11px 13px;border-radius:var(--radius,#12px);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));margin-bottom:12px}'
    + '.tp-progress-card::before{content:"";position:absolute;top:0;left:0;right:0;height:1px;background:linear-gradient(90deg,transparent,var(--accent,#06b6d4),transparent);opacity:.65}'
    // Active line — day pill + trip name row inside the progress card.
    + '.tp-active-line{display:flex;align-items:center;gap:8px;margin-bottom:10px}'
    + '.tp-active-line .tp-active-day{font-size:10px;letter-spacing:0.6px;text-transform:uppercase;font-weight:800;color:var(--text-success,#34d399);background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.30);padding:3px 9px;border-radius:99px;width:fit-content}'
    + '.tp-active-line .tp-active-name{font-family:Outfit,sans-serif;font-weight:850;font-size:14px;color:var(--text-primary,#f8fafc);letter-spacing:-0.3px;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // Progress bar — sleek fill with a 2D shimmer animation when motion is allowed.
    + '.tp-bar{height:8px;border-radius:99px;background:rgba(255,255,255,0.08);overflow:hidden;position:relative}'
    + '.tp-bar i{display:block;height:100%;width:0%;background:linear-gradient(90deg,var(--accent,#06b6d4),var(--success,#10b981));border-radius:99px;transition:width 0.5s cubic-bezier(0.25,0.8,0.25,1);position:relative;overflow:hidden}'
    + '.tp-bar i::after{content:"";position:absolute;top:0;left:0;right:0;bottom:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,0.45),transparent);animation:tp-bar-shimmer 2.4s linear infinite}'
    + '@keyframes tp-bar-shimmer{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}'
    // Progress pct meta row — "3/5 packed (60%)" + "Base: Yosemite" line.
    + '.tp-pct-row{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:var(--text-secondary,#cbd5e1);margin-top:8px}'
    + '.tp-pct-row .num{font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--accent,#06b6d4)}'
    + '.tp-pct-row .base{font-weight:600;color:var(--accent,#06b6d4);white-space:nowrap;flex-shrink:0}'
    // Cell grid — 4 cell mini-cards (departs / trailhead / milestone / gearstatus).
    + '.tp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:14px}'
    + '.tp-cell{background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:var(--radius-sm,#8px);padding:9px 11px;min-width:0;transition:border-color 0.18s ease,background 0.18s ease,transform 0.18s ease,box-shadow 0.18s ease;cursor:default}'
    + '.tp-cell:hover{border-color:rgba(255,255,255,0.14);background:rgba(255,255,255,0.05);transform:translateY(-1px);box-shadow:0 6px 16px rgba(0,0,0,0.28)}'
    + '.tp-cell .k{font-size:10px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);margin-bottom:3px}'
    + '.tp-cell .v{font-family:Outfit,sans-serif;font-size:12.5px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tp-cell.tp-departs .v,.tp-cell.tp-trailhead .v{color:var(--accent,#06b6d4)}'
    + '.tp-cell.tp-milestone .v{color:var(--warning,#f59e0b)}'
    + '.tp-cell.tp-gearstatus .v{color:var(--success,#10b981)}'
    // Idle cell variant — dashes use text-secondary so the empty-state is calm.
    + '.tp-cell.tp-cell-idle .v{color:var(--text-secondary,#94a3b8)}'
    // Attention variant — gear cell switches from success tint to warning when packed < total.
    + '.tp-cell.tp-gearstatus.tp-attention{border-color:rgba(245,158,11,0.36);background:rgba(245,158,11,0.07)}'
    + '.tp-cell.tp-gearstatus.tp-attention .v{color:var(--warning,#f59e0b)}'
    // Idle note — soft dashed border, mid-saturation copy.
    + '.tp-idle-note{padding:11px 14px;border-radius:var(--radius-sm,#8px);border:1px dashed rgba(255,255,255,0.10);background:rgba(255,255,255,0.02);margin-bottom:14px}'
    + '.tp-idle-note .v{font-size:12px;color:var(--text-secondary,#cbd5e1);line-height:1.5}'
    // Mini preview (collapsed widget) — emoji + departs + pct.
    + '.tp-mini{display:flex;align-items:center;gap:10px}'
    + '.tp-mini .tp-mini-emoji{font-size:18px;line-height:1}'
    + '.tp-mini .tp-mini-departs{font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tp-mini .tp-mini-pct{margin-left:auto;font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--accent,#06b6d4)}'
    // Discard — text-only destructive link (no border-bordered destructive button visual).
    + '.tp-discard{width:100%;margin-top:6px;padding:6px;border:none;background:none;color:var(--critical,#ef4444);font-size:11px;font-weight:700;cursor:pointer;opacity:.6;transition:opacity 0.15s;font-family:inherit}'
    + '.tp-discard:hover,.tp-discard:focus-visible{opacity:1}'
    // Reduced-motion: kill decorative animation + hover transform.
    + '@media (prefers-reduced-motion:reduce){.tp-bar i::after{animation:none!important}.tp-cell,.tp-discard,.tp-bar i{transition:none!important;transform:none!important}}';

  var ACTIVE_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🚀', 'Active Trip', null,
      { titleId: 'tp-title', metaHtml: '<span class="w-meta tp-active-day" data-bind="tp-day">—</span>', i18nKey: 'widget.title.activeTrip' });
    return '<style>' + TP_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview tp-mini">' +
        '<span class="tp-mini-emoji" aria-hidden="true">🚀</span>' +
        '<span class="tp-mini-departs" data-bind="tp-departs">—</span>' +
        '<span class="tp-mini-pct" data-bind="tp-progress-pct">—</span>' +
      '</div>' +
      '<div class="tp-progress-card">' +
        '<div class="tp-active-line">' +
          '<span class="tp-active-day" data-bind="tp-day">—</span>' +
          '<span class="tp-active-name" data-bind="tp-active-name">—</span>' +
        '</div>' +
        '<div class="tp-bar"><i data-bind="tp-progress-fill"></i></div>' +
        '<div class="tp-pct-row">' +
          '<span class="num" data-bind="tp-progress-pct">—</span>' +
          '<span class="base">Base: —</span>' +
        '</div>' +
      '</div>' +
      '<div class="tp-grid">' +
        '<div class="tp-cell tp-departs"><div class="k" data-i18n="dashboard.widget.tripPrep.departs">Departs</div><div class="v" data-bind="tp-departs">—</div></div>' +
        '<div class="tp-cell tp-trailhead"><div class="k" data-i18n="dashboard.widget.tripPrep.trailhead">Trailhead</div><div class="v" data-bind="tp-trailhead">—</div></div>' +
        '<div class="tp-cell tp-milestone"><div class="k" data-i18n="dashboard.widget.tripPrep.milestone">Next Milestone</div><div class="v" data-bind="tp-milestone">—</div></div>' +
        '<div class="tp-cell tp-gearstatus" id="tp-gearcell"><div class="k" data-i18n="dashboard.widget.tripPrep.gearCheck">Gear Status</div><div class="v" data-bind="tp-gearcheck">—</div></div>' +
      '</div>' +
      '<button type="button" class="ul-cta ul-cta--primary" id="tp-gearcheck-btn" data-i18n="dashboard.widget.tripPrep.reviewCta" style="width:100%">Review Packing Checklist</button>' +
      '<button type="button" class="tp-discard" id="tp-discard-btn">✕ Discard active trip</button>',
      'featured trip-prep-widget tp-widget-shell',
      { labelledBy: 'tp-title' }
    );
  })();

  var IDLE_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🚀', 'Trip Preparation', null,
      { titleId: 'tp-title', metaHtml: '<span class="w-meta tp-active-day tp-cell-idle" data-bind="tp-day">Idle</span>', i18nKey: 'widget.title.tripPreparation' });
    return '<style>' + TP_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview tp-mini">' +
        '<span class="tp-mini-emoji" aria-hidden="true">🚀</span>' +
        '<span class="tp-mini-departs" data-bind="tp-departs">—</span>' +
        '<span class="tp-mini-pct" data-bind="tp-progress-pct">—</span>' +
      '</div>' +
      '<div class="tp-idle-note">' +
        '<div class="v" data-i18n="dashboard.widget.tripPrep.idleSubtitle">No active trip planned — start the Trip Designer to build one.</div>' +
      '</div>' +
      '<div class="tp-grid">' +
        '<div class="tp-cell tp-departs tp-cell-idle"><div class="k" data-i18n="dashboard.widget.tripPrep.departs">Departs</div><div class="v" data-bind="tp-departs">—</div></div>' +
        '<div class="tp-cell tp-trailhead tp-cell-idle"><div class="k" data-i18n="dashboard.widget.tripPrep.trailhead">Trailhead</div><div class="v" data-bind="tp-trailhead">—</div></div>' +
        '<div class="tp-cell tp-milestone tp-cell-idle"><div class="k" data-i18n="dashboard.widget.tripPrep.milestone">Next Milestone</div><div class="v" data-bind="tp-milestone">—</div></div>' +
        '<div class="tp-cell tp-gearstatus tp-cell-idle"><div class="k" data-i18n="dashboard.widget.tripPrep.gearCheck">Gear Status</div><div class="v" data-bind="tp-gearcheck">—</div></div>' +
      '</div>',
      'featured trip-prep-widget tp-widget-shell',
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

  // Stamp a text value into every slot element with `data-bind="<key>"`.
  // Production slots (real HTMLElement) expose `querySelectorAll` natively.
  // Test mocks mirror the API — see TripPrepWidget.tests.js#buildMockSlot().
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
    if (fillEl && fillEl.style) fillEl.style.width = pct + '%';
    setBind(slotEl, 'tp-progress-pct', gc.total > 0 ? (gc.packed + '/' + gc.total + ' packed (' + pct + '%)') : '0 packed');

    // Active-line fields (Day pill + trip name).
    var tripName = draft ? (draft.destination ? (draft.origin ? draft.origin + ' → ' + draft.destination : draft.destination) : (draft.origin || draft.activity || 'Active Trip')) : 'Active Trip';
    setBind(slotEl, 'tp-day', 'Day 1');
    setBind(slotEl, 'tp-active-name', tripName);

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

    // Gear check alert — swaps cell tint to warning via `.tp-attention` (new in reskin).
    var needsAttention = Math.max(0, gc.total - gc.packed);
    setBind(slotEl, 'tp-gearcheck', needsAttention > 0 ? (needsAttention + ' items need attention') : 'All set');
    if (needsAttention > 0) {
      var gearCell = slotEl.querySelector('#tp-gearcell');
      if (gearCell && gearCell.classList) gearCell.classList.add('tp-attention');
    }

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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTripPrepWidget, unmountTripPrepWidget };
