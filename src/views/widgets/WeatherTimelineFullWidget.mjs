/**
 * WeatherTimelineFullWidget.mjs — 24h Trekking Timeline (Standard / right panel).
 * =================================================================================
 * Belongs to the Weather plugin. This is the STANDARD variant of the v3 design
 * (proposal/weather-timeline-v3-list-mockup.html): the full list ⇄ timeline
 * surface shown in the right inspector panel when the dashboard widget is
 * clicked (globalOpenWidgetFullPanel('WeatherTimeline') → WeatherTimelineFull).
 *
 *   - Header: title + List ⇄ Timeline view toggle + hazard chip + demo badge
 *   - Day tabs (quick-trip scenario stays in the data but its tab is hidden —
 *     user request: "take that button outside")
 *   - List view: hazard banner + chronologically sorted event list anchored by
 *     a time rail (phase labels, type-colored dots, values / Start·Camp pills)
 *   - Timeline view: data-driven temperature curve (from the same 24h series
 *     as the strip, so they always line up) + trek-window band + pins + cold/hot
 *     dots + a Both/Hourly/Temp mode toggle + aligned hourly strip + scrub HUD
 *
 * Mount contract:
 *   window.mountWeatherTimelineFull(slotEl, props)
 *   window.unmountWeatherTimelineFull(slotEl)
 *
 * Shared data + geometry helpers are imported from WeatherTimelineWidget.mjs
 * (the same pattern as ForecastFullWidget importing _buildDemoWeather from
 * ForecastWidget) so the mini and standard surfaces can never disagree about
 * the curve, the band, the dots or the events.
 *
 * ESM module (PR-R4.5 Slice 1) with window bridge attachments.
 */

