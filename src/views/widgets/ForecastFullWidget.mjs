/**
 * ForecastFullWidget.mjs — full Forecast inspector panel.
 * ===================================================================
 *
 * Renders the complete multi-day weather forecast in the right
 * inspector panel (opened by clicking the Forecast dashboard widget):
 *   - Current conditions hero (temp, condition, feels-like)
 *   - Metric cells: wind, rain, humidity, UV, sunrise, sunset
 *   - Large SVG high/low temperature-trend band chart (reuses the
 *     shared window.forecastTrendSvg builder from ForecastWidget)
 *   - Per-day cards with expandable hourly breakdowns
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
  // Demo fallback chrome (bottom) mirrors the compact widget's gold
  // warning notice.
  var FCF_CSS = ''
    + '.fcf-panel{display:flex;flex-direction:column;gap:12px;padding:2px 0 0;}'
    + '.fcf-hero{position:relative;display:flex;align-items:center;gap:14px;padding:14px;border-radius:var(--radius,12px);background:linear-gradient(135deg,rgba(6,182,212,0.14),rgba(59,130,246,0.06));border:1px solid rgba(6,182,212,0.22);}'
    + '.fcf-hero-ico{display:flex;align-items:center;justify-content:center;width:44px;height:44px;flex-shrink:0;filter:drop-shadow(0 0 14px rgba(6,182,212,0.4));}'
    + '.fcf-hero-ico img{width:100%;height:100%;object-fit:contain;border-radius:8px;}'
    + '.fcf-hero-main{flex:1;min-width:0;}'
    + '.fcf-hero-cond{font-family:Outfit,sans-serif;font-weight:850;font-size:34px;line-height:1;color:var(--text-primary,#f8fafc);letter-spacing:-0.5px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-grade-freezing{color:#7dd3fc}.fcf-grade-cold{color:#60a5fa}.fcf-grade-mild{color:#2dd4bf}.fcf-grade-warm{color:#fbbf24}.fcf-grade-hot{color:#f87171}'
    + '.fcf-hero-desc{font-size:12px;color:var(--text-secondary,#94a3b8);font-weight:600;margin-top:3px;text-transform:capitalize;}'
    + '.fcf-hero-sub{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;margin-top:2px;}'
    // Hero hazard badge (user request 2026-08): the full panel hero carries
    // the same red/yellow ⚠ as the compact widget hero when today has
    // hazards, with a tooltip listing each hazard + its time. Same
    // forecastDayHazard detection + severity tint as the per-day chips.
    + '.fcf-hero-warn{position:absolute;top:8px;right:8px;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;font-size:10px;line-height:1;z-index:1;cursor:default;box-sizing:border-box;}'
    + '.fcf-hero-warn.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);}'
    + '.fcf-hero-warn.red{color:#ff6b6b;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.35);}'
    // Header meta (user request): the "Updated …" line + ⟳ refresh button
    // live right after the title inside .w-h (the meta row under the hero
    // was removed). .fcf-meta-right is inline text; .fcf-refresh-btn is the
    // canonical round header action button with the _forms.css leak
    // neutralized so it doesn't stretch full-width.
    + '.fcf-meta-right{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;white-space:nowrap;}'
    + '.fcf-meta-right b{color:var(--text-secondary,#94a3b8);font-weight:700;}'
    + '.fcf-refresh-btn{margin:0;box-sizing:border-box;width:24px;height:24px;min-width:24px;min-height:24px;padding:0;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;transition:transform .18s ease;}'
    + '.fcf-refresh-btn .fcf-refresh-ico{display:block;}'
    + '.fcf-refresh-btn[aria-busy="true"]{opacity:0.6;pointer-events:none;}'
    // Spinning state (user request): the ⟳ spins while the forecast
    // re-fetches. Same convention as .cond-refresh-btn.spinning — a
    // dedicated keyframe so the widget stays self-contained.
    + '.fcf-refresh-btn.spinning{animation:fcf-spin .9s linear infinite;pointer-events:none;opacity:1;color:var(--accent,#06b6d4);}'
    + '@keyframes fcf-spin{to{transform:rotate(360deg)}}'
    + '@media (prefers-reduced-motion:reduce){.fcf-refresh-btn.spinning{animation:none}}'
    + '.fcf-range{font-size:11px;color:var(--text-tertiary,#64748b);font-weight:700;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-range b{color:var(--text-primary,#f8fafc);font-weight:800;}'
    + '.fcf-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}'
    + '.fcf-cell{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 6px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease;}'
    + '.fcf-cell:hover{background:rgba(6,182,212,0.06);border-color:rgba(6,182,212,0.2);}'
    + '.fcf-cell-ico{font-size:18px;line-height:1;}'
    + '.fcf-cell-k{font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fcf-cell-v{font-family:Outfit,sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.2;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-trend-wrap{padding:14px 10px 10px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));}'
    + '.fcf-trend-svg{display:block;width:100%;height:auto;overflow:visible;}'
    // User request: breathing room above the "5-Day Outlook" title.
    + '.fcf-section-title{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;padding-top:10px;}'
    + '.fcf-metrics{margin:2px 0;}'
    + '.fcf-day-list{display:flex;flex-direction:column;gap:6px;}'
    + '.fcf-day-row{border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.02);overflow:hidden;}'
    + '.fcf-day-row.today{border-color:rgba(6,182,212,0.28);background:rgba(6,182,212,0.05);}'
    // User request: highlight the trip's day range in the full panel too
    // (same green tint + Trip chip as the compact widget's day cards).
    + '.fcf-day-row.trip{border-color:rgba(16,185,129,0.42);background:rgba(16,185,129,0.07);}'
    + '.fcf-day-row.trip .fcf-day-name{color:var(--success,#10b981);}'
    + '.fcf-trip-chip{display:inline-flex;align-items:center;gap:3px;flex-shrink:0;font-size:8px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--success,#10b981);}'
    // ── Hazards section (user request) — per-day unified red/yellow warning
    // rows with the hazard time; tapping a row reveals Remind/Add-to-calendar
    // actions (remind gated on the notifications plugin).
    + '.fcf-haz-list{display:flex;flex-direction:column;gap:6px;}'
    + '.fcf-haz-day{display:flex;flex-direction:column;gap:4px;}'
    + '.fcf-haz-day-name{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fcf-haz-item{display:flex;align-items:center;gap:8px;width:100%;margin:0;box-sizing:border-box;padding:7px 10px;border-radius:8px;border:1px solid rgba(245,158,11,0.28);background:rgba(245,158,11,0.07);color:var(--text-primary,#f8fafc);font-family:inherit;font-size:11px;font-weight:600;cursor:pointer;text-align:left;transition:background .15s ease,filter .15s ease;}'
    + '.fcf-haz-item.red{border-color:rgba(239,68,68,0.4);background:rgba(239,68,68,0.1);}'
    + '.fcf-haz-item:hover{filter:brightness(1.15);}'
    + '.fcf-haz-item:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.fcf-haz-ico{font-size:13px;flex-shrink:0;}'
    + '.fcf-haz-txt{flex:1;min-width:0;line-height:1.35;}'
    + '.fcf-haz-time{font-family:var(--font-mono,monospace);font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);flex-shrink:0;}'
    + '.fcf-haz-actions{display:none;gap:6px;padding:6px 10px 8px;}'
    + '.fcf-haz-item[aria-expanded="true"] + .fcf-haz-actions{display:flex;}'
    + '.fcf-haz-act{flex-shrink:0;margin:0;padding:4px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.05);color:var(--text-secondary,#94a3b8);font-size:10px;font-weight:800;cursor:pointer;width:auto;box-sizing:border-box;transition:all .15s ease;}'
    + '.fcf-haz-act:hover{background:rgba(255,255,255,0.1);color:var(--text-primary,#f8fafc);}'
    + '.fcf-haz-act.scheduled{color:var(--success,#10b981);border-color:rgba(16,185,129,0.4);}'
    // margin:0 neutralizes the legacy _forms.css `button { margin-top: 25px }`
    // leak (AGENTS.md §5.2) — without it the day-head row is pushed down.
    + '.fcf-day-head{display:flex;align-items:center;gap:10px;width:100%;margin:0;padding:9px 12px;background:transparent;border:none;cursor:pointer;color:inherit;font-family:inherit;text-align:left;transition:background 0.12s ease;}'
    + '.fcf-day-head:hover{background:rgba(6,182,212,0.07);}'
    + '.fcf-day-head:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-1px;}'
    + '.fcf-day-name{font-family:Outfit,sans-serif;font-weight:800;font-size:11px;color:var(--text-primary,#f8fafc);min-width:64px;text-transform:uppercase;letter-spacing:0.4px;}'
    + '.fcf-day-emoji{display:flex;align-items:center;justify-content:center;width:24px;height:24px;flex-shrink:0;}'
    + '.fcf-day-emoji img{width:100%;height:100%;object-fit:contain;border-radius:4px;}'
    + '.fcf-day-cond{flex:1;min-width:0;font-size:10.5px;color:var(--text-secondary,#94a3b8);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
    + '.fcf-day-temps{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;flex-shrink:0;}'
    + '.fcf-day-temps .lo{color:var(--text-tertiary,#64748b);font-weight:700;}'
    + '.fcf-day-rain{font-size:10px;color:var(--accent,#06b6d4);font-weight:700;flex-shrink:0;}'
    // Hazard-tinted day rows (user request): the row shows the unified
    // red/yellow ⚠ chip + tint so warnings are visible at a glance, and the
    // rain read color-grades with the severity (red severe / yellow medium).
    + '.fcf-day-row.haz-yellow{border-color:rgba(245,158,11,0.35);background:rgba(245,158,11,0.05);}'
    + '.fcf-day-row.haz-red{border-color:rgba(239,68,68,0.42);background:rgba(239,68,68,0.06);}'
    + '.fcf-day-haz{display:inline-flex;align-items:center;gap:3px;flex-shrink:0;padding:2px 6px;border-radius:999px;font-size:9px;font-weight:800;line-height:1;}'
    + '.fcf-day-haz b{font-family:var(--font-mono,monospace);font-weight:800;}'
    + '.fcf-day-haz.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);}'
    + '.fcf-day-haz.red{color:#ff6b6b;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.35);}'
    + '.fcf-day-rain.fc-rain-red{color:#ff6b6b}'
    + '.fcf-day-rain.fc-rain-yellow{color:var(--warning,#f59e0b)}'
    + '.fcf-day-chevron{font-size:9px;color:var(--text-tertiary,#64748b);flex-shrink:0;transition:transform 0.2s ease;}'
    + '.fcf-day-row.open .fcf-day-chevron{transform:rotate(180deg);}'
    + '.fcf-hourly{display:none;padding:2px 12px 12px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.06));}'
    + '.fcf-day-row.open .fcf-hourly{display:block;}'
    + '.fcf-hourly-strip{display:flex;gap:6px;overflow-x:auto;padding-top:10px;scrollbar-width:thin;}'
    + '.fcf-h-card{flex:1;min-width:46px;display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 4px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;}'
    + '.fcf-h-time{font-size:8.5px;color:var(--text-tertiary,#64748b);font-weight:600;}'
    + '.fcf-h-ico{display:flex;align-items:center;justify-content:center;width:18px;height:18px;}'
    + '.fcf-h-ico img{width:100%;height:100%;object-fit:contain;border-radius:3px;}'
    + '.fcf-h-temp{font-family:Outfit,sans-serif;font-weight:800;font-size:10.5px;color:var(--text-primary,#f8fafc);}'
    + '.fcf-h-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;}'
    + '.fcf-empty{padding:18px 0;text-align:center;color:var(--text-secondary,#94a3b8);font-size:12px;}'
    + '.fcf-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px;}'
    + '@media (prefers-reduced-motion:reduce){.fcf-cell,.fcf-day-head{transition:none!important}.fcf-day-chevron{transition:none!important}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // i18n (mirrors the compact ForecastWidget): resolve via window.i18nDict
  // (DashboardView inline dict merged into the bridge at runtime).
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

  var _WEATHER_SVGS = {
    'sun': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-sun-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><radialGradient id="wf-sun-g" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fef08a"/><stop offset="50%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#f59e0b"/></radialGradient><filter id="wf-sun-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-sun-bg)"/><g id="weather-sun" filter="url(#wf-sun-sh)"><g stroke="#fbbf24" stroke-width="12" stroke-linecap="round" opacity="0.9"><line x1="256" y1="80" x2="256" y2="130"/><line x1="256" y1="382" x2="256" y2="432"/><line x1="80" y1="256" x2="130" y2="256"/><line x1="382" y1="256" x2="432" y2="256"/><line x1="131" y1="131" x2="167" y2="167"/><line x1="345" y1="345" x2="381" y2="381"/><line x1="381" y1="131" x2="345" y2="167"/><line x1="167" y1="345" x2="131" y2="381"/></g><circle cx="256" cy="256" r="96" fill="url(#wf-sun-g)"/><circle cx="256" cy="256" r="76" fill="#fef3c7" opacity="0.35"/></g></svg>',
    'partly-cloudy': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-pc-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-pc-sun" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fef08a"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient><linearGradient id="wf-pc-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#cbd5e1"/></linearGradient><filter id="wf-pc-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-pc-bg)"/><g id="weather-partly-cloudy" filter="url(#wf-pc-sh)"><g transform="translate(40, -30)"><circle cx="300" cy="180" r="75" fill="url(#wf-pc-sun)"/><g stroke="#fbbf24" stroke-width="10" stroke-linecap="round" opacity="0.85"><line x1="300" y1="65" x2="300" y2="95"/><line x1="415" y1="180" x2="385" y2="180"/><line x1="381" y1="99" x2="360" y2="120"/><line x1="381" y1="261" x2="360" y2="240"/></g></g><path d="M160 380 C110 380 70 340 70 290 C70 245 105 210 150 205 C170 150 225 110 290 110 C370 110 435 170 440 250 C445 250 450 250 455 250 C490 250 515 275 515 310 C515 345 490 380 450 380 Z" fill="url(#wf-pc-cld)" transform="scale(0.88) translate(20, 40)"/></g></svg>',
    'cloud': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-cld-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-cld-m" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient><linearGradient id="wf-cld-b" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#64748b"/></linearGradient><filter id="wf-cld-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-cld-bg)"/><g id="weather-cloud" filter="url(#wf-cld-sh)"><path d="M130 300 C90 300 60 270 60 230 C60 195 90 165 125 160 C140 120 185 90 235 90 C295 90 345 135 350 195 C375 200 395 220 395 250 C395 280 370 300 340 300 Z" fill="url(#wf-cld-b)" transform="scale(0.95) translate(40, -10)"/><path d="M150 400 C100 400 65 360 65 310 C65 265 100 230 145 225 C165 170 220 130 285 130 C360 130 420 185 430 260 C455 265 475 290 475 325 C475 365 445 400 400 400 Z" fill="url(#wf-cld-m)"/></g></svg>',
    'rain': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-rn-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-rn-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#64748b"/></linearGradient><linearGradient id="wf-rn-drp" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0284c7"/></linearGradient><filter id="wf-rn-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-rn-bg)"/><g id="weather-rain" filter="url(#wf-rn-sh)"><path d="M150 290 C100 290 70 255 70 210 C70 170 110 145 150 145 C170 100 230 80 290 80 C360 80 410 125 410 180 C445 185 470 215 470 250 C470 290 435 290 390 290 Z" fill="url(#wf-rn-cld)"/><g fill="url(#wf-rn-drp)"><path d="M160 350 L140 410 C138 416 142 422 148 422 C154 422 158 416 160 410 Z" stroke="url(#wf-rn-drp)" stroke-width="8" stroke-linecap="round"/><path d="M230 360 L210 430 C208 436 212 442 218 442 C224 442 228 436 230 430 Z" stroke="url(#wf-rn-drp)" stroke-width="8" stroke-linecap="round"/><path d="M300 350 L280 410 C278 416 282 422 288 422 C294 422 298 416 300 410 Z" stroke="url(#wf-rn-drp)" stroke-width="8" stroke-linecap="round"/><path d="M370 360 L350 430 C348 436 352 442 358 442 C364 442 368 436 370 430 Z" stroke="url(#wf-rn-drp)" stroke-width="8" stroke-linecap="round"/></g></g></svg>',
    'heavy-rain': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-hr-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-hr-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#334155"/></linearGradient><linearGradient id="wf-hr-stk" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0369a1"/></linearGradient><filter id="wf-hr-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-hr-bg)"/><g id="weather-heavy-rain" filter="url(#wf-hr-sh)"><path d="M150 270 C100 270 70 230 70 185 C70 145 110 120 150 120 C170 75 230 55 290 55 C360 55 410 100 410 155 C445 160 470 190 470 230 C470 270 435 270 390 270 Z" fill="url(#wf-hr-cld)"/><g stroke="url(#wf-hr-stk)" stroke-width="12" stroke-linecap="round"><line x1="150" y1="320" x2="110" y2="440"/><line x1="220" y1="320" x2="180" y2="440"/><line x1="290" y1="320" x2="250" y2="440"/><line x1="360" y1="320" x2="320" y2="440"/><line x1="430" y1="320" x2="390" y2="440"/></g></g></svg>',
    'snow': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-sn-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-sn-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient><filter id="wf-sn-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-sn-bg)"/><g id="weather-snow" filter="url(#wf-sn-sh)"><path d="M150 280 C100 280 70 245 70 200 C70 160 110 135 150 135 C170 90 230 70 290 70 C360 70 410 115 410 170 C445 175 470 205 470 240 C470 280 435 280 390 280 Z" fill="url(#wf-sn-cld)"/><g transform="translate(256, 365)" stroke="#38bdf8" stroke-width="6" stroke-linecap="round"><line x1="0" y1="-30" x2="0" y2="30"/><line x1="-26" y1="-15" x2="26" y2="15"/><line x1="-26" y1="15" x2="26" y2="-15"/><circle cx="0" cy="0" r="4" fill="#ffffff"/></g><g transform="translate(160, 415)" stroke="#e0f2fe" stroke-width="5" stroke-linecap="round"><line x1="0" y1="-22" x2="0" y2="22"/><line x1="-19" y1="-11" x2="19" y2="11"/><line x1="-19" y1="11" x2="19" y2="-11"/><circle cx="0" cy="0" r="3" fill="#ffffff"/></g><g transform="translate(352, 415)" stroke="#e0f2fe" stroke-width="5" stroke-linecap="round"><line x1="0" y1="-22" x2="0" y2="22"/><line x1="-19" y1="-11" x2="19" y2="11"/><line x1="-19" y1="11" x2="19" y2="-11"/><circle cx="0" cy="0" r="3" fill="#ffffff"/></g></g></svg>',
    'thunder': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-th-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-th-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#334155"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-th-bolt" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fef08a"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient><filter id="wf-th-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-th-bg)"/><g id="weather-thunder" filter="url(#wf-th-sh)"><path d="M150 270 C100 270 70 230 70 185 C70 145 110 120 150 120 C170 75 230 55 290 55 C360 55 410 100 410 155 C445 160 470 190 470 230 C470 270 435 270 390 270 Z" fill="url(#wf-th-cld)"/><polygon points="270,230 190,340 255,340 220,460 330,310 265,310" fill="url(#wf-th-bolt)"/><line x1="130" y1="320" x2="110" y2="380" stroke="#38bdf8" stroke-width="8" stroke-linecap="round"/><line x1="390" y1="320" x2="370" y2="380" stroke="#38bdf8" stroke-width="8" stroke-linecap="round"/></g></svg>',
    'wind': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-wnd-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-wnd-stk" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#bae6fd"/></linearGradient><filter id="wf-wnd-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-wnd-bg)"/><g id="weather-wind" filter="url(#wf-wnd-sh)" fill="none" stroke="url(#wf-wnd-stk)" stroke-width="20" stroke-linecap="round"><path d="M80 180 L310 180 C360 180 390 140 365 105 C340 75 295 90 295 130"/><path d="M60 260 L360 260 C410 260 440 300 415 335 C390 365 345 350 345 310"/><path d="M120 340 L240 340 C280 340 300 310 285 285 C270 260 235 270 235 300"/></g></svg>',
    'fog': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-fog-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-fog-stk" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#e2e8f0"/></linearGradient><filter id="wf-fog-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-fog-bg)"/><g id="weather-fog" filter="url(#wf-fog-sh)" stroke="url(#wf-fog-stk)" stroke-linecap="round"><line x1="100" y1="170" x2="412" y2="170" stroke-width="24" opacity="0.9"/><line x1="70" y1="230" x2="442" y2="230" stroke-width="24" opacity="0.95"/><line x1="120" y1="290" x2="392" y2="290" stroke-width="24" opacity="0.9"/><line x1="80" y1="350" x2="432" y2="350" stroke-width="24" opacity="0.85"/><line x1="140" y1="410" x2="372" y2="410" stroke-width="24" opacity="0.75"/></g></svg>',
    'hail': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-hl-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="wf-hl-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#475569"/></linearGradient><linearGradient id="wf-hl-ice" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#e0f2fe"/><stop offset="100%" stop-color="#7dd3fc"/></linearGradient><filter id="wf-hl-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-hl-bg)"/><g id="weather-hail" filter="url(#wf-hl-sh)"><path d="M150 280 C100 280 70 240 70 195 C70 155 110 130 150 130 C170 85 230 65 290 65 C360 65 410 110 410 165 C445 170 470 200 470 240 C470 280 435 280 390 280 Z" fill="url(#wf-hl-cld)"/><circle cx="160" cy="360" r="16" fill="url(#wf-hl-ice)"/><circle cx="230" cy="410" r="14" fill="url(#wf-hl-ice)"/><circle cx="300" cy="355" r="18" fill="url(#wf-hl-ice)"/><circle cx="370" cy="415" r="15" fill="url(#wf-hl-ice)"/><line x1="160" y1="330" x2="160" y2="340" stroke="#38bdf8" stroke-width="6" stroke-linecap="round"/><line x1="300" y1="325" x2="300" y2="335" stroke="#38bdf8" stroke-width="6" stroke-linecap="round"/></g></svg>',
    'rainbow': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="wf-rb-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><filter id="wf-rb-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#wf-rb-bg)"/><g id="weather-rainbow" filter="url(#wf-rb-sh)"><g fill="none" stroke-linecap="round"><path d="M100 370 A156 156 0 0 1 412 370" stroke="#ef4444" stroke-width="16"/><path d="M116 370 A140 140 0 0 1 396 370" stroke="#f97316" stroke-width="16"/><path d="M132 370 A124 124 0 0 1 380 370" stroke="#eab308" stroke-width="16"/><path d="M148 370 A108 108 0 0 1 364 370" stroke="#10b981" stroke-width="16"/><path d="M164 370 A92 92 0 0 1 348 370" stroke="#3b82f6" stroke-width="16"/><path d="M180 370 A76 76 0 0 1 332 370" stroke="#8b5cf6" stroke-width="16"/></g><path d="M90 410 C60 410 40 390 40 365 C40 340 60 325 80 325 C90 300 120 290 145 290 C180 290 205 315 205 345 C220 350 235 365 235 385 C235 410 215 410 190 410 Z" fill="#f8fafc"/><path d="M330 410 C300 410 280 390 280 365 C280 340 300 325 320 325 C330 300 360 290 385 290 C420 290 445 315 445 345 C460 350 475 365 475 385 C475 410 455 410 430 410 Z" fill="#f8fafc"/></g></svg>'
  };

  function _condEmoji(c, size) {
    var s = size || 24;
    var str = String(c || '').toLowerCase();
    var svg = 'partly-cloudy';
    if (str.indexOf('thunder') !== -1 || str.indexOf('storm') !== -1) svg = 'thunder';
    else if (str.indexOf('heavy') !== -1 && str.indexOf('rain') !== -1) svg = 'heavy-rain';
    else if (str.indexOf('rain') !== -1 || str.indexOf('drizzle') !== -1 || str.indexOf('shower') !== -1) svg = 'rain';
    else if (str.indexOf('hail') !== -1) svg = 'hail';
    else if (str.indexOf('snow') !== -1 || str.indexOf('sleet') !== -1 || str.indexOf('ice') !== -1) svg = 'snow';
    else if (str.indexOf('mist') !== -1 || str.indexOf('fog') !== -1 || str.indexOf('haze') !== -1) svg = 'fog';
    else if (str.indexOf('wind') !== -1 || str.indexOf('breeze') !== -1 || str.indexOf('gust') !== -1) svg = 'wind';
    else if (str.indexOf('cloud') !== -1 || str.indexOf('overcast') !== -1) svg = 'cloud';
    else if (str.indexOf('clear') !== -1 || str.indexOf('sun') !== -1) svg = 'sun';
    var raw = _WEATHER_SVGS[svg] || _WEATHER_SVGS['partly-cloudy'];
    return raw.replace('<svg ', '<svg width="' + s + '" height="' + s + '" class="fc-svg-ico" style="display:inline-block;vertical-align:middle;border-radius:4px;flex-shrink:0;" role="img" aria-label="' + _esc(c || 'weather') + '" ');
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

  // User request: the full forecast shows when it was refreshed — the
  // data is fetched at render time, so "Updated at" is the render clock.
  function _fmtUpdatedAt() {
    try {
      var now = new Date();
      return String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    } catch (_) { return '--:--'; }
  }

  // Header meta (user request): the "Updated …" line + a refresh button sit
  // right after the title; the location / demo badge stays at the far right
  // (the .w-meta pill keeps its margin-left:auto push). Shared by the full
  // render AND the loading shell, so the ⟳ keeps spinning (hOpts.spinning)
  // across the re-fetch instead of blinking out.
  function _fcfHeaderMeta(hOpts) {
    hOpts = hOpts || {};
    var locName = hOpts.locName || '';
    var spinCls = hOpts.spinning ? ' spinning' : '';
    var busyAttr = hOpts.spinning ? ' aria-busy="true"' : '';
    var updatedHtml = '<span class="fcf-meta-right">Updated <b>' + _fmtUpdatedAt() + '</b></span>' +
      '<button type="button" class="widget-action-btn fcf-refresh-btn' + spinCls + '" data-fcf-refresh="1"' + busyAttr +
      ' aria-label="' + _esc(_t('widget.forecastFull.refresh', 'Refresh forecast')) + '" title="' + _esc(_t('widget.forecastFull.refresh', 'Refresh forecast')) + '">' +
      // Crisp inline SVG refresh icon (Feather-style circular arrows) —
      // renders in currentColor so it inherits the button's tint, scales
      // cleanly, and replaces the blurry ⟳ text glyph.
      '<svg class="fcf-refresh-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>' +
      '</button>';
    var badgeHtml = hOpts.demo
      // Canonical demo-data badge (same .plugin-demo-badge + data-gp-action
      // contract as the dashboard widgets, Active Trip hero + Conditions
      // card): gold capsule with ⚠ icon, deep-links to the API-key config.
      // Wired in _render (click + Enter/Space → _openFullApiKeySetup).
      ? '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
        ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'Demo data — add API key')) + '"' +
        ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">' +
        '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' +
        _esc(_t('widget.forecastFull.demoBadge', 'Demo data')) +
        '</span>'
      : '<span class="w-meta" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">' + _esc(locName || 'Forecast') + '</span>';
    return updatedHtml + badgeHtml;
  }

  // ── Build the current-conditions hero ─────────────────────────
  function _buildHero(wx) {
    var cur = wx && wx.current;
    var d0 = wx && wx.days && wx.days[0];
    if (!cur && !d0) {
      return '<div class="fcf-hero">' +
        '<span class="fcf-hero-ico" aria-hidden="true">⛅</span>' +
        '<div class="fcf-hero-main">' +
          '<div class="fcf-hero-cond">--°</div>' +
          '<div class="fcf-hero-desc">Fetching live conditions…</div>' +
        '</div>' +
      '</div>';
    }

    // Temp: prefer current.temp, else today's high
    var temp = (cur && typeof cur.temp === 'number') ? cur.temp
      : (d0 && typeof d0.actualHigh === 'number') ? d0.actualHigh : null;
    var cond = (cur && cur.condition) || (d0 && d0.start && d0.start.condition) || '';
    var feel = (cur && typeof cur.feel === 'number') ? cur.feel : null;
    var high = (d0 && typeof d0.actualHigh === 'number') ? d0.actualHigh
      : (typeof temp === 'number' ? temp : null);
    var low = (d0 && typeof d0.actualLow === 'number') ? d0.actualLow : null;
    var grade = _tempGrade(temp);

    // Hero hazard badge (user request 2026-08): when TODAY has hazards the
    // hero carries the same red/yellow ⚠ as the compact widget hero, with
    // a tooltip listing each hazard + its time. Same forecastDayHazard
    // detection as the per-day chips + Hazards section, so the hero can
    // never disagree with them.
    var heroHaz = null;
    try { heroHaz = d0 ? forecastDayHazard(d0) : null; } catch (_) { heroHaz = null; }
    var heroWarnHtml = '';
    if (heroHaz && heroHaz.severity && heroHaz.hazards.length) {
      var heroTip = heroHaz.hazards.map(function (hz) {
        return (hz.time ? hz.time + ' · ' : '') + String(hz.text).replace(/<[^>]+>/g, '');
      }).join(' · ');
      heroWarnHtml = '<span class="fcf-hero-warn ' + heroHaz.severity + '" title="' + _esc(heroTip) + '" aria-label="' + _esc(heroTip) + '">⚠</span>';
    }

    return '<div class="fcf-hero">' +
      '<span class="fcf-hero-ico" aria-hidden="true">' + _condEmoji(cond) + '</span>' +
      '<div class="fcf-hero-main">' +
        '<div class="fcf-hero-cond fcf-grade-' + grade + '">' + (temp != null ? Math.round(temp) + '°' : '--°') + '</div>' +
        '<div class="fcf-hero-desc">' + _esc(_shortCond(cond) || '--') + '</div>' +
        '<div class="fcf-hero-sub">' +
          (feel != null ? 'Feels like ' + Math.round(feel) + '°' : '') +
          (high != null && low != null ? (feel != null ? ' · ' : '') + 'Today ' + Math.round(high) + '° / ' + Math.round(low) + '°' : '') +
        '</div>' +
      '</div>' +
      heroWarnHtml +
    '</div>';
  }

  // ── Metric cells ──────────────────────────────────────────────
  function _buildMetrics(wx) {
    var cur = wx && wx.current;
    var d0 = wx && wx.days && wx.days[0];

    var wind = (cur && typeof cur.wind === 'number') ? cur.wind : null;
    var rain = (cur && typeof cur.rain === 'number') ? cur.rain : null;
    var humidity = (cur && typeof cur.humidity === 'number') ? cur.humidity : null;
    var uvi = (cur && typeof cur.uvi === 'number') ? cur.uvi : null;
    var sunrise = (d0 && d0.sunrise) || (wx && wx.sunrise) || null;
    var sunset = (d0 && d0.sunset) || (wx && wx.sunset) || null;

    // Fallback: scan today's hourly for wind / rain if current missing
    if (wind === null && d0 && d0.hourly && d0.hourly.length) {
      for (var i = 0; i < d0.hourly.length; i++) {
        var s = d0.hourly[i] && d0.hourly[i].slot;
        if (s && typeof s.wind === 'number' && (wind === null || s.wind > wind)) wind = s.wind;
      }
    }
    if (rain === null && d0 && d0.hourly && d0.hourly.length) {
      var maxRain = 0;
      for (var r = 0; r < d0.hourly.length; r++) {
        var rs = d0.hourly[r] && d0.hourly[r].slot;
        if (rs && typeof rs.rain === 'number' && rs.rain > maxRain) maxRain = rs.rain;
      }
      if (maxRain > 0) rain = maxRain;
    }

    function cell(ico, key, val) {
      return '<div class="fcf-cell">' +
        '<span class="fcf-cell-ico" aria-hidden="true">' + ico + '</span>' +
        '<div class="fcf-cell-v">' + val + '</div>' +
        '<div class="fcf-cell-k">' + key + '</div>' +
      '</div>';
    }

    return '<div class="fcf-grid">' +
      cell('💨', 'Wind', wind != null ? Math.round(wind) + ' km/h' : '--') +
      cell('🌧️', 'Rain', rain != null ? Math.round(rain) + '%' : '--') +
      cell('💧', 'Humidity', humidity != null ? Math.round(humidity) + '%' : '--') +
      cell('☀️', 'UV Index', uvi != null ? String(Math.round(uvi)) : '--') +
      cell('🌅', 'Sunrise', _esc(sunrise || '--')) +
      cell('🌇', 'Sunset', _esc(sunset || '--')) +
    '</div>';
  }

  // ── Per-day rows with expandable hourly strips ────────────────
  // Trip day-range highlight (user request: same as the compact widget —
  // days inside the trip window get the green tint + Trip chip).
  function _tripWindowFor(wx) {
    try {
      return _readTripWindow(wx && wx.days);
    } catch (_) { return null; }
  }

  function _buildDayList(wx) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var days = wx.days.slice(0, 5);
    var tripWin = _tripWindowFor(wx);
    var html = '<div class="fcf-section-title">5-Day Outlook</div><div class="fcf-day-list">';

    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;
      var inTrip = !!(tripWin && tripWin.hasTrip && tripWin.inTrip(di));

      var high = (typeof day.actualHigh === 'number') ? day.actualHigh : null;
      var low = (typeof day.actualLow === 'number') ? day.actualLow : null;
      var cond = '';
      var maxRain = 0;
      if (day.hourly && day.hourly.length) {
        for (var hi = 0; hi < day.hourly.length; hi++) {
          var hs = day.hourly[hi] && day.hourly[hi].slot;
          if (!hs) continue;
          if (hi >= 11 && hi <= 13 && hs.condition && !cond) cond = hs.condition;
          if (typeof hs.rain === 'number' && hs.rain > maxRain) maxRain = hs.rain;
        }
      }
      if (!cond && day.start && day.start.condition) cond = day.start.condition;
      var isToday = di === 0;
      var name = isToday ? 'Today' : (day.weekday || '');

      // Sample hourly to ~8 cards
      var hourlyHtml = '';
      if (day.hourly && day.hourly.length) {
        var step = Math.max(1, Math.round(day.hourly.length / 8));
        var cards = '';
        for (var h2 = 0; h2 < day.hourly.length; h2 += step) {
          var hd = day.hourly[h2];
          if (!hd || !hd.slot) continue;
          var hTemp = (typeof hd.slot.temp === 'number') ? Math.round(hd.slot.temp) + '°' : '--';
          var hRain = (typeof hd.slot.rain === 'number' && hd.slot.rain > 0) ? Math.round(hd.slot.rain) + '%' : '';
          var hTime = hd.time || hd.slot.time || '';
          if (typeof hTime === 'string' && hTime.length > 5) hTime = hTime.slice(0, 5);
          cards += '<div class="fcf-h-card">' +
            '<span class="fcf-h-time">' + _esc(hTime) + '</span>' +
            '<span class="fcf-h-ico" aria-hidden="true">' + _condEmoji(hd.slot.condition) + '</span>' +
            '<span class="fcf-h-temp">' + hTemp + '</span>' +
            (hRain ? '<span class="fcf-h-rain">' + hRain + '</span>' : '') +
          '</div>';
        }
        if (cards) {
          hourlyHtml = '<div class="fcf-hourly-strip">' + cards + '</div>';
        }
      }

      // Per-day hazard (user request): the full panel tints the day row +
      // shows a unified red/yellow ⚠ chip (with the hazard time) so you can
      // see at a glance which days have warnings and when — same
      // forecastDayHazard detection as the hazards section below.
      var haz;
      try { haz = forecastDayHazard(day); } catch (_) { haz = null; }
      var hazCls = (haz && haz.severity && haz.hazards.length) ? ' haz-' + haz.severity : '';
      var hazChip = '';
      if (hazCls) {
        var hazTip = haz.hazards.map(function (hz) {
          return (hz.time ? hz.time + ' · ' : '') + String(hz.text).replace(/<[^>]+>/g, '');
        }).join(' · ');
        var firstTime = haz.hazards[0].time || '';
        hazChip = '<span class="fcf-day-haz ' + haz.severity + '" title="' + _esc(hazTip) + '" aria-label="' + _esc(hazTip) + '">⚠' +
          (firstTime ? ' <b>' + _esc(firstTime) + '</b>' : '') + '</span>';
      }

      html += '<div class="fcf-day-row' + (isToday ? ' today' : '') + (inTrip ? ' trip' : '') + hazCls + '">' +
        '<button type="button" class="fcf-day-head" aria-expanded="false" aria-controls="fcf-hourly-' + di + '">' +
          '<span class="fcf-day-name">' + _esc(name) + '</span>' +
          (inTrip ? '<span class="fcf-trip-chip" aria-label="Trip day">🎒 Trip</span>' : '') +
          '<span class="fcf-day-emoji" aria-hidden="true">' + _condEmoji(cond) + '</span>' +
          '<span class="fcf-day-cond">' + _esc(_shortCond(cond) || '--') + '</span>' +
          (maxRain > 0 ? '<span class="fcf-day-rain' + (hazCls ? ' fc-rain-' + haz.severity : '') + '">🌧️ ' + Math.round(maxRain) + '%</span>' : '') +
          hazChip +
          '<span class="fcf-day-temps">' + (high != null ? Math.round(high) + '°' : '--') + ' <span class="lo">' + (low != null ? Math.round(low) + '°' : '--') + '</span></span>' +
          '<span class="fcf-day-chevron" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="fcf-hourly" id="fcf-hourly-' + di + '" role="region" aria-label="' + _esc(name) + ' hourly forecast">' + hourlyHtml + '</div>' +
      '</div>';
    }

    return html + '</div>';
  }

  // ── Hazards section (user request) ────────────────────────────
  // Per-day unified red/yellow warning rows (same forecastDayHazard helper
  // as the compact widget / timeline widgets) with the hazard time; each
  // row reveals Remind-me / Add-to-calendar actions on tap.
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

  function _buildHazards(wx) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var days = wx.days.slice(0, 5);
    var any = false;
    var html = '<div class="fcf-section-title">⚠️ Hazards</div><div class="fcf-haz-list">';
    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;
      var haz;
      try { haz = forecastDayHazard(day); } catch (_) { haz = null; }
      if (!haz || !haz.hazards.length) continue;
      any = true;
      var isToday = di === 0;
      var name = isToday ? 'Today' : (day.weekday || 'Day ' + (di + 1));
      html += '<div class="fcf-haz-day"><span class="fcf-haz-day-name">' + _esc(name) + '</span>';
      for (var j = 0; j < haz.hazards.length; j++) {
        var hz = haz.hazards[j];
        var txt = String(hz.text).replace(/<[^>]+>/g, '');
        var atMs = _hazardAtMs(day, hz.time);
        html += '<button type="button" class="fcf-haz-item ' + haz.severity + '" aria-expanded="false" data-fcf-haz-toggle="1"'
          + ' data-fcf-haz-name="' + _esc(name + ' · ' + txt) + '"'
          + ' data-fcf-haz-at="' + atMs + '"'
          + ' data-fcf-haz-sub="' + _esc(txt) + '">'
          + '<span class="fcf-haz-ico" aria-hidden="true">⚠️</span>'
          + '<span class="fcf-haz-txt">' + _esc(txt) + '</span>'
          + (hz.time ? '<span class="fcf-haz-time">' + _esc(hz.time) + '</span>' : '')
          + '</button>'
          + '<div class="fcf-haz-actions" role="group" aria-label="' + _esc(txt) + ' actions">'
          + (_notificationsPluginReady()
              ? '<button type="button" class="fcf-haz-act" data-fcf-haz-remind="1">🔔 Remind me</button>'
              : '')
          + '<button type="button" class="fcf-haz-act" data-fcf-haz-cal="1">📅 Add to calendar</button>'
          + '</div>';
      }
      html += '</div>';
    }
    return any ? html + '</div>' : '';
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
    button.textContent = '✓ Reminder set';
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

  // Wire the hazard rows: tap toggles the actions popover; action clicks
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
        var item = remind.closest ? remind.closest('.fcf-haz-item') : null;
        if (item) _scheduleForecastReminder(item, remind);
        return;
      }
      var cal = target.closest('[data-fcf-haz-cal]');
      if (cal) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        var item2 = cal.closest ? cal.closest('.fcf-haz-item') : null;
        if (item2) _addForecastToCalendar(item2);
      }
    });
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
    var demoWx;
    try { demoWx = _buildDemoWeather(); } catch (_) {}
    if (!demoWx || !demoWx.days || !demoWx.days.length) {
      slotEl.innerHTML = '';
      return;
    }
    _render(slotEl, demoWx, homeLocation, { demo: true });
  }

  function _render(slotEl, wx, homeLocation, opts) {
    if (!slotEl) return;
    opts = opts || {};

    var locName = (homeLocation && homeLocation.name) || '';
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({ demo: opts.demo, locName: locName }),
      i18nKey: 'widget.title.forecastFull'
    });

    var body = _buildHero(wx) +
      '<div class="fcf-metrics">' + _buildMetrics(wx) + '</div>';

    // Trend chart (shared builder, bigger canvas for the full panel)
    if (typeof window !== 'undefined' && typeof window.forecastTrendSvg === 'function' &&
        wx && wx.days && wx.days.length >= 2) {
      var trendSvg = window.forecastTrendSvg(wx.days, { prefix: 'fcfTrend', w: 560, h: 132 });
      if (trendSvg) {
        body += '<div class="fcf-trend-wrap"><div class="fcf-section-title">Temperature Trend</div>' +
          trendSvg.replace('fc-trend-svg', 'fc-trend-svg fcf-trend-svg') +
        '</div>';
      }
    }

    body += _buildDayList(wx);
    // Hazards section (user request): per-day unified red/yellow rows with
    // the hazard time; tapping reveals Remind / Add-to-calendar actions.
    body += _buildHazards(wx);

    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' +
      window.BaseWidget.container(headerHtml + '<div class="widget-body">' + body + '</div>', 'forecast-full-widget');

    // Conditions card (user request): the shared reusable Conditions
    // Preview component (the same card the Trip Designer + Briefing render)
    // mounts at the top of the Forecast Detail panel via the
    // window.ConditionsPreview bridge — status/freshness row + forecast-
    // location selector included. The marker is placed as the first child
    // of the body so the bridge swaps it in place, right under the header.
    try {
      if (typeof window !== 'undefined' && typeof window.ConditionsPreview === 'object' &&
          typeof window.ConditionsPreview.mount === 'function') {
        var cpMarker = slotEl.querySelector('.widget-body');
        if (cpMarker && typeof cpMarker.insertAdjacentHTML === 'function') {
          cpMarker.insertAdjacentHTML('afterbegin', '<div data-conditions-preview="1"></div>');
        }
        window.ConditionsPreview.mount(slotEl, {
          uid: 'td-forecast-env',
          state: _conditionsState(homeLocation)
        });
      }
    } catch (_) { /* bridge unavailable — the forecast renders without the conditions card */ }

    _wireHazards(slotEl);

    // Wire expand/collapse of day rows (event delegation)
    var rows = slotEl.querySelectorAll('.fcf-day-head');
    for (var ri = 0; ri < rows.length; ri++) {
      (function (headBtn) {
        headBtn.addEventListener('click', function () {
          var row = headBtn.closest ? headBtn.closest('.fcf-day-row') : null;
          if (!row) return;
          var isOpen = row.classList.contains('open');
          row.classList.toggle('open', !isOpen);
          headBtn.setAttribute('aria-expanded', String(!isOpen));
        });
      })(rows[ri]);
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

    // Refresh button (user request): re-fetches the forecast with
    // forceRefresh through the same canonical refresh hook the compact
    // widget + ChromeMounts use. Falls back to a direct re-mount. The
    // button spins (class + aria-busy) while the re-fetch runs — the
    // loading shell keeps it spinning via _fcfHeaderMeta({ spinning:true }).
    var refreshBtn = slotEl.querySelector('[data-fcf-refresh]');
    if (refreshBtn && typeof refreshBtn.addEventListener === 'function') {
      refreshBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (refreshBtn.classList) {
          try { refreshBtn.classList.add('spinning'); } catch (_) {}
          try { refreshBtn.setAttribute('aria-busy', 'true'); } catch (_) {}
        }
        var slot2 = slotEl;
        if (typeof window !== 'undefined' && typeof window.refreshForecastFullWidget === 'function') {
          try { window.refreshForecastFullWidget(slot2); return; } catch (_) { /* fall through */ }
        }
        if (typeof window !== 'undefined' && typeof window.mountForecastFull === 'function') {
          try { window.mountForecastFull(slot2, { forceRefresh: true }); } catch (_) { /* best-effort */ }
        }
      });
    }
  }

  // ── Mount ─────────────────────────────────────────────────────
  function mountForecastFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var homeLocation = props.homeLocation || getHomeLocation();

    if (!homeLocation || typeof homeLocation.lat !== 'number' ||
        (typeof homeLocation.lon !== 'number' && typeof homeLocation.lng !== 'number')) {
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

    // Render a loading shell first — the header keeps the ⟳ refresh button
    // (spinning, aria-busy) so the re-fetch state is visible in the header.
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: _fcfHeaderMeta({ locName: (homeLocation && homeLocation.name) || '', spinning: true }),
      i18nKey: 'widget.title.forecastFull'
    });
    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' + window.BaseWidget.container(
      headerHtml + '<div class="fcf-empty">Loading forecast…</div>', 'forecast-full-widget'
    );

    // Fetch via server-side RPC (same path as the compact widget)
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        var locInfo = { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' };
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            var scenario = window.localStorage.getItem('td_weather_mock_scenario');
            if (scenario && scenario !== 'live') locInfo.mockScenario = scenario;
          }
        } catch (_) {}
        var mode = 'live';
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            var s = window.localStorage.getItem('td_weather_mock_scenario');
            if (s && s !== 'live') mode = 'mock';
          }
        } catch (_) {}
        window.cachedRpc('getWeatherForecast',
          locInfo, mode, false,
          { forceRefresh: !!props.forceRefresh }
        ).then(function (data) {
          if (data && data.days && data.days.length > 0) {
            _render(slotEl, data, homeLocation);
          } else {
            // No API key / provider unavailable → demo data with a gold
            // badge + Add API key CTA (never an eternal loading shell).
            _renderDemo(slotEl, homeLocation);
          }
        }).catch(function () {
          _renderDemo(slotEl, homeLocation);
        });
      }
    } catch (_) {}
  }

  // Conditions Preview state for the Forecast Detail panel: prefer the
  // live trip state when the designer/draft exists (origin + destination +
  // dates), else fall back to the home location so the card always renders
  // in the standalone forecast surface.
  function _conditionsState(homeLocation) {
    var st = null;
    try {
      if (typeof window !== 'undefined' && typeof window.ConditionsPreview === 'object' &&
          typeof window.ConditionsPreview._deriveState === 'function') {
        st = window.ConditionsPreview._deriveState();
      }
    } catch (_) {}
    st = (st && st.origin) ? st : {};
    return {
      origin: st.origin || homeLocation.name || 'Home',
      originName: st.originName || homeLocation.name || 'Home',
      originLat: (st.originLat != null) ? st.originLat : homeLocation.lat,
      originLon: (st.originLon != null) ? st.originLon : (homeLocation.lon != null ? homeLocation.lon : homeLocation.lng),
      destination: st.destination || null,
      destinationName: st.destinationName || null,
      destinationLat: st.destinationLat,
      destinationLon: st.destinationLon,
      startDate: st.startDate || null,
      durationDays: st.durationDays,
      envForecastLoc: st.envForecastLoc || 'origin',
    };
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
    if (slotEl) slotEl.innerHTML = '';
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
