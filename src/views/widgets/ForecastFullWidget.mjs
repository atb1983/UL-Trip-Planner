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

import { _buildDemoWeather } from '/js/widgets/ForecastWidget.mjs';

  'use strict';

  // ─── Self-contained widget CSS — design tokens only ───────────
  // Demo fallback chrome (bottom) mirrors the compact widget's gold
  // warning notice.
  var FCF_CSS = ''
    + '.fcf-panel{display:flex;flex-direction:column;gap:12px;padding:2px 0 0;}'
    + '.fcf-hero{display:flex;align-items:center;gap:14px;padding:14px;border-radius:var(--radius,12px);background:linear-gradient(135deg,rgba(6,182,212,0.14),rgba(59,130,246,0.06));border:1px solid rgba(6,182,212,0.22);}'
    + '.fcf-hero-ico{display:flex;align-items:center;justify-content:center;width:44px;height:44px;flex-shrink:0;filter:drop-shadow(0 0 14px rgba(6,182,212,0.4));}'
    + '.fcf-hero-ico img{width:100%;height:100%;object-fit:contain;border-radius:8px;}'
    + '.fcf-hero-main{flex:1;min-width:0;}'
    + '.fcf-hero-cond{font-family:Outfit,sans-serif;font-weight:850;font-size:34px;line-height:1;color:var(--text-primary,#f8fafc);letter-spacing:-0.5px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-grade-freezing{color:#7dd3fc}.fcf-grade-cold{color:#60a5fa}.fcf-grade-mild{color:#2dd4bf}.fcf-grade-warm{color:#fbbf24}.fcf-grade-hot{color:#f87171}'
    + '.fcf-hero-desc{font-size:12px;color:var(--text-secondary,#94a3b8);font-weight:600;margin-top:3px;text-transform:capitalize;}'
    + '.fcf-hero-sub{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;margin-top:2px;}'
    + '.fcf-meta-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 2px;}'
    + '.fcf-meta-left{font-size:11px;color:var(--text-secondary,#94a3b8);font-weight:600;}'
    + '.fcf-meta-left b{color:var(--text-primary,#f8fafc);font-weight:700;}'
    + '.fcf-meta-right{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-meta-right b{color:var(--text-secondary,#94a3b8);font-weight:700;}'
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
    + '.fcf-demo-notice{display:flex;align-items:center;gap:9px;margin:0 0 12px;padding:8px 10px;border:1px solid rgba(241,196,15,0.35);border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,rgba(241,196,15,0.12),rgba(245,158,11,0.04));color:var(--text-secondary,#94a3b8);}'
    + '.fcf-demo-mark{display:inline-flex;align-items:center;justify-content:center;width:25px;height:25px;border-radius:7px;background:color-mix(in srgb,var(--warning,#f59e0b) 18%,transparent);color:var(--warning,#f59e0b);font-size:14px;flex-shrink:0;}'
    + '.fcf-demo-copy{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1;}'
    + '.fcf-demo-text{font-size:10px;font-weight:600;line-height:1.3;}'
    + '.fcf-demo-action{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:auto;min-width:max-content;min-height:44px;box-sizing:border-box;margin:0;padding:8px 10px;border:1px solid color-mix(in srgb,var(--warning,#f59e0b) 45%,transparent);border-radius:7px;background:color-mix(in srgb,var(--warning,#f59e0b) 14%,transparent);color:var(--text-primary,#f8fafc);font:800 9px/1 Inter,system-ui,sans-serif;cursor:pointer;white-space:nowrap;transition:background .15s ease,transform .15s ease;}'
    + '.fcf-demo-action:hover{background:color-mix(in srgb,var(--warning,#f59e0b) 24%,transparent);transform:translateY(-1px)}'
    + '.fcf-demo-action:focus-visible{outline:2px solid var(--warning,#f59e0b);outline-offset:2px}'
    + '@media (prefers-reduced-motion:reduce){.fcf-cell,.fcf-day-head{transition:none!important}.fcf-day-chevron{transition:none!important}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
  function _buildDayList(wx) {
    if (!wx || !wx.days || !wx.days.length) return '';
    var days = wx.days.slice(0, 5);
    var html = '<div class="fcf-section-title">5-Day Outlook</div><div class="fcf-day-list">';

    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;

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

      html += '<div class="fcf-day-row' + (isToday ? ' today' : '') + '">' +
        '<button type="button" class="fcf-day-head" aria-expanded="false" aria-controls="fcf-hourly-' + di + '">' +
          '<span class="fcf-day-name">' + _esc(name) + '</span>' +
          '<span class="fcf-day-emoji" aria-hidden="true">' + _condEmoji(cond) + '</span>' +
          '<span class="fcf-day-cond">' + _esc(_shortCond(cond) || '--') + '</span>' +
          '<span class="fcf-day-temps">' + (high != null ? Math.round(high) + '°' : '--') + ' <span class="lo">' + (low != null ? Math.round(low) + '°' : '--') + '</span></span>' +
          (maxRain > 0 ? '<span class="fcf-day-rain">🌧️ ' + Math.round(maxRain) + '%</span>' : '') +
          '<span class="fcf-day-chevron" aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="fcf-hourly" id="fcf-hourly-' + di + '" role="region" aria-label="' + _esc(name) + ' hourly forecast">' + hourlyHtml + '</div>' +
      '</div>';
    }

    return html + '</div>';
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
    var metaHtml = opts.demo
      // Gold "Demo data" badge (matches the compact widget's demo state).
      ? '<span class="w-meta warning">' + _esc('Demo data') + '</span>'
      : '<span class="w-meta" style="max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(8,145,178,0.06));border:1px solid rgba(6,182,212,0.2);color:var(--accent,#06b6d4);">' + _esc(locName || 'Forecast') + '</span>';
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, {
      metaHtml: metaHtml,
      i18nKey: 'widget.title.forecastFull'
    });

    var body = (opts.demo
      ? '<div class="fcf-demo-notice" role="status">' +
          '<span class="fcf-demo-mark" aria-hidden="true">🎭</span>' +
          '<div class="fcf-demo-copy"><span class="fcf-demo-text">' + _esc('Add an OpenWeather API key to unlock live forecasts.') + '</span></div>' +
          '<button type="button" class="fcf-demo-action" data-fcf-demo-action="1">' + _esc('Add API key') + '</button>' +
        '</div>'
      : '') +
      _buildHero(wx) +
      // User request: the full forecast shows WHERE it's for + when it was
      // refreshed (location · updated at), right under the hero.
      '<div class="fcf-meta-row">' +
        '<span class="fcf-meta-left">📍 <b>' + _esc(locName || '--') + '</b></span>' +
        '<span class="fcf-meta-right">Updated <b>' + _fmtUpdatedAt() + '</b></span>' +
      '</div>' +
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

    slotEl.innerHTML = '<style>' + FCF_CSS + '</style>' +
      window.BaseWidget.container(headerHtml + '<div class="widget-body">' + body + '</div>', 'forecast-full-widget');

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

    // Demo state: wire the Add API key deep-link.
    if (opts.demo) {
      var demoBtn = slotEl.querySelector('[data-fcf-demo-action]');
      if (demoBtn && typeof demoBtn.addEventListener === 'function') {
        demoBtn.addEventListener('click', function () { _openFullApiKeySetup(); });
      }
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

    // Render a loading shell first
    var headerHtml = window.BaseWidget.header('🌤️', 'Forecast Detail', null, { i18nKey: 'widget.title.forecastFull' });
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

  function unmountForecastFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Window + registry wiring ──────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountForecastFull = mountForecastFull;
    window.unmountForecastFull = unmountForecastFull;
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
export { mountForecastFull, unmountForecastFull };
