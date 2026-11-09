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
    // No decorative "pulse" bars: their heights were hard-coded, so they read
    // as a chart of data the widget never had (user request: do not show
    // placeholders). Only real aggregates are painted now.
    + '.ls-hero{display:flex;align-items:center;gap:14px;padding:8px 4px 12px}'
    + '.ls-ring{position:relative;width:92px;height:92px;flex:0 0 92px;filter:drop-shadow(0 0 12px rgba(6,182,212,.16))}'
    + '.ls-ring svg{width:100%;height:100%;display:block;transform:rotate(-90deg)}'
    + '.ls-ring-track,.ls-ring-fill{fill:none;stroke-width:8}'
    + '.ls-ring-track{stroke:rgba(255,255,255,.08)}'
    + '.ls-ring-fill{stroke:#06b6d4;stroke-linecap:round;stroke-dasharray:251.2;stroke-dashoffset:251.2;animation:lsRingDraw 1.1s cubic-bezier(.22,1,.36,1) .15s forwards}'
    + '.ls-ring-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1}'
    + '.ls-ring-level{font-family:Sora,sans-serif;font-size:11px;font-weight:850;color:var(--text-primary,#f8fafc);max-width:76px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.ls-ring-caption{font-size:8px;color:var(--text-tertiary,#64748b);font-weight:700;text-transform:uppercase;letter-spacing:.6px;margin-top:4px}'
    + '.ls-hero-copy{min-width:0;flex:1}'
    + '.ls-hero-kicker{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:800;letter-spacing:1.1px;text-transform:uppercase}'
    + '.ls-hero-total{display:flex;align-items:baseline;gap:5px;margin-top:3px}'
    + '.ls-hero-total strong{font-family:Sora,sans-serif;font-size:25px;line-height:1;font-weight:900;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums}'
    + '.ls-hero-total span{font-size:10px;color:var(--text-secondary,#94a3b8);font-weight:800;text-transform:uppercase}'
    + '.ls-hero-sub{font-size:10px;color:var(--text-secondary,#94a3b8);line-height:1.35;margin-top:5px}'
    + '.ls-hero-total[hidden],.ls-hero-sub[hidden],.ls-ring[hidden]{display:none!important}'
    // One honest empty state replaces the ring/headline/zero grid for a reader
    // who has not logged a trip yet (user request: no placeholder data).
    + '.ls-empty{padding:10px 4px 14px}'
    + '.ls-empty[hidden]{display:none!important}'
    + '.ls-empty-title{font-family:Sora,sans-serif;font-size:14px;font-weight:850;color:var(--text-primary,#f8fafc)}'
    + '.ls-empty-desc{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;margin-top:3px}'
    + '.ls-mini-empty{font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8)}'
    + '.ls-mini-empty[hidden],.ls-mini-level[hidden],.ls-mini-dist[hidden]{display:none!important}'
    + '.ls-mini-preview{display:none;align-items:center;gap:10px;padding:6px 4px}'
    + '.ls-mini-level{font-size:9px;font-weight:800;color:var(--accent,#06b6d4);background:rgba(6,182,212,.12);padding:2px 8px;border-radius:999px;white-space:nowrap}'
    + '.ls-mini-dist{font-family:Sora,sans-serif;font-size:14px;font-weight:900;color:var(--text-primary,#f8fafc)}'
    + '.ls-mini-unit{font-size:9px;color:var(--text-secondary,#94a3b8);font-weight:800;text-transform:uppercase;margin-left:2px}'
    + '[data-widget-state="mini"] .ls-hero,[data-widget-state="mini"] .ls-metrics,[data-widget-state="mini"] .ls-empty{display:none!important}'
    + '[data-widget-state="mini"] .ls-mini-preview{display:flex!important}'
    + '.ls-metrics{margin-top:6px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}'
    + '.ls-metrics[hidden]{display:none!important}'
    // Key stats disclosure (user request: the four metric tiles collapse, the
    // choice persists, and a first visit starts closed). A real <button> so
    // Enter/Space work; the chevron is the only decoration it needs.
    + '.ls-metrics-toggle{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;margin:10px 0 0;padding:8px 10px;min-height:44px;border:1px solid rgba(255,255,255,.07);border-radius:10px;background:rgba(255,255,255,.03);color:var(--text-secondary,#94a3b8);font-family:inherit;font-size:10px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;cursor:pointer}'
    + '.ls-metrics-toggle:hover{border-color:rgba(6,182,212,.28);background:rgba(6,182,212,.07);color:var(--text-primary,#f8fafc)}'
    + '.ls-metrics-toggle:focus-visible{outline:2px solid #06b6d4;outline-offset:2px}'
    + '.ls-metrics-toggle .ls-metrics-chev{font-size:9px;opacity:.6;transition:transform .18s ease}'
    + '.ls-metrics-toggle[aria-expanded="true"] .ls-metrics-chev{transform:rotate(180deg)}'
    + '.ls-metrics-toggle[hidden]{display:none!important}'
    + '[data-widget-state="mini"] .ls-metrics-toggle{display:none!important}'
    + '.ls-metric{position:relative;min-width:0;padding:9px 10px;border:1px solid rgba(255,255,255,.07);border-radius:10px;background:linear-gradient(145deg,rgba(255,255,255,.045),rgba(255,255,255,.018));overflow:hidden;animation:lsMetricIn .5s ease both}'
    + '.ls-metric:nth-child(2){animation-delay:.08s}.ls-metric:nth-child(3){animation-delay:.16s}'
    + '.ls-metric::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:var(--ls-metric-accent,#06b6d4);transform:scaleX(.28);transform-origin:left;transition:transform .35s ease}'
    + '.ls-metric:hover{border-color:rgba(6,182,212,.28);background:rgba(6,182,212,.07)}.ls-metric:hover::after{transform:scaleX(1)}'
    + '.ls-metric-label{font-size:8px;color:var(--text-tertiary,#64748b);font-weight:800;text-transform:uppercase;letter-spacing:.6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.ls-metric-value{display:flex;align-items:baseline;gap:3px;margin-top:3px}'
    + '.ls-metric-value strong{font-family:Sora,sans-serif;font-size:16px;line-height:1;font-weight:900;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums}'
    + '.ls-metric-value .u{font-size:9px;color:var(--text-secondary,#94a3b8);font-weight:800;text-transform:uppercase}'
    + '.ls-metric .trend{margin-left:auto;font-size:9px;font-weight:850;color:var(--success,#10b981);white-space:nowrap}'
    + '.ls-metric .trend[hidden]{display:none!important}'
    + '.ls-metric .trend.down{color:var(--warning,#f59e0b)}'
    + '@keyframes lsRingDraw{to{stroke-dashoffset:var(--ls-ring-offset,108)}}'
    + '@keyframes lsMetricIn{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}'
    + '@media (max-width:360px){.ls-hero{gap:9px}.ls-ring{width:78px;height:78px;flex-basis:78px}.ls-hero-total strong{font-size:22px}.ls-metric{padding:8px}.ls-metrics{grid-template-columns:1fr}}'
    + '@media (prefers-reduced-motion:reduce){.ls-ring-fill,.ls-metric{animation:none!important}.ls-ring-fill{stroke-dashoffset:var(--ls-ring-offset,108)}.ls-metric,.ls-metric::after{transition:none!important}}'
    + '@media (prefers-reduced-motion:reduce){.ls-metrics-toggle .ls-metrics-chev{transition:none!important}}';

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

  // Persisted expansion of the Key stats tiles. Key `td_ls_metrics_open`,
  // shape { expanded: boolean }, owner: this widget (nobody else reads or
  // writes it). An ABSENT or unreadable record answers false — the tiles ship
  // COLLAPSED, so a first visit shows the widget's headline and level ring, not
  // four more numbers (user request). Removal: drop the key with the toggle.
  var METRICS_KEY = 'td_ls_metrics_open';
  function readMetricsOpen() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      var raw = window.localStorage.getItem(METRICS_KEY);
      if (!raw) return false;
      var parsed = JSON.parse(raw);
      return !!(parsed && typeof parsed === 'object' && parsed.expanded === true);
    } catch (_) { return false; }
  }
  function writeMetricsOpen(open) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(METRICS_KEY, JSON.stringify({ expanded: !!open }));
    } catch (_) { /* private mode / quota — the in-DOM state still holds */ }
  }

  function renderTrend(root, sel, val, unit, locale) {
    var el = root && typeof root.querySelector === 'function'
      ? root.querySelector('[data-bind="' + sel + '"]')
      : null;
    if (!el) return;

    // A zero trend is not "No change" — with fewer than two periods there is
    // nothing to compare, so the badge is HIDDEN instead of asserting a
    // placeholder (user request: do not show placeholders).
    if (!(typeof val === 'number' && isFinite(val) && val !== 0)) {
      el.className = 'trend';
      el.textContent = '';
      if (typeof el.setAttribute === 'function') el.setAttribute('hidden', '');
      if (typeof el.removeAttribute === 'function') el.removeAttribute('aria-label');
      return;
    }
    if (typeof el.removeAttribute === 'function') el.removeAttribute('hidden');

    var trendKey = val > 0
      ? 'dashboard.widget.stats.trend.increase'
      : 'dashboard.widget.stats.trend.decrease';
    var sign = val > 0 ? '+' : '\u2212';
    var trendValue = sign + Math.abs(val) + unit;
    el.className = val > 0 ? 'trend up' : 'trend down';
    el.textContent = trendValue;

    var dict = typeof window !== 'undefined' && window.i18nDict;
    var entry = dict && dict[trendKey];
    var label = entry && (entry[locale] || entry.en);
    if (label) {
      label = label.replace('{value}', trendValue).replace('{unit}', unit);
    } else {
      label = trendValue ? 'Trend ' + trendValue : 'No change';
    }
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-label', label);
  }

  var TEMPLATE = (function () {
    // No level chip in the header: the ring already names the level, and a
    // second copy in the chrome was the duplication (user request).
    var h = window.BaseWidget.header('📊', 'Lifetime Telemetry', '',
      { titleId: 'lifetime-stats-widget-title', i18nKey: 'widget.title.lifetimeTelemetry' });
    return '<style>' + LIFETIME_CSS + '</style>' + window.BaseWidget.container(
      h +
      '<div class="widget-mini-preview ls-mini-preview" aria-hidden="true">' +
        '<span class="ls-mini-level" data-bind="lifetime-stats-mini-level">Scout</span>' +
        '<span class="ls-mini-dist"><strong data-bind="lifetime-stats-mini-dist">0</strong><span class="ls-mini-unit" data-i18n="dashboard.widget.stats.unit.kmLogged">km logged</span></span>' +
        '<span class="ls-mini-empty" data-bind="lifetime-stats-mini-empty" data-i18n="panel.stats.noTrips" hidden>No trips yet</span>' +
      '</div>' +
      '<div class="ls-hero">' +
        '<div class="ls-ring" data-bind="lifetime-stats-ring-visual" aria-hidden="true">' +
          '<svg viewBox="0 0 100 100"><circle class="ls-ring-track" cx="50" cy="50" r="40"></circle><circle class="ls-ring-fill" data-bind="lifetime-stats-ring" cx="50" cy="50" r="40"></circle></svg>' +
          '<div class="ls-ring-center"><span class="ls-ring-level" data-bind="lifetime-stats-ring-level">Scout</span><span class="ls-ring-caption" data-i18n="dashboard.widget.stats.level">level</span></div>' +
        '</div>' +
        '<div class="ls-hero-copy"><div class="ls-hero-kicker" data-i18n="dashboard.widget.stats.pulseKicker">Lifetime expedition pulse</div><div class="ls-hero-total" data-bind="lifetime-stats-hero-total"><strong data-bind="lifetime-stats-hero-dist">0</strong><span data-i18n="dashboard.widget.stats.unit.kmLogged">km logged</span></div><div class="ls-hero-sub" data-bind="lifetime-stats-hero-sub" data-i18n="dashboard.widget.stats.pulseSub">Keep moving — every trip adds to your trail record.</div></div>' +
      '</div>' +
      '<div class="ls-empty" data-bind="lifetime-stats-empty" hidden><div class="ls-empty-title" data-i18n="panel.stats.noTrips">No trips yet</div><div class="ls-empty-desc" data-i18n="panel.stats.noTripsDesc">Log your first trip to see lifetime stats.</div></div>' +
      '<button type="button" class="ls-metrics-toggle" data-bind="ls-metrics-toggle" aria-expanded="false" aria-controls="ls-metrics-body">' +
        '<span data-i18n="dashboard.widget.stats.keyStats">Key stats</span>' +
        '<span class="ls-metrics-chev" aria-hidden="true">▾</span>' +
      '</button>' +
      '<div class="ls-metrics" id="ls-metrics-body" data-bind="ls-metrics-body" hidden>' +
        '<div class="ls-metric" style="--ls-metric-accent:#06b6d4"><div class="ls-metric-label" data-i18n="dashboard.widget.stats.elevation">Elevation Gain</div><div class="ls-metric-value"><strong data-bind="lifetime-stats-elev">0</strong><span class="u" data-i18n="dashboard.widget.stats.unit.m">m</span><span class="trend" role="img" data-bind="lifetime-stats-trend-elev"></span></div></div>' +
        '<div class="ls-metric" style="--ls-metric-accent:#f59e0b"><div class="ls-metric-label" data-i18n="dashboard.widget.stats.longest">Longest Trek</div><div class="ls-metric-value"><strong data-bind="lifetime-stats-long">0</strong><span class="u" data-i18n="dashboard.widget.stats.unit.km">km</span><span class="trend" role="img" data-bind="lifetime-stats-trend-long"></span></div></div>' +
        '<div class="ls-metric" style="--ls-metric-accent:#10b981"><div class="ls-metric-label" data-i18n="dashboard.widget.stats.weight">Avg Base Weight</div><div class="ls-metric-value"><strong data-bind="lifetime-stats-bw">0.0</strong><span class="u" data-i18n="dashboard.widget.stats.unit.kg">kg</span><span class="trend" role="img" data-bind="lifetime-stats-trend-bw"></span></div></div>' +
      '</div>',
      'lifetime-stats-widget',
      { labelledBy: 'lifetime-stats-widget-title', style: 'cursor:pointer;' }
    );
  })();

  function mountLifetimeStatsWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var locale = props.locale || detectLocale();
    var data = props.data || getStats();

    var localized = applyI18n(TEMPLATE, locale);
    slotEl.innerHTML = localized;

    // Open the FULL Stats view on tap — wired here instead of an inline
    // onclick attribute (no inline handlers, AGENTS.md §3.6 / audit 4.1).
    // globalShowPanel mounts the sheet's condensed view first, so the wrapper
    // is promoted to .fullscreen the same way the panel's own "Open Full
    // Stats" CTA does: the card is a summary, and a tap should land on the
    // details, not on a second condensed summary (user request).
    var root = slotEl.querySelector('.lifetime-stats-widget');
    if (root) {
      root.addEventListener('click', function () {
        var opened = false;
        try {
          if (typeof window.globalShowPanel === 'function') opened = window.globalShowPanel('stats');
        } catch (_) { opened = false; }
        if (opened === false) return;
        var revealFull = function () {
          try {
            var wrapper = (typeof document !== 'undefined' && document && typeof document.querySelector === 'function')
              ? document.querySelector('.rail-sheet-wrapper') : null;
            if (wrapper && wrapper.classList) wrapper.classList.add('fullscreen');
          } catch (_) { /* the sheet may not be mounted yet — the retry below */ }
        };
        // The sheet mounts on a later task; give it two chances to paint
        // (same 350ms allowance the shared Open-Full wiring uses).
        setTimeout(revealFull, 60);
        setTimeout(revealFull, 400);
      });
    }

    // Key stats disclosure: the stored choice is applied on mount, and a press
    // toggles + persists it. The card itself opens the Stats panel on click, so
    // the toggle consumes its own press — otherwise expanding the numbers
    // would also navigate away from them.
    var metricsBtn = slotEl.querySelector('[data-bind="ls-metrics-toggle"]');
    var metricsBody = slotEl.querySelector('[data-bind="ls-metrics-body"]');
    var metricsOpen = readMetricsOpen();
    var applyMetricsOpen = function (open) {
      if (metricsBtn && typeof metricsBtn.setAttribute === 'function') {
        metricsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      if (!metricsBody) return;
      if (open) {
        if (typeof metricsBody.removeAttribute === 'function') metricsBody.removeAttribute('hidden');
        else metricsBody.hidden = false;
      } else if (typeof metricsBody.setAttribute === 'function') {
        metricsBody.setAttribute('hidden', '');
      } else {
        metricsBody.hidden = true;
      }
    };
    applyMetricsOpen(metricsOpen);
    if (metricsBtn && typeof metricsBtn.addEventListener === 'function') {
      metricsBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        metricsOpen = !metricsOpen;
        applyMetricsOpen(metricsOpen);
        writeMetricsOpen(metricsOpen);
      });
    }

    var setText = function (sel, val) {
      var el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val);
    };

    // Each number has ONE bind. The hero headline and the mini preview used to
    // share `lifetime-stats-mini-dist`, so querySelector only ever updated the
    // hidden mini copy and the visible headline stayed at 0.
    setText('lifetime-stats-hero-dist', formatInt(data.totalDistance));
    setText('lifetime-stats-mini-dist', formatInt(data.totalDistance));
    setText('lifetime-stats-elev', formatInt(data.totalElevation));
    setText('lifetime-stats-long', formatInt(data.longestTrip));
    setText('lifetime-stats-bw', formatKg(data.avgBaseWeight));
    setText('lifetime-stats-ring-level', data.level || ZERO_STATS.level);
    setText('lifetime-stats-mini-level', data.level || ZERO_STATS.level);

    renderTrend(slotEl, 'lifetime-stats-trend-elev', data.trendElevation, '%', locale);
    renderTrend(slotEl, 'lifetime-stats-trend-long', data.trendLongest, '%', locale);
    renderTrend(slotEl, 'lifetime-stats-trend-bw', data.trendWeight, 'kg', locale);

    // ── Real data, or ONE honest empty state ──────────────────────────────
    // A reader with no trips used to get a ring at a made-up 8%, a "0 km
    // logged" headline and a grid of zeroes beside the empty wording. The
    // aggregate is the only source of truth here, so no-data hides the
    // placeholder chrome and shows the empty copy alone (user request).
    var tripsCount = Number(data.tripsCount) || 0;
    var hasData = tripsCount > 0
      || Number(data.totalDistance) > 0
      || Number(data.totalElevation) > 0
      || Number(data.longestTrip) > 0;
    var setShown = function (sel, shown) {
      var el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (!el) return;
      if (shown) {
        if (typeof el.removeAttribute === 'function') el.removeAttribute('hidden');
        else el.hidden = false;
      } else if (typeof el.setAttribute === 'function') {
        el.setAttribute('hidden', '');
      } else {
        el.hidden = true;
      }
    };
    setShown('lifetime-stats-ring-visual', hasData);
    setShown('lifetime-stats-hero-total', hasData);
    setShown('lifetime-stats-hero-sub', hasData);
    setShown('lifetime-stats-empty', !hasData);
    setShown('ls-metrics-toggle', hasData);
    setShown('lifetime-stats-mini-level', hasData);
    setShown('lifetime-stats-mini-dist', hasData);
    setShown('lifetime-stats-mini-empty', !hasData);
    if (!hasData && metricsBody && typeof metricsBody.setAttribute === 'function') {
      // The stored disclosure choice is irrelevant when there is nothing to
      // disclose — keep the grid shut.
      metricsBody.setAttribute('hidden', '');
    }

    var ring = slotEl.querySelector('[data-bind="lifetime-stats-ring"]');
    if (ring && ring.style && typeof ring.style.setProperty === 'function' && hasData) {
      var progress = Math.min(1, Math.max(0, tripsCount / 50));
      ring.style.setProperty('--ls-ring-offset', String(251.2 * (1 - progress)));
    }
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