import {
  DEFAULT_MULTI_DAY,
  _resolveMultiDayData,
  _esc,
  _t,
  _isDemoMode,
  _openWeatherDemoDialog,
  _wireDemoBadge,
  fullHours,
  hourX,
  timePct,
  tempScale,
  tempY,
  buildTempPath,
  tempDots,
  phaseFor,
  buildEvents,
  hazardSeverity,
  statusFor,
  renderHourlyGrid,
  _timeToMin,
  _nowHHMM,
  _isTodayLabel,
  _futureEvents
} from '/js/widgets/WeatherTimelineWidget.mjs';

  'use strict';

  var WTF_CSS = ''
    + '.weather-timeline-full-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);}'
    + '.wtf-body{display:flex;flex-direction:column;gap:12px;}'
    // ── Day switcher ──
    + '.wtf-day-tabs{display:flex;gap:6px;justify-content:safe center;flex-wrap:nowrap;overflow-x:auto;min-width:0;padding:0 2px 2px;scrollbar-width:thin;-webkit-overflow-scrolling:touch;}'
    // width:auto + margin:0 + flex:0 0 auto + box-sizing neutralize the
    // legacy unscoped `button { width:100%; margin-top:25px; padding:20px;
    // font-size:20px }` from _forms.css — otherwise the day tabs stretch
    // full-width and get pushed down (same reset as .wt-day-tab-btn / .strat-btn).
    + '.wtf-day-tab{background:rgba(255,255,255,0.03);border:1px solid var(--border-strong,rgba(255,255,255,0.13));border-radius:999px;color:var(--text-secondary,#94a3b8);padding:3px 8px;font-size:10px;font-weight:700;font-family:var(--font-mono,monospace);cursor:pointer;display:flex;align-items:center;gap:4px;transition:all 0.15s ease;white-space:nowrap;width:auto;margin:0;flex:0 0 auto;box-sizing:border-box;}'
    + '.wtf-day-tab:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc);}'
    + '.wtf-day-tab.active{background:rgba(6,182,212,0.18);border-color:var(--accent,#06b6d4);color:var(--accent,#06b6d4);box-shadow:0 0 10px rgba(6,182,212,0.18);}'
    + '.wtf-day-tab .day-dot{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:0.7;}'
    // ── View toggle (List ⇄ Timeline) — sits in the header ──
    + '.wtf-view-toggle{display:inline-flex;border-radius:7px;border:1px solid var(--border-strong,rgba(255,255,255,0.13));background:rgba(255,255,255,0.03);overflow:hidden;flex-shrink:0;margin:0;}'
    + '.wtf-view-toggle button{border:none;background:transparent;color:var(--text-secondary,#94a3b8);font-family:Inter,sans-serif;font-size:10.5px;font-weight:700;padding:5px 11px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all 0.15s ease;width:auto;margin:0;box-sizing:border-box;}'
    + '.wtf-view-toggle button:hover{background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);}'
    + '.wtf-view-toggle button.active{background:rgba(6,182,212,0.16);color:var(--accent,#06b6d4);box-shadow:inset 0 0 0 1px rgba(6,182,212,0.3);}'
    + '.wtf-view-toggle button:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;}'
    // ── Hazard chip (header) + banner ──
    + '.wt-haz-chip{display:none;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.4px;text-transform:uppercase;cursor:pointer;border:1px solid transparent;background:transparent;width:auto;margin:0;box-sizing:border-box;flex-shrink:0;transition:filter 0.15s ease,opacity 0.15s ease,box-shadow 0.15s ease;}'
    + '.wt-haz-chip.show{display:inline-flex;}'
    + '.wt-haz-chip.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.12);border-color:rgba(245,158,11,0.35);}'
    + '.wt-haz-chip.red{color:var(--critical,#ef4444);background:rgba(239,68,68,0.12);border-color:rgba(239,68,68,0.35);box-shadow:0 0 12px rgba(239,68,68,0.25);}'
    + '.wt-haz-chip:hover{filter:brightness(1.18);}'
    + '.wt-haz-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wt-haz-chip[aria-expanded="false"]{opacity:0.55;box-shadow:none;}'
    + '.wtf-hazard-note{display:flex;align-items:flex-start;gap:9px;padding:10px 13px;border-radius:var(--radius-sm,8px);border:1px solid rgba(245,158,11,0.35);background:linear-gradient(135deg,rgba(245,158,11,0.12) 0%,transparent 100%);color:var(--text-secondary,#94a3b8);font-size:12px;font-weight:600;line-height:1.5;}'
    + '.wtf-hazard-note.red{border-color:rgba(239,68,68,0.35);background:linear-gradient(135deg,rgba(239,68,68,0.12) 0%,transparent 100%);}'
    + '.wtf-hazard-note.red b{color:var(--critical,#ef4444);}'
    + '.wtf-hazard-note .hi{font-size:15px;flex-shrink:0;line-height:1.3;}'
    + '.wtf-hazard-note b{color:var(--warning,#f59e0b);}'
    + '.wtf-hazard-note .h-items{display:flex;flex-wrap:wrap;gap:4px 14px;}'
    // .h-item / .wtf-haz-jump are <button>s: the legacy unscoped
    // `button { width:100%; margin-top:25px; padding:20px }` from _forms.css
    // would otherwise stretch them full-width and shove them down a line —
    // width:auto + margin:0 + box-sizing neutralize it (same reset as the
    // day tabs and view-toggle buttons).
    + '.wtf-hazard-note .h-item{display:inline-flex;align-items:center;gap:5px;width:auto;margin:0;box-sizing:border-box;}'
    + '.wtf-hazard-note .wtf-haz-jump{border:none;background:transparent;color:inherit;font:inherit;cursor:pointer;padding:3px 6px;border-radius:6px;transition:background 0.15s ease,box-shadow 0.15s ease;display:inline-flex;align-items:center;gap:5px;width:auto;margin:0;box-sizing:border-box;vertical-align:middle;}'
    + '.wtf-hazard-note .wtf-haz-jump:hover{background:rgba(245,158,11,0.16);box-shadow:0 0 0 1px rgba(245,158,11,0.3);}'
    + '.wtf-hazard-note .wtf-haz-jump:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wtf-event-row.wtf-haz-highlight{outline:2px solid var(--warning,#f59e0b);outline-offset:1px;box-shadow:0 0 12px rgba(245,158,11,0.35);animation:wtf-haz-flash 1.6s ease-in-out 2;}'
    + '@keyframes wtf-haz-flash{0%,100%{outline-color:var(--warning,#f59e0b);}50%{outline-color:transparent;}}'
    + '.wtf-event-row.wtf-haz-hover{outline:1px solid rgba(245,158,11,0.45);background:rgba(245,158,11,0.06);}'
    // ── v3 Key Events List — chronologically anchored by a time rail ──
    // Scrollable multi-day column: all days stack vertically with a
    // separator header between them; day-tabs act as jump-to anchors.
    + '.wtf-event-list{display:flex;flex-direction:column;gap:3px;max-height:none;}'
    + '.wtf-events-scroll{max-height:560px;overflow-y:auto;scroll-behavior:smooth;scrollbar-width:thin;-webkit-overflow-scrolling:touch;padding-right:2px;}'
    // Day separator = a real section chip (bg + rounded corners + border)
    // so a new day reads as a day section while scrolling (user request),
    // not just a hairline.
    + '.wtf-day-sep{display:flex;align-items:center;gap:10px;margin:16px 0 8px;padding:7px 12px;background:rgba(255,255,255,0.045);border:1px solid var(--border-strong,rgba(255,255,255,0.13));border-radius:var(--radius-sm,8px);scroll-margin-top:8px;}'
    + '.wtf-day-sep:first-child{margin-top:0;}'
    + '.wtf-day-sep-ico{font-size:15px;line-height:1;}'
    + '.wtf-day-sep-lbl{font-size:12px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.3px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
    + '.wtf-day-sep-lbl b{color:var(--text-primary,#f8fafc);}'
    + '.wtf-phase-label{display:flex;align-items:center;gap:8px;margin:7px 2px 3px;font-size:10px;font-weight:800;letter-spacing:0.9px;text-transform:uppercase;color:var(--text-tertiary,#64748b);}'
    + '.wtf-phase-label:first-child{margin-top:0;}'
    + '.wtf-phase-label::after{content:\'\';flex:1;height:1px;background:var(--border-mockup,rgba(255,255,255,0.08));}'
    + '.wtf-event-row{display:grid;grid-template-columns:52px 20px 1fr auto;align-items:center;gap:10px;padding:8px 10px;border-radius:var(--radius-sm,8px);border:1px solid transparent;background:rgba(255,255,255,0.015);transition:border-color 0.15s ease,background 0.15s ease;position:relative;}'
    + '.wtf-event-row:hover{border-color:var(--border-strong,rgba(255,255,255,0.13));background:rgba(255,255,255,0.03);}'
    + '.wtf-event-notify{position:absolute;top:50%;right:8px;z-index:6;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border:1px solid var(--accent,#06b6d4);border-radius:50%;background:rgba(6,182,212,0.18);color:var(--text-primary,#f8fafc);font-size:17px;line-height:1;cursor:pointer;transform:translateY(-50%);opacity:0;pointer-events:none;transition:opacity 0.15s ease,background 0.15s ease,transform 0.15s ease;}'
    + '.wtf-event-row:hover .wtf-event-notify,.wtf-event-row:focus-within .wtf-event-notify{opacity:1;pointer-events:auto;}'
    + '.wtf-event-notify:hover{background:rgba(6,182,212,0.32);transform:translateY(-50%) scale(1.04);}'
    + '.wtf-event-notify:focus-visible{opacity:1;outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wtf-event-notify.scheduled{border-color:var(--success,#10b981);background:rgba(16,185,129,0.18);color:var(--success,#10b981);opacity:1;pointer-events:auto;}'
    + '.wtf-event-row.pin-depart{background:linear-gradient(90deg,rgba(16,185,129,0.12) 0%,transparent 65%);}'
    + '.wtf-event-row.pin-camp{background:linear-gradient(90deg,rgba(168,85,247,0.12) 0%,transparent 65%);}'
    + '.wtf-event-row.pin-return{background:linear-gradient(90deg,rgba(16,185,129,0.12) 0%,transparent 65%);}'
    + '.wtf-event-row.warn-row{background:linear-gradient(90deg,rgba(245,158,11,0.12) 0%,transparent 65%);}'
    + '.wtf-ev-time{font-family:var(--font-mono,monospace);font-size:13px;font-weight:700;color:var(--accent,#22d3ee);text-align:right;letter-spacing:-0.02em;}'
    + '.wtf-event-row.pin-depart .wtf-ev-time{color:var(--success,#10b981);}'
    + '.wtf-event-row.pin-camp .wtf-ev-time{color:var(--purple,#a855f7);}'
    + '.wtf-event-row.pin-return .wtf-ev-time{color:var(--success,#10b981);}'
    + '.wtf-ev-rail{position:relative;align-self:stretch;display:flex;justify-content:center;}'
    + '.wtf-ev-rail::before{content:\'\';position:absolute;top:0;bottom:0;left:50%;width:2px;transform:translateX(-50%);background:var(--border-strong,rgba(255,255,255,0.13));}'
    + '.wtf-event-row:first-of-type .wtf-ev-rail::before{top:50%;}'
    + '.wtf-event-row:last-of-type .wtf-ev-rail::before{bottom:50%;}'
    + '.wtf-ev-dot{position:relative;z-index:1;align-self:center;width:11px;height:11px;border-radius:50%;background:var(--text-tertiary,#64748b);border:2px solid var(--bg-card,#111a2e);box-shadow:0 0 6px rgba(0,0,0,0.5);flex-shrink:0;}'
    + '.wtf-ev-dot.cyan{background:var(--accent,#06b6d4);}'
    + '.wtf-ev-dot.cold{background:var(--ice,#38bdf8);box-shadow:0 0 8px rgba(56,189,248,0.7);}'
    + '.wtf-ev-dot.hot{background:var(--warning,#f59e0b);box-shadow:0 0 8px rgba(245,158,11,0.7);}'
    + '.wtf-ev-dot.rain{background:var(--ice,#38bdf8);}'
    + '.wtf-ev-dot.wind{background:var(--purple,#a855f7);box-shadow:0 0 8px rgba(168,85,247,0.6);}'
    + '.wtf-ev-dot.depart{background:var(--success,#10b981);box-shadow:0 0 9px rgba(16,185,129,0.75);}'
    + '.wtf-ev-dot.camp{background:var(--purple,#a855f7);box-shadow:0 0 9px rgba(168,85,247,0.7);}'
    + '.wtf-ev-dot.return{background:var(--success,#10b981);box-shadow:0 0 9px rgba(16,185,129,0.75);}'
    + '.wtf-ev-dot.warn{background:var(--critical,#ef4444);box-shadow:0 0 10px rgba(239,68,68,0.8);animation:wtf-warn-pulse 2.4s ease-in-out infinite;}'
    + '@keyframes wtf-warn-pulse{0%,100%{box-shadow:0 0 6px rgba(239,68,68,0.5);}50%{box-shadow:0 0 13px rgba(239,68,68,0.95);}}'
    + '.wtf-ev-main{min-width:0;display:flex;align-items:center;gap:8px;}'
    + '.wtf-ev-ico{font-size:17px;line-height:1;flex-shrink:0;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.4));}'
    + '.wtf-ev-text{min-width:0;}'
    + '.wtf-ev-title{font-size:13px;font-weight:600;color:var(--text-primary,#f8fafc);line-height:1.3;}'
    + '.wtf-ev-sub{font-size:11px;color:var(--text-tertiary,#64748b);margin-top:1px;line-height:1.35;}'
    + '.wtf-event-row.pin-depart .wtf-ev-sub{color:rgba(16,185,129,0.75);}'
    + '.wtf-event-row.pin-camp .wtf-ev-sub{color:rgba(168,85,247,0.75);}'
    + '.wtf-event-row.pin-return .wtf-ev-sub{color:rgba(16,185,129,0.75);}'
    + '.wtf-event-row.warn-row .wtf-ev-sub{color:rgba(245,158,11,0.7);}'
    + '.wtf-ev-val{text-align:right;font-family:var(--font-mono,monospace);font-size:13.5px;font-weight:700;white-space:nowrap;flex-shrink:0;line-height:1.2;display:flex;flex-direction:column;align-items:flex-end;gap:2px;}'
    + '.wtf-ev-val .v-cap{font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-tertiary,#64748b);font-family:Inter,sans-serif;}'
    + '.wtf-ev-val.temp-cold{color:var(--ice,#38bdf8);}'
    + '.wtf-ev-val.temp-hot{color:var(--warning,#f59e0b);}'
    + '.wtf-ev-val.rain{color:var(--ice,#38bdf8);}'
    + '.wtf-ev-val.wind{color:var(--purple,#a855f7);}'
    + '.wtf-ev-val.peak-crit{color:var(--critical,#ef4444);}'
    + '.wtf-ev-val.peak-crit .v-cap{color:var(--critical,#ef4444);}'
    + '.wtf-ev-val .v-cap.warn-cap{color:var(--warning,#f59e0b);}'
    + '.wtf-ev-val.empty{color:var(--text-tertiary,#64748b);opacity:0.6;font-weight:500;}'
    + '.wtf-ev-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-family:var(--font-mono,monospace);font-size:10px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;white-space:nowrap;}'
    + '.wtf-ev-pill.start{color:var(--success,#10b981);background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);}'
    + '.wtf-ev-pill.camp{color:var(--purple,#a855f7);background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.35);}'
    + '.wtf-ev-pill.return{color:var(--success,#10b981);background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);}'
    // ── Timeline view — data-driven temp curve + aligned hourly strip ──
    + '.wtf-tl-body{display:flex;flex-direction:column;gap:8px;}'
    // Detail-mode control (user request): the inline Both/Hourly/Temp
    // toggle moved behind a ⋯ menu button in the stage's top-right corner.
    + '.tl-mode-menu{position:absolute;top:8px;right:8px;z-index:8;}'
    + '.tl-mode-menu-btn{width:28px;height:28px;min-width:28px;min-height:28px;padding:0;margin:0;border-radius:8px;border:1px solid var(--border-strong,rgba(255,255,255,0.13));background:rgba(15,23,42,0.92);color:var(--text-secondary,#94a3b8);font-size:14px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.45);transition:background 0.15s ease,color 0.15s ease,border-color 0.15s ease;box-sizing:border-box;}'
    + '.tl-mode-menu-btn:hover{background:rgba(6,182,212,0.16);color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.35);}'
    + '.tl-mode-menu-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.tl-mode-menu-btn[aria-expanded="true"]{background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.4);}'
    + '.tl-mode-pop{position:absolute;top:34px;right:0;z-index:9;display:flex;flex-direction:column;gap:2px;min-width:118px;padding:5px;border-radius:9px;background:rgba(15,23,42,0.96);border:1px solid var(--border-strong,rgba(255,255,255,0.13));box-shadow:0 10px 26px rgba(0,0,0,0.55);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);}'
    + '.tl-mode-pop[hidden]{display:none;}'
    + '.tl-mode-pop button{border:none;background:transparent;color:var(--text-secondary,#94a3b8);font-family:Inter,sans-serif;font-size:10.5px;font-weight:700;padding:6px 9px;border-radius:6px;cursor:pointer;display:flex;align-items:center;gap:6px;transition:all 0.15s ease;width:100%;margin:0;box-sizing:border-box;text-align:left;}'
    + '.tl-mode-pop button:hover{background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);}'
    + '.tl-mode-pop button.active{background:rgba(6,182,212,0.16);color:var(--accent,#06b6d4);}'
    + '.tl-mode-pop button:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;}'
    + '.tl-stage{position:relative;background:linear-gradient(180deg,rgba(255,255,255,0.05) 0%,rgba(255,255,255,0.015) 100%),var(--bg-elevated,#162033);border:1px solid var(--border-strong,rgba(255,255,255,0.13));border-radius:var(--radius,12px);padding:12px 12px 10px;overflow:hidden;}'
    + '.tl-curve-zone{position:relative;height:140px;}'
    + '.tl-stage.mode-temp .tl-curve-zone{height:210px;}'
    + '.tl-stage.mode-hourly .tl-curve-zone{display:none;}'
    + '.wt-svg-temp-curve{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:1;}'
    // ── Range clipping (quick trips): the inner wrapper is scaled so the
    // active hour sub-range fills the stage width. Children keep their
    // 0-100% positioning; the wrapper stretches + shifts to expose only
    // the [lo,hi] window. ──
    + '.tl-range-clip{position:absolute;inset:0;overflow:hidden;z-index:1;}'
    + '.tl-range-inner{position:absolute;top:0;bottom:0;left:0;width:100%;transform-origin:left center;}'
    + '.tl-gridlines{position:absolute;inset:0;z-index:2;pointer-events:none;}'
    + '.tl-gridline{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,0.07);}'
    + '.tl-xaxis{position:absolute;left:0;right:0;bottom:2px;height:13px;z-index:3;pointer-events:none;}'
    + '.tl-xlabel{position:absolute;transform:translateX(-50%);font-size:10px;font-family:var(--font-mono,monospace);font-weight:700;color:var(--text-secondary,#94a3b8);}'
    + '.wt-trek-window-band{position:absolute;top:0;bottom:0;z-index:2;background:linear-gradient(180deg,rgba(16,185,129,0.13) 0%,rgba(6,182,212,0.04) 100%);border-left:2px dashed rgba(16,185,129,0.35);border-right:2px dashed rgba(168,85,247,0.35);pointer-events:none;transition:left 0.3s ease,width 0.3s ease;}'
    + '.wt-trek-band-label{position:absolute;top:8px;left:50%;transform:translateX(-50%);font-size:9.5px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.6px;text-transform:uppercase;color:var(--success,#10b981);background:rgba(4,14,10,0.82);padding:3px 10px;border-radius:99px;border:1px solid rgba(16,185,129,0.35);white-space:nowrap;z-index:3;}'
    + '.wt-timeline-pin{position:absolute;top:6px;transform:translateX(-50%);font-size:10.5px;font-weight:800;font-family:var(--font-mono,monospace);padding:3px 10px;border-radius:99px;z-index:4;display:flex;align-items:center;gap:5px;box-shadow:0 4px 14px rgba(0,0,0,0.6);white-space:nowrap;transition:left 0.3s ease;}'
    + '.wt-timeline-pin.depart{background:var(--success,#10b981);color:#04160f;}'
    + '.wt-timeline-pin.camp{background:var(--purple,#a855f7);color:#fff;}'
    + '.wt-timeline-pin.return{background:var(--success,#10b981);color:#04160f;}'
    + '.tl-dot{position:absolute;transform:translate(-50%,-50%);z-index:4;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:3px;transition:left 0.3s ease,top 0.3s ease;}'
    + '.tl-dot::before{content:\'\';width:12px;height:12px;border-radius:50%;border:2px solid #fff;}'
    + '.tl-dot.cold::before{background:var(--ice,#38bdf8);box-shadow:0 0 10px rgba(56,189,248,0.9);}'
    + '.tl-dot.hot::before{background:var(--warning,#f59e0b);box-shadow:0 0 10px rgba(245,158,11,0.9);}'
    + '.tl-dot-lbl{font-family:var(--font-mono,monospace);font-size:9.5px;font-weight:700;color:var(--text-primary,#f8fafc);background:rgba(0,0,0,0.75);padding:1px 6px;border-radius:99px;white-space:nowrap;}'
    + '.tl-scrub{position:absolute;top:0;bottom:0;width:2px;background:var(--accent,#06b6d4);opacity:0;transition:opacity 0.15s ease;z-index:5;pointer-events:none;box-shadow:0 0 8px rgba(6,182,212,0.6);}'
    + '.tl-scrub.on{opacity:1;}'
    + '.tl-detail-strip{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:2px;margin-top:8px;position:relative;z-index:2;border-top:1px solid var(--border-strong,rgba(255,255,255,0.13));padding-top:8px;}'
    + '.tl-stage.mode-temp .tl-detail-strip{display:none;}'
    + '.tl-hour{display:flex;flex-direction:column;align-items:center;gap:4px;cursor:crosshair;padding:6px 0 4px;border-radius:7px;transition:background 0.15s;min-width:0;}'
    + '.tl-hour.active-trek{background:rgba(16,185,129,0.05);}'
    + '.tl-hour:hover,.tl-hour.active{background:rgba(6,182,212,0.14);}'
    + '.tl-hour-ico{font-size:14px;line-height:1;}'
    + '.tl-rain-track{height:44px;display:flex;align-items:flex-end;}'
    + '.tl-stage.mode-hourly .tl-rain-track{height:58px;}'
    + '.tl-rain-bar{width:6px;border-radius:3px 3px 0 0;background:linear-gradient(180deg,#38bdf8 0%,#0284c7 100%);min-height:2px;transition:height 0.2s ease;}'
    + '.tl-rain-bar.heavy{background:linear-gradient(180deg,#7dd3fc 0%,#0369a1 100%);box-shadow:0 0 6px rgba(56,189,248,0.5);}'
    + '.tl-rain-bar.light{opacity:0.7;}'
    + '.tl-gust-dot{width:4px;height:4px;border-radius:50%;background:var(--purple,#a855f7);box-shadow:0 0 5px rgba(168,85,247,0.8);}'
    + '.tl-hour-lbl{font-size:9.5px;font-family:var(--font-mono,monospace);font-weight:700;color:var(--text-secondary,#94a3b8);}'
    + '.tl-stage.mode-hourly .tl-hour-lbl{font-size:10.5px;}'
    + '.wt-scrub-hud{margin-top:8px;padding:8px 12px;border-radius:var(--radius-sm,8px);background:rgba(20,28,44,0.9);border:1px solid var(--border-strong,rgba(255,255,255,0.13));display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;min-width:0;font-family:var(--font-mono,monospace);}'
    + '.wt-scrub-hud .sh{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;font-size:11px;color:var(--text-secondary,#94a3b8);}'
    + '.wt-scrub-hud .sh strong{font-size:13px;font-weight:700;color:var(--text-primary,#f8fafc);}'
    + '.wt-scrub-hud .sh-ico{font-size:14px;line-height:1;}'
    + '.wt-scrub-hud .sh-status{flex-basis:100%;margin:4px 0 0;display:flex;justify-content:flex-start;gap:10px;}'
    + '.wt-scrub-hud .sh-status .sh-time-strong{font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:var(--font-mono,monospace);}'
    + '.card-badge{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;padding:3px 10px;border-radius:99px;white-space:nowrap;}'
    + '.card-badge.cyan{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);}'
    + '.card-badge.purple{color:var(--purple,#a855f7);background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.35);}'
    + '.card-badge.green{color:var(--success,#10b981);background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);}'
    + '@media (max-width:560px){.wtf-event-row{grid-template-columns:46px 18px 1fr;}.wtf-ev-val{grid-column:3;margin-top:4px;flex-direction:row;align-items:center;gap:8px;text-align:left;}.wtf-ev-val .v-cap{order:2;}.tl-curve-zone{height:108px;}.tl-stage.mode-temp .tl-curve-zone{height:160px;}.tl-hour-ico{font-size:12px;}.tl-rain-track{height:34px;}.tl-stage.mode-hourly .tl-rain-track{height:44px;}.tl-rain-bar{width:4px;}.tl-hour-lbl{font-size:8px;}.wt-scrub-hud{gap:5px 10px;}}'
    + '@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;}}';

  function _renderHeader(isDemo, hazInfo, currentView) {
    var toggleHtml = '<span class="wtf-view-toggle" role="tablist" aria-label="View">'
      + '<button type="button" data-wtf-view="list" class="' + (currentView === 'list' ? 'active' : '') + '" role="tab" aria-selected="' + (currentView === 'list' ? 'true' : 'false') + '">📋 List</button>'
      + '<button type="button" data-wtf-view="timeline" class="' + (currentView === 'timeline' ? 'active' : '') + '" role="tab" aria-selected="' + (currentView === 'timeline' ? 'true' : 'false') + '">📈 Timeline</button>'
      + '</span>';
    var metaHtml = toggleHtml;
    if (isDemo) {
      metaHtml += '<span class="w-meta warning" data-bind="wt-demo-meta">' + _esc(_t('widget.forecast.demo.badge', 'Demo data')) + '</span>';
    } else if (hazInfo && hazInfo.count > 0) {
      metaHtml += '<button type="button" class="wt-haz-chip show ' + hazInfo.severity + '" data-wtf-haz-toggle="" aria-expanded="true" title="' + hazInfo.count + ' hazard' + (hazInfo.count > 1 ? 's' : '') + ' detected — tap to toggle">⚠️ ' + hazInfo.count + '</button>';
    }
    return window.BaseWidget.header('📊', _t('widget.title.weatherTimelineFull', 'Timeline'), '', {
      titleId: 'weather-timeline-full-title',
      i18nKey: 'widget.title.weatherTimelineFull',
      metaHtml: metaHtml,
      extraClass: 'wtf-head'
    });
  }

  // Condense the day-tab label (user request): "Day 1 · Fri, Aug 21" →
  // "D1 · Fri" so the tab row stays compact.
  function _condenseDayLabel(dateStr) {
    var s = String(dateStr || '');
    var m = s.match(/^(Day\s*\d+|D\d+)/i);
    var day = m ? m[1].replace(/\s+/g, ' ').replace(/^Day\s*/i, 'D') : s;
    var sep = s.indexOf('·');
    var rest = sep >= 0 ? s.slice(sep + 1).trim() : '';
    var wd = String(rest || '').match(/^[A-Za-z]{3}/);
    return day + (wd ? ' · ' + wd[0] : '');
  }

  function _renderDayTabs(multiDayData) {
    var html = '<div class="wtf-day-tabs" role="tablist" aria-label="Trekking Day">';
    var keys = Object.keys(multiDayData).filter(function (k) { return !multiDayData[k].quickTrip; });
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var d = multiDayData[k];
      var active = k === '1' ? ' active' : '';
      html += '<button type="button" class="wtf-day-tab' + active + '" data-day="' + _esc(k) + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '"><span class="day-dot"></span> ' + _esc(_condenseDayLabel(d.date)) + '</button>';
    }
    return html + '</div>';
  }

  function _renderHazardBanner(d) {
    var b = buildEvents(d);
    if (!b.hazards.length) return '';
    var sev = hazardSeverity(d);
    var items = '';
    for (var i = 0; i < b.hazards.length; i++) {
      // Wire each hazard item as a jump-to control: clicking it scrolls the
      // matching warn-row event into view (user request: hover/click a
      // hazard highlights or takes us to the hazard in the timeline).
      var hazIco = b.hazards[i].ico || '⚠️';
      var hazText = b.hazards[i].text || '';
      items += '<button type="button" class="h-item wtf-haz-jump" data-wtf-haz-ico="' + _esc(hazIco) + '" aria-label="Jump to ' + _esc(hazText.replace(/<[^>]+>/g, '')) + '"><span class="hi">' + hazIco + '</span><span>' + hazText + '</span></button>';
    }
    return '<div class="wtf-hazard-note ' + (sev === 'red' ? 'red' : '') + '"><span class="hi">⚠️</span><div><b>' + b.hazards.length + ' hazard' + (b.hazards.length > 1 ? 's' : '') + ' detected</b><div class="h-items" style="margin-top:3px;">' + items + '</div></div></div>';
  }

  function _notificationsPluginReady() {
    try {
      if (typeof window === 'undefined' || !window.NotificationCenter ||
          typeof window.NotificationCenter.scheduleEvent !== 'function') return false;
      return !window.localStorage || window.localStorage.getItem('plugin_notifications') !== 'false';
    } catch (_) { return true; }
  }

  function _eventAtMs(d, event) {
    if (event && typeof event.atMs === 'number' && isFinite(event.atMs)) return event.atMs;
    var base;
    try {
      var rawDate = d && (d.dateISO || d.dateMs || d.startDate || d.date);
      if (typeof rawDate === 'number') {
        base = new Date(rawDate);
      } else {
        var dateLabel = String(rawDate || '')
          .replace(/^(?:Day\\s+\\d+|Quick)\\s*[·•-]\\s*/i, '')
          .trim();
        if (!/\\b\\d{4}\\b/.test(dateLabel)) dateLabel += ' ' + new Date().getFullYear();
        base = new Date(Date.parse(dateLabel));
      }
      if (isNaN(base.getTime())) return NaN;
      var time = String(event && event.time || '').split(':');
      base.setHours(parseInt(time[0], 10) || 0, parseInt(time[1] || '0', 10) || 0, 0, 0);
      return base.getTime();
    } catch (_) { return NaN; }
  }

  function _eventNotificationId(d, event) {
    return 'weather-timeline|' + String(d && d.date || '') + '|' + String(event && event.time || '') + '|' + String(event && event.title || '');
  }

  function _renderEventNotifyButton(d, event) {
    if (!_notificationsPluginReady()) return '';
    var atMs = _eventAtMs(d, event);
    // Past events cannot be scheduled; don't offer a dead action.
    if (!isFinite(atMs) || atMs <= Date.now()) return '';
    var id = _eventNotificationId(d, event);
    var scheduled = false;
    try {
      scheduled = typeof window.NotificationCenter.isEventScheduled === 'function' &&
        window.NotificationCenter.isEventScheduled(id);
    } catch (_) {}
    var label = _t(scheduled ? 'weatherTimeline.notifyScheduled' : 'weatherTimeline.notifyAria',
      scheduled ? 'Reminder scheduled' : 'Create a reminder for this event');
    return '<button type="button" class="wtf-event-notify' + (scheduled ? ' scheduled' : '') + '"'
      + ' data-wtf-notify="1" data-wtf-notify-id="' + _esc(id) + '" data-wtf-notify-at="' + _esc(atMs) + '"'
      + ' data-wtf-notify-title="' + _esc(_t('weatherTimeline.notificationTitle', 'Trekking event reminder') + ': ' + event.title) + '"'
      + ' data-wtf-notify-body="' + _esc(String(d.date || '') + ' · ' + String(event.time || '') + ' — ' + String(event.sub || '')) + '"'
      + ' aria-label="' + _esc(label) + '" title="' + _esc(label) + '"'
      + ' aria-pressed="' + (scheduled ? 'true' : 'false') + '">' + (scheduled ? '✓' : '🔔') + '</button>';
  }

  function _renderEventList(d) {
    // User request: on the CURRENT day, past events are dropped and a
    // past depart recommendation re-pins to "Depart now" (never advise
    // departing in the past). Other days render their full list.
    var evs = _futureEvents(d);
    var lastPhase = null;
    var html = '';
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      var ph = phaseFor(e.time);
      if (ph.id !== lastPhase) {
        html += '<div class="wtf-phase-label">' + _esc(ph.label) + '</div>';
        lastPhase = ph.id;
      }
      var rowCls = ['wtf-event-row'];
      if (e.pin === 'depart') rowCls.push('pin-depart');
      if (e.pin === 'camp') rowCls.push('pin-camp');
      if (e.pin === 'return') rowCls.push('pin-return');
      if (e.warn) rowCls.push('warn-row');
      var dotCls = 'wtf-ev-dot ' + (e.warn ? 'warn' : (e.dot || 'cyan'));
      var valHtml = '';
      if (e.pill) {
        var pillCls = e.pill === 'start' ? 'start' : (e.pill === 'return' ? 'return' : 'camp');
        var pillTxt = e.pill === 'start' ? '▶ Start' : (e.pill === 'return' ? '🏁 Return' : '🏕 Camp');
        valHtml = '<span class="wtf-ev-pill ' + pillCls + '">' + pillTxt + '</span>';
      } else {
        var cap = e.cap ? '<span class="v-cap' + (e.warn ? ' warn-cap' : '') + '">' + _esc(e.cap) + '</span>' : '';
        var vCls = ['wtf-ev-val', e.cls || '', e.peakCrit ? 'peak-crit' : ''].filter(Boolean).join(' ');
        var valTxt = (e.val === '' || e.val == null) ? '—' : _esc(e.val);
        valHtml = '<span class="' + vCls + '">' + valTxt + cap + '</span>';
      }
      html += '<div class="' + rowCls.join(' ') + '">'
        + '<span class="wtf-ev-time">' + _esc(e.time) + '</span>'
        + '<span class="wtf-ev-rail"><span class="' + dotCls + '"></span></span>'
        + '<div class="wtf-ev-main">'
        +   '<span class="wtf-ev-ico" aria-hidden="true">' + _esc(e.ico) + '</span>'
        +   '<span class="wtf-ev-text">'
        +     '<span class="wtf-ev-title">' + _esc(e.title) + '</span>'
        +     '<div class="wtf-ev-sub">' + _esc(e.sub) + '</div>'
        +   '</span>'
        + '</div>'
        + valHtml
        + _renderEventNotifyButton(d, e)
        + '</div>';
    }
    return html;
  }

  // ── Scrollable multi-day list: all days stacked vertically with a
  // separator header per day. Day-tabs act as jump-to anchors that scroll
  // the corresponding day separator into view (user request).
  function _renderAllDaysList(multiDayData) {
    var keys = Object.keys(multiDayData);
    var html = '<div class="wtf-events-scroll">';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var d = multiDayData[k];
      // Day separator header — the scroll target for the jump-to tabs.
      var dayNum = parseInt(k, 10);
      var dayIco = d.quickTrip ? '⚡' : '📅';
      html += '<div class="wtf-day-sep" id="wtf-day-sep-' + _esc(k) + '" data-day="' + _esc(k) + '">'
        + '<span class="wtf-day-sep-ico" aria-hidden="true">' + dayIco + '</span>'
        + '<span class="wtf-day-sep-lbl"><b>' + _esc(d.date) + '</b></span>'
        + '</div>';
      html += _renderEventList(d);
    }
    return html + '</div>';
  }

  // ── Hazard jump-to: clicking a hazard item scrolls + highlights the
  // matching warn-row event in the scrollable list (user request).
  // Hovering a hazard item also highlights the matching rows (no scroll).
  function _findHazardRows(slotEl, ico) {
    var rows = slotEl.querySelectorAll('.wtf-event-row.warn-row');
    var hits = [];
    for (var i = 0; i < rows.length; i++) {
      var rowIco = rows[i].querySelector('.wtf-ev-ico');
      if (rowIco && rowIco.textContent === ico) hits.push(rows[i]);
    }
    // Fallback: any warn-row.
    if (!hits.length && rows.length) hits.push(rows[0]);
    return hits;
  }

  function _wireHazardJumps(slotEl) {
    var haz = slotEl.querySelector('#wtf-hazard');
    if (!haz || typeof haz.addEventListener !== 'function') return;
    haz.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      var btn = target && typeof target.closest === 'function'
        ? target.closest('[data-wtf-haz-ico]') : null;
      if (!btn) return;
      if (ev.preventDefault) ev.preventDefault();
      var ico = btn.getAttribute('data-wtf-haz-ico') || '';
      var hits = _findHazardRows(slotEl, ico);
      var hit = hits[0];
      if (hit && typeof hit.scrollIntoView === 'function') {
        try { hit.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
        hit.classList.add('wtf-haz-highlight');
        setTimeout(function () { hit.classList.remove('wtf-haz-highlight'); }, 3400);
      }
    });
    // Hover: highlight the matching rows without scrolling (user request:
    // "hover or click a hazard → highlight or take us to the hazard").
    haz.addEventListener('mouseover', function (ev) {
      var target = ev && ev.target;
      var btn = target && typeof target.closest === 'function'
        ? target.closest('[data-wtf-haz-ico]') : null;
      if (!btn) return;
      var ico = btn.getAttribute('data-wtf-haz-ico') || '';
      _findHazardRows(slotEl, ico).forEach(function (row) { row.classList.add('wtf-haz-hover'); });
    });
    haz.addEventListener('mouseout', function (ev) {
      var target = ev && ev.target;
      var btn = target && typeof target.closest === 'function'
        ? target.closest('[data-wtf-haz-ico]') : null;
      if (!btn) return;
      var ico = btn.getAttribute('data-wtf-haz-ico') || '';
      _findHazardRows(slotEl, ico).forEach(function (row) { row.classList.remove('wtf-haz-hover'); });
    });
  }

  // ── Timeline view — data-driven curve + aligned hourly strip ──
  function _wireEventNotifications(slotEl) {
    var events = slotEl.querySelector('#wtf-events');
    if (!events || typeof events.addEventListener !== 'function') return;
    events.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      var button = target && typeof target.closest === 'function'
        ? target.closest('[data-wtf-notify]') : null;
      if (!button) return;
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopPropagation) ev.stopPropagation();
      var nc = typeof window !== 'undefined' ? window.NotificationCenter : null;
      if (!nc || typeof nc.scheduleEvent !== 'function') return;
      var scheduled = nc.scheduleEvent({
        id: button.getAttribute('data-wtf-notify-id'),
        atMs: Number(button.getAttribute('data-wtf-notify-at')),
        title: button.getAttribute('data-wtf-notify-title'),
        body: button.getAttribute('data-wtf-notify-body'),
        icon: '⏰'
      });
      if (!scheduled) return;
      button.classList.add('scheduled');
      button.textContent = '✓';
      button.setAttribute('aria-pressed', 'true');
      var label = _t('weatherTimeline.notifyScheduled', 'Reminder scheduled');
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
    });
  }

  // ── Timeline view — data-driven curve + aligned hourly strip ──
  // Compute the visible x-range for a day. Full trips show 0-24h; quick
  // trips (no overnight) clip to the trek window (depart → return) padded by
  // 1h each side so the pins stay visible (user request: show only the trip
  // range, not the full 24h).
  function _visibleRange(d) {
    var startStr = d.departTime || '06:00';
    var endStr = d.quickTrip ? (d.returnTime || '19:00') : (d.campTime || '18:00');
    var sH = parseInt(String(startStr).split(':')[0], 10);
    var eH = parseInt(String(endStr).split(':')[0], 10);
    if (isNaN(sH) || isNaN(eH) || eH <= sH) return null; // full 24h
    var pad = 1;
    var lo = Math.max(0, sH - pad);
    var hi = Math.min(24, eH + pad + 1); // +1 so the end hour column is fully visible
    // Only clip if the window is meaningfully narrower than 24h (e.g. < 20h).
    if (hi - lo >= 23) return null;
    return { lo: lo, hi: hi, span: hi - lo };
  }

  // Planned depart time for the strip pin — on TODAY, if the planned
  // depart already passed, the pin reads the current time ("Depart now"
  // is the list row; the pin mirrors the same clamped clock).
  function _departPinTime(d) {
    if (_isTodayLabel(d && d.date) && _timeToMin(d.departTime) < _timeToMin(_nowHHMM())) {
      return _nowHHMM();
    }
    return d.departTime;
  }

  function _renderTimeline(d) {
    var path = buildTempPath(d);
    var dots = tempDots(d);
    var endTime = d.quickTrip ? d.returnTime : d.campTime;
    var bandLeft = timePct(d.departTime);
    var bandWidth = timePct(endTime) - bandLeft;
    // On a narrow band (e.g. the 2.5h quick trip) the centered label would
    // collide with the depart/return pins — drop it and let the pins speak.
    var showBandLabel = bandWidth >= 16;
    var bandLabel = d.quickTrip ? '🥾 Evening loop' : '🥾 Trekking window';

    var gridLines = '';
    var xLabels = '';
    for (var h = 0; h < 24; h += 2) {
      var pct = hourX(h) * 100;
      gridLines += '<span class="tl-gridline" style="left:' + pct.toFixed(1) + '%"></span>';
      xLabels += '<span class="tl-xlabel" style="left:' + pct.toFixed(1) + '%">' + (h < 10 ? '0' : '') + h + '</span>';
    }

    // Range clipping (user request): for a quick trip (narrow trek window)
    // wrap the curve-zone children in a clip container that shows only the
    // active hour range, rescaled to fill the stage width. Full-day trips
    // keep the original 0-24h layout (no wrapper). The wrapper stretches +
    // shifts (set in _renderTimelineView) so children KEEP their 0-100%
    // hourX-based positioning — the gridlines/x-labels below must therefore
    // use hourX(gh) inside the clip, never range-relative fractions.
    var rng = _visibleRange(d);
    var clipOpen = rng ? '<div class="tl-range-clip" data-range-lo="' + rng.lo + '" data-range-hi="' + rng.hi + '"><div class="tl-range-inner">' : '';
    var clipClose = rng ? '</div></div>' : '';
    // When clipping, grid lines + x-labels only render inside the range.
    if (rng) {
      gridLines = '';
      xLabels = '';
      for (var gh = rng.lo; gh < rng.hi; gh += 1) {
        var gpct = hourX(gh) * 100;
        gridLines += '<span class="tl-gridline" style="left:' + gpct.toFixed(1) + '%"></span>';
        xLabels += '<span class="tl-xlabel" style="left:' + gpct.toFixed(1) + '%">' + (gh < 10 ? '0' : '') + gh + '</span>';
      }
    }

    var html = '<div class="wtf-tl-body">'
      + '<div class="tl-stage mode-both' + (rng ? ' tl-range-clipped' : '') + '" id="wtf-tl-stage">'
      +   '<div class="tl-mode-menu">'
      +     '<button type="button" class="tl-mode-menu-btn" data-tl-mode-menu="" aria-haspopup="menu" aria-expanded="false" aria-label="' + _esc(_t('widget.weatherTimeline.modeAria', 'Timeline detail mode')) + '">⋯</button>'
      +     '<div class="tl-mode-pop" role="menu" hidden>'
      +       '<button type="button" role="menuitemradio" data-tl-mode="both" aria-checked="true" class="active">🟰 ' + _esc(_t('widget.weatherTimeline.modeBoth', 'Both')) + '</button>'
      +       '<button type="button" role="menuitemradio" data-tl-mode="hourly" aria-checked="false">💧 ' + _esc(_t('widget.weatherTimeline.modeHourly', 'Hourly')) + '</button>'
      +       '<button type="button" role="menuitemradio" data-tl-mode="temp" aria-checked="false">🌡️ ' + _esc(_t('widget.weatherTimeline.modeTemp', 'Temp')) + '</button>'
      +     '</div>'
      +   '</div>'
      +   '<div class="tl-curve-zone">'
      +     clipOpen
      +     '<svg viewBox="0 0 600 90" class="wt-svg-temp-curve" preserveAspectRatio="none" aria-hidden="true">'
      +       '<defs><linearGradient id="wtfTempGrad" x1="0" y1="0" x2="0" y2="1">'
      +         '<stop offset="0%" stop-color="rgba(245,158,11,0.45)"/><stop offset="60%" stop-color="rgba(6,182,212,0.2)"/><stop offset="100%" stop-color="rgba(56,189,248,0)"/></linearGradient></defs>'
      +       '<path d="' + path.area + '" fill="url(#wtfTempGrad)"></path>'
      +       '<path d="' + path.line + '" fill="none" stroke="var(--accent,#06b6d4)" stroke-width="2.5" stroke-linecap="round"></path>'
      +     '</svg>'
      +     '<div class="tl-gridlines">' + gridLines + '</div>'
      +     '<div class="wt-trek-window-band" id="wtf-trek-band">' + (showBandLabel ? '<span class="wt-trek-band-label">' + bandLabel + '</span>' : '') + '</div>'
      +     '<div class="wt-timeline-pin depart" id="wtf-pin-depart">🚀 ' + _esc(_departPinTime(d)) + '</div>'
      +     (d.quickTrip
          ? '<div class="wt-timeline-pin return" id="wtf-pin-return">🏁 ' + _esc(d.returnTime) + '</div>'
          : '<div class="wt-timeline-pin camp" id="wtf-pin-camp">⛺ ' + _esc(d.campTime) + '</div>')
      +     '<div class="tl-dot cold" id="wtf-dot-cold" style="left:' + dots.cold.x.toFixed(1) + '%;top:' + dots.cold.y.toFixed(1) + '%" title="Coldest: ' + dots.cold.temp + '°C"><span class="tl-dot-lbl">' + dots.cold.temp + '°</span></div>'
      +     '<div class="tl-dot hot" id="wtf-dot-hot" style="left:' + dots.hot.x.toFixed(1) + '%;top:' + dots.hot.y.toFixed(1) + '%" title="Hottest: ' + dots.hot.temp + '°C"><span class="tl-dot-lbl">' + dots.hot.temp + '°</span></div>'
      +     '<div class="tl-scrub" id="wtf-scrub"></div>'
      +     '<div class="tl-xaxis">' + xLabels + '</div>'
      +     clipClose
      +   '</div>'
      +   '<div class="tl-detail-strip" id="wtf-hourly-grid"></div>'
      +   '<div class="wt-scrub-hud">'
      +     '<span class="sh"><span class="sh-ico" aria-hidden="true">🌡️</span><strong id="wtf-sh-temp">--</strong></span>'
      +     '<span class="sh"><span class="sh-ico" aria-hidden="true">💧</span><strong id="wtf-sh-rain" style="color:var(--ice,#38bdf8)">--</strong></span>'
      +     '<span class="sh"><span class="sh-ico" aria-hidden="true">💨</span><strong id="wtf-sh-gust" style="color:var(--purple,#a855f7)">--</strong></span>'
      +     // User request: the time readout sits on the status row, to the
      +     // left of the DEPART/ON TRAIL badge.
      +     '<span class="sh sh-status"><span class="sh-ico" aria-hidden="true">🕒</span><strong class="sh-time-strong" id="wtf-sh-time">--:--</strong><span id="wtf-sh-status" class="card-badge cyan">ON TRAIL</span></span>'
      +   '</div>'
      + '</div>'
      + '</div>';

    return { html: html, bandLeft: bandLeft, bandWidth: bandWidth, endTime: endTime, d: d, path: path, dots: dots, rng: rng };
  }

  function _updateScrub(wrap, d, item, isDefault) {
    var hNum = parseInt(item.h, 10);
    var scrub = wrap.querySelector('#wtf-scrub');
    if (scrub) {
      // The scrub lives INSIDE .tl-range-inner when the stage is clipped, so
      // its left must stay in inner coordinates (hourX) — the wrapper's
      // stretch+shift does the range mapping (same rule as the gridlines).
      scrub.style.left = hourX(hNum).toFixed(1) + '%';
      scrub.classList.toggle('on', !isDefault);
    }
    function set(id, txt) { var el = wrap.querySelector('#' + id); if (el) el.textContent = txt; }
    set('wtf-sh-time', item.h + ':00');
    set('wtf-sh-temp', (item.t > 0 ? '+' : '') + item.t + '°C');
    set('wtf-sh-rain', item.r + '% · ' + (item.r / 10).toFixed(1) + ' mm/h');
    set('wtf-sh-gust', item.g + ' km/h');
    var shStatus = wrap.querySelector('#wtf-sh-status');
    if (shStatus) {
      var s = statusFor(d, item);
      shStatus.textContent = s.text;
      shStatus.className = s.cls;
    }
  }

  function _wireTimeline(slotEl, d) {
    var stage = slotEl.querySelector('#wtf-tl-stage');
    if (!stage) return;
    var hrs = fullHours(d);
    // Range clipping: when the stage is clipped, map the cursor fraction to
    // the visible [lo,hi] hour range instead of the full 0-23 scale.
    var rng = _visibleRange(d);
    var loH = rng ? rng.lo : 0;
    var spanH = rng ? rng.span : 24;

    // Detail-mode menu (⋯ button → popover with Both/Hourly/Temp).
    var menuBtn = slotEl.querySelector('[data-tl-mode-menu]');
    var pop = slotEl.querySelector('.tl-mode-pop');
    if (menuBtn && pop) {
      function closeMenu() {
        pop.setAttribute('hidden', '');
        menuBtn.setAttribute('aria-expanded', 'false');
      }
      menuBtn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var open = pop.getAttribute('hidden') == null;
        if (open) {
          pop.removeAttribute('hidden');
          menuBtn.setAttribute('aria-expanded', 'true');
        } else {
          closeMenu();
        }
      });
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('click', function (ev) {
          var tgt = ev && ev.target;
          if (tgt && typeof tgt.closest === 'function' && tgt.closest('.tl-mode-menu')) return;
          closeMenu();
        });
      }
      pop.addEventListener('click', function (ev) {
        var btn = ev && ev.target && typeof ev.target.closest === 'function'
          ? ev.target.closest('[data-tl-mode]') : null;
        if (!btn) return;
        var m = btn.getAttribute('data-tl-mode');
        if (!m) return;
        stage.classList.remove('mode-both', 'mode-hourly', 'mode-temp');
        stage.classList.add('mode-' + m);
        pop.querySelectorAll('[data-tl-mode]').forEach(function (b) {
          var on = b.getAttribute('data-tl-mode') === m;
          b.classList.toggle('active', on);
          b.setAttribute('aria-checked', on ? 'true' : 'false');
        });
        closeMenu();
      });
    }

    // Stage-wide scrub: moving the cursor anywhere across the stage scrubs
    // the curve + strip + HUD to the hour under the cursor.
    stage.addEventListener('mousemove', function (ev) {
      var rect = stage.getBoundingClientRect();
      if (!rect || !rect.width) return;
      var frac = (ev.clientX - rect.left) / rect.width;
      var idx = Math.max(loH, Math.min(loH + spanH - 1, loH + Math.round(frac * spanH - 0.5)));
      var cols = slotEl.querySelectorAll('.tl-hour');
      for (var ci = 0; ci < cols.length; ci++) cols[ci].classList.remove('active');
      if (cols[idx]) cols[idx].classList.add('active');
      _updateScrub(slotEl, d, hrs[idx], false);
    });
    stage.addEventListener('mouseleave', function () {
      var cols = slotEl.querySelectorAll('.tl-hour');
      for (var ci = 0; ci < cols.length; ci++) cols[ci].classList.remove('active');
      var dep = null;
      for (var i = 0; i < hrs.length; i++) { if (hrs[i].depart) { dep = hrs[i]; break; } }
      if (dep) _updateScrub(slotEl, d, dep, true);
    });

    // Default HUD state = the departure hour.
    var dep = null;
    for (var i = 0; i < hrs.length; i++) { if (hrs[i].depart) { dep = hrs[i]; break; } }
    if (dep) _updateScrub(slotEl, d, dep, true);
  }

  function _renderTimelineView(slotEl, d, currentView) {
    var tl = _renderTimeline(d);
    var view = slotEl.querySelector('#wtf-view-timeline');
    view.innerHTML = tl.html;

    // Range clipping (quick trips): stretch + shift the inner wrapper so the
    // active hour sub-range fills the stage. The children keep their 0-100%
    // hourX-based positioning; the transform exposes only [lo,hi].
    //   inner width  = 24/span × 100%  (the full 24h scale stretched to span)
    //   translateX   = -(lo/span) × 100%
    // A child at hourX(h) lands at stage (h-lo)/span — matches the clipped
    // hourly strip columns below.
    if (tl.rng) {
      var inner = view.querySelector('.tl-range-inner');
      if (inner) {
        var span = tl.rng.span;
        inner.style.width = ((24 / span) * 100).toFixed(2) + '%';
        inner.style.transform = 'translateX(' + (-(tl.rng.lo / span) * 100).toFixed(2) + '%)';
      }
    }

    var band = view.querySelector('#wtf-trek-band');
    if (band) { band.style.left = tl.bandLeft.toFixed(1) + '%'; band.style.width = Math.max(0, tl.bandWidth).toFixed(1) + '%'; }
    var pinD = view.querySelector('#wtf-pin-depart');
    if (pinD) pinD.style.left = tl.bandLeft.toFixed(1) + '%';
    var pinE = view.querySelector(d.quickTrip ? '#wtf-pin-return' : '#wtf-pin-camp');
    if (pinE) {
      pinE.style.left = timePct(tl.endTime).toFixed(1) + '%';
      // Keep the end pin clear of the floating mode menu (top-right): if it
      // would land underneath, drop it below the menu row.
      var sw = (view.querySelector('.tl-stage') || {}).clientWidth || 0;
      if (sw > 0 && (timePct(tl.endTime) / 100) * sw + 36 > sw - 56) pinE.style.top = '34px';
    }

    renderHourlyGrid(view.querySelector('#wtf-hourly-grid'), d);
    // Range clipping for the hourly strip: hide columns outside the visible
    // [lo,hi] window so the strip matches the clipped curve (quick trips).
    if (tl.rng) {
      var grid = view.querySelector('#wtf-hourly-grid');
      if (grid) {
        grid.style.gridTemplateColumns = 'repeat(' + tl.rng.span + ', minmax(0, 1fr))';
        var cols = grid.children || grid._children || [];
        for (var ci = 0; ci < cols.length; ci++) {
          if (cols[ci] && cols[ci].style) {
            cols[ci].style.display = (ci >= tl.rng.lo && ci < tl.rng.hi) ? '' : 'none';
          }
        }
      }
    }
    _wireTimeline(slotEl, d);
  }

  function mountWeatherTimelineFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    var multiDayData = _resolveMultiDayData(props);
    var isDemo = _isDemoMode();

    var hazInfo = null;
    if (!isDemo) {
      var b = buildEvents(multiDayData[1] || DEFAULT_MULTI_DAY[1]);
      if (b.hazards.length) {
        hazInfo = { count: b.hazards.length, severity: hazardSeverity(multiDayData[1] || DEFAULT_MULTI_DAY[1]) };
      }
    }

    var currentView = 'list';
    var currentDay = '1';
    var headerHtml = _renderHeader(isDemo, hazInfo, currentView);
    var bodyHtml = '<div class="wtf-body">'
      + _renderDayTabs(multiDayData)
      + '<div id="wtf-view-list">'
      // Demo parity with the mini widget: demo data never surfaces the
      // hazard banner — the gold Demo data badge replaces it.
      +   '<div id="wtf-hazard" style="margin-bottom:8px;">' + (isDemo ? '' : _renderHazardBanner(multiDayData[1] || DEFAULT_MULTI_DAY[1])) + '</div>'
      // Scrollable multi-day list: all days stack vertically with a
      // separator header per day; day-tabs jump-to the separator.
      +   '<div class="wtf-event-list" id="wtf-events">' + _renderAllDaysList(multiDayData) + '</div>'
      + '</div>'
      + '<div id="wtf-view-timeline" style="display:none;"></div>'
      + '</div>';

    var fullHtml = '<style>' + WTF_CSS + '</style>';
    if (window.BaseWidget && typeof window.BaseWidget.container === 'function') {
      fullHtml += window.BaseWidget.container(headerHtml + bodyHtml, 'weather-timeline-full-widget', {
        labelledBy: 'weather-timeline-full-title'
      });
    } else {
      fullHtml += '<div class="widget weather-timeline-full-widget" role="region" aria-labelledby="weather-timeline-full-title">'
        + headerHtml + bodyHtml + '</div>';
    }
    slotEl.innerHTML = fullHtml;

    if (isDemo) _wireDemoBadge(slotEl);
    _wireEventNotifications(slotEl);
    _wireHazardJumps(slotEl);

    // ── Day tabs: jump-to the day separator in the scrollable list ──
    // (user request: day-tabs became a jump-to control, not a single-day
    // switcher). The list view stacks ALL days; clicking a tab scrolls the
    // matching #wtf-day-sep-<day> into view and re-renders the timeline view
    // (curve is per-day) + the hazard banner for that day.
    var tabBtns = slotEl.querySelectorAll('.wtf-day-tab');
    tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        tabBtns.forEach(function (b) {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        var dayNum = btn.getAttribute('data-day') || '1';
        currentDay = dayNum;
        var d = multiDayData[dayNum] || DEFAULT_MULTI_DAY[1];
        var haz = slotEl.querySelector('#wtf-hazard');
        if (haz) haz.innerHTML = isDemo ? '' : _renderHazardBanner(d);
        // Jump-to: scroll the day separator into view (smooth).
        var sep = slotEl.querySelector('#wtf-day-sep-' + dayNum);
        if (sep && typeof sep.scrollIntoView === 'function') {
          try { sep.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
        }
        if (currentView === 'timeline') _renderTimelineView(slotEl, d, currentView);
      });
    });

    // ── Scroll-spy: as the user scrolls into a new day, sync the active
    // day tab (user request). The tab stays a jump-to control; this only
    // mirrors the current day's separator position.
    var eventsScroll = slotEl.querySelector('.wtf-events-scroll');
    if (eventsScroll && typeof eventsScroll.addEventListener === 'function' && tabBtns.length) {
      var dayKeys = Object.keys(multiDayData).filter(function (k) { return !multiDayData[k].quickTrip; });
      eventsScroll.addEventListener('scroll', function () {
        var top = eventsScroll.scrollTop;
        var current = dayKeys[0] || '1';
        for (var i = 0; i < dayKeys.length; i++) {
          var sep = slotEl.querySelector('#wtf-day-sep-' + dayKeys[i]);
          if (sep && sep.offsetTop <= top + 8) current = dayKeys[i];
        }
        tabBtns.forEach(function (b) {
          var on = b.getAttribute('data-day') === current;
          b.classList.toggle('active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
      });
    }

    // ── View toggle: List ⇄ Timeline ──
    var toggleBtns = slotEl.querySelectorAll('.wtf-view-toggle button');
    toggleBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var v = btn.getAttribute('data-wtf-view') || 'list';
        if (v === currentView) return;
        currentView = v;
        toggleBtns.forEach(function (b) {
          var on = b.getAttribute('data-wtf-view') === v;
          b.classList.toggle('active', on);
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        var listView = slotEl.querySelector('#wtf-view-list');
        var tlView = slotEl.querySelector('#wtf-view-timeline');
        var isList = v === 'list';
        if (listView) listView.style.display = isList ? '' : 'none';
        if (tlView) tlView.style.display = isList ? 'none' : '';
        if (!isList) {
          var d = multiDayData[currentDay] || DEFAULT_MULTI_DAY[1];
          _renderTimelineView(slotEl, d, currentView);
        }
      });
    });

    // ── Hazard chip: toggle the banner ──
    var hazChip = slotEl.querySelector('[data-wtf-haz-toggle]');
    if (hazChip) {
      hazChip.addEventListener('click', function () {
        var expanded = hazChip.getAttribute('aria-expanded') === 'true';
        hazChip.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        var banner = slotEl.querySelector('#wtf-hazard');
        if (banner) banner.style.display = expanded ? 'none' : '';
      });
    }
  }

  function unmountWeatherTimelineFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  // ── Window + registry wiring ──────────────────────────────────
  if (typeof window !== 'undefined') {
    window.mountWeatherTimelineFull = mountWeatherTimelineFull;
    window.unmountWeatherTimelineFull = unmountWeatherTimelineFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('WeatherTimelineFull', {
        mount: mountWeatherTimelineFull,
        unmount: unmountWeatherTimelineFull
      });
    }
    if (window.WidgetRegistry && typeof window.WidgetRegistry.registerMeta === 'function') {
      window.WidgetRegistry.registerMeta('WeatherTimelineFull', {
        label: 'Timeline', icon: '📊', accent: '#38bdf8',
        category: 'cond', type: 'grid',
        desc: 'Full trekking timeline — key events, temperature curve, rain & wind.',
        pluginId: 'weather'
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountWeatherTimelineFull, unmountWeatherTimelineFull };
