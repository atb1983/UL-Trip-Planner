/**
 * ForecastFullWidget.mjs — full Forecast inspector panel.
 * ===================================================================
 *
 * Renders the complete multi-day weather forecast in the right
 * inspector panel (opened by clicking the Forecast dashboard widget).
 * Layout follows the finalized proposal (proposal/forecast-full-panel-
 * mockup.html), adapted to real server data:
 *   - Location selector pills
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

import { _buildDemoWeather, _withEffectiveReading, _readTripWindow, _resolveTripSurface, _isOffline, _hasSavedForecast, precipMmText, dayPrecipPeak, FORECAST_DAYS_SHOWN } from '/js/widgets/ForecastWidget.mjs';
import { forecastDayHazard } from '/js/widgets/WeatherTimelineWidget.mjs';
// Shared hazard ACTION CARD kit (user request): markup + styles + Remind /
// Add-to-calendar wiring live in one module consumed by BOTH forecast
// surfaces (this panel and the compact dashboard widget).
import { WEATHER_HAZARD_CARD_CSS, weatherHazardListHtml, wireWeatherHazardCards, hazardFireMs, hazardRemindersAvailable, hazardTextPlain } from '/js/widgets/WeatherHazardCard.mjs';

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
    + '.fcf-refresh-btn{position:relative;margin:0;padding:0;box-sizing:border-box;width:30px;height:30px;display:grid;place-items:center;border:1px solid rgba(148,163,184,0.22);border-radius:8px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:17px;font-weight:700;line-height:1;cursor:pointer;transition:all 0.18s ease;}'
    // 44×44 hit area without growing the visible 30px control (AGENTS §5.2).
    + '.fcf-refresh-btn::after{content:"";position:absolute;inset:-7px;border-radius:10px;}'
    + '.fcf-refresh-btn:hover{color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.4);background:rgba(6,182,212,0.08);}'
    + '.fcf-refresh-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    // ── The button's OWN states ──
    // The ↻ did the work and said nothing: a forced refresh keeps the current
    // forecast on screen (deliberately — no Loading flash), the re-paint replaces
    // this very button, and the header stamp is the PROVIDER's reading time, so a
    // successful refresh of the same 3-hour block left the card looking exactly
    // as it did before the click (user report: "I don't see a refreshing
    // indicator nor the Updated 22:47 seems updated"). Busy spins and refuses a
    // second click; done states the outcome for a moment on the button the
    // repaint installed.
    + '.fcf-refresh-btn[aria-busy="true"]{cursor:progress;color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.45);}'
    + '.fcf-refresh-btn[aria-busy="true"] .fcf-refresh-glyph{animation:fcf-refresh-spin 0.85s linear infinite;}'
    + '@keyframes fcf-refresh-spin{from{transform:rotate(0deg);}to{transform:rotate(360deg);}}'
    + '.fcf-refresh-btn.is-done{color:var(--success,#10b981);border-color:rgba(16,185,129,0.5);background:rgba(16,185,129,0.10);}'
    + '@media (prefers-reduced-motion: reduce){.fcf-refresh-btn[aria-busy="true"] .fcf-refresh-glyph{animation:none;opacity:0.6;}}'
    // ── "View on OpenWeather" footer link ──
    + '.fcf-ow-link{display:flex;align-items:center;justify-content:center;gap:6px;padding:8px 12px;margin:4px 0 0;border:1px solid rgba(148,163,184,0.18);border-radius:8px;background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:10.5px;font-weight:700;text-decoration:none;cursor:pointer;transition:all 0.18s ease;}'
    + '.fcf-ow-link:hover{color:var(--text-primary,#f8fafc);border-color:rgba(6,182,212,0.4);background:rgba(6,182,212,0.08);}'
    + '.fcf-ow-link:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.fcf-ow-link svg{width:14px;height:14px;flex-shrink:0;}'
    // ── Section headings (5-day window, hazards, module heads) ──
    + '.fcf-sec-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;}'
    + '.fcf-sec-head .fcf-sec-title,.fcf-module-title{margin:0;font-family:var(--font-heading,Sora);font-weight:800;font-size:11.5px;letter-spacing:0.02em;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
    + '.fcf-sec-meta,.fcf-module-meta{font:700 10px var(--font-mono,monospace);color:#8494a8;white-space:nowrap;}'
    // ── Day tabs ──
    // The 5-Day Window strip is a foldable card module (fcf-day-shell); the
    // tab strip sits tight under the module head (which owns the 8px gap).
    + '.fcf-day-shell .fcf-day-tabs{margin-top:0;padding-top:4px;}'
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
    // High/low numbers are color-graded by value via the .fcf-grade-*
    // palette appended at the end of the sheet (no base color rules here,
    // so the palette always wins).
    + '.fcf-day-tab-haz{position:absolute;top:4px;right:4px;width:15px;height:15px;border-radius:50%;display:grid;place-items:center;font-size:9px;line-height:1;color:#f59e0b;background:rgba(245,158,11,0.25);border:1px solid #f59e0b;}'
    + '.fcf-day-tab-haz.red{color:#ef4444;background:rgba(239,68,68,0.25);border:1px solid #ef4444;box-shadow:0 0 8px rgba(239,68,68,0.4);}'
    // ── Selected-day hero ──
    + '.fcf-selected{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 16px;border-radius:14px;background:linear-gradient(135deg,rgba(6,182,212,0.12) 0%,rgba(20,30,50,0.55) 100%);border:1px solid rgba(6,182,212,0.26);box-shadow:0 6px 18px rgba(0,0,0,0.18);position:relative;overflow:hidden;margin-bottom:12px;}'
    + '.fcf-selected-left{display:flex;align-items:center;gap:12px;min-width:0;}'
    + '.fcf-selected-main{min-width:0;}'
    + '.fcf-selected-ico{font-size:38px;line-height:1;flex-shrink:0;filter:drop-shadow(0 0 12px rgba(6,182,212,0.35));}'
    + '.fcf-selected-date{font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);}'
    + '.fcf-selected-cond{font-family:var(--font-heading,Sora);font-weight:850;font-size:18px;line-height:1.2;color:var(--text-primary,#f8fafc);margin:1px 0;}'
    + '.fcf-selected-takeaway{margin-top:4px;font-size:11px;line-height:1.35;color:var(--text-secondary,#94a3b8);font-weight:600;}'
    + '.fcf-selected-right{display:flex;flex-direction:column;align-items:flex-end;flex-shrink:0;}'
    + '.fcf-selected-range{font-family:var(--font-heading,Sora);font-weight:850;font-size:20px;line-height:1;white-space:nowrap;font-variant-numeric:tabular-nums;}'
    // Hero range spans already carry .fcf-grade-* on both high and low; keep
    // only the lo size here — the palette owns both hues.
    + '.fcf-selected-range .lo{font-size:15px;}'
    + '.fcf-range-caption{margin-top:4px;font:700 10px var(--font-mono,monospace);color:#8494a8;}'
    + '.fcf-hero-warn{position:absolute;top:10px;right:10px;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;font-size:10px;line-height:1;cursor:default;}'
    + '.fcf-hero-warn.yellow{color:#f59e0b;background:rgba(245,158,11,0.2);border:1px solid rgba(245,158,11,0.45);}'
    + '.fcf-hero-warn.red{color:#ef4444;background:rgba(239,68,68,0.2);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.4);}'
    // ── TODAY hero: explicit badge + integrated NOW weather row ──
    // User request: the selected-day card must SAY it's Today and show the
    // live current conditions inline (the retired ambient strip folded in).
    // flex-wrap puts the now row on its own full-width line under the
    // existing left (icon/day) + right (hi/lo) flex row.
    + '.fcf-selected-today{flex-wrap:wrap;}'
    + '.fcf-selected-date{display:flex;align-items:center;gap:6px;}'
    + '.fcf-today-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:rgba(6,182,212,0.16);border:1px solid rgba(6,182,212,0.42);color:var(--accent,#22d3ee);font-family:var(--font-mono,monospace);font-size:8.5px;font-weight:850;letter-spacing:0.07em;text-transform:uppercase;line-height:1.4;white-space:nowrap;box-shadow:0 0 10px rgba(6,182,212,0.25);}'
    + '.fcf-hero-date{white-space:nowrap;}'
    + '.fcf-hero-now{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;flex-wrap:wrap;flex:1 1 100%;min-width:0;margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.14);opacity:0.92;}'
    + '.fcf-hero-now-main{display:inline-flex;align-items:center;gap:7px;min-width:0;}'
    + '.fcf-hero-now-live{width:6px;height:6px;border-radius:50%;background:var(--accent,#22d3ee);box-shadow:0 0 6px rgba(6,182,212,0.55);flex-shrink:0;animation:fcfHeroNowPulse 2.2s ease-in-out infinite;}'
    + '.fcf-hero-now-tag{font-family:var(--font-mono,monospace);font-size:8.5px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:var(--text-secondary,#94a3b8);white-space:nowrap;}'
    + '.fcf-hero-now-ico{font-size:15px;line-height:1;}'
    // The Now condition glyph states its meaning in words beside it (user
    // report 2026-11-18: a 🌫️ with no label said nothing).
    + '.fcf-hero-now-cond{font:700 9.5px var(--font-mono,monospace);letter-spacing:0.04em;text-transform:uppercase;color:var(--text-secondary,#94a3b8);white-space:nowrap;}'
    + '.fcf-hero-now-cond:empty{display:none;}'
    + '.fcf-hero-now-temp{font-family:var(--font-heading,Sora);font-weight:850;font-size:15px;line-height:1;font-variant-numeric:tabular-nums;}'
    + '.fcf-hero-now-feel{font:600 10px var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);white-space:nowrap;}'
    + '.fcf-hero-now-active{display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:999px;border:1px solid rgba(6,182,212,0.32);background:rgba(6,182,212,0.10);color:var(--accent,#22d3ee);font:700 9.5px var(--font-mono,monospace);white-space:nowrap;cursor:pointer;appearance:none;-webkit-appearance:none;line-height:1.2;}'
    + '.fcf-hero-now-active:hover{background:rgba(6,182,212,0.16);border-color:rgba(6,182,212,0.45);}'
    + '.fcf-hero-now-active:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.fcf-hero-now-deltas{display:inline-flex;align-items:center;gap:6px;font:650 9px var(--font-mono,monospace);color:var(--text-tertiary,#64748b);white-space:nowrap;}'
    + '.fcf-hero-now-delta{display:inline-flex;align-items:center;gap:2px;}'
    + '.fcf-hero-now-cells{display:inline-flex;align-items:center;gap:12px;font:700 10px var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);margin-left:auto;}'
    + '.fcf-hero-now-cell{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;}'
    + '.fcf-hero-now-cell .fcf-hero-now-ico,.fcf-hero-now-cell .ul-ico-svg,.fcf-hero-now-cell svg{display:inline-flex;width:1em;height:1em;flex:0 0 auto;}'
    + '@keyframes fcfHeroNowPulse{0%,100%{opacity:1}50%{opacity:0.35}}'
    + '@media (prefers-reduced-motion:reduce){.fcf-hero-now-live{animation:none}}'
    // ── Weather hazards & alerts (only rendered when alerts exist) ──
    // Card shell matching the detail modules (fcf-module fcf-metrics-shell):
    // border, radius, tinted background + module-head spacing (user request).
    // The hazard CARDS + their Remind/Calendar chrome are SHARED with the
    // compact dashboard widget via WEATHER_HAZARD_CARD_CSS (user request).
    + '.fcf-hazards{display:flex;flex-direction:column;gap:7px;border:1px solid rgba(148,163,184,0.15);border-radius:10px;background:rgba(148,163,184,0.055);padding:10px 12px;margin-bottom:12px;}'
    + '.fcf-hazards .fcf-sec-head{align-items:center;margin:-2px 0 8px;}'
    + WEATHER_HAZARD_CARD_CSS
    // ── Collapsible detail modules (Day Telemetry / Hourly / Trend) ──
    // container-type:inline-size makes each shell a query container so the
    // metrics grid can collapse its columns based on the shell's REAL width
    // (the inspector is min(480px,92vw)) rather than the viewport.
    + '.fcf-module{border:1px solid rgba(148,163,184,0.15);border-radius:10px;background:rgba(148,163,184,0.055);padding:10px 12px;min-width:0;container-type:inline-size;}'
    // The hourly strip (tall cards + scroll chevron) and the trend chart get
    // extra breathing room top + bottom inside the shell (user requests).
    + '.fcf-module.fcf-hourly-shell{padding-top:14px;padding-bottom:14px;margin-bottom:12px;}'
    + '.fcf-module.fcf-metrics-shell{margin-bottom:12px;}'
    + '.fcf-module.fcf-trend-shell{padding-top:14px;padding-bottom:14px;}'
    + '.fcf-module-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:-2px 0 10px;position:relative;}'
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
    + '.fcf-cell-top{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:26px;}'
    // Fixed line-height + a reserved two-line label row keep the icon and
    // value row at the SAME Y in every cell — when a label wraps (e.g.
    // "WIND / GUSTS" at 4-across widths) it no longer drags the icon down
    // or shifts the value baseline per cell (user request).
    + '.fcf-cell-k{font:700 10px var(--font-mono,monospace);line-height:1.3;letter-spacing:0.04em;text-transform:uppercase;color:#8494a8;}'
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
    + '.fcf-h-details .rain-mm{color:#60a5fa;}'
    + '.fcf-h-details .wind{color:#8494a8;}'
    // margin:0 — neutralize the legacy unscoped _forms.css
    // `button { margin-top:25px }` leak (AGENTS.md §5.2): the chevron is
    // centered with top:50% + translateY(-50%), so the leak's margin-top
    // shoved it 25px BELOW center (user request: "pushed downwards").
    + '.fcf-hs-btn{position:absolute;top:50%;right:8px;transform:translateY(-50%);z-index:2;margin:0;display:grid;place-items:center;width:30px;height:30px;padding:0;border:1px solid rgba(148,163,184,0.3);border-radius:50%;background:rgba(13,21,34,0.88);color:var(--text-secondary,#94a3b8);font-size:14px;line-height:1;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,0.45);transition:color 0.15s ease,background 0.15s ease,border-color 0.15s ease,transform 0.15s ease;}'
    + '.fcf-hs-btn:hover{color:var(--text-accent,#22d3ee);background:rgba(6,182,212,0.14);border-color:rgba(6,182,212,0.35);transform:translateY(-50%) scale(1.08);}'
    + '.fcf-hs-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.fcf-hs-btn::after{content:"";position:absolute;inset:-7px;border-radius:50%;}'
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
    + '@media (prefers-reduced-motion:reduce){.fcf-day-tab,.fcf-hour-card,.fcf-fold-chev,.fcf-hs-btn{transition:none!important}}'
    // ── Temperature color grading ────────────────────────────────
    // The UNIVERSAL temperature grading scale — same 8 classes + hues as
    // the compact widget's canonical fc-grade-* palette (ForecastWidget
    // _tempGradeClass → window.forecastTempGrade). Every temperature in
    // this widget (5-day tab highs/lows, selected-day hero range, hourly
    // card temps, hero Now + Feels) carries a matching .fcf-grade-* class;
    // this block sits at the end so no earlier equal-specificity color
    // rule can override it. warn/severe/extreme were previously missing
    // (hot-day temps ≥34° rendered ungraded).
    + '.fcf-grade-freezing{color:#93c5fd}.fcf-grade-cold{color:#67e8f9}.fcf-grade-mild{color:#6ee7b7}.fcf-grade-warm{color:#ffffff}.fcf-grade-hot{color:#facc15}.fcf-grade-warn{color:#fb923c}.fcf-grade-severe{color:#ef4444}.fcf-grade-extreme{color:#dc2626}'
    // Day Telemetry severity grading — the SAME wx-* classes and hues the
    // Active Trip conditions card grades its metric cells with (that card's
    // .atf-cond-cell .val.wx-* block), driven by the canonical WeatherGrades
    // thresholds. Without them these four values all read the same white, so a
    // 100% rain peak and a 5% one looked identical.
    + '.fcf-cell-v.wx-calm{color:#6ee7b7}.fcf-cell-v.wx-moderate{color:#fcd34d}.fcf-cell-v.wx-strong{color:#fb923c}.fcf-cell-v.wx-extreme{color:#f87171}'
    + '.fcf-cell-v.wx-low{color:#93c5fd}.fcf-cell-v.wx-possible{color:#60a5fa}.fcf-cell-v.wx-likely{color:#38bdf8}.fcf-cell-v.wx-heavy{color:#2563eb}'
    + '.fcf-cell-v.wx-humid{color:#38bdf8}';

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

  // Temperature grade: delegates to the canonical ForecastWidget._tempGradeClass
  // (exposed as window.forecastTempGrade). No inline fallback — the canonical
  // is loaded before this widget at runtime.
  function _tempGrade(t) {
    if (typeof window !== 'undefined' && typeof window.forecastTempGrade === 'function') {
      return window.forecastTempGrade(t);
    }
    return 'mild';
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
  // ── The forecast's FETCH time ────────────────────────────────
  // The header badge states when THIS app last fetched the shown forecast.
  // It used to be built from `new Date()` at paint time, which made a cache
  // HIT look like a fresh fetch: a panel opened at 22:15 stamped "Updated
  // 22:15" over a payload the server had built at 17:00 (user report).
  // Reading the provider's observation time (`lastUpdatedRaw`) instead traded
  // one lie for another: a real forced refresh that re-reads the same 3-hour
  // block left "Updated" frozen, so the stamp claimed freshness it could not
  // demonstrate (user report: "it says updated but it is not really"). The
  // normalized payload now carries `fetchedAt` — epoch ms of the real fetch,
  // preserved by the server and client caches — so a cache hit states its
  // true age and a refresh moves the stamp. Older payloads fall back to the
  // provider's observation time (`lastUpdatedRaw` / `current.dt`) and then to
  // its formatted location time (`lastUpdated`).
  function _fcfDataStamp(wx) {
    var atMs = null;
    if (wx && typeof wx.fetchedAt === 'number' && isFinite(wx.fetchedAt) && wx.fetchedAt > 0) {
      atMs = wx.fetchedAt;
    } else if (wx && typeof wx.lastUpdatedRaw === 'number' && isFinite(wx.lastUpdatedRaw) && wx.lastUpdatedRaw > 0) {
      atMs = wx.lastUpdatedRaw;
    } else if (wx && wx.current && typeof wx.current.dt === 'number' && isFinite(wx.current.dt) && wx.current.dt > 0) {
      atMs = wx.current.dt * 1000;
    }
    if (atMs !== null) {
      var d = new Date(atMs);
      if (!isNaN(d.getTime())) {
        var hh = String(d.getHours()), mm = String(d.getMinutes());
        return { label: (hh.length < 2 ? '0' + hh : hh) + ':' + (mm.length < 2 ? '0' + mm : mm), atMs: atMs };
      }
    }
    if (wx && typeof wx.lastUpdated === 'string' && /^\d{1,2}:\d{2}$/.test(wx.lastUpdated)) {
      return { label: wx.lastUpdated, atMs: null };
    }
    return null;
  }

  // A cache HIT paints instantly, but `getWeatherForecast` is cached for up to
  // six hours — a panel opened at 22:15 may be handed the payload built at
  // 17:00. Past that window the panel asks ONCE for a fresh copy; the content
  // stays on screen while mountForecastFull swaps the new payload in.
  var FCF_STALE_AFTER_MS = 60 * 60 * 1000;
  function _fcfStaleFetchNeeded(slotEl, wx) {
    if (!slotEl) return false;
    var stamp = _fcfDataStamp(wx);
    if (!stamp || stamp.atMs === null) return false;
    if (Date.now() - stamp.atMs < FCF_STALE_AFTER_MS) return false;
    // One automatic attempt per distinct stale observation: a provider that
    // keeps returning the same old reading must not turn this into a fetch loop.
    if (slotEl.__fcfStaleRefreshFor === stamp.atMs) return false;
    slotEl.__fcfStaleRefreshFor = stamp.atMs;
    return true;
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
      var _hazLabel = hOpts.hazInfo.count === 1
        ? ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.forecast.hazardDetected', '1 hazard detected')) || '1 hazard detected')
        : ((typeof window !== 'undefined' && window.globalT && window.globalT('widget.forecast.hazardsDetected', '{n} hazards detected')) || '{n} hazards detected').replace('{n}', String(hOpts.hazInfo.count));
      hazHtml = '<span class="wt-haz-chip show ' + hOpts.hazInfo.severity + '" title="' + _esc(_hazLabel) + '" role="img" aria-label="' + _esc(_hazLabel) + '">⚠️ ' + hOpts.hazInfo.count + '</span>';
    }
    var badgeHtml;
    if (hOpts.demo) {
      // Canonical demo-data badge (same .plugin-demo-badge + data-gp-action
      // contract as the dashboard widgets, Active Trip hero + Conditions
      // card): gold capsule with ⚠ icon, deep-links to the API-key config.
      // Wired in _render (click + Enter/Space → _openFullApiKeySetup).
      badgeHtml = '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
        ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'DEMO — add API key')) + '"' +
        ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">' +
        '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' +
        _esc(_t('widget.forecastFull.demoBadge', 'DEMO')) +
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
      _esc(_t('widget.forecastFull.refresh', 'Refresh forecast')) + '">' +
      '<span class="fcf-refresh-glyph" aria-hidden="true">↻</span></button>';
  }

  // ── Day helpers ───────────────────────────────────────────────
  function _fcfUiLocale() {
    try {
      var l = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
      return l === 'es' ? 'es-ES' : 'en-US';
    } catch (_) { return 'en-US'; }
  }
  function _fcfLocalizedWeekday(day) {
    try {
      var d = null;
      if (day && typeof day.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(day.date)) {
        d = new Date(day.date + 'T12:00:00');
      } else if (day && Array.isArray(day.hourly) && day.hourly[0] && typeof day.hourly[0].dt === 'number') {
        d = new Date(day.hourly[0].dt * 1000);
      } else if (day && day.start && typeof day.start.dt === 'number') {
        d = new Date(day.start.dt * 1000);
      }
      if (d && !isNaN(d.getTime())) {
        return d.toLocaleDateString(_fcfUiLocale(), { weekday: 'short' });
      }
    } catch (_) {}
    var w = day && day.weekday ? String(day.weekday) : '';
    if (_fcfUiLocale().indexOf('es') === 0) {
      var map = { Sun: 'Dom', Mon: 'Lun', Tue: 'Mar', Wed: 'Mié', Thu: 'Jue', Fri: 'Vie', Sat: 'Sáb' };
      if (map[w]) return map[w];
    }
    return w;
  }
  function _dayName(day, index) {
    return index === 0 ? _t('widget.forecast.today', 'Today') : (_fcfLocalizedWeekday(day) || _t('widget.forecastFull.day', 'Day ' + (index + 1)));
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
    // `precipMm` is the day's heaviest 3h AMOUNT (mm) — a different question
    // from the probability beside it, and the one that says whether a 100%
    // chance is a soak or a trace. Read through the compact widget's ONE peak
    // resolver so both surfaces state the same millimetres.
    var stats = { rain: null, wind: null, gust: null, humidity: null, clouds: null, precipMm: dayPrecipPeak(day) };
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

  // Today is a moving target: the server builds Today's hourly list from the
  // payload's own observation time (blocks after `current.dt`), which is
  // correct AT FETCH — but the forecast is served from a six-hour client
  // cache, so a panel opened at 22:15 can receive the list built at 17:00,
  // where 17:00 and 20:00 were "next" then and are the past now. Today's
  // strip, trend and hazard detection therefore read only slots whose epoch is
  // still ahead, so no expired hour and no expired warning is presented as a
  // forecast (user report: "showing hours cells or warnings from the past").
  // A slot without a `dt` cannot be placed on the clock and is kept.
  function _futureHours(day) {
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    var now = Date.now(), out = [];
    for (var i = 0; i < hours.length; i++) {
      var entry = hours[i];
      // Provider `dt` is epoch SECONDS (the normalized payload contract).
      if (entry && typeof entry.dt === 'number' && isFinite(entry.dt) && entry.dt * 1000 <= now) continue;
      out.push(entry);
    }
    return out;
  }

  function _hazardForDay(day, index) {
    try {
      // Today's detection reads only the slots still ahead: a hazard whose
      // hour has passed is history, not a warning.
      var source = (index === 0 && day && Array.isArray(day.hourly))
        ? Object.assign({}, day, { hourly: _futureHours(day) })
        : day;
      return forecastDayHazard(source);
    } catch (_) { return null; }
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
    return '<span class="fcf-module-meta">🌅 ' + _esc(rise || '--') + ' · 🌇 ' + _esc(set || '--') + '</span>';
  }

  // ── Location pills (user request): a horizontal scrollable pill grid of
  // the trip's available locations — the base location first, then the
  // draft's destinations (waypoints/camps). Only the base pill has a fetched
  // forecast; selecting a waypoint pill shows the no-weather header state.
  // ── Trip places for the location pills ────────────────────────
  // The pills are keyed by the SAME ids `_buildLocationBar` renders (base,
  // wp_<i>, dest), so a pill resolves to the place it names and the shared
  // ForecastPlace model can answer for it. Reads the designer draft the bar
  // itself reads (td_shell_designer_draft) — one place shape, one key.
  function _fcfReadDraft() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        if (raw) return JSON.parse(raw);
      }
    } catch (_) {}
    return null;
  }
  function _fcfBasePlace(homeLocation) {
    if (!homeLocation || typeof homeLocation.lat !== 'number') return null;
    var lon = typeof homeLocation.lon === 'number' ? homeLocation.lon : homeLocation.lng;
    if (typeof lon !== 'number') return null;
    return { lat: homeLocation.lat, lon: lon, name: homeLocation.name || '', label: homeLocation.name || '', key: 'base' };
  }
  function _fcfPlaceFromId(id, homeLocation, draft) {
    if (!id || id === 'base') return _fcfBasePlace(homeLocation);
    if (!draft) return null;
    if (id.indexOf('wp_') === 0) {
      var i = Number(id.slice(3));
      var d = Array.isArray(draft.destinations) ? draft.destinations[i] : null;
      if (!d) return null;
      if (typeof d === 'string') return { lat: null, lon: null, name: d, label: d, key: id };
      var dName = d.name || d.title || ('Waypoint ' + (i + 1));
      return { lat: Number(d.lat), lon: Number(d.lon), name: dName, label: dName, key: id };
    }
    if (id === 'dest') {
      return {
        lat: Number(draft.destinationLat),
        lon: Number(draft.destinationLon),
        name: draft.destination || '',
        label: draft.destination || '',
        key: 'dest'
      };
    }
    return null;
  }
  // Every place the pills offer, base first — the pool the 50 km reuse rule
  // searches when this pill has no copy of its own.
  function _fcfPlaces(homeLocation, draft) {
    var out = [];
    var base = _fcfBasePlace(homeLocation);
    if (base) out.push(base);
    if (draft) {
      if (Array.isArray(draft.destinations)) {
        for (var i = 0; i < draft.destinations.length; i++) {
          var p = _fcfPlaceFromId('wp_' + i, homeLocation, draft);
          if (p) out.push(p);
        }
      } else if (draft.destination) {
        var dp = _fcfPlaceFromId('dest', homeLocation, draft);
        if (dp) out.push(dp);
      }
    }
    return out;
  }

  function _buildLocationBar(homeLocation, selectedLoc, tripAware) {
    var locName = (homeLocation && homeLocation.name) || 'Base Location';
    selectedLoc = selectedLoc || 'base';
    var pressed = function (id) { return selectedLoc === id ? 'true' : 'false'; };
    var pillsHtml = '<button type="button" class="fcf-loc-pill" data-fcf-loc="base" aria-pressed="' + pressed('base') + '">📍 ' + _esc(locName) + '</button>';
    try {
      // Only a trip surface offers the trip's places; a plain mount offers the
      // place it is showing, which is why the draft is not even read here.
      var draft = null;
      if (tripAware && typeof window !== 'undefined' && window.localStorage) {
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

    // A one-place group is not a chooser: on a plain mount the group states
    // the location instead of promising a choice between nothing and nothing.
    var groupLabel = tripAware
      ? _t('widget.forecastFull.selectLocation', 'Select forecast waypoint or camp')
      : _t('widget.forecast.loc.aria', 'Forecast location');
    return '<div class="fcf-loc-pills" role="group" aria-label="' + _esc(groupLabel) + '">' +
      pillsHtml +
    '</div>';
  }
  // ── Collapsible module chrome ─────────────────────────────────
  // Accordion-style: the trigger is a real button inside the module h2 so
  // heading structure + keyboard semantics survive. One module per day
  // detail gets unique fold ids (panels are pre-built for tab switching).
  // opts: { collapsed: bool — start closed; persist: token — when set the
  // fold state survives reloads under localStorage key td_fcf_folds
  // ({ token: true } while collapsed; removed when expanded). persist may
  // be a literal token ('days' — the whole 5-Day strip) or true → token
  // '<idToken>-<index>' so every per-day detail module keeps its own state
  // (collapsing Day Telemetry on Thursday must not collapse Friday's). }
  function _moduleShell(extraClass, titleKey, titleFallback, metaHtml, bodyHtml, index, idToken, ariaLabel, opts) {
    opts = opts || {};
    var bid = 'fcf-fold-' + idToken + '-' + index;
    var persistTok = (typeof opts.persist === 'string' && opts.persist)
      ? opts.persist
      : (opts.persist ? idToken + '-' + index : null);
    var collapsed = persistTok ? _isFoldCollapsed(persistTok, !!opts.defaultCollapsed) : !!opts.collapsed;
    var persistAttr = persistTok ? ' data-fcf-fold-persist="' + _esc(persistTok) + '"' : '';
    return '<section class="fcf-module ' + extraClass + '" aria-label="' + _esc(ariaLabel || titleFallback) + '">' +
      '<div class="fcf-module-head">' +
        '<h2 class="fcf-module-title"><button type="button" class="fcf-fold-btn' + (collapsed ? ' fcf-is-collapsed' : '') + '" aria-expanded="' + (collapsed ? 'false' : 'true') + '" aria-controls="' + bid + '"' + persistAttr + '>' +
          _esc(_t(titleKey, titleFallback)) + '<span class="fcf-fold-chev" aria-hidden="true">▾</span>' +
        '</button></h2>' +
        // metaHtml is already the final markup (a bare string here would
        // nest a second .fcf-module-meta wrapper, as the hourly/trend meta did).
        (metaHtml || '') +
      '</div>' +
      '<div class="fcf-fold-body" id="' + bid + '"' + (collapsed ? ' hidden' : '') + '>' + bodyHtml + '</div>' +
    '</section>';
  }

  // ── Fold-state persistence (user request) ─────────────────────────────
  // Namespace td_fcf_folds — a JSON map of fold token → explicit boolean.
  // Every collapsible shell opts in: the 5-Day strip under the literal
  // token 'days' (expanded by default — it carries the day tabs), and each
  // per-day detail module under '<module>-<dayIndex>' so Day Telemetry can
  // stay collapsed on Thursday while Friday's stays open. Detail modules
  // (metrics, hourly, trend) default COLLAPSED for new users; expanding
  // writes an explicit false so the choice survives reloads against the
  // collapsed default (absence means "not set → use the default").
  var _FCF_FOLDS_KEY = 'td_fcf_folds';
  function _readFolds() {
    try {
      var raw = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage.getItem(_FCF_FOLDS_KEY) : null;
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (_) { return {}; }
  }
  function _isFoldCollapsed(token, defaultCollapsed) {
    var folds = _readFolds();
    return Object.prototype.hasOwnProperty.call(folds, token) ? !!folds[token] : !!defaultCollapsed;
  }
  function _persistFold(token, collapsed) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var folds = _readFolds();
      folds[token] = !!collapsed;
      window.localStorage.setItem(_FCF_FOLDS_KEY, JSON.stringify(folds));
    } catch (_) {}
  }

  // ── 5-Day tab strip (with trip-range tint; no backpack chips) ──
  function _buildDayTabs(wx, tripAware) {
    if (!wx || !Array.isArray(wx.days) || !wx.days.length) return '';
    var days = wx.days.slice(0, FORECAST_DAYS_SHOWN), tripWin = _tripWindowFor(wx, tripAware);
    var legend = (tripWin && tripWin.hasTrip)
      ? '<span class="fcf-sec-meta">' + _esc(_t('widget.forecastFull.tripLegend', 'Green = Trip Days')) + '</span>'
      : '';
    var tabs = '<div class="fcf-day-tabs" role="tablist">';
    for (var i = 0; i < days.length; i++) {
      var day = days[i];
      if (!day) continue;
      var haz = _hazardForDay(day, i), inTrip = !!(tripWin && tripWin.hasTrip && tripWin.inTrip(i));
      var cls = inTrip ? ' trip' : '';
      tabs += '<button type="button" id="fcf-day-tab-' + i + '" class="fcf-day-tab' + cls + '" role="tab" aria-selected="' + (i === 0 ? 'true' : 'false') + '" aria-controls="fcf-day-detail-' + i + '" tabindex="' + (i === 0 ? '0' : '-1') + '" data-fcf-day-tab="' + i + '">' +
        '<span class="fcf-day-tab-name">' + _esc(_dayName(day, i)) + '</span>' +
        '<span class="fcf-day-tab-date">' + _esc(_dayDate(day, i)) + '</span>' +
        '<span class="fcf-day-tab-ico" aria-hidden="true">' + _condEmoji(_dayCondition(day)) + '</span>' +
        '<span class="fcf-day-tab-temps"><span class="hi fcf-grade-' + _tempGrade(day.actualHigh) + '">' + _esc(typeof day.actualHigh === 'number' ? Math.round(day.actualHigh) + '°' : '--') + '</span> <span class="lo fcf-grade-' + _tempGrade(day.actualLow) + '">' + _esc(typeof day.actualLow === 'number' ? Math.round(day.actualLow) + '°' : '--') + '</span></span>' +
        _hazardBadge(haz, 'fcf-day-tab-haz') +
      '</button>';
    }
    tabs += '</div>';
    // The 5-Day Window strip is itself a foldable card module — same chrome
    // as the detail shells (user request) — and its collapsed state persists
    // under td_fcf_folds so the strip stays open/closed across visits.
    return _moduleShell('fcf-day-shell', 'widget.forecastFull.daysTitle', '5-Day Window', legend, tabs, 0, 'days',
      _t('widget.forecastFull.daysTitle', '5-Day Window'), { persist: 'days' });
  }

  // ── Selected-day hero ─────────────────────────────────────────
  // TODAY's card says so explicitly (badge) and integrates the live NOW
  // weather inline (user request): current icon/temp/feels + rain/wind/
  // humidity — the old standalone ambient strip, folded into the card as a
  // second row. Future-day cards keep the plain single-row hero.
  function _buildSelectedHero(wx, day, index) {
    if (!day) return '<div class="fcf-empty" role="status">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.forecast.noDayAvailable', 'No forecast day is available.')) || 'No forecast day is available.')) + '</div>';
    var high = typeof day.actualHigh === 'number' ? day.actualHigh : null;
    var low = typeof day.actualLow === 'number' ? day.actualLow : null;
    var condition = _dayCondition(day);
    var haz = _hazardForDay(day, index);
    var hazBadgeHtml = _hazardBadge(haz);
    var isToday = index === 0;
    var dateLabel = (day && day.dateLabel) || '';
    var dateHtml = isToday
      ? '<span class="fcf-today-badge">● ' + _esc(_t('widget.forecast.today', 'Today')) + '</span>' +
        (dateLabel ? ' <span class="fcf-hero-date">' + _esc(dateLabel) + '</span>' : '')
      : _esc(_dayDate(day, index));
    var takeaway = '';
    if (haz && Array.isArray(haz.hazards) && haz.hazards[0] && haz.hazards[0].text) {
      var firstHaz = haz.hazards[0];
      var hzText = String(hazardTextPlain(firstHaz.text)).replace(/\s*(?:around|near)\s+\d{1,2}:\d{2}\s*$/i, '').trim();
      if (hzText) {
        takeaway = hzText + (firstHaz.time ? ' · ' + String(firstHaz.time) : '');
        if (takeaway.length > 90) takeaway = takeaway.slice(0, 87) + '…';
      }
    }
    return '<section class="fcf-selected' + (isToday ? ' fcf-selected-today' : '') + '" aria-labelledby="fcf-selected-title-' + index + '">' +
      '<div class="fcf-selected-left">' +
        '<span class="fcf-selected-ico" aria-hidden="true">' + _condEmoji(condition) + '</span>' +
        '<div class="fcf-selected-main">' +
          '<div class="fcf-selected-date" id="fcf-selected-title-' + index + '">' + dateHtml + '</div>' +
          '<div class="fcf-selected-cond">' + _esc(_shortCond(condition) || '--') + '</div>' +
          (takeaway ? '<div class="fcf-selected-takeaway">' + _esc(takeaway) + '</div>' : '') +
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
      _buildHeroNow(wx, day, isToday) +
      hazBadgeHtml +
    '</section>';
  }

  // ONE numeric reading from a provider slot. Providers state `temp` as a
  // NUMBER but `feel` as a STRING with its unit ("12°C"), which is why the
  // number-only guard in the Now row silently dropped the felt temperature on
  // every real payload: the hero showed the real temp and no "Feels" reading
  // (user report: "here shows the real temp and the feel like temp"). Accept
  // both spellings, and `feelsLike` as the alias other sources use.
  function _slotNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string' && v !== '') {
      var n = parseFloat(v);
      return isFinite(n) ? n : null;
    }
    return null;
  }

  // NOW row inside TODAY's hero card. Values come from wx.current with the
  // same fallback to the day's peak stats the retired ambient strip used,
  // so live data (temp/feel/condition on current) wins over the day model.
  function _buildHeroNow(wx, day, isToday) {
    if (!isToday || !wx || !wx.current) return '';
    var cur = wx.current;
    var temp = _slotNum(cur.temp);
    // Provider feels-like (OpenWeather/WeatherNext). Accept common field spellings.
    var feel = _slotNum(cur.feel != null ? cur.feel : (cur.feelsC != null ? cur.feelsC : (cur.feelsLike != null ? cur.feelsLike : cur.feels_like)));
    var cond = typeof cur.condition === 'string' && cur.condition ? cur.condition : _dayCondition(day);
    var stats = _dayMaxStats(day);
    var rain = typeof cur.rain === 'number' ? cur.rain : stats.rain;
    var wind = typeof cur.wind === 'number' ? cur.wind : stats.wind;
    var humidity = typeof cur.humidity === 'number' ? cur.humidity : stats.humidity;
    // The NOW reading's own amount, then the day's peak: the live block and
    // the day are different statements, so the live one wins when it exists.
    var nowMm = precipMmText(typeof cur.precipMm === 'number' ? cur.precipMm : stats.precipMm);
    // The seasonally-aware reading (Trip Dialed Real Feel). Show either provider
    // feels-like or Real Feel based on the weather feel preference; deltas live
    // in the explanation dialog, not the hero row.
    var _feelMode = 'tripdialer';
    try {
      if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function' && window.getWeatherFeelMode() === 'openweather') _feelMode = 'openweather';
    } catch (_) {}
    var active = _slotNum(cur.effectiveC);
    var showActive = (_feelMode === 'tripdialer' && active != null);
    var showFeels = !showActive && feel != null;
    if (!showActive && !showFeels && _feelMode === 'openweather' && active != null) {
      // No provider feels-like available; fall back to Real Feel so we still show a reading.
      showActive = true;
    }
    if (temp == null && feel == null && active == null && !cond) return '';
    var activeTitle = _t('widget.forecastFull.activeTitle',
      'Trip Dialed Real Feel — seasonally adjusted for sun, wind, ground, trend, terrain and humidity');
    var main = '<span class="fcf-hero-now-live" aria-hidden="true"></span>' +
      '<span class="fcf-hero-now-tag">' + _esc(_t('widget.forecastFull.nowLabel', 'Now')) + '</span>' +
      (cond ? '<span class="fcf-hero-now-ico" aria-hidden="true">' + _condEmoji(cond) + '</span>' : '') +
      (cond ? '<span class="fcf-hero-now-cond">' + _esc(_shortCond(cond)) + '</span>' : '') +
      (temp != null ? '<span class="fcf-hero-now-temp fcf-grade-' + _tempGrade(temp) + '">' + _esc(Math.round(temp) + '°') + '</span>' : '') +
      (showFeels ? '<span class="fcf-hero-now-feel fcf-grade-' + _tempGrade(feel) + '">' + _esc(_t('widget.forecastFull.feels', 'Feels')) + ' ' + _esc(Math.round(feel) + '°') + '</span>' : '') +
      (showActive ? '<button type="button" class="fcf-hero-now-active" data-fcf-active-explain="1" aria-label="' + _esc(_t('widget.forecast.activeExplainAria', 'Trip Dialed Real Feel: {temp}°. Tap to learn why.').replace('{temp}', String(Math.round(active)))) + '" title="' + _esc(_t('widget.forecast.activeExplainTitle', 'Tap to learn why this is the Trip Dialed Real Feel temperature')) + '">'
        + _esc(_t('widget.forecastFull.active', 'Real feel')) + ' ' + _esc(Math.round(active) + '°') + '</button>' : '');
    var _ffIco = function (name, fallbackSvg) {
      try { var ic = (typeof window !== 'undefined' && window.UL_ICONS) || {}; if (name && ic[name]) return ic[name]; } catch (_) {}
      return fallbackSvg || '';
    };
    var _FF_SVG_DROP = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5s5 5.2 5 9a5 5 0 1 1-10 0c0-3.8 5-9 5-9z"></path></svg>';
    var _ffCell = function (ico, text) {
      return '<span class="fcf-hero-now-cell"><span class="fcf-hero-now-ico" aria-hidden="true">' + ico + '</span><span>' + _esc(String(text || '')) + '</span></span>';
    };
    var cells = '';
    if (rain != null || wind != null || humidity != null) {
      cells = '<span class="fcf-hero-now-cells">' +
        (rain != null ? _ffCell(_ffIco('svgCloudRain', ''), Math.round(rain) + '%' + (nowMm ? ' · ' + nowMm : '')) : '') +
        (wind != null ? _ffCell(_ffIco('svgWind', ''), Math.round(wind) + ' km/h') : '') +
        (humidity != null ? _ffCell(_FF_SVG_DROP, Math.round(humidity) + '%') : '') +
      '</span>';
    }
    if (!main) return '';
    return '<div class="fcf-hero-now" role="group" aria-label="' + _esc(_t('widget.forecastFull.now', 'Current conditions')) + '">' +
      '<span class="fcf-hero-now-main">' + main + '</span>' + cells +
    '</div>';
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
  // Wind / rain / humidity severity — the canonical WeatherGrades thresholds
  // (src/utils/WeatherGrades.mjs), the same module the AT conditions card and
  // the designer env card grade with. The inline fallbacks mirror the module
  // verbatim so a pre-bridge build still grades instead of flattening.
  var _WG = (typeof window !== 'undefined' && window.WeatherGrades) || {};
  function _gradeWind(w) {
    if (_WG.windGrade) return _WG.windGrade(w);
    if (typeof w !== 'number' || !isFinite(w)) return '';
    if (w < 12) return 'wx-calm';
    if (w < 25) return 'wx-moderate';
    if (w < 40) return 'wx-strong';
    return 'wx-extreme';
  }
  function _gradeRain(r) {
    if (_WG.rainGrade) return _WG.rainGrade(r);
    if (typeof r !== 'number' || !isFinite(r)) return '';
    if (r <= 10) return 'wx-low';
    if (r < 30) return 'wx-possible';
    if (r < 60) return 'wx-likely';
    return 'wx-heavy';
  }
  function _gradeHumidity(h) {
    if (_WG.humidityGrade) return _WG.humidityGrade(h);
    if (typeof h !== 'number' || !isFinite(h)) return '';
    return h > 80 ? 'wx-humid' : '';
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

  function _metricCell(labelKey, labelFallback, icon, value, sub, gradeCls) {
    return '<div class="fcf-cell">' +
      '<div class="fcf-cell-top"><span class="fcf-cell-k">' + _esc(_t(labelKey, labelFallback)) + '</span><span class="fcf-cell-ico" aria-hidden="true">' + icon + '</span></div>' +
      '<div class="fcf-cell-v' + (gradeCls ? ' ' + gradeCls : '') + '">' + value + '</div>' +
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
    // Chance leads, AMOUNT follows — the sub line is where the peak amount
    // belongs, so a 100% soak and a 100% trace stop reading the same (user
    // report: "we are missing rain mm").
    var rainMmText = precipMmText(stats.precipMm);
    // A stated amount needs no "Dry" caption (the two would contradict each
    // other); a probability keeps the word and the amount follows it.
    var rainWord = (stats.rain != null && (stats.rain > 0 || !rainMmText)) ? _rainWord(stats.rain) : '';
    var rainSub = rainWord + (rainMmText ? (rainWord ? ' · ' : '') + rainMmText : '');
    var humSub = stats.humidity != null ? _humidityWord(stats.humidity) : '';
    var cloudSub = stats.clouds != null ? _cloudWord(stats.clouds) : '';
    var grid = '<div class="fcf-metrics-grid">' +
      _metricCell('widget.forecastFull.mRain', 'Rain Peak', '🌧️', rainVal, rainSub, _gradeRain(stats.rain)) +
      _metricCell('widget.forecastFull.mWind', 'Wind / Gusts', '💨', windVal, gustTxt || '', _gradeWind(stats.wind)) +
      _metricCell('widget.forecastFull.mHumidity', 'Humidity', '💧', humVal, humSub, _gradeHumidity(stats.humidity)) +
      _metricCell('widget.forecastFull.mClouds', 'Cloud Cover', '☁️', cloudVal, cloudSub) +
    '</div>';
    return _moduleShell('fcf-metrics-shell', 'widget.forecastFull.telemetryTitle', 'Day Telemetry',
      _sunMeta(day, wx), grid, index == null ? 0 : index, 'metrics', _t('widget.forecastFull.telemetryTitle', 'Day Telemetry'),
      { persist: true, defaultCollapsed: true });
  }

  // ── Hourly Telemetry module (scrollable strip + chevron) ──────
  function _buildHourly(day, index) {
    var hours = index === 0
      ? _futureHours(day)
      : (day && Array.isArray(day.hourly) ? day.hourly : []);
    if (!hours.length) {
      return _moduleShell('fcf-hourly-shell', 'widget.forecastFull.hourlyTitle', 'Hourly Telemetry', '',
        '<div class="fcf-hourly-empty" role="status">' + _esc(_t('widget.forecastFull.hourlyEmpty', 'No hourly forecast is available for this day.')) + '</div>',
        index, 'hourly', _t('widget.forecastFull.hourlyTitle', 'Hourly Telemetry'),
        { persist: true, defaultCollapsed: true });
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
      // The hour's own 3h amount, on its own detail row: the chance alone made
      // every wet hour look alike, and the row only exists when the payload
      // states an amount (never "0 mm").
      var hourMm = precipMmText(slot.precipMm);
      cards += '<div class="fcf-hour-card">' +
        '<span class="fcf-h-time">' + _esc(time) + '</span>' +
        '<span class="fcf-h-ico" aria-hidden="true">' + _condEmoji(slot.condition) + '</span>' +
        '<span class="fcf-h-temp fcf-grade-' + _tempGrade(slot.temp) + '">' + _esc(temp) + '</span>' +
        '<span class="fcf-h-details">' +
          '<span class="rain">🌧️ ' + _esc(rain) + '</span>' +
          (hourMm ? '<span class="rain-mm">💧 ' + _esc(hourMm) + '</span>' : '') +
          '<span class="wind">💨 ' + _esc(wind) + '</span>' +
        '</span>' +
      '</div>';
    }
    if (!cards) {
      return _moduleShell('fcf-hourly-shell', 'widget.forecastFull.hourlyTitle', 'Hourly Telemetry', '',
        '<div class="fcf-hourly-empty" role="status">' + _esc(_t('widget.forecastFull.hourlyEmpty', 'No hourly forecast is available for this day.')) + '</div>',
        index, 'hourly', _t('widget.forecastFull.hourlyTitle', 'Hourly Telemetry'),
        { persist: true, defaultCollapsed: true });
    }
    var rangeNote = (firstTime && lastTime && firstTime !== lastTime)
      ? '<span class="fcf-module-meta">' + _esc(firstTime + '–' + lastTime) + '</span>' : '';
    var body = '<div class="fcf-hourly-scroll-wrap">' +
        '<div class="fcf-hourly-grid" data-fcf-hour-count="' + count + '" data-fcf-hour-scroll="1">' + cards + '</div>' +
        '<button type="button" class="fcf-hs-btn" aria-label="' + _esc(_t('widget.forecastFull.scrollAria', 'Scroll hourly forecast to later hours')) + '" title="' + _esc(_t('widget.forecastFull.scrollAria', 'Scroll hourly forecast to later hours')) + '">❯</button>' +
      '</div>';
    return _moduleShell('fcf-hourly-shell', 'widget.forecastFull.hourlyTitle', 'Hourly Telemetry', rangeNote,
      body, index, 'hourly', _t('widget.forecastFull.hourlyTitle', 'Hourly Telemetry'),
      { persist: true, defaultCollapsed: true });
  }

  // ── Temperature Trend Curve module (degree-labeled chart) ─────
  // Smooth hourly-temp curve on a degree-labeled axis: dashed gridlines at
  // the day's low/mid/high with ° labels, colored dots on the curve's
  // high/low points with their values, and a legend. Geometry mirrors the
  // finalized mockup (viewBox 0 0 420 100).
  function _trendChartSvg(day, index) {
    var hours = index === 0
      ? _futureHours(day)
      : (day && Array.isArray(day.hourly) ? day.hourly : []);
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
    var hi = typeof day.actualHigh === 'number' ? Math.round(day.actualHigh) : null;
    var lo = typeof day.actualLow === 'number' ? Math.round(day.actualLow) : null;
    var meta = (hi != null || lo != null)
      ? '<span class="fcf-module-meta">' + _esc((hi != null ? hi + '°' : '--') + ' / ' + (lo != null ? lo + '°' : '--')) + '</span>'
      : '';
    return _moduleShell('fcf-trend-shell', 'widget.forecastFull.trendTitle', 'Temperature Trend Curve', meta,
      chart, index, 'trend', _t('widget.forecastFull.trendTitle', 'Temperature Trend Curve'),
      { persist: true, defaultCollapsed: true });
  }

  // ── Weather hazards section (only rendered when alerts exist) ─
  function _alertMeta(n) {
    var word = _t(n === 1 ? 'widget.forecastFull.alertsOne' : 'widget.forecastFull.alertsMany',
      n === 1 ? 'active alert' : 'active alerts');
    return n + ' ' + word;
  }

  function _buildHazards(wx, selectedIndex, tripAware) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var day = wx.days[selectedIndex];
    if (!day) return '';
    var haz = _hazardForDay(day, selectedIndex);
    if (!haz || !haz.hazards || !haz.hazards.length) return '';
    var tripWin = _tripWindowFor(wx, tripAware);
    if (tripWin && tripWin.hasTrip && tripWin.draft) {
      var _whF = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
      var _wWinF = (_whF && typeof _whF.tripWindowFromDraft === 'function') ? _whF.tripWindowFromDraft(tripWin.draft) : null;
      if (_whF && _wWinF && typeof _whF.classifyHazardList === 'function') {
        var _classifiedF = _whF.classifyHazardList(haz.hazards, _wWinF);
        var _hasInWinSevereF = _classifiedF.some(function (h) { return !h.outsideTrip && (h.displaySeverity === 'red' || h.severity === 'red'); });
        var _hasAnyInWinF = _classifiedF.some(function (h) { return !h.outsideTrip; });
        haz = Object.assign({}, haz, {
          hazards: _classifiedF,
          severity: _hasInWinSevereF ? 'red' : (_hasAnyInWinF || _classifiedF.length ? 'yellow' : null)
        });
      }
    }
    // Section head stays local; the action CARDS come from the shared
    // WeatherHazardCard kit (identical markup to the compact widget's Today
    // hazard list — one implementation, one look, same actions).
    return '<section class="fcf-hazards" aria-label="' + _esc(_t('widget.forecastFull.hazardsTitle', 'Weather Hazards & Alerts')) + '">' +
      '<div class="fcf-sec-head"><h2 class="fcf-sec-title">' + _esc(_t('widget.forecastFull.hazardsTitle', 'Weather Hazards & Alerts')) + '</h2>' +
      '<span class="fcf-sec-meta">' + _esc(_alertMeta(haz.hazards.length)) + '</span></div>' +
      '<div class="fcf-haz-list">' +
      weatherHazardListHtml(haz, {
        name: _dayName(day, selectedIndex),
        atMsFor: function (hz) { return hazardFireMs(day, hz.time); },
        showRemind: hazardRemindersAvailable(),
                showInternalCal: !!(typeof window !== 'undefined' && window.PlannedTrips && typeof window.PlannedTrips.save === 'function'),
        actionsOpen: true,
        labels: {
          severe: _t('widget.forecastFull.sevSevere', 'Severe'),
          caution: _t('widget.forecastFull.sevCaution', 'Caution'),
          remind: _t('widget.forecastFull.remindMe', 'Remind me'),
          cal: _t('widget.forecastFull.addCal', 'Add to calendar')
        }
      }) +
      '</div></section>';
  }

  // ── Selected-day detail assembly ──────────────────────────────
  function _buildDayDetails(wx, tripAware) {
    if (!wx || !Array.isArray(wx.days) || !wx.days.length) return '';
    var days = wx.days.slice(0, FORECAST_DAYS_SHOWN), html = '<div class="fcf-selected-detail">';
    for (var i = 0; i < days.length; i++) {
      var day = days[i];
      if (!day) continue;
      var trendHtml = _buildDayTrend(day, i);
      html += '<section class="fcf-day-detail" id="fcf-day-detail-' + i + '" role="tabpanel" aria-labelledby="fcf-day-tab-' + i + '" data-fcf-day-detail="' + i + '"' + (i === 0 ? '' : ' hidden') + '>' +
        _buildSelectedHero(wx, day, i) +
        _buildHazards(wx, i, tripAware) +
        _buildMetrics(wx, day, i) +
        _buildHourly(day, i) +
        trendHtml +
      '</section>';
    }
    return html + '</div>';
  }

  // ── Trip context is a PROPERTY OF THE SURFACE ── and ONE rule, imported:
  // the panel reads the same declaration the compact widget does
  // (`_resolveTripSurface` — props.activeTripSummary, or the `surface` prop
  // globalOpenWidgetFullPanel() attaches). The panel used to read the
  // active-trip draft from ANY mount, so the detail view opened from the
  // DASHBOARD still tinted trip days, listed the trip's waypoints as forecast
  // places and classified hazards against the trip window. The answer sticks
  // to the slot because the panel re-mounts itself (location change / ↻)
  // without props.
  function _tripWindowFor(wx, tripAware) {
    if (!tripAware) return null;
    try {
      return _readTripWindow(wx && wx.days);
    } catch (_) { return null; }
  }

  function _buildDayList(wx, tripAware) {
    return _buildDayTabs(wx, tripAware) + _buildDayDetails(wx, tripAware);
  }

  // Hazard action labels — resolved once per render from the shared catalog
  // and handed to the shared WeatherHazardCard wiring (Remind / Calendar
  // toasts included; the widgets must read from the same strings).
  function _hazardActionLabels() {
    return {
      remind: _t('widget.forecastFull.remindMe', 'Remind me'),
      reminderSet: _t('widget.forecastFull.reminderSet', 'Reminder set'),
      reminderFailed: _t('widget.forecastFull.toastReminderFailed', 'Could not set reminder'),
      calGoogle: _t('widget.forecastFull.addGoogleCal', 'Add to Google Calendar'),
      calInternal: _t('widget.forecastFull.addCal', 'Add to calendar'),
      calInternalAdded: _t('widget.forecastFull.toastAddedCal', 'Added to calendar'),
      calInternalUnavailable: _t('widget.forecastFull.toastCalUnavailable', 'Calendar is not available right now'),
      eventAdded: _t('widget.forecastFull.toastEventAdded', 'Event added to Google Calendar'),
      eventFailed: _t('widget.forecastFull.toastEventFailed', 'Failed to add event to calendar'),
      icsSaved: _t('widget.forecastFull.toastIcsSaved', 'Calendar event downloaded'),
      icsFailed: _t('widget.forecastFull.toastIcsFailed', 'Failed to create calendar event'),
      noTime: _t('widget.forecastFull.toastNoTime', 'Hazard time unavailable — try another day')
    };
  }

  function _showFcfActiveFeelExplanation(slotEl) {
    var title = _t('widget.forecast.activeExplainDialogTitle', 'Why “Trip Dialed Real Feel”?');
    var intro = _t('widget.forecast.activeExplainIntroSimple',
      'Trip Dialed Real Feel adjusts for conditions and movement, so it can differ from air temperature and feels-like.');
    var data = null;
    try { data = slotEl && slotEl.__fcfNowFeelExplain ? slotEl.__fcfNowFeelExplain : null; } catch (_) { data = null; }

    function _fmtTemp(v) {
      if (typeof v !== 'number' || !isFinite(v)) return '—';
      return Math.round(v) + '°';
    }
    function _fmtDelta(v) {
      if (typeof v !== 'number' || !isFinite(v) || Math.abs(v) < 0.05) return '';
      var n = Math.round(v * 10) / 10;
      var s = (Math.abs(n - Math.round(n)) < 0.001 ? String(Math.round(n)) : n.toFixed(1));
      return (n > 0 ? '+' : '') + s + '°';
    }
    function _svg(kind) {
      var common = 'class="fcx-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
      if (kind === 'air') return '<svg ' + common + '><path d="M14 14.8V5.5a2 2 0 1 0-4 0v9.3a4 4 0 1 0 4 0Z"></path><path d="M10 9h4"></path></svg>';
      if (kind === 'feels') return '<svg ' + common + '><path d="M12 3v14"></path><path d="M8.5 13.5a3.5 3.5 0 1 0 7 0c0-1.4-.8-2.4-2-3.1V6a1.5 1.5 0 1 0-3 0v4.4c-1.2.7-2 1.7-2 3.1Z"></path><path d="M5 8c1.2-1.2 2.8-1.2 4 0"></path><path d="M15 8c1.2-1.2 2.8-1.2 4 0"></path></svg>';
      if (kind === 'active') return '<svg ' + common + '><path d="M13 2 4 14h6l-1 8 9-12h-6z"></path></svg>';
      if (kind === 'wind') return '<svg ' + common + '><path d="M3 8h10a3 3 0 1 0-3-3"></path><path d="M4 12h13a3 3 0 1 1-3 3"></path><path d="M2 16h7"></path></svg>';
      if (kind === 'sun') return '<svg ' + common + '><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5"></path><path d="M12 19.5V22"></path><path d="M4.9 4.9l1.8 1.8"></path><path d="M17.3 17.3l1.8 1.8"></path><path d="M2 12h2.5"></path><path d="M19.5 12H22"></path><path d="M4.9 19.1l1.8-1.8"></path><path d="M17.3 6.7l1.8-1.8"></path></svg>';
      if (kind === 'ground') return '<svg ' + common + '><path d="M3 18h18"></path><path d="M6 18l2.5-5 2.5 3 2-4 5 6"></path></svg>';
      if (kind === 'trend') return '<svg ' + common + '><path d="M4 18h16"></path><path d="M6 15l4-4 3 3 5-6"></path><path d="M14 8h4v4"></path></svg>';
      if (kind === 'humidity') return '<svg ' + common + '><path d="M12 3s5 5.2 5 9a5 5 0 0 1-10 0c0-3.8 5-9 5-9Z"></path></svg>';
      if (kind === 'terrain') return '<svg ' + common + '><path d="M3 18 9 8l4 5 2-2 6 7"></path><path d="M3 18h18"></path></svg>';
      if (kind === 'wet') return '<svg ' + common + '><path d="M7 17a4 4 0 0 1 0-8 5 5 0 0 1 9.7 1.5A3.5 3.5 0 0 1 16 17Z"></path><path d="M8 20l1-2"></path><path d="M12 21l1-2"></path><path d="M16 20l1-2"></path></svg>';
      return '<svg ' + common + '><circle cx="12" cy="12" r="8"></circle></svg>';
    }

    var providerName = _t('panel.weather.source.live', 'OpenWeatherMap');
    try {
      var src = (typeof window !== 'undefined' && typeof window.getWeatherSource === 'function') ? window.getWeatherSource() : 'live';
      if (src === 'weathernext') providerName = _t('panel.weather.source.weathernext', 'WeatherNext (Google)');
    } catch (_) {}

    var detailsHtml = '';
    if (data) {
      var airTxt = _fmtTemp(data.airC);
      var feelsTxt = _fmtTemp(data.feelsC);
      var activeTxt = _fmtTemp(data.activeC != null ? data.activeC : data.displayC);
      var airLabel = providerName + ' — ' + _t('widget.forecast.activeExplainAirTemp', 'Air temperature');
      var feelsLabel = providerName + ' — ' + _t('widget.forecast.activeExplainProviderFeels', 'Feels like');
      var realFeelLabel = _t('widget.forecast.activeExplainRealFeel', 'Trip Dialed Real Feel');
      var rows = [
        { ico: _svg('air'), label: airLabel, sub: _t('widget.forecast.activeExplainAirSub', 'Normal temperature'), value: airTxt },
        { ico: _svg('feels'), label: feelsLabel, value: feelsTxt },
        { ico: _svg('active'), label: realFeelLabel, value: activeTxt, accent: true }
      ];
      detailsHtml += '<div style="display:grid;gap:8px;">';
      for (var ri = 0; ri < rows.length; ri++) {
        var row = rows[ri];
        detailsHtml += '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid ' + (row.accent ? 'rgba(34,211,238,0.22)' : 'rgba(148,163,184,0.14)') + ';border-radius:12px;background:' + (row.accent ? 'rgba(34,211,238,0.08)' : 'rgba(255,255,255,0.02)') + ';">'
          + '<div style="display:flex;align-items:center;gap:10px;min-width:0;">'
          + '<span style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;color:' + (row.accent ? 'var(--accent,#22d3ee)' : 'var(--text-secondary,#94a3b8)') + ';background:rgba(148,163,184,0.08);flex:0 0 auto;">' + row.ico + '</span>'
          + '<span style="display:flex;flex-direction:column;min-width:0;">'
          + '<span style="font-size:13px;color:var(--text-secondary,#cbd5e1);line-height:1.25;">' + _esc(row.label) + '</span>'
          + (row.sub ? '<span style="font-size:11px;color:var(--text-tertiary,#94a3b8);line-height:1.2;">' + _esc(row.sub) + '</span>' : '')
          + '</span>'
          + '</div>'
          + '<strong style="font-size:16px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;">' + _esc(row.value) + '</strong>'
          + '</div>';
      }
      detailsHtml += '</div>';

      var meta = data.effectiveMeta || null;
      var deltas = meta && meta.deltas ? meta.deltas : null;
      if (deltas) {
        var defs = [
          ['windC', _t('widget.forecastFull.deltaWind', 'wind'), 'wind'],
          ['solarC', _t('widget.forecastFull.deltaSun', 'sun'), 'sun'],
          ['groundC', _t('widget.forecastFull.deltaGround', 'ground'), 'ground'],
          ['trajectoryC', _t('widget.forecastFull.deltaTrend', 'trend'), 'trend'],
          ['humidityC', _t('widget.forecastFull.deltaHumidity', 'humidity'), 'humidity'],
          ['terrainC', _t('widget.forecastFull.deltaTerrain', 'terrain'), 'terrain'],
          ['wetC', _t('widget.forecastFull.deltaWet', 'wet'), 'wet'],
          ['acclimationC', _t('widget.forecastFull.deltaAcclimation', 'acclimation'), 'ground']
        ];
        var chips = '';
        for (var di = 0; di < defs.length; di++) {
          var dv = _fmtDelta(deltas[defs[di][0]]);
          if (!dv) continue;
          var neg = String(dv).charAt(0) === '-';
          chips += '<span style="display:inline-flex;align-items:center;gap:6px;padding:6px 9px;border-radius:999px;background:' + (neg ? 'rgba(56,189,248,0.10)' : 'rgba(251,191,36,0.10)') + ';border:1px solid ' + (neg ? 'rgba(56,189,248,0.20)' : 'rgba(251,191,36,0.20)') + ';font:600 11px var(--font-mono,monospace);color:var(--text-primary,#e2e8f0);white-space:nowrap;">'
            + '<span style="display:inline-flex;align-items:center;color:' + (neg ? '#7dd3fc' : '#fcd34d') + ';">' + _svg(defs[di][2]) + '</span>'
            + _esc(defs[di][1] + ' ' + dv)
            + '</span>';
        }
        if (chips) {
          detailsHtml += '<div style="display:flex;flex-direction:column;gap:8px;">'
            + '<div style="display:flex;align-items:center;gap:6px;font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.05em;">'
            + '<span style="display:inline-flex;align-items:center;color:var(--accent,#22d3ee);">' + _svg('active') + '</span>'
            + '<span>' + _esc(_t('widget.forecast.activeExplainAdjustments', 'Adjustments')) + '</span>'
            + '<span style="font-weight:600;text-transform:none;letter-spacing:0;color:var(--text-tertiary,#94a3b8);">· ' + _esc(realFeelLabel) + '</span>'
            + '</div>'
            + '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + chips + '</div>'
            + '</div>';
        }
      }
    }

    var bodyHtml = '<div style="font-size:13px;line-height:1.5;color:var(--text-primary,#e2e8f0);display:flex;flex-direction:column;gap:12px;">'
      + '<p style="margin:0;color:var(--text-secondary,#94a3b8);">' + _esc(intro) + '</p>'
      + detailsHtml
      + '</div>';
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
        window.globalShowSharedModal({ id: 'fc-active-temp-explain', title: title, bodyHtml: bodyHtml });
        return;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(title, _t('widget.forecastFull.active', 'Real feel'));
      }
    } catch (_) {}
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
      // Persist folds that opted in — explicit boolean so expanding a
      // default-collapsed module survives reloads.
      var persistTok = btn.getAttribute && btn.getAttribute('data-fcf-fold-persist');
      if (persistTok) _persistFold(persistTok, collapse);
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
  // One state card, two copies — the SAME pair the compact widget renders, so
  // the dashboard card and its detail panel can never describe one offline trip
  // two different ways (the offline/cache seams are imported from it rather
  // than re-derived here).
  function _renderStateCard(slotEl, homeLocation, opts) {
    if (!slotEl) return;
    // The state card replaces live content — a later retry rebuilds.
    slotEl.__fcfRendered = false;
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({ locName: (homeLocation && homeLocation.name) || '' }),
      i18nKey: 'widget.title.forecastFull'
    });
    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
      headerHtml + '<div class="fcf-empty fcf-empty--' + opts.variant + '" role="status" aria-live="polite">' +
        '<p class="fcf-empty-text">' + opts.ico + ' ' + _esc(opts.text) + '</p>' +
        '<button type="button" class="ul-cta ul-cta--primary" id="fcf-live-retry" aria-label="' + _esc(opts.retryAria) + '">' + _esc(opts.retry) + '</button>' +
      '</div>', 'forecast-full-widget'
    );
    var retry = slotEl.querySelector('#fcf-live-retry');
    if (retry && typeof retry.addEventListener === 'function') {
      retry.addEventListener('click', function () {
        mountForecastFull(slotEl, { forceRefresh: true });
      });
    }
  }

  function _renderLiveError(slotEl, homeLocation) {
    _renderStateCard(slotEl, homeLocation, {
      variant: 'live',
      ico: '⚠️',
      text: _t('widget.forecast.liveFail.body', 'Your weather key is connected, but live conditions could not be reached right now. No sample data is shown — retry in a moment.'),
      retryAria: _t('widget.forecast.liveFail.retryAria', 'Retry fetching live forecast'),
      retry: _t('widget.forecast.liveFail.retry', 'Retry'),
    });
  }

  // Offline with nothing saved says exactly that — never the key-connection
  // copy, which describes a server problem this user does not have.
  function _renderOfflineUnavailable(slotEl, homeLocation) {
    _renderStateCard(slotEl, homeLocation, {
      variant: 'offline',
      ico: '📴',
      text: _t('widget.forecast.offlineFail.body', 'No forecast available — you are offline and none is saved for this place yet. Reconnect to load one.'),
      retryAria: _t('widget.forecast.offlineFail.retryAria', 'Retry loading the forecast'),
      retry: _t('widget.forecast.offlineFail.retry', 'Retry'),
    });
  }

  function _renderFetchFailure(slotEl, homeLocation) {
    if (_isOffline()) _renderOfflineUnavailable(slotEl, homeLocation);
    else _renderLiveError(slotEl, homeLocation);
  }

  function _render(slotEl, wx, homeLocation, opts) {
    if (!slotEl) return;
    opts = opts || {};
    // Same seam rule as the compact card: whatever payload reached us — RPC
    // result, `props.weather` from the dashboard, or a cache entry — leaves
    // here with a seasonally-adjusted reading, so the "Activa" chip never
    // depends on which surface built the object.
    wx = _withEffectiveReading(wx);

    var locName = (homeLocation && homeLocation.name) || '';
    var hazInfo = null;
    if (!opts.demo && wx && Array.isArray(wx.days) && wx.days.length) {
      try {
        var fh = _hazardForDay(wx.days[0], 0);
        if (fh && fh.hazards && fh.hazards.length) {
          hazInfo = { count: fh.hazards.length, severity: fh.severity };
        }
      } catch (_) {}
    }
    // "Updated HH:MM" is when this app fetched the shown forecast (the
    // provider's observation time only for payloads predating `fetchedAt`),
    // never the moment this panel painted (see _fcfDataStamp). A payload
    // that states neither keeps no badge rather than inventing the clock.
    var updAt = null;
    if (!opts.demo) {
      var dataStamp = _fcfDataStamp(wx);
      updAt = dataStamp ? dataStamp.label : null;
    }
    slotEl.__fcfUpdatedAt = updAt;
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({
        demo: opts.demo, locName: locName, hazInfo: hazInfo, updatedAt: updAt,
        noWeather: !opts.demo && !!slotEl.__fcfSelectedLoc && slotEl.__fcfSelectedLoc !== 'base'
          && !slotEl.__fcfLocHasData
      }),
      actionsHtml: opts.demo ? '' : _fcfHeaderActions(),
      i18nKey: 'widget.title.forecastFull'
    });

    // The day tabs are the single forecast navigation state. Keep the
    // current reading compact and render only the selected day's detail.
    var owUrl = '';
    if (homeLocation && typeof homeLocation.lat === 'number' &&
        (typeof homeLocation.lon === 'number' || typeof homeLocation.lng === 'number')) {
      var owLon = typeof homeLocation.lon === 'number' ? homeLocation.lon : homeLocation.lng;
      owUrl = 'https://openweathermap.org/weathermap?basemap=map&cities=true&layer=temperature&lat=' +
        encodeURIComponent(homeLocation.lat) + '&lon=' + encodeURIComponent(owLon) + '&zoom=10';
    }
    var owLinkHtml = owUrl
      ? '<a class="fcf-ow-link" href="' + _esc(owUrl) + '" target="_blank" rel="noopener noreferrer" aria-label="' + _esc(_t('widget.forecastFull.openWeatherAria', 'View forecast on OpenWeather')) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>' +
          _esc(_t('widget.forecastFull.openWeather', 'View on OpenWeather')) +
        '</a>'
      : '';
    // One decision per render, read from the slot's own mount context.
    var tripAware = _resolveTripSurface(slotEl);
    var body = '<div class="fcf-stack">' +
      _buildLocationBar(opts.baseLocation || homeLocation, slotEl.__fcfSelectedLoc, tripAware) + _buildDayTabs(wx, tripAware) + _buildDayDetails(wx, tripAware) +
      owLinkHtml +
      '</div>';

    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' +
      window.BaseWidget.container(headerHtml + '<div class="widget-body">' + body + '</div>', 'forecast-full-widget');

    // Hazard card actions (Remind / Add to calendar) are wired ONCE per
    // host by the shared WeatherHazardCard kit — delegated, re-render safe.
    wireWeatherHazardCards(slotEl, _hazardActionLabels());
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
          // A trip place may already have its forecast cached — the designer
          // caches every route cluster. Read it through the ONE shared place
          // model, CACHE ONLY: switching places must never call the provider
          // (user request 2026-11-19). A place with no copy (and no neighbour
          // within 50 km) keeps the honest no-forecast note below.
          var cachedWx = null;
          var placeNow = null;
          try {
            if (typeof window !== 'undefined' && window.ForecastPlace
                && typeof window.ForecastPlace.readCached === 'function') {
              var draftNow = _fcfReadDraft();
              placeNow = _fcfPlaceFromId(id, homeLocation, draftNow);
              // A coordinate-less stop (a typed "Summit" with no pin) cannot
              // be matched to a cached cell — NaN must not reach the reader.
              if (placeNow && isFinite(placeNow.lat) && isFinite(placeNow.lon)) {
                cachedWx = window.ForecastPlace.readCached(placeNow, _fcfPlaces(homeLocation, draftNow));
              }
            }
          } catch (_) { cachedWx = null; }
          slotEl.__fcfLocHasData = !!(cachedWx && Array.isArray(cachedWx.days) && cachedWx.days.length);
          if (slotEl.__fcfLocHasData) {
            // Paint the place's own payload; `baseLocation` keeps the BASE
            // pill labelled with the home place, not this waypoint's name.
            _render(slotEl, cachedWx, placeNow, { baseLocation: homeLocation });
            return;
          }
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
          // Hide 5-day forecast content when a waypoint (no data) is selected;
          // show a placeholder message. Restore on base.
          var dayShell = slotEl.querySelector('#fcf-day-shell');
          var noForecastMsg = slotEl.querySelector('#fcf-no-forecast-msg');
          if (id === 'base') {
            if (dayShell) dayShell.removeAttribute('hidden');
            if (noForecastMsg) noForecastMsg.setAttribute('hidden', '');
          } else {
            if (dayShell) dayShell.setAttribute('hidden', '');
            if (!noForecastMsg) {
              var stack = slotEl.querySelector('.fcf-stack');
              if (stack) {
                noForecastMsg = document.createElement('div');
                noForecastMsg.id = 'fcf-no-forecast-msg';
                noForecastMsg.className = 'fcf-empty';
                noForecastMsg.innerHTML = '<p class="fcf-empty-text">⚠ ' + _esc(_t('widget.forecastFull.noWeather', 'No forecast for this location')) + '</p><p class="fcf-empty-text" style="font-weight:400;font-size:11px;color:var(--text-secondary,#94a3b8);">' + _esc(_t('widget.forecastFull.noWeatherSub', 'Open this trip in the Designer once to cache this place\'s forecast.')) + '</p>';
                stack.appendChild(noForecastMsg);
              }
            }
            if (noForecastMsg) noForecastMsg.removeAttribute('hidden');
          }
        });
      })(locPills[pi]);
    }

    // Wire the header ⟳ refresh button (user request).
    //
    // It states the click while the request is in flight: a forced refresh keeps
    // the current forecast on screen (no Loading flash), and the header stamp
    // only moves once the new payload lands — so without a busy state the click
    // looked ignored for the length of the request (user report: "I don't see a
    // refreshing indicator nor the Updated 22:47 seems updated").
    var refreshBtn = slotEl.querySelector('[data-fcf-refresh]');
    if (refreshBtn && typeof refreshBtn.addEventListener === 'function') {
      refreshBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        // One fetch at a time: a second click would stack a second mount and
        // leave the first one's promise painting into a torn-down slot.
        if (refreshBtn.getAttribute('aria-busy') === 'true') return;
        refreshBtn.setAttribute('aria-busy', 'true');
        refreshBtn.setAttribute('aria-label', _t('widget.forecastFull.refreshing', 'Refreshing forecast…'));
        mountForecastFull(slotEl, { forceRefresh: true });
      });
    }

    // Day tabs re-render only the detail panels, preserving the tablist
    // contract and keeping a single selected day in the accessibility tree.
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
    // Initial day selection: when the ForecastWidget strip taps a specific
    // day card, the day index is passed as props.selectedDay → stored as
    // __fcfInitialDay. Click that tab so the panel opens on the right day
    // instead of always defaulting to today.
    try {
      var initDay = slotEl.__fcfInitialDay;
      if (initDay != null && initDay > 0) {
        var initTab = slotEl.querySelector('[data-fcf-day-tab="' + initDay + '"]');
        if (initTab && typeof initTab.click === 'function') initTab.click();
      }
      slotEl.__fcfInitialDay = null;
    } catch (_) { /* best-effort */ }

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

    // "Active" badge (Today's hero) explains the seasonally-adjusted reading
    // — same dialog as the mini Forecast widget.
    try {
      slotEl.__fcfNowFeelExplain = null;
      var curNow = wx && wx.current ? wx.current : null;
      if (curNow) {
        var airC = _slotNum(curNow.temp);
        var feelsC = _slotNum(curNow.feel) || _slotNum(curNow.feelsC) || _slotNum(curNow.feelsLike) || _slotNum(curNow.feels_like);
        var activeC = _slotNum(curNow.effectiveC);
        var effMeta = curNow.effectiveMeta || null;
        var _feelMode = 'tripdialer';
        try {
          if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function' && window.getWeatherFeelMode() === 'openweather') _feelMode = 'openweather';
        } catch (_) {}
        if (!effMeta && activeC != null && typeof window !== 'undefined' && window.EffectiveTemperature) {
          try {
            var _et = window.EffectiveTemperature;
            var _res = null;
            if (_et && typeof _et.forSlot === 'function') _res = _et.forSlot(curNow || {}, null, {});
            else if (_et && typeof _et.compute === 'function') _res = _et.compute({ tempC: airC, feelsLikeC: feelsC }, {});
            if (_res && _res.ok) effMeta = { available: _res.available, deltas: _res.deltas, band: _res.band, groundSource: _res.groundSource, solarSource: _res.solarSource };
          } catch (_) {}
        }
        if (activeC != null) {
          slotEl.__fcfNowFeelExplain = { airC: airC, feelsC: feelsC, activeC: activeC, displayC: activeC, effectiveMeta: effMeta };
        }
      }
      var activeBtn = slotEl.querySelector('[data-fcf-active-explain]');
      if (activeBtn && typeof activeBtn.addEventListener === 'function') {
        activeBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          _showFcfActiveFeelExplanation(slotEl);
        });
      }
    } catch (_) {}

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
    // Which surface is this? The one shared rule (see _tripWindowFor).
    _resolveTripSurface(slotEl, props);
    // Store the initial day selection so _render can apply it after wiring tabs.
    if (props.selectedDay != null && isFinite(Number(props.selectedDay))) {
      slotEl.__fcfInitialDay = Number(props.selectedDay);
    }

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
          '<button type="button" class="ul-cta ul-cta--primary" id="fcf-set-location-btn" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.forecast.setLocationAria', 'Set home location to enable forecast')) || 'Set home location to enable forecast')) + '"><span>📍 ' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.forecast.setLocation', 'Set Location')) || 'Set Location')) + '</span></button>' +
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

    // OFFLINE with nothing saved (user request): say so instead of mounting a
    // loading shell and waiting on a request that cannot leave the device. A
    // saved forecast — fresh or expired — keeps the normal path (the cachedRpc
    // stale fallback serves it and the stale hint states its age).
    if (_isOffline() && !_hasSavedForecast(homeLocation)) {
      _renderOfflineUnavailable(slotEl, homeLocation);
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
        headerHtml + '<div class="fcf-empty">' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.forecast.loading', 'Loading forecast…')) || 'Loading forecast…')) + '</div>', 'forecast-full-widget'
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
          locInfo, 'auto', false,
          { forceRefresh: !!props.forceRefresh }
        ).then(function (data) {
          if (data && data.days && data.days.length > 0 && data.isDemo !== true) {
            _render(slotEl, data, homeLocation);
            slotEl.__fcfRendered = true;
            // A refresh that landed says so, on the button the repaint just
            // installed (`_render` replaced the busy one). Cleared by its own
            // timer, and dropped with the slot on unmount.
            if (props.forceRefresh) _fcfFlashRefreshed(slotEl);
            // A stale payload is NOT replaced automatically (user request
            // 2026-11-19: "the only time we refresh is if the user actually
            // uses the refresh button"). The header states the payload's age
            // (see _fcfDataStamp) and the ⟳ control is the one way to force a
            // new request; a mount or location swap only reads the cache.
          } else {
            // A key is present here (the demo pre-check returned early
            // otherwise), so a failed/empty/silently-mock live fetch shows
            // an explicit failure state — never sample data (user rule).
            _renderFetchFailure(slotEl, homeLocation);
          }
        }).catch(function () {
          _renderFetchFailure(slotEl, homeLocation);
        });
      }
    } catch (_) {
      try { _renderFetchFailure(slotEl, homeLocation); } catch (_) { /* best-effort */ }
    }
  }

  /**
   * A landed refresh, stated on the ⟳ for a moment.
   *
   * The header stamp only moves once the fresh payload lands; this states the
   * successful click on the very button the repaint installed, so the wait and
   * the result are not the same screen. The button returns to its idle glyph on
   * its own timer, and the timer is stored on the SLOT so
   * `unmountForecastFull` can drop it with the markup it was about to repaint.
   */
  function _fcfFlashRefreshed(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var btn = slotEl.querySelector('[data-fcf-refresh]');
    if (!btn) return;
    if (typeof btn.classList === 'object' && btn.classList) btn.classList.add('is-done');
    if (typeof btn.setAttribute === 'function') {
      btn.removeAttribute('aria-busy');
      btn.setAttribute('aria-label', _t('widget.forecastFull.refreshed', 'Forecast refreshed'));
    }
    if (slotEl.__fcfDoneTimer) { try { clearTimeout(slotEl.__fcfDoneTimer); } catch (_) {} }
    slotEl.__fcfDoneTimer = setTimeout(function () {
      slotEl.__fcfDoneTimer = null;
      if (typeof btn.classList === 'object' && btn.classList) btn.classList.remove('is-done');
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-label', _t('widget.forecastFull.refresh', 'Refresh forecast'));
      }
    }, 2400);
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
      slotEl.__fcfStaleRefreshFor = null;
      if (slotEl.__fcfDoneTimer) {
        try { clearTimeout(slotEl.__fcfDoneTimer); } catch (_) { /* best-effort */ }
        slotEl.__fcfDoneTimer = null;
      }
      // Drop the surface flag with the markup (a re-used slot must not inherit
      // the previous mount's trip context).
      try { delete slotEl.__fcTripAware; } catch (_) { slotEl.__fcTripAware = false; }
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
