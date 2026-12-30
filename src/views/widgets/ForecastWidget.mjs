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

/**
 * How many forecast days the widgets RENDER.
 *
 * This used to be a bare `5` in three places, and it was not a limit anyone had
 * measured — it was a display cap sitting under data the app had already paid
 * for. `OpenWeatherMapProvider` asks the provider for SIXTEEN daily days
 * (`data/2.5/forecast/daily?cnt=16`) and the service hands all sixteen through,
 * so eleven fetched days were being discarded at the render and nothing on screen
 * said so (user: "instead of throwing away those weather forecast days, let's add
 * it to our forecast widgets").
 *
 * Sixteen is the provider's own ceiling, not a preference: OpenWeatherMap's
 * `data/2.5/forecast/daily` caps at 16, so this cannot usefully go higher without
 * changing provider. The HOURLY horizon is the separate and much smaller limit —
 * the 3-hourly endpoint returns 5 days on the free tier — which is why the
 * per-day hourly strip simply renders nothing for days 6–16. That is already
 * guarded (`Array.isArray(day.hourly)` + a `length > 0` check at every reader), so
 * a long-range day is a day card without an hourly strip rather than a broken one.
 *
 * Exported so the full panel cannot drift back to a private copy of the number.
 */
export var FORECAST_DAYS_SHOWN = 16;
// Shared hazard ACTION CARD kit (user request): the Today hazard area is the
// same fcf-haz-card list as Forecast Detail — same markup, styles and
// Remind / Add-to-calendar actions, all from one shared module.
import { WEATHER_HAZARD_CARD_CSS, weatherHazardListHtml, wireWeatherHazardCards, hazardFireMs, hazardRemindersAvailable } from '/js/widgets/WeatherHazardCard.mjs';

  'use strict';

  // ─── Self-contained widget CSS — design tokens only ───────────
  var FORECAST_CSS = ''
    + '.fc-hero{display:flex;align-items:flex-start;justify-content:space-between;gap:12px 14px;flex-wrap:wrap;margin:2px 0 10px;padding:10px 12px;border-radius:var(--radius,12px);background:linear-gradient(135deg,rgba(6,182,212,0.12) 0%,rgba(20,30,50,0.55) 100%);border:1px solid rgba(6,182,212,0.28);box-shadow:0 6px 16px rgba(0,0,0,0.14);position:relative;overflow:hidden;}'
    // USER REQUEST (2026-08): the condition icon is the SYSTEM emoji font
    // (no more custom SVG tiles), so the box sizes the glyph via font-size.
    // The condition glyph is static. It used to float perpetually (4s loop),
    // which kept the dashboard card moving whether or not the reader was
    // looking at it; the hover pulse below is the only motion now (user rule:
    // tone the chrome down).
    + '.fc-hero-ico{display:flex;align-items:center;justify-content:center;width:34px;height:34px;flex-shrink:0;font-size:28px;line-height:1;filter:drop-shadow(0 0 12px rgba(6,182,212,0.3));}'
    + '.fc-hero-ico.fc-hero-ico-hover{animation:fcHeroPulse 1.2s ease-out 1}'
    + '.fc-hero-left{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 180px;}'
    + '.fc-hero-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;align-items:flex-start;}'
    // TODAY badge (user request): pill label with a live dot so the
    // hero card explicitly says it shows today/now conditions.
    + '.fc-hero-today{display:inline-flex;align-items:center;gap:5px;padding:1px 7px;border-radius:999px;background:rgba(6,182,212,0.10);border:1px solid rgba(6,182,212,0.24);font-family:Sora,sans-serif;font-weight:800;font-size:9px;line-height:1.6;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.6px;white-space:nowrap;}'
    + '.fc-hero-today::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--accent,#06b6d4);box-shadow:0 0 5px rgba(6,182,212,0.45);animation:fcNowPulse 2.2s ease-in-out infinite;flex-shrink:0;}'
    + '.fc-hero-cond{font-family:var(--font-heading,Sora);font-weight:850;font-size:16px;color:var(--text-primary,#f8fafc);text-transform:capitalize;line-height:1.15;margin-top:1px;}'
    + '.fc-hero-takeaway{margin-top:3px;font-size:11px;line-height:1.35;color:var(--text-secondary,#94a3b8);font-weight:600;}'
    + '.fc-hero-takeaway:empty{display:none;}'
    + '.fc-hero-sub{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.35;margin-top:1px;}'
    + '.fc-hero-right{flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-start;min-width:72px;text-align:right;padding-top:1px;}'
    + '.fc-hero-range{font-family:Sora,sans-serif;font-size:18px;font-weight:850;line-height:1;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;white-space:nowrap;}'
    + '.fc-hero-range-cap{margin-top:3px;font-size:9px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.04em;}'
    // NOW row: current-conditions summary, de-emphasized relative to day summary.
    + '.fc-hero-nowrow{flex:1 1 100%;min-width:0;margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.14);}'
    + '.fcf-hero-now{display:flex;align-items:center;justify-content:space-between;gap:8px 14px;flex-wrap:wrap;min-width:0;opacity:0.92;}'
    + '.fcf-hero-now-main{display:inline-flex;align-items:center;gap:7px;min-width:0;flex-wrap:wrap;}'
    + '.fc-hero-nowline{display:inline-flex;align-items:center;gap:6px;min-width:0;}'
    + '.fc-hero-nowline[hidden]{display:none}'
    + '.fcf-hero-now-live{width:6px;height:6px;border-radius:50%;background:var(--accent,#22d3ee);box-shadow:0 0 6px rgba(6,182,212,0.55);flex-shrink:0;animation:fcNowPulse 2.2s ease-in-out infinite;}'
    + '.fcf-hero-now-tag,.fc-hero-now-tag{font-family:var(--font-mono,monospace);font-size:8.5px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:var(--text-secondary,#94a3b8);white-space:nowrap;}'
    + '.fcf-hero-now-ico{font-size:15px;line-height:1;}'
    + '.fcf-hero-now-ico:empty{display:none;}'
    // The condition glyph is not self-explanatory (a 🌫️ in the Now row said
    // nothing about what it meant — user report 2026-11-18), so the row states
    // the word beside it. Same muted mono vocabulary as the feels/humidity cells.
    + '.fcf-hero-now-cond{font:700 9.5px var(--font-mono,monospace);letter-spacing:0.04em;text-transform:uppercase;color:var(--text-secondary,#94a3b8);white-space:nowrap;}'
    + '.fcf-hero-now-cond:empty{display:none;}'
    + '.fc-hero-temp,.fcf-hero-now-temp{font-family:var(--font-heading,Sora);font-weight:850;font-size:15px;line-height:1;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on;}'
    + '.fcf-hero-now-feel{font:600 10px var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);white-space:nowrap;}'
    + '.fcf-hero-now-feel:empty{display:none;}'
    + '.fcf-hero-now-active{display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:999px;border:1px solid rgba(6,182,212,0.32);background:rgba(6,182,212,0.10);color:var(--accent,#22d3ee);font:700 9.5px var(--font-mono,monospace);white-space:nowrap;cursor:pointer;appearance:none;-webkit-appearance:none;line-height:1.2;}'
    + '.fcf-hero-now-active:hover{background:rgba(6,182,212,0.16);border-color:rgba(6,182,212,0.45);}'
    + '.fcf-hero-now-active:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px;}'
    + '.fcf-hero-now-cells{display:inline-flex;align-items:center;gap:12px;font:700 10px var(--font-mono,monospace);color:var(--text-secondary,#94a3b8);margin-left:auto;flex-wrap:wrap;}'
    + '.fcf-hero-now-cell{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;}'
    + '.fcf-hero-now-cell .fcf-hero-now-ico,.fcf-hero-now-cell .ul-ico-svg,.fcf-hero-now-cell svg{display:inline-flex;width:1em;height:1em;flex:0 0 auto;}'
    + '.fcf-hero-now-cell:empty{display:none;}'
    + '.fc-hero-nowhint{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:600;}'
    + '@keyframes fcNowPulse{0%,100%{opacity:1}50%{opacity:0.35}}'
    + '@media (prefers-reduced-motion:reduce){.fc-hero-today::before,.fc-hero-now-dot{animation:none!important}}'
    + '.fc-card-strip{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}'
    // Slim day cards (user request 2026-09: the 5-day strip took too much
    // vertical height). Temps share one row, emoji shrinks, padding/gaps
    // tighten — the strip reads as one compact band instead of 5 tall tiles.
    + '.fc-day-card{display:flex;flex-direction:column;align-items:center;gap:1px;padding:5px 2px 6px;background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-sm,8px);transition:background 0.15s ease,border-color 0.15s ease;position:relative}'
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
    + '.wt-haz-chip{display:none;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:10px;font-weight:800;font-family:var(--font-mono,monospace);letter-spacing:0.4px;text-transform:uppercase;cursor:pointer;border:1px solid transparent;background:transparent;width:auto;margin:0 0 0 auto;box-sizing:border-box;flex-shrink:0;appearance:none;-webkit-appearance:none;line-height:1.2;}'
    + '.wt-haz-chip.show{display:inline-flex;}'
    + '.wt-haz-chip.yellow{color:var(--warning,#f59e0b);background:var(--warning-soft,rgba(245,158,11,0.12));border-color:var(--warning-border,rgba(245,158,11,0.35));}'
    + '.wt-haz-chip.red{color:var(--critical,#ef4444);background:var(--critical-soft,rgba(239,68,68,0.12));border-color:var(--critical-border,rgba(239,68,68,0.35));box-shadow:0 0 12px rgba(239,68,68,0.25);}'
    + '.wt-haz-chip:hover{filter:brightness(1.15);}'
    + '.wt-haz-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.wt-haz-chip.show + .w-meta{margin-left:0;}'
    + '.fc-day-card:hover{background:rgba(6,182,212,0.07);border-color:rgba(6,182,212,0.25)}'
    + '.fc-day-today{background:rgba(6,182,212,0.10);border-color:rgba(6,182,212,0.28)}'
    + '.fc-day-name{font-family:Sora,sans-serif;font-weight:800;font-size:9px;color:var(--text-primary,#f8fafc);text-transform:uppercase;letter-spacing:0.4px;line-height:1;font-variant-numeric:tabular-nums;font-feature-settings:\'tnum\' on}'
    // Static day glyph (the old 3s breathe loop made the 5-day strip pulse);
    // hover still gives it one bounce.
    + '.fc-day-emoji{display:flex;align-items:center;justify-content:center;width:20px;height:20px;margin:1px 0;font-size:14px;line-height:1;transition:transform 0.25s cubic-bezier(0.34,1.56,0.64,1),filter 0.25s ease;}'
    + '.fc-day-emoji.fc-day-emoji-hover{animation:fcDayBounce 0.45s ease-out 1;filter:drop-shadow(0 0 8px rgba(6,182,212,0.5))}'
    // Temps row: high + low share one line (slashes) so the card is 4 rows
    // tall, not 6. .fc-day-high/.fc-day-low remain separate spans for the
    // per-temp grading + test contract.
    + '.fc-day-temps{display:inline-flex;align-items:baseline;gap:3px;line-height:1.15}'
    + '.fc-day-high{font-family:Sora,sans-serif;font-weight:800;font-size:11.5px;color:var(--text-primary,#f8fafc);line-height:1.15}'
    + '.fc-day-low{font-size:8.5px;color:var(--text-tertiary,#64748b);font-weight:600;line-height:1.15}'
    + '.fc-day-temps .fc-day-high::after{content:"·";margin-left:3px;color:var(--text-tertiary,#64748b);font-weight:600}'
    + '.fc-day-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;line-height:1}'
    + '.fc-day-rain ~ .fc-trip-chip{margin-top:0}'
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
    + '.fc-grade-freezing{color:#93c5fd}.fc-grade-cold{color:#67e8f9}.fc-grade-mild{color:#6ee7b7}.fc-grade-warm{color:#ffffff}.fc-grade-hot{color:#facc15}.fc-grade-warn{color:#fb923c}.fc-grade-severe{color:#ef4444}.fc-grade-extreme{color:#dc2626}'
    // The hero's condition word is TEXT (Rain / Clear / Snow), not a
    // temperature reading: the grade class stays on it for the data contract,
    // but the colour must not turn the weather into a green/amber signal. The
    // attribute selector outranks the single-class grade rules above.
    + '.fc-hero-cond[class*="fc-grade-"]{color:var(--text-primary,#f8fafc)}'
    + '@keyframes fcHeroPulse{0%{transform:scale(1);filter:drop-shadow(0 0 12px rgba(6,182,212,0.35))}50%{transform:scale(1.18);filter:drop-shadow(0 0 22px rgba(6,182,212,0.6))}100%{transform:scale(1);filter:drop-shadow(0 0 12px rgba(6,182,212,0.35))}}'
    + '@keyframes fcDayBounce{0%{transform:scale(1)}30%{transform:scale(1.22)}60%{transform:scale(0.96)}100%{transform:scale(1)}}'
    + '.fc-hero-ico:hover{animation:fcHeroPulse 0.8s cubic-bezier(0.34,1.56,0.64,1) 1}'
    + '.fc-day-emoji:hover{animation:fcDayBounce 0.5s cubic-bezier(0.34,1.56,0.64,1) 1}'
    + '.fc-day-rain{font-size:8px;color:var(--accent,#06b6d4);font-weight:700;line-height:1;transition:color 0.2s ease}'
    + '.fc-mini-preview{display:none;gap:10px;align-items:center}'
    + '.fc-mp-emoji{display:flex;align-items:center;justify-content:center;width:22px;height:22px;font-size:15px;line-height:1;}'
    + '.fc-mp-txt{font-family:Sora,sans-serif;font-weight:800;font-size:12px;color:var(--text-secondary,#94a3b8)}'
    + '.fc-mp-now{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--accent,#06b6d4)}'
    // "Now" is a WORD before the number, not a teal degree the reader has to
    // decode: the mini strip reads Today · NOW 19° · 21° 15° (user request).
    + '.fc-mp-now-wrap{display:inline-flex;align-items:baseline;gap:3px}'
    + '.fc-mp-now-lbl{font:800 9px/1 Inter,system-ui,sans-serif;letter-spacing:.6px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '.fc-mp-high{font-family:Sora,sans-serif;font-weight:850;font-size:15px;color:var(--text-primary,#f8fafc)}'
    + '.fc-mp-low{font-size:10px;color:var(--text-tertiary,#64748b);font-weight:700}'
    // The two degrees are a MAX and a MIN, not two more readings: name each
    // (user request: "after Today we can say that the first number is the max
    // temp and the second one is the min temp").
    + '.fc-mp-range{display:inline-flex;align-items:baseline;gap:2px}'
    + '.fc-mp-hl{font:800 8px/1 Inter,system-ui,sans-serif;letter-spacing:.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '[data-widget-state="mini"] .fc-card-strip{display:none!important}'
    + '[data-widget-state="mini"] .fc-hero{display:none!important}'
    + '[data-widget-state="mini"] .fc-meta-line{display:none!important}'
    + '[data-widget-state="mini"] .fc-mini-preview{display:flex!important}'
    + '[data-widget-state="mini"] .fc-today-view{display:none!important}'
    + '[data-widget-state="mini"] .fc-5day-view{display:none!important}'
    + '.fc-empty-body{padding:4px 0;text-align:center}'
    + '.fc-empty-text{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0 0 10px}'
    + '.fc-demo-widget{border-color:color-mix(in srgb,var(--warning,#f59e0b) 18%,transparent)}'
    // The demo capsule is the shared .plugin-demo-badge (painted globally);
    // only its place in THIS header is widget-local — the header meta slot
    // pushes right with margin-left:auto, which the capsule does not carry.
    + '.fc-demo-widget .w-h .plugin-demo-badge{margin-left:auto}'
    + '.fc-mode-switcher{display:inline-flex;align-items:center;padding:2px;background:rgba(255,255,255,0.035);border:1px solid rgba(148,163,184,0.14);border-radius:999px;gap:2px;margin-right:4px;}'
    // margin:0;width:auto;box-sizing:border-box — neutralize the legacy
    // unscoped _forms.css `button { width:100%; padding:20px; margin-top:25px }`
    // leak (AGENTS.md §5.2) that pushed the 5-Day button down out of the
    // switcher row and stretched the pills (user request: "pushed downwards").
    + '.fc-mode-btn{margin:0;width:auto;box-sizing:border-box;padding:3px 6px;border:none;border-radius:999px;background:transparent;color:var(--text-secondary,#94a4b8);font-family:Sora,sans-serif;font-weight:800;font-size:9px;letter-spacing:0.02em;cursor:pointer;transition:all 0.18s ease;display:inline-flex;align-items:center;gap:0;line-height:1.2;}'
    + '.fc-mode-btn svg{width:14px;height:14px;display:block;}'
    + '.fc-mode-btn:hover{color:var(--text-primary,#f8fafc);}'
    // Selected mode: a quiet tint of the accent, not a solid fill (user
    // request 2026-11: the switcher read a bit too loud beside the widget's
    // own chrome). The pressed state still has to be unmistakable, so the
    // tint keeps the accent hue and the text stays the bright primary — the
    // weight and the halo are what come down.
    + '.fc-mode-btn[aria-pressed="true"]{background:color-mix(in srgb,var(--accent,#06b6d4) 22%,transparent);color:var(--text-primary,#f8fafc);font-weight:800;box-shadow:0 1px 2px rgba(6,182,212,0.16);}'
    + '.fc-today-view{display:none;flex-direction:column;gap:7px;min-width:0;}'
    + '.fc-today-view.active{display:flex;}'
    + '.fc-5day-view{display:none;flex-direction:column;gap:0;}'
    + '.fc-5day-view.active{display:flex;}'
    // The old one-line ⚠ banner is RETIRED (user request): the Today hazard
    // area renders the SHARED fcf-haz-card action cards (same chrome + Remind
    // / Add-to-calendar actions as Forecast Detail), so the card styles come
    // from WEATHER_HAZARD_CARD_CSS instead of bespoke banner rules.
    + WEATHER_HAZARD_CARD_CSS
    + '.fc-today-view > .fcf-haz-list{margin:0 0 2px;}'
    + '.fc-today-telemetry{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:8px;}'
    + '.fc-today-tel-card{padding:6px 4px 5px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.025);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));display:flex;flex-direction:column;gap:2px;text-align:center;}'
    + '.fc-today-tel-card .tel-lbl{font-family:var(--font-mono,monospace);font-weight:700;font-size:8px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.3px;}'
    + '.fc-today-tel-card .tel-val{font-family:Sora,sans-serif;font-weight:850;font-size:11.5px;color:var(--text-primary,#f8fafc);font-feature-settings:\'tnum\' on;}'
    // Severity grading for the Today telemetry values: the compound selector
    // outranks the base .fc-today-tel-card .tel-val color (same pattern as
    // the day-card fc-grade-* classes, which are defined later in the sheet).
    + '.fc-today-tel-card .tel-val.fc-grade-freezing{color:#93c5fd}.fc-today-tel-card .tel-val.fc-grade-cold{color:#67e8f9}.fc-today-tel-card .tel-val.fc-grade-mild{color:#6ee7b7}.fc-today-tel-card .tel-val.fc-grade-warm{color:#ffffff}.fc-today-tel-card .tel-val.fc-grade-hot{color:#facc15}.fc-today-tel-card .tel-val.fc-grade-warn{color:#fb923c}.fc-today-tel-card .tel-val.fc-grade-severe{color:#ef4444}.fc-today-tel-card .tel-val.fc-grade-extreme{color:#dc2626}'
    + '.fc-today-hourly{display:flex;flex-direction:column;gap:5px;margin-bottom:4px;min-width:0;max-width:100%;}'
    + '.fc-hourly-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font-family:var(--font-mono,monospace);font-weight:800;font-size:9px;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px;padding:0 2px;min-width:0;}'
    // Fold toggle (user request): the title row folds the hourly strip away,
    // persisted under td_fc_hourly_fold — same idiom as Forecast Detail's
    // module shells (button carries the title, chevron rotates -90° when
    // collapsed via aria-expanded). margin/width/padding zeroed against the
    // legacy unscoped _forms.css button leak (AGENTS.md §5.2).
    + '.fc-hourly-fold{display:inline-flex;align-items:center;gap:6px;min-width:0;margin:0;padding:2px 0;box-sizing:border-box;width:auto;border:0;background:none;color:var(--text-tertiary,#64748b);font:inherit;letter-spacing:inherit;text-transform:inherit;cursor:pointer;transition:color 0.15s ease;}'
    + '.fc-hourly-fold:hover{color:var(--text-primary,#f8fafc);}'
    + '.fc-hourly-fold:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;border-radius:6px;}'
    + '.fc-hourly-chev{font-size:9px;line-height:1;color:#8494a8;transition:transform 0.18s ease;}'
    + '.fc-hourly-fold:hover .fc-hourly-chev{color:var(--text-accent,#22d3ee);}'
    + '.fc-hourly-fold[aria-expanded="false"] .fc-hourly-chev{transform:rotate(-90deg);}'
    + '.fc-hourly-wrap{position:relative;display:flex;align-items:center;min-width:0;width:100%;max-width:100%;}'
    + '.fc-hourly-wrap[hidden]{display:none;}'
    + '.fc-hourly-scroll{display:flex;gap:5px;overflow-x:auto;padding:2px 1px 6px;scrollbar-width:none;-ms-overflow-style:none;scroll-behavior:smooth;width:100%;min-width:0;max-width:100%;}'
    + '.fc-hourly-scroll::-webkit-scrollbar{display:none;}'
    // margin:0 + full padding reset — neutralize the legacy unscoped
    // _forms.css `button { margin-top:25px; padding:20px }` leak (AGENTS.md
    // §5.2): the cue is anchored top:2px/bottom:6px, so the leak pushed it
    // 25px down and padded 20px on the non-right sides, shoving the › out
    // of its strip.
    + '.fc-scroll-cue{position:absolute;right:0;top:2px;bottom:6px;width:28px;margin:0;padding:0 5px 0 0;box-sizing:border-box;display:flex;align-items:center;justify-content:flex-end;background:linear-gradient(90deg,rgba(14,21,36,0) 0%,rgba(14,21,36,0.88) 45%,#0e1524 100%);border:none;color:var(--accent,#06b6d4);font-size:20px;font-family:Sora,sans-serif;font-weight:800;line-height:1;cursor:pointer;z-index:2;border-radius:0 var(--radius-sm,8px) var(--radius-sm,8px) 0;transition:all 0.2s ease;filter:drop-shadow(-2px 0 6px rgba(0,0,0,0.4));}'
    + '.fc-scroll-cue:hover{color:var(--text-primary,#f8fafc);padding-right:3px;background:linear-gradient(90deg,rgba(14,21,36,0) 0%,rgba(14,21,36,0.98) 35%,#0e1524 100%);}'
    + '.fc-scroll-cue.hidden{opacity:0;pointer-events:none;transform:translateX(4px);}'
    + '.fc-hour-chip{flex:0 0 66px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 4px 5px;border-radius:var(--radius-sm,8px);background:rgba(255,255,255,0.03);border:1px solid rgba(148,163,184,0.15);text-align:center;cursor:pointer;transition:all 0.15s ease;}'
    + '.fc-hour-chip:hover{border-color:rgba(6,182,212,0.35);background:rgba(6,182,212,0.08);transform:translateY(-2px);}'
    + '.fc-hour-chip.now{border-color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);}'
    + '.fc-hour-chip.in-trip{border-color:rgba(16,185,129,0.42);background:rgba(16,185,129,0.08);}'
    + '.fc-hour-chip.in-trip.now{border-color:var(--accent,#06b6d4);background:linear-gradient(180deg,rgba(6,182,212,0.12),rgba(16,185,129,0.12));}'
    + '.fc-hour-chip.in-trip .fc-hc-time{color:var(--success,#10b981);font-weight:800;}'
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
    // The one-place pill is not a chooser: this transparent button covers the
    // pill when the select is hidden, so tapping "📍 London" opens the place
    // details instead of doing nothing (a disabled form control dispatches no
    // click at all, so an overlay is the only thing that can take the tap).
    + '.fc-loc-info{position:absolute;inset:0;width:100%;height:100%;padding:0;border:0;background:none;cursor:pointer;border-radius:999px;color:var(--accent,#06b6d4);}'
    + '.fc-loc-info[hidden]{display:none;}'
    + '.fc-loc-info:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px;}'
    + '.fc-loc-info-ico{position:absolute;left:9px;top:50%;transform:translateY(-50%);display:inline-flex;align-items:center;justify-content:center;pointer-events:none;font-size:10px;line-height:1;}'
    // A one-place control has nothing to open, so it must not offer a pointer
    // (the widget disables it — see the option-count rule in the render pass).
    + '.fc-loc-select[disabled]{cursor:default;}'
    + '.fc-loc-arrow{position:absolute;right:8px;pointer-events:none;color:var(--accent,#06b6d4);font-size:8px;line-height:1;}'
    + '.fc-updated-note{font-size:9px;color:var(--text-tertiary,#64748b);white-space:nowrap;flex-shrink:0;}'
    // ── Card padding (Forecast first pilot) ──────────────────────────
    // Only the CARD padding is tightened here; the header (.w-h) uses the
    // shared widget chrome sizing so its height matches every other widget
    // (user request: forecast header was visibly smaller than siblings).
    + '[data-widget="Forecast"] .widget{padding:12px 14px}'
    // No mini-state padding override: the collapsed box (84px = 12 + 30 + 30 +
    // 12) is owned by the one rule in src/styles/styles/_widgets.css. This card
    // used to tighten its own padding to `10px 14px` in mini, which is 2px
    // more row room than its neighbours had — the offset the user reported.
    // The ⋯ trigger's right-justify is GONE from here on purpose. It was a third
    // owner of `margin-left:auto` in one header (the hazard chip owned one, the
    // expand button another), and three auto margins SPLIT the free space
    // instead of pushing everything right — so the mode switcher and the
    // full-screen button floated in the middle with a gap before the (...). The
    // title is the spacer now (`.widget .w-h .w-title { flex:1 1 auto }`), which
    // leaves no free space for any of them to divide.
    + '[data-widget="Forecast"] .widget .w-h .wam-trigger{margin-left:2px}'
    + '@media (prefers-reduced-motion:reduce){.fc-hero-ico,.fc-hero-ico:hover,.fc-day-emoji,.fc-day-emoji:hover{animation:none!important}.fc-day-card{transition:none!important}.fc-hero,.fc-day-rain{transition:none!important}}';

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
    var t = _t;
    if (c.indexOf('rain') !== -1 || c.indexOf('drizzle') !== -1 || c.indexOf('shower') !== -1) return t('widget.forecast.condition.rain', 'Rain');
    if (c.indexOf('snow') !== -1 || c.indexOf('sleet') !== -1) return t('widget.forecast.condition.snow', 'Snow');
    if (c.indexOf('thunder') !== -1 || c.indexOf('storm') !== -1) return t('widget.forecast.condition.storm', 'Storm');
    if (c.indexOf('mist') !== -1 || c.indexOf('fog') !== -1 || c.indexOf('haze') !== -1) return t('widget.forecast.condition.fog', 'Fog');
    if (c.indexOf('cloud') !== -1 || c.indexOf('overcast') !== -1) return t('widget.forecast.condition.cloudy', 'Cloudy');
    if (c.indexOf('clear') !== -1) return t('widget.forecast.condition.sunny', 'Sunny');
    return cond.charAt(0).toUpperCase() + cond.slice(1).toLowerCase();
  }

  /**
   * Precipitation AMOUNT as renderable text: '5.6 mm', '12 mm', '' when the
   * payload states none.
   *
   * Providers carry `precipMm` as millimetres per 3h block and use `null` (not
   * 0) for "not measured", so a missing reading must print NOTHING — a "0 mm"
   * would claim a dry block nobody measured. The app's rain convention is
   * chance FIRST, amount after ('100% rain chance · 5.6 mm' — same order as the
   * Conditions card's '60–80% · 8 mm'), which is why this returns the amount
   * alone for the caller to append rather than a whole sentence.
   *
   * One decimal below 10 mm, whole numbers above: a 3h forecast block does not
   * have 0.1 mm precision at 12 mm. Mirrors the Trip Designer's conditions
   * tiles (renderers.mjs / environment.mjs) so the two surfaces cannot print a
   * different amount for one block.
   */
  function precipMmText(mm) {
    var v = Number(mm);
    if (!isFinite(v) || v <= 0) return '';
    return (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + ' mm';
  }

  /** The day's heaviest 3h precipitation AMOUNT (mm), or null when no slot
   *  states one. Reads the day's own start/peak/cold slots AND its hourly
   *  blocks — the same slots every other rain read on this card uses. */
  function dayPrecipPeak(day) {
    if (!day || typeof day !== 'object') return null;
    var peak = null;
    var take = function (slot) {
      if (slot && typeof slot.precipMm === 'number' && isFinite(slot.precipMm)
          && (peak === null || slot.precipMm > peak)) peak = slot.precipMm;
    };
    take(day.start); take(day.peak); take(day.cold);
    var hours = Array.isArray(day.hourly) ? day.hourly : [];
    for (var i = 0; i < hours.length; i++) take(hours[i] && hours[i].slot);
    return peak;
  }

  // Relative "last synced" label for the stale hint (offline-app step 5).
  // `ts` is the cached entry's store time (epoch ms) from the stale-data event.
  function _staleAgoLabel(ts) {
    try {
      var diff = Math.max(0, Date.now() - Number(ts || 0));
      var mins = Math.floor(diff / 60000);
      if (!isFinite(mins) || mins < 1) return _t('widget.forecast.justNow', 'just now');
      if (mins < 60) return mins + 'm ago';
      var hrs = Math.floor(mins / 60);
      if (hrs < 24) return hrs + 'h ago';
      return Math.floor(hrs / 24) + 'd ago';
    } catch (_) { return ''; }
  }

  /** Open the canonical place/location details view for the forecasted place. */
  function _openPlaceDetails(slotEl) {
    try {
      if (typeof window === 'undefined') return;
      var name = '';
      var lat = null, lon = null;
      try {
        if (slotEl && typeof slotEl.querySelector === 'function') {
          var nameEl = slotEl.querySelector('[data-bind="fc-meta-loc"]');
          if (nameEl && nameEl.textContent) name = String(nameEl.textContent).trim();
        }
      } catch (_) {}
      try {
        var tripAware = _resolveTripSurface(slotEl);
        var sel = tripAware ? _tripForecastLoc() : null;
        if (sel) {
          if (!name && sel.label) name = String(sel.label).trim();
          if (typeof sel.lat === 'number') lat = sel.lat;
          if (typeof sel.lon === 'number') lon = sel.lon;
          else if (typeof sel.lng === 'number') lon = sel.lng;
        } else {
          var home = getHomeLocation();
          if (home) {
            if (!name && home.name) name = String(home.name).trim();
            if (typeof home.lat === 'number') lat = home.lat;
            if (typeof home.lon === 'number') lon = home.lon;
            else if (typeof home.lng === 'number') lon = home.lng;
          }
        }
      } catch (_) {}
      if (!name || name === '--') return;

      var opts = { name: name };
      if (typeof lat === 'number' && typeof lon === 'number') { opts.lat = lat; opts.lon = lon; }

      // Canonical opener (place-details panel); SetLocationPanel now renders the
      // polished canonical location detail view. Preserve hook contract.
      if (typeof window.globalOpenPlaceDetails === 'function') {
        try { if (window.globalOpenPlaceDetails(opts)) return; } catch (_) {}
      }
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('place-details', Object.assign({ viewOnly: true }, opts), { push: true }); return; } catch (_) {}
      }
      if (typeof window.globalHandleLocationBadgeClick === 'function') {
        try { window.globalHandleLocationBadgeClick(); return; } catch (_) {}
      }
      var sheet = (typeof document !== 'undefined' && document.getElementById)
        ? document.getElementById('sheet-set-location')
        : null;
      if (sheet) {
        sheet.removeAttribute('hidden');
        sheet.classList.add('open');
        sheet.style.display = '';
      }
    } catch (_) { /* best-effort */ }
  }

  function _tempGradeClass(t) {
    if (typeof t !== 'number' || !isFinite(t)) return 'mild';
    if (t <= 0) return 'freezing';
    if (t <= 8) return 'cold';
    if (t <= 14) return 'mild';
    if (t <= 30) return 'warm';
    if (t <= 34) return 'hot';
    if (t <= 36) return 'warn';
    if (t <= 38) return 'severe';
    return 'extreme';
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

  // Canonical forecast location (unification): the ONE selection the
  // Conditions card, Insights and Trip Score all read. Returns
  // { key, label, payload } or null when there is no trip draft / no origin.
  // Never throws — a missing helper (standalone mount) degrades to null and
  // the caller keeps the home-base behavior.
  function _tripForecastLoc() {
    try {
      if (typeof window !== 'undefined' && typeof window.tdForecastLocForDraft === 'function') {
        return window.tdForecastLocForDraft();
      }
    } catch (_) { /* fall through to home base */ }
    return null;
  }

  // Map a canonical selection (payload + label) onto the location shape this
  // widget fetches with: coords when the payload carries them, else a name.
  function _locFromSelection(sel) {
    if (!sel) return null;
    var p = sel.payload;
    if (p && typeof p === 'object' && typeof p.lat === 'number') {
      return {
        lat: p.lat,
        lon: (typeof p.lon === 'number') ? p.lon : p.lng,
        name: sel.label || p.name || ''
      };
    }
    var name = sel.label || (typeof p === 'string' ? p : '');
    return name ? { name: name } : null;
  }

  // Persist the canonical forecast selection onto the ACTIVE TRIP draft. The
  // designer owns the live scratch state; widgets only ever see the deployed
  // draft, so that is the store this control writes. Every consumer reads it
  // back through tdForecastLocForDraft() — one key, one contract.
  function _writeSelection(key) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var raw = window.localStorage.getItem('td_shell_designer_draft');
      if (!raw) return;
      var d = JSON.parse(raw);
      if (!d || typeof d !== 'object') return;
      d.envForecastLoc = key;
      window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(d));
    } catch (_) { /* storage blocked — the pill still relabels */ }
  }

  // Mock scenarios are DEMO-ONLY (user rule): the dev scenario override
  // (td_weather_mock_scenario) shapes synthetic weather for the no-key demo
  // fallback — it must NEVER override a real OpenWeather key. This fetch is
  // only reached when the demo pre-check passed (key available), so the RPC
  // always runs in 'live' mode; the demo path applies the scenario via
  // WeatherDemoState.getDemoScenario() in _buildDemoWeather instead.
  function _weatherLocInfo(location) {
    if (!location) return location;
    // Name-only selection → hand the label to the RPC (it geocodes
    // server-side), same call shape the Conditions card uses.
    if (typeof location === 'string') return location;
    if (typeof location.lat !== 'number') return location.name || '';
    var lon = (typeof location.lon === 'number') ? location.lon : location.lng;
    return { lat: location.lat, lon: lon, name: location.name || '' };
  }

  // 'auto' = follow the user's weather source (Weather settings panel); the
  // cached-rpc wrapper resolves it to 'live' or 'weathernext'.
  function _weatherMode() {
    return 'auto';
  }

  // ── Populated template: renders UI structure, data filled later ──
  // Built per mount (not a module-level constant): BaseWidget.header and the
  // _t() labels below resolve the locale at BUILD time, so a constant froze
  // them at import and a language switch could never reach them (user report:
  // the Forecast card stayed English). Rebuilding reads the current locale.
  function buildPopulatedTemplate() { return (function () {
    var h = window.BaseWidget.header('🌤️', 'Forecast', null, {
      titleId: 'forecast-widget-title',
      i18nKey: 'widget.title.forecast',
      metaHtml: '<button type="button" class="wt-haz-chip" data-bind="fc-haz-chip" aria-haspopup="dialog" hidden></button><span class="w-meta" data-bind="fc-meta">' + _esc(_t('widget.forecast.status.live', 'Live data')) + '</span>',
      // Segmented mode switcher + trend toggle button (mockup: Today is the
      // active default; the user's last choice persists under td_fc_view_mode).
      actionsHtml: '<div class="fc-mode-switcher" role="group" aria-label="' + _esc(_t('widget.forecast.mode.group', 'Forecast display mode')) + '">' +
        '<button type="button" class="fc-mode-btn" data-fc-mode="today" aria-pressed="true" title="' + _esc(_t('widget.forecast.mode.today', "Today's hourly weather")) + '" aria-label="' + _esc(_t('widget.forecast.mode.today', "Today's hourly weather")) + '"><span aria-hidden="true">' + ((typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS.svgClock) || '🕒') + '</span></button>' +
        '<button type="button" class="fc-mode-btn" data-fc-mode="5day" aria-pressed="false" title="' + _esc(_t('widget.forecast.mode.5day', '5-Day forecast')) + '" aria-label="' + _esc(_t('widget.forecast.mode.5day', '5-Day forecast')) + '"><span aria-hidden="true">' + ((typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS.svgCalendar) || '📅') + '</span></button>' +
      '</div>'
    });

    // Mini-preview: shown when widget is collapsed
    var miniPreview = '<div class="widget-mini-preview fc-mini-preview" id="fc-mini-preview">' +
      '<span class="fc-mp-emoji" aria-hidden="true" data-bind="fc-mp-emoji">' + _conditionIcon('partly-cloudy', 22) + '</span>' +
      // NOW first, then TODAY, then the range (user request: "it should say Now
      // [now temp] Today [Max and min] temp"). The order is the sentence: the
      // reading outside right now, then the day it belongs to, then the high and
      // low that label. With "Today" first the eye read a day label followed by
      // two unlabelled degrees and could not tell which pair was the range — the
      // label has to sit against the numbers it names, not against the emoji.
      '<span class="fc-mp-now-wrap">' +
        '<span class="fc-mp-now-lbl">' + _esc(_t('at.hero.wx.now', 'Now')) + '</span>' +
        '<span class="fc-mp-now" data-bind="fc-mp-now" title="' + _esc(_t('at.hero.wx.now', 'Now')) + '">--</span>' +
      '</span>' +
      // The label of the PAIR below it: two bare degrees beside "Now 19°" read as
      // three temperatures until this says whose they are.
      '<span class="fc-mp-txt">' + _esc(_t('widget.forecast.today', 'Today')) + '</span>' +
      '<span class="fc-mp-range">' +
        '<span class="fc-mp-hl" data-fc-mini-max="1">' + _esc(_t('widget.forecast.mini.max', 'Max')) + '</span>' +
        '<span class="fc-mp-high" data-bind="fc-mp-high">--</span>' +
      '</span>' +
      '<span class="fc-mp-range">' +
        '<span class="fc-mp-hl" data-fc-mini-min="1">' + _esc(_t('widget.forecast.mini.min', 'Min')) + '</span>' +
        '<span class="fc-mp-low" data-bind="fc-mp-low">--</span>' +
      '</span>' +
    '</div>';

    // Today hero strip (aligned with Forecast Detail hierarchy; keeps hourly
    // telemetry in the Today view below).
    var heroHtml =
      '<div class="fc-hero">' +
        '<div class="fc-hero-left">' +
          '<span class="fc-hero-ico" aria-hidden="true" data-bind="fc-hero-emoji">' + _conditionIcon('partly-cloudy', 38) + '</span>' +
          '<div class="fc-hero-main">' +
            // TODAY card identity (user request): badge label with a live dot;
            // text hydrates at render with the localized Today + calendar date.
            '<span class="fc-hero-today" data-bind="fc-hero-today">--</span>' +
            '<span class="fc-hero-cond" data-bind="fc-hero-cond">--</span>' +
            '<span class="fc-hero-takeaway" data-bind="fc-hero-takeaway"></span>' +
            '<span class="fc-hero-sub" data-bind="fc-hero-sub" hidden aria-hidden="true"></span>' +
          '</div>' +
        '</div>' +
        '<div class="fc-hero-right">' +
          '<div class="fc-hero-range" data-bind="fc-hero-range">-- / --</div>' +
          '<div class="fc-hero-range-cap">' + _esc(_t('widget.forecastFull.highLow', 'High / Low')) + '</div>' +
        '</div>' +
        '<div class="fc-hero-nowrow" data-bind="fc-hero-nowrow">' +
          '<div class="fcf-hero-now" role="group" aria-label="' + _esc(_t('widget.forecastFull.now', 'Current conditions')) + '">' +
            '<span class="fcf-hero-now-main">' +
              // NOW marker (contract): data-bind + tag text/class used by tests.
              '<span class="fc-hero-nowline" data-bind="fc-hero-nowline" hidden>' +
                '<span class="fcf-hero-now-live" aria-hidden="true"></span>' +
                '<span class="fcf-hero-now-tag fc-hero-now-tag">' + _esc(_t('widget.forecastFull.nowLabel', 'Now')) + '</span>' +
              '</span>' +
              '<span class="fc-hero-nowhint">' + _esc(_t('widget.forecastFull.nowLabel', 'Now')) + '</span>' +
              '<span class="fcf-hero-now-ico" aria-hidden="true" data-bind="fc-hero-now-ico"></span>' +
              // The condition WORD the glyph stands for ("Fog"), so the icon is
              // never the only statement of the current condition.
              '<span class="fcf-hero-now-cond" data-bind="fc-hero-now-cond"></span>' +
              '<span class="fc-hero-temp fcf-hero-now-temp" data-bind="fc-hero-temp">--</span>' +
              '<span class="fcf-hero-now-feel" data-bind="fc-hero-now-feel"></span>' +
            '</span>' +
            '<span class="fcf-hero-now-cells">' +
              '<span class="fcf-hero-now-cell" data-bind="fc-hero-now-rain"></span>' +
              '<span class="fcf-hero-now-cell" data-bind="fc-hero-now-wind"></span>' +
              '<span class="fcf-hero-now-cell" data-bind="fc-hero-now-humidity"></span>' +
            '</span>' +
          '</div>' +
        '</div>' +
        '<span class="fc-hero-warn" data-bind="fc-hero-warn" hidden></span>' +
      '</div>';

    // Today Mode View (mockup Mode 1 — active by default; per-metric labels
    // localize. The 4th telemetry cell is always REAL Cloud Cover: the
    // standard OWM endpoints never return a UV index, so the grid never
    // claims one (user rule: mock/demo must match what the server sends).
    var todayViewHtml = '<div class="fc-today-view active" id="fc-today-view">' +
      // Today hazards render as the shared fcf-haz-card action list; the
      // host stays empty+hidden on clear days and is filled at data time.
      '<div class="fcf-haz-list" data-bind="fc-haz-cards" hidden></div>' +
      // Telemetry moved into hero "Now" row (detail-aligned); keep hidden
      // data-bind stubs so existing fill logic/tests/contracts remain intact.
      '<div class="fc-today-telemetry" hidden aria-hidden="true">' +
        '<span class="tel-val" data-bind="fc-today-feel">--</span>' +
        '<span class="tel-val" data-bind="fc-today-wind">--</span>' +
        '<span class="tel-val" data-bind="fc-today-humidity">--</span>' +
        '<span class="tel-val" data-bind="fc-today-clouds">--</span>' +
      '</div>' +
      '<div class="fc-today-hourly">' +
        // The title row is the collapse toggle (same fold idiom as Forecast
        // Detail's module shells): the left button carries the section title
        // + rotating chevron; the right label (Local Time) stays outside the
        // button so it never scrolls away from the strip's meaning.
        '<div class="fc-hourly-title">' +
          '<button type="button" class="fc-hourly-fold" aria-expanded="false" aria-controls="fc-hourly-wrap">' +
            '<span>' + _esc(_t('widget.forecast.today.hourlyTitle', 'Hourly Telemetry')) + '</span>' +
            '<span class="fc-hourly-chev" aria-hidden="true">▾</span>' +
          '</button>' +
          '<span class="fcf-module-meta" data-bind="fc-hourly-range"></span>' +
        '</div>' +
        '<div class="fc-hourly-wrap" id="fc-hourly-wrap" hidden>' +
          '<div class="fc-hourly-scroll" id="fc-hourly-scroll" data-bind="fc-hourly-scroll"></div>' +
          '<button type="button" class="fc-scroll-cue" id="fc-hourly-scroll-cue" aria-label="' + _esc(_t('widget.forecast.today.scrollRight', 'Scroll hourly forecast right')) + '" title="' + _esc(_t('widget.forecast.today.scrollMore', 'Scroll right for more hours')) + '"><span class="scroll-cue-arrow" aria-hidden="true">›</span></button>' +
        '</div>' +
      '</div>' +
    '</div>';

    // Build 5 placeholder day cards in a compact 5-column grid. Each card
    // is a slim 4-row stack (user request 2026-09: too much vertical
    // height): name / emoji / one-line high·low / one-line rain·trip-chip.
    // The high+low pair stays two separate spans (grading + test contract)
    // inside a shared .fc-day-temps row.
    var cardsHtml = '';
    var dayLabels = [_t('widget.forecast.today','Today'), _t('common.day.tue','Tue'), _t('common.day.wed','Wed'), _t('common.day.thu','Thu'), _t('common.day.fri','Fri')];
    for (var di = 0; di < 5; di++) {
      var isToday = di === 0;
      cardsHtml +=
        '<div class="fc-day-card' + (isToday ? ' fc-day-today' : '') + '" data-bind="fc-day-' + di + '" data-fc-day="' + di + '">' +
          '<span class="fc-day-haz" data-bind="fc-haz-' + di + '" hidden></span>' +
          '<span class="fc-day-name" data-bind="fc-name-' + di + '">' + dayLabels[di] + '</span>' +
          '<span class="fc-day-emoji" data-bind="fc-emoji-' + di + '">' + _conditionIcon('partly-cloudy', 20) + '</span>' +
          '<span class="fc-day-temps">' +
            '<span class="fc-day-high fc-grade-mild" data-bind="fc-high-' + di + '">--</span>' +
            '<span class="fc-day-low fc-grade-mild" data-bind="fc-low-' + di + '">--</span>' +
          '</span>' +
          '<span class="fc-day-rain" data-bind="fc-rain-' + di + '"></span>' +
          '<span class="fc-trip-chip" data-bind="fc-trip-' + di + '" hidden></span>' +
        '</div>';
    }

    // 5-Day Mode View (the switcher reveals it; Today is the default mode)
    var fiveDayViewHtml = '<div class="fc-5day-view" id="fc-5day-view">' +
      '<div class="fc-card-strip" id="fc-cards-row">' + cardsHtml + '</div>' +
    '</div>';

    // Location + updated-at line with Interactive Pill. The timestamp states
    // when the SHOWN payload was fetched (see _fcUpdatedLabel), never the paint
    // clock — a cache hit must not look freshly refreshed.
    var metaLine = '<div class="fc-meta-line" data-bind="fc-meta-line">' +
      '<div class="fc-loc-pill-wrap">' +
        '<span class="fc-loc-pill">' +
          '<span aria-hidden="true" class="fc-loc-pill-pin"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg></span> <b data-bind="fc-meta-loc">--</b>' +
        '</span>' +
        '<select class="fc-loc-select" id="fc-loc-select" aria-label="' + _esc(_t('widget.forecast.loc.ariaTrip', 'Select location or waypoint')) + '">' +
          '<option value="base" selected>📍 ' + _esc(_t('widget.forecast.loc.base', 'Base Location')) + '</option>' +
        '</select>' +
        '<span class="fc-loc-arrow" aria-hidden="true">▾</span>' +
        '<button type="button" class="fc-loc-info" id="fc-loc-info" hidden aria-haspopup="dialog" aria-label="' + _esc(_t('shell.sheet.title.place-details', 'Location Details')) + '"><span class="fc-loc-info-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg></span></button>' +
      '</div>' +
      '<span class="fc-updated-note">' + _esc(_t('widget.forecast.updated', 'Updated')) + ' <b data-bind="fc-meta-time">--</b></span>' +
      '<span class="fc-stale-note" data-bind="fc-stale-note" hidden>' +
        '<span aria-hidden="true">⚠️</span> <b data-bind="fc-stale-text"></b>' +
      '</span>' +
    '</div>';

    var body = h + miniPreview + heroHtml + todayViewHtml + fiveDayViewHtml + metaLine;
    return '<style>' + FORECAST_CSS + '</style>' + window.BaseWidget.container(body, null, { labelledBy: 'forecast-widget-title' });
  })(); }

  // ── Trip context is a PROPERTY OF THE SURFACE ────────────────
  // The Forecast widget used to infer a trip context by reaching into the
  // active-trip draft from ANY mount, so the DASHBOARD card decorated itself
  // with the trip's day range, the trip's waypoints and the "original trip
  // window" note (user report: "when mounted on the dashboard, it should only
  // show the forecast without taking into account the active trip"). A mount
  // that DECLARES the trip now gets the trip layer; every other mount is a
  // plain forecast for a place — exactly what a user with no trip already
  // sees, so the plain path is not new behavior.
  //
  // Two declarations are accepted, both already canonical in this repo:
  //   • props.activeTripSummary === true — the widget-canvas flag the Active
  //     Trip passes to every widget it mounts (MapWidget, JournalWidget and
  //     the elevation surfaces branch on it);
  //   • props.surface === 'active' | 'dashboard' — the full-panel surface prop
  //     globalOpenWidgetFullPanel() attaches (TripDialerWidget branches on it),
  //     which is why the Forecast Detail panel needs no extra plumbing.
  //
  // The answer sticks to the SLOT because the widget re-mounts itself
  // (location change, ↻ Refresh, the location select) WITHOUT props: a remount
  // must not silently change which surface it is. An explicit declaration
  // always wins, so a caller can force the layer either way. Exported so the
  // Forecast Detail panel reads the one rule instead of a second copy.
  var FC_NO_TRIP = { hasTrip: false, startIsOutside: false, overlapping: false, inTrip: function () { return false; } };

  function _resolveTripSurface(slotEl, props) {
    if (!slotEl) return false;
    var declared = null;
    if (props && typeof props.activeTripSummary === 'boolean') {
      declared = props.activeTripSummary === true;
    } else if (props && (props.surface === 'active' || props.surface === 'dashboard')) {
      declared = props.surface === 'active';
    }
    if (declared !== null) slotEl.__fcTripAware = declared;
    return slotEl.__fcTripAware === true;
  }

  // ── Fill in real data into the already-rendered template ─────
  // Trip day-range (user request): resolves the active trip's start date +
  // duration from the signed-in draft (td_shell_designer_draft), then maps
  // each forecast day (by its date) to whether it falls inside the trip.
  // Returns { startLabel, endLabel, inTrip(i), hasTrip, startIsOutside,
  // overlapping } so the cards can highlight the range with the green tint
  // + Trip chip (the explanatory note was removed per user request).
  //
  // It is only ever CONSULTED by a mount that declared `activeTripSummary`
  // (see _slotTripAware) — the resolver itself stays trip-only so the Full
  // panel keeps importing the one rule rather than a second copy.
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
    out.startMs = startMs;
    out.endMs = (dur > 0 && dur < 1) ? (startMs + dur * 86400000) : (startMs + dayCount * 86400000);
    out.draft = draft;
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
    var stats = { rain: null, wind: null, humidity: null, clouds: null, precipMm: null };
    stats.precipMm = dayPrecipPeak(day);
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

  // Hazard action labels (Remind / Add-to-calendar toasts) — same keys as
  // Forecast Detail's helper so both surfaces show identical copy; handed to
  // the shared WeatherHazardCard wiring at render time.
  function _hazardCardActionLabels() {
    return {
      reminderSet: _t('widget.forecastFull.reminderSet', 'Reminder set'),
      eventAdded: _t('widget.forecastFull.toastEventAdded', 'Event added to calendar'),
      eventFailed: _t('widget.forecastFull.toastEventFailed', 'Failed to add event to calendar'),
      icsSaved: _t('widget.forecastFull.toastIcsSaved', 'Calendar event downloaded'),
      icsFailed: _t('widget.forecastFull.toastIcsFailed', 'Failed to create calendar event'),
      noTime: _t('widget.forecastFull.toastNoTime', 'Hazard time unavailable — try another day')
    };
  }

  // When the SHOWN payload was fetched, as HH:MM — mirrors the full panel's
  // _fcfDataStamp. `fetchedAt` is stamped server-side on the real fetch and
  // preserved by the caches, so a cache hit states its true age; older
  // payloads fall back to the provider's observation time. Never the paint
  // clock: that made every cache hit look freshly refreshed.
  function _fcUpdatedLabel(wx) {
    var at = null;
    if (wx && typeof wx.fetchedAt === 'number' && isFinite(wx.fetchedAt) && wx.fetchedAt > 0) at = wx.fetchedAt;
    else if (wx && typeof wx.lastUpdatedRaw === 'number' && isFinite(wx.lastUpdatedRaw) && wx.lastUpdatedRaw > 0) at = wx.lastUpdatedRaw;
    else if (wx && wx.current && typeof wx.current.dt === 'number' && isFinite(wx.current.dt) && wx.current.dt > 0) at = wx.current.dt * 1000;
    if (at !== null) {
      var d = new Date(at);
      if (!isNaN(d.getTime())) {
        return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      }
    }
    if (wx && typeof wx.lastUpdated === 'string' && /^\d{1,2}:\d{2}$/.test(wx.lastUpdated)) return wx.lastUpdated;
    return '';
  }

  function _renderData(slotEl, weather) {
    // The reading is attached AT THE SEAM, for every payload shape: the RPC
    // result, a `props.weather` handed in by the dashboard, and a cached copy
    // that was stored before the engine shipped all reach this one function.
    // Relying on the payload's own `effectiveC` made the "Activa" chip depend
    // on which surface built it (user report 2026-11: "we do have the weather
    // for that trip cached and fetched"). `_withEffectiveReading` is idempotent
    // — a reading that is already there is kept.
    weather = _withEffectiveReading(weather);
    var setText = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].textContent = String(val == null ? '' : val); }
    };
    var setHtml = function (bind, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].innerHTML = String(val == null ? '' : val); }
    };
    var _fcIco = function (name, fallbackSvg) {
      try { var ic = (typeof window !== 'undefined' && window.UL_ICONS) || {}; if (name && ic[name]) return ic[name]; } catch (_) {}
      return fallbackSvg || '';
    };
    var _SVG_DROP = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5s5 5.2 5 9a5 5 0 1 1-10 0c0-3.8 5-9 5-9z"></path></svg>';
    var _fcCell = function (ico, text) {
      return '<span class="fcf-hero-now-ico" aria-hidden="true">' + ico + '</span><span>' + _esc(String(text || '')) + '</span>';
    };
    var setAttr = function (bind, attr, val) {
      var els = slotEl.querySelectorAll('[data-bind="' + bind + '"]');
      for (var i = 0; i < els.length; i++) { els[i].setAttribute(attr, String(val)); }
    };

    if (!weather || !weather.days || weather.days.length === 0) {
      return;
    }

    var days = weather.days.slice(0, FORECAST_DAYS_SHOWN);

    // Trip day-range (user request): resolve once so the day-card loop and
    // the note share one truth. A mount that did not declare a trip context
    // gets the neutral window, and every trip-derived decoration below reads
    // from that one decision — the day cards' tint/chips, the hour chips'
    // in-trip state and the trip-window hazard classification. The date
    // resolver is never even called, so a dashboard card cannot pick the
    // trip up by accident.
    var tripAware = _resolveTripSurface(slotEl);
    var tripWin = tripAware ? _readTripWindow(days) : FC_NO_TRIP;

    // Location + updated-at (user request): the forecast is for the trip's
    // CANONICAL selection on a trip surface, else the home location — the
    // same place the Conditions card and the other widgets forecast.
    var locName = '--';
    try {
      var _sel = tripAware ? _tripForecastLoc() : null;
      if (_sel && _sel.label) {
        locName = _sel.label;
      } else {
        var locMeta = getHomeLocation();
        if (locMeta && locMeta.name) locName = locMeta.name;
      }
    } catch (_) {}
    try {
      setText('fc-meta-loc', locName);
      setText('fc-meta-time', _fcUpdatedLabel(weather) || '--');
    } catch (_) {}

    try {
      var isOverdue = tripAware && typeof window !== 'undefined' && window.atActiveTripOverdue && window.atActiveTripOverdue();
      if (isOverdue) {
        var staleNote = slotEl.querySelector('[data-bind="fc-stale-note"]');
        var staleText = staleNote && slotEl.querySelector('[data-bind="fc-stale-text"]');
        if (staleNote && staleText) {
          staleText.textContent = _t('widget.forecast.staleTrip', 'Forecast shown for the original trip window');
          staleNote.hidden = false;
        }
      }
    } catch (_) {}

    try {
      var locSelect = slotEl.querySelector('#fc-loc-select');
      if (locSelect) {
        // The option list is the trip's places, so a mount that did not
        // declare a trip context reads NO draft and keeps the one plain
        // option — the same shape a user with no trip has always seen.
        var draft = null;
        if (tripAware && typeof window !== 'undefined' && window.localStorage) {
          var raw = window.localStorage.getItem('td_shell_designer_draft');
          if (raw) { try { draft = JSON.parse(raw); } catch (_) {} }
        }
        // Canonical option list (unification): the SAME Home / Destination /
        // stop list the Conditions card chip row offers, with the trip's
        // current selection marked — so this control mirrors one selection
        // instead of freezing on a single "Base Location" stub.
        var optsHtml = '';
        if (draft && typeof window.tdEnvLocOptions === 'function') {
          try {
            var canonOpts = window.tdEnvLocOptions(draft) || [];
            var selKey = (typeof window.tdEnvSelectedLocKey === 'function')
              ? window.tdEnvSelectedLocKey(draft) : (draft.envForecastLoc || 'origin');
            var buf = '';
            for (var oi = 0; oi < canonOpts.length; oi++) {
              var co = canonOpts[oi];
              buf += '<option value="' + _esc(co.key) + '"'
                + (co.key === selKey ? ' selected' : '') + '>'
                + _esc(co.label) + '</option>';
            }
            optsHtml = buf;
          } catch (_) { optsHtml = ''; }
        }
        if (!optsHtml) {
          optsHtml = '<option value="base" selected>📍 ' + _esc(locName) + '</option>';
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
        }
        locSelect.innerHTML = optsHtml;
        // Nothing to choose = not a chooser. A tripless card must not offer a
        // ▾ that opens a one-item list, and the label has to say what the
        // control is: a place on a plain mount, a place-or-stop on a trip one.
        // The count comes from the markup that was just built, so it holds in
        // a real DOM and in the test harness alike.
        var optionCount = (optsHtml.match(/<option/g) || []).length;
        var nothingToChoose = optionCount <= 1;
        locSelect.setAttribute('aria-label', _t(tripAware ? 'widget.forecast.loc.ariaTrip' : 'widget.forecast.loc.aria',
          tripAware ? 'Select location or waypoint' : 'Forecast location'));
        locSelect.disabled = nothingToChoose;
        // One place = nothing to choose, so the control is the PLACE, not a
        // picker: hide the (dead) select and let the overlay button under the
        // same pill open what we know about it (user request). A trip surface
        // with several places keeps the select and no button.
        locSelect.hidden = nothingToChoose;
        var infoBtn = slotEl.querySelector('.fc-loc-info');
        if (infoBtn) {
          infoBtn.hidden = !nothingToChoose;
          infoBtn.setAttribute('aria-label', _t('shell.sheet.title.place-details', 'Location Details') + ' · ' + locName);
        }
        var arrowEl = slotEl.querySelector('.fc-loc-arrow');
        if (arrowEl && arrowEl.style) arrowEl.style.visibility = nothingToChoose ? 'hidden' : '';
      }
    } catch (_) {}

    // Mini-preview
    if (days.length > 0) {
      var d0 = days[0];
      // The day's range and current reading come from the SAME helpers the
      // hero uses (user report 2026-11: the collapsed card showed "Now --
      // Today -- --" while the hero right below it read 11° / 11°). Today's
      // payload can carry its reading only in `current` — no actualHigh/Low,
      // no hourly slots — and the mini used to read those fields alone.
      var _mpRange = _dayRange(d0, weather.current);
      var mpHigh = _mpRange.high, mpLow = _mpRange.low, mpCond = '';
      if (d0.hourly && d0.hourly.length > 0) {
        for (var mphi = 0; mphi < d0.hourly.length; mphi++) {
          var mphs = d0.hourly[mphi];
          var mpSlot = (mphs && mphs.slot) || mphs;
          if (mpSlot) {
            if (typeof mpSlot.temp === 'number') {
              if (mpHigh === null || mpSlot.temp > mpHigh) mpHigh = mpSlot.temp;
              if (mpLow === null || mpSlot.temp < mpLow) mpLow = mpSlot.temp;
            }
            if (mphi >= 11 && mphi <= 13 && mpSlot.condition && !mpCond) {
              mpCond = mpSlot.condition;
            }
          }
        }
      }
      if (!mpCond && d0.start && d0.start.condition) mpCond = d0.start.condition;
      if (!mpCond && weather.current && weather.current.condition) mpCond = weather.current.condition;
      if (!mpCond) mpCond = 'partly-cloudy';
      setHtml('fc-mp-emoji', _conditionIcon(mpCond, 22));
      // The CURRENT reading, from whatever shape this forecast carries it in:
      // an explicit "now", the day's live current block, or the nearest hourly
      // slot — the same `_nowReading` the hero uses, so the two can never
      // disagree. A missing reading stays `--` rather than borrowing the high,
      // which would state a temperature nobody measured.
      var mpNow = null;
      try { mpNow = _nowReading(d0, weather.current); } catch (_) { mpNow = null; }
      setText('fc-mp-now', mpNow != null ? Math.round(mpNow) + '°' : '--');
      setText('fc-mp-high', mpHigh != null ? Math.round(mpHigh) + '°' : '--');
      setText('fc-mp-low', mpLow != null ? Math.round(mpLow) + '°' : '--');
    }

    // Today hero
    var hero = days[0];
    if (hero) {
      var hRange = _dayRange(hero, weather.current);
      var hHigh = hRange.high, hLow = hRange.low, hRain = 0, hCond = '';
      if (hero.hourly && hero.hourly.length > 0) {
        for (var hhi = 0; hhi < hero.hourly.length; hhi++) {
          var hs = hero.hourly[hhi];
          var hSlotH = (hs && hs.slot) || hs;
          if (hSlotH) {
            if (typeof hSlotH.temp === 'number') {
              if (hHigh === null || hSlotH.temp > hHigh) hHigh = hSlotH.temp;
              if (hLow === null || hSlotH.temp < hLow) hLow = hSlotH.temp;
            }
            if (typeof hSlotH.rain === 'number' && hSlotH.rain > hRain) hRain = hSlotH.rain;
            if (hhi >= 11 && hhi <= 13 && hSlotH.condition && !hCond) hCond = hSlotH.condition;
          }
        }
      }
      if (!hCond && hero.start && hero.start.condition) hCond = hero.start.condition;
      var temp = _nowReading(hero, weather.current);
      if (temp == null) temp = hHigh;
      setHtml('fc-hero-emoji', _conditionIcon(hCond, 38));
      setText('fc-hero-cond', _shortCondition(hCond) || '--');
      var grade = _tempGradeClass(temp);
      setAttr('fc-hero-cond', 'class', 'fc-hero-cond fc-grade-' + grade);
      // Chance leads, AMOUNT follows (same order as the Conditions card): the
      // hero used to state rain as a probability alone, so a 5.6 mm block and a
      // trace read identically (user report: "we are missing rain mm"). The
      // amount comes from the day's own slots, then the live current block.
      var hMm = dayPrecipPeak(hero);
      if (hMm === null && weather.current && typeof weather.current.precipMm === 'number') {
        hMm = weather.current.precipMm;
      }
      var hMmText = precipMmText(hMm);
      var heroSubParts = [];
      if (hRain > 0) heroSubParts.push(_t('widget.forecast.rainChanceShort', '{pct}% rain chance').replace('{pct}', String(Math.round(hRain))));
      else if (hCond) heroSubParts.push(_t('widget.forecast.mostlyCondition', 'Mostly {condition}').replace('{condition}', _shortCondition(hCond)));
      if (hMmText) heroSubParts.push(hMmText);
      setText('fc-hero-sub', heroSubParts.join(' · '));
      setText('fc-hero-temp', temp != null ? Math.round(temp) + '°' : '--');
      // Theme color grading: the hero temp tints with the temperature
      // (freezing → cold blue … hot → red), same grade scale as the day cards.
      setAttr('fc-hero-temp', 'class', 'fc-hero-temp fc-grade-' + grade);
      setText('fc-hero-range', (hHigh != null ? Math.round(hHigh) + '°' : '--') + ' / ' + (hLow != null ? Math.round(hLow) + '°' : '--'));
      // TODAY card identity: the hero label hydrates to the localized Today
      // plus the calendar date when the provider supplies one.
      setText('fc-hero-today', _t('widget.forecast.today', 'Today') + (hero.dateLabel ? ' ' + hero.dateLabel : ''));
      // The NOW tag only claims "current" when real current data exists.
      var heroNowLine = slotEl.querySelector('[data-bind="fc-hero-nowline"]');
      var hasCurrent = !!(weather.current && typeof weather.current.temp === 'number');
      if (heroNowLine) {
        heroNowLine.hidden = !hasCurrent;
        if (hasCurrent) { if (heroNowLine.removeAttribute) heroNowLine.removeAttribute('hidden'); }
        else if (heroNowLine.setAttribute) heroNowLine.setAttribute('hidden', '');
      }
      var heroNowHint = slotEl.querySelector('.fc-hero-nowhint');
      if (heroNowHint) heroNowHint.style.display = hasCurrent ? 'none' : '';
      // Detail-aligned "Now" summary in hero (user request): mirror Forecast Detail
      // now row cells; telemetry grid removed from visible Today view below.
      try {
        var curNow = (weather && weather.current) || {};
        var heroStats = _dayStats(hero);
        // Prefer the seasonally-aware reading when the payload carries one; the
        // label changes with it so "Feels" is never used for a number the
        // provider did not state (js/effective-temperature.mjs).
        var _feelMode = 'tripdialer';
        try {
          if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function') {
            var _fm = window.getWeatherFeelMode();
            if (_fm === 'openweather') _feelMode = 'openweather';
          }
        } catch (_) {}
        var _providerFeel = (function (v1, v2, v3, v4, v5, v6, v7) {
          function _p(v) {
            if (typeof v === 'number' && isFinite(v)) return v;
            if (typeof v === 'string') { var m = v.match(/-?\d+(?:[.,]\d+)?/); if (m) { var n = parseFloat(m[0].replace(',', '.')); return isFinite(n) ? n : null; } }
            return null;
          }
          var n = _p(v1); if (n == null) n = _p(v2); if (n == null) n = _p(v3); if (n == null) n = _p(v4); if (n == null) n = _p(v5); if (n == null) n = _p(v6);
          if (n == null && v7 && typeof v7 === 'object') n = _p(v7.feels_like);
          return n;
        })(curNow.feel, curNow.feelsC, curNow.feelsLike, curNow.feels_like, curNow.apparentTemperature, curNow.apparentTemp, curNow.main);
        var nowActive = typeof curNow.effectiveC === 'number' ? curNow.effectiveC : null;
        var _useActiveFeel = (_feelMode === 'tripdialer' && nowActive != null);
        var nowFeel = _useActiveFeel ? nowActive
          : (_providerFeel != null ? _providerFeel : (nowActive != null ? nowActive : (typeof curNow.temp === 'number' ? curNow.temp : null)));
        var nowWind = typeof curNow.wind === 'number' ? curNow.wind : heroStats.wind;
        var nowHum = typeof curNow.humidity === 'number' ? curNow.humidity : heroStats.humidity;
        var nowRain = typeof curNow.rain === 'number' ? curNow.rain : (hRain > 0 ? hRain : null);
        var nowMm = precipMmText(typeof curNow.precipMm === 'number' ? curNow.precipMm : dayPrecipPeak(hero));
        var nowCond = (curNow && typeof curNow.condition === 'string' && curNow.condition) ? curNow.condition : hCond;
        setHtml('fc-hero-now-ico', nowCond ? _conditionEmoji(nowCond) : '');
        // The glyph never stands alone: the same reading names itself in words.
        setText('fc-hero-now-cond', nowCond ? _shortCondition(nowCond) : '');
        if (nowFeel != null) {
          var _feelKind = _useActiveFeel ? 'active' : 'feels';
          var _feelTempTxt = Math.round(nowFeel) + '°';
          try {
            var _feelEl = slotEl.querySelector('[data-bind="fc-hero-now-feel"]');
            if (_feelEl) {
              if (_feelKind === 'active') {
                if (_feelEl.tagName !== 'BUTTON') {
                  var _feelBtn = document.createElement('button');
                  _feelBtn.type = 'button';
                  _feelBtn.setAttribute('data-bind', 'fc-hero-now-feel');
                  _feelEl.parentNode.replaceChild(_feelBtn, _feelEl);
                  _feelEl = _feelBtn;
                }
                _feelEl.className = 'fcf-hero-now-active';
                _feelEl.textContent = _t('widget.forecastFull.active', 'Real feel') + ' ' + _feelTempTxt;
                _feelEl.setAttribute('data-fcf-active-explain', '1');
                _feelEl.removeAttribute('data-feel-kind');
                _feelEl.setAttribute('aria-label', _t('widget.forecast.activeExplainAria', 'Trip Dialed Real Feel: {temp}°. Tap to learn why.').replace('{temp}', String(Math.round(nowFeel))));
                _feelEl.setAttribute('title', _t('widget.forecast.activeExplainTitle', 'Tap to learn why this is the Trip Dialed Real Feel temperature'));
                _feelEl.disabled = false;
              } else {
                if (_feelEl.tagName !== 'SPAN') {
                  var _feelSpan = document.createElement('span');
                  _feelSpan.setAttribute('data-bind', 'fc-hero-now-feel');
                  _feelEl.parentNode.replaceChild(_feelSpan, _feelEl);
                  _feelEl = _feelSpan;
                }
                _feelEl.className = 'fcf-hero-now-feel fc-grade-' + _tempGradeClass(nowFeel);
                _feelEl.textContent = _t('widget.forecastFull.feels', 'Feels') + ' ' + _feelTempTxt;
                _feelEl.removeAttribute('data-fcf-active-explain');
                _feelEl.setAttribute('data-feel-kind', 'feels');
                _feelEl.removeAttribute('aria-label');
                _feelEl.removeAttribute('title');
              }
            }
            var _airTemp = (typeof curNow.temp === 'number') ? curNow.temp : (typeof temp === 'number' ? temp : null);
            var _feelsLike = _providerFeel;
            var _effMeta = (curNow && curNow.effectiveMeta) ? curNow.effectiveMeta : null;
            if (!_effMeta && nowActive != null && typeof window !== 'undefined' && window.EffectiveTemperature) {
              try {
                var _et = window.EffectiveTemperature;
                var _res = null;
                if (_et && typeof _et.forSlot === 'function') {
                  _res = _et.forSlot(curNow || {}, null, {});
                } else if (_et && typeof _et.compute === 'function') {
                  _res = _et.compute({
                    tempC: _airTemp,
                    feelsLikeC: _feelsLike,
                    windKmh: (typeof curNow.wind === 'number') ? curNow.wind : nowWind,
                    humidityPct: (typeof curNow.humidity === 'number') ? curNow.humidity : nowHum
                  }, {});
                }
                if (_res && _res.ok) {
                  _effMeta = { available: _res.available, deltas: _res.deltas, band: _res.band, groundSource: _res.groundSource, solarSource: _res.solarSource };
                }
              } catch (_) {}
            }
            slotEl.__fcNowFeelExplain = {
              kind: _feelKind,
              airC: _airTemp,
              feelsC: _feelsLike,
              activeC: nowActive != null ? nowActive : null,
              displayC: nowFeel,
              effectiveMeta: _effMeta
            };
          } catch (_) {}
        } else {
          try {
            var _feelElEmpty = slotEl.querySelector('[data-bind="fc-hero-now-feel"]');
            if (_feelElEmpty) {
              if (_feelElEmpty.tagName !== 'SPAN') {
                var _feelEmptySpan = document.createElement('span');
                _feelEmptySpan.setAttribute('data-bind', 'fc-hero-now-feel');
                _feelElEmpty.parentNode.replaceChild(_feelEmptySpan, _feelElEmpty);
                _feelElEmpty = _feelEmptySpan;
              }
              _feelElEmpty.className = 'fcf-hero-now-feel';
              _feelElEmpty.textContent = '';
              _feelElEmpty.removeAttribute('data-fcf-active-explain');
              _feelElEmpty.removeAttribute('data-feel-kind');
              _feelElEmpty.removeAttribute('aria-label');
              _feelElEmpty.removeAttribute('title');
            }
            slotEl.__fcNowFeelExplain = null;
          } catch (_) {}
        }
        setHtml('fc-hero-now-rain', nowRain != null ? _fcCell(_fcIco('svgCloudRain', ''), Math.round(nowRain) + '%' + (nowMm ? ' · ' + nowMm : '')) : '');
        setHtml('fc-hero-now-wind', nowWind != null ? _fcCell(_fcIco('svgWind', ''), Math.round(nowWind) + ' km/h') : '');
        setHtml('fc-hero-now-humidity', nowHum != null ? _fcCell(_SVG_DROP, Math.round(nowHum) + '%') : '');
      } catch (_) { /* now detail is progressive enhancement */ }
      // Hero warning (user request): the today hero carries the same unified
      // red/yellow ⚠ as the day cards when today has hazards. The tooltip
      // lists each hazard with its time. The rain text in the sub line also
      // tints with the severity (red = severe, yellow = medium).
      try {
        // THE TRIP WINDOW decides whether a hazard belongs to this card at all
        // (user report 2026-11: a 09/11 04:00 downpour still raised "⚠️ 1" on a
        // trip that never sees that hour). It is computed ONCE here and reused
        // by the hero warning, the header chip and the chip's tooltip, so three
        // surfaces cannot disagree about which hazards are in the window. No
        // window (dashboard, demo, no trip) ⇒ no filtering: on the dashboard
        // everything the forecast can see is in scope, which is the one place a
        // distant warning is still worth showing.
        var isDemoWidget = !!(slotEl && slotEl.querySelector && slotEl.querySelector('.fc-demo-widget, .plugin-demo-badge'));
        var chipWin = null;
        try {
          if (tripWin && tripWin.hasTrip && tripWin.draft
              && typeof window !== 'undefined' && window.WeatherHazards
              && typeof window.WeatherHazards.tripWindowFromDraft === 'function'
              && typeof window.WeatherHazards.classifyHazardList === 'function') {
            chipWin = window.WeatherHazards.tripWindowFromDraft(tripWin.draft) || null;
          }
        } catch (_) { chipWin = null; }
        var chipInWin = function (list) {
          if (!chipWin || !Array.isArray(list) || !list.length) return list || [];
          try {
            return window.WeatherHazards.classifyHazardList(list, chipWin)
              .filter(function (h) { return !h.outsideTrip; });
          } catch (_) { return list; }
        };
        var heroHaz = forecastDayHazard(hero);
        if (heroHaz && Array.isArray(heroHaz.hazards)) {
          heroHaz = Object.assign({}, heroHaz, { hazards: chipInWin(heroHaz.hazards) });
        }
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
        // Concise hazard takeaway (detail-aligned hierarchy): show first in-window
        // hazard summary under condition for quick scan, while keeping sub/rain data.
        var takeawayEl = slotEl.querySelector('[data-bind="fc-hero-takeaway"]');
        if (takeawayEl) {
          var takeaway = '';
          if (heroHaz && Array.isArray(heroHaz.hazards) && heroHaz.hazards[0] && heroHaz.hazards[0].text) {
            var firstHz = heroHaz.hazards[0];
            var hzPlain = String(firstHz.text || '').replace(/<[^>]+>/g, '').replace(/\s*(?:around|near)\s+\d{1,2}:\d{2}\s*$/i, '').trim();
            if (hzPlain) {
              takeaway = hzPlain + (firstHz.time ? ' · ' + String(firstHz.time) : '');
              if (takeaway.length > 90) takeaway = takeaway.slice(0, 87) + '…';
            }
          }
          takeawayEl.textContent = takeaway;
        }
        // `heroHaz` is already window-filtered above — the chip counts the same
        // list the hero warning does.
        var hazCount = (!isDemoWidget && heroHaz && heroHaz.hazards) ? heroHaz.hazards.length : 0;
        var hazSev = (!isDemoWidget && heroHaz && heroHaz.severity) ? heroHaz.severity : 'yellow';
        if (!isDemoWidget && hazCount === 0 && Array.isArray(weather.days)) {
          // The SAME window rule for the later days. This loop is where the
          // out-of-window hazard got in: the hero had nothing in the window, so
          // the chip fell through to every forecast day and counted one the trip
          // never sees (user report 2026-11).
          for (var di = 1; di < weather.days.length; di++) {
            try {
              var dHaz = forecastDayHazard(weather.days[di]);
              var dHazInWin = (dHaz && dHaz.hazards) ? chipInWin(dHaz.hazards) : [];
              if (dHazInWin.length) {
                hazCount += dHazInWin.length;
                if (dHaz.severity === 'red' || !hazSev) hazSev = dHaz.severity;
              }
            } catch (_) {}
          }
        }
        var hazChipEl = slotEl.querySelector('[data-bind="fc-haz-chip"]');
        if (hazChipEl) {
          if (hazCount > 0 && !isDemoWidget) {
            // Build a detailed tooltip listing each hazard with time + description
            var allHazards = [];
            if (heroHaz && heroHaz.hazards) {
              for (var hi = 0; hi < heroHaz.hazards.length; hi++) {
                var h = heroHaz.hazards[hi];
                allHazards.push((h.time ? h.time + ' · ' : '') + String(h.text || '').replace(/<[^>]+>/g, ''));
              }
            }
            if (allHazards.length === 0 && Array.isArray(weather.days)) {
              for (var dj = 1; dj < weather.days.length; dj++) {
                try {
                  var dHaz2 = forecastDayHazard(weather.days[dj]);
                  var dHaz2InWin = (dHaz2 && dHaz2.hazards) ? chipInWin(dHaz2.hazards) : [];
                  if (dHaz2InWin.length) {
                    var dayLabel = (weather.days[dj] && weather.days[dj].dateLabel) || '';
                    for (var dk = 0; dk < dHaz2InWin.length; dk++) {
                      var hz = dHaz2InWin[dk];
                      allHazards.push((dayLabel ? dayLabel + ' ' : '') + (hz.time ? hz.time + ' · ' : '') + String(hz.text || '').replace(/<[^>]+>/g, ''));
                    }
                  }
                } catch (_) {}
              }
            }
            var hazDetail = allHazards.length > 0 ? allHazards.join('\n') : hazCount + ' hazard' + (hazCount > 1 ? 's' : '') + ' detected';
            var hazLabel = hazCount + ' hazard' + (hazCount > 1 ? 's' : '') + ' detected';
            if (hazChipEl.classList && hazChipEl.classList.add) {
              if (hazChipEl.classList.remove) hazChipEl.classList.remove('yellow', 'red');
              hazChipEl.classList.add('wt-haz-chip', 'show', hazSev);
            }
            hazChipEl.className = 'wt-haz-chip show ' + hazSev;
            hazChipEl.setAttribute('title', hazDetail);
            hazChipEl.setAttribute('aria-label', hazLabel + '. Tap for details');
            hazChipEl.setAttribute('data-haz-detail', hazDetail);
            hazChipEl.setAttribute('data-haz-severity', hazSev);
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
            hazChipEl.removeAttribute('data-haz-detail');
            hazChipEl.removeAttribute('data-haz-severity');
            hazChipEl.removeAttribute('title');
            hazChipEl.removeAttribute('aria-label');
          }
        }
      } catch (_) { /* hazard chip is progressive enhancement */ }
    }

    // Today mode telemetry & hourly strip (mockup alignment)
    if (hero) {
      try {
        var cur = (weather && weather.current) || {};
        var heroStats = _dayStats(hero);
        var _feelModeT = 'tripdialer';
        try { if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function' && window.getWeatherFeelMode() === 'openweather') _feelModeT = 'openweather'; } catch (_) {}
        var _providerFeelT = (typeof cur.feel === 'number') ? cur.feel : ((typeof cur.feelsC === 'number') ? cur.feelsC : null);
        var _activeFeelT = (typeof cur.effectiveC === 'number') ? cur.effectiveC : null;
        var feel = (_feelModeT === 'tripdialer' && _activeFeelT != null) ? _activeFeelT : (_providerFeelT != null ? _providerFeelT : (_activeFeelT != null ? _activeFeelT : (typeof cur.temp === 'number' ? cur.temp : (typeof hero.actualHigh === 'number' ? hero.actualHigh : null))));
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
        if (todayHaz && Array.isArray(todayHaz.hazards) && todayHaz.hazards.length && tripWin && tripWin.hasTrip && tripWin.draft) {
          var _whM = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
          var _wWin = (_whM && typeof _whM.tripWindowFromDraft === 'function') ? _whM.tripWindowFromDraft(tripWin.draft) : null;
          if (_whM && _wWin && typeof _whM.classifyHazardList === 'function') {
            var _classified = _whM.classifyHazardList(todayHaz.hazards, _wWin);
            var _hasInWinSevere = _classified.some(function (h) { return !h.outsideTrip && (h.displaySeverity === 'red' || h.severity === 'red'); });
            var _hasAnyInWin = _classified.some(function (h) { return !h.outsideTrip; });
            todayHaz = Object.assign({}, todayHaz, {
              hazards: _classified,
              severity: _hasInWinSevere ? 'red' : (_hasAnyInWin || _classified.length ? 'yellow' : null)
            });
          }
        }
        // Today hazard area = the SHARED fcf-haz-card action list (user
        // request): every today hazard as a severity card with Remind me +
        // Add to calendar — identical markup to the Forecast Detail section.
        var hazHost = slotEl.querySelector('[data-bind="fc-haz-cards"]');
        if (hazHost) {
          var todayCards = (todayHaz && todayHaz.hazards && todayHaz.hazards.length)
            ? weatherHazardListHtml(todayHaz, {
                name: _t('widget.forecast.today', 'Today'),
                atMsFor: function (hz) { return hazardFireMs(hero, hz.time); },
                showRemind: hazardRemindersAvailable(),
                showInternalCal: !!(typeof window !== 'undefined' && window.PlannedTrips && typeof window.PlannedTrips.save === 'function'),
                labels: {
                  severe: _t('widget.forecastFull.sevSevere', 'Severe'),
                  caution: _t('widget.forecastFull.sevCaution', 'Caution'),
                  remind: _t('widget.forecastFull.remindMe', 'Remind me'),
                  cal: _t('widget.forecastFull.addCal', 'Add to calendar')
                }
              })
            : '';
          if (todayCards) {
            hazHost.innerHTML = todayCards;
            hazHost.hidden = false;
            if (hazHost.removeAttribute) hazHost.removeAttribute('hidden');
            wireWeatherHazardCards(slotEl, _hazardCardActionLabels());
          } else {
            hazHost.innerHTML = '';
            hazHost.hidden = true;
            if (hazHost.setAttribute) hazHost.setAttribute('hidden', '');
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

            var isInTripSlot = false;
            if (tripWin && tripWin.hasTrip && isFinite(tripWin.startMs) && isFinite(tripWin.endMs)) {
              var hDt = (hEntry && typeof hEntry.dt === 'number') ? hEntry.dt * 1000
                : (hSlot && typeof hSlot.dt === 'number' ? hSlot.dt * 1000 : null);
              if (hDt != null) {
                if (hDt >= tripWin.startMs && hDt < tripWin.endMs) isInTripSlot = true;
              } else if (timeMatch && tripWin.inTrip(0)) {
                // If dt is absent, check if today is in-trip and match hour
                var sDate = new Date(tripWin.startMs);
                var eDate = new Date(tripWin.endMs);
                var slotH = Number(timeMatch[1]);
                if (slotH >= sDate.getHours() && slotH <= eDate.getHours()) isInTripSlot = true;
              }
            }

            var chipCls = 'fc-hour-chip' + (isNowSlot ? ' now' : '') + (isInTripSlot ? ' in-trip' : '');
            chipsHtml += '<div class="' + chipCls + '">' +
              '<span class="fc-hc-time">' + _esc(hTime) + '</span>' +
              '<span class="fc-hc-ico" aria-hidden="true">' + _conditionIcon(hCond, 16) + '</span>' +
              '<span class="fc-hc-temp">' + _esc(hTemp) + '</span>' +
              // The chip is 66px wide and nowrap, so the amount rides in the
              // tooltip here (the hero and the day cards state it visibly).
              '<span class="fc-hc-rain" title="' + _esc(_t('widget.forecast.precipChance','Precipitation chance') + (precipMmText(hSlot.precipMm) ? ' · ' + precipMmText(hSlot.precipMm) : '')) + '"><span class="ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCloudRain || '') + '</span>' + _esc(hRain) + '</span>' +
              '<span class="fc-hc-wind" title="' + _esc(_t('widget.forecast.windSpeed','Wind speed')) + '"><span class="ico" aria-hidden="true">💨</span>' + _esc(hWind) + '</span>' +
            '</div>';
          }
          scrollContainer.innerHTML = chipsHtml;
          // Hourly range label (user request): show the first and last
          // rendered timeslot, e.g. "17:00–23:00", instead of the generic
          // "Local Time" placeholder.
          if (hoursList.length > 0) {
            var firstTime = hoursList[0].time || hoursList[0].slot && hoursList[0].slot.time || '';
            var lastTime = hoursList[hoursList.length - 1].time || hoursList[hoursList.length - 1].slot && hoursList[hoursList.length - 1].slot.time || '';
            var rangeText = '';
            if (firstTime && lastTime && firstTime !== lastTime) {
              rangeText = firstTime + '–' + lastTime;
            } else if (firstTime) {
              rangeText = firstTime;
            }
            if (rangeText) {
              var rangeEl = slotEl.querySelector('[data-bind="fc-hourly-range"]');
              if (rangeEl) rangeEl.textContent = rangeText;
            }
          }
        }
      } catch (_) {}
    }

    for (var di = 0; di < days.length; di++) {
      var day = days[di];
      if (!day) continue;

      // Same range rule as the hero. `current` is folded in for TODAY only:
      // adding the live reading to a future day would fabricate that day's
      // low/high from a temperature it does not own.
      var _dayBase = _dayRange(day, di === 0 ? weather.current : null);
      var high = _dayBase.high, low = _dayBase.low;

      var maxRain = 0;
      var maxMm = null;
      var middayCond = '';
      if (day.hourly && day.hourly.length > 0) {
        for (var hi = 0; hi < day.hourly.length; hi++) {
          var hs2 = day.hourly[hi];
          var hs2Slot = (hs2 && hs2.slot) || hs2;
          if (hs2Slot) {
            if (typeof hs2Slot.temp === 'number') {
              if (high === null || hs2Slot.temp > high) high = hs2Slot.temp;
              if (low === null || hs2Slot.temp < low) low = hs2Slot.temp;
            }
            if (typeof hs2Slot.rain === 'number' && hs2Slot.rain > maxRain) {
              maxRain = hs2Slot.rain;
            }
            if (typeof hs2Slot.precipMm === 'number' && isFinite(hs2Slot.precipMm)
                && (maxMm === null || hs2Slot.precipMm > maxMm)) {
              maxMm = hs2Slot.precipMm;
            }
            if (hi >= 11 && hi <= 13 && hs2Slot.condition && !middayCond) {
              middayCond = hs2Slot.condition;
            }
          }
        }
      }

      var isToday = di === 0;
      var _fwLocale = (function(){ try{ return (window.localStorage && window.localStorage.getItem('td_locale') === 'es') ? 'es-ES' : 'en-US'; } catch(_){ return 'en-US'; } })();
      var _fwWeekday = (function(){
        if (isToday) return _t('widget.common.today', 'Today');
        try {
          var d = null;
          if (day && typeof day.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(day.date)) d = new Date(day.date + 'T12:00:00');
          else if (day && Array.isArray(day.hourly) && day.hourly[0] && typeof day.hourly[0].dt === 'number') d = new Date(day.hourly[0].dt * 1000);
          if (d && !isNaN(d.getTime())) return d.toLocaleDateString(_fwLocale, { weekday: 'short' });
        } catch (_) {}
        var w = day && day.weekday ? String(day.weekday) : '';
        if (_fwLocale.indexOf('es') === 0) { var map = { Sun:'Dom', Mon:'Lun', Tue:'Mar', Wed:'Mié', Thu:'Jue', Fri:'Vie', Sat:'Sáb' }; if (map[w]) return map[w]; }
        return w;
      })();
      var dayLabel = isToday ? _fwWeekday : _esc(_fwWeekday);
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
      setAttr('fc-low-' + di, 'class', 'fc-day-low fc-grade-' + _tempGradeClass(low));
      // The day cards stay ONE line (a 5-column grid, 8px type): the chance
      // keeps the visible label and the amount travels in the title, which is
      // where a narrow card can state it without wrapping the strip.
      var dayMm = precipMmText(maxMm);
      setText('fc-rain-' + di, maxRain > 0 ? _t('widget.forecast.rainShort', '{pct}% rain').replace('{pct}', String(Math.round(maxRain))) : '');
      var rainEl = slotEl.querySelector('[data-bind="fc-rain-' + di + '"]');
      if (rainEl) {
        if (dayMm && maxRain > 0) {
          var rainChance = _t('widget.forecast.rainChanceShort', '{pct}% rain chance').replace('{pct}', String(Math.round(maxRain)));
          var rainTip = rainChance + ' · ' + dayMm;
          rainEl.setAttribute('title', rainTip);
          rainEl.setAttribute('aria-label', rainTip);
        } else if (rainEl.removeAttribute) {
          rainEl.removeAttribute('title');
          rainEl.removeAttribute('aria-label');
        }
      }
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
  }

  // ── Demo forecast ─────────────────────────────────────────────
  // This is intentionally deterministic and clearly labeled. It is a
  // presentation fallback only: no demo value is persisted, sent to the
  // server, or mixed into a live weather response.
  var DEMO_DAYS = [
    { high: 22, low: 14, rain: 18, condition: 'Partly cloudy' },
    { high: 24, low: 15, rain: 12, condition: 'Clear' },
    { high: 20, low: 13, rain: 42, condition: 'Light rain' },
    { high: 19, low: 11, rain: 28, condition: _t('widget.forecast.condition.cloudy', 'Cloudy') },
    { high: 23, low: 12, rain: 9, condition: 'Sunny' }
  ];

  // The seasonally-aware reading, for a payload that did NOT come through
  // WeatherService. Live payloads get `effectiveC` from
  // `WeatherService._attachEffectiveTemps`; the demo payload built here is
  // hand-made (and, when the service seam is absent, entirely synthetic), so
  // it carried no reading at all and the "Activa" chip was missing from every
  // demo forecast (user report 2026-11: "I don't see the active chip"). ONE
  // engine computes it — `js/effective-temperature.mjs`, exposed as
  // window.EffectiveTemperature — so demo and live air are adjusted the same
  // way. Slots that already state a reading keep it (nothing is recomputed).
  function _withEffectiveReading(payload) {
    try {
      var ET = (typeof window !== 'undefined') ? window.EffectiveTemperature : null;
      if (!ET || typeof ET.forSlot !== 'function' || !payload) return payload;
      var attach = function (slot, nextSlot, isNight) {
        if (!slot || typeof slot !== 'object') return;
        if (typeof slot.effectiveC === 'number') return;
        var r = ET.forSlot(slot, nextSlot || null, { isNight: !!isNight });
        if (r && r.ok && r.effectiveC != null) {
          slot.effectiveC = r.effectiveC;
          slot.effectiveMeta = {
            band: r.band,
            deltas: r.deltas,
            solarSource: r.solarSource,
            groundSource: r.groundSource,
            acclimationSamples: 0
          };
        }
      };
      if (payload.current) attach(payload.current, null, false);
      var days = Array.isArray(payload.days) ? payload.days : [];
      for (var i = 0; i < days.length; i++) {
        var d = days[i];
        if (!d) continue;
        attach(d.start, d.peak, false);
        attach(d.peak, null, false);
        attach(d.cold, d.start, true);
        if (!Array.isArray(d.hourly)) continue;
        for (var h = 0; h < d.hourly.length; h++) {
          var row = d.hourly[h];
          var slot = row && row.slot ? row.slot : row;
          var nextRow = d.hourly[h + 1];
          var nextSlot = nextRow && nextRow.slot ? nextRow.slot : nextRow;
          var hh = parseInt(String((row && row.time) || ''), 10);
          attach(slot, nextSlot, isFinite(hh) ? (hh < 6 || hh >= 20) : false);
        }
      }
    } catch (_) { /* the reading is additive: never block the demo payload */ }
    return payload;
  }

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
          return _withEffectiveReading({ current: w.current, days: mappedDays, demo: true });
        }
      }
    } catch (_) {}

    var _demoLoc = (function(){ try{ return (window.localStorage && window.localStorage.getItem('td_locale') === 'es') ? 'es-ES' : 'en-US'; } catch(_){ return 'en-US'; } })();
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
      var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayIndex);
      return {
        date: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
        weekday: d.toLocaleDateString(_demoLoc, { weekday: 'short' }),
        actualHigh: spec.high,
        actualLow: spec.low,
        hourly: hourly,
        start: { condition: spec.condition },
        sunrise: '06:00',
        sunset: '20:00'
      };
    });
    return _withEffectiveReading({ current: { temp: 19, condition: 'Partly cloudy' }, days: days, demo: true });
  }

  // A location is usable when it resolves to coordinates OR to a place name.
  // The canonical trip selection (tdForecastLocForDraft) can be either: a
  // start/destination carries coords, while a route stop is a label the RPC
  // geocodes server-side (the Conditions card fetches that way too).
  function _hasValidLocation(location) {
    if (typeof location === 'string') return !!location.trim();
    if (location && typeof location.lat !== 'number'
        && typeof location.name === 'string') return !!location.name.trim();
    return !!(location && typeof location.lat === 'number' &&
      (typeof location.lon === 'number' || typeof location.lng === 'number'));
  }

  // Canonical key for a home location (rounded coords, ~11 m precision) so
  // subscribers can tell a REAL location change from a same-location restore
  // broadcast (preferences sync re-writes identical coords + emits an empty
  // location:changed payload). Returns null when there is no usable location.
  function _homeKey(location) {
    if (typeof location === 'string') return location.trim().toLowerCase() || null;
    if (!location) return null;
    if (typeof location.lat !== 'number') {
      return (typeof location.name === 'string' && location.name.trim())
        ? location.name.trim().toLowerCase() : null;
    }
    if (typeof location.lon !== 'number' && typeof location.lng !== 'number') return null;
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

  // Canonical demo badge (user request: ONE demo badge everywhere). The
  // header meta slot becomes the same `.plugin-demo-badge` capsule every
  // demo-aware widget renders — ⚠️ + DEMO, gold, role=button — instead of a
  // second, plain `.w-meta.warning` text chip reading "Demo data". The label
  // is the `widget.forecast.demo.badge` dictionary entry ("DEMO").
  function _setDemoMeta(slotEl) {
    var meta = slotEl && slotEl.querySelector ? slotEl.querySelector('[data-bind="fc-meta"]') : null;
    if (!meta) return;
    meta.className = 'plugin-demo-badge';
    meta.hidden = false;
    meta.innerHTML = '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> '
      + _esc(_t('widget.forecast.demo.badge', 'DEMO'));
  }

  // Demo → live: the slot returns to the header's plain meta chip (hidden),
  // so a reused mount cannot inherit the demo capsule.
  function _resetMeta(slotEl) {
    var meta = slotEl && slotEl.querySelector ? slotEl.querySelector('[data-bind="fc-meta"]') : null;
    if (!meta) return;
    meta.className = 'w-meta';
    meta.innerHTML = '';
    meta.hidden = true;
    if (meta.style) meta.style.cursor = '';
    if (meta.removeAttribute) {
      meta.removeAttribute('role');
      meta.removeAttribute('tabindex');
      meta.removeAttribute('aria-label');
    }
  }

  function _clearDemoInteraction(slotEl) {
    if (slotEl && slotEl.__forecastCardTap && typeof slotEl.removeEventListener === 'function') {
      try { slotEl.removeEventListener('click', slotEl.__forecastCardTap); } catch (_) {}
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
      try { delete slotEl.__forecastCardTap; } catch (_) { slotEl.__forecastCardTap = null; }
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
    if (reason === 'location') return _t('widget.forecast.demo.badgeAria.location', 'DEMO — set location');
    if (reason === 'api-key') return _t('widget.forecast.demo.badgeAria.apiKey', 'DEMO — add API key');
    return _t('widget.forecast.demo.badgeAria.unavailable', 'DEMO — live data unavailable');
  }

  /**
   * Make the "Demo data" badge a button for EVERY demo reason: role=button
   * + keyboard support, opening the shared demo dialog. Handlers are tracked
   * on the slot so a demo → live transition removes them cleanly.
   */
  function _wireDemoBadge(slotEl, reason) {
    var metaEl = slotEl && slotEl.querySelector ? slotEl.querySelector('[data-bind="fc-meta"]') : null;
    if (!metaEl || typeof metaEl.addEventListener !== 'function') return;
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
  function _openForecastFullPanel(selectedDayIdx) {
    if (typeof window === 'undefined') return;
    var openProps = selectedDayIdx != null ? { selectedDay: selectedDayIdx } : {};
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { window.globalOpenWidgetFullPanel('Forecast', openProps); return; } catch (_) { /* fall through */ }
    }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function' &&
          typeof window.mountForecastFull === 'function') {
        var fullName = 'ForecastFull';
        if (typeof window.globalRightInspector.getPanel !== 'function' ||
            !window.globalRightInspector.getPanel(fullName)) {
          window.globalRightInspector.registerPanel(fullName, {
            mount: function (slotEl2, props) { window.mountForecastFull(slotEl2, Object.assign({}, props || {}, openProps)); },
            unmount: function (slotEl2) { if (typeof window.unmountForecastFull === 'function') window.unmountForecastFull(slotEl2); }
          });
        }
        window.globalRightInspector.mountPanel(fullName, openProps);
      }
    } catch (_) { /* best-effort */ }
  }

  function _escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function _showHazardDialog(detail, severity) {
    var show = (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function')
      ? window.globalShowConfirmDialogV2 : null;
    var text = String(detail || '').trim();
    if (!text) return;
    var title = _t('widget.forecast.hazards.title', 'Weather hazards');
    var closeLabel = _t('common.close', 'Close');
    if (!show) {
      try { if (typeof console !== 'undefined' && console.warn) console.warn('[ForecastWidget] hazard dialog unavailable'); } catch (_) {}
      return;
    }
    var sev = severity === 'red' ? 'red' : 'yellow';
    var accent = sev === 'red' ? 'var(--critical, #ef4444)' : 'var(--warning, #f59e0b)';
    var accentBg = sev === 'red' ? 'rgba(239,68,68,0.10)' : 'rgba(245,158,11,0.10)';
    var accentBorder = sev === 'red' ? 'rgba(239,68,68,0.28)' : 'rgba(245,158,11,0.28)';
    var lines = text.split(/\n+/).map(function (line) { return line.trim(); }).filter(Boolean);
    var messageHtml = '<div style="text-align:left;display:flex;flex-direction:column;gap:10px;margin-top:4px;">' +
      lines.map(function (line) {
        var parts = String(line).split(' · ');
        var when = parts.length > 1 ? parts.shift() : '';
        var body = parts.join(' · ');
        var whenHtml = when
          ? '<div style="font:700 11px/1.3 var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);letter-spacing:0.02em;color:' + accent + ';margin-bottom:4px;">' + _escHtml(when) + '</div>'
          : '';
        var bodyText = body || line;
        return '<div style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;background:' + accentBg + ';border:1px solid ' + accentBorder + ';">' +
          '<span aria-hidden="true" style="flex:0 0 auto;width:8px;height:8px;margin-top:5px;border-radius:999px;background:' + accent + ';box-shadow:0 0 0 3px ' + accentBg + ';"></span>' +
          '<div style="min-width:0;flex:1;">' +
            whenHtml +
            '<div style="font:500 13px/1.55 var(--font-body, Inter, system-ui, -apple-system, sans-serif);color:var(--text-primary, #f8fafc);">' + _escHtml(bodyText) + '</div>' +
          '</div>' +
        '</div>';
      }).join('') +
    '</div>';
    show({
      title: title,
      messageHtml: messageHtml,
      type: sev === 'red' ? 'danger' : 'warning',
      iconHtml: '⚠️',
      closeOnly: true,
      confirmLabel: closeLabel,
      confirmTone: 'secondary'
    });
  }

  function _wireHazardChipDialog(slotEl) {
    if (!slotEl || slotEl.__fcHazChipWired || typeof slotEl.addEventListener !== 'function') return;
    slotEl.__fcHazChipWired = true;
    var handler = function (event) {
      var target = event && event.target;
      var chip = target && target.closest ? target.closest('[data-bind="fc-haz-chip"]') : null;
      if (!chip || chip.hidden) return;
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      var detail = chip.getAttribute('data-haz-detail') || chip.getAttribute('title') || chip.textContent || '';
      var severity = chip.getAttribute('data-haz-severity') || '';
      _showHazardDialog(detail, severity);
    };
    slotEl.__fcHazChipClick = handler;
    slotEl.addEventListener('click', handler);
  }

  // One shared card-tap → full-panel listener for BOTH the live and demo
  // states. Binding on the slot (not per day-card/hour-chip) means a tap
  // anywhere on the card background opens Forecast Detail on EVERY host —
  // the dashboard grid, the Active Trip canvas (whose compact cards had no
  // host-level tap delegation, so hero/background taps silently did
  // nothing there — user report), the widget gallery preview, etc.
  // Interactive chrome (buttons, form controls, the ⋯ WAM menu, the demo
  // badge [role=button], *-btn or *-cta styled controls) owns its own tap and
  // is skipped. Re-bound idempotently on every render path.
  function _bindCardTapToFull(slotEl) {
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    var handler = function (event) {
      var target = event && event.target;
      var interactive = target && target.closest ? target.closest('button, input, label, a, select, textarea, .wam-trigger, [role="button"], [class*=btn], [class*=cta], [class*=checkbox]') : null;
      if (interactive) return;
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      // Detect which day card was tapped (data-fc-day) so the full panel
      // opens with that day pre-selected instead of always defaulting to today.
      var dayCard = target && target.closest ? target.closest('[data-fc-day]') : null;
      var dayIdx = dayCard ? parseInt(dayCard.getAttribute('data-fc-day'), 10) : null;
      _openForecastFullPanel(isFinite(dayIdx) ? dayIdx : null);
    };
    slotEl.__forecastCardTap = handler;
    slotEl.addEventListener('click', handler);
  }

  function _wireDemoInteraction(slotEl, reason) {
    _clearDemoInteraction(slotEl);
    if (!slotEl || typeof slotEl.setAttribute !== 'function') return;
    slotEl.setAttribute('data-forecast-demo', reason);
    _wireHazardChipDialog(slotEl);
    _bindCardTapToFull(slotEl);
  }

  function _renderDemo(slotEl, reason) {
    if (!slotEl) return;
    // The demo template replaces live content — a later same-location
    // refresh must rebuild the shell (no on-screen live data to keep).
    slotEl.__fcLiveKey = null;
    _clearDemoInteraction(slotEl);
    slotEl.innerHTML = buildPopulatedTemplate();
    var root = slotEl.querySelector ? slotEl.querySelector('.widget') : null;
    if (root && root.classList) root.classList.add('fc-demo-widget');
    // Gold ⚠️ DEMO capsule — the canonical .plugin-demo-badge.
    _setDemoMeta(slotEl);
    _renderData(slotEl, _buildDemoWeather());
    _wireModeSwitcher(slotEl);
    _applyTodayHourlyFold(slotEl);
    _wireTodayHourlyFold(slotEl);
    _wireDemoInteraction(slotEl, reason);
    // The gold "Demo data" badge is the entry point for EVERY demo reason
    // (role=button + keyboard), opening the shared demo dialog — canonical
    // pattern. The slot-level demo handler skips [role="button"] targets,
    // so the badge's own listener is the single path that opens the dialog.
    _wireDemoBadge(slotEl, reason);
  }

  // ── A day's high/low, from whatever shape the payload states it in ────────
  // The hero printed "-- / --" while it printed a REAL current temperature
  // (user report 2026-11), because its range read only `actualHigh/actualLow`:
  // a cached day object, a mock scenario or a legacy payload carries the pair
  // under another key, and an empty range is indistinguishable from a day with
  // no temperatures at all. The provider's own names win; the other shapes and
  // the day's peak/cold slots are the same statement, and today's own reading
  // can only widen the range (the day still includes this hour).
  function _numOf() {
    for (var i = 0; i < arguments.length; i++) {
      if (typeof arguments[i] === 'number' && isFinite(arguments[i])) return arguments[i];
    }
    return null;
  }
  function _dayRange(day, current) {
    var hi = _numOf(day && day.actualHigh, day && day.high, day && day.tempHigh, day && day.hi);
    var lo = _numOf(day && day.actualLow, day && day.low, day && day.tempLow, day && day.lo);
    var peak = (day && day.peak) ? _numOf(day.peak.slot && day.peak.slot.temp, day.peak.temp) : null;
    var cold = (day && day.cold) ? _numOf(day.cold.slot && day.cold.slot.temp, day.cold.temp) : null;
    if (hi === null && peak !== null) hi = peak;
    if (lo === null && cold !== null) lo = cold;
    var cur = current ? _numOf(current.temp) : null;
    if (cur !== null) {
      hi = hi === null ? cur : Math.max(hi, cur);
      lo = lo === null ? cur : Math.min(lo, cur);
    }
    return { high: hi, low: lo };
  }

  // ── "Now", re-read as the clock moves ──────────────────────────────────
  // The card used to freeze the temperature it was painted with, so an app left
  // open (or reopened hours later) still showed the reading from before — the
  // OLD 'now' (user report 2026-11). The provider's `current` reading is fresh
  // only while its own timestamp is recent; past that, the NEAREST 3-hour slot
  // is the honest current reading, and it rolls forward on its own. The ticker
  // below re-runs this every minute, so no hard refresh is ever needed.
  function _nowReading(day, current) {
    var cur = current ? _numOf(current.temp) : null;
    var curDt = current ? _numOf(current.dt) : null;
    var nowS = Math.floor(Date.now() / 1000);
    var fresh = (curDt !== null && (nowS - curDt) <= 90 * 60);
    if (cur !== null && (curDt === null || fresh)) return cur;
    var nearest = null, bestDist = null;
    var list = (day && day.hourly) || [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || !s.slot || typeof s.slot.temp !== 'number') continue;
      var dt = Number(s.dt);
      if (!isFinite(dt) || dt <= 0) continue;
      var dist = Math.abs(dt - nowS);
      if (bestDist === null || dist < bestDist) { bestDist = dist; nearest = s.slot.temp; }
    }
    return nearest !== null ? nearest : cur;
  }

  function _refreshHeroNow(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var weather = slotEl.__fcWeather;
    var hero = weather && weather.days && weather.days[0];
    if (!hero) return;
    var temp = _nowReading(hero, weather.current);
    if (temp != null) {
      var el = slotEl.querySelector('[data-bind="fc-hero-temp"]');
      if (el) {
        var txt = Math.round(temp) + '°';
        if (el.textContent !== txt) el.textContent = txt;
        if (el.classList) el.className = 'fc-hero-temp fc-grade-' + _tempGradeClass(temp);
      }
    }
    var r = _dayRange(hero, weather.current);
    var rEl = slotEl.querySelector('[data-bind="fc-hero-range"]');
    if (rEl && r.high != null && r.low != null) {
      var rTxt = Math.round(r.high) + '° / ' + Math.round(r.low) + '°';
      if (rEl.textContent !== rTxt) rEl.textContent = rTxt;
    }
  }

  function _ensureNowTicker(slotEl) {
    if (!slotEl || slotEl.__fcNowTimer || typeof setInterval !== 'function') return;
    slotEl.__fcNowTimer = setInterval(function () {
      try { _refreshHeroNow(slotEl); } catch (_) { /* keep the last paint */ }
    }, 60 * 1000);
  }

  function _renderLive(slotEl, weather) {
    _clearDemoInteraction(slotEl);
    var root = slotEl && slotEl.querySelector ? slotEl.querySelector('.widget') : null;
    if (root && root.classList) root.classList.remove('fc-demo-widget');
    // Live data is the default state — no badge needed. Reset any demo-state
    // chrome left on the header badge (a demo → live transition reuses the
    // same mounted DOM).
    _resetMeta(slotEl);
    _renderData(slotEl, weather);
    _wireModeSwitcher(slotEl);
    _wireNowFeelExplanation(slotEl);
    // Whole-card tap → Forecast Detail on any host (see _bindCardTapToFull).
    _bindCardTapToFull(slotEl);
    // Keep "now" now: the payload is remembered on the slot and a one-minute
    // ticker re-reads the current hour from it (old → next 3-hour slot).
    slotEl.__fcWeather = weather;
    _ensureNowTicker(slotEl);
  }

  // ── Today hourly fold (user request): collapse the hourly strip, persisted
  // across visits. State lives under td_fc_hourly_fold ('1' = expanded,
  // missing/'0' = collapsed) — the same fold-idiom as Forecast Detail's
  // module shells, but collapsed by default for new users (TODO 2026-11).
  // apply() syncs the DOM whenever the template is written; the delegated
  // toggle wire is bound once per slot.
  var FC_HOURLY_FOLD_KEY = 'td_fc_hourly_fold';
  function _hourlyFoldExpanded() {
    try {
      if (typeof window !== 'undefined' && window.localStorage &&
          window.localStorage.getItem(FC_HOURLY_FOLD_KEY) === '1') return true;
    } catch (_) { /* storage unavailable — keep collapsed */ }
    return false;
  }
  function _applyTodayHourlyFold(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var btn = slotEl.querySelector('.fc-hourly-fold');
    var wrap = slotEl.querySelector('#fc-hourly-wrap');
    if (!btn || !wrap) return;
    var expanded = _hourlyFoldExpanded();
    if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    wrap.hidden = !expanded;
  }
  function _wireTodayHourlyFold(slotEl) {
    if (!slotEl || slotEl.__fcHourlyFoldWired || typeof slotEl.addEventListener !== 'function') return;
    if (typeof slotEl.querySelector !== 'function' || !slotEl.querySelector('.fc-hourly-fold')) return;
    slotEl.__fcHourlyFoldWired = true;
    var handler = function (ev) {
      var target = ev && ev.target;
      var btn = target && typeof target.closest === 'function' ? target.closest('.fc-hourly-fold') : null;
      if (!btn) return;
      var wrap = (typeof slotEl.querySelector === 'function') ? slotEl.querySelector('#fc-hourly-wrap') : null;
      if (!wrap) return;
      var expanded = !(btn.getAttribute && btn.getAttribute('aria-expanded') === 'false');
      expanded = !expanded;
      if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      wrap.hidden = !expanded;
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(FC_HOURLY_FOLD_KEY, expanded ? '1' : '0');
        }
      } catch (_) { /* storage unavailable — state still applies in-memory */ }
    };
    slotEl.__fcHourlyFoldClick = handler;
    slotEl.addEventListener('click', handler);
  }

  function _showActiveFeelExplanation(slotEl) {
    var title = _t('widget.forecast.activeExplainDialogTitle', 'Why “Trip Dialed Real Feel”?');
    var intro = _t('widget.forecast.activeExplainIntroSimple',
      'Trip Dialed Real Feel adjusts for conditions and movement, so it can differ from air temperature and feels-like.');
    var data = null;
    try { data = slotEl && slotEl.__fcNowFeelExplain ? slotEl.__fcNowFeelExplain : null; } catch (_) { data = null; }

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
        window.globalShowSharedModal({
          id: 'fc-active-temp-explain',
          title: title,
          bodyHtml: bodyHtml
        });
        return;
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
        window.globalShowToast(title, _t('widget.forecastFull.active', 'Real feel'));
      }
    } catch (_) {}
  }

  function _wireNowFeelExplanation(slotEl) {
    if (!slotEl || slotEl.__fcNowFeelWired || typeof slotEl.addEventListener !== 'function') return;
    slotEl.__fcNowFeelWired = true;
    var handler = function (ev) {
      var target = ev && ev.target;
      var btn = target && typeof target.closest === 'function'
        ? (target.closest('[data-fcf-active-explain]') || target.closest('[data-bind="fc-hero-now-feel"]'))
        : null;
      if (!btn) return;
      var isActive = (btn.getAttribute && btn.getAttribute('data-fcf-active-explain') === '1')
        || (btn.getAttribute && btn.getAttribute('data-feel-kind') === 'active');
      if (!isActive || btn.disabled) return;
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      _showActiveFeelExplanation(slotEl);
    };
    slotEl.__fcNowFeelClick = handler;
    slotEl.addEventListener('click', handler);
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

      var locInfoBtn = slotEl.querySelector('#fc-loc-info');
      if (locInfoBtn) {
        locInfoBtn.addEventListener('click', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
          _openPlaceDetails(slotEl);
        });
      }
      var locSelect = slotEl.querySelector('#fc-loc-select');
      if (locSelect) {
        // Read once per wiring pass: a disabled (single-place) control never
        // fires, so the trip-draft write below is only reachable on a surface
        // that actually owns a trip selection.
        var tripAware = _resolveTripSurface(slotEl);
        locSelect.addEventListener('change', function (ev) {
          if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
          var key = locSelect.value;
          // Canonical keys (origin / destination / destination-N) write
          // through to the trip draft and re-fetch; the legacy display-only
          // values (base / wp_N / dest) just relabel.
          if (tripAware && /^(origin|destination|destination-\d+)$/.test(key || '')) {
            _writeSelection(key);
            try {
              if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
                window.dispatchEvent(new window.CustomEvent('weather:updated'));
                window.dispatchEvent(new window.CustomEvent('td:weather-updated'));
              }
            } catch (_) { /* best-effort propagation */ }
            // NORMAL cache semantics, NOT forceRefresh (user report: "changing
            // this … doesn't load the cached forecast previously (supposedly
            // cached)"). A forced remount bypasses the AppCache TTL and the
            // device copy with it, so the place we already hold data for came
            // back as placeholders — while the TTL is exactly what makes an
            // already-fetched place instant. The place's coordinates are part
            // of the cache key, so a warm entry can only ever be THIS place's
            // forecast, and a stale/absent one still fetches; the widget's own
            // ↻ Refresh remains the way to demand a fresh call.
            mountForecastWidget(slotEl);
            return;
          }
          // Only reachable on a trip surface now, where the list really is a
          // list; the guard keeps a partial DOM (or a single-place control
          // some host renders) from throwing on the relabel path.
          var optList = locSelect.options;
          var opt = optList ? optList[locSelect.selectedIndex] : null;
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

    // Which surface is this? `activeTripSummary` in props, remembered on the
    // slot so the widget's own remounts (location change / ↻ / the location
    // select) keep the answer. This is decided BEFORE any trip read below.
    var tripAware = _resolveTripSurface(slotEl, props);

    _wireLocationChange(slotEl);
    _wireHazardChipDialog(slotEl);

    var homeLocation = props.homeLocation || getHomeLocation();
    // Canonical forecast location (unification), ON A TRIP SURFACE ONLY: the
    // widget forecasts the SAME place the Conditions card / Trip Score /
    // Insights use — the trip's envForecastLoc selection — instead of always
    // the home base. An explicit props.homeLocation still wins (caller
    // override); a mount with no trip context forecasts where the user is
    // (user report: the dashboard card must not follow the active trip).
    if (!props.homeLocation && tripAware) {
      var _selLoc = _locFromSelection(_tripForecastLoc());
      if (_selLoc && _hasValidLocation(_selLoc)) homeLocation = _selLoc;
    }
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
      slotEl.innerHTML = buildPopulatedTemplate();
      _wireModeSwitcher(slotEl);
      _applyTodayHourlyFold(slotEl);
      _wireTodayHourlyFold(slotEl);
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

    // OFFLINE with nothing saved: state it NOW instead of mounting a shell that
    // claims "Live data" and then waiting on a request that cannot leave the
    // device. Only a definitive miss pre-empts (see _hasSavedForecast), so a
    // saved forecast — fresh or expired — still renders through the normal
    // path and its stale hint.
    if (_isOffline() && !_hasSavedForecast(homeLocation)) {
      _renderOfflineUnavailable(slotEl);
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

  // Is the BROWSER offline? The canonical seam — the same rule the Active Trip
  // uses (ConnectionMonitor.getSnapshot().status when the singleton is loaded,
  // else navigator.onLine), and it FAILS OPEN: an unknown network state is
  // never reported as offline, so this can only ever add a more honest state,
  // never hide a reachable one.
  function _isOffline() {
    try {
      if (typeof window !== 'undefined' && window.ConnectionMonitor &&
          typeof window.ConnectionMonitor.getSnapshot === 'function') {
        var snap = window.ConnectionMonitor.getSnapshot();
        if (snap && typeof snap.status === 'string') return snap.status === 'offline';
      }
    } catch (_) { /* fall through to navigator */ }
    try { return (typeof navigator !== 'undefined') && navigator.onLine === false; }
    catch (_) { return false; }
  }

  // Is ANY forecast saved for this place — fresh OR expired? A miss must be
  // definitive before a surface says "nothing is available": the read is only
  // meaningful while the cache is user-scoped (an unscoped cache cannot answer
  // for this account, so an empty read is not evidence) and it deliberately
  // mirrors the params cachedRpc itself keys on.
  function _hasSavedForecast(homeLocation) {
    try {
      if (typeof window === 'undefined' || !window.AppCache) return true; // no seam → never pre-empt
      if (typeof window.AppCache.isUserScoped === 'function' && !window.AppCache.isUserScoped()) return true;
      var params = _weatherLocInfo(homeLocation);
      if (typeof window.AppCache.get === 'function' && window.AppCache.get('getWeatherForecast', params) !== null) return true;
      if (typeof window.AppCache.peek === 'function' && window.AppCache.peek('getWeatherForecast', params) !== null) return true;
      return false;
    } catch (_) { return true; }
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
    // Offline is a CALM state (nothing is broken — there is just no connection
    // and nothing saved): neutral surface instead of the amber warning wash.
    + '.fc-live-error--offline{background:rgba(148,163,184,0.07);border-color:rgba(148,163,184,0.22);}'
    + '.fc-live-error-ico{font-size:18px;line-height:1;}'
    + '.fc-live-error-text{font-size:10.5px;line-height:1.5;color:var(--text-secondary,#94a3b8);font-weight:600;max-width:230px;}'
    + '.fc-live-error .ul-cta{padding:5px 12px;font-size:10px;min-height:26px;}'
    + '@media (prefers-reduced-motion: reduce){.fc-live-error *{animation:none!important;transition:none!important}}';
  // The two no-data states share ONE card (same container/CSS/retry wiring) and
  // differ only in their copy, so neither can drift from the other's shape.
  //  · 'live'    — a configured key, a reachable network, a failed fetch.
  //  · 'offline' — no connection AND nothing saved for this place (the cached
  //    forecast is served by the cachedRpc stale fallback BEFORE this point).
  function _renderStateCard(slotEl, opts) {
    if (!slotEl) return;
    // The state card replaces live content — a later retry rebuilds the shell.
    slotEl.__fcLiveKey = null;
    _clearDemoInteraction(slotEl);
    var h = window.BaseWidget.header('🌤️', _t('widget.title.forecast', 'Forecast'), null, {
      titleId: 'forecast-widget-title',
      i18nKey: 'widget.title.forecast'
    });
    slotEl.innerHTML = '<style>' + FORECAST_CSS + FC_ERROR_CSS + '</style>' + window.BaseWidget.container(
      h + '<div class="fc-live-error fc-live-error--' + opts.variant + '" role="status" aria-live="polite">' +
        '<span class="fc-live-error-ico" aria-hidden="true">' + opts.ico + '</span>' +
        '<p class="fc-live-error-text" data-bind="' + opts.bind + '">' + _esc(opts.text) + '</p>' +
        '<button type="button" class="ul-cta ul-cta--primary" data-fc-live-retry role="button" aria-label="' + _esc(opts.retryAria) + '">' + _esc(opts.retry) + '</button>' +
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

  function _renderLiveError(slotEl) {
    _renderStateCard(slotEl, {
      variant: 'live',
      ico: '⚠️',
      bind: 'fc-live-error-text',
      text: _t('widget.forecast.liveFail.body', 'Your weather key is connected, but live conditions could not be reached right now. No sample data is shown — retry in a moment.'),
      retryAria: _t('widget.forecast.liveFail.retryAria', 'Retry fetching live forecast'),
      retry: _t('widget.forecast.liveFail.retry', 'Retry'),
    });
  }

  // No connection and nothing saved: say THAT (user request: "the weather
  // forecast should show the cached if available otherwise show that no
  // forecast is available"). The live-fail copy describes a server/key problem
  // the offline user does not have, and a "Retry in a moment" instruction is
  // wrong advice with no network.
  function _renderOfflineUnavailable(slotEl) {
    _renderStateCard(slotEl, {
      variant: 'offline',
      ico: '📴',
      bind: 'fc-offline-text',
      text: _t('widget.forecast.offlineFail.body', 'No forecast available — you are offline and none is saved for this place yet. Reconnect to load one.'),
      retryAria: _t('widget.forecast.offlineFail.retryAria', 'Retry loading the forecast'),
      retry: _t('widget.forecast.offlineFail.retry', 'Retry'),
    });
  }

  // Route a live-fetch failure. Only fall back to the demo/sample state
  // when no working key is configured (missing key, or an indeterminate
  // environment with no status seam — keeps the no-key UX + sandbox tests
  // on the demo template). A configured key renders the explicit
  // live-unavailable state — never sample data (user rule).
  function _renderFetchFailure(slotEl) {
    if (_hasLiveKeyConfigured()) {
      // Offline with nothing saved is its own state, not a key failure.
      if (_isOffline()) _renderOfflineUnavailable(slotEl);
      else _renderLiveError(slotEl);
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
      // Remove delegated hourly-fold/active-feel listeners (slot-level, bound
      // once per mount) so unmount leaves no click listeners behind.
      if (slotEl.__fcHourlyFoldClick && typeof slotEl.removeEventListener === 'function') {
        try { slotEl.removeEventListener('click', slotEl.__fcHourlyFoldClick); } catch (_) {}
      }
      if (slotEl.__fcHourlyFoldClick) {
        try { delete slotEl.__fcHourlyFoldClick; } catch (_) { slotEl.__fcHourlyFoldClick = null; }
        slotEl.__fcHourlyFoldWired = false;
      }
      if (slotEl.__fcNowFeelClick && typeof slotEl.removeEventListener === 'function') {
        try { slotEl.removeEventListener('click', slotEl.__fcNowFeelClick); } catch (_) {}
      }
      if (slotEl.__fcNowFeelClick) {
        try { delete slotEl.__fcNowFeelClick; } catch (_) { slotEl.__fcNowFeelClick = null; }
        slotEl.__fcNowFeelWired = false;
      }
      if (slotEl.__fcHazChipClick && typeof slotEl.removeEventListener === 'function') {
        try { slotEl.removeEventListener('click', slotEl.__fcHazChipClick); } catch (_) {}
      }
      if (slotEl.__fcHazChipClick) {
        try { delete slotEl.__fcHazChipClick; } catch (_) { slotEl.__fcHazChipClick = null; }
        slotEl.__fcHazChipWired = false;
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
      if (slotEl.__fcNowTimer) {
        try { clearInterval(slotEl.__fcNowTimer); } catch (_) {}
        slotEl.__fcNowTimer = null;
      }
      slotEl.__fcWeather = null;
      slotEl.__fcLiveKey = null;
      slotEl.__fcHomeKey = null;
      // Drop the surface flag with the markup: a slot re-used by another
      // surface must not inherit the last mount's trip context.
      try { delete slotEl.__fcTripAware; } catch (_) { slotEl.__fcTripAware = false; }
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
    // Keep the topbar current-weather pill in sync with an explicit forecast refresh.
    try {
      if (typeof window !== 'undefined' && typeof window.globalRefreshTopbarWeather === 'function') {
        window.globalRefreshTopbarWeather({ forceRefresh: true });
      }
    } catch (_) { /* best-effort */ }
  }

  if (typeof window !== 'undefined') {
    window.mountForecastWidget = mountForecastWidget;
    window.unmountForecastWidget = unmountForecastWidget;
    window.refreshForecastWidget = refreshForecastWidget;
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
export { _conditionEmoji, _shortCondition, _tempGradeClass, _buildDemoWeather, _withEffectiveReading, _readTripWindow, _resolveTripSurface, _isOffline, _hasSavedForecast, precipMmText, dayPrecipPeak, mountForecastWidget, refreshForecastWidget, unmountForecastWidget };
