/**
 * ForecastFullWidget.mjs — full Forecast inspector panel.
 * ===================================================================
 *
 * Renders the complete multi-day weather forecast in the right
 * inspector panel (opened by clicking the Forecast dashboard widget).
 * Layout follows the finalized proposal (proposal/forecast-full-panel-
 * mockup.html), adapted to real server data:
 *   - Location selector + ambient "now" strip (collapses on Today, where
 *     the hero already shows current-day conditions)
 *   - 5-day tab strip (trip days keep the green tint + legend; the old
 *     backpack chip was removed by user request)
 *   - Selected-day hero + hazard section (only when alerts exist)
 *   - Day Telemetry shell: 2×2 grid of metrics the server really provides
 *     (rain / wind+gusts / humidity / cloud cover) + sunrise/sunset meta
 *   - Hourly Telemetry shell: scrollable strip with a right-edge chevron
 *   - Temperature Trend Curve shell: degree-labeled gridlines + hourly-temp
 *     curve + day high/low dots + legend
 *   - Day Telemetry / Hourly Telemetry / Temperature Trend Curve are each
 *     collapsible via their header (real button inside the h2)
 *
 * Mount contract:
 *   window.mountForecastFull(slotEl, props)
 *   window.unmountForecastFull(slotEl)
 *
 * props.weather — optional pre-fetched weather data ({ days: [...] }).
 * When absent, fetches via cachedRpc('getWeatherForecast') using the
 * home location (globalLocationStore / user_location_coords).
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

import { _buildDemoWeather, _readTripWindow } from '/js/widgets/ForecastWidget.mjs';
import { forecastDayHazard } from '/js/widgets/WeatherTimelineWidget.mjs';

  'use strict';

  // ─── Self-contained widget CSS — design tokens only ───────────
  // Mirrors the finalized mockup chrome: bordered rounded module shells,
  // raised inner cards, 10px+ aux text, cyan/amber/blue accents. App CSS
  // variables are preferred with mockup-faithful fallback values.
  var FCF_CSS = ''
    + '.fcf-stack{display:flex;flex-direction:column;gap:14px;min-width:0;}'
    // ── Location pills (user request): horizontal scrollable pill grid of
    // the trip's available locations — base + draft waypoints/camps. Each
    // pill is a real button; the base pill owns the fetched forecast.
    + '.fcf-loc-pills{display:flex;align-items:center;gap:6px;overflow-x:auto;padding:2px 1px 4px;scrollbar-width:thin;}'
    // margin:0;width:auto;box-sizing — neutralize the legacy unscoped
    // _forms.css `button { width:100%; padding:20px; margin-top:25px }` leak
    // (AGENTS.md §5.2) that would push the pills down + stretch them.
    + '.fcf-loc-pill{flex:0 0 auto;margin:0;width:auto;box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;padding:6px 11px;border:1px solid rgba(148,163,184,0.22);border-radius:999px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-family:Sora,sans-serif;font-weight:800;font-size:10.5px;cursor:pointer;transition:all 0.18s ease;white-space:nowrap;}'
    + '.fcf-loc-pill:hover{color:var(--text-primary,#f8fafc);border-color:rgba(6,182,212,0.4);background:rgba(6,182,212,0.08);}'
    + '.fcf-loc-pill:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.fcf-loc-pill[aria-pressed="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.14);color:var(--text-primary,#f8fafc);box-shadow:0 2px 8px rgba(6,182,212,0.2);}'
    // ── Header meta badge: Updated time / no-weather-for-location state ──
    + '.fcf-meta-status{font:800 9.5px var(--font-mono,monospace);letter-spacing:0.02em;}'
    + '.fcf-meta-nodata{font:800 9.5px var(--font-mono,monospace);letter-spacing:0.02em;color:var(--warning,#f59e0b)!important;background:rgba(245,158,11,0.14)!important;border-color:rgba(245,158,11,0.4)!important;}'
    // ── Header ↻ refresh button (user request) ──
    // The app-wide refresh glyph is ↻ (U+21BB — mockups, trip designer,
    // briefing) — it renders larger and crisper than ⟳ at this size.
    // padding:0 + box-sizing — the unscoped _forms.css
    // `input, select, button { padding:20px }` leak (AGENTS.md §5.2) padded
    // this 30px button, collapsing its content box so the ↻ glyph spilled
    // toward the bottom-right; with the padding reset the grid centers the
    // icon horizontally + vertically (user request).
    + '.fcf-refresh-btn{margin:0;padding:0;box-sizing:border-box;width:30px;height:30px;display:grid;place-items:center;border:1px solid rgba(148,163,184,0.22);border-radius:8px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:17px;font-weight:700;line-height:1;cursor:pointer;transition:all 0.18s ease;}'
    + '.fcf-refresh-btn:hover{color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.4);background:rgba(6,182,212,0.08);}'
    + '.fcf-refresh-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    // ── Ambient "now" strip (hidden on Today — the hero shows today) ──
    + '.fcf-now{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 12px;border-radius:10px;background:linear-gradient(90deg,rgba(6,182,212,0.09) 0%,rgba(16,185,129,0.07) 100%);border:1px solid rgba(6,182,212,0.22);}'
    + '.fcf-now[hidden]{display:none;}'
    + '.fcf-now-main{display:flex;align-items:center;gap:7px;min-width:0;font-weight:700;font-size:11px;}'
    + '.fcf-now-ico{font-size:16px;line-height:1;flex-shrink:0;}'
    + '.fcf-now-temp{font-family:Sora,sans-serif;font-weight:850;font-size:13px;color:var(--text-accent,#22d3ee);font-variant-numeric:tabular-nums;}'
    + '.fcf-now-copy{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-secondary,#94a3b8);font-weight:700;}'
    + '.fcf-now-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;flex-shrink:0;}'
    + '.fcf-now-cell{display:inline-flex;align-items:center;gap:4px;font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;}'
    + '.fcf-now-cell b{font-family:var(--font-mono,monospace);font-weight:800;color:var(--text-primary,#f8fafc);}'
    // ── Section headings (5-day window, hazards, module heads) ──
    + '.fcf-sec-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;}'
    + '.fcf-sec-head .fcf-sec-title,.fcf-module-title{margin:0;font-family:var(--font-heading,Sora);font-weight:800;font-size:11.5px;letter-spacing:0.02em;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
    + '.fcf-sec-meta,.fcf-module-meta{font:700 10px var(--font-mono,monospace);color:#8494a8;white-space:nowrap;}'
    // ── Day tabs ──
    + '.fcf-day-sec{margin:0;}'
    + '.fcf-day-tabs{display:flex;gap:6px;overflow-x:auto;padding:2px 1px 6px;margin-top:7px;scrollbar-width:thin;}'
    + '.fcf-day-tab{position:relative;display:flex;flex:0 0 84px;flex-direction:column;align-items:center;gap:3px;padding:9px 6px 8px;margin:0;border:1px solid rgba(148,163,184,0.18);border-radius:10px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);cursor:pointer;font-family:inherit;text-align:center;transition:background 0.2s ease,border-color 0.2s ease,transform 0.2s ease;}'
    + '.fcf-day-tab:hover{background:rgba(255,255,255,0.06);border-color:rgba(148,163,184,0.32);transform:translateY(-2px);}'
    + '.fcf-day-tab:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.fcf-day-tab[aria-selected="true"]{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);color:var(--text-primary,#f8fafc);box-shadow:inset 0 -2px var(--accent,#06b6d4);}'
    + '.fcf-day-tab.trip{border-color:rgba(16,185,129,0.4);background:rgba(16,185,129,0.07);}'
    + '.fcf-day-tab.trip[aria-selected="true"]{border-color:var(--success,#10b981);box-shadow:inset 0 -2px var(--success,#10b981);}'
    + '.fcf-day-tab-name{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;}'
    + '.fcf-day-tab-date{font:700 10px var(--font-mono,monospace);color:#8494a8;white-space:nowrap;}'
    + '.fcf-day-tab[aria-selected="true"] .fcf-day-tab-date{color:var(--text-accent,#22d3ee);}'
    + '.fcf-day-tab-ico{font-size:20px;line-height:1;margin:2px 0;}'
    + '.fcf-day-tab-temps{font-family:var(--font-mono,monospace);font-size:11px;font-weight:800;font-variant-numeric:tabular-nums;}'
    + '.fcf-day-tab-temps .hi{color:var(--text-primary,#f8fafc)}.fcf-day-tab-temps .lo{color:#60a5fa;}'
    + '.fcf-day-tab-haz{position:absolute;top:4px;right:4px;width:15px;height:15px;border-radius:50%;display:grid;place-items:center;font-size:9px;line-height:1;color:#f59e0b;background:rgba(245,158,11,0.25);border:1px solid #f59e0b;}'
    + '.fcf-day-tab-haz.red{color:#ef4444;background:rgba(239,68,68,0.25);border:1px solid #ef4444;box-shadow:0 0 8px rgba(239,68,68,0.4);}'
    // ── Selected-day hero ──
    + '.fcf-selected{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,rgba(6,182,212,0.12) 0%,rgba(20,30,50,0.55) 100%);border:1px solid rgba(6,182,212,0.3);box-shadow:0 8px 24px rgba(0,0,0,0.25);position:relative;overflow:hidden;}'
    + '.fcf-selected-left{display:flex;align-items:center;gap:12px;min-width:0;}'
    + '.fcf-selected-main{min-width:0;}'
    + '.fcf-selected-ico{font-size:38px;line-height:1;flex-shrink:0;filter:drop-shadow(0 0 12px rgba(6,182,212,0.35));}'
    + '.fcf-selected-date{font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);}'
    + '.fcf-selected-cond{font-family:var(--font-heading,Sora);font-weight:850;font-size:18px;line-height:1.2;color:var(--text-primary,#f8fafc);margin:1px 0;}'
    + '.fcf-selected-right{display:flex;flex-direction:column;align-items:flex-end;flex-shrink:0;}'
    + '.fcf-selected-range{font-family:var(--font-heading,Sora);font-weight:850;font-size:20px;line-height:1;white-space:nowrap;font-variant-numeric:tabular-nums;}'
    + '.fcf-selected-range .hi{color:var(--text-primary,#f8fafc)}.fcf-selected-range .lo{color:#60a5fa;font-size:15px;}'
    + '.fcf-range-caption{margin-top:4px;font:700 10px var(--font-mono,monospace);color:#8494a8;}'
    + '.fcf-hero-warn{position:absolute;top:10px;right:10px;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;font-size:10px;line-height:1;cursor:default;}'
    + '.fcf-hero-warn.yellow{color:#f59e0b;background:rgba(245,158,11,0.2);border:1px solid rgba(245,158,11,0.45);}'
    + '.fcf-hero-warn.red{color:#ef4444;background:rgba(239,68,68,0.2);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.4);}'
    // ── Weather hazards & alerts (only rendered when alerts exist) ──
    // Hazards sit bare between the hero and the detail shells — give the
    // section breathing room top + bottom (user request).
    + '.fcf-hazards{display:flex;flex-direction:column;gap:7px;padding:6px 0;}'
    + '.fcf-haz-list{display:flex;flex-direction:column;gap:7px;margin-top:7px;}'
    + '.fcf-haz-card{border-radius:10px;background:rgba(245,158,11,0.11);border:1px solid rgba(245,158,11,0.35);overflow:hidden;}'
    + '.fcf-haz-card.red{background:rgba(239,68,68,0.13);border-color:rgba(239,68,68,0.45);box-shadow:0 0 16px rgba(239,68,68,0.15);}'
    + '.fcf-haz-item{display:flex;align-items:flex-start;gap:8px;width:100%;margin:0;padding:10px 12px;border:0;background:none;color:var(--text-primary,#f8fafc);font-family:inherit;font-size:11.5px;font-weight:800;line-height:1.35;cursor:pointer;text-align:left;transition:filter 0.15s ease;}'
    + '.fcf-haz-item:hover{filter:brightness(1.15);}'
    + '.fcf-haz-item:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;}'
    + '.fcf-haz-sev{flex-shrink:0;font:850 10px var(--font-mono,monospace);letter-spacing:0.04em;text-transform:uppercase;padding:2px 6px;margin-top:1px;border-radius:5px;background:rgba(245,158,11,0.25);color:#f59e0b;white-space:nowrap;}'
    + '.fcf-haz-card.red .fcf-haz-sev{background:rgba(239,68,68,0.25);color:#ef4444;}'
    + '.fcf-haz-txt{flex:1;min-width:0;}'
    + '.fcf-haz-time{flex-shrink:0;font:700 10px var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);margin-top:2px;white-space:nowrap;}'
    + '.fcf-haz-actions{display:none;gap:6px;padding:2px 12px 10px 40px;}'
    + '.fcf-haz-card .fcf-haz-item[aria-expanded="true"] + .fcf-haz-actions{display:flex;flex-wrap:wrap;}'
    + '.fcf-haz-act{flex-shrink:0;margin:0;padding:4px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.18);background:rgba(0,0,0,0.25);color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:800;cursor:pointer;width:auto;box-sizing:border-box;transition:all 0.15s ease;}'
    + '.fcf-haz-act:hover{background:rgba(255,255,255,0.1);color:var(--text-primary,#f8fafc);}'
    + '.fcf-haz-act.scheduled{color:var(--success,#10b981);border-color:rgba(16,185,129,0.4);}'
    // ── Collapsible detail modules (Day Telemetry / Hourly / Trend) ──
    // container-type:inline-size makes each shell a query container so the
    // metrics grid can collapse its columns based on the shell's REAL width
    // (the inspector is min(480px,92vw)) rather than the viewport.
    + '.fcf-module{border:1px solid rgba(148,163,184,0.15);border-radius:10px;background:rgba(148,163,184,0.055);padding:10px 12px;min-width:0;container-type:inline-size;}'
    // The hourly strip (tall cards + scroll chevron) and the trend chart get
    // extra breathing room top + bottom inside the shell (user requests).
    + '.fcf-module.fcf-hourly-shell{padding-top:14px;padding-bottom:14px;}'
    + '.fcf-module.fcf-trend-shell{padding-top:14px;padding-bottom:14px;}'
    + '.fcf-module-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:-2px 0 8px;position:relative;}'
    + '.fcf-module-title{display:flex;align-items:center;}'
    + '.fcf-fold-btn{display:inline-flex;align-items:center;gap:6px;margin:-6px 0;padding:6px 0;border:0;background:none;color:inherit;font:inherit;letter-spacing:inherit;text-transform:inherit;text-align:left;cursor:pointer;}'
    + '.fcf-fold-btn:hover{color:var(--text-primary,#f8fafc);}'
    + '.fcf-fold-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;border-radius:6px;}'
    // Whole header row (title + meta) is the click target — the trigger's
    // transparent overlay anchors to the positioned head row and stretches
    // across it, so tapping the meta or empty space also folds/unfolds.
    + '.fcf-fold-btn::after{content:"";position:absolute;inset:-7px 0;border-radius:8px;}'
    + '.fcf-fold-chev{font-size:9px;line-height:1;color:#8494a8;transition:transform 0.18s ease;}'
    + '.fcf-fold-btn:hover .fcf-fold-chev{color:var(--text-accent,#22d3ee);}'
    + '.fcf-fold-btn.fcf-is-collapsed .fcf-fold-chev{transform:rotate(-90deg);}'
    + '.fcf-fold-body[hidden]{display:none;}'
    // ── Day Telemetry: server-provided metrics only. The 4 cells sit in ONE
    // row whenever the shell has any room for them; they drop to a 2×2 grid
    // only on genuinely tiny shells (very narrow phones). The inspector
    // shell runs ~380-450px wide, so 4-across is the normal state (user
    // request: "keep the 4 grid in 1 row — 4 cells").
    + '.fcf-metrics-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:7px;}'
    + '@container (max-width:334px){.fcf-metrics-grid{grid-template-columns:repeat(2,1fr);}}'
    + '.fcf-cell{display:flex;flex-direction:column;gap:4px;padding:9px 10px;border-radius:10px;background:rgba(255,255,255,0.035);border:1px solid rgba(148,163,184,0.16);min-width:0;transition:border-color 0.15s ease;}'
    + '.fcf-cell:hover{border-color:rgba(148,163,184,0.3);}'
    + '.fcf-cell-top{display:flex;align-items:center;justify-content:space-between;gap:6px;}'
    + '.fcf-cell-k{font:700 10px var(--font-mono,monospace);letter-spacing:0.04em;text-transform:uppercase;color:#8494a8;}'
    + '.fcf-cell-ico{font-size:13px;line-height:1;}'
    + '.fcf-cell-v{font-family:var(--font-heading,Sora);font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;}'
    + '.fcf-cell-sub{font-size:10px;color:#8494a8;}'
    // ── Hourly Telemetry strip ──
    + '.fcf-hourly-scroll-wrap{position:relative;}'
    + '.fcf-hourly-grid{display:flex;gap:6px;overflow-x:auto;padding:2px 0 4px;scrollbar-width:thin;}'
    + '.fcf-hour-card{flex:0 0 78px;display:flex;flex-direction:column;align-items:center;gap:3px;padding:7px 5px;border-radius:8px;background:rgba(255,255,255,0.035);border:1px solid rgba(148,163,184,0.16);text-align:center;min-width:0;transition:transform 0.15s ease,border-color 0.15s ease;}'
    + '.fcf-hour-card:hover{transform:translateY(-2px);border-color:rgba(6,182,212,0.35);}'
    + '.fcf-h-time{font:700 10px var(--font-mono,monospace);color:#8494a8;}'
    + '.fcf-h-ico{font-size:17px;line-height:1;margin:1px 0;}'
    + '.fcf-h-temp{font-family:var(--font-heading,Sora);font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;}'
    + '.fcf-h-details{font:700 10px var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);display:flex;flex-direction:column;gap:1px;margin-top:2px;}'
    + '.fcf-h-details .rain{color:var(--text-accent,#22d3ee);}'
    + '.fcf-h-details .wind{color:#8494a8;}'
    // margin:0 — neutralize the legacy unscoped _forms.css
    // `button { margin-top:25px }` leak (AGENTS.md §5.2): the chevron is
    // centered with top:50% + translateY(-50%), so the leak's margin-top
    // shoved it 25px BELOW center (user request: "pushed downwards").
    + '.fcf-hs-btn{position:absolute;top:50%;right:8px;transform:translateY(-50%);z-index:2;margin:0;display:grid;place-items:center;width:30px;height:30px;padding:0;border:1px solid rgba(148,163,184,0.3);border-radius:50%;background:rgba(13,21,34,0.88);color:var(--text-secondary,#94a3b8);font-size:14px;line-height:1;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,0.45);transition:color 0.15s ease,background 0.15s ease,border-color 0.15s ease,transform 0.15s ease;}'
    + '.fcf-hs-btn:hover{color:var(--text-accent,#22d3ee);background:rgba(6,182,212,0.14);border-color:rgba(6,182,212,0.35);transform:translateY(-50%) scale(1.08);}'
    + '.fcf-hs-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.fcf-hs-btn[hidden]{display:none;}'
    + '.fcf-hourly-empty{padding:6px 0 2px;color:var(--text-secondary,#94a3b8);font-size:11px;line-height:1.45;}'
    // ── Temperature trend curve (degree-labeled) ──
    + '.fcf-trend-svg{display:block;width:100%;height:100px;overflow:visible;}'
    + '.fcf-trend-key{display:flex;justify-content:center;gap:16px;margin-top:7px;font:700 10px var(--font-mono,monospace);color:#8494a8;flex-wrap:wrap;}'
    + '.fcf-trend-key-item{display:inline-flex;align-items:center;gap:5px;}'
    + '.fcf-swatch{display:inline-block;flex:0 0 auto;}'
    + '.fcf-swatch.line{width:14px;height:2.5px;border-radius:2px;background:#f59e0b;}'
    + '.fcf-swatch.hi-dot{width:8px;height:8px;border-radius:50%;background:#f59e0b;}'
    + '.fcf-swatch.lo-dot{width:8px;height:8px;border-radius:50%;background:#60a5fa;}'
    // ── Empty / loading / error / set-location states ──
    + '.fcf-empty{padding:18px 0;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;}'
    + '.fcf-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px;}'
    + '@media (max-width:420px){.fcf-stack{gap:11px}.fcf-hour-card{flex-basis:70px;padding-left:4px;padding-right:4px;}.fcf-selected-ico{font-size:32px}.fcf-selected-cond{font-size:16px}}'
    + '@media (max-width:560px){.fcf-now{align-items:flex-start;flex-direction:column}.fcf-now-main{width:100%}.fcf-now-grid{width:100%}}'
    + '@media (prefers-reduced-motion:reduce){.fcf-day-tab,.fcf-hour-card,.fcf-fold-chev,.fcf-hs-btn{transition:none!important}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // i18n (mirrors the compact ForecastWidget): resolve via window.i18nDict
  // (inline flat-key entries merged into the bridge at runtime).
  function _t(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') return entry[_detectLocale()] || entry.en || fallback;
    } catch (_) {}
    return fallback || key;
  }
  function _detectLocale() {
    try {
      if (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) {
        return window.localStorage.getItem('td_locale') === 'es' ? 'es' : 'en';
      }
    } catch (_) {}
    return (typeof navigator !== 'undefined' && /^es(?:-|$)/i.test(navigator.language || '')) ? 'es' : 'en';
  }

  // USER REQUEST (2026-08): forecast icons use the SYSTEM emoji font instead
  // of the custom-drawn SVG tiles — consistent with the app's other weather
  // surfaces (globalGetWeatherEmoji) and immune to torn-artifact rebuilds.
  // Sizing is handled by the .fcf-* CSS classes; condition detection is
  // unchanged from the retired SVG map.
  var _WEATHER_EMOJI = {
    'sun': '☀️',
    'partly-cloudy': '⛅',
    'cloud': '☁️',
    'rain': '🌧️',
    'heavy-rain': '🌧️',
    'snow': '❄️',
    'thunder': '⛈️',
    'wind': '💨',
    'fog': '🌫️',
    'hail': '🌨️',
    'rainbow': '🌈'
  };

  function _condEmoji(c, size) {
    var str = String(c || '').toLowerCase();
    var key = 'partly-cloudy';
    if (str.indexOf('thunder') !== -1 || str.indexOf('storm') !== -1) key = 'thunder';
    else if (str.indexOf('heavy') !== -1 && str.indexOf('rain') !== -1) key = 'heavy-rain';
    else if (str.indexOf('rain') !== -1 || str.indexOf('drizzle') !== -1 || str.indexOf('shower') !== -1) key = 'rain';
    else if (str.indexOf('hail') !== -1) key = 'hail';
    else if (str.indexOf('snow') !== -1 || str.indexOf('sleet') !== -1 || str.indexOf('ice') !== -1) key = 'snow';
    else if (str.indexOf('mist') !== -1 || str.indexOf('fog') !== -1 || str.indexOf('haze') !== -1) key = 'fog';
    else if (str.indexOf('wind') !== -1 || str.indexOf('breeze') !== -1 || str.indexOf('gust') !== -1) key = 'wind';
    else if (str.indexOf('cloud') !== -1 || str.indexOf('overcast') !== -1) key = 'cloud';
    else if (str.indexOf('clear') !== -1 || str.indexOf('sun') !== -1) key = 'sun';
    return _WEATHER_EMOJI[key] || _WEATHER_EMOJI['partly-cloudy'];
  }

  function _shortCond(c) {
    if (typeof window !== 'undefined' && typeof window.forecastShortCondition === 'function') {
      return window.forecastShortCondition(c);
    }
    if (!c) return '';
    var s = String(c).toLowerCase();
    if (s.indexOf('rain') !== -1 || s.indexOf('drizzle') !== -1 || s.indexOf('shower') !== -1) return 'Rain';
    if (s.indexOf('snow') !== -1 || s.indexOf('sleet') !== -1) return 'Snow';
    if (s.indexOf('thunder') !== -1 || s.indexOf('storm') !== -1) return 'Storm';
    if (s.indexOf('mist') !== -1 || s.indexOf('fog') !== -1 || s.indexOf('haze') !== -1) return 'Fog';
    if (s.indexOf('cloud') !== -1 || s.indexOf('overcast') !== -1) return 'Cloudy';
    if (s.indexOf('clear') !== -1) return 'Sunny';
    return c.charAt(0).toUpperCase() + c.slice(1).toLowerCase();
  }

  function _tempGrade(t) {
    if (typeof window !== 'undefined' && typeof window.forecastTempGrade === 'function') {
      return window.forecastTempGrade(t);
    }
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 10) return 'cold';
    if (t <= 20) return 'mild';
    if (t <= 30) return 'warm';
    return 'hot';
  }

  function getHomeLocation() {
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      try {
        var flat = window.globalLocationStore.getHomeLocationFlat();
        if (flat && typeof flat.lat === 'number') return flat;
      } catch (_) {}
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var coordRaw = window.localStorage.getItem('user_location_coords');
        if (coordRaw) {
          var c = JSON.parse(coordRaw);
          if (c && typeof c.lat === 'number' && typeof c.lon === 'number') {
            var name = window.localStorage.getItem('user_location_name') || '';
            return { lat: c.lat, lon: c.lon, name: name };
          }
        }
      }
    } catch (_) {}
    return null;
  }

  // Canonical key for a home location (rounded coords, ~11 m precision) so
  // the location subscription can tell a REAL move from a same-location
  // restore broadcast (boot preferences sync re-writes identical coords and
  // emits an empty location:changed payload). Mirrors the compact widget.
  function _fcfHomeKey(location) {
    if (!location || typeof location.lat !== 'number' ||
        (typeof location.lon !== 'number' && typeof location.lng !== 'number')) return null;
    var lon = typeof location.lon === 'number' ? location.lon : location.lng;
    var r = function (n) { return Math.round(n * 10000) / 10000; };
    return r(location.lat) + ',' + r(lon);
  }
  // The header meta badge tells the user WHEN the shown weather was last
  // updated (user request), and switches to an explicit "no forecast for this
  // location" note when the selected location has no weather data (only the
  // base location is fetched). Demo keeps the canonical gold demo badge.
  function _fcfHeaderMeta(hOpts) {
    hOpts = hOpts || {};
    var locName = hOpts.locName || '';
    var hazHtml = '';
    if (hOpts.hazInfo && hOpts.hazInfo.count > 0 && !hOpts.demo) {
      hazHtml = '<span class="wt-haz-chip show ' + hOpts.hazInfo.severity + '" title="' + hOpts.hazInfo.count + ' hazard' + (hOpts.hazInfo.count > 1 ? 's' : '') + ' detected" role="img" aria-label="' + hOpts.hazInfo.count + ' hazard' + (hOpts.hazInfo.count > 1 ? 's' : '') + ' detected">⚠️ ' + hOpts.hazInfo.count + '</span>';
    }
    var badgeHtml;
    if (hOpts.demo) {
      // Canonical demo-data badge (same .plugin-demo-badge + data-gp-action
      // contract as the dashboard widgets, Active Trip hero + Conditions
      // card): gold capsule with ⚠ icon, deep-links to the API-key config.
      // Wired in _render (click + Enter/Space → _openFullApiKeySetup).
      badgeHtml = '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
        ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'Demo data — add API key')) + '"' +
        ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">' +
        '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' +
        _esc(_t('widget.forecastFull.demoBadge', 'Demo data')) +
        '</span>';
    } else if (hOpts.noWeather) {
      badgeHtml = '<span class="w-meta fcf-meta-nodata">⚠ ' +
        _esc(_t('widget.forecastFull.noWeather', 'No forecast for this location')) + '</span>';
    } else if (hOpts.updatedAt) {
      badgeHtml = '<span class="w-meta fcf-meta-status">🕒 ' +
        _esc(_t('widget.forecast.updated', 'Updated')) + ' ' + _esc(hOpts.updatedAt) + '</span>';
    } else {
      badgeHtml = '<span class="w-meta" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">' + _esc(locName || 'Forecast') + '</span>';
    }
    return (hazHtml ? hazHtml + ' ' : '') + badgeHtml;
  }

  // Header ⟳ refresh button (user request): re-mounts with forceRefresh so
  // the shown forecast re-fetches. Wired in _render.
  function _fcfHeaderActions() {
    return        '<button type="button" class="fcf-refresh-btn" data-fcf-refresh aria-label="' +
      _esc(_t('widget.forecastFull.refresh', 'Refresh forecast')) + '" title="' +
      _esc(_t('widget.forecastFull.refresh', 'Refresh forecast')) + '">↻</button>';
  }

  // ── Day helpers ───────────────────────────────────────────────
  function _dayName(day, index) {
    return index === 0 ? _t('widget.forecast.today', 'Today') : ((day && day.weekday) || _t('widget.forecastFull.day', 'Day ' + (index + 1)));
  }

  function _dayDate(day, index) {
    return (day && day.dateLabel) || _dayName(day, index);
  }

  function _dayCondition(day) {
    var condition = '';
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    for (var i = 0; i < hours.length; i++) {
      var slot = hours[i] && hours[i].slot;
      if (slot && slot.condition) { condition = slot.condition; break; }
    }
    return condition || (day && day.start && day.start.condition) || '';
  }

  // Max per-slot telemetry across the day — the server provides rain %
  // (pop), wind km/h, gust km/h (nullable), humidity % and cloud % on every
  // normalized slot. UV is NOT included: the standard OWM endpoints never
  // return uvi, and pressure is not part of the normalized payload, so a
  // truthful grid shows exactly these four.
  function _dayMaxStats(day) {
    var stats = { rain: null, wind: null, gust: null, humidity: null, clouds: null };
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    for (var i = 0; i < hours.length; i++) {
      var slot = hours[i] && hours[i].slot;
      if (!slot) continue;
      if (typeof slot.rain === 'number' && (stats.rain === null || slot.rain > stats.rain)) stats.rain = slot.rain;
      if (typeof slot.wind === 'number' && (stats.wind === null || slot.wind > stats.wind)) stats.wind = slot.wind;
      if (typeof slot.gust === 'number' && (stats.gust === null || slot.gust > stats.gust)) stats.gust = slot.gust;
      if (typeof slot.humidity === 'number' && (stats.humidity === null || slot.humidity > stats.humidity)) stats.humidity = slot.humidity;
      if (typeof slot.clouds === 'number' && (stats.clouds === null || slot.clouds > stats.clouds)) stats.clouds = slot.clouds;
    }
    return stats;
  }

  function _hazardForDay(day) {
    try { return forecastDayHazard(day); } catch (_) { return null; }
  }

  function _hazardBadge(haz, className) {
    if (!haz || !haz.severity || !haz.hazards || !haz.hazards.length) return '';
    var tip = haz.hazards.map(function (item) {
      return (item.time ? item.time + ' · ' : '') + String(item.text).replace(/<[^>]+>/g, '');
    }).join(' · ');
    return '<span class="' + (className || 'fcf-hero-warn') + ' ' + haz.severity + '" title="' + _esc(tip) + '" aria-label="' + _esc(tip) + '">⚠</span>';
  }

  // sunrise/sunset arrive formatted ('07:42') from the providers; tolerate
  // raw hour numbers defensively, never invent values.
  function _clockStr(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && isFinite(v) && v <= 24 && v >= 0) {
      var h = Math.floor(v);
      var m = Math.round((v - h) * 60);
      return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
    }
    return '';
  }

  function _sunMeta(day, wx) {
    var rise = _clockStr((day && day.sunrise) || (wx && wx.sunrise));
    var set = _clockStr((day && day.sunset) || (wx && wx.sunset));
    if (!rise && !set) return '';
    return '🌅 ' + _esc(rise || '--') + ' · 🌇 ' + _esc(set || '--');
  }

  // ── Location pills (user request): a horizontal scrollable pill grid of
  // the trip's available locations — the base location first, then the
  // draft's destinations (waypoints/camps). Only the base pill has a fetched
  // forecast; selecting a waypoint pill shows the no-weather header state.
  function _buildLocationBar(homeLocation, selectedLoc) {
    var locName = (homeLocation && homeLocation.name) || 'Base Location';
    selectedLoc = selectedLoc || 'base';
    var pressed = function (id) { return selectedLoc === id ? 'true' : 'false'; };
    var pillsHtml = '<button type="button" class="fcf-loc-pill" data-fcf-loc="base" aria-pressed="' + pressed('base') + '">📍 ' + _esc(locName) + '</button>';
    try {
      var draft = null;
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        if (raw) { try { draft = JSON.parse(raw); } catch (_) {} }
      }
      if (draft) {
        if (draft.destinations && Array.isArray(draft.destinations)) {
          for (var dti = 0; dti < draft.destinations.length; dti++) {
            var dObj = draft.destinations[dti];
            var dName = (dObj && (dObj.name || dObj.title)) || ('Waypoint ' + (dti + 1));
            pillsHtml += '<button type="button" class="fcf-loc-pill" data-fcf-loc="wp_' + dti + '" aria-pressed="' + pressed('wp_' + dti) + '">🚩 ' + _esc(dName) + '</button>';
          }
        } else if (draft.destination && draft.destination !== locName) {
          pillsHtml += '<button type="button" class="fcf-loc-pill" data-fcf-loc="dest" aria-pressed="' + pressed('dest') + '">🏁 ' + _esc(draft.destination) + '</button>';
        }
      }
    } catch (_) {}

    return '<div class="fcf-loc-pills" role="group" aria-label="' + _esc(_t('widget.forecastFull.selectLocation', 'Select forecast waypoint or camp')) + '">' +
      pillsHtml +
    '</div>';
  }

  // ── Ambient "now" strip ───────────────────────────────────────
  // Collapsed by default: on Today it would duplicate the hero (same
  // temp/condition/rain). Day-tab clicks reveal it for future days, where
  // it anchors "current conditions".
  function _buildNow(wx) {
    var cur = wx && wx.current || {};
    var day = wx && wx.days && wx.days[0];
    var stats = _dayMaxStats(day);
    var temp = typeof cur.temp === 'number' ? cur.temp : null;
    var feel = typeof cur.feel === 'number' ? cur.feel : null;
    var rain = typeof cur.rain === 'number' ? cur.rain : stats.rain;
    var wind = typeof cur.wind === 'number' ? cur.wind : stats.wind;
    var humidity = typeof cur.humidity === 'number' ? cur.humidity : stats.humidity;
    var copy = _shortCond(cur.condition || _dayCondition(day)) || '--';
    var feelTxt = feel == null ? '' : ' · ' + _esc(_t('widget.forecastFull.feels', 'Feels')) + ' ' + Math.round(feel) + '°';
    function cell(ico, value, unit) {
      return '<span class="fcf-now-cell"><span aria-hidden="true">' + ico + '</span><b>' + _esc(value == null ? '--' : Math.round(value) + (unit || '')) + '</b></span>';
    }
    return '<section class="fcf-now" aria-label="' + _esc(_t('widget.forecastFull.now', 'Current conditions')) + '" hidden>' +
      '<div class="fcf-now-main"><span class="fcf-now-ico" aria-hidden="true">' + _condEmoji(cur.condition || _dayCondition(day)) + '</span>' +
        '<span class="fcf-now-temp">' + _esc(temp == null ? '--°' : Math.round(temp) + '°') + '</span>' +
        '<span class="fcf-now-copy">' + _esc(copy) + feelTxt + '</span></div>' +
      '<div class="fcf-now-grid">' + cell('🌧️', rain, '%') + cell('💨', wind, ' km/h') + cell('💧', humidity, '%') + '</div>' +
    '</section>';
  }

  // ── Collapsible module chrome ─────────────────────────────────
  // Accordion-style: the trigger is a real button inside the module h2 so
  // heading structure + keyboard semantics survive. One module per day
  // detail gets unique fold ids (panels are pre-built for tab switching).
  function _moduleShell(extraClass, titleKey, titleFallback, metaHtml, bodyHtml, index, idToken, ariaLabel) {
    var bid = 'fcf-fold-' + idToken + '-' + index;
    return '<section class="fcf-module ' + extraClass + '" aria-label="' + _esc(ariaLabel || titleFallback) + '">' +
      '<div class="fcf-module-head">' +
        '<h2 class="fcf-module-title"><button type="button" class="fcf-fold-btn" aria-expanded="true" aria-controls="' + bid + '">' +
          _esc(_t(titleKey, titleFallback)) + '<span class="fcf-fold-chev" aria-hidden="true">▾</span>' +
        '</button></h2>' +
        (metaHtml ? '<span class="fcf-module-meta">' + metaHtml + '</span>' : '') +
      '</div>' +
      '<div class="fcf-fold-body" id="' + bid + '">' + bodyHtml + '</div>' +
    '</section>';
  }

  // ── 5-Day tab strip (with trip-range tint; no backpack chips) ──
  function _buildDayTabs(wx) {
    if (!wx || !Array.isArray(wx.days) || !wx.days.length) return '';
    var days = wx.days.slice(0, 5), tripWin = _tripWindowFor(wx);
    var legend = (tripWin && tripWin.hasTrip)
      ? '<span class="fcf-sec-meta">' + _esc(_t('widget.forecastFull.tripLegend', 'Green = Trip Days')) + '</span>'
      : '';
    var html = '<section class="fcf-day-sec" aria-label="' + _esc(_t('widget.forecastFull.daysTitle', '5-Day Window')) + '">' +
      '<div class="fcf-sec-head"><h2 class="fcf-sec-title">' + _esc(_t('widget.forecastFull.daysTitle', '5-Day Window')) + '</h2>' + legend + '</div>' +
      '<div class="fcf-day-tabs" role="tablist">';
    for (var i = 0; i < days.length; i++) {
      var day = days[i];
      if (!day) continue;
      var haz = _hazardForDay(day), inTrip = !!(tripWin && tripWin.hasTrip && tripWin.inTrip(i));
      var cls = inTrip ? ' trip' : '';
      html += '<button type="button" id="fcf-day-tab-' + i + '" class="fcf-day-tab' + cls + '" role="tab" aria-selected="' + (i === 0 ? 'true' : 'false') + '" aria-controls="fcf-day-detail-' + i + '" tabindex="' + (i === 0 ? '0' : '-1') + '" data-fcf-day-tab="' + i + '">' +
        '<span class="fcf-day-tab-name">' + _esc(_dayName(day, i)) + '</span>' +
        '<span class="fcf-day-tab-date">' + _esc(_dayDate(day, i)) + '</span>' +
        '<span class="fcf-day-tab-ico" aria-hidden="true">' + _condEmoji(_dayCondition(day)) + '</span>' +
        '<span class="fcf-day-tab-temps"><span class="hi">' + _esc(typeof day.actualHigh === 'number' ? Math.round(day.actualHigh) + '°' : '--') + '</span> <span class="lo">' + _esc(typeof day.actualLow === 'number' ? Math.round(day.actualLow) + '°' : '--') + '</span></span>' +
        _hazardBadge(haz, 'fcf-day-tab-haz') +
      '</button>';
    }
    return html + '</div></section>';
  }

  // ── Selected-day hero ─────────────────────────────────────────
  function _buildSelectedHero(wx, day, index) {
    if (!day) return '<div class="fcf-empty" role="status">No forecast day is available.</div>';
    var high = typeof day.actualHigh === 'number' ? day.actualHigh : null;
    var low = typeof day.actualLow === 'number' ? day.actualLow : null;
    var condition = _dayCondition(day);
    var haz = _hazardForDay(day);
    return '<section class="fcf-selected" aria-labelledby="fcf-selected-title-' + index + '">' +
      '<div class="fcf-selected-left">' +
        '<span class="fcf-selected-ico" aria-hidden="true">' + _condEmoji(condition) + '</span>' +
        '<div class="fcf-selected-main">' +
          '<div class="fcf-selected-date" id="fcf-selected-title-' + index + '">' + _esc(_dayDate(day, index)) + '</div>' +
          '<div class="fcf-selected-cond">' + _esc(_shortCond(condition) || '--') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="fcf-selected-right">' +
        '<div class="fcf-selected-range" aria-label="' + _esc((high !== null ? 'High ' + Math.round(high) + ' degrees' : 'High unavailable') + ', ' + (low !== null ? 'low ' + Math.round(low) + ' degrees' : 'low unavailable')) + '">' +
          '<span class="hi fcf-grade-' + _tempGrade(high) + '">' + _esc(high !== null ? Math.round(high) + '°' : '--') + '</span>' +
          '<span aria-hidden="true"> / </span>' +
          '<span class="lo fcf-grade-' + _tempGrade(low) + '">' + _esc(low !== null ? Math.round(low) + '°' : '--') + '</span>' +
        '</div>' +
        '<div class="fcf-range-caption">' + _esc(_t('widget.forecastFull.hiLo', 'High / Low')) + '</div>' +
      '</div>' +
      _hazardBadge(haz) +
    '</section>';
  }

  // ── Day Telemetry module: 2×2 grid of server-provided metrics ─
  // UV Index and Pressure are deliberately absent — the standard OWM API
  // never returns uvi and pressure is not in the normalized payload, so the
  // mock/demo must match the server (user request) and no fake cells exist.
  function _humidityWord(pct) {
    if (!isFinite(pct)) return '';
    return pct >= 80 ? _t('widget.forecastFull.humVery', 'Very humid')
      : pct >= 65 ? _t('widget.forecastFull.humHumid', 'Humid')
      : pct >= 45 ? _t('widget.forecastFull.humMod', 'Moderate')
      : _t('widget.forecastFull.humDry', 'Dry');
  }
  function _cloudWord(pct) {
    if (!isFinite(pct)) return '';
    return pct >= 85 ? _t('widget.forecastFull.cldOver', 'Overcast')
      : pct >= 60 ? _t('widget.forecastFull.cldMostly', 'Mostly cloudy')
      : pct >= 30 ? _t('widget.forecastFull.cldPartly', 'Partly cloudy')
      : _t('widget.forecastFull.cldClear', 'Mostly clear');
  }
  function _rainWord(pct) {
    if (!isFinite(pct)) return '';
    if (pct === 0) return _t('widget.forecastFull.rainDry', 'Dry');
    return pct >= 60 ? _t('widget.forecastFull.rainHigh', 'High chance')
      : pct >= 30 ? _t('widget.forecastFull.rainMod', 'Moderate chance')
      : _t('widget.forecastFull.rainLow', 'Low chance');
  }

  function _metricCell(labelKey, labelFallback, icon, value, sub) {
    return '<div class="fcf-cell">' +
      '<div class="fcf-cell-top"><span class="fcf-cell-k">' + _esc(_t(labelKey, labelFallback)) + '</span><span class="fcf-cell-ico" aria-hidden="true">' + icon + '</span></div>' +
      '<div class="fcf-cell-v">' + value + '</div>' +
      (sub ? '<div class="fcf-cell-sub">' + _esc(sub) + '</div>' : '') +
    '</div>';
  }

  function _buildMetrics(wx, day, index) {
    var stats = _dayMaxStats(day);
    var gustTxt = stats.gust != null
      ? _t('widget.forecastFull.mWindGust', 'Gusts to {n} km/h').replace('{n}', String(Math.round(stats.gust)))
      : null;
    var rainVal = stats.rain != null ? Math.round(stats.rain) + '%' : '--';
    var windVal = stats.wind != null ? Math.round(stats.wind) + ' km/h' : '--';
    var humVal = stats.humidity != null ? Math.round(stats.humidity) + '%' : '--';
    var cloudVal = stats.clouds != null ? Math.round(stats.clouds) + '%' : '--';
    var rainSub = stats.rain != null ? _rainWord(stats.rain) : '';
    var humSub = stats.humidity != null ? _humidityWord(stats.humidity) : '';
    var cloudSub = stats.clouds != null ? _cloudWord(stats.clouds) : '';
    var grid = '<div class="fcf-metrics-grid">' +
      _metricCell('widget.forecastFull.mRain', 'Rain Peak', '🌧️', rainVal, rainSub) +
      _metricCell('widget.forecastFull.mWind', 'Wind / Gusts', '💨', windVal, gustTxt || '') +
      _metricCell('widget.forecastFull.mHumidity', 'Humidity', '💧', humVal, humSub) +
      _metricCell('widget.forecastFull.mClouds', 'Cloud Cover', '☁️', cloudVal, cloudSub) +
    '</div>';
    return _moduleShell('fcf-metrics-shell', 'widget.forecastFull.telemetryTitle', 'Day Telemetry',
      _sunMeta(day, wx), grid, index == null ? 0 : index, 'metrics', _t('widget.forecastFull.telemetryTitle', 'Day Telemetry'));
  }

  // ── Hourly Telemetry module (scrollable strip + chevron) ──────
  function _buildHourly(day, index) {
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    if (!hours.length) {
      return _moduleShell('fcf-hourly-shell', 'widget.forecastFull.hourlyTitle', 'Hourly Telemetry', '',
        '<div class="fcf-hourly-empty" role="status">' + _esc(_t('widget.forecastFull.hourlyEmpty', 'No hourly forecast is available for this day.')) + '</div>',
        index, 'hourly', _t('widget.forecastFull.hourlyTitle', 'Hourly Telemetry'));
    }
    var cards = '', count = 0, firstTime = '', lastTime = '';
    for (var i = 0; i < hours.length; i++) {
      var entry = hours[i], slot = entry && entry.slot;
      if (!slot) continue;
      count++;
      var time = entry.time || slot.time || '--';
      if (!firstTime) firstTime = time;
      lastTime = time;
      var temp = typeof slot.temp === 'number' ? Math.round(slot.temp) + '°' : '--';
      var rain = typeof slot.rain === 'number' ? Math.round(slot.rain) + '%' : '--';
      var wind = typeof slot.wind === 'number' ? Math.round(slot.wind) + ' km/h' : '--';
      cards += '<div class="fcf-hour-card">' +
        '<span class="fcf-h-time">' + _esc(time) + '</span>' +
        '<span class="fcf-h-ico" aria-hidden="true">' + _condEmoji(slot.condition) + '</span>' +
        '<span class="fcf-h-temp">' + _esc(temp) + '</span>' +
        '<span class="fcf-h-details">' +
          '<span class="rain">🌧️ ' + _esc(rain) + '</span>' +
          '<span class="wind">💨 ' + _esc(wind) + '</span>' +
        '</span>' +
      '</div>';
    }
    if (!cards) {
      return _moduleShell('fcf-hourly-shell', 'widget.forecastFull.hourlyTitle', 'Hourly Telemetry', '',
        '<div class="fcf-hourly-empty" role="status">' + _esc(_t('widget.forecastFull.hourlyEmpty', 'No hourly forecast is available for this day.')) + '</div>',
        index, 'hourly', _t('widget.forecastFull.hourlyTitle', 'Hourly Telemetry'));
    }
    var rangeNote = (firstTime && lastTime && firstTime !== lastTime)
      ? '<span class="fcf-module-meta">' + _esc(firstTime + '–' + lastTime) + '</span>' : '';
    var body = '<div class="fcf-hourly-scroll-wrap">' +
        '<div class="fcf-hourly-grid" data-fcf-hour-count="' + count + '" data-fcf-hour-scroll="1">' + cards + '</div>' +
        '<button type="button" class="fcf-hs-btn" aria-label="' + _esc(_t('widget.forecastFull.scrollAria', 'Scroll hourly forecast to later hours')) + '" title="' + _esc(_t('widget.forecastFull.scrollAria', 'Scroll hourly forecast to later hours')) + '">❯</button>' +
      '</div>';
    return _moduleShell('fcf-hourly-shell', 'widget.forecastFull.hourlyTitle', 'Hourly Telemetry', rangeNote,
      body, index, 'hourly', _t('widget.forecastFull.hourlyTitle', 'Hourly Telemetry'));
  }

  // ── Temperature Trend Curve module (degree-labeled chart) ─────
  // Smooth hourly-temp curve on a degree-labeled axis: dashed gridlines at
  // the day's low/mid/high with ° labels, colored dots on the curve's
  // high/low points with their values, and a legend. Geometry mirrors the
  // finalized mockup (viewBox 0 0 420 100).
  function _trendChartSvg(day, index) {
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    var pts = [];
    for (var i = 0; i < hours.length; i++) {
      var slot = hours[i] && hours[i].slot;
      if (!slot || typeof slot.temp !== 'number') continue;
      pts.push({ label: (hours[i].time || slot.time || ''), temp: slot.temp });
    }
    if (pts.length < 2) return '';
    var PL = 38, PR = 404, PT = 14, PB = 84;
    var mono = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
    var knock = '#0d1524';
    var lo = Infinity, hi = -Infinity;
    for (var p = 0; p < pts.length; p++) {
      if (pts[p].temp < lo) lo = pts[p].temp;
      if (pts[p].temp > hi) hi = pts[p].temp;
    }
    var pad = Math.max(1.5, (hi - lo) * 0.2);
    var loV = lo - pad, hiV = hi + pad;
    var spanY = PB - PT;
    function yOf(deg) { return PB - ((deg - loV) / (hiV - loV)) * spanY; }
    function xOf(i) { return pts.length === 1 ? PL : PL + (i / (pts.length - 1)) * (PR - PL); }
    for (var q = 0; q < pts.length; q++) {
      pts[q].x = xOf(q);
      pts[q].y = yOf(pts[q].temp);
    }
    // Dashed gridlines at the day's low / mid / high, labeled in degrees.
    var mid = Math.round((lo + hi) / 2);
    var tickVals = [];
    [Math.round(lo), mid, Math.round(hi)].forEach(function (t) { if (tickVals.indexOf(t) === -1) tickVals.push(t); });
    var grid = '';
    for (var t2 = 0; t2 < tickVals.length; t2++) {
      var gy = yOf(tickVals[t2]);
      grid += '<line x1="' + PL + '" y1="' + gy.toFixed(1) + '" x2="' + PR + '" y2="' + gy.toFixed(1) + '" stroke="rgba(148,163,184,0.2)" stroke-dasharray="3,4"/>' +
        '<text x="' + (PL - 7) + '" y="' + (gy + 3) + '" text-anchor="end" fill="#8494a8" font-size="10" font-family="' + mono + '">' + tickVals[t2] + '°</text>';
    }
    // Smooth curve (Catmull-Rom → cubic Bézier) + soft area fill.
    var d = 'M ' + pts[0].x.toFixed(1) + ',' + pts[0].y.toFixed(1);
    for (var c = 0; c < pts.length - 1; c++) {
      var p0 = pts[Math.max(0, c - 1)], p1 = pts[c], p2 = pts[c + 1], p3 = pts[Math.min(pts.length - 1, c + 2)];
      d += ' C ' + (p1.x + (p2.x - p0.x) / 6).toFixed(1) + ',' + (p1.y + (p2.y - p0.y) / 6).toFixed(1) +
        ' ' + (p2.x - (p3.x - p1.x) / 6).toFixed(1) + ',' + (p2.y - (p3.y - p1.y) / 6).toFixed(1) +
        ' ' + p2.x.toFixed(1) + ',' + p2.y.toFixed(1);
    }
    var floorY = PB + 3;
    var chart = '<path d="' + d + ' L ' + pts[pts.length - 1].x.toFixed(1) + ',' + floorY + ' L ' + pts[0].x.toFixed(1) + ',' + floorY + ' Z" fill="rgba(245,158,11,0.07)"/>' +
      '<path d="' + d + '" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>';
    // Time labels along the bottom (subset when the strip is long).
    var labelIdx = [];
    if (pts.length <= 6) {
      for (var li = 0; li < pts.length; li++) labelIdx.push(li);
    } else {
      for (var lk = 0; lk < 6; lk++) labelIdx.push(Math.round(lk * (pts.length - 1) / 5));
    }
    var times = '';
    for (var lt = 0; lt < labelIdx.length; lt++) {
      var pt = pts[labelIdx[lt]];
      times += '<text x="' + pt.x.toFixed(1) + '" y="96" text-anchor="middle" fill="#8494a8" font-size="9.5" font-family="' + mono + '">' + _esc(pt.label) + '</text>';
    }
    // Day high/low dots with degree values (label flips near the right edge).
    function valDot(idx, color) {
      var pt = pts[idx];
      var right = (pt.x + 44) <= PR;
      var tx = right ? pt.x + 10 : pt.x - 10;
      var anchor = right ? 'start' : 'end';
      return '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="3.4" fill="' + color + '" stroke="' + knock + '" stroke-width="1.5"/>' +
        '<text x="' + tx.toFixed(1) + '" y="' + (pt.y + 4).toFixed(1) + '" text-anchor="' + anchor + '" fill="' + color + '" font-size="10.5" font-weight="800" font-family="' + mono + '" stroke="' + knock + '" stroke-width="3.2" paint-order="stroke">' + Math.round(pt.temp) + '°</text>';
    }
    var hiI = 0, loI = 0;
    for (var e2 = 0; e2 < pts.length; e2++) {
      if (pts[e2].temp > pts[hiI].temp) hiI = e2;
      if (pts[e2].temp < pts[loI].temp) loI = e2;
    }
    var legend = '<div class="fcf-trend-key">' +
      '<span class="fcf-trend-key-item"><span class="fcf-swatch line"></span>' + _esc(_t('widget.forecastFull.trendHourly', 'Hourly Temp')) + '</span>' +
      '<span class="fcf-trend-key-item"><span class="fcf-swatch hi-dot"></span>' + _esc(_t('widget.forecastFull.trendHigh', 'Day High')) + '</span>' +
      '<span class="fcf-trend-key-item"><span class="fcf-swatch lo-dot"></span>' + _esc(_t('widget.forecastFull.trendLow', 'Day Low')) + '</span>' +
    '</div>';
    var ariaLabel = _t('widget.forecastFull.trendAria', '{day} hourly temperatures').replace('{day}', _dayDate(day, index) || '');
    return '<svg class="fcf-trend-svg" viewBox="0 0 420 100" preserveAspectRatio="none" role="img" aria-label="' + _esc(ariaLabel) + '">' + grid + chart + times + valDot(hiI, '#f59e0b') + valDot(loI, '#60a5fa') + '</svg>' + legend;
  }

  function _buildDayTrend(day, index) {
    var chart = _trendChartSvg(day, index);
    if (!chart) return '';
    return _moduleShell('fcf-trend-shell', 'widget.forecastFull.trendTitle', 'Temperature Trend Curve', '',
      chart, index, 'trend', _t('widget.forecastFull.trendTitle', 'Temperature Trend Curve'));
  }

  // ── Weather hazards section (only rendered when alerts exist) ─
  function _alertMeta(n) {
    var word = _t(n === 1 ? 'widget.forecastFull.alertsOne' : 'widget.forecastFull.alertsMany',
      n === 1 ? 'active alert' : 'active alerts');
    return n + ' ' + word;
  }

  function _buildHazards(wx, selectedIndex) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var day = wx.days[selectedIndex];
    if (!day) return '';
    var haz;
    try { haz = forecastDayHazard(day); } catch (_) { haz = null; }
    if (!haz || !haz.hazards || !haz.hazards.length) return '';
    var name = _dayName(day, selectedIndex);
    var html = '<section class="fcf-hazards" aria-label="' + _esc(_t('widget.forecastFull.hazardsTitle', 'Weather Hazards & Alerts')) + '">' +
      '<div class="fcf-sec-head"><h2 class="fcf-sec-title">' + _esc(_t('widget.forecastFull.hazardsTitle', 'Weather Hazards & Alerts')) + '</h2>' +
      '<span class="fcf-sec-meta">' + _esc(_alertMeta(haz.hazards.length)) + '</span></div>' +
      '<div class="fcf-haz-list">';
    for (var j = 0; j < haz.hazards.length; j++) {
      var hz = haz.hazards[j];
      var txt = String(hz.text).replace(/<[^>]+>/g, '');
      var atMs = _hazardAtMs(day, hz.time);
      var severityWord = haz.severity === 'red'
        ? _t('widget.forecastFull.sevSevere', 'Severe')
        : _t('widget.forecastFull.sevCaution', 'Caution');
      html += '<div class="fcf-haz-card ' + haz.severity + '">' +
        '<button type="button" class="fcf-haz-item" aria-expanded="false" data-fcf-haz-toggle="1"' +
        ' data-fcf-haz-name="' + _esc(name + ' · ' + txt) + '"' +
        ' data-fcf-haz-at="' + atMs + '"' +
        ' data-fcf-haz-sub="' + _esc(txt) + '">' +
        '<span class="fcf-haz-sev">' + _esc(severityWord) + '</span>' +
        '<span class="fcf-haz-txt">' + _esc(txt) + '</span>' +
        (hz.time ? '<span class="fcf-haz-time">' + _esc(hz.time) + '</span>' : '') +
        '</button>' +
        '<div class="fcf-haz-actions" role="group" aria-label="' + _esc(txt + ' actions') + '">' +
        (_notificationsPluginReady()
          ? '<button type="button" class="fcf-haz-act" data-fcf-haz-remind="1">🔔 ' + _esc(_t('widget.forecastFull.remindMe', 'Remind me')) + '</button>'
          : '') +
        '<button type="button" class="fcf-haz-act" data-fcf-haz-cal="1">📅 ' + _esc(_t('widget.forecastFull.addCal', 'Add to calendar')) + '</button>' +
        '</div></div>';
    }
    return html + '</div></section>';
  }

  // ── Selected-day detail assembly ──────────────────────────────
  function _buildDayDetails(wx) {
    if (!wx || !Array.isArray(wx.days) || !wx.days.length) return '';
    var days = wx.days.slice(0, 5), html = '<div class="fcf-selected-detail">';
    for (var i = 0; i < days.length; i++) {
      var day = days[i];
      if (!day) continue;
      var trendHtml = _buildDayTrend(day, i);
      html += '<section class="fcf-day-detail" id="fcf-day-detail-' + i + '" role="tabpanel" aria-labelledby="fcf-day-tab-' + i + '" data-fcf-day-detail="' + i + '"' + (i === 0 ? '' : ' hidden') + '>' +
        _buildSelectedHero(wx, day, i) +
        _buildHazards(wx, i) +
        _buildMetrics(wx, day, i) +
        _buildHourly(day, i) +
        trendHtml +
      '</section>';
    }
    return html + '</div>';
  }

  function _tripWindowFor(wx) {
    try {
      return _readTripWindow(wx && wx.days);
    } catch (_) { return null; }
  }

  function _buildDayList(wx) {
    return _buildDayTabs(wx) + _buildDayDetails(wx);
  }

  function _hazardAtMs(day, timeStr) {
    var base = null;
    if (day && typeof day.dt === 'number') base = new Date(day.dt * 1000);
    else if (day && day.dateISO) { try { base = new Date(day.dateISO); } catch (_) {} }
    if (!base || isNaN(base.getTime())) return '';
    var m = String(timeStr || '').match(/^(\d{2}):(\d{2})/);
    if (!m) return '';
    var d = new Date(base.getFullYear(), base.getMonth(), base.getDate(),
      parseInt(m[1], 10), parseInt(m[2], 10), 0);
    return String(d.getTime());
  }

  function _notificationsPluginReady() {
    try {
      if (typeof window === 'undefined') return false;
      if (!window.NotificationCenter || typeof window.NotificationCenter.scheduleEvent !== 'function') return false;
      var v = window.localStorage && window.localStorage.getItem('plugin_notifications');
      return v !== 'false';
    } catch (_) { return false; }
  }

  // Remind action: schedule through NotificationCenter (same seam as the
  // timeline widget). Flips the button to a ✓ scheduled state on success.
  function _scheduleForecastReminder(item, button) {
    var nc = typeof window !== 'undefined' ? window.NotificationCenter : null;
    if (!nc || typeof nc.scheduleEvent !== 'function') return;
    var atMs = Number(item.getAttribute && item.getAttribute('data-fcf-haz-at'));
    var name = (item.getAttribute && item.getAttribute('data-fcf-haz-name')) || 'Hazard alert';
    var sub = (item.getAttribute && item.getAttribute('data-fcf-haz-sub')) || '';
    var scheduled = nc.scheduleEvent({
      id: 'forecast-hazard|' + name,
      atMs: isFinite(atMs) ? atMs : Date.now() + 3600000,
      title: 'Weather hazard: ' + name,
      body: sub,
      icon: '⚠️'
    });
    if (!scheduled) return;
    button.classList.add('scheduled');
    button.textContent = '✓ ' + _t('widget.forecastFull.reminderSet', 'Reminder set');
  }

  // Add-to-calendar: canonical Google Calendar seam with an ICS download
  // fallback (same pattern as CelestialOutlookPanel / timeline widget).
  function _addForecastToCalendar(item) {
    var name = (item.getAttribute && item.getAttribute('data-fcf-haz-name')) || 'Weather hazard';
    var atMs = Number(item.getAttribute && item.getAttribute('data-fcf-haz-at'));
    if (!isFinite(atMs)) {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('Hazard time unavailable — try another day', 'warning');
      }
      return;
    }
    var description = (item.getAttribute && item.getAttribute('data-fcf-haz-sub')) || '';
    try {
      if (typeof window !== 'undefined' && typeof window.globalExecuteCalendarAdd === 'function') {
        window.globalExecuteCalendarAdd(null, name, new Date(atMs).toISOString(), {
          type: 'weather', description: description, location: ''
        });
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('Event added to calendar', 'success');
        }
      } else {
        _downloadHazardIcs(name, atMs, description);
      }
    } catch (_) {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('Failed to add event to calendar', 'error');
      }
    }
  }

  function _downloadHazardIcs(name, atMs, description) {
    try {
      var dt = new Date(atMs);
      var pad = function (n) { return n < 10 ? '0' + n : n; };
      var dtStr = dt.getFullYear() + pad(dt.getMonth() + 1) + pad(dt.getDate()) + 'T' + pad(dt.getHours()) + pad(dt.getMinutes()) + '00';
      var desc = description ? '\nDESCRIPTION:' + String(description).replace(/\n/g, '\\n') : '';
      var ics = 'BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nDTSTART:' + dtStr + '\nSUMMARY:' + String(name).replace(/[\r\n]/g, ' ') + desc + '\nEND:VEVENT\nEND:VCALENDAR';
      var blob = new Blob([ics], { type: 'text/calendar' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = String(name).replace(/[^a-z0-9]/gi, '_') + '.ics';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('Calendar event downloaded', 'success');
      }
    } catch (_) {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast('Failed to create calendar event', 'error');
      }
    }
  }

  // The action row (.fcf-haz-actions) is a SIBLING of the toggle row
  // (.fcf-haz-item) inside each .fcf-haz-card — the hazard data attributes
  // live on the item. closest('.fcf-haz-item') from an action button walks
  // UP the tree and never finds a sibling, so the action buttons silently
  // did nothing; resolve through the owning card instead (user report:
  // "add to calendar doesn't work").
  function _hazItemForAction(node) {
    var card = node && typeof node.closest === 'function' ? node.closest('.fcf-haz-card') : null;
    return (card && typeof card.querySelector === 'function') ? card.querySelector('.fcf-haz-item') : null;
  }

  // Wire the hazard cards: tap toggles the actions row; action clicks
  // delegate to remind / calendar (no per-row listeners — re-render safe).
  function _wireHazards(slotEl) {
    var list = slotEl.querySelector('.fcf-haz-list');
    if (!list || typeof list.addEventListener !== 'function') return;
    list.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      if (!target || typeof target.closest !== 'function') return;
      var toggle = target.closest('[data-fcf-haz-toggle]');
      if (toggle) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var open = toggle.getAttribute('aria-expanded') === 'true';
        toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
        return;
      }
      var remind = target.closest('[data-fcf-haz-remind]');
      if (remind) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var item = _hazItemForAction(remind);
        if (item) _scheduleForecastReminder(item, remind);
        return;
      }
      var cal = target.closest('[data-fcf-haz-cal]');
      if (cal) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var item2 = _hazItemForAction(cal);
        if (item2) _addForecastToCalendar(item2);
      }
    });
  }

  // Collapsible module headers — single delegated listener on the stack so
  // re-renders never stack per-button handlers. aria-expanded + chevron stay
  // in sync and fold state naturally survives day-tab switches (each day
  // detail keeps its own pre-built modules).
  function _wireFolds(slotEl) {
    var host = slotEl.querySelector('.fcf-stack');
    if (!host || typeof host.addEventListener !== 'function') return;
    host.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      if (!target || typeof target.closest !== 'function') return;
      var btn = target.closest('.fcf-fold-btn');
      if (!btn) return;
      var body = null;
      var targetId = btn.getAttribute && btn.getAttribute('aria-controls');
      if (targetId && slotEl.querySelector) body = slotEl.querySelector('#' + targetId);
      if (!body) return;
      var collapse = !body.hasAttribute || !body.hasAttribute('hidden');
      if (body.hidden !== undefined) body.hidden = collapse;
      if (collapse && typeof body.setAttribute === 'function') body.setAttribute('hidden', '');
      if (!collapse && typeof body.removeAttribute === 'function') body.removeAttribute('hidden');
      btn.setAttribute('aria-expanded', collapse ? 'false' : 'true');
      if (btn.classList && typeof btn.classList.toggle === 'function') {
        btn.classList.toggle('fcf-is-collapsed', collapse);
      }
      if (ev.stopPropagation) ev.stopPropagation();
    });
  }

  function _syncScrollCue(strip, btn) {
    if (!strip || !btn || typeof strip.scrollWidth !== 'number') return;
    var scrollable = strip.scrollWidth > strip.clientWidth + 4;
    var atEnd = strip.scrollLeft >= strip.scrollWidth - strip.clientWidth - 8;
    if (typeof btn.hidden === 'boolean') btn.hidden = !scrollable || atEnd;
  }

  // Hourly scroll affordance: each strip gets a scroll listener + a chevron
  // that scrolls it forward and hides once the strip reaches the end. A
  // single window-resize handler refreshes every cue on the slot.
  function _wireScrollCues(slotEl) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var strips = slotEl.querySelectorAll('[data-fcf-hour-scroll]');
    for (var s = 0; s < strips.length; s++) {
      (function (strip) {
        var wrap = strip.parentElement;
        var btn = wrap && typeof wrap.querySelector === 'function' ? wrap.querySelector('.fcf-hs-btn') : null;
        if (!btn) return;
        if (typeof strip.addEventListener === 'function') {
          strip.addEventListener('scroll', function () { _syncScrollCue(strip, btn); });
        }
        if (typeof btn.addEventListener === 'function') {
          btn.addEventListener('click', function () {
            var reduce = typeof window !== 'undefined' && window.matchMedia &&
              window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (typeof strip.scrollBy === 'function') {
              strip.scrollBy({ left: Math.max(140, Math.round(strip.clientWidth * 0.8)), behavior: reduce ? 'auto' : 'smooth' });
            }
          });
        }
        _syncScrollCue(strip, btn);
      })(strips[s]);
    }
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    if (!slotEl.__fcfResizeWired) {
      slotEl.__fcfSyncCues = function () {
        var all = slotEl.querySelectorAll('[data-fcf-hour-scroll]');
        for (var k = 0; k < all.length; k++) {
          var w = all[k].parentElement;
          var b = w && typeof w.querySelector === 'function' ? w.querySelector('.fcf-hs-btn') : null;
          if (b) _syncScrollCue(all[k], b);
        }
      };
      window.addEventListener('resize', slotEl.__fcfSyncCues);
      slotEl.__fcfResizeWired = true;
    }
  }

  // ── Render into the slot ──────────────────────────────────────
  // Demo fallback entry point (user request: the compact widget's card tap
  // opens THIS panel, so the no-key state must render demo data instead of
  // an eternal "Loading forecast…" shell). Mirrors the compact demo chrome:
  // gold badge + warning notice with an Add API key deep-link.
  function _openFullApiKeySetup() {
    if (typeof window === 'undefined') return;
    try {
      if (window.DemoDataDialog && typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
        window.DemoDataDialog.openApiKeyConfig('openweather');
      } else if (typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) { /* best-effort */ }
  }

  // Demo-mode detection (mirrors the compact widget's WeatherDemoState
  // seam): true when the weather provider key is unavailable, so the shared
  // demo forecast drives both widgets identically.
  function _isWeatherDemo() {
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function') {
        return !!window.WeatherDemoState.isWeatherDemo();
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        return !!(st && (st.available === false || st.demo === true));
      }
    } catch (_) { /* seam unavailable — treat as live */ }
    return false;
  }

  function _renderDemo(slotEl, homeLocation) {
    if (!slotEl) return;
    // Demo content is not live — a later refresh rebuilds the shell.
    slotEl.__fcfRendered = false;
    var demoWx;
    try { demoWx = _buildDemoWeather(); } catch (_) {}
    if (!demoWx || !demoWx.days || !demoWx.days.length) {
      slotEl.innerHTML = '';
      return;
    }
    _render(slotEl, demoWx, homeLocation, { demo: true });
  }

  // Live-fetch failure state (user rule: valid key ⇒ real data or an
  // explicit failure — NEVER demo/sample). Only reached after the demo
  // pre-check passed (the account HAS a weather key), so a failed/empty
  // live fetch must not swap in sample data. Retry re-mounts with a forced
  // refresh.
  function _renderLiveError(slotEl, homeLocation) {
    if (!slotEl) return;
    // The error card replaces live content — a later retry rebuilds.
    slotEl.__fcfRendered = false;
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({ locName: (homeLocation && homeLocation.name) || '' }),
      i18nKey: 'widget.title.forecastFull'
    });
    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
      headerHtml + '<div class="fcf-empty" role="status" aria-live="polite">' +
        '<p class="fcf-empty-text">⚠️ ' + _esc(_t('widget.forecast.liveFail.body', 'Your weather key is connected, but live conditions could not be reached right now. No sample data is shown — retry in a moment.')) + '</p>' +
        '<button type="button" class="ul-cta ul-cta--primary" id="fcf-live-retry" aria-label="' + _esc(_t('widget.forecast.liveFail.retryAria', 'Retry fetching live forecast')) + '">' + _esc(_t('widget.forecast.liveFail.retry', 'Retry')) + '</button>' +
      '</div>', 'forecast-full-widget'
    );
    var retry = slotEl.querySelector('#fcf-live-retry');
    if (retry && typeof retry.addEventListener === 'function') {
      retry.addEventListener('click', function () {
        mountForecastFull(slotEl, { forceRefresh: true });
      });
    }
  }

  function _render(slotEl, wx, homeLocation, opts) {
    if (!slotEl) return;
    opts = opts || {};

    var locName = (homeLocation && homeLocation.name) || '';
    var hazInfo = null;
    if (!opts.demo && wx && Array.isArray(wx.days) && wx.days.length) {
      try {
        var fh = forecastDayHazard(wx.days[0]);
        if (fh && fh.hazards && fh.hazards.length) {
          hazInfo = { count: fh.hazards.length, severity: fh.severity };
        }
      } catch (_) {}
    }
    // "Updated HH:MM" reflects when the shown forecast was rendered/fetched
    // (same convention as the compact widget's meta line).
    var updAt = null;
    if (!opts.demo) {
      try {
        var _now = new Date();
        updAt = (String(_now.getHours()).padStart(2, '0')) + ':' + (String(_now.getMinutes()).padStart(2, '0'));
      } catch (_) {}
    }
    slotEl.__fcfUpdatedAt = updAt;
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({
        demo: opts.demo, locName: locName, hazInfo: hazInfo, updatedAt: updAt,
        noWeather: !opts.demo && slotEl.__fcfSelectedLoc && slotEl.__fcfSelectedLoc !== 'base'
      }),
      actionsHtml: opts.demo ? '' : _fcfHeaderActions(),
      i18nKey: 'widget.title.forecastFull'
    });

    // The day tabs are the single forecast navigation state. Keep the
    // current reading compact and render only the selected day's detail.
    var body = '<div class="fcf-stack">' +
      _buildLocationBar(homeLocation, slotEl.__fcfSelectedLoc) + _buildNow(wx) + _buildDayTabs(wx) + _buildDayDetails(wx) +
      '</div>';

    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' +
      window.BaseWidget.container(headerHtml + '<div class="widget-body">' + body + '</div>', 'forecast-full-widget');

    _wireHazards(slotEl);
    _wireFolds(slotEl);
    _wireScrollCues(slotEl);

    // Wire location pills (user request): the base pill owns the fetched
    // forecast; waypoint pills have no weather, so the header badge flips
    // to the no-weather note and back to the Updated time on base.
    var locPills = slotEl.querySelectorAll('.fcf-loc-pill');
    for (var pi = 0; pi < locPills.length; pi++) {
      (function (pill) {
        pill.addEventListener('click', function () {
          var id = pill.getAttribute('data-fcf-loc') || 'base';
          var allPills = slotEl.querySelectorAll('.fcf-loc-pill');
          for (var qi = 0; qi < allPills.length; qi++) {
            var active = allPills[qi].getAttribute('data-fcf-loc') === id;
            allPills[qi].setAttribute('aria-pressed', active ? 'true' : 'false');
          }
          slotEl.__fcfSelectedLoc = id;
          var metaEl = slotEl.querySelector('.w-meta');
          if (metaEl) {
            if (id === 'base') {
              metaEl.className = 'w-meta fcf-meta-status';
              metaEl.textContent = '🕒 ' + _t('widget.forecast.updated', 'Updated') + ' ' + (slotEl.__fcfUpdatedAt || '');
            } else {
              metaEl.className = 'w-meta fcf-meta-nodata';
              metaEl.textContent = '⚠ ' + _t('widget.forecastFull.noWeather', 'No forecast for this location');
            }
          }
        });
      })(locPills[pi]);
    }

    // Wire the header ⟳ refresh button (user request).
    var refreshBtn = slotEl.querySelector('[data-fcf-refresh]');
    if (refreshBtn && typeof refreshBtn.addEventListener === 'function') {
      refreshBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        mountForecastFull(slotEl, { forceRefresh: true });
      });
    }

    // Day tabs re-render only the detail panels, preserving the tablist
    // contract and keeping a single selected day in the accessibility tree.
    // The ambient "now" strip collapses on Today (hero already shows today)
    // and reappears on future days.
    var tabs = slotEl.querySelectorAll('[data-fcf-day-tab]');
    for (var ti = 0; ti < tabs.length; ti++) {
      (function (tab) {
        tab.addEventListener('click', function () {
          var selected = Number(tab.getAttribute('data-fcf-day-tab'));
          var allTabs = slotEl.querySelectorAll('[data-fcf-day-tab]');
          var panels = slotEl.querySelectorAll('[data-fcf-day-detail]');
          for (var ai = 0; ai < allTabs.length; ai++) {
            var active = Number(allTabs[ai].getAttribute('data-fcf-day-tab')) === selected;
            allTabs[ai].setAttribute('aria-selected', active ? 'true' : 'false');
            allTabs[ai].setAttribute('tabindex', active ? '0' : '-1');
          }
          for (var pi = 0; pi < panels.length; pi++) {
            var visible = Number(panels[pi].getAttribute('data-fcf-day-detail')) === selected;
            if (visible) panels[pi].removeAttribute('hidden');
            else panels[pi].setAttribute('hidden', '');
          }
          var nowBar = slotEl.querySelector('.fcf-now');
          if (nowBar && typeof nowBar.hidden === 'boolean') nowBar.hidden = selected === 0;
          if (tab.focus) tab.focus();
        });
        tab.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft' && ev.key !== 'Home' && ev.key !== 'End')) return;
          var allTabs = slotEl.querySelectorAll('[data-fcf-day-tab]');
          if (!allTabs.length) return;
          var current = Array.prototype.indexOf.call(allTabs, tab);
          var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? allTabs.length - 1 : current + (ev.key === 'ArrowRight' ? 1 : -1);
          if (next < 0) next = allTabs.length - 1;
          if (next >= allTabs.length) next = 0;
          if (ev.preventDefault) ev.preventDefault();
          allTabs[next].click();
        });
      })(tabs[ti]);
    }

    // Demo state: wire the canonical demo badge (same data-gp-action
    // contract as the dashboard widgets + Conditions card) → API-key config.
    if (opts.demo) {
      var demoBadge = slotEl.querySelector('[data-gp-action="demo-api-keys"]');
      if (demoBadge && typeof demoBadge.addEventListener === 'function') {
        var openKeys = function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          _openFullApiKeySetup();
        };
        demoBadge.addEventListener('click', openKeys);
        // Keyboard operation (role=button + tabindex=0): Enter / Space open
        // the API-key config, same as the click path.
        demoBadge.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          openKeys(ev);
        });
      }
    }

  }

  // ── Mount ─────────────────────────────────────────────────────
  // Location-change subscription (user request: clearing the location left
  // the mounted widget stale). Same canonical store signal + re-mount
  // pattern as the compact Forecast widget — one subscription per slot,
  // torn down on unmount.
  function _wireLocationChange(slotEl) {
    try {
      if (typeof window === 'undefined' || !window.globalLocationStore ||
          typeof window.globalLocationStore.onChange !== 'function') return;
      if (slotEl.__fcfLocUnsub) return; // already wired for this slot
      slotEl.__fcfLocUnsub = window.globalLocationStore.onChange(function () {
        if (!slotEl || !slotEl.parentNode) return;
        // Skip no-op broadcasts: a same-location restore (empty payload)
        // must not wipe the panel into the Loading shell + refetch for zero
        // change (mirrors the compact widget's guard). Real changes remount
        // through NORMAL cache semantics (new coords = fresh cache key; a
        // warm location must HIT, not bypass caches).
        try {
          var cur = getHomeLocation();
          if (cur && typeof cur.lat === 'number') {
            var k = _fcfHomeKey({ lat: cur.lat, lon: cur.lon || cur.lng });
            if (k && k === slotEl.__fcfHomeKey) return;
          }
        } catch (_) { /* best-effort */ }
        mountForecastFull(slotEl);
      });
    } catch (_) { /* best-effort */ }
  }

  function mountForecastFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    _wireLocationChange(slotEl);

    var homeLocation = props.homeLocation || getHomeLocation();
    // Mount-time location key — the current on-screen state (same-location
    // restore broadcasts must not remount the panel, see _wireLocationChange).
    var locKey = _fcfHomeKey(homeLocation);
    slotEl.__fcfHomeKey = locKey;

    if (!homeLocation || typeof homeLocation.lat !== 'number' ||
        (typeof homeLocation.lon !== 'number' && typeof homeLocation.lng !== 'number')) {
      slotEl.__fcfRendered = false;
      var h = window.BaseWidget.header('🌤️', 'Forecast Detail', null, { i18nKey: 'widget.title.forecastFull' });
      slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
        h + '<div class="fcf-empty">' +
          '<p class="fcf-empty-text">Set your home location to see the weather forecast.</p>' +
          '<button type="button" class="ul-cta ul-cta--primary" id="fcf-set-location-btn" aria-label="Set home location to enable forecast"><span>📍 Set Location</span></button>' +
        '</div>', 'forecast-full-widget'
      );
      var cta = slotEl.querySelector('#fcf-set-location-btn');
      if (cta && typeof cta.addEventListener === 'function') {
        cta.addEventListener('click', function () {
          if (typeof window !== 'undefined' && typeof window.globalHandleLocationBadgeClick === 'function') {
            try { window.globalHandleLocationBadgeClick(); } catch (_) {}
          }
        });
      }
      return;
    }

    // Use props.weather immediately if provided. Demo-tagged payloads
    // (the compact widget's fallback shape) render through the demo chrome.
    if (props.weather) {
      if (props.weather.demo === true) {
        _renderDemo(slotEl, homeLocation);
      } else {
        _render(slotEl, props.weather, homeLocation);
        slotEl.__fcfRendered = true;
      }
      return;
    }

    // Demo pre-check (user request: hazards missing in Forecast Detail):
    // when the weather provider key is unavailable, render the shared demo
    // forecast — whose deterministic per-location scenario can include
    // rainy/windy days — instead of fetching the server's 'clear' mock,
    // which never crosses a hazard threshold. This keeps the Detail panel's
    // hazard data identical to the dashboard widget's demo data.
    if (_isWeatherDemo()) {
      _renderDemo(slotEl, homeLocation);
      return;
    }

    // Render a loading shell first — the header shows the location/demo
    // badge (aria-busy marks the re-fetch state). A forced refresh of a
    // panel that ALREADY shows live data keeps the current content on
    // screen and swaps in the fresh payload on arrival (no Loading flash).
    var isRefresh = !!props.forceRefresh && slotEl.__fcfRendered === true;
    if (!isRefresh) {
      var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
        metaHtml: _fcfHeaderMeta({ locName: (homeLocation && homeLocation.name) || '' }),
        i18nKey: 'widget.title.forecastFull'
      });
      slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
        headerHtml + '<div class="fcf-empty">Loading forecast…</div>', 'forecast-full-widget'
      );
    }

    // Fetch via server-side RPC (same path as the compact widget)
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        var locInfo = { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' };
        // Mock scenarios are DEMO-ONLY (user rule): the dev scenario override
        // (td_weather_mock_scenario) shapes the no-key demo fallback, never a
        // valid key — this fetch only runs after the demo pre-check passed,
        // so it always requests live mode.
        window.cachedRpc('getWeatherForecast',
          locInfo, 'live', false,
          { forceRefresh: !!props.forceRefresh }
        ).then(function (data) {
          if (data && data.days && data.days.length > 0 && data.isDemo !== true) {
            _render(slotEl, data, homeLocation);
            slotEl.__fcfRendered = true;
          } else {
            // A key is present here (the demo pre-check returned early
            // otherwise), so a failed/empty/silently-mock live fetch shows
            // an explicit failure state — never sample data (user rule).
            _renderLiveError(slotEl, homeLocation);
          }
        }).catch(function () {
          _renderLiveError(slotEl, homeLocation);
        });
      }
    } catch (_) {
      try { _renderLiveError(slotEl, homeLocation); } catch (_) { /* best-effort */ }
    }
  }

  // Refresh hook (user request): re-mounts with forceRefresh so the header
  // ⟳ button re-fetches live data. Same contract as the compact widget's
  // refreshForecastWidget — ChromeMounts + the ⋯ menu already look for
  // window.refresh{WidgetName}Widget.
  function refreshForecastFullWidget(slotEl, data) {
    if (!slotEl) return;
    var props = { forceRefresh: true };
    if (data) {
      if (data.homeLocation) props.homeLocation = data.homeLocation;
      if (data.weather && data.weather.demo === undefined) props.weather = data.weather;
    }
    mountForecastFull(slotEl, props);
  }

  function unmountForecastFull(slotEl) {
    if (slotEl) {
      if (slotEl.__fcfLocUnsub) {
        try { slotEl.__fcfLocUnsub(); } catch (_) { /* best-effort */ }
        slotEl.__fcfLocUnsub = null;
      }
      if (slotEl.__fcfResizeWired && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        try {
          window.removeEventListener('resize', slotEl.__fcfSyncCues);
        } catch (_) { /* best-effort */ }
        slotEl.__fcfResizeWired = false;
        slotEl.__fcfSyncCues = null;
      }
      slotEl.__fcfRendered = false;
      slotEl.__fcfHomeKey = null;
      slotEl.innerHTML = '';
    }
  }

  // ── Window + registry wiring ──────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountForecastFull = mountForecastFull;
    window.unmountForecastFull = unmountForecastFull;
    window.refreshForecastFullWidget = refreshForecastFullWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('ForecastFull', {
        mount: mountForecastFull,
        unmount: unmountForecastFull
      });
    }
    if (window.WidgetRegistry && typeof window.WidgetRegistry.registerMeta === 'function') {
      window.WidgetRegistry.registerMeta('ForecastFull', {
        label: 'Forecast Detail', icon: '🌤️', accent: '#3b82f6',
        category: 'cond', type: 'grid',
        desc: 'Full multi-day forecast with temperature trend graph.',
        pluginId: 'weather'
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountForecastFull, unmountForecastFull, refreshForecastFullWidget };
