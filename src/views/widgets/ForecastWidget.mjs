/**
 * ForecastWidget.mjs — dashboard multi-day weather forecast widget.
 * ===================================================================
 *
 * Shows a 5-day forecast with:
 *   - "Today" hero: condition emoji + text, high/low, rain chance
 *   - SVG temperature-trend band chart (highs vs lows across the week)
 *   - Compact 5-day card strip (weekday, emoji, high/low, rain)
 *   - Collapsed mini-preview with today's emoji + temps
 *
 * Mount contract:
 *   window.mountForecastWidget(slotEl, props)
 *   window.unmountForecastWidget(slotEl)
 *   window.refreshForecastWidget(slotEl, data)
 *
 * Pattern: renders UI structure first with -- placeholders, then fills
 * data from cachedRpc('getWeatherForecast') (server-side RPC that has
 * access to the OpenWeatherMap API key).
 * When location or provider setup is missing, shows a clearly labeled demo
 * forecast with a direct setup action instead of an empty/loading shell.
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

import { forecastDayHazard } from '/js/widgets/WeatherTimelineWidget.mjs';

  'use strict';

  // ─── Self-contained widget CSS — design tokens only ───────────
  var FORECAST_CSS = ''
    + '.fc-hero{display:flex;align-items:center;gap:12px;margin:4px 0 10px;padding:10px 12px;border-radius:var(--radius,12px);background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(59,130,246,0.05));border:1px solid rgba(6,182,212,0.22);position:relative;}'
    + '.fc-hero-ico{display:flex;align-items:center;justify-content:center;width:38px;height:38px;flex-shrink:0;filter:drop-shadow(0 0 12px rgba(6,182,212,0.35));}'
    + '.fc-hero-ico img{width:100%;height:100%;object-fit:contain;border-radius:8px;}'
    + '.fc-hero-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}'
    + '.fc-hero-today{font-family:Outfit,sans-serif;font-weight:800;font-size:9px;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fc-hero-cond{font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);text-transform:capitalize;line-height:1.15;}'
    + '.fc-hero-sub{font-size:9.5px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.3;}'
    + '.fc-hero-right{flex-shrink:0;text-align:right;}'
    + '.fc-hero-temp{font-family:Outfit,sans-serif;font-weight:850;font-size:24px;line-height:1;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;letter-spacing:-0.5px;}'
    + '.fc-hero-range{font-size:9.5px;font-weight:700;color:var(--text-secondary,#94a3b8);margin-top:3px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fc-trend-wrap{margin:0 0 10px;position:relative;}'
    + '.fc-trend-wrap[hidden]{display:none!important}'
    // Trend chart visibility switch (header action, persisted). The base
    // .widget-action-btn is the canonical round header icon button; these
    // overrides only add the off state + neutralize the legacy _forms.css
    // button margin leak.
    + '.fc-trend-toggle{margin:0;box-sizing:border-box;}'
    + '.fc-trend-toggle[aria-checked="false"]{opacity:0.5;border-color:rgba(255,255,255,0.14);background:rgba(255,255,255,0.04);color:var(--text-tertiary,#64748b);box-shadow:none;}'
    + '.fc-trend-svg{display:block;width:100%;height:auto;overflow:visible;}'
    + '.fc-trend-tooltip{position:absolute;top:0;left:0;padding:6px 10px;background:rgba(15,23,42,0.95);border:1px solid rgba(255,255,255,0.15);border-radius:6px;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);pointer-events:none;opacity:0;transition:opacity 0.12s ease;white-space:nowrap;z-index:2;box-shadow:0 4px 12px rgba(0,0,0,0.4);}'
    + '.fc-trend-tooltip.visible{opacity:1;}'
    + '.fc-card-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}'
    + '.fc-day-card{display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 2px 10px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease,transform 0.15s ease;position:relative}'
    // Per-day hazard badge (user request): the unified red/yellow warning
    // icon on each day card (same WT_HAZ thresholds as the timeline
    // widgets, via forecastDayHazard). Yellow = medium, red = severe.
    + '.fc-day-haz{position:absolute;top:3px;right:4px;display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;border-radius:50%;font-size:9px;line-height:1;z-index:1;}'
    + '.fc-day-haz.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);}'
    + '.fc-day-haz.red{color:#ff6b6b;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.35);}'
    + '.fc-day-haz[hidden]{display:none}'
    // Hero warning (user request): same unified red/yellow warning icon as
    // the day cards, on the today hero strip. Red = severe, yellow = medium.
    + '.fc-hero-warn{position:absolute;top:8px;right:8px;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;font-size:10px;line-height:1;z-index:1;}'
    + '.fc-hero-warn.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);}'
    + '.fc-hero-warn.red{color:#ff6b6b;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.35);}'
    + '.fc-hero-warn[hidden]{display:none}'
    // Color-graded rain (user request): the rain text tints with the
    // warning severity — red for severe, yellow for medium — on the hero
    // sub line and the day-card rain reads.
    + '.fc-hero-sub.fc-rain-red{color:#ff6b6b;font-weight:800}'
    + '.fc-hero-sub.fc-rain-yellow{color:var(--warning,#f59e0b);font-weight:800}'
    + '.fc-day-rain.fc-rain-red{color:#ff6b6b}'
    + '.fc-day-rain.fc-rain-yellow{color:var(--warning,#f59e0b)}'
    + '.fc-day-card:hover{background:rgba(6,182,212,0.07);border-color:rgba(6,182,212,0.25);transform:translateY(-1px)}'
    + '.fc-day-today{background:rgba(6,182,212,0.10);border-color:rgba(6,182,212,0.28)}'
    + '.fc-day-name{font-family:Outfit,sans-serif;font-weight:800;font-size:9px;color:var(--text-primary,#f8fafc);text-transform:uppercase;letter-spacing:0.4px;line-height:1;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on}'
    + '.fc-day-emoji{display:flex;align-items:center;justify-content:center;width:24px;height:24px;margin:2px 0}'
    + '.fc-day-emoji img{width:100%;height:100%;object-fit:contain;border-radius:4px;}'
    + '.fc-day-high{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.fc-day-low{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.2}'
    + '.fc-day-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;line-height:1}'
    // User request: the card shows WHERE the forecast is for + when it was
    // last refreshed (location · updated at), right under the day cards.
    + '.fc-meta-line{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding-top:7px;border-top:1px dashed rgba(255,255,255,0.07);font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.3;}'
    + '.fc-meta-line b{color:var(--text-secondary,#94a3b8);font-weight:700;}'
    // User request: highlight the trip's day range on the forecast cards +
    // tell the user when the trip start sits outside the forecast window.
    // In-range days get a green tint distinct from the cyan Today state.
    + '.fc-day-trip{border-color:rgba(16,185,129,0.42);background:rgba(16,185,129,0.08)}'
    + '.fc-day-trip .fc-day-name{color:var(--success,#10b981)}'
    + '.fc-day-card.fc-day-today.fc-day-trip{border-color:rgba(16,185,129,0.5);background:linear-gradient(180deg,rgba(6,182,212,0.10),rgba(16,185,129,0.10))}'
    + '.fc-trip-chip{display:inline-flex;align-items:center;gap:2px;margin-top:1px;font-size:7px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--success,#10b981)}'
    + '.fc-trip-note{display:flex;align-items:center;gap:6px;margin:8px 0 0;padding:7px 10px;border-radius:var(--radius-sm,8px);background:rgba(16,185,129,0.07);border:1px solid rgba(16,185,129,0.22);font-size:9.5px;font-weight:600;color:var(--text-secondary,#94a3b8);line-height:1.3;}'
    + '.fc-trip-note.fc-trip-note--outside{border-color:rgba(245,158,11,0.3);background:rgba(245,158,11,0.06);color:var(--warning,#f59e0b);}'
    + '.fc-trip-note[hidden]{display:none}'
    + '.fc-grade-freezing{color:#7dd3fc}.fc-grade-cold{color:#60a5fa}.fc-grade-mild{color:#2dd4bf}.fc-grade-warm{color:#fbbf24}.fc-grade-hot{color:#f87171}'
    + '.fc-mini-preview{display:none;gap:10px;align-items:center}'
    + '.fc-mp-emoji{display:flex;align-items:center;justify-content:center;width:22px;height:22px;}'
    + '.fc-mp-emoji img{width:100%;height:100%;object-fit:contain;border-radius:4px;}'
    + '.fc-mp-txt{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-secondary,#94a3b8)}'
    + '.fc-mp-high{font-family:Outfit,sans-serif;font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc)}'
    + '.fc-mp-low{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:700}'
    + '[data-widget-state="mini"] .fc-card-strip{display:none!important}'
    + '[data-widget-state="mini"] .fc-hero{display:none!important}'
    + '[data-widget-state="mini"] .fc-trend-wrap{display:none!important}'
    + '[data-widget-state="mini"] .fc-meta-line{display:none!important}'
    + '[data-widget-state="mini"] .fc-mini-preview{display:flex!important}'
    + '.fc-empty-body{padding:4px 0;text-align:center}'
    + '.fc-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    + '.fc-demo-widget{border-color:color-mix(in srgb,var(--warning,#f59e0b) 18%,transparent)}'
    // ── Card padding (Forecast first pilot) ──────────────────────────
    // Only the CARD padding is tightened here; the header (.w-h) uses the
    // shared widget chrome sizing so its height matches every other widget
    // (user request: forecast header was visibly smaller than siblings).
    + '[data-widget="Forecast"] .widget{padding:12px 14px}'
    // Keep the collapsed mini state flush (overrides the compact padding).
    + '[data-widget="Forecast"] .widget[data-widget-state="mini"]{padding:10px 14px}'
    + '@media (prefers-reduced-motion:reduce){.fc-day-card{transition:none!important}.fc-hero,.fc-trend-svg{animation:none!important}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _detectLocale() {
    try {
      var stored = typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem('td_locale') : null;
      if (stored === 'es' || stored === 'en') return stored;
    } catch (_) {}
    return (typeof navigator !== 'undefined' && /^es(?:-|$)/i.test(navigator.language || '')) ? 'es' : 'en';
  }

  function _t(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') return entry[_detectLocale()] || entry.en || fallback;
    } catch (_) {}
    return fallback || key;
  }

  var _WEATHER_SVGS = {
    'sun': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-sun-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><radialGradient id="w-sun-g" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fef08a"/><stop offset="50%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#f59e0b"/></radialGradient><filter id="w-sun-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-sun-bg)"/><g id="weather-sun" filter="url(#w-sun-sh)"><g stroke="#fbbf24" stroke-width="12" stroke-linecap="round" opacity="0.9"><line x1="256" y1="80" x2="256" y2="130"/><line x1="256" y1="382" x2="256" y2="432"/><line x1="80" y1="256" x2="130" y2="256"/><line x1="382" y1="256" x2="432" y2="256"/><line x1="131" y1="131" x2="167" y2="167"/><line x1="345" y1="345" x2="381" y2="381"/><line x1="381" y1="131" x2="345" y2="167"/><line x1="167" y1="345" x2="131" y2="381"/></g><circle cx="256" cy="256" r="96" fill="url(#w-sun-g)"/><circle cx="256" cy="256" r="76" fill="#fef3c7" opacity="0.35"/></g></svg>',
    'partly-cloudy': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-pc-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-pc-sun" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fef08a"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient><linearGradient id="w-pc-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#cbd5e1"/></linearGradient><filter id="w-pc-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-pc-bg)"/><g id="weather-partly-cloudy" filter="url(#w-pc-sh)"><g transform="translate(40, -30)"><circle cx="300" cy="180" r="75" fill="url(#w-pc-sun)"/><g stroke="#fbbf24" stroke-width="10" stroke-linecap="round" opacity="0.85"><line x1="300" y1="65" x2="300" y2="95"/><line x1="415" y1="180" x2="385" y2="180"/><line x1="381" y1="99" x2="360" y2="120"/><line x1="381" y1="261" x2="360" y2="240"/></g></g><path d="M160 380 C110 380 70 340 70 290 C70 245 105 210 150 205 C170 150 225 110 290 110 C370 110 435 170 440 250 C445 250 450 250 455 250 C490 250 515 275 515 310 C515 345 490 380 450 380 Z" fill="url(#w-pc-cld)" transform="scale(0.88) translate(20, 40)"/></g></svg>',
    'cloud': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-cld-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-cld-m" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient><linearGradient id="w-cld-b" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#64748b"/></linearGradient><filter id="w-cld-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-cld-bg)"/><g id="weather-cloud" filter="url(#w-cld-sh)"><path d="M130 300 C90 300 60 270 60 230 C60 195 90 165 125 160 C140 120 185 90 235 90 C295 90 345 135 350 195 C375 200 395 220 395 250 C395 280 370 300 340 300 Z" fill="url(#w-cld-b)" transform="scale(0.95) translate(40, -10)"/><path d="M150 400 C100 400 65 360 65 310 C65 265 100 230 145 225 C165 170 220 130 285 130 C360 130 420 185 430 260 C455 265 475 290 475 325 C475 365 445 400 400 400 Z" fill="url(#w-cld-m)"/></g></svg>',
    'rain': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-rn-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-rn-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#64748b"/></linearGradient><linearGradient id="w-rn-drp" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0284c7"/></linearGradient><filter id="w-rn-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-rn-bg)"/><g id="weather-rain" filter="url(#w-rn-sh)"><path d="M150 290 C100 290 70 255 70 210 C70 170 110 145 150 145 C170 100 230 80 290 80 C360 80 410 125 410 180 C445 185 470 215 470 250 C470 290 435 290 390 290 Z" fill="url(#w-rn-cld)"/><g fill="url(#w-rn-drp)"><path d="M160 350 L140 410 C138 416 142 422 148 422 C154 422 158 416 160 410 Z" stroke="url(#w-rn-drp)" stroke-width="8" stroke-linecap="round"/><path d="M230 360 L210 430 C208 436 212 442 218 442 C224 442 228 436 230 430 Z" stroke="url(#w-rn-drp)" stroke-width="8" stroke-linecap="round"/><path d="M300 350 L280 410 C278 416 282 422 288 422 C294 422 298 416 300 410 Z" stroke="url(#w-rn-drp)" stroke-width="8" stroke-linecap="round"/><path d="M370 360 L350 430 C348 436 352 442 358 442 C364 442 368 436 370 430 Z" stroke="url(#w-rn-drp)" stroke-width="8" stroke-linecap="round"/></g></g></svg>',
    'heavy-rain': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-hr-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-hr-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#334155"/></linearGradient><linearGradient id="w-hr-stk" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0369a1"/></linearGradient><filter id="w-hr-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-hr-bg)"/><g id="weather-heavy-rain" filter="url(#w-hr-sh)"><path d="M150 270 C100 270 70 230 70 185 C70 145 110 120 150 120 C170 75 230 55 290 55 C360 55 410 100 410 155 C445 160 470 190 470 230 C470 270 435 270 390 270 Z" fill="url(#w-hr-cld)"/><g stroke="url(#w-hr-stk)" stroke-width="12" stroke-linecap="round"><line x1="150" y1="320" x2="110" y2="440"/><line x1="220" y1="320" x2="180" y2="440"/><line x1="290" y1="320" x2="250" y2="440"/><line x1="360" y1="320" x2="320" y2="440"/><line x1="430" y1="320" x2="390" y2="440"/></g></g></svg>',
    'snow': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-sn-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-sn-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient><filter id="w-sn-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-sn-bg)"/><g id="weather-snow" filter="url(#w-sn-sh)"><path d="M150 280 C100 280 70 245 70 200 C70 160 110 135 150 135 C170 90 230 70 290 70 C360 70 410 115 410 170 C445 175 470 205 470 240 C470 280 435 280 390 280 Z" fill="url(#w-sn-cld)"/><g transform="translate(256, 365)" stroke="#38bdf8" stroke-width="6" stroke-linecap="round"><line x1="0" y1="-30" x2="0" y2="30"/><line x1="-26" y1="-15" x2="26" y2="15"/><line x1="-26" y1="15" x2="26" y2="-15"/><circle cx="0" cy="0" r="4" fill="#ffffff"/></g><g transform="translate(160, 415)" stroke="#e0f2fe" stroke-width="5" stroke-linecap="round"><line x1="0" y1="-22" x2="0" y2="22"/><line x1="-19" y1="-11" x2="19" y2="11"/><line x1="-19" y1="11" x2="19" y2="-11"/><circle cx="0" cy="0" r="3" fill="#ffffff"/></g><g transform="translate(352, 415)" stroke="#e0f2fe" stroke-width="5" stroke-linecap="round"><line x1="0" y1="-22" x2="0" y2="22"/><line x1="-19" y1="-11" x2="19" y2="11"/><line x1="-19" y1="11" x2="19" y2="-11"/><circle cx="0" cy="0" r="3" fill="#ffffff"/></g></g></svg>',
    'thunder': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-th-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-th-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#64748b"/><stop offset="100%" stop-color="#334155"/></linearGradient><linearGradient id="w-th-bolt" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#fde047"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient><filter id="w-th-sh" x="-15%" y="-15%" width="130%" height="130%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity="0.4"/></filter><filter id="w-th-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-th-bg)"/><g id="weather-thunder" filter="url(#w-th-sh)"><g fill="url(#w-th-cld)"><circle cx="165" cy="205" r="60"/><circle cx="255" cy="170" r="80"/><circle cx="345" cy="205" r="62"/><rect x="110" y="205" width="290" height="100" rx="34"/></g><g stroke="#38bdf8" stroke-width="10" stroke-linecap="round" opacity="0.9"><line x1="150" y1="330" x2="132" y2="392"/><line x1="256" y1="340" x2="238" y2="402"/><line x1="362" y1="330" x2="344" y2="392"/></g><polygon points="262,250 200,350 248,350 218,458 330,312 270,312 305,250" fill="url(#w-th-bolt)" filter="url(#w-th-glow)"/></g></svg>',
    'wind': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-wnd-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-wnd-stk" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#bae6fd"/></linearGradient><filter id="w-wnd-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-wnd-bg)"/><g id="weather-wind" filter="url(#w-wnd-sh)" fill="none" stroke="url(#w-wnd-stk)" stroke-width="20" stroke-linecap="round"><path d="M80 180 L310 180 C360 180 390 140 365 105 C340 75 295 90 295 130"/><path d="M60 260 L360 260 C410 260 440 300 415 335 C390 365 345 350 345 310"/><path d="M120 340 L240 340 C280 340 300 310 285 285 C270 260 235 270 235 300"/></g></svg>',
    'fog': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-fog-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-fog-stk" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#e2e8f0"/></linearGradient><filter id="w-fog-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-fog-bg)"/><g id="weather-fog" filter="url(#w-fog-sh)" stroke="url(#w-fog-stk)" stroke-linecap="round"><line x1="100" y1="170" x2="412" y2="170" stroke-width="24" opacity="0.9"/><line x1="70" y1="230" x2="442" y2="230" stroke-width="24" opacity="0.95"/><line x1="120" y1="290" x2="392" y2="290" stroke-width="24" opacity="0.9"/><line x1="80" y1="350" x2="432" y2="350" stroke-width="24" opacity="0.85"/><line x1="140" y1="410" x2="372" y2="410" stroke-width="24" opacity="0.75"/></g></svg>',
    'hail': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-hl-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><linearGradient id="w-hl-cld" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#475569"/></linearGradient><linearGradient id="w-hl-ice" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#e0f2fe"/><stop offset="100%" stop-color="#7dd3fc"/></linearGradient><filter id="w-hl-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-hl-bg)"/><g id="weather-hail" filter="url(#w-hl-sh)"><path d="M150 280 C100 280 70 240 70 195 C70 155 110 130 150 130 C170 85 230 65 290 65 C360 65 410 110 410 165 C445 170 470 200 470 240 C470 280 435 280 390 280 Z" fill="url(#w-hl-cld)"/><circle cx="160" cy="360" r="16" fill="url(#w-hl-ice)"/><circle cx="230" cy="410" r="14" fill="url(#w-hl-ice)"/><circle cx="300" cy="355" r="18" fill="url(#w-hl-ice)"/><circle cx="370" cy="415" r="15" fill="url(#w-hl-ice)"/><line x1="160" y1="330" x2="160" y2="340" stroke="#38bdf8" stroke-width="6" stroke-linecap="round"/><line x1="300" y1="325" x2="300" y2="335" stroke="#38bdf8" stroke-width="6" stroke-linecap="round"/></g></svg>',
    'rainbow': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="w-rb-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#1e293b"/><stop offset="100%" stop-color="#0f172a"/></linearGradient><filter id="w-rb-sh" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.35"/></filter></defs><rect width="512" height="512" rx="96" fill="url(#w-rb-bg)"/><g id="weather-rainbow" filter="url(#w-rb-sh)"><g fill="none" stroke-linecap="round"><path d="M100 370 A156 156 0 0 1 412 370" stroke="#ef4444" stroke-width="16"/><path d="M116 370 A140 140 0 0 1 396 370" stroke="#f97316" stroke-width="16"/><path d="M132 370 A124 124 0 0 1 380 370" stroke="#eab308" stroke-width="16"/><path d="M148 370 A108 108 0 0 1 364 370" stroke="#10b981" stroke-width="16"/><path d="M164 370 A92 92 0 0 1 348 370" stroke="#3b82f6" stroke-width="16"/><path d="M180 370 A76 76 0 0 1 332 370" stroke="#8b5cf6" stroke-width="16"/></g><path d="M90 410 C60 410 40 390 40 365 C40 340 60 325 80 325 C90 300 120 290 145 290 C180 290 205 315 205 345 C220 350 235 365 235 385 C235 410 215 410 190 410 Z" fill="#f8fafc"/><path d="M330 410 C300 410 280 390 280 365 C280 340 300 325 320 325 C330 300 360 290 385 290 C420 290 445 315 445 345 C460 350 475 365 475 385 C475 410 455 410 430 410 Z" fill="#f8fafc"/></g></svg>'
  };

  function _conditionSvgName(cond) {
    if (!cond) return 'partly-cloudy';
    var c = String(cond).toLowerCase();
    if (c.indexOf('thunder') !== -1 || c.indexOf('storm') !== -1) return 'thunder';
    if (c.indexOf('heavy') !== -1 && c.indexOf('rain') !== -1) return 'heavy-rain';
    if (c.indexOf('rain') !== -1 || c.indexOf('drizzle') !== -1 || c.indexOf('shower') !== -1) return 'rain';
    if (c.indexOf('hail') !== -1) return 'hail';
    if (c.indexOf('snow') !== -1 || c.indexOf('sleet') !== -1 || c.indexOf('ice') !== -1) return 'snow';
    if (c.indexOf('mist') !== -1 || c.indexOf('fog') !== -1 || c.indexOf('haze') !== -1) return 'fog';
    if (c.indexOf('wind') !== -1 || c.indexOf('breeze') !== -1 || c.indexOf('gust') !== -1) return 'wind';
    if (c.indexOf('cloud') !== -1 || c.indexOf('overcast') !== -1) return 'cloud';
    if (c.indexOf('clear') !== -1 || c.indexOf('sun') !== -1) return 'sun';
    return 'partly-cloudy';
  }

  function _conditionIcon(cond, size) {
    var s = size || 24;
    var name = _conditionSvgName(cond);
    var raw = _WEATHER_SVGS[name] || _WEATHER_SVGS['partly-cloudy'];
    return raw.replace('<svg ', '<svg width="' + s + '" height="' + s + '" class="fc-svg-ico" style="display:inline-block;vertical-align:middle;border-radius:4px;flex-shrink:0;" role="img" aria-label="' + _esc(cond || 'weather') + '" ');
  }

  function _conditionEmoji(cond) {
    return _conditionIcon(cond, 24);
  }

  function _shortCondition(cond) {
    if (!cond) return '';
    var c = String(cond).toLowerCase();
    if (c.indexOf('rain') !== -1 || c.indexOf('drizzle') !== -1 || c.indexOf('shower') !== -1) return 'Rain';
    if (c.indexOf('snow') !== -1 || c.indexOf('sleet') !== -1) return 'Snow';
    if (c.indexOf('thunder') !== -1 || c.indexOf('storm') !== -1) return 'Storm';
    if (c.indexOf('mist') !== -1 || c.indexOf('fog') !== -1 || c.indexOf('haze') !== -1) return 'Fog';
    if (c.indexOf('cloud') !== -1 || c.indexOf('overcast') !== -1) return 'Cloudy';
    if (c.indexOf('clear') !== -1) return 'Sunny';
    return cond.charAt(0).toUpperCase() + cond.slice(1).toLowerCase();
  }

  function _tempGradeClass(t) {
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 10) return 'cold';
    if (t <= 20) return 'mild';
    if (t <= 30) return 'warm';
    return 'hot';
  }

  // ── SVG high/low band chart across the forecast days ──────────
  // Builds an area band between the daily highs (amber) and lows
  // (blue) with gridlines, endpoint dots and weekday labels.
  // opts: { prefix?: string, w?: number, h?: number }
  function _buildTrendSvg(days, opts) {
    if (typeof opts === 'string') opts = { prefix: opts }; // legacy callers
    opts = opts || {};
    var idPrefix = opts.prefix || 'fcTrend';
    if (!days || days.length < 2) return '';
    var w = opts.w || 340, h = opts.h || 96;
    var padL = 30, padR = 8, padT = 12, padB = 22;
    var highs = [], lows = [];
    var n = Math.min(days.length, 5);
    for (var i = 0; i < n; i++) {
      var d = days[i];
      highs.push((d && typeof d.actualHigh === 'number') ? d.actualHigh : null);
      lows.push((d && typeof d.actualLow === 'number') ? d.actualLow : null);
    }
    var min = null, max = null;
    for (var j = 0; j < n; j++) {
      if (highs[j] !== null && (max === null || highs[j] > max)) max = highs[j];
      if (lows[j] !== null && (min === null || lows[j] < min)) min = lows[j];
    }
    if (min === null || max === null) return '';
    min = Math.floor(min - 2); max = Math.ceil(max + 2);
    if (min >= max) { min -= 1; max += 1; }
    var span = max - min;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var stepX = n > 1 ? plotW / (n - 1) : 0;
    function y(v) { return padT + plotH - ((v - min) / span) * plotH; }
    function x(idx) { return padL + idx * stepX; }

    var grid = '';
    var gridStep = Math.max(1, Math.round(span / 4));
    for (var g = Math.ceil(min / gridStep) * gridStep; g <= max; g += gridStep) {
      var gy = y(g);
      grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>';
      grid += '<text x="' + (padL - 6) + '" y="' + (gy + 3).toFixed(1) + '" fill="#64748b" font-size="8" font-weight="700" text-anchor="end" font-family="Outfit,sans-serif">' + g + '°</text>';
    }

    var hiPts = [], loPts = [], dots = '', labels = '';
    for (var i2 = 0; i2 < n; i2++) {
      var xi = x(i2).toFixed(1);
      var label = (i2 === 0 ? 'Today' : (days[i2].weekday || ''));
      var dayDate = days[i2].dateLabel || label;
      var hiTitle = highs[i2] !== null ? dayDate + '\nHigh: ' + Math.round(highs[i2]) + '°' : null;
      var loTitle = lows[i2] !== null ? dayDate + '\nLow: ' + Math.round(lows[i2]) + '°' : null;
      labels += '<text x="' + xi + '" y="' + (h - 7) + '" fill="' + (i2 === 0 ? 'var(--accent,#06b6d4)' : 'var(--text-tertiary,#64748b)') + '" font-size="9" font-weight="800" text-anchor="middle" font-family="Outfit,sans-serif">' + _esc(label) + '</text>';
      if (highs[i2] !== null) {
        var yh = y(highs[i2]).toFixed(1);
        hiPts.push(xi + ',' + yh);
        dots += '<circle cx="' + xi + '" cy="' + yh + '" r="3" fill="#fbbf24" stroke="rgba(11,15,25,0.7)" stroke-width="1">' + (hiTitle ? '<title>' + _esc(hiTitle) + '</title>' : '') + '</circle>';
      }
      if (lows[i2] !== null) {
        var yl = y(lows[i2]).toFixed(1);
        loPts.push(xi + ',' + yl);
        dots += '<circle cx="' + xi + '" cy="' + yl + '" r="2.6" fill="#60a5fa" stroke="rgba(11,15,25,0.7)" stroke-width="1">' + (loTitle ? '<title>' + _esc(loTitle) + '</title>' : '') + '</circle>';
      }
    }
    var hiPath = hiPts.length > 1 ? 'M ' + hiPts.join(' L ') : '';
    var loPath = loPts.length > 1 ? 'M ' + loPts.join(' L ') : '';
    var area = '';
    if (hiPts.length > 1 && loPts.length > 1) {
      area = 'M ' + hiPts.join(' L ') + ' L ' + loPts.slice().reverse().join(' L ') + ' Z';
    }
    var gradId = idPrefix + 'Area';
    return '<svg class="fc-trend-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Temperature trend chart">' +
      '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.22"/>' +
      '<stop offset="100%" stop-color="var(--accent,#06b6d4)" stop-opacity="0.02"/>' +
      '</linearGradient></defs>' +
      grid +
      (area ? '<path d="' + area + '" fill="url(#' + gradId + ')"/>' : '') +
      (loPath ? '<path d="' + loPath + '" fill="none" stroke="#60a5fa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>' : '') +
      (hiPath ? '<path d="' + hiPath + '" fill="none" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>' : '') +
      dots + labels +
      '</svg>';
  }

  function getHomeLocation() {
    // Canonical path: globalLocationStore.
    if (typeof window !== 'undefined' && window.globalLocationStore) {
      try {
        var flat = window.globalLocationStore.getHomeLocationFlat();
        if (flat && typeof flat.lat === 'number') return flat;
      } catch (_) {}
    }
    // Fallback: read directly from localStorage.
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

  function _weatherLocInfo(homeLocation) {
    var locInfo = { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' };
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var scenario = window.localStorage.getItem('td_weather_mock_scenario');
        if (scenario && scenario !== 'live') locInfo.mockScenario = scenario;
      }
    } catch (_) {}
    return locInfo;
  }

  function _weatherMode() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var scenario = window.localStorage.getItem('td_weather_mock_scenario');
        if (scenario && scenario !== 'live') return 'mock';
      }
    } catch (_) {}
    return 'live';
  }

  // ── Populated template: renders UI structure, data filled later ──
  var POPULATED_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🌤️', 'Forecast', null, {
      titleId: 'forecast-widget-title',
      i18nKey: 'widget.title.forecast',
      metaHtml: '<span class="w-meta" data-bind="fc-meta">' + _esc(_t('widget.forecast.status.live', 'Live data')) + '</span>',
      // Right-aligned header action: temperature-trend chart visibility
      // switch (role=switch, persisted under td_fc_trend_visible). Trusted
      // chrome slot — no user input.
      actionsHtml: '<button type="button" class="widget-action-btn fc-trend-toggle" role="switch" aria-checked="true" aria-label="' + _esc(_t('widget.forecast.trend.toggle', 'Show or hide the temperature trend chart')) + '" title="' + _esc(_t('widget.forecast.trend.toggle', 'Show or hide the temperature trend chart')) + '">📈</button>'
    });

    // Mini-preview: shown when widget is collapsed
    var miniPreview = '<div class="widget-mini-preview fc-mini-preview" id="fc-mini-preview">' +
      '<span class="fc-mp-emoji" aria-hidden="true" data-bind="fc-mp-emoji">' + _conditionIcon('partly-cloudy', 22) + '</span>' +
      '<span class="fc-mp-txt">Today</span>' +
      '<span class="fc-mp-high" data-bind="fc-mp-high">--</span>' +
      '<span class="fc-mp-low" data-bind="fc-mp-low">--</span>' +
    '</div>';

    // Today hero strip
    var heroHtml =
      '<div class="fc-hero">' +
        '<span class="fc-hero-ico" aria-hidden="true" data-bind="fc-hero-emoji">' + _conditionIcon('partly-cloudy', 38) + '</span>' +
        '<div class="fc-hero-main">' +
          '<span class="fc-hero-today">Today</span>' +
          '<span class="fc-hero-cond" data-bind="fc-hero-cond">--</span>' +
          '<span class="fc-hero-sub" data-bind="fc-hero-sub"></span>' +
        '</div>' +
        '<div class="fc-hero-right">' +
          '<div class="fc-hero-temp" data-bind="fc-hero-temp">--</div>' +
          '<div class="fc-hero-range" data-bind="fc-hero-range">-- / --</div>' +
        '</div>' +
        '<span class="fc-hero-warn" data-bind="fc-hero-warn" hidden></span>' +
      '</div>';

    // Temperature trend band chart (filled in by _renderData)
    var trendHtml = '<div class="fc-trend-wrap" id="fc-trend-chart"><div class="fc-trend-tooltip" id="fc-trend-tooltip" hidden></div></div>';

    // Build 5 placeholder day cards in a compact 5-column grid
    var cardsHtml = '';
    var dayLabels = ['Today', 'Tue', 'Wed', 'Thu', 'Fri'];
    for (var di = 0; di < 5; di++) {
      var isToday = di === 0;
      cardsHtml +=
        '<div class="fc-day-card' + (isToday ? ' fc-day-today' : '') + '" data-bind="fc-day-' + di + '" data-fc-day="' + di + '">' +
          '<span class="fc-day-haz" data-bind="fc-haz-' + di + '" hidden></span>' +
          '<span class="fc-day-name" data-bind="fc-name-' + di + '">' + dayLabels[di] + '</span>' +
          '<span class="fc-day-emoji" data-bind="fc-emoji-' + di + '">' + _conditionIcon('partly-cloudy', 24) + '</span>' +
          '<span class="fc-day-high fc-grade-mild" data-bind="fc-high-' + di + '">--</span>' +
          '<span class="fc-day-low" data-bind="fc-low-' + di + '">--</span>' +
          '<span class="fc-day-rain" data-bind="fc-rain-' + di + '"></span>' +
          '<span class="fc-trip-chip" data-bind="fc-trip-' + di + '" hidden></span>' +
        '</div>';
    }

    // Location + updated-at line (user request) — hydrated by _renderData
    // with the home-location name and the refresh time.
    var metaLine = '<div class="fc-meta-line" data-bind="fc-meta-line">' +
      '<span>📍 <b data-bind="fc-meta-loc">--</b></span>' +
      '<span>Updated <b data-bind="fc-meta-time">--</b></span>' +
    '</div>';
    // Trip-day-range note (user request): filled by _renderData when the
    // trip draft overlaps the forecast, or warns when the trip start sits
    // outside the forecast window.
    var tripNote = '<div class="fc-trip-note" data-bind="fc-trip-note" hidden>' +
      '<span aria-hidden="true">🎒</span><span data-bind="fc-trip-note-text"></span>' +
    '</div>';
    var body = h + miniPreview + heroHtml + trendHtml + '<div class="fc-card-strip" id="fc-cards-row">' + cardsHtml + '</div>' + metaLine + tripNote;
    return '<style>' + FORECAST_CSS + '</style>' + window.BaseWidget.container(body, null, { labelledBy: 'forecast-widget-title' });
  })();

  // ── Fill in real data into the already-rendered template ─────
  // Trip day-range (user request): resolves the active trip's start date +
  // duration from the signed-in draft (td_shell_designer_draft), then maps
  // each forecast day (by its date) to whether it falls inside the trip.
  // Returns { startLabel, endLabel, inTrip(i), hasTrip, startIsOutside,
  // overlapping } so the cards can highlight the range and the note can
  // explain when the trip start is outside the forecast window.
  function _readTripWindow(days) {
    var out = { hasTrip: false, startIsOutside: false, overlapping: false, inTrip: function () { return false; } };
    var draft = null;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        if (raw) { try { draft = JSON.parse(raw) || null; } catch (_) { draft = null; } }
      }
    } catch (_) {}
    if (!draft || !draft.startDate) return out;

    var startMs = new Date(draft.startDate).getTime();
    if (isNaN(startMs)) return out;

    // Duration in days (fractional sub-day trips count as 1 calendar day).
    var dur = (typeof draft.durationDays === 'number' && isFinite(draft.durationDays)) ? draft.durationDays : 1;
    var dayCount = dur >= 1 ? Math.round(dur) : 1;
    // End is the last trip day itself — start + (dayCount − 1) days — the
    // same contract as TripSummaryChips.tripEndStart, so the chip's range
    // ('Aug 23' for a quick/1-day trip, 'Aug 23 – Aug 24' for 2 days) and
    // the forecast note always agree. (Previously end was +dayCount days,
    // which stretched a sub-day/1-day trip into a 2-day range.)
    var endMs = startMs + (dayCount - 1) * 86400000;

    // Map each forecast day to a calendar-day key so future multi-day
    // windows line up regardless of clock-time drift.
    var daysDefined = Array.isArray(days) && days.length > 0;
    var dayKeys = [];
    if (daysDefined) {
      for (var i = 0; i < days.length; i++) {
        var d = days[i] || {};
        // Prefer an explicit ISO date; fall back to weekday-relative.
        var key = null;
        if (d.dateISO) key = _calKeyFromISO(d.dateISO);
        else if (typeof d.dt === 'number') key = _calKeyFromDate(new Date(d.dt * 1000));
        if (key === null) {
          // No reliable date → approximate the window by index (day 0 = the
          // day containing the trip start when the forecast begins on start
          // day) so demo/fallback data still highlights a contiguous range.
          key = _calKeyFromDate(new Date(Date.now() + i * 86400000));
        }
        dayKeys.push(key);
      }
    }

    var startKey = _calKeyFromDate(new Date(startMs));
    var endKey = _calKeyFromDate(new Date(endMs - 1));

    var inRange = function (i) {
      if (!dayKeys[i]) return false;
      return dayKeys[i] >= startKey && dayKeys[i] <= endKey;
    };
    out.hasTrip = true;
    out.inTrip = inRange;

    if (daysDefined && dayKeys.length > 0) {
      var anyIn = false;
      for (var k = 0; k < dayKeys.length; k++) { if (inRange(k)) { anyIn = true; break; } }
      out.overlapping = anyIn;
      // The trip has no overlap with the shown forecast window — its start
      // sits outside the forecast prediction (before or after it).
      out.startIsOutside = !anyIn;
    }

    var startD = new Date(startMs);
    var endD = new Date(endMs - 1);
    out.startLabel = _shortDayLabel(startD);
    out.startDateLabel = _fmtDay(startD);
    out.endDateLabel = _fmtDay(endD);
    return out;
  }

  // Calendar-day key "YYYY-MM-DD" (local) for range comparisons.
  function _calKeyFromDate(d) {
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function _calKeyFromISO(iso) {
    try {
      return _calKeyFromDate(new Date(iso));
    } catch (_) { return null; }
  }
  // Short label like "Wed 12" used in the trip chip on highlighted cards.
  function _fmtDay(d) {
    var months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    return months[d.getMonth()] + ' ' + d.getDate();
  }
  function _shortDayLabel(d) {
    var wd = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    return wd[d.getDay()] + ' ' + d.getDate();
  }

  function _renderData(slotEl, weather) {
    var setText = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].textContent = String(val == null ? '' : val); }
    };
    var setHtml = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].innerHTML = String(val == null ? '' : val); }
    };
    var setAttr = function (bind, attr, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].setAttribute(attr, String(val)); }
    };

    if (!weather || !weather.days || weather.days.length === 0) {
      return;
    }

    var days = weather.days.slice(0, 5);

    // Trip day-range (user request): resolve once so the day-card loop and
    // the note share one truth.
    var tripWin = _readTripWindow(days);

    // Location + updated-at (user request): the forecast is for the home
    // location, refreshed at render time.
    var locName = '--';
    try {
      var locMeta = getHomeLocation();
      if (locMeta && locMeta.name) locName = locMeta.name;
    } catch (_) {}
    try {
      var now = new Date();
      var updH = String(now.getHours()).padStart(2, '0');
      var updM = String(now.getMinutes()).padStart(2, '0');
      setText('fc-meta-loc', locName);
      setText('fc-meta-time', updH + ':' + updM);
    } catch (_) {}

    // Mini-preview
    if (days.length > 0) {
      var d0 = days[0];
      var mpHigh = null, mpLow = null, mpCond = 'partly-cloudy';
      if (typeof d0.actualHigh === 'number') mpHigh = d0.actualHigh;
      if (typeof d0.actualLow === 'number') mpLow = d0.actualLow;
      if (d0.hourly && d0.hourly.length > 0) {
        for (var mphi = 0; mphi < d0.hourly.length; mphi++) {
          var mphs = d0.hourly[mphi];
          if (mphs.slot) {
            if (typeof mphs.slot.temp === 'number') {
              if (mpHigh === null || mphs.slot.temp > mpHigh) mpHigh = mphs.slot.temp;
              if (mpLow === null || mphs.slot.temp < mpLow) mpLow = mphs.slot.temp;
            }
            if (mphi >= 11 && mphi <= 13 && mphs.slot && mphs.slot.condition && mpCond === 'partly-cloudy') {
              mpCond = mphs.slot.condition;
            }
          }
        }
      }
      setHtml('fc-mp-emoji', _conditionIcon(mpCond, 22));
      setText('fc-mp-high', mpHigh != null ? Math.round(mpHigh) + '°' : '--');
      setText('fc-mp-low', mpLow != null ? Math.round(mpLow) + '°' : '--');
    }

    // Today hero
    var hero = days[0];
    if (hero) {
      var hHigh = null, hLow = null, hRain = 0, hCond = '';
      if (typeof hero.actualHigh === 'number') hHigh = hero.actualHigh;
      if (typeof hero.actualLow === 'number') hLow = hero.actualLow;
      if (hero.hourly && hero.hourly.length > 0) {
        for (var hhi = 0; hhi < hero.hourly.length; hhi++) {
          var hs = hero.hourly[hhi];
          if (hs.slot) {
            if (typeof hs.slot.temp === 'number') {
              if (hHigh === null || hs.slot.temp > hHigh) hHigh = hs.slot.temp;
              if (hLow === null || hs.slot.temp < hLow) hLow = hs.slot.temp;
            }
            if (typeof hs.slot.rain === 'number' && hs.slot.rain > hRain) hRain = hs.slot.rain;
            if (hhi >= 11 && hhi <= 13 && hs.slot && hs.slot.condition && !hCond) hCond = hs.slot.condition;
          }
        }
      }
      if (!hCond && hero.start && hero.start.condition) hCond = hero.start.condition;
      var temp = (weather.current && typeof weather.current.temp === 'number') ? weather.current.temp : hHigh;
      setHtml('fc-hero-emoji', _conditionIcon(hCond, 38));
      setText('fc-hero-cond', _shortCondition(hCond) || '--');
      var grade = _tempGradeClass(temp);
      setAttr('fc-hero-cond', 'class', 'fc-hero-cond fc-grade-' + grade);
      setText('fc-hero-sub', hRain > 0 ? Math.round(hRain) + '% rain chance' : (hCond ? 'Mostly ' + _shortCondition(hCond) : ''));
      setText('fc-hero-temp', temp != null ? Math.round(temp) + '°' : '--');
      // Theme color grading: the big hero temp tints with the temperature
      // (freezing → cold blue … hot → red), same grade scale as the day cards.
      setAttr('fc-hero-temp', 'class', 'fc-hero-temp fc-grade-' + grade);
      setText('fc-hero-range', (hHigh != null ? Math.round(hHigh) + '°' : '--') + ' / ' + (hLow != null ? Math.round(hLow) + '°' : '--'));
      // Hero warning (user request): the today hero carries the same unified
      // red/yellow ⚠ as the day cards when today has hazards. The tooltip
      // lists each hazard with its time. The rain text in the sub line also
      // tints with the severity (red = severe, yellow = medium).
      try {
        var heroHaz = forecastDayHazard(hero);
        var heroWarnEl = slotEl.querySelector('[data-bind="fc-hero-warn"]');
        if (heroWarnEl && heroHaz && heroHaz.severity && heroHaz.hazards.length) {
          var heroTip = heroHaz.hazards.map(function (hz) {
            return (hz.time ? hz.time + ' · ' : '') + String(hz.text).replace(/<[^>]+>/g, '');
          }).join(' · ');
          if (heroWarnEl.classList && heroWarnEl.classList.add) {
            heroWarnEl.classList.add(heroHaz.severity);
          } else {
            heroWarnEl.className = (heroWarnEl.className || '') + ' fc-hero-warn ' + heroHaz.severity;
          }
          heroWarnEl.setAttribute('title', heroTip);
          heroWarnEl.setAttribute('aria-label', heroTip);
          heroWarnEl.textContent = '⚠';
          heroWarnEl.hidden = false;
          // Color-grade the affected rain read in the sub line.
          var heroSubEl = slotEl.querySelector('[data-bind="fc-hero-sub"]');
          if (heroSubEl) {
            setAttr('fc-hero-sub', 'class', 'fc-hero-sub fc-rain-' + heroHaz.severity);
          }
        }
      } catch (_) { /* hero warning is progressive enhancement */ }
    }

    // Temperature trend band chart
    var chartEl = slotEl.querySelector('#fc-trend-chart');
    if (chartEl && typeof chartEl.innerHTML !== 'undefined') {
      chartEl.innerHTML = _buildTrendSvg(days, 'fcTrend');
      var svg = chartEl.querySelector && chartEl.querySelector('svg');
      var tooltip = chartEl.querySelector && chartEl.querySelector('#fc-trend-tooltip');
      if (svg && tooltip && days.length > 0) {
        var circleEls = svg.querySelectorAll('circle');
        var padL = 30, padR = 8, padT = 12, padB = 22;
        var w = 340, h = 96;
        var plotW = w - padL - padR;
        var n = Math.min(days.length, 5);
        var stepX = n > 1 ? plotW / (n - 1) : 0;
        function getDayInfo(idx) {
          if (idx < 0 || idx >= days.length || !days[idx]) return null;
          var d = days[idx];
          var label = idx === 0 ? 'Today' : (d.weekday || 'Day ' + (idx + 1));
          var date = d.dateLabel || label;
          var high = typeof d.actualHigh === 'number' ? Math.round(d.actualHigh) + '°' : '--';
          var low = typeof d.actualLow === 'number' ? Math.round(d.actualLow) + '°' : '--';
          return { label: label, date: date, high: high, low: low, x: padL + idx * stepX };
        }
        circleEls.forEach(function (circle) {
          circle.addEventListener('mouseenter', function (e) {
            var cx = parseFloat(circle.getAttribute('cx'));
            var cy = parseFloat(circle.getAttribute('cy'));
            var idx = Math.round((cx - padL) / (stepX || 1));
            var info = getDayInfo(idx);
            if (!info) return;
            tooltip.innerHTML = '<div style="font-weight:800;margin-bottom:2px;">' + _esc(info.date) + '</div>' +
              '<div style="color:#fbbf24;">High: ' + _esc(info.high) + '</div>' +
              '<div style="color:#60a5fa;">Low: ' + _esc(info.low) + '</div>';
            tooltip.classList.add('visible');
            var rect = chartEl.getBoundingClientRect();
            var svgRect = svg.getBoundingClientRect();
            var scaleX = svgRect.width / w;
            var scaleY = svgRect.height / h;
            var tx = (info.x * scaleX) + 8;
            var ty = (cy * scaleY) - 40;
            tooltip.style.left = tx + 'px';
            tooltip.style.top = ty + 'px';
          });
          circle.addEventListener('mouseleave', function () {
            tooltip.classList.remove('visible');
          });
        });
      }
    }

    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;

      var high = null, low = null;
      if (typeof day.actualHigh === 'number') high = day.actualHigh;
      if (typeof day.actualLow === 'number') low = day.actualLow;

      var maxRain = 0;
      var middayCond = '';
      if (day.hourly && day.hourly.length > 0) {
        for (var hi = 0; hi < day.hourly.length; hi++) {
          var hs2 = day.hourly[hi];
          if (hs2.slot) {
            if (typeof hs2.slot.temp === 'number') {
              if (high === null || hs2.slot.temp > high) high = hs2.slot.temp;
              if (low === null || hs2.slot.temp < low) low = hs2.slot.temp;
            }
            if (typeof hs2.slot.rain === 'number' && hs2.slot.rain > maxRain) {
              maxRain = hs2.slot.rain;
            }
            if (hi >= 11 && hi <= 13 && hs2.slot && hs2.slot.condition && !middayCond) {
              middayCond = hs2.slot.condition;
            }
          }
        }
      }

      var isToday = di === 0;
      var dayLabel = isToday ? 'Today' : _esc(day.weekday || '');
      var grade2 = _tempGradeClass(high);

      // Trip range highlight (user request).
      var inTrip = tripWin.hasTrip && tripWin.inTrip(di);

      // Per-day hazard badge (user request): the unified red/yellow warning
      // icon on each day card — same WT_HAZ detection as the timeline
      // widgets. Yellow = medium, red = severe. Tooltip lists the hazards.
      try {
        var hazInfo = forecastDayHazard(day);
        var hazEl = slotEl.querySelector('[data-bind="fc-haz-' + di + '"]');
        if (hazEl && hazInfo && hazInfo.severity && hazInfo.hazards.length) {
          var hazTip = hazInfo.hazards.map(function (hz) {
            return (hz.time ? hz.time + ' · ' : '') + String(hz.text).replace(/<[^>]+>/g, '');
          }).join(' · ');
          if (hazEl.classList && hazEl.classList.add) {
            hazEl.classList.add(hazInfo.severity);
          } else {
            hazEl.className = (hazEl.className || '') + ' fc-day-haz ' + hazInfo.severity;
          }
          hazEl.setAttribute('title', hazTip);
          hazEl.setAttribute('aria-label', hazTip);
          hazEl.textContent = '⚠';
          hazEl.hidden = false;
        }
      } catch (_) { /* hazard badge is progressive enhancement */ }

      setText('fc-name-' + di, dayLabel);
      setHtml('fc-emoji-' + di, _conditionIcon(middayCond || (day.start && day.start.condition) || '', 24));
      setText('fc-high-' + di, high != null ? Math.round(high) + '°' : '--');
      setAttr('fc-high-' + di, 'class', 'fc-day-high fc-grade-' + grade2);
      setText('fc-low-' + di, low != null ? Math.round(low) + '°' : '--');
      setText('fc-rain-' + di, maxRain > 0 ? Math.round(maxRain) + '% rain' : '');
      // Color-grade the rain read with the day's hazard severity (user
      // request): red for severe, yellow for medium — the rain element is
      // the one affected by the warning.
      try {
        if (hazInfo && hazInfo.severity && maxRain > 0) {
          setAttr('fc-rain-' + di, 'class', 'fc-day-rain fc-rain-' + hazInfo.severity);
        }
      } catch (_) {}
      // Apply the green trip tint + a small chip on in-range day cards.
      var dayCardEl = slotEl.querySelector('[data-bind="fc-day-' + di + '"]');
      if (dayCardEl) {
        if (inTrip) {
          if (dayCardEl.classList && dayCardEl.classList.add) dayCardEl.classList.add('fc-day-trip');
          else dayCardEl.className = (dayCardEl.className || '') + ' fc-day-trip';
        }
        var chipEl = slotEl.querySelector('[data-bind="fc-trip-' + di + '"]');
        if (chipEl) {
          if (inTrip) {
            chipEl.hidden = false;
            chipEl.textContent = _t('widget.forecast.tripChip', 'Trip');
          } else {
            chipEl.hidden = true;
            chipEl.textContent = '';
          }
        }
      }
    }

    // Trip day-range note (user request).
    var noteEl = slotEl.querySelector('[data-bind="fc-trip-note"]');
    if (noteEl) {
      if (tripWin.hasTrip) {
        if (tripWin.overlapping) {
          noteEl.hidden = false;
          if (noteEl.classList) noteEl.classList.remove('fc-trip-note--outside');
          var textEl = slotEl.querySelector('[data-bind="fc-trip-note-text"]');
          if (textEl) {
            var singleDay = (tripWin.startDateLabel === tripWin.endDateLabel);
            textEl.textContent = singleDay
              ? _t('widget.forecast.tripNote.single', 'Trip day: {start}').split('{start}').join(tripWin.startDateLabel)
              : _t('widget.forecast.tripNote.range', 'Trip: {start} – {end}').split('{start}').join(tripWin.startDateLabel).split('{end}').join(tripWin.endDateLabel);
          }
        } else if (tripWin.startIsOutside) {
          noteEl.hidden = false;
          if (noteEl.classList) noteEl.classList.add('fc-trip-note--outside');
          var textEl2 = slotEl.querySelector('[data-bind="fc-trip-note-text"]');
          if (textEl2) {
            textEl2.textContent = _t('widget.forecast.tripNote.outside', 'Your trip starts {start} — beyond this {days}-day forecast. Re-check closer to departure.')
              .split('{start}').join(tripWin.startDateLabel)
              .split('{days}').join(String(days.length || 5));
          }
        } else {
          noteEl.hidden = true;
        }
      } else {
        noteEl.hidden = true;
      }
    }
  }

  // ── Demo forecast ─────────────────────────────────────────────
  // This is intentionally deterministic and clearly labeled. It is a
  // presentation fallback only: no demo value is persisted, sent to the
  // server, or mixed into a live weather response.
  var DEMO_DAYS = [
    { high: 22, low: 14, rain: 18, condition: 'Partly cloudy' },
    { high: 24, low: 15, rain: 12, condition: 'Clear' },
    { high: 20, low: 13, rain: 42, condition: 'Light rain' },
    { high: 19, low: 11, rain: 28, condition: 'Cloudy' },
    { high: 23, low: 12, rain: 9, condition: 'Sunny' }
  ];

  function _buildDemoWeather() {
    try {
      var ws = (typeof window !== 'undefined' && (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null)));
      if (ws && typeof ws.getWeatherData === 'function') {
        var origin = (window.localStorage && window.localStorage.getItem('td_shell_designer_draft'))
          ? JSON.parse(window.localStorage.getItem('td_shell_designer_draft')).origin : null;
        if (!origin && typeof window.globalLocationStore !== 'undefined' && window.globalLocationStore.getHomeLocationFlat) {
          var home = window.globalLocationStore.getHomeLocationFlat();
          if (home && home.name) origin = home.name;
        }
        var locKey = origin || 'Mock City';
        var scenario = 'clear';
        try {
          if (typeof window !== 'undefined' && window.WeatherDemoState &&
              typeof window.WeatherDemoState.getDemoScenario === 'function') {
            scenario = window.WeatherDemoState.getDemoScenario(locKey);
          }
        } catch (_) {}
        var w = null;
        try {
          w = ws.getWeatherData(locKey, true, 'mock', 'day', 0, 'gt18', scenario);
        } catch (_) {}
        if (w && Array.isArray(w.days) && w.days.length > 0) {
          var mappedDays = w.days.map(function (d) {
            return {
              weekday: d.weekday,
              dateLabel: d.dateLabel,
              actualHigh: d.peak && typeof d.peak.temp === 'number' ? d.peak.temp : d.actualHigh,
              actualLow: d.cold && typeof d.cold.temp === 'number' ? d.cold.temp : d.actualLow,
              hourly: d.hourly,
              start: d.start || (d.peak ? { condition: d.peak.condition } : null),
              peak: d.peak,
              cold: d.cold,
              // Keep sunrise/sunset so full-surface metric cells (Forecast
              // Detail) and any astro consumers render them in demo mode
              // too — the mock provider always supplies them.
              sunrise: d.sunrise || null,
              sunset: d.sunset || null,
              sunriseRaw: d.sunriseRaw || null,
              sunsetRaw: d.sunsetRaw || null
            };
          });
          return { current: w.current, days: mappedDays, demo: true };
        }
      }
    } catch (_) {}

    var demoWeekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var today = new Date();
    var days = DEMO_DAYS.map(function (spec, dayIndex) {
      var hourly = [];
      for (var hour = 0; hour < 14; hour++) {
        var progress = hour / 13;
        var temp = spec.low + (spec.high - spec.low) * Math.sin(Math.PI * progress);
        hourly.push({
          time: String(hour).padStart(2, '0') + ':00',
          slot: {
            temp: Math.round(temp),
            rain: hour >= 7 && hour <= 10 ? spec.rain : Math.max(0, spec.rain - 12),
            condition: spec.condition
          }
        });
      }
      // Deterministic 06:00 / 20:00 sun times (mirrors the mock provider's
      // manual-mode constants) so Forecast Detail's Sunrise/Sunset metric
      // cells never render '--' in the pure-fallback demo path.
      return {
        weekday: demoWeekdays[(today.getDay() + dayIndex) % 7],
        actualHigh: spec.high,
        actualLow: spec.low,
        hourly: hourly,
        start: { condition: spec.condition },
        sunrise: '06:00',
        sunset: '20:00'
      };
    });
    return { current: { temp: 19, condition: 'Partly cloudy' }, days: days, demo: true };
  }

  function _hasValidLocation(location) {
    return !!(location && typeof location.lat === 'number' &&
      (typeof location.lon === 'number' || typeof location.lng === 'number'));
  }

  function _getDemoReason() {
    // Delegate isDemo detection to WeatherDemoState (single source of truth).
    try {
      if (typeof window !== 'undefined' && window.WeatherDemoState &&
          typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
          window.WeatherDemoState.isWeatherDemo()) {
        return 'api-key';
      }
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var status = window.PluginKeyAvailability.computeStatus('weather');
        if (status && status.available === false) return 'api-key';
      }
    } catch (_) {}
    return 'unavailable';
  }

  function _setMeta(slotEl, text, className) {
    var meta = slotEl && slotEl.querySelector ? slotEl.querySelector('[data-bind="fc-meta"]') : null;
    if (!meta) return;
    meta.textContent = text;
    if (meta.classList) {
      meta.classList.remove('fc-meta-live', 'fc-meta-demo', 'fc-meta-warning', 'warning');
      if (className) meta.classList.add(className);
    }
  }

  function _clearDemoInteraction(slotEl) {
    if (slotEl && slotEl.__forecastDemoClick && typeof slotEl.removeEventListener === 'function') {
      try { slotEl.removeEventListener('click', slotEl.__forecastDemoClick); } catch (_) {}
    }
    if (slotEl && slotEl.__forecastBadgeHandlers) {
      var bh = slotEl.__forecastBadgeHandlers;
      if (bh.el && typeof bh.el.removeEventListener === 'function') {
        try { bh.el.removeEventListener('click', bh.click); } catch (_) {}
        try { bh.el.removeEventListener('keydown', bh.keydown); } catch (_) {}
      }
      try { delete slotEl.__forecastBadgeHandlers; } catch (_) { slotEl.__forecastBadgeHandlers = null; }
    }
    if (slotEl) {
      try { delete slotEl.__forecastDemoClick; } catch (_) { slotEl.__forecastDemoClick = null; }
      try { slotEl.removeAttribute('data-forecast-demo'); } catch (_) {}
    }
  }

  function _openForecastSetup(reason, opts) {
    opts = opts || {};
    if (typeof window === 'undefined') return;
    var isLocation = reason === 'location';
    // Toasts only for the non-API-key states — the API-key demo state opens
    // the friendly demo dialog, which explains itself (no toast needed).
    // `silent: true` skips the toast when the shared demo dialog already
    // explained the state (the dialog's action deep-links straight here).
    if (!opts.silent && (isLocation || reason === 'unavailable')) {
      var message = isLocation
        ? _t('widget.forecast.demo.toast.location', 'This is demo forecast data. Set a home location to see your local forecast.')
        : _t('widget.forecast.demo.toast.unavailable', 'Live forecast data is unavailable right now. Showing sample data instead.');
      if (typeof window.globalShowToast === 'function') {
        try { window.globalShowToast(message, 'warning'); } catch (_) {}
      }
    }
    try {
      if (isLocation) {
        if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('set-location');
        } else if (typeof window.globalHandleLocationBadgeClick === 'function') {
          window.globalHandleLocationBadgeClick();
        }
        return;
      }
      if (reason === 'unavailable') return;
      // API-key demo state → shared demo dialog (visual explainer). Its
      // "Add API key" deep-links to the OpenWeather config right panel.
      if (typeof window !== 'undefined' && window.DemoDataDialog && typeof window.DemoDataDialog.open === 'function') {
        window.DemoDataDialog.open({
          providerKey: 'openweather',
          icon: '🌤️',
          titleKey: 'widget.forecast.demo.dialog.title',
          titleFallback: 'Demo forecast',
          bodyKey: 'widget.forecast.demo.dialog.body',
          bodyFallback: 'This forecast is a preview, not live data, because an OpenWeather API key isn\u2019t connected yet. Add your free key to see real conditions at your destination.',
          actionKey: 'widget.forecast.demo.action.apiKey',
          actionFallback: 'Add API key',
          dismissKey: 'widget.demoData.dialog.dismiss',
          dismissFallback: 'Got it'
        });
        return;
      }
      if (typeof window !== 'undefined' && window.DemoDataDialog &&
          typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
        window.DemoDataDialog.openApiKeyConfig('openweather');
      } else if (typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
    } catch (_) {}
  }

  /**
   * Shared demo dialog for the "Demo data" badge — canonical pattern (the
   * same explainer + action deep-link as Insights/Score/Pitch). The badge
   * is the entry point for EVERY demo reason:
   *   - missing location  → "Set location" opens the Set Location panel
   *   - missing API key   → "Add API key" deep-links to the OpenWeather
   *                          config (DemoDataDialog default)
   *   - live data down    → "Try again" re-mounts with a forced refresh
   * Falls back to the legacy direct action (_openForecastSetup) when the
   * shared dialog runtime is unavailable.
   */
  function _openDemoDialog(reason, slotEl) {
    if (typeof window === 'undefined') return;
    var canDialog = typeof window !== 'undefined' && window.DemoDataDialog &&
      typeof window.DemoDataDialog.open === 'function';
    if (reason === 'api-key') {
      if (canDialog) {
        window.DemoDataDialog.open({
          providerKey: 'openweather',
          icon: '🌤️',
          titleKey: 'widget.forecast.demo.dialog.title',
          titleFallback: 'Demo forecast',
          bodyKey: 'widget.forecast.demo.dialog.body',
          bodyFallback: 'This forecast is a preview, not live data, because an OpenWeather API key isn\u2019t connected yet. Add your free key to see real conditions at your destination.',
          actionKey: 'widget.forecast.demo.action.apiKey',
          actionFallback: 'Add API key',
          dismissKey: 'widget.demoData.dialog.dismiss',
          dismissFallback: 'Got it'
        });
        return;
      }
      if (typeof window !== 'undefined' && window.DemoDataDialog &&
          typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
        window.DemoDataDialog.openApiKeyConfig('openweather');
      } else if (typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('apikeys');
      } else if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('preferences', { section: 'sec-apikeys' });
      }
      return;
    }
    if (reason === 'location') {
      if (canDialog) {
        window.DemoDataDialog.open({
          icon: '📍',
          titleKey: 'widget.forecast.demo.dialog.location.title',
          titleFallback: 'Demo forecast — set your home base',
          bodyKey: 'widget.forecast.demo.dialog.location.body',
          bodyFallback: 'This forecast is a preview, not live data for your area, because no home location is set yet. Set your home base to unlock your local forecast.',
          actionKey: 'widget.forecast.demo.action.location',
          actionFallback: 'Set location',
          dismissKey: 'widget.demoData.dialog.dismiss',
          dismissFallback: 'Got it',
          customAction: function () { _openForecastSetup('location', { silent: true }); }
        });
        return;
      }
      _openForecastSetup('location');
      return;
    }
    // 'unavailable'
    if (canDialog) {
      window.DemoDataDialog.open({
        icon: '📡',
        titleKey: 'widget.forecast.demo.dialog.unavailable.title',
        titleFallback: 'Live data unavailable',
        bodyKey: 'widget.forecast.demo.dialog.unavailable.body',
        bodyFallback: 'Live forecast data is unavailable right now, so we are showing sample conditions instead. Try again in a moment.',
        actionKey: 'widget.forecast.demo.action.unavailable',
        actionFallback: 'Try again',
        dismissKey: 'widget.demoData.dialog.dismiss',
        dismissFallback: 'Got it',
        customAction: function () {
          if (slotEl) mountForecastWidget(slotEl, { homeLocation: getHomeLocation(), forceRefresh: true });
        }
      });
      return;
    }
    _openForecastSetup('unavailable');
  }

  /** Accessible label for the demo badge, per reason. */
  function _demoBadgeAria(reason) {
    if (reason === 'location') return _t('widget.forecast.demo.badgeAria.location', 'Demo data — set location');
    if (reason === 'api-key') return _t('widget.forecast.demo.badgeAria.apiKey', 'Demo data — add API key');
    return _t('widget.forecast.demo.badgeAria.unavailable', 'Demo data — live data unavailable');
  }

  /**
   * Make the "Demo data" badge a button for EVERY demo reason: role=button
   * + keyboard support, opening the shared demo dialog. Handlers are tracked
   * on the slot so a demo → live transition removes them cleanly.
   */
  function _wireDemoBadge(slotEl, reason) {
    var metaEl = slotEl && slotEl.querySelector ? slotEl.querySelector('[data-bind="fc-meta"]') : null;
    if (!metaEl || typeof metaEl.addEventListener !== 'function') return;
    if (metaEl.style) metaEl.style.cursor = 'pointer';
    if (metaEl.setAttribute) {
      metaEl.setAttribute('role', 'button');
      metaEl.setAttribute('tabindex', '0');
      metaEl.setAttribute('aria-label', _demoBadgeAria(reason));
    }
    function openDemo(ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      _openDemoDialog(reason, slotEl);
    }
    function onBadgeKey(ev) {
      if (ev && (ev.key === 'Enter' || ev.key === ' ')) {
        if (ev.preventDefault) ev.preventDefault();
        openDemo(ev);
      }
    }
    metaEl.addEventListener('click', openDemo);
    metaEl.addEventListener('keydown', onBadgeKey);
    try { slotEl.__forecastBadgeHandlers = { el: metaEl, click: openDemo, keydown: onBadgeKey }; } catch (_) {}
  }

  // Card tap → the FULL Forecast panel in the right inspector (same
  // target as the live widget). The demo dialog is badge-only now: a
  // card tap must never open it. `globalOpenWidgetFullPanel('Forecast')`
  // resolves to the ForecastFull registry variant; the fallback mounts
  // the full widget directly as a right-panel adapter.
  function _openForecastFullPanel() {
    if (typeof window === 'undefined') return;
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { window.globalOpenWidgetFullPanel('Forecast'); return; } catch (_) { /* fall through */ }
    }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function' &&
          typeof window.mountForecastFull === 'function') {
        var fullName = 'ForecastFull';
        if (typeof window.globalRightInspector.getPanel !== 'function' ||
            !window.globalRightInspector.getPanel(fullName)) {
          window.globalRightInspector.registerPanel(fullName, {
            mount: function (slotEl2, props) { window.mountForecastFull(slotEl2, props || {}); },
            unmount: function (slotEl2) { if (typeof window.unmountForecastFull === 'function') window.unmountForecastFull(slotEl2); }
          });
        }
        window.globalRightInspector.mountPanel(fullName);
      }
    } catch (_) { /* best-effort */ }
  }

  function _wireDemoInteraction(slotEl, reason) {
    _clearDemoInteraction(slotEl);
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    var handler = function (event) {
      var target = event && event.target;
      // Interactive chrome (buttons, the demo badge [role=button], WAM
      // menu) owns its own taps — only card-background taps reach the
      // full panel here (the demo dialog is badge-only).
      var interactive = target && target.closest ? target.closest('button, input, a, select, textarea, .wam-trigger, [role="button"]') : null;
      if (interactive) return;
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      // Card tap → full version in the right panel (demo dialog is badge-only).
      _openForecastFullPanel();
    };
    slotEl.__forecastDemoClick = handler;
    slotEl.setAttribute('data-forecast-demo', reason);
    slotEl.addEventListener('click', handler);
  }

  function _renderDemo(slotEl, reason) {
    if (!slotEl) return;
    _clearDemoInteraction(slotEl);
    slotEl.innerHTML = POPULATED_TEMPLATE;
    _wireTrendToggle(slotEl);
    var root = slotEl.querySelector ? slotEl.querySelector('.widget') : null;
    if (root && root.classList) root.classList.add('fc-demo-widget');
    // Gold "Demo data" badge (shared .w-meta.warning modifier — matches the
    // Insights/Score demo pattern; the old fc-meta-demo class was never
    // defined, so the badge fell back to the default cyan accent).
    _setMeta(slotEl, _t('widget.forecast.demo.badge', 'Demo data'), 'warning');
    _renderData(slotEl, _buildDemoWeather());
    _wireDemoInteraction(slotEl, reason);
    // The gold "Demo data" badge is the entry point for EVERY demo reason
    // (role=button + keyboard), opening the shared demo dialog — canonical
    // pattern. The slot-level demo handler skips [role="button"] targets,
    // so the badge's own listener is the single path that opens the dialog.
    _wireDemoBadge(slotEl, reason);
  }

  function _renderLive(slotEl, weather) {
    _clearDemoInteraction(slotEl);
    var root = slotEl.querySelector ? slotEl.querySelector('.widget') : null;
    if (root && root.classList) root.classList.remove('fc-demo-widget');
    _setMeta(slotEl, _t('widget.forecast.status.live', 'Live data'), 'fc-meta-live');
    // Reset any demo-state chrome left on the badge / notice (a demo → live
    // transition reuses the same mounted DOM).
    var meta = slotEl.querySelector ? slotEl.querySelector('[data-bind="fc-meta"]') : null;
    if (meta) {
      if (meta.style) meta.style.cursor = '';
      if (meta.removeAttribute) {
        meta.removeAttribute('role');
        meta.removeAttribute('tabindex');
        meta.removeAttribute('aria-label');
      }
    }
    _renderData(slotEl, weather);
  }

  // ── Trend chart visibility toggle (persisted) ────────────────────
  // `td_fc_trend_visible` — owned by ForecastWidget. Shape: '1' (show,
  // the default when the key is absent) or '0' (hide). No migration
  // needed: missing key = visible. Persisted so the choice survives
  // dashboard re-arranges and reloads.
  var FC_TREND_KEY = 'td_fc_trend_visible';
  function _fcTrendVisible() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return true;
      var raw = window.localStorage.getItem(FC_TREND_KEY);
      return raw === null ? true : raw !== '0';
    } catch (_) { return true; }
  }
  function _applyTrendVisibility(slotEl) {
    try {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return;
      var vis = _fcTrendVisible();
      var btn = slotEl.querySelector('.fc-trend-toggle');
      var chart = slotEl.querySelector('#fc-trend-chart');
      if (btn) btn.setAttribute('aria-checked', vis ? 'true' : 'false');
      if (chart) chart.hidden = !vis;
    } catch (_) { /* non-DOM slot (test mock) — skip */ }
  }
  function _wireTrendToggle(slotEl) {
    try {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return;
      _applyTrendVisibility(slotEl);
      var btn = slotEl.querySelector('.fc-trend-toggle');
      if (btn && typeof btn.addEventListener === 'function') {
        btn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var next = !_fcTrendVisible();
          try {
            if (typeof window !== 'undefined' && window.localStorage) {
              window.localStorage.setItem(FC_TREND_KEY, next ? '1' : '0');
            }
          } catch (_) { /* storage unavailable — state still applies in-memory */ }
          _applyTrendVisibility(slotEl);
        });
      }
    } catch (_) { /* best-effort */ }
  }

  // ─── Mount ───────────────────────────────────────────────────
  function mountForecastWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    var homeLocation = props.homeLocation || getHomeLocation();
    var forceRefresh = !!props.forceRefresh;

    // Missing location is a setup gap, not an empty product state. Show the
    // same useful demo forecast as the missing-key path and explain the next
    // step on tap.
    if (!_hasValidLocation(homeLocation)) {
      _renderDemo(slotEl, 'location');
      return;
    }

    // Render the UI structure first with placeholders.
    _clearDemoInteraction(slotEl);
    slotEl.innerHTML = POPULATED_TEMPLATE;
    _wireTrendToggle(slotEl);

    // A caller-provided response is authoritative: it may be a cached or
    // provider-selected result, so do not replace it by inspecting browser
    // key state. Normal dashboard mounts take the status-gated path below.
    if (props.weather) {
      if (props.weather.demo === true) {
        _renderDemo(slotEl, 'unavailable');
      } else {
        _renderLive(slotEl, props.weather);
      }
      return;
    }

    // A configured key is intentionally determined through the centralized
    // status seam. No raw key is read by this widget.
    var demoReason = _getDemoReason();
    if (demoReason === 'api-key') {
      _renderDemo(slotEl, demoReason);
      return;
    }

    // Fetch forecast data via the server-side RPC. If the provider is
    // unavailable or a key was removed between status check and request,
    // replace the loading shell with the clearly labeled demo state.
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getWeatherForecast',
          _weatherLocInfo(homeLocation),
          _weatherMode(), false,
          { forceRefresh: forceRefresh }
        ).then(function (data) {
          if (data && data.days && data.days.length > 0) {
            _renderLive(slotEl, data);
          } else {
            _renderDemo(slotEl, _getDemoReason());
          }
        }).catch(function () {
          _renderDemo(slotEl, _getDemoReason());
        });
      } else {
        _renderDemo(slotEl, 'unavailable');
      }
    } catch (_) {
      _renderDemo(slotEl, _getDemoReason());
    }
  }

  function unmountForecastWidget(slotEl) {
    if (slotEl) {
      _clearDemoInteraction(slotEl);
      if (typeof window !== 'undefined' && window.PluginEventBus &&
          typeof window.PluginEventBus.off === 'function') {
        try { window.PluginEventBus.off('weather', 'data:updated', _handleWeatherUpdate); } catch (_) {}
      }
      slotEl.innerHTML = '';
    }
  }

  // Plugin event handler — re-render when weather data arrives
  function _handleWeatherUpdate(evt) {
    if (!evt || !evt.data) return;
    try {
      var homeLoc = getHomeLocation();
      if (homeLoc && typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getWeatherForecast',
          _weatherLocInfo(homeLoc),
          _weatherMode(), false
        ).then(function (weather) {
          if (weather && weather.days && weather.days.length > 0) {
            var slots = document.querySelectorAll('[data-widget="Forecast"]');
            for (var si = 0; si < slots.length; si++) {
              _renderLive(slots[si], weather);
            }
          }
        }).catch(function () {});
      }
    } catch (_) {}
  }

  function refreshForecastWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data) {
      if (data.weather) props.weather = data.weather;
      if (data.homeLocation) props.homeLocation = data.homeLocation;
    }
    props.forceRefresh = true;
    mountForecastWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountForecastWidget = mountForecastWidget;
    window.unmountForecastWidget = unmountForecastWidget;
    window.refreshForecastWidget = refreshForecastWidget;
    // Expose the trend chart builder for the full variant + preview reuse
    window.forecastTrendSvg = _buildTrendSvg;
    window.forecastConditionEmoji = _conditionEmoji;
    window.forecastShortCondition = _shortCondition;
    window.forecastTempGrade = _tempGradeClass;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Forecast', {
        mount: mountForecastWidget,
        unmount: unmountForecastWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { _buildTrendSvg, _conditionEmoji, _shortCondition, _tempGradeClass, _buildDemoWeather, _readTripWindow, mountForecastWidget, refreshForecastWidget, unmountForecastWidget };
