/**
 * WeatherTimelineFullWidget.mjs — 24h Trekking Timeline (Standard / right panel).
 * =================================================================================
 * Belongs to the Weather plugin. This is the STANDARD variant of the v3 design
 * (proposal/weather-timeline-v3-list-mockup.html): the full list ⇄ timeline
 * surface shown in the right inspector panel when the dashboard widget is
 * clicked (globalOpenWidgetFullPanel('WeatherTimeline') → WeatherTimelineFull).
 *
 *   - Header: full-width Timeline ⇄ Graph view toggle + hazard chip + demo badge
 *   - Day tabs (quick-trip scenario stays in the data but its tab is hidden —
 *     user request: "take that button outside")
 *   - List view: hazard banner + chronologically sorted event list anchored by
 *     a time rail (phase labels, type-colored dots, values / Start·Camp pills)
 *   - Timeline view: data-driven temperature curve (from the same 24h series
 *     as the strip, so they always line up) + trek-window band + pins + cold/hot
 *     dots + an aligned hourly strip + scrub HUD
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
  _filterPastDays,
  _futureEvents
} from '/js/widgets/WeatherTimelineWidget.mjs';
// Shared canonical hazard action CARD kit (same cards as the forecast
// surfaces): the banner hazard list renders the fcf-haz-card markup + wires
// the Remind / Add-to-calendar actions, so all three weather surfaces share
// one hazard-card implementation (user request).
import {
  WEATHER_HAZARD_CARD_CSS,
  weatherHazardListHtml,
  wireWeatherHazardCards
} from '/js/widgets/WeatherHazardCard.mjs';

  'use strict';

  // Stroke SVG icon set (tinted via currentColor). Used to replace emoji
  // chrome so icons read crisply at small sizes and follow theme tint.
  function _svg(paths, cls, vb) {
    return '<svg class="wtf-svg' + (cls ? ' ' + cls : '') + '" viewBox="' + (vb || '0 0 24 24') + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths + '</svg>';
  }
  var WTF_ICONS = {
    list: _svg('<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>'),
    graph: _svg('<polyline points="4 18 9 11 13 14 20 6"/><polyline points="16 6 20 6 20 10"/>'),
    hazard: _svg('<path d="M12 3.5 2.8 19.5a1 1 0 0 0 .87 1.5h16.66a1 1 0 0 0 .87-1.5L12 3.5z"/><path d="M12 9v5"/><path d="M12 17h.01"/>'),
    depart: _svg('<path d="M14 4h6v6"/><path d="M10 14 20 4"/><path d="M20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5"/>'),
    sun: _svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M2 12h2.5M19.5 12H22M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77"/>'),
    sunrise: _svg('<path d="M12 3v5"/><path d="m8 6 4-4 4 4"/><path d="M4 18h16"/><path d="M6.5 18a5.5 5.5 0 0 1 11 0"/>'),
    sunset: _svg('<path d="M12 13V8"/><path d="m8 10 4 4 4-4"/><path d="M4 18h16"/><path d="M6.5 18a5.5 5.5 0 0 1 11 0"/>'),
    rain: _svg('<path d="M7 15a4 4 0 0 1 .5-7.97A5.5 5.5 0 0 1 18 8.5a3.5 3.5 0 0 1-.5 6.97"/><path d="M8 19v2M12 17v4M16 19v2"/>'),
    cold: _svg('<path d="M12 2v20"/><path d="m4.93 4.93 14.14 14.14"/><path d="M2 12h20"/><path d="m19.07 4.93-14.14 14.14"/><path d="m9 5 3 3 3-3"/><path d="m9 19 3-3 3 3"/>'),
    hot: _svg('<path d="M14 14.76V5a2 2 0 1 0-4 0v9.76a4 4 0 1 0 4 0z"/>'),
    wind: _svg('<path d="M3 8h10.5a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 12h14.5a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 16h8.5a2 2 0 1 1-2 2"/>'),
    water: _svg('<path d="M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3z"/>'),
    clock: _svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    calendar: _svg('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
    camp: _svg('<path d="M3 20 12 4l9 16"/><path d="M7.5 20 12 12l4.5 8"/>'),
    flag: _svg('<path d="M5 21V4"/><path d="M5 4h11l-2.5 3.5L16 11H5"/>'),
    bell: _svg('<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 7h18s-3 0-3-7"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>'),
    bolt: _svg('<polygon points="13 2 4 14 11 14 10 22 20 10 13 10 13 2"/>'),
    moon: _svg('<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z"/>'),
    partly: _svg('<path d="M12 3v2"/><path d="m5.2 5.2 1.4 1.4"/><path d="M3 12h2"/><circle cx="11" cy="11" r="3.5"/><path d="M7 18a4 4 0 0 1 .5-7.97A5.5 5.5 0 0 1 18 11.5a3.5 3.5 0 0 1-.5 6.5H7z"/>'),
    start: _svg('<path d="M7 4.5v15l11-7.5z" fill="currentColor" stroke="none"/>')
  };
  // Map event/semantic emoji (from buildEvents, phase labels, UI chrome) to
  // stroke SVGs. Unknown emoji fall back to the original glyph.
  var _ICO_MAP = {
    '🚀': WTF_ICONS.depart,
    '🥶': WTF_ICONS.cold,
    '☀️': WTF_ICONS.sun,
    '🌤️': WTF_ICONS.partly,
    '🌅': WTF_ICONS.sunrise,
    '🌇': WTF_ICONS.sunset,
    '🌙': WTF_ICONS.moon,
    '🏁': WTF_ICONS.flag,
    '⛺': WTF_ICONS.camp,
    '⚠️': WTF_ICONS.hazard,
    '⚡': WTF_ICONS.bolt,
    '📅': WTF_ICONS.calendar,
    '🌧️': WTF_ICONS.rain,
    '💧': WTF_ICONS.water,
    '💨': WTF_ICONS.wind,
    '🥵': WTF_ICONS.hot,
    '🕒': WTF_ICONS.clock,
    '🔔': WTF_ICONS.bell,
    '📋': WTF_ICONS.list,
    '📈': WTF_ICONS.graph
  };
  function _icoSvg(emoji, cls) {
    var s = String(emoji || '').trim();
    var base = _ICO_MAP[s] || _esc(s);
    if (!cls) return base;
    // inject extra class on the root svg when mapped
    if (_ICO_MAP[s]) return base.replace('class="wtf-svg', 'class="wtf-svg ' + cls);
    return '<span class="' + _esc(cls) + '">' + base + '</span>';
  }
  function _labelWithSvg(label) {
    var s = String(label || '');
    var m = s.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u);
    if (m && _ICO_MAP[m[1]]) return _icoSvg(m[1], 'wtf-inline-ico') + ' ' + _esc(s.slice(m[0].length));
    return _esc(s);
  }

  var WTF_CSS = ''
  // Fill the sheet body (rail-sheet-body is flex:1 with a definite height),
  // so the widget grows to the sheet's bottom edge instead of
  // leaving a fixed-height block with dead space below it (user request).
  // Same height:100% pattern as ActiveTripFullWidget.
  + '.weather-timeline-full-widget{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--text-primary,#f8fafc);display:flex;flex-direction:column;height:100%;}'
  + '.wtf-body{display:flex;flex-direction:column;gap:12px;flex:1;min-height:0;}'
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
    // ── View toggle (Timeline ⇄ Graph) — spans the full header width ──
    // Titleless header (user request): the emoji + title are gone, so the
    // toggle grows (flex:1 1 auto) to use the whole available width; the
    // two buttons split that width evenly. The region keeps its accessible
    // name via the visually-hidden .wtf-sr-title span (aria-labelledby).
    + '.wtf-sr-title{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}'
    + '.wtf-view-toggle{display:flex;border-radius:7px;border:1px solid var(--border-strong,rgba(255,255,255,0.13));background:rgba(255,255,255,0.03);overflow:hidden;flex:1 1 auto;min-width:0;margin:0;}'
    + '.wtf-view-toggle button{border:none;background:transparent;color:var(--text-secondary,#94a3b8);font-family:Inter,sans-serif;font-size:10.5px;font-weight:700;padding:5px 11px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;transition:all 0.15s ease;width:auto;margin:0;flex:1 1 auto;min-width:0;box-sizing:border-box;}'
    + '.wtf-view-toggle button:hover{background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);}'
    + '.wtf-view-toggle button.active{background:rgba(6,182,212,0.16);color:var(--accent,#06b6d4);box-shadow:inset 0 0 0 1px rgba(6,182,212,0.3);}'
    + '.wtf-view-toggle button:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px;}'
    // ── Row filter popover (⋯ trigger) — show/hide event categories ──
    // Collapsed into a single ⋯ button to save vertical space (user
    // request); the four toggles live in a popover menu.
    + '.wtf-filters{position:relative;display:flex;align-items:center;flex-shrink:0;padding:0;}'
    + '.wtf-filters-trigger{display:inline-flex;align-items:center;justify-content:center;min-width:26px;min-height:22px;padding:0 8px;border-radius:7px;border:1px solid var(--border-strong,rgba(255,255,255,0.13));background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-size:13px;line-height:1;cursor:pointer;width:auto;margin:0;box-sizing:border-box;transition:all 0.15s ease;}'
    + '.wtf-filters-trigger:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc);}'
    + '.wtf-filters-trigger[aria-expanded="true"]{background:rgba(6,182,212,0.14);border-color:rgba(6,182,212,0.4);color:var(--accent,#06b6d4);}'
    + '.wtf-filters-trigger:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wtf-filters-pop{position:absolute;top:calc(100% + 4px);right:0;z-index:12;display:flex;flex-direction:column;gap:4px;min-width:180px;padding:6px;border:1px solid rgba(6,182,212,0.35);border-radius:10px;background:#0d1526;box-shadow:0 12px 30px rgba(0,0,0,0.45);}'
    + '.wtf-filters-pop[hidden]{display:none;}'
    + '.wtf-filter-pill{display:inline-flex;align-items:center;gap:8px;width:100%;padding:7px 9px;border-radius:8px;font-size:10.5px;font-weight:700;font-family:Inter,sans-serif;cursor:pointer;background:rgba(255,255,255,0.02);border:1px solid transparent;color:var(--text-secondary,#94a3b8);margin:0;box-sizing:border-box;text-align:left;transition:all 0.15s ease;}'
    + '.wtf-filter-pill.on{color:var(--text-primary,#f8fafc);background:rgba(6,182,212,0.10);border-color:rgba(6,182,212,0.22);}'
    + '.wtf-filter-pill:not(.on){opacity:0.7;}'
    + '.wtf-filter-pill:hover{background:rgba(255,255,255,0.06);color:var(--text-primary,#f8fafc);}'
    + '.wtf-filter-pill:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.wtf-filter-check{width:14px;height:14px;border-radius:4px;border:1.5px solid rgba(148,163,184,0.55);display:inline-flex;align-items:center;justify-content:center;flex:0 0 14px;color:transparent;font-size:10px;line-height:1;background:rgba(255,255,255,0.02);transition:all 0.15s ease;}'
    + '.wtf-filter-pill.on .wtf-filter-check{background:rgba(6,182,212,0.22);border-color:rgba(6,182,212,0.7);color:var(--accent,#06b6d4);}'
    + '.wtf-filter-pill.on .wtf-filter-check::before{content:"";width:8px;height:8px;display:block;background:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 16 16\' fill=\'none\' stroke=\'black\' stroke-width=\'2.4\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'M3.5 8.5l3 3 6-7\'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 16 16\' fill=\'none\' stroke=\'black\' stroke-width=\'2.4\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3E%3Cpath d=\'M3.5 8.5l3 3 6-7\'/%3E%3C/svg%3E") center/contain no-repeat;}'
    + '.wtf-filter-pill > span[aria-hidden="true"]{font-size:12px;line-height:1;display:inline-flex;align-items:center;justify-content:center;color:currentColor;}'
    + '.wtf-svg{width:1em;height:1em;display:block;flex-shrink:0;}'
    + '.wtf-inline-ico{width:1.05em;height:1.05em;display:inline-block;vertical-align:-0.15em;}'
    + '.wtf-view-toggle .wtf-svg,.wtf-filter-pill .wtf-svg,.wt-haz-chip .wtf-svg,.wtf-day-sep-ico .wtf-svg{width:14px;height:14px;}'
    + '.wtf-ev-ico .wtf-svg{width:18px;height:18px;}'
    + '.tl-hour-ico .wtf-svg{width:14px;height:14px;}'
    + '.sh-ico .wtf-svg{width:14px;height:14px;}'
    + '.wt-timeline-pin .wtf-svg{width:12px;height:12px;}'
    + '.wtf-pop-act .wtf-svg{width:14px;height:14px;}'
    + '.wtf-ev-ico svg{width:18px;height:18px;display:block;}'
    // ── Hazard chip (header) + banner ──
    + '.wt-haz-chip{display:none;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.4px;text-transform:uppercase;cursor:pointer;border:1px solid transparent;background:transparent;width:auto;margin:0;box-sizing:border-box;flex-shrink:0;transition:filter 0.15s ease,opacity 0.15s ease,box-shadow 0.15s ease;}'
    + '.wt-haz-chip.show{display:inline-flex;}'
    + '.wt-haz-chip.yellow{color:var(--warning,#f59e0b);background:rgba(245,158,11,0.12);border-color:rgba(245,158,11,0.35);}'
    + '.wt-haz-chip.red{color:var(--critical,#ef4444);background:rgba(239,68,68,0.12);border-color:rgba(239,68,68,0.35);box-shadow:0 0 12px rgba(239,68,68,0.25);}'
    + '.wt-haz-chip:hover{filter:brightness(1.18);}'
    + '.wt-haz-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wt-haz-chip[aria-expanded="false"]{opacity:0.55;box-shadow:none;}'
    // The note is now a slim summary label above the canonical action cards
    // (the amber panel + inline chips are gone): the cards themselves carry
    // the severity color, so the label stays quiet and only tints its count
    // text by the day's worst severity.
    + '.wtf-hazard-note{display:flex;align-items:center;gap:6px;margin:0;font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8);letter-spacing:0.1px;}'
    + '.wtf-hazard-note.red b{color:var(--critical,#ef4444);}'
    + '.wtf-hazard-note .hi{font-size:13px;flex-shrink:0;line-height:1;display:inline-flex;color:var(--warning,#f59e0b);filter:drop-shadow(0 0 6px rgba(245,158,11,0.35));}'
    + '.wtf-hazard-note .hi .wtf-svg{width:14px;height:14px;}'
    + '.wtf-hazard-note.red .hi{color:var(--critical,#ef4444);filter:drop-shadow(0 0 6px rgba(239,68,68,0.4));}'
    + '.wtf-hazard-note b{color:var(--warning,#f59e0b);}'
    // Canonical hazard action cards (user request): the banner hazard list is
    // the SHARED fcf-haz-card markup (same cards as the forecast surfaces),
    // so its chrome ships from WEATHER_HAZARD_CARD_CSS. Each card sits in a
    // .wtf-haz-zone that keeps the hazard icon (data-wtf-haz-ico) for the
    // jump-to-row highlight; the zone div is invisible (no box of its own).
    + '.wtf-hazard-cards{display:flex;flex-direction:column;gap:6px;margin-top:7px;min-width:0;}'
    + '.wtf-haz-zone{display:flex;flex-direction:column;min-width:0;}'
    + WEATHER_HAZARD_CARD_CSS
    + '.wtf-event-row.wtf-haz-highlight{outline:2px solid var(--warning,#f59e0b);outline-offset:1px;box-shadow:0 0 12px rgba(245,158,11,0.35);animation:wtf-haz-flash 1.6s ease-in-out 2;}'
    + '@keyframes wtf-haz-flash{0%,100%{outline-color:var(--warning,#f59e0b);}50%{outline-color:transparent;}}'
    + '.wtf-event-row.wtf-haz-hover{outline:1px solid rgba(245,158,11,0.45);background:rgba(245,158,11,0.06);}'
    // ── v3 Key Events List — chronologically anchored by a time rail ──
    // Scrollable multi-day column: all days stack vertically with a
    // separator header between them; day-tabs act as jump-to anchors.
  + '.wtf-event-list{display:flex;flex-direction:column;gap:3px;max-height:none;flex:1;min-height:0;}'
  // The events list is the widget's internal scroll region: it grows with
  // the sheet (no fixed 560px cap) and scrolls only when the content is
  // taller than the available body space above the sheet's meta strip.
  + '.wtf-events-scroll{flex:1;min-height:0;overflow-y:auto;scroll-behavior:smooth;scrollbar-width:thin;-webkit-overflow-scrolling:touch;padding-right:2px;}'
    // Day separator = a real section chip (bg + rounded corners + border)
    // so a new day reads as a day section while scrolling (user request),
    // not just a hairline.
    + '.wtf-day-sep{display:flex;align-items:center;gap:10px;margin:16px 0 8px;padding:7px 12px;background:rgba(255,255,255,0.045);border:1px solid var(--border-strong,rgba(255,255,255,0.13));border-radius:var(--radius-sm,8px);scroll-margin-top:8px;}'
    + '.wtf-day-sep:first-child{margin-top:0;}'
    + '.wtf-day-sep-ico{font-size:15px;line-height:1;display:inline-flex;align-items:center;color:var(--accent,#06b6d4);}'
    + '.wtf-day-sep-lbl{font-size:12px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.3px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);}'
    + '.wtf-day-sep-lbl b{color:var(--text-primary,#f8fafc);}'
    + '.wtf-phase-label{display:flex;align-items:center;gap:8px;margin:7px 2px 3px;font-size:10px;font-weight:800;letter-spacing:0.9px;text-transform:uppercase;color:var(--text-tertiary,#64748b);}'
    + '.wtf-phase-label:first-child{margin-top:0;}'
    + '.wtf-phase-label::after{content:\'\';flex:1;height:1px;background:var(--border-mockup,rgba(255,255,255,0.08));}'
    + '.wtf-event-row{display:grid;grid-template-columns:52px 20px 1fr auto;align-items:center;gap:10px;padding:8px 10px;border-radius:var(--radius-sm,8px);border:1px solid transparent;background:rgba(255,255,255,0.015);transition:border-color 0.15s ease,background 0.15s ease;position:relative;}'
    + '.wtf-event-row:hover{border-color:var(--border-strong,rgba(255,255,255,0.13));background:rgba(255,255,255,0.03);}'
    // ── Row hover popover: Remind me (notifications plugin) + Add to calendar ──
    // Shown on row hover / focus-within (keyboard users reach it through the
    // popover's buttons). The remind action only renders when the
    // notifications plugin is enabled (user request); calendar is always
    // offered for future events.
    + '.wtf-row-pop{position:absolute;top:calc(100% + 4px);right:8px;z-index:12;display:none;flex-direction:column;gap:4px;min-width:168px;padding:6px;border:1px solid rgba(6,182,212,0.35);border-radius:10px;background:#0d1526;box-shadow:0 12px 30px rgba(0,0,0,0.45);}'
    + '.wtf-event-row:hover .wtf-row-pop,.wtf-event-row:focus-within .wtf-row-pop{display:flex;}'
    + '.wtf-pop-act{display:inline-flex;align-items:center;gap:7px;width:100%;padding:7px 9px;border:none;border-radius:7px;background:transparent;color:var(--text-secondary,#94a3b8);font-family:Inter,sans-serif;font-size:11px;font-weight:700;text-align:left;cursor:pointer;box-sizing:border-box;margin:0;}'
    + '.wtf-pop-act:hover{background:rgba(6,182,212,0.12);color:var(--text-primary,#f8fafc);}'
    + '.wtf-pop-act:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.wtf-pop-act.scheduled{color:var(--success,#10b981);}'
    + '.wtf-event-row.pin-depart{background:linear-gradient(90deg,rgba(16,185,129,0.12) 0%,transparent 65%);}'
    + '.wtf-event-row.pin-camp{background:linear-gradient(90deg,rgba(168,85,247,0.12) 0%,transparent 65%);}'
    + '.wtf-event-row.pin-return{background:linear-gradient(90deg,rgba(16,185,129,0.12) 0%,transparent 65%);}'
    + '.wtf-event-row.warn-row{background:linear-gradient(90deg,rgba(245,158,11,0.12) 0%,transparent 65%);}'
    + '.wtf-event-row.warn-row-red{background:linear-gradient(90deg,rgba(239,68,68,0.16) 0%,transparent 65%);}'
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
    + '.wtf-ev-dot.warn{background:var(--warning,#f59e0b);box-shadow:0 0 8px rgba(245,158,11,0.7);}'
    + '.wtf-ev-dot.warn-red{background:var(--critical,#ef4444);box-shadow:0 0 10px rgba(239,68,68,0.8);animation:wtf-warn-pulse 2.4s ease-in-out infinite;}'
    + '@keyframes wtf-warn-pulse{0%,100%{box-shadow:0 0 6px rgba(239,68,68,0.5);}50%{box-shadow:0 0 13px rgba(239,68,68,0.95);}}'
    + '.wtf-ev-main{min-width:0;display:flex;align-items:center;gap:8px;}'
    + '.wtf-ev-ico{font-size:17px;line-height:1;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;color:var(--text-secondary,#94a3b8);filter:drop-shadow(0 2px 4px rgba(0,0,0,0.35));}'
    + '.wtf-event-row.pin-depart .wtf-ev-ico,.wtf-event-row.pin-return .wtf-ev-ico{color:var(--success,#10b981);}'
    + '.wtf-event-row.pin-camp .wtf-ev-ico{color:var(--purple,#a855f7);}'
    + '.wtf-event-row.warn-row .wtf-ev-ico{color:var(--warning,#f59e0b);}'
    + '.wtf-event-row.warn-row-red .wtf-ev-ico{color:var(--critical,#ef4444);}'
    + '.wtf-ev-text{min-width:0;}'
    + '.wtf-ev-title{font-size:13px;font-weight:600;color:var(--text-primary,#f8fafc);line-height:1.3;}'
    + '.wtf-ev-sub{font-size:11px;color:var(--text-tertiary,#64748b);margin-top:1px;line-height:1.35;}'
    + '.wtf-event-row.pin-depart .wtf-ev-sub{color:rgba(16,185,129,0.75);}'
    + '.wtf-event-row.pin-camp .wtf-ev-sub{color:rgba(168,85,247,0.75);}'
    + '.wtf-event-row.pin-return .wtf-ev-sub{color:rgba(16,185,129,0.75);}'
    + '.wtf-event-row.warn-row .wtf-ev-sub{color:rgba(245,158,11,0.7);}'
    + '.wtf-event-row.warn-row-red .wtf-ev-sub{color:rgba(239,68,68,0.75);}'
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
    + '.wtf-ev-pill .wtf-svg{width:12px;height:12px;}'
    + '.wtf-ev-pill.start{color:var(--success,#10b981);background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);}'
    + '.wtf-ev-pill.camp{color:var(--purple,#a855f7);background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.35);}'
    + '.wtf-ev-pill.return{color:var(--success,#10b981);background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);}'
    // ── Timeline view — data-driven temp curve + aligned hourly strip ──
    + '.wtf-tl-body{display:flex;flex-direction:column;gap:8px;}'
  // View wrappers share the remaining body height; the timeline view scrolls
  // internally when its content is taller than the sheet (the list view
  // scrolls in .wtf-events-scroll instead).
  + '#wtf-view-list{flex:1;display:flex;flex-direction:column;min-height:0;}'
  + '#wtf-view-timeline{flex:1;min-height:0;overflow-y:auto;}'
    // User request: the ⋯ detail-mode menu (Both/Hourly/Temp) was removed —
    // the stage always shows the combined Both view (curve + hourly strip).
    + '.tl-stage{position:relative;background:linear-gradient(180deg,rgba(255,255,255,0.05) 0%,rgba(255,255,255,0.015) 100%),var(--bg-elevated,#162033);border:1px solid var(--border-strong,rgba(255,255,255,0.13));border-radius:var(--radius,12px);padding:12px 12px 10px;overflow:hidden;}'
    + '.tl-curve-zone{position:relative;height:140px;}'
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
    + '.wt-timeline-pin{position:absolute;top:6px;transform:translateX(-50%);font-size:10.5px;font-weight:800;font-family:var(--font-mono,monospace);padding:3px 10px;border-radius:99px;z-index:4;display:inline-flex;align-items:center;gap:5px;box-shadow:0 4px 14px rgba(0,0,0,0.6);white-space:nowrap;transition:left 0.3s ease;}'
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
  + '.tl-hour{display:flex;flex-direction:column;align-items:center;gap:4px;cursor:crosshair;padding:6px 0 4px;border-radius:7px;transition:background 0.15s;min-width:0;}'
    + '.tl-hour.active-trek{background:rgba(16,185,129,0.05);}'
    + '.tl-hour:hover,.tl-hour.active{background:rgba(6,182,212,0.14);}'
    + '.tl-hour-ico{font-size:14px;line-height:1;}'
  + '.tl-rain-track{height:44px;display:flex;align-items:flex-end;}'
  + '.tl-rain-bar{width:6px;border-radius:3px 3px 0 0;background:linear-gradient(180deg,#38bdf8 0%,#0284c7 100%);min-height:2px;transition:height 0.2s ease;}'
  + '.tl-rain-bar.heavy{background:linear-gradient(180deg,#7dd3fc 0%,#0369a1 100%);box-shadow:0 0 6px rgba(56,189,248,0.5);}'
  + '.tl-rain-bar.light{opacity:0.7;}'
  + '.tl-gust-dot{width:4px;height:4px;border-radius:50%;background:var(--purple,#a855f7);box-shadow:0 0 5px rgba(168,85,247,0.8);}'
  + '.tl-hour-lbl{font-size:9.5px;font-family:var(--font-mono,monospace);font-weight:700;color:var(--text-secondary,#94a3b8);}'
    + '.wt-scrub-hud{margin-top:8px;padding:6px 12px;border-radius:var(--radius-sm,8px);background:rgba(20,28,44,0.9);border:1px solid var(--border-strong,rgba(255,255,255,0.13));display:flex;align-items:center;flex-wrap:wrap;gap:4px 14px;min-width:0;font-family:var(--font-mono,monospace);}'
    + '.wt-scrub-hud .sh{display:inline-flex;align-items:center;gap:6px;flex:0 0 auto;font-size:11px;color:var(--text-secondary,#94a3b8);}'
    + '.wt-scrub-hud .sh strong{font-size:13px;font-weight:700;color:var(--text-primary,#f8fafc);}'
    + '.wt-scrub-hud .sh-ico{font-size:14px;line-height:1;display:inline-flex;align-items:center;color:var(--text-secondary,#94a3b8);}'
    + '.wt-scrub-hud .sh-status{flex-basis:100%;margin:2px 0 0;padding-top:4px;border-top:1px solid rgba(255,255,255,0.07);display:flex;align-items:center;justify-content:flex-end;gap:10px;}'
    + '.wt-scrub-hud .sh-status .sh-time-strong{font-size:12px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:var(--font-mono,monospace);}'
    + '.card-badge{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.05em;padding:3px 10px;border-radius:99px;white-space:nowrap;}'
    + '.card-badge.cyan{color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);}'
    + '.card-badge.purple{color:var(--purple,#a855f7);background:rgba(168,85,247,0.12);border:1px solid rgba(168,85,247,0.35);}'
    + '.card-badge.green{color:var(--success,#10b981);background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);}'
    + '@media (max-width:560px){.wtf-event-row{grid-template-columns:46px 18px 1fr;}.wtf-ev-val{grid-column:3;margin-top:4px;flex-direction:row;align-items:center;gap:8px;text-align:left;}.wtf-ev-val .v-cap{order:2;}.tl-curve-zone{height:108px;}.tl-hour-ico{font-size:12px;}.tl-rain-track{height:34px;}.tl-rain-bar{width:4px;}.tl-hour-lbl{font-size:8px;}.wt-scrub-hud{gap:5px 10px;}}'
    + '@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;}}';

  // Row-category filters for the list view (user request): condensed pills
  // to show/hide hazards, start/return suggestions, sun (sunrise/sunset)
  // and weather rows. In-memory per mount; all ON by default.
  var WT_FILTERS = { hazard: true, suggestion: true, sun: true, weather: true };

  function _renderFilterPills() {
    var defs = [
      { id: 'hazard', ico: WTF_ICONS.hazard, label: _t('weatherTimeline.filter.hazards', 'Hazards') },
      { id: 'suggestion', ico: WTF_ICONS.depart, label: _t('weatherTimeline.filter.suggestions', 'Start/Return') },
      { id: 'sun', ico: WTF_ICONS.sunrise, label: _t('weatherTimeline.filter.sun', 'Sun') },
      { id: 'weather', ico: WTF_ICONS.rain, label: _t('weatherTimeline.filter.weather', 'Weather') }
    ];
    var aria = _esc(_t('weatherTimeline.filter.aria', 'Show or hide timeline rows'));
    var pills = '';
    for (var i = 0; i < defs.length; i++) {
      var f = defs[i];
      var on = !!WT_FILTERS[f.id];
      pills += '<button type="button" class="wtf-filter-pill' + (on ? ' on' : '') + '" data-wtf-filter="' + f.id + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="' + aria + '">'
        + '<span class="wtf-filter-check" aria-hidden="true"></span><span aria-hidden="true">' + f.ico + '</span><span>' + f.label + '</span></button>';
    }
    // Collapsed ⋯ trigger (user request: save vertical space by putting the
    // filter toggles behind a popover button). Popover starts hidden.
    return '<div class="wtf-filters">'
      + '<button type="button" class="wtf-filters-trigger" aria-expanded="false" aria-haspopup="true" aria-label="' + aria + '" title="' + aria + '">⋯</button>'
      + '<div class="wtf-filters-pop" role="group" aria-label="' + aria + '" hidden>' + pills + '</div>'
      + '</div>';
  }

  // Category for filter pills: hazards = warn rows, suggestions = the
  // depart/camp/return pins, sun = sunrise/sunset rows, everything else
  // (temp/rain/wind) = weather.
  function _eventCat(e) {
    if (e && e.warn) return 'hazard';
    if (e && e.pin) return 'suggestion';
    if (/sunrise|sunset/i.test(String(e && e.title))) return 'sun';
    return 'weather';
  }

  function _renderHeader(isDemo, hazInfo, currentView) {
    // Titleless header (user request): the emoji + visible title are removed
    // so the Timeline ⇄ Graph toggle uses the whole available width. The
    // title is kept as a visually-hidden span so the widget region keeps its
    // aria-labelledby accessible name.
    var toggleHtml = '<span class="wtf-view-toggle" role="tablist" aria-label="' + _esc(_t('weatherTimeline.view.aria', 'View')) + '">'
      + '<button type="button" data-wtf-view="list" class="' + (currentView === 'list' ? 'active' : '') + '" role="tab" aria-selected="' + (currentView === 'list' ? 'true' : 'false') + '">' + WTF_ICONS.list + ' ' + _esc(_t('weatherTimeline.view.timeline', 'Timeline')) + '</button>'
      + '<button type="button" data-wtf-view="timeline" class="' + (currentView === 'timeline' ? 'active' : '') + '" role="tab" aria-selected="' + (currentView === 'timeline' ? 'true' : 'false') + '">' + WTF_ICONS.graph + ' ' + _esc(_t('weatherTimeline.view.graph', 'Graph')) + '</button>'
      + '</span>';
    var sideHtml = '';
    if (isDemo) {
      sideHtml += '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"'
        + ' aria-label="' + _esc(_t('widget.forecastFull.demoAria', 'DEMO — add API key')) + '"'
        + ' title="' + _esc(_t('widget.forecastFull.demoTitle', 'Weather API key required for live data — showing demo data. Click to manage API keys')) + '">'
        + '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> ' + _esc(_t('widget.forecast.demo.badge', 'DEMO')) + '</span>';
    } else {
      try {
        var isOverdue = typeof window !== 'undefined' && window.atActiveTripOverdue && window.atActiveTripOverdue();
        if (isOverdue) {
          sideHtml += '<span class="w-meta warning" title="' + _esc(_t('widget.weatherTimeline.stale.title', 'Trip window has passed')) + '">' + _esc(_t('widget.weatherTimeline.stale.body', 'Timeline data is from the original trip window')) + '</span>';
        } else if (hazInfo && hazInfo.count > 0) {
          var hazTitle = _t(hazInfo.count > 1 ? 'weatherTimeline.hazard.many' : 'weatherTimeline.hazard.single', hazInfo.count + ' hazard' + (hazInfo.count > 1 ? 's' : '') + ' detected — tap to toggle').replace('{n}', String(hazInfo.count));
          sideHtml += '<button type="button" class="wt-haz-chip show ' + hazInfo.severity + '" data-wtf-haz-toggle="" aria-expanded="true" title="' + _esc(hazTitle) + '">' + WTF_ICONS.hazard + ' ' + hazInfo.count + '</button>';
        }
      } catch (_) {
        if (hazInfo && hazInfo.count > 0) {
          var hazTitle = _t(hazInfo.count > 1 ? 'weatherTimeline.hazard.many' : 'weatherTimeline.hazard.single', hazInfo.count + ' hazard' + (hazInfo.count > 1 ? 's' : '') + ' detected — tap to toggle').replace('{n}', String(hazInfo.count));
          sideHtml += '<button type="button" class="wt-haz-chip show ' + hazInfo.severity + '" data-wtf-haz-toggle="" aria-expanded="true" title="' + _esc(hazTitle) + '">' + WTF_ICONS.hazard + ' ' + hazInfo.count + '</button>';
        }
      }
    }
    // Filter trigger sits in the header, right after the w-meta badge / hazard
    // chip (user request: move wtf-filters to the right of the w-meta warning)
    // so it no longer eats vertical space in the body.
    return '<div class="w-h wtf-head">'
      + '<span class="w-title wtf-sr-title" id="weather-timeline-full-title">' + _esc(_t('widget.title.weatherTimelineFull', 'Weather timeline')) + '</span>'
      + toggleHtml
      + sideHtml
      + _renderFilterPills()
      + '</div>';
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
    // A single quick-trip day (sub-day trip starting now) has no day roster —
    // render NO tab row instead of an empty one.
    var keys = Object.keys(multiDayData).filter(function (k) { return !multiDayData[k].quickTrip; });
    if (!keys.length) return '';
    var html = '<div class="wtf-day-tabs" role="tablist" aria-label="' + _esc(_t('widget.weatherTimeline.trekkingDay', 'Trekking Day')) + '">';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var d = multiDayData[k];
      var active = k === '1' ? ' active' : '';
      html += '<button type="button" class="wtf-day-tab' + active + '" data-day="' + _esc(k) + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '"><span class="day-dot"></span> ' + _esc(_condenseDayLabel(d.date)) + '</button>';
    }
    return html + '</div>';
  }

  // ── Hazard banner: SHARED canonical action cards (user request) ──
  // The banner no longer renders bespoke jump chips — it renders the same
  // fcf-haz-card action cards as the forecast surfaces (SEVERE/CAUTION chip
  // + Remind me + Add to calendar, expanded by tapping the card row). Each
  // card is wrapped in a .wtf-haz-zone that privately keeps the warn-row
  // icon (data-wtf-haz-ico) so hover/click can still flash the matching
  // warn-row event below — "expand + jump together" (user decision).
  function _hazardCardActionLabels() {
    // Same canonical copy as Forecast Detail / the compact widget — these
    // keys ship EN + ES in the shared i18n catalog.
    return {
      reminderSet: _t('widget.forecastFull.reminderSet', 'Reminder set'),
      eventAdded: _t('widget.forecastFull.toastEventAdded', 'Event added to calendar'),
      eventFailed: _t('widget.forecastFull.toastEventFailed', 'Failed to add event to calendar'),
      icsSaved: _t('widget.forecastFull.toastIcsSaved', 'Calendar event downloaded'),
      icsFailed: _t('widget.forecastFull.toastIcsFailed', 'Failed to create calendar event'),
      noTime: _t('widget.forecastFull.toastNoTime', 'Hazard time unavailable — try another day')
    };
  }

  function _renderHazardBanner(d) {
    var b = buildEvents(d);
    if (!b.hazards.length || !WT_FILTERS.hazard) return '';
    var sev = hazardSeverity(d);
    var severity = sev === 'red' ? 'red' : 'yellow';
    var labels = {
      severe: _t('widget.forecastFull.sevSevere', 'Severe'),
      caution: _t('widget.forecastFull.sevCaution', 'Caution'),
      remind: _t('widget.forecastFull.remindMe', 'Remind me'),
      cal: _t('widget.forecastFull.addCal', 'Add to calendar')
    };
    var dayLabel = _condenseDayLabel(d && d.date);
    var zones = '';
    for (var i = 0; i < b.hazards.length; i++) {
      var src = b.hazards[i];
      if (!src || !src.text) continue;
      var tm = String(src.text).match(/(?:around|near)\s+(\d{2}:\d{2})/);
      var hz = {
        ico: src.ico || '⚠️',
        text: src.text,
        time: (tm && tm[1]) || '',
        outsideTrip: !!src.outsideTrip,
        displaySeverity: src.outsideTrip ? 'yellow' : (src.displaySeverity || severity),
        note: src.note || ''
      };
      zones += '<div class="wtf-haz-zone" data-wtf-haz-ico="' + _esc(src.ico || '⚠️') + '">'
        + weatherHazardListHtml({ severity: src.outsideTrip ? 'yellow' : severity, hazards: [hz] }, {
          name: dayLabel,
          atMsFor: function (x) {
            var ms = _eventAtMs(d, { time: x.time });
            return isFinite(ms) ? String(ms) : '';
          },
          showRemind: _notificationsPluginReady(),
          showInternalCal: !!(typeof window !== 'undefined' && window.PlannedTrips && typeof window.PlannedTrips.save === 'function'),
          labels: labels
        })
        + '</div>';
    }
    if (!zones) return '';
    return '<div class="wtf-hazard-note' + (sev === 'red' ? ' red' : '') + '"><span class="hi">' + WTF_ICONS.hazard + '</span><b>' + b.hazards.length + ' hazard' + (b.hazards.length > 1 ? 's' : '') + ' detected</b></div>'
      + '<div class="wtf-hazard-cards">' + zones + '</div>';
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
          .replace(/^(?:Day\s+\d+|Quick)\s*[·•-]\s*/i, '')
          .trim();
        if (!/\b\d{4}\b/.test(dateLabel)) dateLabel += ' ' + new Date().getFullYear();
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

  // Row hover popover actions (user request): "Remind me" via the
  // notifications plugin (only when it is enabled — otherwise the feature is
  // not offered) and "Add to calendar" (Google Calendar seam, ICS fallback).
  // Past events get no popover — both actions would be dead.
  function _renderEventRowActions(d, event) {
    var atMs = _eventAtMs(d, event);
    if (!isFinite(atMs) || atMs <= Date.now()) return '';
    var name = event.title || 'Trekking event';
    var sub = String(d.date || '') + ' · ' + String(event.time || '') + ' — ' + String(event.sub || '');
    var remindBtn = '';
    if (_notificationsPluginReady()) {
      var id = _eventNotificationId(d, event);
      var scheduled = false;
      try {
        scheduled = typeof window.NotificationCenter.isEventScheduled === 'function' &&
          window.NotificationCenter.isEventScheduled(id);
      } catch (_) {}
      var label = _t(scheduled ? 'weatherTimeline.notifyScheduled' : 'weatherTimeline.notifyAria',
        scheduled ? 'Reminder scheduled' : 'Create a reminder for this event');
      remindBtn = '<button type="button" class="wtf-pop-act wtf-pop-remind' + (scheduled ? ' scheduled' : '') + '" data-wtf-remind="1"'
        + ' data-wtf-notify-id="' + _esc(id) + '" data-wtf-notify-at="' + _esc(atMs) + '"'
        + ' data-wtf-notify-title="' + _esc(_t('weatherTimeline.notificationTitle', 'Trekking event reminder') + ': ' + name) + '"'
        + ' data-wtf-notify-body="' + _esc(sub) + '"'
        + ' aria-pressed="' + (scheduled ? 'true' : 'false') + '" aria-label="' + _esc(label) + '" title="' + _esc(label) + '">'
        + (scheduled ? _svg('<path d="M4 12.5l5 5L20 6.5"/>') + ' ' + _esc(_t('weatherTimeline.notifyScheduled', 'Reminder scheduled')) : WTF_ICONS.bell + ' ' + _esc(_t('weatherTimeline.notifyAria', 'Create a reminder for this event'))) + '</button>';
    }
    var calBtn = '<button type="button" class="wtf-pop-act" data-wtf-cal="1"'
      + ' data-wtf-cal-name="' + _esc(name) + '" data-wtf-cal-at="' + _esc(atMs) + '"'
      + ' data-wtf-cal-sub="' + _esc(sub) + '"'
      + ' aria-label="' + _esc(_t('weatherTimeline.calAdd', 'Add to calendar')) + '">' + WTF_ICONS.calendar + ' ' + _esc(_t('weatherTimeline.calAdd', 'Add to calendar')) + '</button>';
    return '<div class="wtf-row-pop" role="group" aria-label="' + _esc(_t('weatherTimeline.popAria', 'Event actions')) + '">'
      + remindBtn + calBtn + '</div>';
  }

  function _renderEventList(d) {
    // On the CURRENT day, past events are dropped — including a depart
    // recommendation whose window has closed, so the list never advises a
    // departure time that already went by (see _futureEvents). Other days
    // render their full list.
    var evs = _futureEvents(d);
    var lastPhase = null;
    var html = '';
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      // Row-category filter pills: skip rows whose category is toggled off.
      if (!WT_FILTERS[_eventCat(e)]) continue;
      var ph = phaseFor(e.time);
      if (ph.id !== lastPhase) {
        html += '<div class="wtf-phase-label">' + _labelWithSvg(ph.label) + '</div>';
        lastPhase = ph.id;
      }
      var rowCls = ['wtf-event-row'];
      if (e.pin === 'depart') rowCls.push('pin-depart');
      if (e.pin === 'camp') rowCls.push('pin-camp');
      if (e.pin === 'return') rowCls.push('pin-return');
      // Warning severity: medium → orange .warn-row, severe → reddish
      // .warn-row-red (user request: red for severe, orange for medium).
      if (e.warn) {
        if (e.outsideTrip) {
          rowCls.push('warn-row');
        } else {
          rowCls.push(e.sev === 'red' ? 'warn-row warn-row-red' : 'warn-row');
        }
      }
      var dotCls = 'wtf-ev-dot ' + (e.warn ? (e.outsideTrip ? 'warn' : (e.sev === 'red' ? 'warn-red' : 'warn')) : (e.dot || 'cyan'));
      var valHtml = '';
      if (e.pill) {
        var pillCls = e.pill === 'start' ? 'start' : (e.pill === 'return' ? 'return' : 'camp');
        var pillIco = e.pill === 'start' ? WTF_ICONS.start : (e.pill === 'return' ? WTF_ICONS.flag : WTF_ICONS.camp);
        var pillTxt = e.pill === 'start' ? 'Start' : (e.pill === 'return' ? 'Return' : 'Camp');
        valHtml = '<span class="wtf-ev-pill ' + pillCls + '">' + pillIco + ' ' + pillTxt + '</span>';
      } else {
        var cap = e.cap ? '<span class="v-cap' + (e.warn ? ' warn-cap' : '') + '">' + _esc(e.cap) + '</span>' : '';
        var vCls = ['wtf-ev-val', e.cls || '', e.peakCrit ? 'peak-crit' : ''].filter(Boolean).join(' ');
        var valTxt = (e.val === '' || e.val == null) ? '—' : _esc(e.val);
        valHtml = '<span class="' + vCls + '">' + valTxt + cap + '</span>';
      }
      html += '<div class="' + rowCls.join(' ') + '" data-wtf-ev-ico="' + _esc(e.ico || '') + '">'
        + '<span class="wtf-ev-time">' + _esc(e.time) + '</span>'
        + '<span class="wtf-ev-rail"><span class="' + dotCls + '"></span></span>'
        + '<div class="wtf-ev-main">'
        +   '<span class="wtf-ev-ico" aria-hidden="true">' + _icoSvg(e.ico) + '</span>'
        +   '<span class="wtf-ev-text">'
        +     '<span class="wtf-ev-title">' + _esc(e.title) + '</span>'
        +     '<div class="wtf-ev-sub">' + _esc(e.sub) + '</div>'
        +   '</span>'
        + '</div>'
        + valHtml
        + _renderEventRowActions(d, e)
        + '</div>';
    }
    return html;
  }

  // ── Scrollable multi-day list: all days stacked vertically with a
  // separator header per day. Day-tabs act as jump-to anchors that scroll
  // the corresponding day separator into view (user request).
  function _renderAllDaysList(multiDayData) {
    // Same rule as the day tabs / mini pager: when the roster has regular
    // days, a QUICK day must never be stacked in as an extra day — it carries
    // depart/return rows, so it would read as a row dated outside the trip
    // range (user report).
    var allKeys = Object.keys(multiDayData);
    var hasRegular = allKeys.some(function (k) { return multiDayData[k] && !multiDayData[k].quickTrip; });
    var keys = hasRegular
      ? allKeys.filter(function (k) { return multiDayData[k] && !multiDayData[k].quickTrip; })
      : allKeys;
    var html = '<div class="wtf-events-scroll">';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var d = multiDayData[k];
      // Day separator header — the scroll target for the jump-to tabs.
      var dayNum = parseInt(k, 10);
      var dayIco = d.quickTrip ? WTF_ICONS.bolt : WTF_ICONS.calendar;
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
      var rowIco = rows[i].getAttribute ? rows[i].getAttribute('data-wtf-ev-ico') : '';
      if (rowIco && rowIco === ico) hits.push(rows[i]);
    }
    // Fallback: any warn-row.
    if (!hits.length && rows.length) hits.push(rows[0]);
    return hits;
  }

  // ── Hazard jump-to — now driven by the canonical action cards ──
  // Clicking a hazard card row expands its actions (shared kit wire, on
  // slotEl) AND jumps/flashes the matching warn-row event below (user
  // decision: "expand + jump together"). Hovering the card row still
  // highlights the matching rows without scrolling.
  function _hazZoneFrom(node) {
    return (node && typeof node.closest === 'function')
      ? node.closest('.wtf-haz-zone') : null;
  }

  function _wireHazardJumps(slotEl) {
    var haz = slotEl.querySelector('#wtf-hazard');
    if (!haz || typeof haz.addEventListener !== 'function') return;
    haz.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      // Only the hazard card's toggle ROW jumps (expanding the actions is
      // the shared kit's job); action buttons (Remind / Add-to-calendar)
      // must not scroll the list.
      var row = target && typeof target.closest === 'function'
        ? target.closest('.fcf-haz-item') : null;
      if (!row) return;
      var zone = _hazZoneFrom(row);
      if (!zone) return;
      var ico = zone.getAttribute && zone.getAttribute('data-wtf-haz-ico') || '';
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
      var row = target && typeof target.closest === 'function'
        ? target.closest('.fcf-haz-item') : null;
      var zone = _hazZoneFrom(row);
      if (!zone) return;
      var ico = zone.getAttribute && zone.getAttribute('data-wtf-haz-ico') || '';
      _findHazardRows(slotEl, ico).forEach(function (r) { r.classList.add('wtf-haz-hover'); });
    });
    haz.addEventListener('mouseout', function (ev) {
      var target = ev && ev.target;
      var row = target && typeof target.closest === 'function'
        ? target.closest('.fcf-haz-item') : null;
      var zone = _hazZoneFrom(row);
      if (!zone) return;
      var ico = zone.getAttribute && zone.getAttribute('data-wtf-haz-ico') || '';
      _findHazardRows(slotEl, ico).forEach(function (r) { r.classList.remove('wtf-haz-hover'); });
    });
  }

  // ── Row popover actions: Remind me (notifications) + Add to calendar ──
  function _scheduleReminder(button) {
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
    button.setAttribute('aria-pressed', 'true');
    var label = _t('weatherTimeline.notifyScheduled', 'Reminder scheduled');
    button.setAttribute('aria-label', label);
    button.setAttribute('title', label);
    button.innerHTML = _svg('<path d="M4 12.5l5 5L20 6.5"/>') + ' ' + _esc(label);
  }

  // Add-to-calendar: canonical Google Calendar seam (globalExecuteCalendarAdd)
  // with an ICS file-download fallback (same pattern as CelestialOutlookPanel).
  function _addEventToCalendar(button) {
    var name = button.getAttribute('data-wtf-cal-name') || 'Trekking event';
    var atMs = Number(button.getAttribute('data-wtf-cal-at'));
    if (!isFinite(atMs)) return;
    var description = button.getAttribute('data-wtf-cal-sub') || '';
    try {
      if (typeof window !== 'undefined' && typeof window.globalExecuteCalendarAdd === 'function') {
        window.globalExecuteCalendarAdd(null, name, new Date(atMs).toISOString(), {
          type: 'trek',
          description: description,
          location: ''
        });
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('weatherTimeline.calAdded', 'Event added to calendar'), 'success');
        }
      } else {
        _downloadIcs(name, atMs, description);
      }
    } catch (_) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('weatherTimeline.calFail', 'Failed to add event to calendar'), 'error');
      }
    }
  }

  function _downloadIcs(name, atMs, description) {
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
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('weatherTimeline.calDownloaded', 'Calendar event downloaded'), 'success');
      }
    } catch (_) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('weatherTimeline.calFail', 'Failed to create calendar event'), 'error');
      }
    }
  }

  function _wireEventNotifications(slotEl) {
    var events = slotEl.querySelector('#wtf-events');
    if (!events || typeof events.addEventListener !== 'function') return;
    events.addEventListener('click', function (ev) {
      var target = ev && ev.target;
      var button = target && typeof target.closest === 'function'
        ? target.closest('.wtf-pop-act') : null;
      if (!button) return;
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopPropagation) ev.stopPropagation();
      if (button.getAttribute && button.getAttribute('data-wtf-remind') === '1') {
        _scheduleReminder(button);
      } else if (button.getAttribute && button.getAttribute('data-wtf-cal') === '1') {
        _addEventToCalendar(button);
      }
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
  // depart already passed, the pin reads the current time (the event list
  // drops that past row, but the strip still marks where the plan stands).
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

    var html = '<div class="wtf-tl-body">'      +   '<div class="tl-stage' + (rng ? ' tl-range-clipped' : '') + '" id="wtf-tl-stage">'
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
      +     '<div class="wt-timeline-pin depart" id="wtf-pin-depart">' + WTF_ICONS.depart + ' ' + _esc(_departPinTime(d)) + '</div>'
      +     (d.quickTrip
          ? '<div class="wt-timeline-pin return" id="wtf-pin-return">' + WTF_ICONS.flag + ' ' + _esc(d.returnTime) + '</div>'
          : '<div class="wt-timeline-pin camp" id="wtf-pin-camp">' + WTF_ICONS.camp + ' ' + _esc(d.campTime) + '</div>')
      +     '<div class="tl-dot cold" id="wtf-dot-cold" style="left:' + dots.cold.x.toFixed(1) + '%;top:' + dots.cold.y.toFixed(1) + '%" title="Coldest: ' + dots.cold.temp + '°C"><span class="tl-dot-lbl">' + dots.cold.temp + '°</span></div>'
      +     '<div class="tl-dot hot" id="wtf-dot-hot" style="left:' + dots.hot.x.toFixed(1) + '%;top:' + dots.hot.y.toFixed(1) + '%" title="Hottest: ' + dots.hot.temp + '°C"><span class="tl-dot-lbl">' + dots.hot.temp + '°</span></div>'
      +     '<div class="tl-scrub" id="wtf-scrub"></div>'
      +     '<div class="tl-xaxis">' + xLabels + '</div>'
      +     clipClose
      +   '</div>'
      +   '<div class="tl-detail-strip" id="wtf-hourly-grid"></div>'
      +   '<div class="wt-scrub-hud">'
      +     '<span class="sh"><span class="sh-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgThermometer || WTF_ICONS.hot) + '</span><strong id="wtf-sh-temp">--</strong></span>'
      +     '<span class="sh"><span class="sh-ico" aria-hidden="true">' + WTF_ICONS.water + '</span><strong id="wtf-sh-rain" style="color:var(--ice,#38bdf8)">--</strong></span>'
      +     '<span class="sh"><span class="sh-ico" aria-hidden="true">' + WTF_ICONS.wind + '</span><strong id="wtf-sh-gust" style="color:var(--purple,#a855f7)">--</strong></span>'
      // NOTE: these comment lines must NOT start with `+` — a leading `+`
      // survives comment-stripping and becomes an extra unary plus, so the
      // status-row string below gets coerced to NaN and the whole row
      // vanishes from the scrub HUD ("</strong></span>NaN").
      // User request: the time readout sits on the status row, to the
      // left of the DEPART/ON TRAIL badge.
      +     '<span class="sh sh-status"><span class="sh-ico" aria-hidden="true">' + WTF_ICONS.clock + '</span><strong class="sh-time-strong" id="wtf-sh-time">--:--</strong><span id="wtf-sh-status" class="card-badge cyan">ON TRAIL</span></span>'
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
    //   translateX   = -(lo/24) × 100% of the INNER width
    // A child at hourX(h) lands at stage (h-lo)/span — matches the clipped
    // hourly strip columns below. The shift is lo/24 of the inner width, NOT
    // lo/span: on short spans lo/span over-shoots (lo 16 / span 5 would
    // translate -320% of the 480%-wide inner, i.e. 15 stage widths, and the
    // whole curve vanished — user report "shows blank if range is short").
    if (tl.rng) {
      var inner = view.querySelector('.tl-range-inner');
      if (inner) {
        var span = tl.rng.span;
        inner.style.width = ((24 / span) * 100).toFixed(2) + '%';
        inner.style.transform = 'translateX(' + (-(tl.rng.lo / 24) * 100).toFixed(2) + '%)';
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
    var multiDayData = _filterPastDays(_resolveMultiDayData(props), _isDemoMode());
    var isDemo = _isDemoMode();

    var dayKeys = Object.keys(multiDayData).sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0); });
    // THE TRIP'S OWN DAY FIRST (user report 2026-12-03: a trip window of
    // Dec 4 08:00 -> Dec 4 10:24 opened on today's graph, with today's weather
    // and the placeholder plan clocks). A quick trip's day is marked
    // `quickTrip`; it is the only day that window can belong to. Anything else
    // still prefers a Today row, then the first day.
    var initialDay = '1';
    var foundQuick = false;
    for (var di = 0; di < dayKeys.length; di++) {
      var qk = dayKeys[di];
      if (multiDayData[qk] && multiDayData[qk].quickTrip) { initialDay = qk; foundQuick = true; break; }
    }
    if (!foundQuick) {
      for (var dt = 0; dt < dayKeys.length; dt++) {
        var tdk = dayKeys[dt];
        var tdd = multiDayData[tdk];
        if (tdd && !tdd.quickTrip && _isTodayLabel(tdd.date)) { initialDay = tdk; break; }
      }
    }
    if (initialDay === '1' && !multiDayData['1']) {
      for (var dj = 0; dj < dayKeys.length; dj++) {
        if (multiDayData[dayKeys[dj]] && !multiDayData[dayKeys[dj]].quickTrip) { initialDay = dayKeys[dj]; break; }
      }
      if (initialDay === '1' && dayKeys.length) initialDay = dayKeys[0];
    }

    var hazInfo = null;
    if (!isDemo) {
      var initDayData = multiDayData[initialDay] || DEFAULT_MULTI_DAY[1];
      var b = buildEvents(initDayData);
      if (b.hazards.length) {
        hazInfo = { count: b.hazards.length, severity: hazardSeverity(initDayData) };
      }
    }

    var currentView = 'list';
    var currentDay = initialDay;
    var headerHtml = _renderHeader(isDemo, hazInfo, currentView);
    var bodyHtml = '<div class="wtf-body">'
      + _renderDayTabs(multiDayData)
      + '<div id="wtf-view-list">'
      // Demo parity with the mini widget: demo data never surfaces the
      // hazard banner — the gold Demo data badge replaces it.
      +   '<div id="wtf-hazard" style="margin-bottom:8px;">' + (isDemo ? '' : _renderHazardBanner(initDayData)) + '</div>'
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
    // Canonical hazard-card actions (Remind me / Add to calendar): the
    // banner cards are the SHARED fcf-haz-card, so their expand + action
    // wiring comes from the kit (single-wire guard per slot; re-renders of
    // #wtf-hazard on day-tab / filter changes reuse the delegated listener).
    wireWeatherHazardCards(slotEl, _hazardCardActionLabels());

    // ── Row filter popover: ⋯ trigger opens the toggle menu; toggling a
    // category re-renders the list view (hazard banner + event list) under
    // the new filter state. The timeline (graph) view is untouched.
    var filterRow = slotEl.querySelector('.wtf-filters');
    if (filterRow && typeof filterRow.addEventListener === 'function') {
      filterRow.addEventListener('click', function (ev) {
        var t = ev && ev.target;
        // ⋯ trigger → open/close the popover menu.
        var trig = t && t.closest ? t.closest('.wtf-filters-trigger') : null;
        if (trig) {
          if (ev.stopPropagation) ev.stopPropagation();
          var wasOpen = trig.getAttribute('aria-expanded') === 'true';
          trig.setAttribute('aria-expanded', wasOpen ? 'false' : 'true');
          var pop = slotEl.querySelector('.wtf-filters-pop');
          if (pop) pop.hidden = wasOpen;
          return;
        }
        var btn = t && t.closest ? t.closest('[data-wtf-filter]') : null;
        if (!btn) return;
        var id = btn.getAttribute && btn.getAttribute('data-wtf-filter');
        if (!id || !Object.prototype.hasOwnProperty.call(WT_FILTERS, id)) return;
        WT_FILTERS[id] = !WT_FILTERS[id];
        if (btn.classList) btn.classList.toggle('on', WT_FILTERS[id]);
        if (btn.setAttribute) btn.setAttribute('aria-pressed', WT_FILTERS[id] ? 'true' : 'false');
        var haz = slotEl.querySelector('#wtf-hazard');
        if (haz) haz.innerHTML = isDemo ? '' : _renderHazardBanner(multiDayData[currentDay] || initDayData);
        var evs = slotEl.querySelector('#wtf-events');
        if (evs) evs.innerHTML = _renderAllDaysList(multiDayData);
      });
      // Close the popover on outside click / Escape (wired once per mount).
      if (!slotEl.__wtfFiltersDocWired) {
        slotEl.__wtfFiltersDocWired = true;
        var closeFilters = function () {
          var trig = slotEl.querySelector('.wtf-filters-trigger');
          var pop = slotEl.querySelector('.wtf-filters-pop');
          if (trig) trig.setAttribute('aria-expanded', 'false');
          if (pop) pop.hidden = true;
        };
        try {
          document.addEventListener('click', function (ev) {
            if (slotEl.contains && !slotEl.contains(ev.target)) closeFilters();
          });
          document.addEventListener('keydown', function (ev) {
            if (ev && ev.key === 'Escape') closeFilters();
          });
        } catch (_) { /* non-DOM sandbox */ }
      }
    }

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

    // ── View toggle: Timeline ⇄ Graph ──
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
