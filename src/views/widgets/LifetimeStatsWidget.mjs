/**
 * LifetimeStatsWidget.mjs — dashboard Lifetime Stats widget.
 * =========================================================
 * Visual mini stats panel with:
 *   - Sparkline area chart
 *   - 4 stat rows with trend pills
 *   - Level badge
 *
 * Mount contract:
 *   window.mountLifetimeStatsWidget(slotEl, props)
 *   window.unmountLifetimeStatsWidget(slotEl)
 *   window.refreshLifetimeStatsWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // ── Self-contained widget CSS ─────────────────────────────────────
  var LIFETIME_CSS = ''
    + '.widget.lifetime-stats-widget .w-h .w-title{color:var(--palette-cyan,#06b6d4)}'
    + '.stat-row{display:flex;justify-content:space-between;align-items:baseline;padding:8px 12px;border-bottom:1px dashed rgba(255,255,255,0.06);transition:background 0.15s ease,box-shadow 0.15s ease,border-radius 0.15s ease}'
    + '.stat-row:last-child{border-bottom:none}'
    + '.stat-row:hover{background:rgba(6,182,212,0.06);box-shadow:inset 3px 0 0 rgba(6,182,212,0.55);border-radius:6px}'
    + '.stat-row .lbl{font-size:11px;color:var(--text-secondary,#94a3b8);font-weight:600;letter-spacing:0.2px}'
    + '.stat-row .val{display:inline-flex;align-items:baseline;gap:4px}'
    + '.stat-row .val strong{font-family:Sora,sans-serif;font-weight:850;font-size:16px;color:var(--text-primary,#f8fafc);letter-spacing:-0.2px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on}'
    + '.stat-row .val .u{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:700;text-transform:uppercase;letter-spacing:0.5px}'
    + '.ls-mini-cell{display:flex;flex-direction:column;align-items:center;gap:1px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:4px 10px}'
    + '.ls-mini-cell strong{font-family:Sora,sans-serif;font-weight:850;font-size:13px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on}'
    + '.ls-mini-cell small{font-size:8px;color:var(--text-tertiary,#64748b);font-weight:700;text-transform:uppercase;letter-spacing:0.4px}'
    + '.ls-mini-level{flex-direction:row;gap:4px;margin-left:auto;color:var(--accent,#06b6d4);font-weight:800;font-size:10px;padding:6px 10px}';

  var ZERO_STATS = {
    totalDistance: 0,
    totalElevation: 0,
    longestTrip: 0,
    avgBaseWeight: 0,
    level: 'Scout',
    trendDistance: 0,
    trendElevation: 0,
    trendLongest: 0,
    trendWeight: 0,
  };

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    var out = rootHtml;
    out = out.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function getStats() {
    if (typeof window === 'undefined') return ZERO_STATS;
    try {
      var repo = window.UserStatsRepository;
      if (repo && typeof repo.get === 'function') {
        var data = repo.get();
        if (data && typeof data === 'object') return data;
      }
    } catch (_) {}
    return ZERO_STATS;
  }

  function formatInt(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '0';
    return Math.round(n).toLocaleString();
  }

  function formatKg(kg) {
    if (typeof kg !== 'number' || !isFinite(kg)) return '0.0';
    return kg.toFixed(1);
  }

  function renderTrend(sel, val, unit) {
    var el = document.querySelector('[data-bind="' + sel + '"]');
    if (!el) return;
    if (typeof val !== 'number' || !isFinite(val) || val === 0) {
      el.className = 'trend';
      el.textContent = '';
      return;
    }
    var sign = val > 0 ? '+' : '\u2212';
    el.className = val > 0 ? 'trend up' : 'trend down';
    el.textContent = sign + Math.abs(val) + unit;
  }

  var TEMPLATE = (function () {
    var h = window.BaseWidget.header('📊', 'Lifetime Telemetry',
      '<span data-bind="lifetime-stats-level" style="color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);padding:2px 8px;border-radius:999px;font-size:9px;font-weight:800;">Scout</span>',
      { titleId: 'lifetime-stats-widget-title', i18nKey: 'widget.title.lifetimeTelemetry' });
    return '<style>' + LIFETIME_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview ls-mini" style="gap:6px;">' +
        '<span class="ls-mini-cell"><strong data-bind="lifetime-stats-mini-dist">0</strong><small>km</small></span>' +
        '<span class="ls-mini-cell"><strong data-bind="lifetime-stats-mini-elev">0</strong><small>m</small></span>' +
        '<span class="ls-mini-cell ls-mini-level" data-bind="lifetime-stats-mini-level">Scout</span>' +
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
      '</div>',
      'lifetime-stats-widget',
      { labelledBy: 'lifetime-stats-widget-title', style: 'cursor:pointer;', onclick: "window.globalShowPanel && window.globalShowPanel('stats')" }
    );
  })();

  function mountLifetimeStatsWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();
    var data = props.data || getStats();

    var localized = applyI18n(TEMPLATE, locale);
    slotEl.innerHTML = localized;

    var setText = function (sel, val) {
      var el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val);
    };

    setText('lifetime-stats-level', data.level || ZERO_STATS.level);
    setText('lifetime-stats-dist', formatInt(data.totalDistance));
    setText('lifetime-stats-elev', formatInt(data.totalElevation));
    setText('lifetime-stats-long', formatInt(data.longestTrip));
    setText('lifetime-stats-bw', formatKg(data.avgBaseWeight));
    setText('lifetime-stats-mini-dist', formatInt(data.totalDistance));
    setText('lifetime-stats-mini-elev', formatInt(data.totalElevation));
    setText('lifetime-stats-mini-level', data.level || ZERO_STATS.level);

    renderTrend('lifetime-stats-trend-dist', data.trendDistance, '%');
    renderTrend('lifetime-stats-trend-elev', data.trendElevation, '%');
    renderTrend('lifetime-stats-trend-long', data.trendLongest, '%');
    renderTrend('lifetime-stats-trend-bw', data.trendWeight, 'kg');
  }

  function unmountLifetimeStatsWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshLifetimeStatsWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data) props.data = data;
    mountLifetimeStatsWidget(slotEl, props);
  }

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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountLifetimeStatsWidget, refreshLifetimeStatsWidget, unmountLifetimeStatsWidget };
