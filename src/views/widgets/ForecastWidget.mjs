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
    // USER REQUEST (2026-08): the condition icon is the SYSTEM emoji font
    // (no more custom SVG tiles), so the box sizes the glyph via font-size.
    + '.fc-hero-ico{display:flex;align-items:center;justify-content:center;width:38px;height:38px;flex-shrink:0;font-size:26px;line-height:1;filter:drop-shadow(0 0 12px rgba(6,182,212,0.35));animation:fcHeroFloat 4s ease-in-out infinite;}'
    + '.fc-hero-ico.fc-hero-ico-hover{animation:fcHeroPulse 1.2s ease-out 1}'
    + '.fc-hero-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}'
    + '.fc-hero-today{font-family:Sora,sans-serif;font-weight:800;font-size:9px;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.6px;}'
    + '.fc-hero-cond{font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);text-transform:capitalize;line-height:1.15;}'
    + '.fc-hero-sub{font-size:9.5px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.3;}'
    + '.fc-hero-right{flex-shrink:0;text-align:right;}'
    + '.fc-hero-temp{font-family:Sora,sans-serif;font-weight:850;font-size:24px;line-height:1;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;letter-spacing:-0.5px;}'
    + '.fc-hero-range{font-size:9.5px;font-weight:700;color:var(--text-secondary,#94a3b8);margin-top:3px;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fc-trend-wrap{margin:0 0 10px;position:relative;}'
    + '.fc-trend-wrap[hidden]{display:none!important}'
    // Trend chart visibility switch (header action, persisted). The base
    // .widget-action-btn is the canonical round header icon button; these
    // overrides only add the off state + neutralize the legacy _forms.css
    // button margin leak.
    + '.fc-trend-svg{display:block;width:100%;height:auto;overflow:visible;}'
    + '.fc-trend-dot{animation:fcTrendGlow 2.4s ease-in-out infinite}'
    + '.fc-trend-dot.fc-trend-dot-hover{animation:fcTrendPop 0.35s cubic-bezier(0.34,1.56,0.64,1) 1;filter:drop-shadow(0 0 6px rgba(251,191,36,0.7))}'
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
    + '.wt-haz-chip{display:none;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.4px;text-transform:uppercase;cursor:default;border:1px solid transparent;background:transparent;width:auto;margin:0 0 0 auto;box-sizing:border-box;flex-shrink:0;}'
    + '.wt-haz-chip.show{display:inline-flex;}'
    + '.wt-haz-chip.yellow{color:var(--warning,#f59e0b);background:var(--warning-soft,rgba(245,158,11,0.12));border-color:var(--warning-border,rgba(245,158,11,0.35));}'
    + '.wt-haz-chip.red{color:var(--critical,#ef4444);background:var(--critical-soft,rgba(239,68,68,0.12));border-color:var(--critical-border,rgba(239,68,68,0.35));box-shadow:0 0 12px rgba(239,68,68,0.25);}'
    + '.wt-haz-chip.show + .w-meta{margin-left:0;}'
    + '.fc-day-card:hover{background:rgba(6,182,212,0.07);border-color:rgba(6,182,212,0.25);transform:translateY(-2px)}'
    + '.fc-day-today{background:rgba(6,182,212,0.10);border-color:rgba(6,182,212,0.28)}'
    + '.fc-day-name{font-family:Sora,sans-serif;font-weight:800;font-size:9px;color:var(--text-primary,#f8fafc);text-transform:uppercase;letter-spacing:0.4px;line-height:1;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on}'
    + '.fc-day-emoji{display:flex;align-items:center;justify-content:center;width:24px;height:24px;margin:2px 0;font-size:16px;line-height:1;animation:fcDayBreathe 3s ease-in-out infinite;transition:transform 0.25s cubic-bezier(0.34,1.56,0.64,1),filter 0.25s ease;}'
    + '.fc-day-emoji.fc-day-emoji-hover{animation:fcDayBounce 0.45s ease-out 1;filter:drop-shadow(0 0 8px rgba(6,182,212,0.5))}'
    + '.fc-day-high{font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.2}'
    + '.fc-day-low{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.2}'
    + '.fc-day-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;line-height:1}'
    // User request: the card shows WHERE the forecast is for + when it was
    // last refreshed (location · updated at), right under the day cards.
    + '.fc-meta-line{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding-top:7px;border-top:1px dashed rgba(255,255,255,0.07);font-size:9px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.3;}'
    + '.fc-meta-line b{color:var(--text-secondary,#94a3b8);font-weight:700;}'
    + '.fc-stale-note{display:inline-flex;align-items:center;gap:4px;color:var(--palette-warning,#f59e0b);font-weight:700;}'
    + '.fc-stale-note[hidden]{display:none!important;}'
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
    + '.fc-grade-freezing{color:#7dd3fc}.fc-grade-cold{color:#60a5fa}.fc-grade-mild{color:#2dd4bf}.fc-grade-warm{color:#fbbf24}.fc-grade-hot{color:#f87171}.fc-grade-warn{color:#fbbf24}.fc-grade-severe{color:#f87171}'
    + '@keyframes fcHeroFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}'
    + '@keyframes fcHeroPulse{0%{transform:scale(1);filter:drop-shadow(0 0 12px rgba(6,182,212,0.35))}50%{transform:scale(1.18);filter:drop-shadow(0 0 22px rgba(6,182,212,0.6))}100%{transform:scale(1);filter:drop-shadow(0 0 12px rgba(6,182,212,0.35))}}'
    + '@keyframes fcDayBreathe{0%,100%{transform:scale(1);filter:drop-shadow(0 0 4px rgba(6,182,212,0.2))}50%{transform:scale(1.04);filter:drop-shadow(0 0 7px rgba(6,182,212,0.35))}}'
    + '@keyframes fcDayBounce{0%{transform:scale(1)}30%{transform:scale(1.22)}60%{transform:scale(0.96)}100%{transform:scale(1)}}'
    + '@keyframes fcTrendGlow{0%,100%{filter:drop-shadow(0 0 2px rgba(251,191,36,0.3))}50%{filter:drop-shadow(0 0 6px rgba(251,191,36,0.6))}}'
    + '@keyframes fcTrendPop{0%{transform:scale(1)}50%{transform:scale(1.25)}100%{transform:scale(1)}}'
    + '.fc-hero-ico:hover{animation:fcHeroPulse 0.8s cubic-bezier(0.34,1.56,0.64,1) 1}'
    + '.fc-day-emoji:hover{animation:fcDayBounce 0.5s cubic-bezier(0.34,1.56,0.64,1) 1}'
    + '.fc-trend-dot:hover{animation:fcTrendPop 0.3s cubic-bezier(0.34,1.56,0.64,1) 1}'
    + '.fc-day-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;line-height:1;transition:color 0.2s ease,transform 0.2s ease}'
    + '.fc-day-card:hover .fc-day-rain{transform:translateX(-2px)}'
    + '.fc-mini-preview{display:none;gap:10px;align-items:center}'
    + '.fc-mp-emoji{display:flex;align-items:center;justify-content:center;width:22px;height:22px;font-size:15px;line-height:1;}'
    + '.fc-mp-txt{font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-secondary,#94a3b8)}'
    + '.fc-mp-high{font-family:Sora,sans-serif;font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc)}'
    + '.fc-mp-low{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:700}'
    + '[data-widget-state="mini"] .fc-card-strip{display:none!important}'
    + '[data-widget-state="mini"] .fc-hero{display:none!important}'
    + '[data-widget-state="mini"] .fc-trend-wrap{display:none!important}'
    + '[data-widget-state="mini"] .fc-meta-line{display:none!important}'
    + '[data-widget-state="mini"] .fc-mini-preview{display:flex!important}'
    + '[data-widget-state="mini"] .fc-today-view{display:none!important}'
    + '[data-widget-state="mini"] .fc-5day-view{display:none!important}'
    + '.fc-empty-body{padding:4px 0;text-align:center}'
    + '.fc-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    + '.fc-demo-widget{border-color:color-mix(in srgb,var(--warning,#f59e0b) 18%,transparent)}'
    + '.fc-mode-switcher{display:inline-flex;align-items:center;padding:2px;background:rgba(255,255,255,0.05);border:1px solid rgba(148,163,184,0.18);border-radius:999px;gap:2px;margin-right:4px;}'
    // margin:0;width:auto;box-sizing:border-box — neutralize the legacy
    // unscoped _forms.css `button { width:100%; padding:20px; margin-top:25px }`
    // leak (AGENTS.md §5.2) that pushed the 5-Day button down out of the
    // switcher row and stretched the pills (user request: "pushed downwards").
    + '.fc-mode-btn{margin:0;width:auto;box-sizing:border-box;padding:2px 7px;border:none;border-radius:999px;background:transparent;color:var(--text-secondary,#94a3b8);font-family:Sora,sans-serif;font-weight:800;font-size:9px;letter-spacing:0.02em;cursor:pointer;transition:all 0.18s ease;display:inline-flex;align-items:center;gap:3px;line-height:1.2;}'
    + '.fc-mode-btn:hover{color:var(--text-primary,#f8fafc);}'
    + '.fc-mode-btn[aria-pressed="true"]{background:var(--accent,#06b6d4);color:#04242d;font-weight:850;box-shadow:0 2px 6px rgba(6,182,212,0.35);}'
    + '.fc-today-view{display:none;flex-direction:column;gap:7px;}'
    + '.fc-today-view.active{display:flex;}'
    + '.fc-5day-view{display:none;flex-direction:column;gap:0;}'
    + '.fc-5day-view.active{display:flex;}'
    + '.fc-today-hazard{display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:var(--radius-sm,8px);background:var(--warning-soft,rgba(245,158,11,0.12));border:1px solid var(--warning-border,rgba(245,158,11,0.35));font-size:9.5px;font-weight:700;color:var(--warning,#f59e0b);margin-bottom:6px;}'
    // The banner tints with the SAME severity palette as the hero ⚠ badge
    // (.fc-hero-warn): yellow = caution, red = severe (user request — the
    // banner must match the hero badge color).
    + '.fc-today-hazard.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.16);border:1px solid rgba(245,158,11,0.4);}'
    + '.fc-today-hazard.red{color:#ff6b6b;background:rgba(239,68,68,0.18);border:1px solid rgba(239,68,68,0.5);box-shadow:0 0 8px rgba(239,68,68,0.35);}'
    + '.fc-today-hazard[hidden]{display:none!important;}'
    + '.fc-today-hazard span{flex:1;color:var(--text-primary,#f8fafc);font-weight:600;}'
    + '.fc-today-telemetry{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:8px;}'
    + '.fc-today-tel-card{padding:6px 4px 5px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));display:flex;flex-direction:column;gap:2px;text-align:center;}'
    + '.fc-today-tel-card .tel-lbl{font-family:var(--font-mono,monospace);font-weight:700;font-size:8px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.3px;}'
    + '.fc-today-tel-card .tel-val{font-family:Sora,sans-serif;font-weight:850;font-size:11.5px;color:var(--text-primary,#f8fafc);font-feature-settings:\'tnum\' on;}'
    // Severity grading for the Today telemetry values: the compound selector
    // outranks the base .fc-today-tel-card .tel-val color (same pattern as
    // the day-card fc-grade-* classes, which are defined later in the sheet).
    + '.fc-today-tel-card .tel-val.fc-grade-freezing{color:#7dd3fc}.fc-today-tel-card .tel-val.fc-grade-cold{color:#60a5fa}.fc-today-tel-card .tel-val.fc-grade-mild{color:#2dd4bf}.fc-today-tel-card .tel-val.fc-grade-warm{color:#fbbf24}.fc-today-tel-card .tel-val.fc-grade-hot{color:#f87171}.fc-today-tel-card .tel-val.fc-grade-warn{color:#fbbf24}.fc-today-tel-card .tel-val.fc-grade-severe{color:#f87171}'
    + '.fc-today-hourly{display:flex;flex-direction:column;gap:5px;margin-bottom:4px;}'
    + '.fc-hourly-title{display:flex;align-items:center;justify-content:space-between;font-family:var(--font-mono,monospace);font-weight:800;font-size:9px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;padding:0 2px;}'
    + '.fc-hourly-wrap{position:relative;display:flex;align-items:center;min-width:0;}'
    + '.fc-hourly-scroll{display:flex;gap:5px;overflow-x:auto;padding:2px 1px 6px;scrollbar-width:none;-ms-overflow-style:none;scroll-behavior:smooth;width:100%;}'
    + '.fc-hourly-scroll::-webkit-scrollbar{display:none;}'
    + '.fc-scroll-cue{position:absolute;right:0;top:2px;bottom:6px;width:28px;display:flex;align-items:center;justify-content:flex-end;padding-right:5px;background:linear-gradient(90deg,rgba(14,21,36,0) 0%,rgba(14,21,36,0.88) 45%,#0e1524 100%);border:none;color:var(--accent,#06b6d4);font-size:20px;font-family:Sora,sans-serif;font-weight:800;line-height:1;cursor:pointer;z-index:2;border-radius:0 var(--radius-sm,8px) var(--radius-sm,8px) 0;transition:all 0.2s ease;filter:drop-shadow(-2px 0 6px rgba(0,0,0,0.4));}'
    + '.fc-scroll-cue:hover{color:var(--text-primary,#f8fafc);padding-right:3px;background:linear-gradient(90deg,rgba(14,21,36,0) 0%,rgba(14,21,36,0.98) 35%,#0e1524 100%);}'
    + '.fc-scroll-cue.hidden{opacity:0;pointer-events:none;transform:translateX(4px);}'
    + '.fc-hour-chip{flex:0 0 66px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 4px 5px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.03);border:1px solid rgba(148,163,184,0.15);text-align:center;cursor:pointer;transition:all 0.15s ease;}'
    + '.fc-hour-chip:hover{border-color:rgba(6,182,212,0.35);background:rgba(6,182,212,0.08);transform:translateY(-2px);}'
    + '.fc-hour-chip.now{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);}'
    + '.fc-hc-time{font-family:var(--font-mono,monospace);font-weight:700;font-size:8.5px;color:var(--text-secondary,#94a3b8);}'
    + '.fc-hour-chip.now .fc-hc-time{color:var(--accent,#06b6d4);font-weight:800;}'
    + '.fc-hc-ico{font-size:15px;line-height:1;margin:1px 0;}'
    + '.fc-hc-temp{font-family:Sora,sans-serif;font-weight:800;font-size:11.5px;color:var(--text-primary,#f8fafc);}'
    + '.fc-hc-rain{display:inline-flex;align-items:center;justify-content:center;gap:2px;font-family:var(--font-mono,monospace);font-weight:700;font-size:8px;color:var(--accent,#06b6d4);white-space:nowrap;}'
    + '.fc-hc-rain .ico,.fc-hc-wind .ico{font-size:8.5px;line-height:1;}'
    + '.fc-hc-wind{display:inline-flex;align-items:center;justify-content:center;gap:2px;font-family:var(--font-mono,monospace);font-weight:600;font-size:7.5px;color:var(--text-tertiary,#64748b);white-space:nowrap;}'
    + '.fc-loc-pill-wrap{position:relative;display:inline-flex;align-items:center;max-width:calc(100% - 92px);}'
    + '.fc-loc-pill{display:inline-flex;align-items:center;gap:4px;padding:3.5px 22px 3.5px 9px;border-radius:999px;background:rgba(6,182,212,0.09);border:1px solid rgba(6,182,212,0.28);color:var(--text-primary,#f8fafc);font-family:Sora,sans-serif;font-weight:800;font-size:9.5px;letter-spacing:0.02em;cursor:pointer;text-overflow:ellipsis;white-space:nowrap;overflow:hidden;transition:all 0.18s ease;width:100%;}'
    + '.fc-loc-pill:hover,.fc-loc-pill:focus-visible{background:rgba(6,182,212,0.16);border-color:var(--accent,#06b6d4);outline:none;box-shadow:0 0 12px rgba(6,182,212,0.28);}'
    + '.fc-loc-select{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%;}'
    + '.fc-loc-arrow{position:absolute;right:8px;pointer-events:none;color:var(--accent,#06b6d4);font-size:8px;line-height:1;}'
    + '.fc-updated-note{font-size:9px;color:var(--text-tertiary,#64748b);white-space:nowrap;flex-shrink:0;}'
    // ── Card padding (Forecast first pilot) ──────────────────────────
    // Only the CARD padding is tightened here; the header (.w-h) uses the
    // shared widget chrome sizing so its height matches every other widget
    // (user request: forecast header was visibly smaller than siblings).
    + '[data-widget="Forecast"] .widget{padding:12px 14px}'
    // Keep the collapsed mini state flush (overrides the compact padding).
    + '[data-widget="Forecast"] .widget[data-widget-state="mini"]{padding:10px 14px}'
    + '@media (prefers-reduced-motion:reduce){.fc-hero-ico,.fc-hero-ico:hover,.fc-day-emoji,.fc-day-emoji:hover,.fc-trend-dot,.fc-trend-dot:hover{animation:none!important}.fc-day-card{transition:none!important}.fc-hero,.fc-trend-svg,.fc-day-rain{transition:none!important}}';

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

  // USER REQUEST (2026-08): forecast icons use the SYSTEM emoji font instead
  // of the custom-drawn SVG tiles — consistent with the app's other weather
  // surfaces (globalGetWeatherEmoji) and immune to torn-artifact rebuilds.
  // Sizing is handled by the .fc-* CSS classes; condition detection is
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
    var name = _conditionSvgName(cond);
    return _WEATHER_EMOJI[name] || _WEATHER_EMOJI['partly-cloudy'];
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

  // Relative "last synced" label for the stale hint (offline-app step 5).
  // `ts` is the cached entry's store time (epoch ms) from the stale-data event.
  function _staleAgoLabel(ts) {
    try {
      var diff = Math.max(0, Date.now() - Number(ts || 0));
      var mins = Math.floor(diff / 60000);
      if (!isFinite(mins) || mins < 1) return 'just now';
      if (mins < 60) return mins + 'm ago';
      var hrs = Math.floor(mins / 60);
      if (hrs < 24) return hrs + 'h ago';
      return Math.floor(hrs / 24) + 'd ago';
    } catch (_) { return ''; }
  }

  function _tempGradeClass(t) {
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 10) return 'cold';
    if (t <= 20) return 'mild';
    if (t <= 30) return 'warm';
    return 'hot';
  }

  // Severity grading for the Today telemetry values (teal = good,
  // amber = caution, red = severe). Feels Like reuses the temp scale above.
  function _telGradeClass(metric, v) {
    if (typeof v !== 'number' || !isFinite(v)) return 'mild';
    if (metric === 'wind') return v <= 20 ? 'mild' : (v <= 35 ? 'warn' : 'severe');
    if (metric === 'humidity') return v <= 70 ? 'mild' : (v <= 85 ? 'warn' : 'severe');
    if (metric === 'clouds') return v <= 50 ? 'mild' : (v <= 75 ? 'warn' : 'severe');
    return 'mild';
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
      grid += '<text x="' + (padL - 6) + '" y="' + (gy + 3).toFixed(1) + '" fill="#64748b" font-size="8" font-weight="700" text-anchor="end" font-family="Sora,sans-serif">' + g + '°</text>';
    }

    var hiPts = [], loPts = [], dots = '', labels = '';
    for (var i2 = 0; i2 < n; i2++) {
      var xi = x(i2).toFixed(1);
      var label = (i2 === 0 ? _t('widget.forecast.today', 'Today') : (days[i2].weekday || ''));
      var dayDate = days[i2].dateLabel || label;
      var hiTitle = highs[i2] !== null ? dayDate + '\nHigh: ' + Math.round(highs[i2]) + '°' : null;
      var loTitle = lows[i2] !== null ? dayDate + '\nLow: ' + Math.round(lows[i2]) + '°' : null;
      labels += '<text x="' + xi + '" y="' + (h - 7) + '" fill="' + (i2 === 0 ? 'var(--accent,#06b6d4)' : 'var(--text-tertiary,#64748b)') + '" font-size="9" font-weight="800" text-anchor="middle" font-family="Sora,sans-serif">' + _esc(label) + '</text>';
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

  // Mock scenarios are DEMO-ONLY (user rule): the dev scenario override
  // (td_weather_mock_scenario) shapes synthetic weather for the no-key demo
  // fallback — it must NEVER override a real OpenWeather key. This fetch is
  // only reached when the demo pre-check passed (key available), so the RPC
  // always runs in 'live' mode; the demo path applies the scenario via
  // WeatherDemoState.getDemoScenario() in _buildDemoWeather instead.
  function _weatherLocInfo(homeLocation) {
    return { lat: homeLocation.lat, lon: homeLocation.lon, name: homeLocation.name || '' };
  }

  function _weatherMode() {
    return 'live';
  }

  // ── Populated template: renders UI structure, data filled later ──
  var POPULATED_TEMPLATE = (function () {
    var h = window.BaseWidget.header('🌤️', 'Forecast', null, {
      titleId: 'forecast-widget-title',
      i18nKey: 'widget.title.forecast',
      metaHtml: '<span class="wt-haz-chip" data-bind="fc-haz-chip" role="img" hidden></span><span class="w-meta" data-bind="fc-meta">' + _esc(_t('widget.forecast.status.live', 'Live data')) + '</span>',
      // Segmented mode switcher + trend toggle button (mockup: Today is the
      // active default; the user's last choice persists under td_fc_view_mode).
      actionsHtml: '<div class="fc-mode-switcher" role="group" aria-label="' + _esc(_t('widget.forecast.mode.group', 'Forecast display mode')) + '">' +
        '<button type="button" class="fc-mode-btn" data-fc-mode="today" aria-pressed="true" title="' + _esc(_t('widget.forecast.mode.today', "Today's hourly weather")) + '"><span>🕒</span> ' + _esc(_t('widget.forecast.today', 'Today')) + '</button>' +
        '<button type="button" class="fc-mode-btn" data-fc-mode="5day" aria-pressed="false" title="' + _esc(_t('widget.forecast.mode.5day', '5-Day forecast')) + '"><span>📅</span> ' + _esc(_t('widget.forecast.mode5', '5-Day')) + '</button>' +
      '</div>'
    });

    // Mini-preview: shown when widget is collapsed
    var miniPreview = '<div class="widget-mini-preview fc-mini-preview" id="fc-mini-preview">' +
      '<span class="fc-mp-emoji" aria-hidden="true" data-bind="fc-mp-emoji">' + _conditionIcon('partly-cloudy', 22) + '</span>' +
      '<span class="fc-mp-txt">' + _t('widget.forecast.today', 'Today') + '</span>' +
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

    // Today Mode View (mockup Mode 1 — active by default; per-metric labels
    // localize. The 4th telemetry cell is always REAL Cloud Cover: the
    // standard OWM endpoints never return a UV index, so the grid never
    // claims one (user rule: mock/demo must match what the server sends).
    var todayViewHtml = '<div class="fc-today-view active" id="fc-today-view">' +
      '<div class="fc-today-hazard" id="fc-today-hazard" hidden><span>⚠️ <b>' + _esc(_t('widget.forecast.today.trailCaution', 'Trail Caution:')) + '</b> <span data-bind="fc-today-haz-txt"></span></span></div>' +
      '<div class="fc-today-telemetry">' +
        '<div class="fc-today-tel-card"><span class="tel-lbl">' + _esc(_t('widget.forecast.today.feels', 'Feels Like')) + '</span><span class="tel-val" data-bind="fc-today-feel">--</span></div>' +
        '<div class="fc-today-tel-card"><span class="tel-lbl">' + _esc(_t('widget.forecast.today.windGusts', 'Wind Gusts')) + '</span><span class="tel-val" data-bind="fc-today-wind">--</span></div>' +
        '<div class="fc-today-tel-card"><span class="tel-lbl">' + _esc(_t('widget.forecast.today.humidity', 'Humidity')) + '</span><span class="tel-val" data-bind="fc-today-humidity">--</span></div>' +
        '<div class="fc-today-tel-card"><span class="tel-lbl">' + _esc(_t('widget.forecast.today.clouds', 'Cloud Cover')) + '</span><span class="tel-val" data-bind="fc-today-clouds">--</span></div>' +
      '</div>' +
      '<div class="fc-today-hourly">' +
        '<div class="fc-hourly-title"><span>' + _esc(_t('widget.forecast.today.hourlyTitle', 'Hourly Telemetry')) + '</span><span>' + _esc(_t('widget.forecast.today.localTime', 'Local Time')) + '</span></div>' +
        '<div class="fc-hourly-wrap">' +
          '<div class="fc-hourly-scroll" id="fc-hourly-scroll" data-bind="fc-hourly-scroll"></div>' +
          '<button type="button" class="fc-scroll-cue" id="fc-hourly-scroll-cue" aria-label="' + _esc(_t('widget.forecast.today.scrollRight', 'Scroll hourly forecast right')) + '" title="' + _esc(_t('widget.forecast.today.scrollMore', 'Scroll right for more hours')) + '"><span class="scroll-cue-arrow" aria-hidden="true">›</span></button>' +
        '</div>' +
      '</div>' +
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

    // 5-Day Mode View (the switcher reveals it; Today is the default mode)
    var fiveDayViewHtml = '<div class="fc-5day-view" id="fc-5day-view">' +
      trendHtml +
      '<div class="fc-card-strip" id="fc-cards-row">' + cardsHtml + '</div>' +
    '</div>';

    // Location + updated-at line with Interactive Pill
    var metaLine = '<div class="fc-meta-line" data-bind="fc-meta-line">' +
      '<div class="fc-loc-pill-wrap">' +
        '<span class="fc-loc-pill">' +
          '<span>📍</span> <b data-bind="fc-meta-loc">--</b>' +
        '</span>' +
        '<select class="fc-loc-select" id="fc-loc-select" aria-label="Select location or waypoint">' +
          '<option value="base" selected>📍 Base Location</option>' +
        '</select>' +
        '<span class="fc-loc-arrow" aria-hidden="true">▾</span>' +
      '</div>' +
      '<span class="fc-updated-note">' + _esc(_t('widget.forecast.updated', 'Updated')) + ' <b data-bind="fc-meta-time">--</b></span>' +
      '<span class="fc-stale-note" data-bind="fc-stale-note" hidden>' +
        '<span aria-hidden="true">⚠️</span> <b data-bind="fc-stale-text"></b>' +
      '</span>' +
    '</div>';

    // Trip-day-range note (user request)
    var tripNote = '<div class="fc-trip-note" data-bind="fc-trip-note" hidden>' +
      '<span aria-hidden="true">🎒</span><span data-bind="fc-trip-note-text"></span>' +
    '</div>';

    var body = h + miniPreview + heroHtml + todayViewHtml + fiveDayViewHtml + metaLine + tripNote;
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

    var startDate = _parseTripDate(draft.startDate);
    var startMs = startDate ? startDate.getTime() : NaN;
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
      // Only a trip that starts AFTER the shown forecast is a future
      // out-of-window trip. A trip that started before today's forecast is
      // either already complete or in progress; describing it as "beyond"
      // is misleading (for example, a Sep 2 trip viewed on Sep 3).
      var lastForecastKey = dayKeys[dayKeys.length - 1];
      var todayKey = _calKeyFromDate(new Date());
      out.startIsOutside = !anyIn && !!lastForecastKey &&
        startKey > todayKey && startKey > lastForecastKey;
    }

    var startD = new Date(startMs);
    var endD = new Date(endMs - 1);
    out.startLabel = _shortDayLabel(startD);
    out.startDateLabel = _fmtDay(startD);
    out.endDateLabel = _fmtDay(endD);
    return out;
  }

  // Parse the designer's local date values without letting date-only ISO
  // strings roll back to the previous day in time zones west/east of UTC.
  function _parseTripDate(value) {
    if (typeof value !== 'string') return null;
    var dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (dateOnly) return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    var parsed = new Date(value);
    return isNaN(parsed.getTime()) ? null : parsed;
  }

  // Calendar-day key "YYYY-MM-DD" (local) for range comparisons.
  function _calKeyFromDate(d) {
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function _calKeyFromISO(iso) {
    var parsed = _parseTripDate(String(iso || ''));
    return parsed ? _calKeyFromDate(parsed) : null;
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

  function _dayStats(day) {
    var stats = { rain: null, wind: null, humidity: null, clouds: null };
    var hours = day && Array.isArray(day.hourly) ? day.hourly : [];
    for (var i = 0; i < hours.length; i++) {
      var slot = hours[i] && hours[i].slot;
      if (!slot) continue;
      if (typeof slot.rain === 'number' && (stats.rain === null || slot.rain > stats.rain)) stats.rain = slot.rain;
      if (typeof slot.wind === 'number' && (stats.wind === null || slot.wind > stats.wind)) stats.wind = slot.wind;
      if (typeof slot.humidity === 'number' && (stats.humidity === null || slot.humidity > stats.humidity)) stats.humidity = slot.humidity;
      if (typeof slot.clouds === 'number' && (stats.clouds === null || slot.clouds > stats.clouds)) stats.clouds = slot.clouds;
    }
    return stats;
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

    try {
      var locSelect = slotEl.querySelector('#fc-loc-select');
      if (locSelect) {
        var optsHtml = '<option value="base" selected>📍 ' + _esc(locName) + '</option>';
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
              optsHtml += '<option value="wp_' + dti + '">🚩 ' + _esc(dName) + '</option>';
            }
          } else if (draft.destination && draft.destination !== locName) {
            optsHtml += '<option value="dest">🏁 ' + _esc(draft.destination) + '</option>';
          }
        }
        locSelect.innerHTML = optsHtml;
      }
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
      try {
        var isDemoWidget = slotEl && slotEl.querySelector && !!slotEl.querySelector('.fc-demo-widget, .plugin-demo-badge');
        var hazCount = (!isDemoWidget && heroHaz && heroHaz.hazards) ? heroHaz.hazards.length : 0;
        var hazSev = (!isDemoWidget && heroHaz && heroHaz.severity) ? heroHaz.severity : 'yellow';
        if (!isDemoWidget && hazCount === 0 && Array.isArray(weather.days)) {
          for (var di = 1; di < weather.days.length; di++) {
            try {
              var dHaz = forecastDayHazard(weather.days[di]);
              if (dHaz && dHaz.hazards && dHaz.hazards.length) {
                hazCount += dHaz.hazards.length;
                if (dHaz.severity === 'red' || !hazSev) hazSev = dHaz.severity;
              }
            } catch (_) {}
          }
        }
        var hazChipEl = slotEl.querySelector('[data-bind="fc-haz-chip"]');
        if (hazChipEl) {
          if (hazCount > 0 && !isDemoWidget) {
            var hazLabel = hazCount + ' hazard' + (hazCount > 1 ? 's' : '') + ' detected';
            if (hazChipEl.classList && hazChipEl.classList.add) {
              if (hazChipEl.classList.remove) hazChipEl.classList.remove('yellow', 'red');
              hazChipEl.classList.add('wt-haz-chip', 'show', hazSev);
            }
            hazChipEl.className = 'wt-haz-chip show ' + hazSev;
            hazChipEl.setAttribute('title', hazLabel);
            hazChipEl.setAttribute('role', 'img');
            hazChipEl.setAttribute('aria-label', hazLabel);
            hazChipEl.textContent = '⚠️ ' + hazCount;
            if (hazChipEl.removeAttribute) hazChipEl.removeAttribute('hidden');
            hazChipEl.hidden = false;
          } else {
            if (hazChipEl.classList && hazChipEl.classList.remove) {
              hazChipEl.classList.remove('show', 'yellow', 'red');
            }
            hazChipEl.className = 'wt-haz-chip';
            hazChipEl.setAttribute('hidden', '');
            hazChipEl.hidden = true;
            hazChipEl.textContent = '';
          }
        }
      } catch (_) { /* hazard chip is progressive enhancement */ }
    }

    // Today mode telemetry & hourly strip (mockup alignment)
    if (hero) {
      try {
        var cur = (weather && weather.current) || {};
        var heroStats = _dayStats(hero);
        var feel = typeof cur.feel === 'number' ? cur.feel : (typeof cur.temp === 'number' ? cur.temp : (typeof hero.actualHigh === 'number' ? hero.actualHigh : null));
        var windVal = typeof cur.wind === 'number' ? cur.wind : heroStats.wind;
        var humVal = typeof cur.humidity === 'number' ? cur.humidity : heroStats.humidity;
        var cloudVal = typeof cur.clouds === 'number' ? cur.clouds : heroStats.clouds;

        setText('fc-today-feel', feel != null ? Math.round(feel) + '°C' : '--');
        setText('fc-today-wind', windVal != null ? Math.round(windVal) + ' km/h' : '--');
        setText('fc-today-humidity', humVal != null ? Math.round(humVal) + '%' : '--');
        // The 4th cell is always REAL Cloud Cover — no UV Index anywhere.
        setText('fc-today-clouds', cloudVal != null ? Math.round(cloudVal) + '%' : '--');

        // Severity color grading on the Today telemetry (user request):
        // Feels Like uses the temp scale; wind/humidity/clouds grade
        // teal (good) → amber (caution) → red (severe).
        setAttr('fc-today-feel', 'class', 'tel-val fc-grade-' + _tempGradeClass(feel));
        setAttr('fc-today-wind', 'class', 'tel-val fc-grade-' + _telGradeClass('wind', windVal));
        setAttr('fc-today-humidity', 'class', 'tel-val fc-grade-' + _telGradeClass('humidity', humVal));
        setAttr('fc-today-clouds', 'class', 'tel-val fc-grade-' + _telGradeClass('clouds', cloudVal));

        var todayHaz = forecastDayHazard(hero);
        var hazBanner = slotEl.querySelector('#fc-today-hazard');
        var hazTxt = slotEl.querySelector('[data-bind="fc-today-haz-txt"]');
        if (hazBanner && hazTxt) {
          if (todayHaz && todayHaz.hazards && todayHaz.hazards.length) {
            hazTxt.textContent = todayHaz.hazards[0].text ? String(todayHaz.hazards[0].text).replace(/<[^>]+>/g, '') : 'Caution advised';
            // Same severity class as the hero ⚠ badge — the banner matches
            // the badge color (red = severe, yellow = caution).
            var hazSeverity = todayHaz.severity === 'red' ? 'red' : 'yellow';
            if (hazBanner.classList && hazBanner.classList.add) {
              hazBanner.classList.remove('red', 'yellow');
              hazBanner.classList.add(hazSeverity);
            } else {
              hazBanner.className = 'fc-today-hazard ' + hazSeverity;
            }
            hazBanner.hidden = false;
          } else {
            if (hazBanner.classList && hazBanner.classList.remove) {
              hazBanner.classList.remove('red', 'yellow');
            } else {
              hazBanner.className = 'fc-today-hazard';
            }
            hazBanner.hidden = true;
          }
        }

        var scrollContainer = slotEl.querySelector('#fc-hourly-scroll');
        if (scrollContainer) {
          var chipsHtml = '';
          var hoursList = (hero.hourly && hero.hourly.length) ? hero.hourly : [];
          if (hoursList.length === 0) {
            var baseT = typeof hero.actualHigh === 'number' ? hero.actualHigh : 20;
            hoursList = [
              { time: '06:00', slot: { temp: baseT - 8, condition: 'partly-cloudy', rain: 0, wind: 6 } },
              { time: '09:00', slot: { temp: baseT - 3, condition: 'partly-cloudy', rain: 10, wind: 11 } },
              { time: '12:00', slot: { temp: baseT, condition: 'clear', rain: 15, wind: 16 } },
              { time: '14:00', slot: { temp: baseT + 1, condition: 'rain', rain: 40, wind: 20 } },
              { time: '17:00', slot: { temp: baseT - 2, condition: 'partly-cloudy', rain: 25, wind: 14 } },
              { time: '20:00', slot: { temp: baseT - 5, condition: 'cloudy', rain: 10, wind: 9 } },
              { time: '22:00', slot: { temp: baseT - 7, condition: 'clear', rain: 5, wind: 7 } },
              { time: '00:00', slot: { temp: baseT - 9, condition: 'clear', rain: 0, wind: 5 } }
            ];
          }
          var nowHour = (new Date()).getHours();
          for (var hidx = 0; hidx < hoursList.length; hidx++) {
            var hEntry = hoursList[hidx];
            var hSlot = (hEntry && hEntry.slot) || hEntry;
            if (!hSlot) continue;
            var hTime = hEntry.time || hSlot.time || ('+' + (hidx * 3) + 'h');
            var hTemp = typeof hSlot.temp === 'number' ? Math.round(hSlot.temp) + '°' : '--';
            var hRain = typeof hSlot.rain === 'number' ? Math.round(hSlot.rain) + '%' : '0%';
            var hWind = typeof hSlot.wind === 'number' ? Math.round(hSlot.wind) + 'k' : '--';
            var hCond = hSlot.condition || 'clear';
            var isNowSlot = false;
            var timeMatch = String(hTime).match(/^(\d{1,2})/);
            if (timeMatch && Math.abs(Number(timeMatch[1]) - nowHour) <= 1) isNowSlot = true;

            chipsHtml += '<div class="fc-hour-chip' + (isNowSlot ? ' now' : '') + '">' +
              '<span class="fc-hc-time">' + _esc(hTime) + '</span>' +
              '<span class="fc-hc-ico" aria-hidden="true">' + _conditionIcon(hCond, 16) + '</span>' +
              '<span class="fc-hc-temp">' + _esc(hTemp) + '</span>' +
              '<span class="fc-hc-rain" title="Precipitation chance"><span class="ico" aria-hidden="true">🌧️</span>' + _esc(hRain) + '</span>' +
              '<span class="fc-hc-wind" title="Wind speed"><span class="ico" aria-hidden="true">💨</span>' + _esc(hWind) + '</span>' +
            '</div>';
          }
          scrollContainer.innerHTML = chipsHtml;
        }
      } catch (_) {}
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

  // Canonical key for a home location (rounded coords, ~11 m precision) so
  // subscribers can tell a REAL location change from a same-location restore
  // broadcast (preferences sync re-writes identical coords + emits an empty
  // location:changed payload). Returns null when there is no usable location.
  function _homeKey(location) {
    if (!location || typeof location.lat !== 'number' ||
        (typeof location.lon !== 'number' && typeof location.lng !== 'number')) return null;
    var lon = typeof location.lon === 'number' ? location.lon : location.lng;
    var r = function (n) { return Math.round(n * 10000) / 10000; };
    return r(location.lat) + ',' + r(lon);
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
    // The demo template replaces live content — a later same-location
    // refresh must rebuild the shell (no on-screen live data to keep).
    slotEl.__fcLiveKey = null;
    _clearDemoInteraction(slotEl);
    slotEl.innerHTML = POPULATED_TEMPLATE;
    var root = slotEl.querySelector ? slotEl.querySelector('.widget') : null;
    if (root && root.classList) root.classList.add('fc-demo-widget');
    // Gold "Demo data" badge (shared .w-meta.warning modifier — matches the
    // Insights/Score demo pattern; the old fc-meta-demo class was never
    // defined, so the badge fell back to the default cyan accent).
    _setMeta(slotEl, _t('widget.forecast.demo.badge', 'Demo data'), 'warning');
    _renderData(slotEl, _buildDemoWeather());
    _wireModeSwitcher(slotEl);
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
    // The live path is only reached with a valid key (the demo pre-check
    // returns early otherwise), and mock scenarios are demo-only — so this
    // badge always means real data.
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
    _wireModeSwitcher(slotEl);
    try {
      var cards = slotEl.querySelectorAll('.fc-day-card, .fc-hour-chip');
      for (var ci = 0; ci < cards.length; ci++) {
        cards[ci].addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          _openForecastFullPanel();
        });
      }
    } catch (_) {}
  }

  function _wireModeSwitcher(slotEl) {
    try {
      if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
      var modeBtns = slotEl.querySelectorAll('.fc-mode-btn');
      var todayView = slotEl.querySelector('#fc-today-view');
      var fiveDayView = slotEl.querySelector('#fc-5day-view');
      var cueBtn = slotEl.querySelector('#fc-hourly-scroll-cue');
      var scrollEl = slotEl.querySelector('#fc-hourly-scroll');

      function updateCue() {
        if (!scrollEl || !cueBtn) return;
        var max = scrollEl.scrollWidth - scrollEl.clientWidth - 8;
        if (scrollEl.scrollLeft >= max) cueBtn.classList.add('hidden');
        else cueBtn.classList.remove('hidden');
      }

      if (cueBtn && scrollEl) {
        cueBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (scrollEl.scrollBy) scrollEl.scrollBy({ left: 140, behavior: 'smooth' });
          else scrollEl.scrollLeft += 140;
        });
        scrollEl.addEventListener('scroll', updateCue);
        setTimeout(updateCue, 100);
      }

      function setMode(mode) {
        for (var i = 0; i < modeBtns.length; i++) {
          var isTarget = modeBtns[i].getAttribute('data-fc-mode') === mode;
          modeBtns[i].setAttribute('aria-pressed', isTarget ? 'true' : 'false');
        }
        if (mode === 'today') {
          if (todayView) todayView.classList.add('active');
          if (fiveDayView) fiveDayView.classList.remove('active');
          updateCue();
        } else {
          if (todayView) todayView.classList.remove('active');
          if (fiveDayView) fiveDayView.classList.add('active');
        }
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem('td_fc_view_mode', mode);
          }
        } catch (_) {}
      }

      for (var b = 0; b < modeBtns.length; b++) {
        (function (btn) {
          btn.addEventListener('click', function (ev) {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            setMode(btn.getAttribute('data-fc-mode') || '5day');
          });
        })(modeBtns[b]);
      }

      // Mockup default: Today is the first view users see; the persisted
      // choice (td_fc_view_mode) wins when the user has already toggled.
      var savedMode = 'today';
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          savedMode = window.localStorage.getItem('td_fc_view_mode') || 'today';
        }
      } catch (_) {}
      setMode(savedMode);

      var locSelect = slotEl.querySelector('#fc-loc-select');
      if (locSelect) {
        locSelect.addEventListener('change', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var opt = locSelect.options[locSelect.selectedIndex];
          if (opt && opt.text) {
            var nameEl = slotEl.querySelector('[data-bind="fc-meta-loc"]');
            if (nameEl) nameEl.textContent = opt.text.replace(/^[📍🚩🏕️🏁]\s*/, '');
          }
        });
      }
    } catch (_) { /* best-effort */ }
  }

  // ─── Location-change subscription ───────────────────────────────
  // Re-render whenever the home location is SET or CLEARED (user request:
  // clearing the location left the mounted widget showing stale weather).
  // Subscribes via the canonical store change signal (same pattern as
  // MapPanel/SkytimePanel/SetLocationPanel). One subscription per slot —
  // refresh/remount reuses it, unmount tears it down.
  function _wireLocationChange(slotEl) {
    try {
      if (typeof window === 'undefined' || !window.globalLocationStore ||
          typeof window.globalLocationStore.onChange !== 'function') return;
      if (slotEl.__fcLocUnsub) return; // already wired for this slot
      slotEl.__fcLocUnsub = window.globalLocationStore.onChange(function () {
        // The slot may have been removed from the DOM since subscribe
        // (unmount without cleanup) — don't render into a dead node.
        if (!slotEl || !slotEl.parentNode) return;
        // A location:changed event is not always a real move: at boot the
        // preferences sync restores the SAME coordinates and broadcasts an
        // empty payload. Remounting then refetches for no change and flashes
        // the placeholders — skip when the coordinates are unchanged (the
        // mount-time key is the current on-screen state). Real changes
        // remount through NORMAL cache semantics (new coords are a fresh
        // cache key; a restored/warm location must HIT, not bypass caches).
        try {
          var cur = getHomeLocation();
          if (cur && typeof cur.lat === 'number') {
            var k = _homeKey({ lat: cur.lat, lon: cur.lon || cur.lng });
            if (k && k === slotEl.__fcHomeKey) return;
          }
        } catch (_) { /* best-effort */ }
        mountForecastWidget(slotEl);
      });
    } catch (_) { /* best-effort */ }
  }

  // ─── Mount ───────────────────────────────────────────────────
  function mountForecastWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    _wireLocationChange(slotEl);

    var homeLocation = props.homeLocation || getHomeLocation();
    var forceRefresh = !!props.forceRefresh;
    // Mount-time location key — the current on-screen state. Used to skip
    // no-op location:changed broadcasts (see _wireLocationChange) and to
    // keep rendered data on screen during same-location refreshes.
    var locKey = _hasValidLocation(homeLocation) ? _homeKey(homeLocation) : null;
    slotEl.__fcHomeKey = locKey;

    // Missing location is a setup gap, not an empty product state. Show the
    // same useful demo forecast as the missing-key path and explain the next
    // step on tap.
    if (!_hasValidLocation(homeLocation)) {
      slotEl.__fcLiveKey = null;
      _renderDemo(slotEl, 'location');
      return;
    }

    // A forced same-location refresh of an already-rendered live forecast
    // keeps the current data on screen and swaps in the fresh payload when
    // it arrives — a remount must not flash empty placeholders during the
    // network round trip (boot restore broadcasts + ⋯ refresh + Retry all
    // land here). Real location changes still rebuild the shell.
    var keepCurrent = forceRefresh && locKey && slotEl.__fcLiveKey === locKey;
    if (!keepCurrent) {
      // Render the UI structure first with placeholders.
      _clearDemoInteraction(slotEl);
      slotEl.innerHTML = POPULATED_TEMPLATE;
      _wireModeSwitcher(slotEl);
    }

    // Stale hint (offline-app step 5): when cachedRpc falls back to a
    // last-known forecast (offline / failed refresh) it emits
    // ('cached-rpc', 'stale-data') for the method — surface it as
    // "⚠️ last synced X ago". Wired ONCE per slot (remounts must not stack
    // listeners) and removed on unmount; fresh renders rebuild the template
    // with the note hidden, so no explicit clear is needed.
    try {
      if (typeof window !== 'undefined' && window.PluginEventBus &&
          typeof window.PluginEventBus.on === 'function' &&
          typeof slotEl.querySelector === 'function' && !slotEl.__fcStaleHandler) {
        var staleHandler = function (dto) {
          try {
            if (!dto || dto.method !== 'getWeatherForecast') return;
            var note = slotEl.querySelector('[data-bind="fc-stale-note"]');
            var text = note && slotEl.querySelector('[data-bind="fc-stale-text"]');
            if (!note || !text) return;
            var ago = _staleAgoLabel(dto.ts);
            text.textContent = ago ? _t('widget.forecast.stale', 'last synced {ago}').replace('{ago}', ago) : '';
            note.hidden = !ago;
          } catch (_) { /* best-effort */ }
        };
        slotEl.__fcStaleHandler = staleHandler;
        window.PluginEventBus.on('cached-rpc', 'stale-data', staleHandler);
      }
    } catch (_) { /* best-effort */ }

    // A caller-provided response is authoritative: it may be a cached or
    // provider-selected result, so do not replace it by inspecting browser
    // key state. Normal dashboard mounts take the status-gated path below.
    if (props.weather) {
      if (props.weather.demo === true) {
        slotEl.__fcLiveKey = null;
        _renderDemo(slotEl, 'unavailable');
      } else {
        _renderLive(slotEl, props.weather);
        slotEl.__fcLiveKey = locKey;
      }
      return;
    }

    // A configured key is intentionally determined through the centralized
    // status seam. No raw key is read by this widget.
    var demoReason = _getDemoReason();
    if (demoReason === 'api-key') {
      slotEl.__fcLiveKey = null;
      _renderDemo(slotEl, demoReason);
      return;
    }

    // Fetch forecast data via the server-side RPC. When a key IS
    // configured, a failed/empty/silently-mock live fetch must NEVER fall
    // back to sample/demo data — the user rule: with a key you get real
    // data or an explicit failure state (no cachedRpc seam / no key status
    // seam falls back to the demo template via _renderFetchFailure).
    try {
      if (typeof window !== 'undefined' && typeof window.cachedRpc === 'function') {
        window.cachedRpc('getWeatherForecast',
          _weatherLocInfo(homeLocation),
          _weatherMode(), false,
          { forceRefresh: forceRefresh }
        ).then(function (data) {
          if (data && data.days && data.days.length > 0 && data.isDemo !== true) {
            _renderLive(slotEl, data);
            slotEl.__fcLiveKey = locKey;
          } else {
            slotEl.__fcLiveKey = null;
            _renderFetchFailure(slotEl);
          }
        }).catch(function () {
          slotEl.__fcLiveKey = null;
          _renderFetchFailure(slotEl);
        });
      } else {
        slotEl.__fcLiveKey = null;
        _renderFetchFailure(slotEl);
      }
    } catch (_) {
      slotEl.__fcLiveKey = null;
      _renderFetchFailure(slotEl);
    }
  }

  // Does the centralized key-status seam say the account has a working
  // weather key? Used to distinguish a REAL keyed live-fetch failure (error
  // state — never demo) from an indeterminate/no-seam environment (demo
  // fallback preserved for sandboxes + the no-key status path).
  function _hasLiveKeyConfigured() {
    try {
      if (typeof window !== 'undefined' && window.PluginKeyAvailability &&
          typeof window.PluginKeyAvailability.computeStatus === 'function') {
        var st = window.PluginKeyAvailability.computeStatus('weather');
        return !!(st && st.available === true && st.demo !== true);
      }
    } catch (_) { /* best-effort */ }
    return false;
  }

  // ── Live-fetch failure state (user rule: valid key ⇒ real data or an
  // explicit failure — NEVER demo/sample). Only reached when the demo
  // pre-check passed, i.e. the account HAS a weather key; if the key status
  // flips to missing mid-flight we may still fall back to the honest
  // no-key demo. Rendered with an inline <style> block (same pattern as the
  // POPULATED_TEMPLATE's self-contained CSS) so the failure card needs no
  // external stylesheet.
  var FC_ERROR_CSS = ''
    + '.fc-live-error{display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 12px;margin:4px 0 10px;border-radius:var(--radius,12px);background:rgba(245,158,11,0.07);border:1px solid rgba(245,158,11,0.22);text-align:center;}'
    + '.fc-live-error-ico{font-size:18px;line-height:1;}'
    + '.fc-live-error-text{font-size:10.5px;line-height:1.5;color:var(--text-secondary,#94a3b8);font-weight:600;max-width:230px;}'
    + '.fc-live-error .ul-cta{padding:5px 12px;font-size:10px;min-height:26px;}'
    + '@media (prefers-reduced-motion: reduce){.fc-live-error *{animation:none!important;transition:none!important}}';
  function _renderLiveError(slotEl) {
    if (!slotEl) return;
    // The error card replaces live content — a later retry rebuilds the shell.
    slotEl.__fcLiveKey = null;
    _clearDemoInteraction(slotEl);
    var h = window.BaseWidget.header('🌤️', _t('widget.title.forecast', 'Forecast'), null, {
      titleId: 'forecast-widget-title',
      i18nKey: 'widget.title.forecast'
    });
    slotEl.innerHTML = '<style>' + FORECAST_CSS + FC_ERROR_CSS + '</style>' + window.BaseWidget.container(
      h + '<div class="fc-live-error" role="status" aria-live="polite">' +
        '<span class="fc-live-error-ico" aria-hidden="true">⚠️</span>' +
        '<p class="fc-live-error-text" data-bind="fc-live-error-text">' + _esc(_t('widget.forecast.liveFail.body', 'Your weather key is connected, but live conditions could not be reached right now. No sample data is shown — retry in a moment.')) + '</p>' +
        '<button type="button" class="ul-cta ul-cta--primary" data-fc-live-retry role="button" aria-label="' + _esc(_t('widget.forecast.liveFail.retryAria', 'Retry fetching live forecast')) + '">' + _esc(_t('widget.forecast.liveFail.retry', 'Retry')) + '</button>' +
      '</div>', null, { labelledBy: 'forecast-widget-title' }
    );
    var retry = slotEl.querySelector ? slotEl.querySelector('[data-fc-live-retry]') : null;
    if (retry && typeof retry.addEventListener === 'function') {
      retry.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        mountForecastWidget(slotEl, { forceRefresh: true });
      });
    }
  }

  // Route a live-fetch failure. Only fall back to the demo/sample state
  // when no working key is configured (missing key, or an indeterminate
  // environment with no status seam — keeps the no-key UX + sandbox tests
  // on the demo template). A configured key renders the explicit
  // live-unavailable state — never sample data (user rule).
  function _renderFetchFailure(slotEl) {
    if (_hasLiveKeyConfigured()) {
      _renderLiveError(slotEl);
    } else {
      var reason = _getDemoReason() === 'api-key' ? 'api-key' : 'unavailable';
      _renderDemo(slotEl, reason);
    }
  }

  function unmountForecastWidget(slotEl) {
    if (slotEl) {
      if (slotEl.__fcLocUnsub) {
        try { slotEl.__fcLocUnsub(); } catch (_) { /* best-effort */ }
        slotEl.__fcLocUnsub = null;
      }
      _clearDemoInteraction(slotEl);
      if (typeof window !== 'undefined' && window.PluginEventBus &&
          typeof window.PluginEventBus.off === 'function') {
        if (slotEl.__fcStaleHandler) {
          try { window.PluginEventBus.off('cached-rpc', 'stale-data', slotEl.__fcStaleHandler); } catch (_) {}
          slotEl.__fcStaleHandler = null;
        }
        try { window.PluginEventBus.off('weather', 'data:updated', _handleWeatherUpdate); } catch (_) {}
      }
      slotEl.__fcLiveKey = null;
      slotEl.__fcHomeKey = null;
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
