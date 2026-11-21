/**
 * TripRouteFullWidget.mjs — inspector "Trip Route" panel.
 * ======================================================
 *
 * The FULL counterpart of `TripRouteWidget` (the Active Trip's compact route
 * card). The card is a thumbnail — a 180px preview map, five stat chips and a
 * scrolling pill row. This panel is the roomy version in the right inspector:
 * the same route, drawn larger, with per-waypoint rows that carry the leg
 * distance and the check-in state, and the full stat matrix.
 *
 * Reached through the canonical opener the other AT widgets use:
 * `<card tap>` → `globalOpenWidgetFullPanel('TripRoute')` → the
 * `TripRouteFull` WidgetRegistry variant registered below.
 *
 * It is ALSO the destination for a stop pin: the shared preview seam
 * announces `td-stop-pin-click` from whichever host draws the numbered chip,
 * and the one document-level listener here opens the sheet (when it is not
 * already up) and reveals that stop's row and check-in. Pins on other private
 * previews therefore need no knowledge of this panel — see `_onStopPinClick`.
 *
 * ONE data path, like the card: the shared trip-route assembler
 * (`props.routeData`, else `window.globalGetActiveTripRoute()`), the shared
 * stat seam (`window.RouteUiHelpers.computeRouteStats`) and the shared
 * check-in store (`window.WaypointCheckins`). This panel must never grow a
 * second "what is my route" or "where am I" model — the numbers here and the
 * numbers on the card have to be the same numbers.
 *
 * The map is the CANONICAL preview host (`mapLeaflet.mapPreviewHtml`, `id:
 * null`) drawn through `mapLeaflet.renderMiniRouteMap` — the documented
 * "same markup, private instance" path. `id: null` matters: the shared
 * `#map-view-modal` singleton can only live in one container, and a second
 * `#map-inline-container` would also flip MapView.html's read-only detection
 * for whichever container answered first.
 *
 * Mount: window.mountTripRouteFull(slotEl, props)
 * NO `import` — the include-pipeline contract the sibling Full widgets share.
 */

  'use strict';

  // Dynamic strings: this panel's labels are built at runtime, so `data-i18n`
  // on static markup cannot cover them. Resolves through `window.globalT` —
  // the app-wide resolver the i18n bridge publishes — with the English
  // literal as the fallback.
  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        return window.globalT(key) || fallback;
      }
    } catch (_) { /* dict unavailable */ }
    return fallback;
  }

  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function setBind(slotEl, key, value) {
    if (!slotEl || !key || value == null) return;
    try { var el = slotEl.querySelector('[data-bind="' + key + '"]'); if (el) el.textContent = String(value); } catch (_) {}
  }

  var FULL_CSS = ''
    + '.trf-body{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif;display:flex;flex-direction:column;min-height:100%}'
    + '#trf-live{display:flex;flex-direction:column;flex:1;min-height:0}'
    + '#trf-live[hidden]{display:none !important}'
    + '.trf-hero{margin-bottom:10px}'
    + '.trf-route{font-family:Sora,sans-serif;font-weight:800;font-size:15px;color:var(--text-primary,#f8fafc);letter-spacing:-0.2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.trf-sub{font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:2px}'
    // Stat matrix — 4 tiles, matching the other route panels' tile language.
    + '.trf-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:12px}'
    + '.trf-tile{background:linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.015));border:1px solid rgba(255,255,255,0.07);border-radius:11px;padding:9px 6px;text-align:center;box-shadow:inset 0 1px 0 rgba(255,255,255,0.05)}'
    + '.trf-tile span{display:block;font-size:8px;font-weight:800;letter-spacing:0.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin-bottom:3px}'
    + '.trf-tile strong{display:block;font-family:Sora,sans-serif;font-size:14px;font-weight:850;color:var(--text-primary,#f8fafc);line-height:1.1;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.trf-tile--dist strong{color:var(--accent,#06b6d4)}'
    + '.trf-tile--asc strong{color:var(--success,#10b981)}'
    + '.trf-tile--desc strong{color:var(--warning,#f59e0b)}'
    // The map. The host is the canonical preview markup, so it already carries
    // .mp-cond-map's box (border, radius, background, overflow). This panel
    // only raises its HEIGHT for the roomier inspector surface — the shared
    // rule stays the owner of everything else, so the box cannot drift.
    + '.trf-map-wrap{position:relative;margin-bottom:12px}'
    + '.trf-map{position:relative}'
    // The expand affordance (user request 2026-11-21): a small stroke icon at
    // the map's top-right, with a 44px hit area behind its 32px face, so the
    // whole surface stays tappable AND the action is discoverable.
    + '.trf-map-expand{position:absolute;top:8px;right:8px;z-index:500;width:32px;height:32px;display:inline-flex;align-items:center;justify-content:center;padding:0;border-radius:8px;border:1px solid rgba(255,255,255,0.28);background:rgba(15,23,42,0.72);color:#e2e8f0;cursor:pointer;-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px)}'
    + '.trf-map-expand::after{content:\'\';position:absolute;inset:-6px}'
    + '.trf-map-expand .ul-ico-svg{width:15px;height:15px;stroke:currentColor}'
    + '.trf-map-expand:hover{background:rgba(15,23,42,0.9);color:#fff}'
    + '.trf-map-expand:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.trf-map-expand[hidden]{display:none}'
    + '.trf-map .mp-cond-map.trf-map-host{height:210px;min-height:210px}'
    + '.trf-map-empty[hidden]{display:none}'
    + '.trf-map .map-actions-ctrl{margin-top:4px !important}'
    + '.trf-map .leaflet-control-attribution{display:none !important}'
    + '.trf-map .td-leaflet-start-icon,.trf-map .td-leaflet-dest-icon{font-size:20px;line-height:24px;text-align:center}'
    + '.trf-map-empty{display:none;align-items:center;justify-content:center;height:210px;border:1px dashed rgba(255,255,255,0.12);border-radius:var(--radius-sm,8px);color:var(--text-tertiary,#64748b);font-size:10px}'
    // Waypoint rows — the card's pills, given the room to be a real list.
    + '.trf-wps{display:flex;flex-direction:column;gap:5px}'
    + '.trf-wp{display:flex;align-items:center;gap:9px;padding:7px 9px;border:1px solid rgba(255,255,255,0.07);border-radius:9px;background:rgba(255,255,255,0.025)}'
    + '.trf-wp--current{border-color:rgba(6,182,212,0.42);background:rgba(6,182,212,0.09)}'
    + '.trf-wp--done{border-color:rgba(16,185,129,0.3);background:rgba(16,185,129,0.07)}'
    + '.trf-wp-idx{flex:0 0 auto;width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:Sora,sans-serif;font-size:9px;font-weight:850;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1)}'
    + '.trf-wp--done .trf-wp-idx{color:#d1fae5;background:rgba(16,185,129,0.22);border-color:rgba(16,185,129,0.45)}'
    + '.trf-wp--current .trf-wp-idx{color:#cffafe;background:rgba(6,182,212,0.24);border-color:rgba(6,182,212,0.5)}'
    + '.trf-wp-body{flex:1;min-width:0}'
    + '.trf-wp-name{font-size:11.5px;font-weight:750;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.trf-wp-meta{display:flex;flex-wrap:wrap;align-items:center;gap:0;font-size:9px;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;margin-top:1px;line-height:1.3}'
    // The third line (time + schedule) gets a hair more air than the second, so
    // the three read as name / ground / time rather than one wrapped sentence.
    + '.trf-wp-meta--time{margin-top:2px}'
    // Stroke glyphs on the meta lines (user request 2026-11-21: "add some stroke
    // svgs for the elevation, distance, or estimated times"): small enough to
    // ride inside 9px text, and aria-hidden because the number is the fact.
    + '.trf-meta-part{display:inline-flex;align-items:center;gap:3px}'
    + '.trf-meta-ico{display:inline-flex;align-items:center;flex:0 0 auto;color:var(--text-tertiary,#64748b)}'
    + '.trf-meta-ico .ul-ico-svg{display:block;width:10px;height:10px;stroke:currentColor}'
    + '.trf-meta-sep{display:inline-flex;align-items:center;color:var(--text-tertiary,#64748b)}'
    + '.trf-wp-state{flex:0 0 auto;font-size:9px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase}'
    + '.trf-wp--done .trf-wp-state{color:var(--success,#10b981)}'
    + '.trf-wp--current .trf-wp-state{color:var(--accent,#06b6d4)}'
    // Check-in — the same write the Active Trip route tab performs, offered on
    // every stop that has not been checked in yet (user request: check in from
    // this panel too). 44px floor on the hit box, 28px visual pill.
    + '.trf-wp-checkin{flex:0 0 auto;min-height:44px;padding:0 10px;position:relative;display:inline-flex;align-items:center;gap:4px;border:1px solid rgba(16,185,129,0.42);border-radius:8px;background:rgba(16,185,129,0.12);color:var(--success,#10b981);font-family:inherit;font-size:9.5px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;cursor:pointer}'
    + '.trf-wp-checkin:hover{background:rgba(16,185,129,0.2)}'
    + '.trf-wp-checkin:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    // A stop behind an un-checked predecessor cannot be logged yet (user request
    // 2026-11-21): the control stays visible and named, so the row still says
    // what it will offer, and reads as unavailable rather than missing.
    + '.trf-wp-checkin--locked{opacity:0.45;cursor:not-allowed;border-color:rgba(148,163,184,0.3);background:rgba(148,163,184,0.1);color:var(--text-tertiary,#94a3b8)}'
    + '.trf-wp-checkin--locked:hover{background:rgba(148,163,184,0.1)}'
    // Undo a check-in (user request 2026-11-21): only the stop the walk LAST
    // reached offers it, so the chain the pace log is built from never gets a
    // hole. Quiet chrome — it is a correction, not a next step.
    + '.trf-wp-undo{flex:0 0 auto;min-height:44px;padding:0 10px;position:relative;display:inline-flex;align-items:center;border:1px solid rgba(148,163,184,0.35);border-radius:8px;background:rgba(148,163,184,0.1);color:var(--text-secondary,#94a3b8);font-family:inherit;font-size:9.5px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;cursor:pointer}'
    + '.trf-wp-undo:hover{background:rgba(148,163,184,0.2);color:#e2e8f0}'
    + '.trf-wp-undo:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    // The MAP KEY (user request 2026-11-21: "show what it is next"). The walked
    // track is solid green, the ground ahead is dashed slate, and the next stop
    // is named, so the two colours are never a guess.
    + '.trf-legend{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:0 0 10px;font-size:9.5px;font-weight:750;color:var(--text-secondary,#94a3b8)}'
    + '.trf-legend-key{display:inline-flex;align-items:center;gap:5px}'
    + '.trf-legend-dash{display:inline-block;width:16px;height:0;border-top:2px solid #10b981}'
    + '.trf-legend-dash--ahead{border-top:2px dashed #94a3b8}'
    + '.trf-legend-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#06b6d4;border:1px solid #fff;box-shadow:0 0 0 1px rgba(6,182,212,0.35)}'
    + '.trf-legend-next{margin-left:auto;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}'
    + '.trf-legend-bar{flex:1 1 100%;position:relative;height:8px;border-radius:999px;background:rgba(148,163,184,0.18);overflow:visible;margin:2px 0 2px}'
    + '.trf-legend-bar-fill{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:linear-gradient(90deg,#10b981,#34d399)}'
    + '.trf-legend-bar.is-break .trf-legend-bar-fill{background:linear-gradient(90deg,#f59e0b,#fbbf24)}'
    + '.trf-legend-bar.is-break .trf-legend-bar-mark.is-next{background:#fbbf24}'
    + '.trf-legend-bar-mark{position:absolute;top:50%;width:2px;height:12px;border-radius:2px;background:rgba(255,255,255,0.35);transform:translate(-1px,-50%)}'
    + '.trf-legend-bar-mark.is-done{background:#10b981}'
    + '.trf-legend-bar-mark.is-next{background:#06b6d4;height:14px}'
    // What is STILL AHEAD (audit 2026-11-21): the pane knows the route and the
    // check-ins, so it states distance, time and stops left instead of making
    // the reader subtract the last row from the tiles.
    + '.trf-status{margin:0 0 10px;border-radius:9px;border:1px solid rgba(6,182,212,0.25);background:rgba(6,182,212,0.07);overflow:hidden}'
    + '.trf-status:has(.trf-remain--done){border-color:rgba(16,185,129,0.4);background:rgba(16,185,129,0.1)}'
    + '.trf-remain{display:flex;align-items:center;gap:6px;padding:8px 10px;color:#cffafe;font-size:10.5px;font-weight:800;font-variant-numeric:tabular-nums}'
    + '.trf-remain::before{content:"\\2022";color:var(--accent,#06b6d4);flex:0 0 auto}'
    + '.trf-remain--done{color:#d1fae5}'
    + '.trf-remain--done::before{color:var(--success,#10b981)}'
    + '.trf-sun{margin:0 0 10px}'
    + '.trf-sun:empty{display:none}'
    + '.trf-break{display:none;align-items:center;gap:8px;margin:0 0 10px;padding:7px 10px;border-radius:8px;background:rgba(251,191,36,0.10);border:1px solid rgba(251,191,36,0.28);color:#fde68a;font-size:11px;font-weight:700}'
    + '.trf-break.is-on{display:flex}'
    + '.trf-break-ico{display:inline-flex;align-items:center;color:#fbbf24}'
    + '.trf-break-ico .ul-ico-svg{width:14px;height:14px;stroke:currentColor}'
    + '.trf-break-time{margin-left:auto;font-variant-numeric:tabular-nums;color:var(--text-primary,#f8fafc)}'
    + '.trf-body .br-ot-sun{display:flex;flex-direction:column;gap:6px;font-size:11.5px;font-weight:700;padding:7px 9px;border-radius:8px;margin:0;background:rgba(245,158,11,0.09);border:1px solid rgba(245,158,11,0.28);color:var(--text-warning,#fbbf24)}'
    + '.trf-body .br-ot-sun-main{display:flex;align-items:flex-start;gap:8px}'
    + '.trf-body .br-ot-sun-txt{flex:1;min-width:0}'
    + '.trf-body .br-ot-sun-bar{height:4px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:hidden}'
    + '.trf-body .br-ot-sun-bar>i{display:block;height:100%;border-radius:inherit;background:currentColor;opacity:.9}'
    + '.trf-body .br-ot-sun.ok{background:rgba(16,185,129,0.09);border-color:rgba(16,185,129,0.28);color:var(--text-success,#34d399)}'
    + '.trf-body .br-ot-sun.crit{background:rgba(239,68,68,0.12);border-color:rgba(239,68,68,0.45);color:var(--critical,#ef4444)}'
    + '.trf-body .br-ot-sunrise{display:flex;align-items:center;gap:8px;font-size:11.5px;font-weight:700;padding:7px 9px;border-radius:8px;margin:0 0 8px;background:linear-gradient(90deg,rgba(251,191,36,0.11),rgba(129,140,248,0.10));border:1px solid rgba(129,140,248,0.30);color:var(--text-primary,#f8fafc)}'
    + '.trf-pace{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:8px 10px;border-top:1px solid rgba(255,255,255,0.08);font-size:10.5px;color:var(--text-secondary,#94a3b8)}'
    + '.trf-pace:empty,.trf-pace[hidden]{display:none !important}'
    + '.trf-pace-main{display:inline-flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0}'
    + '.trf-pace-sub{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;flex:1 1 100%;min-width:0}'
    + '.trf-pace-lbl{font-size:9px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '.trf-pace-val{font-weight:800;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums}'
    + '.trf-pace-range{font-size:9.5px;color:var(--text-tertiary,#64748b)}'
    + '.trf-pace-status{flex:0 0 auto;align-self:center;margin-left:auto;display:inline-flex;align-items:center;justify-content:center;font-size:9px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;line-height:1;padding:3px 7px;border-radius:999px;border:1px solid rgba(255,255,255,0.08)}'
    + '.trf-pace-status--ok{color:#34d399;border-color:rgba(16,185,129,0.28);background:rgba(16,185,129,0.08)}'
    + '.trf-pace-status--warn{color:#fbbf24;border-color:rgba(245,158,11,0.28);background:rgba(245,158,11,0.08)}'
    + '.trf-pace-status--behind{color:#fca5a5;border-color:rgba(239,68,68,0.28);background:rgba(239,68,68,0.08)}'
    + '@media (max-width:420px){.trf-pace{padding:7px 8px}.trf-pace-sub{gap:2px 8px}.trf-pace-range{font-size:9px;line-height:1.35}.trf-pace-status{padding:2px 6px}}'
    // Route details — the calculated route's turn-by-turn steps, collapsed by
    // default so the panel still reads as a route view first.
    + '.trf-details{margin-top:12px;border:1px solid rgba(255,255,255,0.07);border-radius:11px;background:rgba(255,255,255,0.025);overflow:hidden}'
    + '.trf-details-head{display:flex;align-items:center;gap:8px;width:100%;min-height:40px;padding:8px 11px;border:0;background:transparent;color:var(--text-primary,#f8fafc);font-family:inherit;cursor:pointer;text-align:left}'
    + '.trf-details-head:hover{background:rgba(255,255,255,0.04)}'
    + '.trf-details-head:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:-2px}'
    + '.trf-details-title{flex:1;min-width:0;font-size:11.5px;font-weight:750}'
    + '.trf-details-count{flex:0 0 auto;font-size:9px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '.trf-details-chevron{flex:0 0 auto;font-size:10px;color:var(--text-secondary,#94a3b8);transition:transform 140ms ease}'
    + '.trf-details-head[aria-expanded="true"] .trf-details-chevron{transform:rotate(180deg)}'
    + '.trf-details-body{padding:2px 11px 11px}'
    + '.trf-step-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}'
    + '.trf-step-row{display:flex;align-items:baseline;gap:8px;font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.45}'
    + '.trf-step-num{flex:0 0 auto;width:16px;font-family:Sora,sans-serif;font-size:9px;font-weight:850;color:var(--accent,#06b6d4);font-variant-numeric:tabular-nums}'
    + '.trf-step-instr{flex:1;min-width:0}'
    + '.trf-step-dist{flex:0 0 auto;font-size:9.5px;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums}'
    // Leg headers + 10 km dividers (user request 2026-11-19): the shared step
    // renderer groups a long route, so this card draws the same boundaries the
    // Saved Routes modal and the designer sheet draw.
    + '.trf-step-leg{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 8px;margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.10);font-size:10px;font-weight:800;letter-spacing:0.03em;text-transform:uppercase;color:var(--accent,#06b6d4)}'
    + '.trf-step-leg:first-child{margin-top:0;padding-top:0;border-top:0}'
    + '.trf-step-leg-meta{font-size:9px;font-weight:700;letter-spacing:0;text-transform:none;color:var(--text-secondary,#94a3b8)}'
    + '.trf-step-mark{align-self:flex-start;margin:4px 0 0;padding:2px 8px;border-radius:999px;border:1px dashed rgba(255,255,255,0.14);background:rgba(255,255,255,0.04);font-size:9px;font-weight:800;letter-spacing:0.03em;color:var(--text-secondary,#94a3b8)}'
    // Live-trip exits (user request 2026-11-21): Take a break and Stop trip on
    // the route pane itself. The same two presses the Active Trip footer
    // offers, with their own styles here because this panel can mount on its
    // own — it must not depend on the other panel's injected sheet.
    + '.trf-foot{margin-top:auto;display:flex;gap:8px;position:sticky;bottom:0;z-index:5;padding:10px 0 calc(10px + env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,rgba(15,23,42,0) 0%,var(--panel-bg,var(--bg-panel,#0f172a)) 18%,var(--panel-bg,var(--bg-panel,#0f172a)) 100%)}'
    + '.trf-foot[hidden]{display:none !important}'
    + '.trf-foot .atf-sub-btn{flex:1;min-height:44px;padding:7px 10px;border-radius:8px;font-family:inherit;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:var(--text-secondary,#94a3b8);margin:0}'
    + '.trf-foot .atf-sub-btn:hover{background:rgba(255,255,255,0.1);color:#fff}'
    + '.trf-foot .atf-sub-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.trf-foot .atf-tl-ico{display:inline-flex;align-items:center;color:#fbbf24}'
    + '.trf-foot .atf-tl-ico .ul-ico-svg{width:1em;height:1em;stroke:currentColor}'
    + '.trf-foot .atf-foot-break.is-on{background:rgba(251,191,36,0.24);border-color:rgba(251,191,36,0.6);color:#fde68a}'
    + '.trf-foot .atf-foot-stop{background:rgba(239,68,68,0.12);border-color:rgba(248,113,113,0.4);color:#fecaca}'
    + '.trf-foot .atf-foot-stop .atf-tl-ico{color:#fecaca}'
    + '.trf-foot .atf-foot-stop:hover{background:rgba(239,68,68,0.22);border-color:#f87171;color:#fee2e2}'
    + '.trf-stopdlg-backdrop{position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(2,6,23,0.62);backdrop-filter:blur(4px)}'
    + '.trf-stopdlg{width:min(100%,420px);border-radius:14px;border:1px solid rgba(255,255,255,0.10);background:var(--bg-panel,#0f172a);color:var(--text-primary,#f8fafc);box-shadow:0 20px 60px rgba(0,0,0,0.45);padding:16px}'
    + '.trf-stopdlg-title{margin:0 0 6px;font-size:16px;font-weight:800}'
    + '.trf-stopdlg-msg{margin:0 0 14px;font-size:12px;line-height:1.5;color:var(--text-secondary,#94a3b8)}'
    + '.trf-stopdlg-actions{display:flex;flex-direction:column;gap:8px}'
    + '.trf-stopdlg-btn{width:100%;min-height:44px;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.04);color:var(--text-primary,#f8fafc);font:inherit;font-size:13px;font-weight:700;cursor:pointer;text-align:left;display:flex;align-items:center;gap:10px}'
    + '.trf-stopdlg-btn:hover{background:rgba(255,255,255,0.08)}'
    + '.trf-stopdlg-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.trf-stopdlg-btn--danger{background:rgba(239,68,68,0.12);border-color:rgba(248,113,113,0.35);color:#fecaca}'
    + '.trf-stopdlg-btn--danger:hover{background:rgba(239,68,68,0.2)}'
    + '.trf-stopdlg-btn--emergency{background:rgba(245,158,11,0.12);border-color:rgba(251,191,36,0.35);color:#fde68a}'
    + '.trf-stopdlg-btn-sub{display:block;font-size:11px;font-weight:500;color:var(--text-secondary,#94a3b8);margin-top:2px}'
    + '.trf-stopdlg-btn-main{display:flex;flex-direction:column;min-width:0}'
    + '.trf-stopdlg-cancel{margin-top:10px;width:100%;min-height:44px;padding:10px 12px;border-radius:10px;border:1px solid rgba(255,255,255,0.08);background:transparent;color:var(--text-secondary,#94a3b8);font:inherit;font-size:13px;font-weight:700;cursor:pointer}'
    + '.trf-stopdlg-cancel:hover{background:rgba(255,255,255,0.06);color:var(--text-primary,#f8fafc)}'
    + '.trf-stopdlg-cancel:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '@media (prefers-reduced-motion:reduce){.trf-details-chevron{transition:none}}'
    + '.trf-empty{display:none;text-align:center;padding:22px 10px}'
    + '.trf-empty-ico{font-size:30px;margin-bottom:8px}'
    + '.trf-empty-title{font-family:Sora,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);margin-bottom:4px}'
    + '.trf-empty-desc{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.55}'
    + '@media (max-width:420px){.trf-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}}'
    + '@media (prefers-reduced-motion:reduce){.trf-wp{transition:none}}';

  // The two glyphs the footer exits carry (user request 2026-11-21). Inline
  // because UL_ICONS is a legacy bridge this panel does not otherwise read.
  var FOOT_ICO_COFFEE = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 8h12v4.5a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 4 12.5V8Z"></path><path d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16"></path><path d="M7 3v2"></path><path d="M10.5 3v2"></path><path d="M14 3v2"></path></svg>';
  var FOOT_ICO_FLAG = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 21V4"></path><path d="M5 4h14l-3 4.5 3 4.5H5z"></path></svg>';

  // The meta lines' three facts, as stroke glyphs: a measured ruler, a mountain,
  // a clock. Inline (like the footer exits) because this panel does not read the
  // UL_ICONS bridge. aria-hidden — each number already says what it is.
  var META_ICO = {
    dist: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 17 17 4l3 3L7 20l-3-3z"></path><path d="M8 16l1.5 1.5"></path><path d="M11 13l1.5 1.5"></path><path d="M14 10l1.5 1.5"></path></svg>',
    elev: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M3 19l6-10 4 6 2-3 6 7H3z"></path><path d="M7 13l2 1"></path></svg>',
    gain: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5"></path><path d="m6 11 6-6 6 6"></path></svg>',
    loss: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 5v14"></path><path d="m6 13 6 6 6-6"></path></svg>',
    time: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="8"></circle><path d="M12 7.5V12l3 2"></path></svg>'
  };

  /** The glyph a meta part earns, from its own unit — never from its position,
   *  so a row that omits distance still puts the mountain on the metres. */
  function metaIcoFor(txt) {
    var t = String(txt == null ? '' : txt).trim();
    if (/\bkm\b/.test(t)) return META_ICO.dist;
    // Gain/loss already carry ↑/↓ in text; avoid doubling with another arrow icon.
    if (/^[↑+]\s*[\d.,]+ ?m$/.test(t) || /^[↓-]\s*[\d.,]+ ?m$/.test(t)) return '';
    if (/^[\d.,]+ ?m$/.test(t)) return META_ICO.elev;
    if (/^~/.test(t) || /\b\d+h\b|\b\d+m\b/.test(t)) return META_ICO.time;
    return '';
  }

  /** One meta line: each part keeps its glyph, parts are separated by a dot. */
  function metaLineHtml(parts) {
    var list = Array.isArray(parts) ? parts : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var txt = String(list[i] == null ? '' : list[i]);
      if (!txt) continue;
      var ico = metaIcoFor(txt);
      out.push('<span class="trf-meta-part">'
        + (ico ? '<span class="trf-meta-ico" aria-hidden="true">' + ico + '</span>' : '')
        + _esc(txt) + '</span>');
    }
    return out.join('<span class="trf-meta-sep" aria-hidden="true"> \u00b7 </span>');
  }

  var TEMPLATE =
    '<style>' + FULL_CSS + '</style>' +
    '<div class="at-insp-panel trf-body" data-panel-name="trip-route" id="at-insp-trip-route" role="region" aria-labelledby="at-insp-trip-route-title">' +
      '<div class="at-insp-panel-head">' +
        '<span class="at-insp-panel-icon" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span>' +
        '<span class="at-insp-panel-title" id="at-insp-trip-route-title">' + _t('widget.tripRouteFull.title', 'Trip Route') + '</span>' +
        '<span class="at-insp-panel-badge" data-bind="trf-badge">--</span>' +
      '</div>' +
      '<div id="trf-live" data-bind="trf-live">' +
        '<div class="trf-hero">' +
          '<div class="trf-route" data-bind="trf-route">--</div>' +
          '<div class="trf-sub" data-bind="trf-sub"></div>' +
        '</div>' +
        '<div class="trf-tiles">' +
          '<div class="trf-tile trf-tile--dist"><span>' + _t('widget.tripRoute.distance', 'Distance') + '</span><strong data-bind="trf-dist">--</strong></div>' +
          '<div class="trf-tile trf-tile--asc"><span>' + _t('widget.tripRoute.ascent', 'Ascent') + '</span><strong data-bind="trf-asc">--</strong></div>' +
          '<div class="trf-tile trf-tile--desc"><span>' + _t('widget.tripRoute.descent', 'Descent') + '</span><strong data-bind="trf-desc">--</strong></div>' +
          '<div class="trf-tile" id="trf-dur-tile"><span data-bind="trf-dur-lbl">' + _t('widget.tripRoute.duration', 'Duration') + '</span><strong data-bind="trf-dur">--</strong></div>' +
        '</div>' +
        // Filled by _drawMap: the host markup comes from the shared
        // mapPreviewHtml helper (one owner), so it cannot be a literal here.
        '<div class="trf-map-wrap">' +
          '<div class="trf-map"></div>' +
          // Tapping the map opens the full read-only map; this button is the
          // visible form of the same press (user request 2026-11-21).
          '<button type="button" class="trf-map-expand" data-bind="trf-map-expand"'
            + ' aria-label="' + _esc(_t('widget.tripRouteFull.openMap', 'Open the full map')) + '"'
            + ' title="' + _esc(_t('widget.tripRouteFull.openMap', 'Open the full map')) + '">'
            + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 4H4v5"></path><path d="M15 4h5v5"></path><path d="M20 15v5h-5"></path><path d="M4 15v5h5"></path></svg>'
          + '</button>' +
        '</div>' +
        '<div class="trf-legend" data-bind="trf-legend"></div>' +
        '<div class="trf-sun" data-bind="trf-sun"></div>' +
        '<div class="trf-break" data-bind="trf-break"></div>' +
        '<div class="trf-status" data-bind="trf-status">' +
          '<div class="trf-remain" data-bind="trf-remain" role="status"></div>' +
          '<div class="trf-pace" data-bind="trf-pace"></div>' +
        '</div>' +
        '<div class="trf-wps" role="list" aria-label="' + _esc(_t('widget.tripRoute.waypoints', 'Waypoints')) + '" data-bind="trf-wps"></div>' +
        // Calculated route's steps, DEFAULT COLLAPSED (user request). The body
        // is the shared step renderer (RouteUiHelpers.routeStepsHtml) under
        // this panel's classes, so it reads exactly like the Saved Routes
        // modal's list. Hidden as a whole when the route carries no steps, so
        // the control never opens onto nothing.
        '<div class="trf-details" data-bind="trf-details" hidden>' +
          '<button type="button" class="trf-details-head" id="trf-details-toggle" aria-expanded="false" aria-controls="trf-details-body">' +
            '<span class="trf-details-title">' + _t('widget.tripRouteFull.routeDetails', 'Route details') + '</span>' +
            '<span class="trf-details-count" data-bind="trf-details-count"></span>' +
            '<span class="trf-details-chevron" aria-hidden="true">▼</span>' +
          '</button>' +
          '<div class="trf-details-body" id="trf-details-body" data-bind="trf-details-body" hidden></div>' +
        '</div>' +
        // Live-trip exits (user request 2026-11-21): the route pane ends a trip
        // the same way the panel footer does. Hidden until the trip is active,
        // so the row never offers a break or a stop that has not started.
        '<div class="atf-foot-actions trf-foot" data-bind="trf-foot" hidden>' +
          // IDs are pane-scoped (trf-, not atf-): the panel footer already owns
          // `atf-foot-break`/`atf-foot-stop`, and two nodes with one id make a
          // document-level lookup land on whichever mounted first.
          '<button type="button" class="atf-sub-btn atf-foot-break" id="trf-foot-break" aria-pressed="false"'
            + ' aria-label="' + _esc(_t('widget.activeTrip.route.breakAria', 'Take a break — check-ins and the trip clock keep running')) + '">' +
            '<span class="atf-tl-ico" aria-hidden="true">' + FOOT_ICO_COFFEE + '</span>'
            + '<span data-bind="trf-foot-break-lbl">' + _esc(_t('widget.activeTrip.route.takeBreak', 'Take a break')) + '</span>' +
          '</button>' +
          '<button type="button" class="atf-sub-btn atf-foot-stop" id="trf-foot-stop"'
            + ' aria-label="' + _esc(_t('at.trail.abortAria', 'Stop trip — every record is kept')) + '"'
            + ' title="' + _esc(_t('at.trail.abortAria', 'Stop trip — every record is kept')) + '">' +
            '<span class="atf-tl-ico" aria-hidden="true">' + FOOT_ICO_FLAG + '</span>'
            + '<span>' + _esc(_t('at.trail.abort', 'Stop trip')) + '</span>' +
          '</button>' +
        '</div>' +
      '</div>' +
      '<div class="trf-empty" data-bind="trf-empty">' +
        '<div class="trf-empty-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</div>' +
        '<div class="trf-empty-title">' + _t('widget.tripRoute.emptyTitle', 'No route loaded for this trip') + '</div>' +
        '<div class="trf-empty-desc">' + _t('widget.tripRoute.emptyDesc', 'Add a saved route or pick start & destination in the Trip Designer to see the map here.') + '</div>' +
      '</div>' +
    '</div>';

  // ── Shared seams (never a private model) ────────────────────────

  function _readDraftForRoute() {
    try {
      if (typeof window !== 'undefined' && typeof window.globalGetDesignerDraft === 'function') {
        return window.globalGetDesignerDraft() || null;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        return raw ? JSON.parse(raw) : null;
      }
    } catch (_) {}
    return null;
  }

  function _wpLabel(wp) {
    if (!wp) return '';
    if (wp.name && String(wp.name).trim()) return String(wp.name).trim();
    if (typeof wp.lat === 'number' && typeof wp.lon === 'number' && isFinite(wp.lat) && isFinite(wp.lon)) {
      return wp.lat.toFixed(3) + ', ' + wp.lon.toFixed(3);
    }
    return '';
  }

  // Simple hand-built out-and-back: start check-in, then Return as the next/current
  // step until checked in (Trail Companion / Active Trip semantics).
  function _withDerivedReturn(data) {
    if (!data || !Array.isArray(data.waypoints)) return data;
    var wps = data.waypoints.slice();
    try {
      var draft = _readDraftForRoute();
      var hasReturn = !!(draft && !draft.destination && !draft.routeId && wps.length === 1);
      if (!hasReturn) return data;
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var returnId = (WC && WC.RETURN_WP_ID) ? String(WC.RETURN_WP_ID) : 'wp-return';
      var start = wps[0] || {};
      var startName = _wpLabel(start) || String((data && data.startPoint) || (draft && draft.startPoint) || '').trim();
      var retName = _t('dashboard.widget.tripDialer.pipReturn', 'Return');
      if (startName) retName = _t('widget.activeTrip.status.returnTo', 'Return to') + ' ' + startName;
      var ret = { id: returnId, name: retName, _derivedReturn: true };
      if (typeof start.lat === 'number' && isFinite(start.lat)) ret.lat = start.lat;
      var startLon = (typeof start.lon === 'number') ? start.lon : start.lng;
      if (typeof startLon === 'number' && isFinite(startLon)) ret.lon = startLon;
      if (start.elev != null) ret.elev = start.elev;
      wps.push(ret);
      var out = {};
      for (var k in data) { if (Object.prototype.hasOwnProperty.call(data, k)) out[k] = data[k]; }
      out.waypoints = wps;
      out._derivedReturnTrip = true;
      return out;
    } catch (_) {
      return data;
    }
  }

  function _readRoute(props) {
    props = props || {};
    if (props.routeData && Array.isArray(props.routeData.waypoints)) return _withDerivedReturn(props.routeData);
    if (typeof window !== 'undefined' && typeof window.globalGetActiveTripRoute === 'function') {
      try {
        var data = window.globalGetActiveTripRoute();
        if (data && Array.isArray(data.waypoints)) return _withDerivedReturn(data);
      } catch (_) { /* assembler unavailable — the empty state explains */ }
    }
    return null;
  }

  function _computeStats(data) {
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.computeRouteStats === 'function') {
      try {
        var shared = window.RouteUiHelpers.computeRouteStats(data || {});
        if (shared && typeof shared === 'object') return shared;
      } catch (_) { /* corrupt input — fall through */ }
    }
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    return { dist: null, ascent: null, descent: null, duration: null, count: wps.length, legs: [] };
  }

  function _fmtDist(km) {
    if (typeof km !== 'number' || !isFinite(km)) return '--';
    var H = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (H && typeof H.fmtRouteDist === 'function') {
      try { return H.fmtRouteDist(km); } catch (_) { /* fall through */ }
    }
    return (Math.round(km * 10) / 10) + ' km';
  }

  function _fmtElev(m) {
    if (typeof m !== 'number' || !isFinite(m) || m <= 0) return '--';
    var H = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (H && typeof H.fmtRouteElev === 'function') {
      try { return H.fmtRouteElev(m); } catch (_) { /* fall through */ }
    }
    return Math.round(m).toLocaleString() + ' m';
  }

  function _fmtDuration(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec <= 0) return '--';
    var H = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (H && typeof H.fmtDuration === 'function') {
      try { return H.fmtDuration(sec); } catch (_) { /* fall through */ }
    }
    var hrs = Math.floor(sec / 3600);
    var mins = Math.round((sec % 3600) / 60);
    if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
    return hrs > 0 ? hrs + 'h' : mins + 'm';
  }

  /** Humanize GPX/slug route names for display; preserve already-readable names. */
  function _humanizeRouteName(name) {
    var s = String(name == null ? '' : name).trim();
    if (!s) return '';
    var looksSlug = /[_]/.test(s) || /\.(gpx|kml|geojson|fit|tcx)$/i.test(s) || (!/\s/.test(s) && /\d{4,}/.test(s));
    if (!looksSlug) return s;
    s = s.replace(/\.(gpx|kml|geojson|fit|tcx)$/i, '');
    s = s.replace(/[_]+/g, ' ');
    s = s.replace(/\b(gpx|track|route)\b/gi, ' ');
    s = s.replace(/\b\d{6,}\b/g, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    if (!s) return String(name).trim();
    return s.replace(/\b([a-z])/g, function (m, c) { return c.toUpperCase(); });
  }

  /** The shared route-UI seam (`window.RouteUiHelpers`) or null in a boot that
   *  has not published it — looked up at USE time so a late bridge answers. */
  function _RH() {
    return (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
  }

  function _hasRouteGeometry(data) {
    var feat = data && data.routeFeature;
    var coords = (feat && feat.geometry && Array.isArray(feat.geometry.coordinates)) ? feat.geometry.coordinates : null;
    return !!coords && coords.length >= 2;
  }

  function _wpCoords(wp) {
    if (!wp) return null;
    var lat = Number(wp.lat);
    var lon = Number(typeof wp.lon === 'number' ? wp.lon : wp.lng);
    if (!isFinite(lat) || !isFinite(lon)) return null;
    return { lat: lat, lon: lon };
  }

  function _wpId(WC, wp, i) {
    if (WC && typeof WC.waypointId === 'function') {
      try { return WC.waypointId(wp, i); } catch (_) { /* fall through */ }
    }
    return (wp && wp.id != null && String(wp.id)) ? String(wp.id) : 'wp-' + i;
  }

  /** The route-scoped check-in bucket — same key rule as the card + the AT. */
  function _routeKey(data) {
    if (data && data.routeId) return String(data.routeId);
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      var draft = raw ? JSON.parse(raw) : null;
      if (window.RouteUiHelpers && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
        return window.RouteUiHelpers.activeRouteKey(draft);
      }
      return (draft && draft.routeId) ? String(draft.routeId) : 'default';
    } catch (_) { return 'default'; }
  }

  /**
   * Where the trip is on this route, from the canonical check-in pointer —
   * the SAME `WaypointCheckins.currentWaypoint` the card, the AT hero band and
   * the Waypoint Check-In row resolve. Null when the store isn't loaded.
   */
  function _checkinState(data) {
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    if (!wps.length || typeof window === 'undefined') return null;
    var WC = window.WaypointCheckins;
    if (!WC || typeof WC.loadCheckins !== 'function' || typeof WC.currentWaypoint !== 'function') return null;
    var checkins = [];
    try { checkins = WC.loadCheckins(window.localStorage, _routeKey(data)) || []; } catch (_) { checkins = []; }
    // Last trip's records must not tick this trip (see WC.tripStartMs).
    try {
      var since = (typeof WC.tripStartMs === 'function') ? WC.tripStartMs(_readDraftForRoute()) : null;
      if (typeof WC.sinceFilter === 'function') checkins = WC.sinceFilter(checkins, since);
    } catch (_) { /* older store — keep the records as loaded */ }
    var passed = {};
    for (var i = 0; i < checkins.length; i++) {
      if (checkins[i] && checkins[i].wpId != null && String(checkins[i].wpId)) passed[String(checkins[i].wpId)] = true;
    }
    var current = null;
    try { current = WC.currentWaypoint(wps, checkins); } catch (_) { current = null; }
    var done = 0;
    for (var w = 0; w < wps.length; w++) {
      if (passed[_wpId(WC, wps[w], w)]) done++;
    }
    return {
      passed: passed,
      currentId: (current && current.id != null) ? String(current.id) : null,
      done: done,
      total: wps.length,
      // Every waypoint checked in. Needs at least one record, otherwise "not
      // started" is indistinguishable from "finished" (both give no pointer).
      complete: checkins.length > 0 && !current
    };
  }

  /**
   * The waypoint-list index of every stop the user has checked in — the input
   * the shared covered-track rule needs (RouteUiHelpers.routeCoveredEndIndex).
   * Resolved through the SAME canonical id derivation the check-in store uses,
   * so a record written by any surface counts here.
   */
  function _doneIndices(data, state) {
    var out = [];
    if (!state || !state.passed) return out;
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    for (var i = 0; i < wps.length; i++) {
      if (state.passed[_wpId(WC, wps[i], i)]) out.push(i);
    }
    return out;
  }

  /**
   * Transport badge — read from the SAME vocabulary the card's mode chip uses
   * (`RouteUiHelpers.TRANSPORT_EMOJI` / `TRANSPORT_LABELS`, with the identical
   * literals as its fallback), so the panel and the card can never disagree
   * about what the trip's mode is called.
   */
  function _modeLabel(mode) {
    if (!mode) return '';
    var emoji = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' }[mode] || '';
    var label = { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' }[mode] || '';
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RH && RH.TRANSPORT_EMOJI && RH.TRANSPORT_LABELS) {
      emoji = RH.TRANSPORT_EMOJI[mode] || emoji;
      label = RH.TRANSPORT_LABELS[mode] || label;
    }
    if (!label) return '';
    return (emoji ? emoji + ' ' : '') + label;
  }

  // ── Map ─────────────────────────────────────────────────────────

  /** The canonical preview host, private instance (see the header note). */
  function _mapHostHtml() {
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (!ml || typeof ml.mapPreviewHtml !== 'function') return '';
    return ml.mapPreviewHtml({
      ariaLabel: _t('widget.tripRouteFull.mapAria', 'Full trip route map'),
      id: null,
      extraClass: 'trf-map-host'
    });
  }

  /** The offline explanation, shown instead of a blank 210px box. */
  function _mapEmptyHtml() {
    // `hidden`, not an inline `display` — same behaviour, no style attribute to
    // be stripped by a CSP, and one attribute for the whole show/hide rule.
    return '<div class="trf-map-empty" data-bind="trf-map-empty">'
      + _esc(_t('widget.tripRouteFull.mapUnavailable', 'Route preview unavailable offline'))
      + '</div>';
  }

  function _drawMap(slotEl, points, stops, tripData, tripStats, coveredEndIndex) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var wrap = slotEl.querySelector('.trf-map');
    if (!wrap) return;
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    var host = wrap.querySelector('.trf-map-host');
    if (!host) {
      // One write: the shared helper owns the host markup, this panel owns the
      // sibling fallback. A degraded env (no map module) yields no host at all
      // rather than a bespoke div the shared box rules wouldn't reach.
      try { wrap.innerHTML = _mapHostHtml() + _mapEmptyHtml(); } catch (_) { return; }
      host = wrap.querySelector('.trf-map-host');
    }
    var empty = wrap.querySelector('[data-bind="trf-map-empty"]');
    if (!host || !ml || typeof ml.renderMiniRouteMap !== 'function') return;
    var drawn = false;
    // `stops` are already ON the line (RouteUiHelpers.routeStopPositions resolved
    // each one to the geometry vertex the route passes through) — the panel draws
    // them, it does not decide where they belong. Enrich with day + arrival time
    // so each numbered chip states when that stop is reached.
    var enrichedStops = stops;
    try {
      if (ml.enrichStopsWithDayAndTime && tripData) {
        var totalKm = 0;
        if (tripData && typeof tripData.distance === 'number' && tripData.distance > 0) totalKm = tripData.distance;
        // Attach cumulative distance to each stop from the stats legs array,
        // so the enrichment can compute the precise arrival time.
        var legs = (tripStats && Array.isArray(tripStats.legs)) ? tripStats.legs : [];
        if (stops && stops.length && legs.length) {
          for (var si = 0; si < stops.length; si++) {
            if (typeof stops[si].index === 'number' && typeof legs[stops[si].index] === 'number') {
              stops[si].alongKm = legs[stops[si].index];
            }
          }
        }
        enrichedStops = ml.enrichStopsWithDayAndTime(stops, {
          state: { startDate: tripData.startDate, durationDays: tripData.durationDays },
          totalKm: totalKm,
          totalSec: tripData.duration || 0
        });
      }
    } catch (_) {}
    try {
      if (host && host.classList && typeof host.classList.remove === 'function') host.classList.remove('map-readonly');
      drawn = ml.renderMiniRouteMap({
        host: host, points: points, stops: enrichedStops, fitPadding: [30, 30], weight: 4,
        interactive: true,
        // Forwarded VERBATIM: the rule's answer is already a line index (-1 for
        // "no split"), and the shared drawing seam decides whether a given index
        // is a usable split. A `> 0` guard here silently restated that rule.
        coveredEndIndex: (typeof coveredEndIndex === 'number') ? coveredEndIndex : -1
      });
    } catch (_) { drawn = false; }
    // A <2-point route has no line to draw — surface the reason, not a blank box.
    if (empty) empty.hidden = !!drawn;
    if (drawn) host.hidden = false;
    // Stop-pin navigation is NOT wired here: it is one document-level listener
    // (`_onStopPinClick`) so a pin on ANY private preview reaches this panel,
    // and so this panel's own map and another surface's map cannot disagree
    // about what a pin press does.
  }

  // ── Stop-pin activation: ONE owner for every private preview ─────
  //
  // A numbered stop chip is drawn by the shared preview seam
  // (`mapLeaflet.renderMiniRouteMap` → `syncMiniRouteStops`), which
  // announces the stop it names as `td-stop-pin-click` on its host. That
  // event is the whole contract, and this panel is its one destination: a
  // pin on this panel's map, on the trip designer's preview card or on any
  // future private preview all land on the SAME row here, and no surface
  // re-implements "where does stop 3 live".
  //
  // The press is a pointer SHORTCUT, not a control: the chip stays an
  // annotation (`role="img"` + the stop's name) exactly as it is on every
  // other preview, and the keyboard path to a check-in is the row list
  // below, which is a real list of real buttons.

  /** Every mounted panel root. The widget gallery can carry a template copy
   *  of this markup, so a single query is not enough to call the panel open. */
  function _mountedPanelRoots() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return [];
    try { return document.querySelectorAll('[data-panel-name="trip-route"]'); } catch (_) { return []; }
  }

  /** The ordinal a pin press names — its own number, else the chain index. */
  function _detailOrdinal(detail) {
    if (!detail) return null;
    if (typeof detail.ordinal === 'number' && isFinite(detail.ordinal)) return detail.ordinal;
    if (typeof detail.index === 'number' && isFinite(detail.index)) return detail.index + 1;
    return null;
  }

  /**
   * Bring one stop's row into view and hand it the focus. Matching is by
   * ORDINAL: the row prints `i + 1` and the pin prints its chain position,
   * and those are the same number by contract (the pin's ordinal is the
   * stop's position in the whole chain, not this loop's position). Returns
   * true when a mounted panel actually carried that row.
   */
  function _revealStopRow(detail) {
    var ordinal = _detailOrdinal(detail);
    if (ordinal == null) return false;
    var roots = _mountedPanelRoots();
    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];
      if (!root || typeof root.querySelectorAll !== 'function') continue;
      var rows;
      try { rows = root.querySelectorAll('.trf-wp'); } catch (_) { continue; }
      for (var i = 0; i < rows.length; i++) {
        var idx = rows[i].querySelector ? rows[i].querySelector('.trf-wp-idx') : null;
        if (!idx || String(idx.textContent).trim() !== String(ordinal)) continue;
        _highlightRow(rows[i]);
        return true;
      }
    }
    return false;
  }

  /** Scroll a row into view, flash it, and put the focus on its action. */
  function _highlightRow(row) {
    try {
      if (typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (_) { /* an unstyleable row still gets the flash below */ }
    try {
      if (row.style) {
        row.style.transition = 'background 200ms ease';
        row.style.background = 'rgba(6,182,212,0.18)';
      }
      setTimeout(function () { try { if (row.style) row.style.background = ''; } catch (_) {} }, 1200);
    } catch (_) {}
    // "...and check-in": a stop that has not been checked in yet offers the
    // action, so the focus lands on it. One already checked in has no button
    // — the row itself takes the focus rather than the press landing nowhere.
    try {
      var btn = row.querySelector ? row.querySelector('.trf-wp-checkin') : null;
      if (btn && typeof btn.focus === 'function') {
        btn.focus({ preventScroll: true });
      } else if (typeof row.focus === 'function') {
        if (typeof row.setAttribute === 'function') row.setAttribute('tabindex', '-1');
        row.focus({ preventScroll: true });
      }
    } catch (_) { /* focus is an enhancement — the row is already in view */ }
  }

  /**
   * The single listener, on `document` so it catches every private preview's
   * pin without those surfaces knowing this panel exists. The sheet is opened
   * ONLY when it is not already showing: re-mounting it to reach a row it
   * already carries would rebuild the Leaflet preview underneath the user.
   */
  function _onStopPinClick(ev) {
    var detail = ev && ev.detail;
    if (!detail || _detailOrdinal(detail) == null) return;
    if (_revealStopRow(detail)) return;
    var opened = false;
    try {
      if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
        opened = window.globalOpenWidgetFullPanel('TripRoute') === true;
      }
    } catch (_) { opened = false; }
    // `mountPanel()` mounts synchronously, so the rows exist the moment this
    // returns — there is nothing to poll for and nothing to clean up.
    if (opened) _revealStopRow(detail);
  }

  function _teardownMap(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var host = slotEl.querySelector('.trf-map-host');
    var ml = (typeof window !== 'undefined') ? window.mapLeaflet : null;
    if (host && ml && typeof ml.destroyMiniRouteMap === 'function') {
      try { ml.destroyMiniRouteMap(host); } catch (_) { /* best-effort */ }
    }
  }

  // ── Mount / unmount ─────────────────────────────────────────────

  function mountTripRouteFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    slotEl.innerHTML = TEMPLATE;

    var live = slotEl.querySelector('#trf-live');
    var empty = slotEl.querySelector('[data-bind="trf-empty"]');
    var data = _readRoute(props);
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    var stopPts = [];
    for (var s = 0; s < wps.length; s++) {
      var sc = _wpCoords(wps[s]);
      if (sc) stopPts.push(sc);
    }
    // The LINE is the calculated route's geometry when there is one; the stop
    // coordinates are only the fallback (and the row list's own source, so a
    // geometry-less route keeps its hops). Same resolver the card uses
    // (RouteUiHelpers.routeLinePoints) — plotting the stops alone drew every
    // routed trip as straight hops between them (user report).
    var RH = _RH();
    var linePts = (RH && typeof RH.routeLinePoints === 'function')
      ? RH.routeLinePoints(data, stopPts) : stopPts;
    if (linePts.length < 2) linePts = stopPts;
    var renderable = stopPts;

    // A route needs two points to be a route; one point is a trip start, which
    // the card already explains — this panel is the full view of a real track.
    // A calculated track without located stops is still a track, so the
    // geometry counts on its own.
    if (!data || ((renderable.length < 2 && linePts.length < 2) && !(data && data._derivedReturnTrip && wps.length >= 2))) {
      if (live) live.style.display = 'none';
      if (empty) empty.style.display = 'block';
      setBind(slotEl, 'trf-badge', '--');
      return;
    }

    var stats = _computeStats(data);
    var state = _checkinState(data);
    var rawName = (data.routeName && String(data.routeName).trim()) ? String(data.routeName).trim() : '';
    var name = rawName ? _humanizeRouteName(rawName) : _t('widget.tripRouteFull.untitled', 'This trip');

    setBind(slotEl, 'trf-route', name);
    setBind(slotEl, 'trf-badge', _modeLabel(data.transportMode) || _t('widget.tripRouteFull.badge', 'Route'));

    // The progress subline is written by renderRows() below (it is the one
    // place that knows the stop states, and it rewrites them after a check-in).
    setBind(slotEl, 'trf-dist', _fmtDist(stats.dist));
    setBind(slotEl, 'trf-asc', _fmtElev(stats.ascent));
    setBind(slotEl, 'trf-desc', _fmtElev(stats.descent));
    // Duration tile: the route's own ETA, else the shared ESTIMATE (~ + "est.")
    // — a manual chain has no routing ETA, and the tile used to read `--` for a
    // route whose length the strip beside it already printed (user report).
    var durCell = { text: _fmtDuration(stats.duration), estimated: false };
    try {
      if (window.RouteUiHelpers && typeof window.RouteUiHelpers.routeDurationDisplay === 'function') {
        var shared = window.RouteUiHelpers.routeDurationDisplay(data, stats);
        if (shared && typeof shared.text === 'string') durCell = shared;
      }
    } catch (_) { /* partial boot — measured value stands */ }
    setBind(slotEl, 'trf-dur', durCell.text);
    // The tile is the PLAN's duration, not what is left of it — labelled as
    // such so it cannot be read as "time remaining" beside the pace row.
    setBind(slotEl, 'trf-dur-lbl', _t('widget.tripRoute.durationPlan', 'Plan duration')
      + (durCell.estimated ? ' ' + _t('widget.tripRoute.estSuffix', 'est.') : ''));
    if (durCell.estimated) {
      var durTile = slotEl.querySelector ? slotEl.querySelector('#trf-dur-tile') : null;
      if (durTile && typeof durTile.setAttribute === 'function') {
        durTile.setAttribute('title', _t('widget.tripRoute.durationEstimated',
          'Estimated from this route\u2019s distance and elevation \u2014 it carries no routing ETA'));
      }
    }

    // Waypoint rows: the card's pills carry only the name. Here each row also
    // carries its cumulative km-along-route (the shared `legs` array, so the
    // numbers match the stat strip above), the check-in state, and — on every
    // stop that is not checked in yet — the check-in action itself, writing
    // through the SAME canonical store the Active Trip route tab uses.
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var wpsEl = slotEl.querySelector('[data-bind="trf-wps"]');
    var subEl = slotEl.querySelector('[data-bind="trf-sub"]');
    var legendEl = slotEl.querySelector('[data-bind="trf-legend"]');
    var sunEl = slotEl.querySelector('[data-bind="trf-sun"]');
    var breakEl = slotEl.querySelector('[data-bind="trf-break"]');
    var paceEl = slotEl.querySelector('[data-bind="trf-pace"]');

    /**
     * Open this trip on the full READ-ONLY map. The drill-in is the host's own
     * (`atOpenCanvasMapReadOnly` in the Active Trip — the same one the canvas
     * map card's tap and ⛶ run), so this panel never mounts a second map rule;
     * the direct inspector mount is the fallback for a host without it.
     */
    function openFullMap() {
      var opened = false;
      try {
        if (typeof window !== 'undefined' && typeof window.atOpenCanvasMapReadOnly === 'function') {
          var canvasEl = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
            ? document.querySelector('#at-canvas') : null;
          opened = !!window.atOpenCanvasMapReadOnly(canvasEl || slotEl, null, data);
        }
      } catch (_) { opened = false; }
      if (!opened && typeof window !== 'undefined' && window.globalRightInspector
          && typeof window.globalRightInspector.mountPanel === 'function' && data) {
        try {
          window.globalRightInspector.mountPanel('map', {
            routeId: data.routeId, routeName: data.routeName || '',
            waypoints: Array.isArray(data.waypoints) ? data.waypoints : [],
            transportMode: data.transportMode || 'walk',
            routeFeature: data.routeFeature || null, readOnly: true
          }, { push: true, fullscreen: true });
          opened = true;
        } catch (_) { opened = false; }
      }
      return opened;
    }
    var subBase = wps.length + ' ' + _t('widget.tripRoute.waypoints', 'Waypoints');

    /**
     * Every id a check-in record for stop i can carry: the store's canonical
     * id, this panel's resolution of it, and the positional fallback old
     * records were written with. Undo matches on all three, so a record is
     * found whatever era it was written in.
     */
    function rowIds(i) {
      var ids = [];
      try {
        if (WC && typeof WC.waypointId === 'function') ids.push(String(WC.waypointId(wps[i], i)));
      } catch (_) { /* fall through to the other ids */ }
      var mine = _wpId(WC, wps[i], i);
      if (mine != null) ids.push(String(mine));
      ids.push('wp-' + i);
      // A loop closes at the store's own Return id: undoing the closing stop
      // must clear THAT record too, or the trip keeps reading as finished.
      if (i === wps.length - 1 && WC && WC.RETURN_WP_ID != null) ids.push(String(WC.RETURN_WP_ID));
      return ids;
    }

    /**
     * Rewrite the rows + the progress subline from the store's CURRENT state.
     * Called at mount and after every check-in, so a stop the user just
     * checked in swaps its button for the state text without a remount — which
     * matters here, because a remount would rebuild the Leaflet preview.
     */
    function renderRows() {
      var now = _checkinState(data) || state;
      var legs = Array.isArray(stats.legs) ? stats.legs : [];
      var resupplyIds = {};
      var draft = null;
      try { draft = _readDraftForRoute(); } catch (_) { draft = null; }
      var _itSched = null;
      try {
        var _TIS = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
        if (_TIS && typeof _TIS.readTripItinerarySchedule === 'function') _itSched = _TIS.readTripItinerarySchedule(draft);
        else if (draft && draft.itinerarySchedule && typeof draft.itinerarySchedule === 'object' && !Array.isArray(draft.itinerarySchedule)) _itSched = draft.itinerarySchedule;
      } catch (_) { _itSched = null; }
      var _schedStop = function (wpId, idx, name) {
        if (!_itSched || !Array.isArray(_itSched.stops)) return null;
        var _sid = (wpId == null) ? '' : String(wpId);
        var _nm = (name == null) ? '' : String(name).trim().toLowerCase();
        for (var _ssi = 0; _ssi < _itSched.stops.length; _ssi++) { var _ss = _itSched.stops[_ssi]; if (!_ss) continue; if (_sid && String(_ss.waypointId || '') === _sid) return _ss; }
        for (var _ssj = 0; _ssj < _itSched.stops.length; _ssj++) { var _ss2 = _itSched.stops[_ssj]; if (!_ss2) continue; if (typeof _ss2.index === 'number' && _ss2.index === idx) return _ss2; }
        if (_nm) { for (var _ssk = 0; _ssk < _itSched.stops.length; _ssk++) { var _ss3 = _itSched.stops[_ssk]; if (!_ss3) continue; if (String(_ss3.name || '').trim().toLowerCase() === _nm) return _ss3; } }
        return null;
      };
      var _schedCamp = function (wpId, name) {
        if (!_itSched || !Array.isArray(_itSched.overnightCamps)) return null;
        var _cid = (wpId == null) ? '' : String(wpId);
        var _cnm = (name == null) ? '' : String(name).trim().toLowerCase();
        for (var _cci = 0; _cci < _itSched.overnightCamps.length; _cci++) { var _cc = _itSched.overnightCamps[_cci]; if (!_cc) continue; if (_cid && String(_cc.waypointId || '') === _cid) return _cc; }
        if (_cnm) { for (var _ccj = 0; _ccj < _itSched.overnightCamps.length; _ccj++) { var _cc2 = _itSched.overnightCamps[_ccj]; if (!_cc2) continue; if (String(_cc2.name || '').trim().toLowerCase() === _cnm) return _cc2; } }
        return null;
      };
      var _fmtSched = function (v) {
        var _sv = (v == null) ? '' : String(v).trim(); if (!_sv) return '';
        try { if (_TIS && typeof _TIS.formatScheduleDateTime === 'function') return _TIS.formatScheduleDateTime(_sv) || ''; } catch (_) {}
        var _d = new Date(_sv);
        if (!isNaN(_d.getTime())) { try { return _d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (_) {} }
        var _m = /^(\d{1,2}):(\d{2})/.exec(_sv);
        return _m ? ((_m[1].length === 1 ? '0' : '') + _m[1] + ':' + _m[2]) : '';
      };
      var startMs = 0;
      var startIso = (data && data.startDate) || (draft && draft.startDate) || '';
      try { if (startIso) { var _sd = new Date(startIso); if (!isNaN(_sd.getTime())) startMs = _sd.getTime(); } } catch (_) { startMs = 0; }
      var totalKm = (typeof stats.dist === 'number' && isFinite(stats.dist) && stats.dist > 0) ? stats.dist : 0;
      var totalSec = (typeof stats.duration === 'number' && isFinite(stats.duration) && stats.duration > 0) ? stats.duration : 0;
      if (!totalSec && totalKm > 0) totalSec = (totalKm / 4.5) * 3600; // rough walking pace fallback for ETA estimate
      try {
        var rKey = _routeKey(data);
        if (WC && typeof WC.resupplyStopIds === 'function' && window.localStorage) {
          var rids = WC.resupplyStopIds(window.localStorage, rKey) || [];
          for (var ri = 0; ri < rids.length; ri++) resupplyIds[String(rids[ri])] = true;
        }
      } catch (_) {}
      var rows = '';
      // A CHECK-IN IS A CHAIN (user request 2026-11-21: "don't allow check in
      // the next check in row if the first one hasn't been checked in"). The
      // rows are the places the walk reached IN ORDER, so only the first
      // un-checked stop can be recorded: a later one would put an arrival ahead
      // of the ground it was reached from, and the pace the log measures is
      // built from those stamps.
      var _allPrevDone = true;
      var _lockHint = _t('widget.tripRoute.checkInLocked', 'Check in the earlier stops first');
      // The LAST stop the walk reached is the only one that can be taken back
      // (user request 2026-11-21: "allow me to undo a checked in. but only
      // respecting the order"). An earlier record has later ground under it, so
      // removing it would leave an arrival with no leg beneath it.
      var _lastDoneIdx = -1;
      for (var _ldi = 0; _ldi < wps.length; _ldi++) {
        var _ldp = _wpId(WC, wps[_ldi], _ldi);
        if (now && now.passed && now.passed[_ldp]) _lastDoneIdx = _ldi;
      }
      // A stop can have the user's own places next to it (user request
      // 2026-11-21: "show if POIS are near by"): the global POI library is
      // read from its one cache (`td_poi_places`, owned by PoiStore) and a POI
      // within 300 m of the stop is named on that stop's row. Read-only — this
      // panel never writes the library, so there is no second owner.
      var _nearbyPoisFor = function (wp) {
        try {
          var lat = Number(wp && wp.lat);
          var lon = Number(wp && (typeof wp.lon === 'number' ? wp.lon : wp.lng));
          if (!isFinite(lat) || !isFinite(lon)) return [];
          var raw = null;
          var TS = (typeof window !== 'undefined') ? window.TripDialedStorage : null;
          if (TS && typeof TS.get === 'function') {
            try { raw = TS.get('td_poi_places', null); } catch (_) { raw = null; }
          }
          if (!raw && typeof window !== 'undefined' && window.localStorage) {
            try {
              raw = window.localStorage.getItem('tripdialed.storage.v1.td_poi_places')
                || window.localStorage.getItem('td_poi_places');
            } catch (_) { raw = null; }
          }
          var rec = raw;
          if (typeof raw === 'string') { try { rec = JSON.parse(raw); } catch (_) { rec = null; } }
          var pois = (rec && Array.isArray(rec.pois)) ? rec.pois : (Array.isArray(rec) ? rec : []);
          var out = [];
          var rad = function (d) { return d * Math.PI / 180; };
          for (var pi = 0; pi < pois.length && out.length < 4; pi++) {
            var p = pois[pi];
            if (!p || typeof p.lat !== 'number' || typeof p.lon !== 'number') continue;
            var dLat = rad(p.lat - lat);
            var dLon = rad(p.lon - lon);
            var h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
              + Math.cos(rad(lat)) * Math.cos(rad(p.lat)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
            var km = 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
            if (km <= 0.3) out.push({ name: String(p.name || '').trim(), km: km });
          }
          return out;
        } catch (_) { return []; }
      };
      var _wpElevOf = function (wp) {
        if (!wp) return null;
        var e = (typeof wp.elev === 'number') ? wp.elev
          : (typeof wp.elevation === 'number' ? wp.elevation : Number(wp.elev != null ? wp.elev : wp.elevation));
        return isFinite(e) ? e : null;
      };
      for (var i = 0; i < wps.length; i++) {
        var pid = _wpId(WC, wps[i], i);
        var doneMark = !!(now && now.passed[pid]);
        var isCurrent = !!(now && now.currentId != null && now.currentId === pid);
        var inTransitToCurrent = false;
        if (isCurrent && i > 0) {
          var prevPid = _wpId(WC, wps[i - 1], i - 1);
          inTransitToCurrent = !!(now && now.passed && (now.passed[prevPid] || now.passed['wp-' + (i - 1)]));
        }
        var cls = 'trf-wp' + (isCurrent ? ' trf-wp--current' : '') + (doneMark && !isCurrent ? ' trf-wp--done' : '');
        var stateTxt = isCurrent
          ? (inTransitToCurrent ? _t('widget.tripRoute.headingTo', 'Heading to') : _t('widget.tripRoute.here', 'You are here'))
          : (doneMark ? '✓ ' + _t('widget.tripRoute.checkedIn', 'Checked in') : '');
        // THREE lines per stop (user request 2026-11-21: "make the rows 3 lines
        // so we can show the elevation if available also we can break this down
        // a bit"): the NAME, the GROUND the stop sits on (distance · elevation),
        // and the TIME it is reached (leg time · schedule). One crowded line hid
        // the elevation and ran past the row.
        var geoParts = [];
        var metaParts = [];
        var extraParts = [];
        if (typeof legs[i] === 'number') geoParts.push(_fmtDist(legs[i]));
        // The stop's OWN elevation, when the route states one: the ground the row
        // stands on, printed even where the previous stop has no figure to
        // measure the leg against.
        var _elevSelf = _wpElevOf(wps[i]);
        if (_elevSelf == null && i > 0 && i === wps.length - 1) {
          var _retWp = wps[i], _startWp0 = wps[0];
          var _sameAsStart = !!(_retWp && _startWp0
            && typeof _retWp.lat === 'number' && typeof _retWp.lon === 'number'
            && typeof _startWp0.lat === 'number' && typeof _startWp0.lon === 'number'
            && Math.abs(_retWp.lat - _startWp0.lat) < 0.0005 && Math.abs(_retWp.lon - _startWp0.lon) < 0.0005);
          var _retName = String((wps[i] && wps[i].name) || '').trim().toLowerCase();
          var _startName0 = String((wps[0] && wps[0].name) || '').trim().toLowerCase();
          if (_sameAsStart || (_retName && _startName0 && _retName === _startName0)) _elevSelf = _wpElevOf(wps[0]);
        }
        if (_elevSelf != null) geoParts.push(Math.round(_elevSelf).toLocaleString() + ' m');
        // › BETWEEN stops (user request 2026-11-21): each row states what the LEG
        // it closes cost — the climb/descent from the previous stop and that
        // leg's estimated time — beside the running distance every row already
        // carries. Only real figures; a stop without elevation or with no route
        // length simply omits the part it cannot state.
        if (i > 0) {
          var _legAsc = (stats && Array.isArray(stats.legAscent) && typeof stats.legAscent[i] === 'number') ? stats.legAscent[i] : null;
          var _legDesc = (stats && Array.isArray(stats.legDescent) && typeof stats.legDescent[i] === 'number') ? stats.legDescent[i] : null;
          if ((_legAsc != null && _legAsc > 0) || (_legDesc != null && _legDesc > 0)) {
            if (_legAsc > 0) geoParts.push('↑ ' + Math.round(_legAsc).toLocaleString() + ' m');
            if (_legDesc > 0) geoParts.push('↓ ' + Math.round(_legDesc).toLocaleString() + ' m');
          } else {
            var _legPrevElev = _wpElevOf(wps[i - 1]);
            var _legElev = _wpElevOf(wps[i]);
            if (_legPrevElev != null && _legElev != null) {
              var _legDelta = Math.round(_legElev - _legPrevElev);
              if (_legDelta !== 0) geoParts.push((_legDelta > 0 ? '↑ ' : '↓ ') + Math.abs(_legDelta).toLocaleString() + ' m');
            }
          }
          // The leg's share of the route's time. A route with a stored length
          // but no routing ETA still prices it at the same walking pace the
          // panel's duration tile falls back to, so a leg is never blank while
          // its distance is printed. Both totals fall back to what the legs
          // already measured — never to zero.
          var _legTotalKm = totalKm > 0 ? totalKm
            : ((legs.length && typeof legs[legs.length - 1] === 'number') ? legs[legs.length - 1] : 0);
          var _legTotalSec = totalSec > 0 ? totalSec
            : (_legTotalKm > 0 ? (_legTotalKm / 4.5) * 3600 : 0);
          if (typeof legs[i] === 'number' && typeof legs[i - 1] === 'number'
              && _legTotalKm > 0 && _legTotalSec > 0) {
            var _legKm = Math.max(0, legs[i] - legs[i - 1]);
            var _legSec = Math.round((_legKm / _legTotalKm) * _legTotalSec);
            if (_legSec > 0) metaParts.push('~' + _fmtDuration(_legSec));
          }
        }
        // Timed stop context: explicit itinerary schedule (when present) first,
        // else best-effort derived start/ETA from start time + route distance/duration.
        var _schedWp = null;
        try { _schedWp = _schedStop(pid, i, wps[i] && wps[i].name); } catch (_) { _schedWp = null; }
        var _sDep = _schedWp ? _fmtSched(_schedWp.plannedDepartureAt) : '';
        var _sArr = _schedWp ? _fmtSched(_schedWp.plannedArrivalAt) : '';
        if (i === 0) {
          if (_sDep) metaParts.push(_t('widget.activeTrip.route.plannedStartShort', 'Start') + ': ' + _sDep);
          else if (startMs > 0) {
            try { metaParts.push(_t('widget.activeTrip.route.plannedStartShort', 'Start') + ': ' + new Date(startMs).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })); } catch (_) {}
          }
        } else if (i === wps.length - 1) {
          if (_sArr || _sDep) metaParts.push(_t('widget.activeTrip.route.plannedReturnShort', 'Return') + ': ' + (_sArr || _sDep));
          else if (startMs > 0 && typeof legs[i] === 'number' && totalKm > 0 && totalSec > 0) {
            try {
              var _fracLast = Math.max(0, Math.min(1, legs[i] / totalKm));
              metaParts.push(_t('widget.activeTrip.route.plannedReturnShort', 'Return') + ' ~ ' + new Date(startMs + _fracLast * totalSec * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
            } catch (_) {}
          }
        } else {
          if (_sDep) metaParts.push((_t('widget.activeTrip.route.departure', 'Departure') || 'Departure') + ': ' + _sDep);
          if (_sArr) metaParts.push((_t('widget.activeTrip.route.arrival', 'Arrival') || 'Arrival') + ': ' + _sArr);
          if (!_sDep && !_sArr && startMs > 0 && typeof legs[i] === 'number' && totalKm > 0 && totalSec > 0) {
            try {
              var frac = Math.max(0, Math.min(1, legs[i] / totalKm));
              metaParts.push('ETA ~ ' + new Date(startMs + frac * totalSec * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
            } catch (_) {}
          }
        }
        if (resupplyIds[String(pid)] || resupplyIds['wp-' + i]) extraParts.push('🛒 ' + _t('widget.activeTrip.route.resupply', 'Resupply'));
        var _isCamp = (wps[i] && (wps[i].type === 'camp' || wps[i].kind === 'camp' || wps[i].isCamp === true || wps[i].camp === true));
        var _sCamp = null;
        try { _sCamp = _schedCamp(pid, wps[i] && wps[i].name); } catch (_) { _sCamp = null; }
        if (_isCamp || _sCamp) {
          var _campLbl = '⛺ ' + _t('widget.activeTrip.route.camp', 'Camp');
          if (_sCamp && (_sCamp.plannedArriveBy || _sCamp.plannedDepartAt)) {
            var _ct = [];
            if (_sCamp.plannedArriveBy) _ct.push((_t('widget.activeTrip.route.pitchBy', 'Pitch by') || 'Pitch by') + ' ' + _fmtSched(_sCamp.plannedArriveBy));
            if (_sCamp.plannedDepartAt) _ct.push((_t('widget.activeTrip.route.departure', 'Departure') || 'Departure') + ' ' + _fmtSched(_sCamp.plannedDepartAt));
            if (_ct.length) _campLbl += ' · ' + _ct.join(' · ');
          }
          extraParts.push(_campLbl);
        }
        // What the walk is ABOUT to cost (user audit 2026-11-21): the stop the
        // user is heading to states the leg it is about to close, so on trail
        // the answer does not require subtracting the next row's numbers.
        if (!doneMark && i < wps.length - 1) {
          var _nextParts = [];
          if (typeof legs[i + 1] === 'number' && typeof legs[i] === 'number' && legs[i + 1] > legs[i]) {
            _nextParts.push(_fmtDist(legs[i + 1] - legs[i]));
          }
          var _nextAsc = (stats && Array.isArray(stats.legAscent)
            && typeof stats.legAscent[i + 1] === 'number') ? stats.legAscent[i + 1] : null;
          if (_nextAsc != null && _nextAsc > 0) _nextParts.push('↑ ' + Math.round(_nextAsc).toLocaleString() + ' m');
          if (_nextParts.length) {
            extraParts.push(_t('widget.tripRoute.nextLeg', 'Next leg') + ': ' + _nextParts.join(' · '));
          }
        }
        // Nearby places are a FACT, not a figure to estimate: named when the
        // library holds one within walking distance of this stop, silent
        // otherwise (no "0 POIs" noise on every row).
        var _poisNear = _nearbyPoisFor(wps[i]);
        if (_poisNear.length) {
          var _poiNames = [];
          for (var _pni = 0; _pni < _poisNear.length && _poiNames.length < 3; _pni++) {
            if (_poisNear[_pni].name) _poiNames.push(_poisNear[_pni].name);
          }
          var _poiLbl = (_poisNear.length === 1
            ? _t('widget.tripRoute.poiNearbyOne', '1 POI nearby')
            : _t('widget.tripRoute.poiNearby', '{n} POIs nearby').replace('{n}', String(_poisNear.length)));
          extraParts.push(_poiNames.length ? (_poiLbl + ': ' + _poiNames.join(', ')) : _poiLbl);
        }
        var geoLine = metaLineHtml(geoParts);
        var timeLine = metaLineHtml(metaParts.concat(extraParts));
        if (!geoLine && !timeLine) geoLine = _wpCoords(wps[i]) ? '' : _esc(_t('widget.tripRouteFull.noCoords', 'No coordinates'));
        var wpName = (wps[i] && wps[i].name) || _t('widget.tripRoute.stop', 'Stop');
        // A LOOP CLOSES WHERE IT OPENED (user report 2026-11-21: "it shows
        // starts twice ... it should say Return to start"). The closing stop IS
        // the origin again, so printing its name read as a duplicate start. The
        // row states its ROLE instead — the same place, named for what the stop
        // does there. Only an IDENTICAL name is relabelled: a return named after
        // its own place ("Home car park") already says where it goes.
        var _wpIsReturnToOrigin = false;
        if (i > 0 && i === wps.length - 1) {
          var _originName = String((wps[0] && wps[0].name) || '').trim().toLowerCase();
          _wpIsReturnToOrigin = !!(_originName
            && String(wpName).trim().toLowerCase() === _originName);
        }
        var wpLabel = _wpIsReturnToOrigin
          ? _t('widget.tripRoute.returnToStart', 'Return to start')
          : wpName;
        // ONE label for the same press on every row (user audit 2026-11-21):
        // the rows said "Check in", "Check In Destination" and "Check In at
        // Start" for one action. The row already names its stop in the
        // accessible name, so the visible word does not have to.
        var rowCheckInText = _t('widget.tripRoute.checkIn', 'Check in');
        // Word-order-safe accessible name: the visible label first, then the
        // stop it belongs to (WCAG 2.5.3: the visible text starts the name).
        var checkInAria = rowCheckInText + ' · ' + wpLabel;
        rows += '<div class="' + cls + '" role="listitem">'
          + '<span class="trf-wp-idx" aria-hidden="true">' + (i + 1) + '</span>'
          + '<div class="trf-wp-body">'
            + '<div class="trf-wp-name">' + _esc(wpLabel) + '</div>'
            + (geoLine ? '<div class="trf-wp-meta trf-wp-meta--geo">' + geoLine + '</div>' : '')
            + (timeLine ? '<div class="trf-wp-meta trf-wp-meta--time">' + timeLine + '</div>' : '')
          + '</div>'
          + (stateTxt ? '<span class="trf-wp-state">' + _esc(stateTxt) + '</span>' : '')
          + (doneMark && _lastDoneIdx === i
            ? '<button type="button" class="trf-wp-undo" data-trf-wp-undo="' + i + '"'
              + ' aria-label="' + _esc(_t('widget.tripRoute.undoCheckInAria', 'Undo the last check-in · {name}')
                .replace('{name}', wpLabel)) + '"'
              + ' title="' + _esc(_t('widget.tripRoute.undoCheckInHint', 'Undo the last check-in — earlier stops stay recorded')) + '">'
              + _esc(_t('widget.tripRoute.undoCheckIn', 'Undo')) + '</button>'
            : '')
          + (doneMark ? '' : '<button type="button" class="trf-wp-checkin'
              + (_allPrevDone ? '' : ' trf-wp-checkin--locked') + '" data-trf-wp-idx="' + i
              + '"' + (_allPrevDone ? '' : ' disabled aria-disabled="true" title="' + _esc(_lockHint) + '"')
              + ' aria-label="' + _esc(checkInAria + (_allPrevDone ? '' : ' — ' + _lockHint)) + '">'
              + _esc(rowCheckInText) + '</button>')
        + '</div>';
        if (!doneMark) _allPrevDone = false;
      }
      if (wpsEl) wpsEl.innerHTML = rows;
      if (subEl) {
        var parts = [subBase];
        if (now) parts.push(now.done + '/' + now.total + ' ' + _t('widget.tripRoute.checkedIn', 'Checked in'));
        subEl.textContent = parts.join(' · ');
      }
      renderLegend(now);
      renderRemain(now, _lastDoneIdx);
      renderSun(now, _lastDoneIdx);
      renderBreak();
      renderPace(now, _lastDoneIdx);
    }

    function renderSun(now, lastDone) {
      if (!sunEl) return;
      var active = false;
      try { active = (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') ? window.atDeriveTripState() === 'active' : false; } catch (_) { active = false; }
      if (!active) { sunEl.innerHTML = ''; sunEl.hidden = true; return; }
      var html = '';
      try {
        var TDC = (typeof window !== 'undefined') ? window.TripDialerCompanionCard : null;
        if (TDC && typeof TDC.renderTrailSunWarningHtml === 'function') {
          var draft = null;
          try { draft = _readDraftForRoute(); } catch (_) { draft = null; }
          var wData = null;
          try { wData = (typeof window !== 'undefined' && window._weatherData) ? window._weatherData : null; } catch (_) { wData = null; }
          html = TDC.renderTrailSunWarningHtml({ draft: draft || {}, env: { weatherData: wData } }) || '';
        }
      } catch (_) { html = ''; }
      sunEl.innerHTML = html;
      sunEl.hidden = !html;
    }

    function _totalBreakMs(routeKey, nowMs) {
      var total = 0;
      try {
        if (!WC || !window.localStorage || typeof WC.loadBreaks !== 'function') return 0;
        var breaks = WC.loadBreaks(window.localStorage, routeKey) || [];
        for (var i = 0; i < breaks.length; i++) {
          var b = breaks[i];
          if (!b || typeof b.startedAt !== 'number') continue;
          var endAt = (typeof b.endedAt === 'number' && isFinite(b.endedAt)) ? b.endedAt : nowMs;
          if (endAt > b.startedAt) total += (endAt - b.startedAt);
        }
      } catch (_) { total = 0; }
      return Math.max(0, total);
    }

    function renderBreak() {
      if (!breakEl) return;
      var active = false;
      try { active = (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') ? window.atDeriveTripState() === 'active' : false; } catch (_) { active = false; }
      if (!active || !WC || typeof WC.activeTripBreak !== 'function') {
        breakEl.className = 'trf-break';
        breakEl.innerHTML = '';
        return;
      }
      var draft = null; try { draft = _readDraftForRoute(); } catch (_) { draft = null; }
      var brk = null;
      try { brk = WC.activeTripBreak(window.localStorage, draft); } catch (_) { brk = null; }
      if (!brk) {
        breakEl.className = 'trf-break';
        breakEl.innerHTML = '';
        return;
      }
      var mins = Math.max(0, Number(brk.mins) || 0);
      var durTxt = mins < 60 ? (mins + ' min') : (Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm');
      var sinceTxt = _t('widget.tripRoute.breakSince', 'On break since {time}').replace('{time}', String(brk.clock || ''));
      breakEl.className = 'trf-break is-on';
      breakEl.innerHTML = '<span class="trf-break-ico" aria-hidden="true">'
        + '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 8h12v4.5a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 4 12.5V8Z"></path><path d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16"></path><path d="M7 3v2"></path><path d="M10.5 3v2"></path><path d="M14 3v2"></path></svg>'
        + '</span><span>' + _esc(sinceTxt) + '</span><span class="trf-break-time">' + _esc(durTxt) + '</span>';
    }

    /**
     * The trip's own clock: how much is behind the walk, how long it took to
     * get there (breaks excluded), and the pace that implies. ONE derivation,
     * read by the remaining line AND the pace row, so the two cannot state
     * different finish times for the same walk.
     */
    function tripProgress(lastDone) {
      var legsP = Array.isArray(stats.legs) ? stats.legs : [];
      var totalKmP = (typeof stats.dist === 'number' && stats.dist > 0) ? stats.dist
        : ((legsP.length && typeof legsP[legsP.length - 1] === 'number') ? legsP[legsP.length - 1] : 0);
      var startMsP = 0;
      try {
        var draftP = null; try { draftP = _readDraftForRoute(); } catch (_) { draftP = null; }
        var startIso = (data && data.startDate) || (draftP && draftP.startDate) || '';
        if (startIso) { var sd = new Date(startIso); if (!isNaN(sd.getTime())) startMsP = sd.getTime(); }
        if (!startMsP) {
          var dep = window.localStorage.getItem('mission_deployed_at');
          if (dep) { var dm = Date.parse(dep); if (!isNaN(dm)) startMsP = dm; }
        }
      } catch (_) { startMsP = 0; }
      var nowMsP = Date.now();
      var fromIdxP = (lastDone >= 0) ? lastDone : 0;
      var doneKmP = (fromIdxP > 0 && typeof legsP[fromIdxP] === 'number') ? legsP[fromIdxP] : 0;
      var elapsedP = (startMsP > 0 && nowMsP > startMsP) ? ((nowMsP - startMsP) / 3600000) : 0;
      var breakMsP = 0;
      try { breakMsP = _totalBreakMs(_routeKey(data), nowMsP); } catch (_) { breakMsP = 0; }
      var movingP = Math.max(0, elapsedP - (breakMsP / 3600000));
      return {
        startMs: startMsP,
        nowMs: nowMsP,
        doneKm: doneKmP,
        kmLeft: Math.max(0, totalKmP - doneKmP),
        movingHours: movingP,
        curKph: (doneKmP > 0 && movingP > 0.05) ? (doneKmP / movingP) : 0
      };
    }

    function _fmtPace(kph) {
      if (!(typeof kph === 'number') || !isFinite(kph) || kph <= 0) return '';
      var v = Math.round(kph * 10) / 10;
      return (v % 1 === 0 ? String(v.toFixed(0)) : String(v.toFixed(1))) + ' km/h';
    }

    function renderPace(now, lastDone) {
      if (!paceEl) return;
      var active = false;
      try { active = (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') ? window.atDeriveTripState() === 'active' : false; } catch (_) { active = false; }
      if (!active) { paceEl.innerHTML = ''; paceEl.hidden = true; return; }
      try {
        var draft = null; try { draft = _readDraftForRoute(); } catch (_) { draft = null; }
        var legsR = Array.isArray(stats.legs) ? stats.legs : [];
        var totalKmR = (typeof stats.dist === 'number' && stats.dist > 0) ? stats.dist
          : ((typeof legsR[legsR.length - 1] === 'number') ? legsR[legsR.length - 1] : 0);
        var totalSecR = (typeof stats.duration === 'number' && stats.duration > 0) ? stats.duration : 0;
        if (!totalSecR && totalKmR > 0) totalSecR = (totalKmR / 4.5) * 3600;
        if (!(totalKmR > 0)) { paceEl.innerHTML = ''; paceEl.hidden = true; return; }

        var baseKph = 0;
        try {
          var UH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
          if (UH && typeof UH.baseKphForActivity === 'function') baseKph = Number(UH.baseKphForActivity(draft && draft.activity, 0)) || 0;
        } catch (_) { baseKph = 0; }
        var planKph = (totalSecR > 0) ? (totalKmR / (totalSecR / 3600)) : 0;
        var refKph = planKph > 0 ? planKph : baseKph;
        if (!(refKph > 0)) { paceEl.innerHTML = ''; paceEl.hidden = true; return; }
        var rangeLow = Math.max(0.5, Math.round((refKph * 0.85) * 10) / 10);
        var rangeHigh = Math.max(rangeLow, Math.round((refKph * 1.15) * 10) / 10);
        var rangeTxt = _fmtPace(rangeLow) + '–' + _fmtPace(rangeHigh).replace(' km/h', '') + ' km/h';

        var tp = tripProgress(lastDone);
        var startMs = tp.startMs;
        var nowMs = tp.nowMs;
        var curKph = tp.curKph;
        var remainingKm = tp.kmLeft;
        var plannedEndMs = startMs > 0 ? (startMs + totalSecR * 1000) : 0;
        var remainingPlanHours = plannedEndMs > 0 ? ((plannedEndMs - nowMs) / 3600000) : 0;
        var planPast = plannedEndMs > 0 && remainingPlanHours <= 0;
        var neededKph = (!planPast && remainingKm > 0 && remainingPlanHours > 0.01) ? (remainingKm / remainingPlanHours) : 0;
        var neededUnrealistic = neededKph > Math.max(rangeHigh * 2.5, 12);

        var status = '';
        var statusCls = 'trf-pace-status';
        if (planPast || neededUnrealistic) {
          status = _t('widget.tripRoute.paceBehind', 'Behind');
          statusCls += ' trf-pace-status--behind';
        } else if (curKph > 0) {
          if (curKph < rangeLow * 0.9) { status = _t('widget.tripRoute.paceBehind', 'Behind'); statusCls += ' trf-pace-status--behind'; }
          else if (curKph > rangeHigh * 1.1) { status = _t('widget.tripRoute.paceAhead', 'Ahead'); statusCls += ' trf-pace-status--ok'; }
          else { status = _t('widget.tripRoute.paceOnPace', 'On pace'); statusCls += ' trf-pace-status--ok'; }
        } else if (neededKph > 0) {
          if (neededKph > rangeHigh * 1.1) { status = _t('widget.tripRoute.paceBehind', 'Behind'); statusCls += ' trf-pace-status--behind'; }
          else if (neededKph < rangeLow * 0.9) { status = _t('widget.tripRoute.paceAhead', 'Ahead'); statusCls += ' trf-pace-status--ok'; }
          else { status = _t('widget.tripRoute.paceOnPace', 'On pace'); statusCls += ' trf-pace-status--ok'; }
        }

        // When the plan is dead, the plan range is noise: the status chip, the
        // ETA and the lateness already say it three different ways. One alarm.
        var planDead = planPast || neededUnrealistic;
        var parts = [];
        parts.push('<span class="trf-pace-main"><span class="trf-pace-lbl">' + _esc(_t('widget.tripRoute.paceLabel', 'Pace')) + '</span>');
        if (curKph > 0) parts.push('<span class="trf-pace-val">' + _esc(_t('widget.tripRoute.paceCurrent', 'Now {pace}').replace('{pace}', _fmtPace(curKph))) + '</span>');
        parts.push('</span>');
        if (status) parts.push('<span class="' + statusCls + '">' + _esc(status) + '</span>');
        parts.push('<span class="trf-pace-sub">');
        if (!planDead) {
          parts.push('<span class="trf-pace-range">' + _esc(_t('widget.tripRoute.pacePlanned', 'Plan {range}').replace('{range}', rangeTxt)) + '</span>');
        }
        if (remainingKm > 0.05) {
          if (planDead) {
            var _unreach = '';
            if (curKph > 0) {
              var _etaMs = nowMs + (remainingKm / curKph) * 3600000;
              try {
                // A clock time alone is ambiguous on a multi-day trip (04:53 —
                // today? tomorrow?), so the ETA carries its day.
                var _etaTxt = new Date(_etaMs).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                if (_etaTxt) _unreach = _t('widget.tripRoute.paceEtaNow', 'ETA ~{time}').replace('{time}', _etaTxt);
              } catch (_) {}
              if (plannedEndMs > 0 && _etaMs > plannedEndMs) {
                var _lateSec = Math.round((_etaMs - plannedEndMs) / 1000);
                if (_lateSec > 60) {
                  var _lateTxt = _t('widget.tripRoute.paceLate', '~{time} late').replace('{time}', _fmtDuration(_lateSec));
                  _unreach = _unreach ? (_unreach + ' · ' + _lateTxt) : _lateTxt;
                }
              }
            }
            // No observed pace to project from: the honest statement is the
            // one fact left, that the planned arrival has passed.
            if (!_unreach) _unreach = _t('widget.tripRoute.pacePlanUnreachable', 'Planned arrival no longer reachable');
            parts.push('<span class="trf-pace-range">' + _esc(_unreach) + '</span>');
          } else if (neededKph > 0) {
            parts.push('<span class="trf-pace-range">' + _esc(_t('widget.tripRoute.paceNeeded', 'Need {pace} to stay on plan').replace('{pace}', _fmtPace(neededKph))) + '</span>');
          }
        }
        parts.push('</span>');
        paceEl.innerHTML = parts.join('');
        paceEl.hidden = false;
      } catch (_) { paceEl.innerHTML = ''; paceEl.hidden = true; }
    }

    /**
     * What is left to walk: the route's own totals minus the checkpoint the
     * walk last reached. Distance, time and stops are stated together, because
     * on trail "how far to go" is one question, not three numbers to derive.
     */
    function renderRemain(now, lastDone) {
      var el = slotEl.querySelector('[data-bind="trf-remain"]');
      if (!el) return;
      var legsR = Array.isArray(stats.legs) ? stats.legs : [];
      var totalKmR = (typeof stats.dist === 'number' && stats.dist > 0) ? stats.dist
        : ((typeof legsR[legsR.length - 1] === 'number') ? legsR[legsR.length - 1] : 0);
      var totalSecR = (typeof stats.duration === 'number' && stats.duration > 0) ? stats.duration
        : (totalKmR > 0 ? (totalKmR / 4.5) * 3600 : 0);      var doneCount = (now && typeof now.done === 'number') ? now.done : 0;

      var fromIdx = (lastDone >= 0) ? lastDone : 0;
      var fromKm = (typeof legsR[fromIdx] === 'number') ? legsR[fromIdx] : 0;
      var kmLeft = Math.max(0, totalKmR - fromKm);
      // The time at the pace that is ACTUALLY being walked when there is one,
      // and only at plan pace before the first check-in. Plan-proportional time
      // next to the pace row's observed ETA stated two different finish times
      // on one panel ("~3h 12m left" beside "~13h 57m late").
      var tpR = tripProgress(lastDone);
      var secLeft = tpR.curKph > 0
        ? Math.round((kmLeft / tpR.curKph) * 3600)
        : (totalKmR > 0 ? Math.round((kmLeft / totalKmR) * totalSecR) : 0);
      var stopsLeft = Math.max(0, ((now && typeof now.total === 'number') ? now.total : wps.length) - doneCount);
      var txt;
      if (stopsLeft <= 0) {
        txt = _t('widget.tripRoute.remainDone', 'Trip complete — every stop checked in');
      } else if (stopsLeft === 1) {
        txt = _t('widget.tripRoute.remainOne', '{km} · ~{time} left · 1 stop to go')
          .replace('{km}', _fmtDist(kmLeft)).replace('{time}', _fmtDuration(secLeft));
      } else {
        txt = _t('widget.tripRoute.remain', '{km} · ~{time} left · {n} stops to go')
          .replace('{km}', _fmtDist(kmLeft)).replace('{time}', _fmtDuration(secLeft))
          .replace('{n}', String(stopsLeft));
      }
      // A live region that is rewritten with the same string on every ticker
      // render re-announces it, so only a CHANGED answer is written.
      if (el.textContent !== txt) el.textContent = txt;
      var nextCls = 'trf-remain' + (stopsLeft <= 0 ? ' trf-remain--done' : '');
      if (el.className !== nextCls) el.className = nextCls;
    }

    /** A row's label (the loop's closing stop states its ROLE, not a repeat). */
    function rowName(i) {
      var nm = (wps[i] && wps[i].name) || _t('widget.tripRoute.stop', 'Stop');
      if (i > 0 && i === wps.length - 1) {
        var origin = String((wps[0] && wps[0].name) || '').trim().toLowerCase();
        if (origin && String(nm).trim().toLowerCase() === origin) {
          return _t('widget.tripRoute.returnToStart', 'Return to start');
        }
      }
      return nm;
    }

    /**
     * The map key: which colour is walked, which is ahead, and the next stop.
     * Named from the SAME store the rows read, so a check-in moves it at once.
     */
    function renderLegend(now) {
      if (!legendEl) return;
      var nextIdx = -1;
      for (var i = 0; i < wps.length; i++) {
        if (!(now && now.passed && now.passed[_wpId(WC, wps[i], i)])) { nextIdx = i; break; }
      }
      var youKey = _t('widget.tripRoute.legendYou', 'You');
      var hasPos = !!(slotEl && slotEl.querySelector && slotEl.querySelector('.td-leaflet-pos-icon'));
      var doneKey = _t('widget.tripRoute.legendDone', 'Checked in');
      var aheadKey = _t('widget.tripRoute.legendAhead', 'Ahead');
      // A completed chain has nothing ahead, so its key states only the walked
      // track and the finished line — an "Ahead" swatch with no ahead is noise.
      var nextTxt = nextIdx >= 0
        ? _t('widget.tripRoute.legendNext', 'Next: {name}').replace('{name}', rowName(nextIdx))
        : _t('widget.tripRoute.legendAllDone', 'All stops checked in');

      var legsL = Array.isArray(stats.legs) ? stats.legs : [];
      var totalKmL = (typeof stats.dist === 'number' && stats.dist > 0) ? stats.dist
        : ((legsL.length && typeof legsL[legsL.length - 1] === 'number') ? legsL[legsL.length - 1] : 0);
      var barHtml = '';
      if (wps.length > 1) {
        var lastDoneIdxL = -1;
        for (var di = 0; di < wps.length; di++) { if (now && now.passed && now.passed[_wpId(WC, wps[di], di)]) lastDoneIdxL = di; }
        var pctAt = function (idx) {
          if (totalKmL > 0 && typeof legsL[idx] === 'number') return Math.max(0, Math.min(100, (legsL[idx] / totalKmL) * 100));
          return (idx / Math.max(1, wps.length - 1)) * 100;
        };
        var fillPct = lastDoneIdxL >= 0 ? pctAt(lastDoneIdxL) : 0;
        var onBreakL = false;
        try { onBreakL = !!(WC && typeof WC.activeTripBreak === 'function' && WC.activeTripBreak(window.localStorage, _readDraftForRoute())); } catch (_) { onBreakL = false; }
        var marks = '';
        for (var mi = 0; mi < wps.length; mi++) {
          var p = pctAt(mi);
          var doneM = !!(now && now.passed && now.passed[_wpId(WC, wps[mi], mi)]);
          var clsM = 'trf-legend-bar-mark' + (doneM ? ' is-done' : '') + (!doneM && mi === nextIdx ? ' is-next' : '');
          marks += '<span class="' + clsM + '" style="left:' + p.toFixed(2) + '%"></span>';
        }
        barHtml = '<div class="trf-legend-bar' + (onBreakL ? ' is-break' : '') + '" aria-hidden="true"><span class="trf-legend-bar-fill" style="width:' + fillPct.toFixed(2) + '%"></span>' + marks + '</div>';
      }

      // A swatch for a colour that is not on the map is a lie: before the first
      // check-in nothing is green, so the key does not claim a walked track.
      var anyDone = false;
      for (var adi = 0; adi < wps.length; adi++) {
        if (now && now.passed && now.passed[_wpId(WC, wps[adi], adi)]) { anyDone = true; break; }
      }
      legendEl.innerHTML = barHtml
        + (hasPos
          ? '<span class="trf-legend-key"><span class="trf-legend-dot" aria-hidden="true"></span>' + _esc(youKey) + '</span>'
          : '')
        + (anyDone
          ? '<span class="trf-legend-key"><span class="trf-legend-dash" aria-hidden="true"></span>' + _esc(doneKey) + '</span>'
          : '')
        + (nextIdx >= 0
          ? '<span class="trf-legend-key">'
            + '<span class="trf-legend-dash trf-legend-dash--ahead" aria-hidden="true"></span>' + _esc(aheadKey) + '</span>'
          : '')
        + '<span class="trf-legend-next" data-bind="trf-legend-next">' + _esc(nextTxt) + '</span>';
      if (typeof legendEl.removeAttribute === 'function') legendEl.removeAttribute('aria-label');
    }

    /**
     * Record a check-in for one stop through the canonical store
     * (`WaypointCheckins`), with the stop's own coordinates so the pace engine
     * can use the record. The store announces the write, so every other reader
     * surface re-reads instead of waiting for a remount. Returns false when the
     * write could not happen (no store, storage blocked).
     */
    function checkIn(wpIdx) {
      var wp = wps[wpIdx];
      if (!wp || !WC || typeof WC.checkIn !== 'function') return false;
      // The renderer disables a row whose predecessor is un-checked; this is
      // the seam that ENFORCES it, because a disabled button is presentation
      // and a programmatic caller would otherwise reorder the trip.
      if (wpIdx > 0 && typeof WC.loadCheckins === 'function') {
        var _doneIds = {};
        try {
          var _saved = WC.loadCheckins(window.localStorage, _routeKey(data)) || [];
          for (var _si = 0; _si < _saved.length; _si++) {
            if (_saved[_si] && _saved[_si].wpId != null) _doneIds[String(_saved[_si].wpId)] = true;
          }
        } catch (_) { return false; }
        for (var _pi = 0; _pi < wpIdx; _pi++) {
          if (!_doneIds[_wpId(WC, wps[_pi], _pi)]) return false;
        }
      }
      // ONE writer (`WaypointCheckins.checkIn`): the canonical id, the stop's
      // coordinates and the announcement are the store's rules, so this row and
      // every other check-in surface record the same shape (user request
      // 2026-11-20).
      var res = null;
      try {
        res = WC.checkIn(window.localStorage, null, {
          waypoints: wps,
          index: wpIdx,
          routeKey: _routeKey(data)
        });
      } catch (_) { return false; }
      if (!res || !res.ok) return false;
      try {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('✅ ' + _t('widget.tripRoute.checkedIn', 'Checked in')
            + ': ' + ((wp && wp.name) || _t('widget.tripRoute.stop', 'Stop')), 'success');
        }
      } catch (_) { /* toast is best-effort */ }
      renderRows();
      // The map's walked half is the check-ins' own answer, so a new record must
      // repaint the split — not wait for the next mount.
      refreshMapTrack();
      return true;
    }
    /**
     * Take back the LAST check-in — and only that one. The store keeps the
     * records; this seam enforces the order rule the renderer states: a record
     * with a later stop above it is refused here too, because a disabled
     * button is presentation and a programmatic caller would otherwise punch a
     * hole in the chain the pace log is built from.
     * Returns true when a record was removed.
     */
    function undoCheckIn(wpIdx) {
      if (!WC || typeof WC.loadCheckins !== 'function' || typeof WC.removeCheckin !== 'function'
          || typeof WC.saveCheckins !== 'function') return false;
      if (typeof window === 'undefined' || !window.localStorage) return false;
      if (!(wpIdx >= 0 && wpIdx < wps.length)) return false;
      var key = _routeKey(data);
      var saved = [];
      try { saved = WC.loadCheckins(window.localStorage, key) || []; } catch (_) { return false; }
      var present = {};
      for (var si = 0; si < saved.length; si++) {
        if (saved[si] && saved[si].wpId != null) present[String(saved[si].wpId)] = true;
      }
      var mine = rowIds(wpIdx);
      var hasMine = false;
      for (var mi = 0; mi < mine.length; mi++) if (present[mine[mi]]) hasMine = true;
      if (!hasMine) return false;
      for (var li = wpIdx + 1; li < wps.length; li++) {
        var later = rowIds(li);
        for (var lj = 0; lj < later.length; lj++) if (present[later[lj]]) return false;
      }
      var next = saved;
      for (var ri = 0; ri < mine.length; ri++) {
        next = WC.removeCheckin(next, { wpId: mine[ri], routeKey: key });
      }
      if (next.length === saved.length) return false;
      try { WC.saveCheckins(next, window.localStorage); } catch (_) { return false; }
      try {
        if (typeof window.globalShowToast === 'function') {
          var wpName = (wps[wpIdx] && wps[wpIdx].name) || _t('widget.tripRoute.stop', 'Stop');
          window.globalShowToast(_t('widget.tripRoute.undoDone', 'Check-in undone') + ': ' + wpName, 'info');
        }
      } catch (_) { /* toast is best-effort */ }
      renderRows();
      refreshMapTrack();
      return true;
    }
    // The row handler, exposed on the slot so a host (or this panel's tests)
    // can drive the same write the buttons drive — one code path either way.
    slotEl._trfCheckIn = checkIn;
    slotEl._trfUndoCheckIn = undoCheckIn;
    slotEl._trfRenderRows = renderRows;
    slotEl._trfOpenFullMap = openFullMap;

    renderRows();
    var _clrInt = (typeof clearInterval === 'function') ? clearInterval : ((typeof window !== 'undefined' && typeof window.clearInterval === 'function') ? window.clearInterval.bind(window) : null);
    if (slotEl._trfBreakTick && _clrInt) { try { _clrInt(slotEl._trfBreakTick); } catch (_) {} }
    var _setInt = (typeof setInterval === 'function') ? setInterval : ((typeof window !== 'undefined' && typeof window.setInterval === 'function') ? window.setInterval.bind(window) : null);
    if (_setInt) slotEl._trfBreakTick = _setInt(function () {
      try { if (slotEl && slotEl.isConnected) renderRows(); else if (slotEl && slotEl._trfBreakTick && _clrInt) { _clrInt(slotEl._trfBreakTick); slotEl._trfBreakTick = null; } } catch (_) {}
    }, 60000);

    // The map is one tap target (user request 2026-11-21). Stop pins keep their
    // own job — they reveal the row — so they are excluded, as is the expand
    // button, which has its own handler.
    var mapWrap = slotEl.querySelector('.trf-map-wrap');
    var mapExpandBtn = slotEl.querySelector('[data-bind="trf-map-expand"]');
    if (mapExpandBtn) {
      var canOpen = (typeof window !== 'undefined')
        && (typeof window.atOpenCanvasMapReadOnly === 'function'
          || (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function'));
      mapExpandBtn.hidden = !canOpen;
      if (typeof mapExpandBtn.addEventListener === 'function') {
        mapExpandBtn.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          openFullMap();
        });
      }
    }
    if (mapWrap && typeof mapWrap.addEventListener === 'function') {
      mapWrap.addEventListener('click', function (e) {
        var t = e && e.target;
        if (t && typeof t.closest === 'function') {
          if (t.closest('[data-bind="trf-map-expand"]')) return;
          if (t.closest('.td-leaflet-stop-icon')) return;
        }
        openFullMap();
      });
    }

    // One delegated listener for every row (the rows are re-rendered, so a
    // per-button binding would be dropped on the first check-in).
    if (wpsEl && typeof wpsEl.addEventListener === 'function') {
      wpsEl.addEventListener('click', function (e) {
        var target = e && e.target;
        var btn = (target && typeof target.closest === 'function')
          ? target.closest('[data-trf-wp-idx]') : null;
        if (!btn || typeof btn.getAttribute !== 'function') return;
        var idx = parseInt(btn.getAttribute('data-trf-wp-idx'), 10);
        if (!isNaN(idx)) checkIn(idx);
      });
    }
    if (wpsEl && typeof wpsEl.addEventListener === 'function') {
      wpsEl.addEventListener('click', function (e) {
        var target = e && e.target;
        var undoBtn = (target && typeof target.closest === 'function')
          ? target.closest('[data-trf-wp-undo]') : null;
        if (!undoBtn || typeof undoBtn.getAttribute !== 'function') return;
        var uidx = parseInt(undoBtn.getAttribute('data-trf-wp-undo'), 10);
        if (!isNaN(uidx)) undoCheckIn(uidx);
      });
    }

    // Live-trip exits (user request 2026-11-21): Take a break and Stop trip on
    // the route pane itself. The break reads and writes the ONE break store
    // (`WaypointCheckins`), Stop trip is the same lifecycle abort the panel
    // footer asks through, behind the same shared confirmation — so the two
    // surfaces cannot describe the end of a trip differently.
    var footEl = slotEl.querySelector('[data-bind="trf-foot"]');
    var footBreakBtn = slotEl.querySelector('#trf-foot-break');
    var footStopBtn = slotEl.querySelector('#trf-foot-stop');

    function footBreakOn() {
      var bkW = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (!bkW || typeof window === 'undefined' || !window.localStorage) return false;
      try {
        return !!(typeof bkW.activeTripBreak === 'function'
          && bkW.activeTripBreak(window.localStorage, _readDraftForRoute()));
      } catch (_) { return false; }
    }

    function renderFoot() {
      var active = false;
      try {
        active = (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function')
          ? window.atDeriveTripState() === 'active' : false;
      } catch (_) { active = false; }
      if (footEl) footEl.hidden = !active;
      if (!footBreakBtn || typeof footBreakBtn.setAttribute !== 'function') return;
      var on = footBreakOn();
      footBreakBtn.setAttribute('class', 'atf-sub-btn atf-foot-break' + (on ? ' is-on' : ''));
      footBreakBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      // The accessible name STARTS with the visible label (WCAG 2.5.3), so a
      // speech-input user saying "Take a break" hits the button they can see.
      footBreakBtn.setAttribute('aria-label', on
        ? _t('widget.activeTrip.route.endBreakAria', 'End break — check-ins and the trip clock keep running')
        : _t('widget.activeTrip.route.breakAria', 'Take a break — check-ins and the trip clock keep running'));
      var lbl = null;
      try { lbl = footBreakBtn.querySelector('[data-bind="trf-foot-break-lbl"]'); } catch (_) { lbl = null; }
      if (lbl) {
        lbl.textContent = on
          ? _t('widget.activeTrip.route.endBreak', 'End break')
          : _t('widget.activeTrip.route.takeBreak', 'Take a break');
      }
    }

    function toggleFootBreak() {
      var bkW = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (!bkW || typeof window === 'undefined' || !window.localStorage) return false;
      var draft = null;
      try { draft = _readDraftForRoute(); } catch (_) { draft = null; }
      var open = footBreakOn();
      var next = null;
      try {
        next = (open && typeof bkW.endTripBreak === 'function')
          ? bkW.endTripBreak(window.localStorage, draft)
          : (typeof bkW.toggleTripBreak === 'function' ? bkW.toggleTripBreak(window.localStorage, draft) : null);
      } catch (_) { next = null; }
      if (!next && typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('widget.activeTrip.route.breakFail', 'Could not update the break'), 'warning');
      }
      renderFoot();
      renderRows();
      return !!next;
    }

    function abortFootTrip() {
      var LC = (typeof window !== 'undefined') ? window.TripLifecycle : null;
      if (!LC || typeof LC.abort !== 'function') return false;
      var doAbort = function () {
        try { LC.abort(Date.now()); } catch (_) { return; }
        try {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('at.trail.abortDone', 'Trip stopped — every record is kept'), 'success');
          }
        } catch (_) { /* toast is best-effort */ }
        renderFoot();
      };

      var prev = document.querySelector('.trf-stopdlg-backdrop');
      if (prev && prev.parentNode) prev.parentNode.removeChild(prev);

      var backdrop = document.createElement('div');
      backdrop.className = 'trf-stopdlg-backdrop';
      backdrop.innerHTML = ''
        + '<div class="trf-stopdlg" role="dialog" aria-modal="true" aria-label="' + _esc(_t('widget.tripRoute.stopDialogTitle', 'Stop trip or need help?')) + '">'
        +   '<h2 class="trf-stopdlg-title">' + _esc(_t('widget.tripRoute.stopDialogTitle', 'Stop trip or need help?')) + '</h2>'
        +   '<p class="trf-stopdlg-msg">' + _esc(_t('widget.tripRoute.stopDialogMsg', 'Choose what you need. Your records are kept.')) + '</p>'
        +   '<div class="trf-stopdlg-actions">'
        +     '<button type="button" class="trf-stopdlg-btn trf-stopdlg-btn--emergency" data-trf-stop="sos"><span aria-hidden="true">🆘</span><span class="trf-stopdlg-btn-main"><span>' + _esc(_t('widget.tripRoute.stopDialogSos', 'Emergency / SOS')) + '</span><span class="trf-stopdlg-btn-sub">' + _esc(_t('widget.tripRoute.stopDialogSosSub', 'Open Travel Helper & emergency contacts')) + '</span></span></button>'
        +     '<button type="button" class="trf-stopdlg-btn" data-trf-stop="home"><span aria-hidden="true">🧭</span><span class="trf-stopdlg-btn-main"><span>' + _esc(_t('widget.tripRoute.stopDialogHome', 'Get directions back to start')) + '</span><span class="trf-stopdlg-btn-sub">' + _esc(_t('widget.tripRoute.stopDialogHomeSub', 'Open directions from your current location')) + '</span></span></button>'
        +     '<button type="button" class="trf-stopdlg-btn trf-stopdlg-btn--danger" data-trf-stop="stop"><span aria-hidden="true">⛔</span><span class="trf-stopdlg-btn-main"><span>' + _esc(_t('widget.tripRoute.stopDialogStop', 'Stop trip here')) + '</span><span class="trf-stopdlg-btn-sub">' + _esc(_t('widget.tripRoute.stopDialogStopSub', 'End progress here; records are kept')) + '</span></span></button>'
        +   '</div>'
        +   '<button type="button" class="trf-stopdlg-cancel" data-trf-stop="cancel">' + _esc(_t('at.trail.abortCancel', 'Keep going')) + '</button>'
        + '</div>';

      function closeDlg() {
        if (backdrop && backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        document.removeEventListener('keydown', onKey, true);
      }
      function onKey(e) { if (e && e.key === 'Escape') { e.preventDefault(); closeDlg(); } }
      document.addEventListener('keydown', onKey, true);
      backdrop.addEventListener('click', function (e) {
        if (e && e.target === backdrop) closeDlg();
        var btn = e && e.target && e.target.closest ? e.target.closest('[data-trf-stop]') : null;
        if (!btn) return;
        var act = btn.getAttribute('data-trf-stop');
        if (act === 'cancel') { closeDlg(); return; }
        if (act === 'sos') {
          closeDlg();
          try {
            var TDC = window.TripDialerCompanionCard;
            if (TDC && typeof TDC.runTrailAction === 'function') TDC.runTrailAction((TDC.trailActions && TDC.trailActions.sos) || 'trail-sos');
          } catch (_) {}
          return;
        }
        if (act === 'home') {
          closeDlg();
          var startWp = wps[0] || {};
          var dLat = (typeof startWp.lat === 'number') ? startWp.lat : null;
          var dLon = (typeof startWp.lon === 'number') ? startWp.lon : null;
          var openDir = function (oLat, oLon) {
            var url = 'https://www.google.com/maps/dir/?api=1'
              + (typeof oLat === 'number' && typeof oLon === 'number' ? '&origin=' + encodeURIComponent(oLat + ',' + oLon) : '')
              + (typeof dLat === 'number' && typeof dLon === 'number' ? '&destination=' + encodeURIComponent(dLat + ',' + dLon) : '')
              + '&travelmode=walking';
            try { window.open(url, '_blank', 'noopener,noreferrer'); } catch (_) { location.href = url; }
          };
          if (navigator.geolocation && typeof navigator.geolocation.getCurrentPosition === 'function') {
            navigator.geolocation.getCurrentPosition(function (pos) {
              var c = pos && pos.coords;
              openDir(c && typeof c.latitude === 'number' ? c.latitude : null, c && typeof c.longitude === 'number' ? c.longitude : null);
            }, function () { openDir(null, null); }, { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 });
          } else { openDir(null, null); }
          return;
        }
        if (act === 'stop') {
          closeDlg();
          if (typeof window.globalShowConfirmDialogV2 === 'function') {
            window.globalShowConfirmDialogV2({
              title: _t('at.trail.abortTitle', 'Stop this trip?'),
              message: _t('at.trail.abortBody', 'The trip ends where you are. Every check-in, break and mark is kept, progress stays at what you actually reached, and you can reopen it.'),
              confirmLabel: _t('at.trail.abortConfirm', 'Stop trip'),
              cancelLabel: _t('at.trail.abortCancel', 'Keep going'),
              icon: '⛔',
              type: 'danger',
              onConfirm: doAbort
            });
          } else { doAbort(); }
        }
      });
      document.body.appendChild(backdrop);
      var focusBtn = backdrop.querySelector('[data-trf-stop="cancel"]');
      if (focusBtn && typeof focusBtn.focus === 'function') focusBtn.focus();
      return true;
    }

    if (footBreakBtn && typeof footBreakBtn.addEventListener === 'function') {
      footBreakBtn.addEventListener('click', toggleFootBreak);
    }
    if (footStopBtn && typeof footStopBtn.addEventListener === 'function') {
      footStopBtn.addEventListener('click', abortFootTrip);
    }
    slotEl._trfRenderFoot = renderFoot;
    renderFoot();

    // A check-in made elsewhere (the Active Trip route tab, the card) rewrites
    // these rows too — the store announces every write on `td:waypoint-checkin`.
    if (typeof window.addEventListener === 'function') {
      var onCheckin = function () { renderRows(); };
      window.addEventListener('td:waypoint-checkin', onCheckin);
      slotEl._trfCheckinListener = onCheckin;
      // Breaks belong to the same re-read: a pause begun on the route card or
      // the mission clock is the trip's state, and this panel states the trip.
      var onBreak = function () {
        renderRows();
        if (typeof slotEl._trfRenderFoot === 'function') slotEl._trfRenderFoot();
      };
      var breakEvent = (window.WaypointCheckins && window.WaypointCheckins.BREAK_EVENT) || 'td:trip-break';
      window.addEventListener(breakEvent, onBreak);
      slotEl._trfBreakListener = onBreak;
      slotEl._trfBreakEvent = breakEvent;
    }

    // ── Route details: the calculated route's steps, DEFAULT COLLAPSED ──
    // The list itself is the shared renderer (RouteUiHelpers.routeStepsHtml),
    // so it reads exactly like the Saved Routes modal's. No steps ⇒ the whole
    // disclosure stays hidden rather than opening onto an empty box.
    var detailsEl = slotEl.querySelector('[data-bind="trf-details"]');
    var stepList = (RH && typeof RH.routeStepsHtml === 'function')
      ? RH.routeStepsHtml(data, { prefix: 'trf-step' }) : '';
    if (detailsEl) {
      if (!stepList) {
        detailsEl.hidden = true;
      } else {
        detailsEl.hidden = false;
        var stepsCount = (RH && typeof RH.routeSteps === 'function')
          ? RH.routeSteps(data).length : 0;
        setBind(slotEl, 'trf-details-count', stepsCount + ' ' + _t('panel.map.stepsUnit', 'steps'));
        var bodyEl = slotEl.querySelector('[data-bind="trf-details-body"]');
        var toggleEl = slotEl.querySelector('#trf-details-toggle');
        if (bodyEl) {
          bodyEl.innerHTML = stepList;
          // The collapsed default is set in JS as well as in the markup, so the
          // toggle's state is honest even if a host re-creates the body node.
          bodyEl.hidden = true;
        }
        var toggleDetails = function () {
          if (!bodyEl || !toggleEl) return false;
          var opening = !!bodyEl.hidden;
          bodyEl.hidden = !opening;
          if (typeof toggleEl.setAttribute === 'function') {
            toggleEl.setAttribute('aria-expanded', opening ? 'true' : 'false');
          }
          return opening;
        };
        if (toggleEl && typeof toggleEl.addEventListener === 'function') {
          toggleEl.addEventListener('click', toggleDetails);
        }
        slotEl._trfToggleDetails = toggleDetails;
      }
    }

    // The stop pins: one shared resolution for every surface that marks stops
    // (RouteUiHelpers.routeStopPositions), so a stop cannot be pinned here and
    // somewhere else at once. A boot without the bridge draws the line alone.
    var stopPositions = null;
    try {
      if (RH && typeof RH.routeStopPositions === 'function') stopPositions = RH.routeStopPositions(data);
    } catch (_) { stopPositions = null; }
    // Covered / remaining split: the ONE shared rule decides where the walked
    // track ends (RouteUiHelpers.routeCoveredEndIndex — the LAST stop the user
    // checked in, never the one still ahead). This panel used to take the
    // vertex of `currentId`, i.e. the next unchecked waypoint, which painted
    // the leg being walked as already behind the user while the Trip Route
    // card drew no split at all.
    // The split is re-derived from the store on every check-in/undo, so the
    // walked half's colour follows the rows (see refreshMapTrack).
    function coveredEndIndexNow() {
      var idx = -1;
      try {
        var ciState = _checkinState(data);
        if (RH && typeof RH.routeCoveredEndIndex === 'function') {
          idx = RH.routeCoveredEndIndex({
            stopPositions: stopPositions,
            doneIndices: _doneIndices(data, ciState),
            lineLength: linePts.length,
            complete: !!(ciState && ciState.complete),
            // A manual route is drawn from its located stops, so the split is a
            // position on that chain, not a vertex of a geometry it has not got.
            stopChain: (typeof RH.hasRouteLineGeometry === 'function')
              ? !RH.hasRouteLineGeometry(data) : false
          });
        }
      } catch (_) { idx = -1; }
      return idx;
    }
    var coveredEndIdx = coveredEndIndexNow();
    var drawPts = linePts;
    if (data && data._derivedReturnTrip && !_hasRouteGeometry(data) && drawPts.length >= 2) {
      // Same-point out-and-back: markers/pins matter, a line does not.
      drawPts = drawPts.slice(0, 1);
    }
    _drawMap(slotEl, drawPts, stopPositions, data, stats, coveredEndIdx);

    /**
     * Re-draw the track after a check-in or undo. `renderMiniRouteMap` updates
     * an existing host in place (updateRouteTrack), so this moves the split and
     * repaints the walked half — no remount, no rebuilt preview.
     */
    function refreshMapTrack() {
      _drawMap(slotEl, drawPts, stopPositions, data, stats, coveredEndIndexNow());
    }
  }

  function unmountTripRouteFull(slotEl) {
    if (!slotEl) return;
    _teardownMap(slotEl);
    if (slotEl._trfBreakTick) { try { var _clr = (typeof clearInterval === 'function') ? clearInterval : ((typeof window !== 'undefined' && typeof window.clearInterval === 'function') ? window.clearInterval.bind(window) : null); if (_clr) _clr(slotEl._trfBreakTick); } catch (_) {} slotEl._trfBreakTick = null; }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function'
        && typeof slotEl._trfCheckinListener === 'function') {
      try { window.removeEventListener('td:waypoint-checkin', slotEl._trfCheckinListener); } catch (_) {}
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function'
        && typeof slotEl._trfBreakListener === 'function') {
      try { window.removeEventListener(slotEl._trfBreakEvent || 'td:trip-break', slotEl._trfBreakListener); } catch (_) {}
    }
    slotEl._trfBreakListener = null;
    slotEl._trfBreakEvent = null;
    slotEl._trfCheckinListener = null;
    slotEl._trfCheckIn = null;
    slotEl._trfUndoCheckIn = null;
    slotEl._trfRenderRows = null;
    slotEl._trfToggleDetails = null;
    slotEl._trfRenderFoot = null;
    slotEl.innerHTML = '';
  }

  // Installed once, at load, and never removed: the sheet mounts and unmounts
  // many times, but the pins that reach it live on OTHER surfaces too, so the
  // listener cannot belong to a panel lifetime.
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('td-stop-pin-click', _onStopPinClick);
  }

  if (typeof window !== 'undefined') {
    window.TripRouteFullTemplate = TEMPLATE;
    window.mountTripRouteFull = mountTripRouteFull;
    window.unmountTripRouteFull = unmountTripRouteFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripRouteFull', {
        mount: mountTripRouteFull,
        unmount: unmountTripRouteFull
      });
    }
    if (window.WidgetRegistry && typeof window.WidgetRegistry.registerMeta === 'function') {
      window.WidgetRegistry.registerMeta('TripRouteFull', {
        label: 'Trip Route', icon: '🗺️', accent: '#10b981',
        category: 'trips', type: 'grid',
        desc: 'Full trip route — larger map, stat matrix and per-waypoint check-in state.',
        // The Full panel is the SAME widget as the card, and the card's
        // canonical meta (src/views/widgets/WidgetCatalogue.mjs) owns it under
        // the In-App Map plugin. This registration said 'system', so the
        // sheet's credit footer read "System plugin" for a Leaflet route map
        // (user report) and the panel was gated by a different plugin than the
        // card that opens it — two metas, one widget, contradictory ownership.
        pluginId: 'map', tier: 'pro'
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments above are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { TEMPLATE, mountTripRouteFull, unmountTripRouteFull };
