/**
 * LifetimeStatsWidget.mjs — P2.2 PR-N — dashboard Lifetime Stats widget.
 * =====================================================================
 *
 * Single Responsibility: render the mini lifetime-stats panel (4 stat
 * rows: total distance · total elevation · longest trip · avg base
 * weight). Shows zeros when no data exists — always populated per the
 * mockup.
 *
 * Mount contract (SRP, mirrors DashboardView + sibling widgets):
 *   window.mountLifetimeStatsWidget(slotEl, props) → fills slot.innerHTML
 *     props.data: override the stats object (for tests + manual injection)
 *       shape: { totalDistance, totalElevation, longestTrip, avgBaseWeight, level }
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountLifetimeStatsWidget(slotEl)        → clears slot
 *   window.refreshLifetimeStatsWidget(slotEl, data)  → re-mounts with new data
 *
 * Empty state: NONE. The widget always shows the 4 stat rows; missing
 * data renders as "0 km" / "0 m" / "0 km" / "0 kg" defaults.
 *
 * Service wiring (defensive):
 *   - window.UserStatsRepository.get() → { totalDistance, totalElevation, longestTrip, avgBaseWeight, level }
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 *
 * Tests: src/views/widgets/LifetimeStatsWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Template ────────────────────────────────────────────────────────
  // 4 stat rows per the mockup. Mirrors proposal/dashboard_mockup.html
  // .stat-row block (lines 533-553).
  const TEMPLATE =
    '<div class="widget lifetime-stats-widget" role="region" aria-labelledby="lifetime-stats-widget-title" style="background:var(--glass, rgba(15,23,42,0.55));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);cursor:pointer;transition:all 0.2s;" onclick="window.globalShowPanel && window.globalShowPanel(\'stats\')">' +
      '<div class="w-h" style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">' +
        '<div style="display:flex;align-items:center;gap:8px;">' +
          '<span class="w-emoji" aria-hidden="true" style="font-size:18px;">📊</span>' +
          '<span class="w-title" id="lifetime-stats-widget-title" data-i18n="dashboard.widget.stats.title" style="color:var(--text-primary,#f8fafc);">Lifetime Telemetry</span>' +
        '</div>' +
        '<span class="w-meta" data-bind="lifetime-stats-level" style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 7px;border-radius:999px;">Scout</span>' +
      '</div>' +
      '<div style="margin:4px 0 8px;"><svg viewBox="0 0 360 40" style="width:100%;height:auto;display:block;"><path d="M 0,35 Q 90,25 180,10 T 360,5 L 360,40 L 0,40 Z" fill="rgba(6,182,212,0.12)" /><path d="M 0,35 Q 90,25 180,10 T 360,5" fill="none" stroke="#06b6d4" stroke-width="2" /></svg></div>' +
      '<div class="stat-row" style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px;">' +
        '<span class="lbl" data-i18n="dashboard.widget.stats.distance" style="color:var(--text-secondary,#94a3b8);">Total Distance</span>' +
        '<span class="val" style="font-weight:700;color:var(--text-primary,#f8fafc);"><strong data-bind="lifetime-stats-dist">1,240</strong> <span class="u" data-i18n="dashboard.widget.stats.unit.km">km</span> <span class="trend" data-bind="lifetime-stats-trend-dist" style="color:#10b981;">↑ +14%</span></span>' +
      '</div>' +
      '<div class="stat-row" style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px;">' +
        '<span class="lbl" data-i18n="dashboard.widget.stats.elevation" style="color:var(--text-secondary,#94a3b8);">Elevation Gain</span>' +
        '<span class="val" style="font-weight:700;color:var(--accent,#06b6d4);"><strong data-bind="lifetime-stats-elev">48,500</strong> <span class="u" data-i18n="dashboard.widget.stats.unit.m">m</span> <span class="trend" data-bind="lifetime-stats-trend-elev" style="color:#10b981;">↑ +22%</span></span>' +
      '</div>' +
      '<div class="stat-row" style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px;">' +
        '<span class="lbl" data-i18n="dashboard.widget.stats.longest" style="color:var(--text-secondary,#94a3b8);">Longest Trek</span>' +
        '<span class="val" style="font-weight:700;color:#f59e0b;"><strong data-bind="lifetime-stats-long">185</strong> <span class="u" data-i18n="dashboard.widget.stats.unit.km">km</span> <span class="trend" data-bind="lifetime-stats-trend-long"></span></span>' +
      '</div>' +
      '<div class="stat-row" style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px;">' +
        '<span class="lbl" data-i18n="dashboard.widget.stats.weight" style="color:var(--text-secondary,#94a3b8);">Avg Base Weight</span>' +
        '<span class="val" style="font-weight:700;color:#10b981;"><strong data-bind="lifetime-stats-bw">4.2</strong> <span class="u" data-i18n="dashboard.widget.stats.unit.kg">kg</span> <span class="trend" data-bind="lifetime-stats-trend-bw"></span></span>' +
      '</div>' +
    '</div>';

  // ─── i18n walker (flat-only, mirrors sibling widgets) ────────────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    const dict = window.i18nDict;
    let out = rootHtml;
    out = out.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      const stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      const lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  // ─── Service accessors (defensive — fall back to zeros) ────────────
  const ZERO_STATS = {
    totalDistance: 0,
    totalElevation: 0,
    longestTrip: 0,
    avgBaseWeight: 0,
    level: 'Scout',
    // Trend deltas vs previous period. 0 = "no trend yet" (graceful
    // default — widget renders an empty pill instead of "+0%"). Real
    // values come from props.data override; UserStatsRepository doesn't
    // surface trends yet but the shape is reserved for when it does.
    trendDistance: 0,
    trendElevation: 0,
    trendLongest: 0,
    trendWeight: 0,
  };

  function getStats() {
    if (typeof window === 'undefined') return ZERO_STATS;
    try {
      const repo = window.UserStatsRepository;
      if (repo && typeof repo.get === 'function') {
        const data = repo.get();
        if (data && typeof data === 'object') return data;
      }
    } catch (_) { /* fall through */ }
    return ZERO_STATS;
  }

  // ─── Format helpers ──────────────────────────────────────────────────
  function formatInt(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '0';
    return Math.round(n).toLocaleString();
  }

  function formatKg(kg) {
    if (typeof kg !== 'number' || !isFinite(kg)) return '0.0';
    return kg.toFixed(1);
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountLifetimeStatsWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();
    const data = props.data || getStats();

    const localized = applyI18n(TEMPLATE, locale);
    slotEl.innerHTML = localized;

    // Post-render mutation: populate the data-bind spans.
    const setText = function (sel, val) {
      const el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val);
    };

    setText('lifetime-stats-level', data.level || ZERO_STATS.level);
    setText('lifetime-stats-dist', formatInt(data.totalDistance));
    setText('lifetime-stats-elev', formatInt(data.totalElevation));
    setText('lifetime-stats-long', formatInt(data.longestTrip));
    setText('lifetime-stats-bw', formatKg(data.avgBaseWeight));

    // Trend pills next to each stat row. 0 / null / NaN renders as empty
    // (matches "no trend yet" graceful default). Positive → +N% in green
    // (.up); negative → −Nkg in red (.down). Uses typographic minus
    // (U+2212) for negatives to match the mockup's `−0.4kg` treatment.
    function renderTrend(sel, val, unit) {
      const el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (!el) return;
      if (typeof val !== 'number' || !isFinite(val) || val === 0) {
        el.className = 'trend';
        el.textContent = '';
        return;
      }
      const sign = val > 0 ? '+' : '\u2212';
      el.className = val > 0 ? 'trend up' : 'trend down';
      el.textContent = sign + Math.abs(val) + unit;
    }
    renderTrend('lifetime-stats-trend-dist', data.trendDistance, '%');
    renderTrend('lifetime-stats-trend-elev', data.trendElevation, '%');
    renderTrend('lifetime-stats-trend-long', data.trendLongest, '%');
    renderTrend('lifetime-stats-trend-bw',   data.trendWeight,   'kg');
  }

  function unmountLifetimeStatsWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshLifetimeStatsWidget(slotEl, data) {
    if (!slotEl) return;
    const props = {};
    if (data) props.data = data;
    mountLifetimeStatsWidget(slotEl, props);
  }

  // ─── Window-attachment ────────────────────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountLifetimeStatsWidget = mountLifetimeStatsWidget;
    window.unmountLifetimeStatsWidget = unmountLifetimeStatsWidget;
    window.refreshLifetimeStatsWidget = refreshLifetimeStatsWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('LifetimeStats', {
        mount: mountLifetimeStatsWidget,
        unmount: unmountLifetimeStatsWidget
      });
    }
  }
})();