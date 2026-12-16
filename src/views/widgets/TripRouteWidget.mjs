/**
 * TripRouteWidget.mjs — Active Trip route widget ("Everything Else" version).
 * ==========================================================================
 * Trip-specific alternative to the dashboard's saved-routes widget (user
 * request): shows the CURRENT TRIP's route — either the saved route the
 * trip was created from (draft.routeId → SavedRoutesPanel, full waypoint
 * coords + geometry + stats) or the start → destination → waypoints picked
 * at creation — on a small interactive Leaflet map with:
 *   • waypoint pills by type (Start / Stops / Destination) — clicking a
 *     pill flies the map to that waypoint and opens its marker popup
 *   • a stats strip (distance / ascent / duration / waypoint count)
 *   • check-in state (user request): the current waypoint and the ones already
 *     checked in are marked on the pills and the map markers, resolved from
 *     the shared waypoint-checkins pointer rather than a local model.
 * The full map is reached from the Active Trip's own map button — this widget
 * used to carry an "Open full map" footer, removed on request.
 *
 * Data source: window.globalGetActiveTripRoute() (ActiveTripView.mjs) —
 * the same shared assembler the Active Trip MAP button uses, so the widget
 * and the full map always agree. A `props.routeData` override exists for
 * tests / hosts that already assembled the route.
 *
 * Mount contract:
 *   window.mountTripRouteWidget(slotEl, props)
 *   window.unmountTripRouteWidget(slotEl)
 *   window.refreshTripRouteWidget(slotEl, data)
 *
 * Leaflet is lazily loaded through the shared window.mapLeaflet.ensureLeaflet
 * loader (no tiles, no coords, or offline → the stats + pills still render;
 * the map host stays empty rather than erroring).
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell.
 */

  'use strict';

  // ONE derivation of shape/percent/terminal state (docs/active-trip-on-trail-
  // timeline-audit.md §3.4). The widget used to answer "complete?" from its own
  // list arithmetic, which made a round trip's return checkpoint a second
  // opinion. buildTrailProgress is pure: check-ins are passed in.
  import { buildTrailProgress } from '/js/services/TrailProgress.mjs';

  // The furthest a routine fit may zoom (user report 2026-11-28: the preview
  // sat at street level on an 8 km day). Street-level is what "Locate me" is
  // for; a route frame belongs at neighbourhood scale.
  var TR_MAP_MAX_FIT_ZOOM = 17;

  var TR_CSS = ''
    // Expanded body — map first, stats strip, pills, footer.
    + '.tr-widget-root{font-family:Inter,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}'
    + '.tr-body{padding:2px 2px 0;display:flex;flex-direction:column;gap:8px}'
    // Map host — the CANONICAL preview markup (mapLeaflet.mapPreviewHtml →
    // `mp-cond-map map-readonly`), whose 180px box, border, background and
    // pointer-events live in MapPanel.css (inlined by the shell for every
    // page). The widget therefore declares NO box of its own: a local height
    // or border would win the cascade and defeat the shared one. `.tr-map-host`
    // survives only as this widget's lookup hook, and `.tr-map-stack` is the
    // positioned parent the loading placeholder overlays.
    + '.tr-map-stack{position:relative}'
    // THE MAP IS ALSO THE DOOR TO THE MAP (user request 2026-12-03: "we need to
    // be able to open the map (full modal) with one click"). A real button sits
    // in the hero's corner as a SIBLING of the preview box: the box itself is a
    // role="button" focus target, so nesting a control inside it would be
    // invalid ARIA and would fight its Enter/Space handler. 44px because this is
    // a touch control on a phone.
    + '.tr-map-wrap{position:relative}'
    + '.tr-map-open{position:absolute;top:6px;right:6px;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:44px;min-height:44px;padding:0 10px;border-radius:10px;border:1px solid color-mix(in srgb, var(--text-primary,#f8fafc) 26%, transparent);background:color-mix(in srgb, #0b1220 78%, transparent);color:var(--text-primary,#f8fafc);font-family:inherit;font-size:11px;font-weight:800;letter-spacing:.2px;cursor:pointer;box-shadow:0 6px 16px -10px rgba(0,0,0,.9)}'
    + '.tr-map-open:hover{border-color:color-mix(in srgb, var(--accent,#06b6d4) 60%, transparent);color:color-mix(in srgb, var(--accent,#06b6d4) 45%, var(--text-primary,#f8fafc))}'
    + '.tr-map-open:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-map-open-ico{display:inline-flex;width:14px;height:14px}'
    + '.tr-map-host .leaflet-container{font-family:inherit}'
    // The loading placeholder overlays the preview box while Leaflet boots;
    // with no shared host (a degraded env where the map module is absent) it
    // stands on its own instead of collapsing to a zero-height sliver.
    + '.tr-map-placeholder{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:var(--text-tertiary,#64748b);font-size:10px;font-weight:700;letter-spacing:0.3px;text-transform:uppercase;min-height:140px}'
    + '.tr-map-host~.tr-map-placeholder{position:absolute;inset:0;min-height:0}'
    // Nearby-POI pins: a saved place is CONTEXT on this map, never a stop, so
    // it gets a small landmark glyph instead of a route number.
    + '.tr-poi-marker{display:flex;align-items:center;justify-content:center;border-radius:50%;background:rgba(167,139,250,0.95);border:1px solid rgba(255,255,255,0.65);box-shadow:0 1px 5px rgba(0,0,0,0.45);color:#1e1b4b}'
    + '.tr-poi-tip{font:800 10px/1.3 Inter,system-ui,sans-serif;padding:3px 6px}'
    // Numbered marker icons (Leaflet divIcon).
    // ONE SHAPE FOR A ROUTE POINT (user request 2026-11-27: "unify the map
    // preview route's symbols"): the panel and the Map panel already draw a
    // circle with a coloured ring and the stop's number, so the premium
    // preview stops drawing a teardrop for a start/destination — same circle,
    // same typography, and the ring's colour is what distinguishes an end.
    + '.tr-marker{display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:var(--surface-2,#0f1624);border:2px solid var(--accent,#06b6d4);box-shadow:0 2px 8px rgba(0,0,0,0.45);color:var(--text-primary,#f8fafc);font:800 10px/1 Sora,sans-serif}'
    + '.tr-marker.tr-marker--start{border-color:#22d3ee}'
    + '.tr-marker.tr-marker--dest{border-color:#f43f5e}'
    // WHERE THE USER IS (user request 2026-11-28: "show the user's location"):
    // a dot with a white ring and a soft halo, drawn UNDER the numbered stops
    // (static z-index) so it can never sit on top of a stop the trip is about.
    + '.tr-user-dot{position:relative;width:14px;height:14px;border-radius:50%;background:#38bdf8;box-shadow:0 0 0 2px #0b0f19,0 0 0 3.5px rgba(56,189,248,0.55)}'
    + '.tr-user-dot::after{content:\'\';position:absolute;inset:-6px;border-radius:50%;border:2px solid rgba(56,189,248,0.45);animation:trUserPulse 2.4s ease-out infinite}'
    + '@keyframes trUserPulse{0%{transform:scale(0.7);opacity:0.9}70%{transform:scale(1.25);opacity:0}100%{opacity:0}}'
    + '@media (prefers-reduced-motion:reduce){.tr-user-dot::after{animation:none;opacity:0.5}}'
    // "You are here" marker — the check-in pointer (the first waypoint with no
    // check-in). Cyan, the colour every other surface gives the current
    // waypoint (the Waypoint Check-In widget's current row, the AT hero band).
    + '.tr-marker.tr-marker--active{box-shadow:0 0 0 4px rgba(6,182,212,0.35)}'
    // Stats strip — 5 chips + the transport-mode chip in a FIXED 3-column grid,
    // i.e. exactly two rows (user request: condense tr-stats + tr-mode into 2
    // rows). A grid, not a flex-wrap, because wrap is what let the strip grow a
    // third row on a narrow rail; the cells share one width rule so the mode
    // chip lines up with the figures around it.
    + '.tr-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}'
    // Fewer than three facts is a short row, not a broken three-column grid:
    // two tiles in a 3-col grid left a dead cell and read as a missing figure
    // (user report 2026-11-25). The count modifier keeps the row complete.
    + '.tr-stats--1{grid-template-columns:minmax(0,1fr)}'
    + '.tr-stats--2{grid-template-columns:repeat(2,minmax(0,1fr))}'
    + '.tr-stat{min-width:0;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px 5px;text-align:center}'
    + '.tr-stat-val{font-family:Sora,sans-serif;font-weight:850;font-size:13px;color:var(--text-primary,#f8fafc);line-height:1.15;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-stat-val.accent{color:var(--accent,#06b6d4)}'
    + '.tr-stat-val.green{color:var(--success,#10b981)}'
    + '.tr-stat-val.pink{color:#f472b6}'
    + '.tr-stat-lbl{font-size:8.5px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.45px;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // An ESTIMATED figure (no routing ETA on this route) is marked at the
    // label so the dash-underline, the ~ prefix and the tooltip all say the
    // same thing: this number was derived, not measured.
    + '.tr-stat--est .tr-stat-lbl{text-decoration:underline dotted;text-underline-offset:2px}'
    // Transport mode — the grid's sixth cell (last cell of row 2). Same tile as
    // the figures; the value carries the glyph + label and is allowed to
    // ellipsize rather than push the grid (a long mode name must never widen a
    // column and reflow the whole strip).
    + '.tr-stat--mode{border-color:rgba(255,255,255,0.09);background:rgba(255,255,255,0.04)}'
    + '.tr-stat-mode-val{display:block;font-size:10.5px;font-weight:750;color:var(--text-secondary,#94a3b8);letter-spacing:0.2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-startonly{display:flex;flex-direction:column;gap:2px;padding:8px 4px 2px;text-align:left}'
    + '.tr-startonly-lbl{font-size:9px;font-weight:800;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.6px}'
    + '.tr-startonly-name{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc)}'
    + '.tr-startonly-desc{font-size:9.5px;color:var(--text-tertiary,#64748b);line-height:1.5}'
    // Waypoint pills row — horizontally scrollable.
    + '.tr-wp-row{display:flex;gap:6px;overflow-x:auto;padding:1px 1px 2px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,0.08) transparent}'
    + '.tr-wp-pill{flex:0 0 auto;display:flex;align-items:center;gap:6px;max-width:190px;padding:5px 9px;border-radius:999px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);cursor:pointer;transition:all 0.15s ease;font-family:inherit;margin:0}'
    + '.tr-wp-pill:hover{border-color:rgba(6,182,212,0.4);color:var(--text-primary,#f8fafc);background:rgba(6,182,212,0.07)}'
    + '.tr-wp-pill:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-wp-pill[aria-pressed="true"]{background:rgba(16,185,129,0.14);border-color:rgba(16,185,129,0.4);color:#d1fae5}'
    + '.tr-wp-ico{font-size:12px;line-height:1;flex-shrink:0}'
    + '.tr-wp-txt{display:flex;flex-direction:column;min-width:0}'
    + '.tr-wp-type{font-size:7px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-tertiary,#64748b);line-height:1.2}'
    + '.tr-wp-pill[aria-pressed="true"] .tr-wp-type{color:var(--success,#10b981)}'
    + '.tr-wp-name{font-size:10.5px;font-weight:700;color:inherit;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // Check-in state (state classes are toggled in place on a check-in, so the
    // "here" dot is always in the markup and CSS decides whether it shows).
    + '.tr-wp-pill--done{border-color:rgba(16,185,129,0.35)}'
    + '.tr-wp-pill--resupply{border-color:rgba(251,191,36,0.45);background:rgba(251,191,36,0.1);color:#fde68a}'
    + '.tr-wp-pill--resupply .tr-wp-type{color:#fbbf24}'
    // The ⬡ is PURE CSS on the tagged pill rather than a span baked into the
    // markup: a tag is toggled in place (class + aria only, the same contract
    // the check-in marks use), and a badge the toggle could not add or remove
    // would contradict the chip row until the next full render.
    + '.tr-wp-pill--resupply .tr-wp-ico::after{content:"⬡";margin-left:3px;padding:0 3px;border-radius:999px;background:rgba(251,191,36,0.22);color:#fbbf24;font-size:9px;font-weight:800;line-height:1.1}'
    // Resupply-stop toggle row (the user's own plan). One chip per INTERIOR
    // waypoint; the tagged chip is amber, the same colour the pill carries.
    + '.tr-rs-row{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:1px 0 2px}'
    + '.tr-rs-cap{font-size:8.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '.tr-rs-chip{display:inline-flex;align-items:center;gap:4px;min-height:26px;width:auto;margin:0;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);color:var(--text-secondary,#94a3b8);font:700 9.5px/1.4 Inter,sans-serif;cursor:pointer}'
    + '.tr-rs-chip:hover{background:rgba(255,255,255,.08)}'
    + '.tr-rs-chip[aria-pressed="true"]{background:rgba(251,191,36,.14);border-color:rgba(251,191,36,.45);color:#fde68a}'
    + '.tr-rs-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-rs-hint{font-size:9px;color:var(--text-tertiary,#64748b)}'
    // The same mark inside a Leaflet popup, which has no `.tr-wp-pill`
    // ancestor for the pill's `::after` badge to attach to.
    + '.tr-rs-badge-note{display:inline-block;font-size:10px;font-weight:800;color:#fbbf24;opacity:.95}'
    + '.tr-wp-pill--done .tr-wp-type::after{content:" ✓";color:var(--success,#10b981)}'
    + '.tr-wp-pill--current{border-color:rgba(6,182,212,0.55);background:rgba(6,182,212,0.12);color:#e0f7ff}'
    + '.tr-wp-pill--current .tr-wp-type{color:var(--accent,#06b6d4)}'
    + '.tr-wp-here{display:none;width:6px;height:6px;border-radius:50%;background:var(--accent,#06b6d4);box-shadow:0 0 0 3px rgba(6,182,212,0.22);flex-shrink:0}'
    + '.tr-wp-pill--current .tr-wp-here{display:block}'
    // The planned / live timing line. One row of label+value pairs (or one
    // sentence when the facts are prose), never an inline-styled string: the
    // old markup carried font-size/colour/gap in a style attribute, which is
    // both a cascade leak and unreadable at 9.5px (user report 2026-11-25).
    + '.tr-timing{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:0 1px;font-size:10px;color:var(--text-tertiary,#64748b);line-height:1.45}'
    + '.tr-timing-item{display:inline-flex;align-items:baseline;gap:4px;min-width:0}'
    + '.tr-timing-item+.tr-timing-item::before{content:"·";margin-right:2px;color:var(--text-muted,#64748b);opacity:.7}'
    + '.tr-timing-k{font-size:8.5px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;color:var(--text-tertiary,#64748b);white-space:nowrap}'
    + '.tr-timing-v{font-weight:750;color:var(--text-secondary,#94a3b8);font-variant-numeric:tabular-nums;white-space:nowrap}'
    // Mini preview (collapsed Everything-Else state).
    // One progress line (read-only card): label + percent + bar + next stop.
    + '.tr-progress{display:flex;flex-direction:column;gap:3px;padding:1px 1px 0}'
    // The head line ("Progress   0%") is HIDDEN (user request 2026-11-21): the
    // bar carries the same number in its aria-valuetext and the caption below
    // states it in words, so the line only repeated itself. The nodes stay in
    // the markup — the check-in repaint rewrites them.
    + '.tr-progress-head{display:none}'
    + '.tr-progress-lbl{font-size:8.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
    + '.tr-progress-pct{font-family:Sora,sans-serif;font-weight:850;font-size:11px;color:var(--accent,#06b6d4);font-variant-numeric:tabular-nums}'
    // THE BAR IS THE APP'S PROGRESS CHROME, NOT A BARE LINE (user request
    // 2026-11-21: "we have <the dialer's bar>, replace this one as it is too
    // simple"). Same parts the Trip Dialer's bar renders — the track, the
    // status bar with its ticks, the timeline marks and the caption under it —
    // scoped under `.tr-progress` so the two never style each other.
    + '.tr-progress-track{position:relative;height:6px;border-radius:999px;background:rgba(255,255,255,.07);'
    // Room for the "you are here" marker, which straddles the track.
    + 'margin:8px 0 6px}'
    + '.tr-progress .atf-status-bar{position:absolute;inset:0;border-radius:999px;overflow:hidden}'
    // THE TWO MEASURES ARE DRAWN, NOT MERGED (user request 2026-12-11: show the
    // walker's position AND the elapsed time on one bar). The fill is the walk
    // (it states the share the bar's own value states); the clock is its own
    // edge; the band between them is the DRIFT — you ahead of the clock or the
    // clock ahead of you — so the bar says "where I am", "how much route is
    // left" and "how much of the window is gone" without one number pretending
    // to be the other.
    + '.tr-progress-drift{position:absolute;top:0;bottom:0;pointer-events:none;'
    + 'background:rgba(148,163,184,.22)}'
    + '.tr-progress-drift--ahead{background:rgba(16,185,129,.3)}'
    + '.tr-progress-drift--behind{background:rgba(251,191,36,.32)}'
    + '.tr-progress-clock{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;border-radius:2px;'
    + 'background:rgba(248,250,252,.9);box-shadow:0 0 0 1px rgba(2,6,23,.5);pointer-events:auto;cursor:help;z-index:2}'
    + '.tr-progress-clock::after{content:"";position:absolute;left:50%;top:-4px;width:6px;height:6px;margin-left:-3px;'
    + 'border-radius:50%;background:inherit}'
    // "You are here": the avatar the topbar already knows, worn as a ring in the
    // trip's pace colour so the marker and the word under it never disagree.
    + '.tr-you{position:absolute;top:50%;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;'
    + 'display:inline-flex;align-items:center;justify-content:center;overflow:hidden;'
    + 'background:#0b1220;color:var(--text-primary,#f8fafc);font-family:Sora,sans-serif;font-weight:900;font-size:9px;'
    + 'line-height:1;z-index:3;pointer-events:auto}'
    + '.tr-you--ahead{box-shadow:0 0 0 2px rgba(16,185,129,.95)}'
    + '.tr-you--behind{box-shadow:0 0 0 2px rgba(251,191,36,.95)}'
    + '.tr-you--on{box-shadow:0 0 0 2px rgba(6,182,212,.95)}'
    + '.tr-you-pic{display:block;width:100%;height:100%;object-fit:cover}'
    + '.tr-progress .atf-status-bar-fill{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,rgba(6,182,212,.9),rgba(16,185,129,.9));transition:width .3s ease}'
    + '.tr-progress-fill{display:block;height:100%;border-radius:999px}'
    + '.tr-progress .atf-status-bar-ticks{position:absolute;inset:0;pointer-events:none}'
    // Stop ticks read as three states, not one: recorded (solid green), the one
    // you are walking to (amber), and the rest of the route ahead of you (a
    // hairline) — so the bar answers "how far is the next stop from me".
    + '.tr-progress .atf-status-bar-tick{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;'
    + 'background:rgba(16,185,129,.95)}'
    + '.tr-progress .atf-status-bar-tick--next{background:#fbbf24}'
    + '.tr-progress .atf-status-bar-tick--todo{width:1px;background:rgba(255,255,255,.3)}'
    + '.tr-progress .tp-progress-marks{position:absolute;inset:0;pointer-events:none}'
    + '.tr-progress .tp-progress-mark{-webkit-appearance:none;appearance:none;position:absolute;top:-3px;width:8px;height:12px;margin:0;padding:0;border:0;border-radius:3px;transform:translateX(-50%);background:var(--tp-mark,#94a3b8);box-shadow:0 0 0 1px rgba(2,6,23,.55);pointer-events:auto;cursor:pointer}'
    + '.tr-progress .tp-progress-mark::before{content:"";position:absolute;inset:-19px -18px}'
    + '.tr-progress .tp-progress-mark:hover,.tr-progress .tp-progress-mark:focus-visible{outline:2px solid #fff;outline-offset:1px;height:16px;top:-5px}'
    // The NEXT moment is the one a walker acts on: taller, so the marks read as
    // "this next, then these later" instead of nine equal bars.
    + '.tr-progress .tp-progress-mark--soon{height:16px;top:-5px;width:9px}'

    + '.tr-progress .tp-progress-mark--plan{--tp-mark:#06b6d4}'
    + '.tr-progress .tp-progress-mark--live{--tp-mark:#34d399}'
    + '.tr-progress .tp-progress-mark--advice{--tp-mark:#a78bfa}'
    + '.tr-progress .tp-progress-mark--weather{--tp-mark:#ef4444}'
    + '.tr-progress .tp-progress-mark--sun{--tp-mark:#fbbf24}'
    + '.tr-progress .tp-progress-mark--notes{--tp-mark:#f472b6}'
    + '.tr-progress .tp-progress-mark--journal{--tp-mark:#818cf8}'
    + '.tr-progress .tp-progress-mark--intake{--tp-mark:#2dd4bf}'
    + '.tr-progress .tp-progress-mark--pitch{--tp-mark:#a3e635}'
    + '.tr-progress .atf-status-bar-lbl{font-size:9.5px;font-weight:700;color:var(--text-muted,#94a3b8);font-family:var(--font-sans,"Inter",sans-serif)}'
    + '@media (prefers-reduced-motion:reduce){.tr-progress .atf-status-bar-fill{transition:none}}'
    + '.tr-progress-next{font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // On-trail action: the one thing a walking user does on this card. Full
    // width, 44px tall (the touch-target floor, §5.2), success-toned so it
    // reads as the next step rather than a destructive control.
    // The two on-trail actions share ONE row (user request 2026-11-21): the
    // check-in takes the space, the pause is sized to its own label — a full-row
    // pause read as a second primary action beside the one the card exists for.
    // THE ACTION ROW READS AS THE CARD'S FOOTER, not a fourth stats line
    // (user request 2026-12-02: "improve this, make it prettier"): a hairline
    // separates the one thing the walker does from the facts above it, and the
    // check-in is the row's single filled control — the pause is quiet until it
    // is actually on, so two tinted pills no longer compete for the eye.
    + '.tr-nextcta{display:flex;align-items:stretch;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid color-mix(in srgb, var(--text-primary,#f8fafc) 10%, transparent);flex-wrap:wrap}'
    + '.tr-remain{flex:1 1 100%;font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.35}'
    + '.tr-remain--done{padding:8px 10px;border-radius:10px;background:rgba(16,185,129,.12);border:1px solid rgba(16,185,129,.28);color:#6ee7b7;font-weight:700}'
    + '.tr-finish-trip{display:flex;align-items:center;justify-content:center;gap:7px;flex:1 1 100%;min-height:44px;padding:9px 12px;border-radius:10px;border:1px solid color-mix(in srgb, var(--success,#10b981) 46%, transparent);background:linear-gradient(180deg,color-mix(in srgb, var(--success,#10b981) 26%, transparent) 0%,color-mix(in srgb, var(--success,#10b981) 13%, transparent) 100%);color:color-mix(in srgb, var(--success,#10b981) 52%, var(--text-primary,#f8fafc));font-family:inherit;font-size:12px;font-weight:800;letter-spacing:.2px;cursor:pointer}'
    + '.tr-nextcta--done{flex-wrap:nowrap;align-items:center}'
    + '.tr-nextcta--done .tr-remain{flex:1 1 auto;min-width:0}'
    + '.tr-nextcta--done .tr-finish-trip{flex:0 0 auto;width:auto;min-height:40px;padding:8px 12px;white-space:nowrap}'
    + '.tr-finish-trip:hover{background:linear-gradient(180deg,color-mix(in srgb, var(--success,#10b981) 34%, transparent) 0%,color-mix(in srgb, var(--success,#10b981) 20%, transparent) 100%);border-color:color-mix(in srgb, var(--success,#10b981) 68%, transparent)}'
    + '.tr-finish-trip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-finish-trip-ico{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}'
    + '.tr-checkin{display:flex;align-items:center;justify-content:center;gap:7px;flex:1 1 auto;min-width:0;min-height:44px;padding:8px 12px;border-radius:10px;border:1px solid color-mix(in srgb, var(--success,#10b981) 46%, transparent);background:linear-gradient(180deg,color-mix(in srgb, var(--success,#10b981) 26%, transparent) 0%,color-mix(in srgb, var(--success,#10b981) 13%, transparent) 100%);color:color-mix(in srgb, var(--success,#10b981) 52%, var(--text-primary,#f8fafc));font-family:inherit;font-size:12px;font-weight:800;letter-spacing:.2px;cursor:pointer;box-shadow:inset 0 1px 0 color-mix(in srgb, var(--text-primary,#f8fafc) 12%, transparent),0 6px 16px -10px color-mix(in srgb, var(--success,#10b981) 85%, transparent);transition:background .16s ease,border-color .16s ease,box-shadow .16s ease,transform .12s ease}'
    + '.tr-checkin:hover{background:linear-gradient(180deg,color-mix(in srgb, var(--success,#10b981) 34%, transparent) 0%,color-mix(in srgb, var(--success,#10b981) 20%, transparent) 100%);border-color:color-mix(in srgb, var(--success,#10b981) 68%, transparent)}'
    + '.tr-checkin:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-checkin:active{transform:scale(.99)}'
    + '.tr-checkin-ico{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:18px;height:18px;border-radius:50%;background:color-mix(in srgb, var(--success,#10b981) 28%, transparent);font-size:12px;line-height:1}'
    + '.tr-checkin-txt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    // The pause (user request 2026-11-21: the card "should also support the
    // take a break mode"). Same 44px action floor as the check-in above it, and
    // pressed state is the store's `aria-pressed` — the control never holds its
    // own copy of the pause. Idle it is a quiet outline; once on, it wears the
    // warning family so an active break is visible at a glance.
    + '.tr-break{display:flex;align-items:center;justify-content:center;gap:6px;flex:0 0 auto;width:fit-content;max-width:55%;min-height:44px;padding:8px 11px;border-radius:10px;border:1px solid color-mix(in srgb, var(--text-primary,#f8fafc) 15%, transparent);background:color-mix(in srgb, var(--text-primary,#f8fafc) 5%, transparent);color:var(--text-secondary,#94a3b8);font-family:inherit;font-size:12px;font-weight:800;letter-spacing:.2px;cursor:pointer;transition:background .16s ease,border-color .16s ease,color .16s ease}'
    + '.tr-break:hover{background:rgba(251,191,36,.14);border-color:rgba(251,191,36,.45);color:#fde68a}'
    + '.tr-break:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-break[aria-pressed="true"]{background:rgba(251,191,36,.26);border-color:rgba(251,191,36,.65);color:#fde68a;box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}'
    + '.tr-break-ico{display:inline-flex;font-size:13px;line-height:1}'
    + '.tr-break-txt{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    // The directions handoff: icon-only beside the check-in and the pause (the
    // CTA row has no room for a third word), 44px so it is a real target.
    + '.tr-dirs{display:inline-flex;align-items:center;justify-content:center;gap:0;flex:0 0 auto;width:44px;min-width:44px;min-height:44px;padding:0;border-radius:10px;border:1px solid color-mix(in srgb, var(--accent,#06b6d4) 35%, transparent);background:rgba(6,182,212,.1);color:#a5f3fc;font-family:inherit;cursor:pointer;transition:background .16s ease,border-color .16s ease,color .16s ease}'
    + '.tr-dirs:hover{background:rgba(6,182,212,.18);border-color:color-mix(in srgb, var(--accent,#06b6d4) 65%, transparent);color:#e0f7ff}'
    + '.tr-dirs:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-dirs-ico{display:inline-flex;width:14px;height:14px}'
    // The label is for screen readers and tooltips; the arrow is the control.
    + '.tr-dirs-txt{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}'
    + '.tr-break-note{font-size:9.5px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '@media (prefers-reduced-motion:reduce){.tr-checkin{transition:none}}'
    // Before-start mode: the plan replaces the progress line. Same tile rhythm
    // as the progress head, one row per fact, label left / value right.
    // Before you go — the same facts as the briefing, at card size. These were
    // six full-width rows with a chevron each (user direction 2026-12-04: "it
    // takes too much real state … less height"): a two-column grid of compact
    // cells says the same thing in half the height, and every cell is still a
    // door into the briefing.
    + '.tr-plan{display:flex;flex-direction:column;gap:5px;padding:2px 1px 0}'
    + '.tr-plan-head{font-size:8.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--accent,#06b6d4)}'
    + '.tr-plan-sum{font-size:9.5px;font-weight:700;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;letter-spacing:.1px}'
    + '.tr-plan-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 6px}'
    + '.tr-plan-cell{display:flex;flex-direction:column;gap:1px;min-width:0;min-height:28px;justify-content:center;margin:0;padding:2px 4px;border:0;border-radius:6px;background:none;color:inherit;font-family:inherit;text-align:left;cursor:pointer}'
    + '.tr-plan-cell:hover .tr-plan-val,.tr-plan-cell:focus-visible .tr-plan-val{color:var(--accent,#06b6d4)}'
    + '.tr-plan-cell:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-plan-lbl{font-size:8px;font-weight:800;letter-spacing:.35px;text-transform:uppercase;color:var(--text-tertiary,#64748b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-plan-val{font-size:10px;font-weight:750;color:var(--text-primary,#f8fafc);line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // A value that is a SENTENCE, not a figure, takes the whole row: ellipsized
    // to "Weather warnings t…" it would say nothing at all.
    + '.tr-plan-cell--wide{grid-column:1 / -1;flex-direction:row;align-items:baseline;justify-content:space-between;gap:8px;min-height:22px}'
    + '.tr-plan-cell--wide .tr-plan-val{font-size:9.5px;white-space:normal;text-align:right}'
    // Each plan line is a DOOR to the briefing (user request 2026-12-04), so a
    // row is a real button: full width, its own focus ring (inside the card, so
    // the ring never clips), and a chevron that says "there is more".
    // 32px, not 44: six plan lines at the touch minimum would double the card's
    // height. The dialog they open is reachable from the 44px chips below, so the
    // rows are a convenience door, and the chips are the compliant one.
    // The button keeps the ROW's typography. `font: inherit` here reset the
    // 9.5px row size to the card's inherited size, so every plan line rendered
    // at ~20px (user report with a screenshot: the card's rows were jumbo
    // beside the stats strip). The font-FAMILY is inherited; the size is the
    // row's own.

    // The four detail chips. 44px minimum: these are the card's touch targets.
    // FLEX, not a four-column grid: a chip is only offered when its section has
    // content, so a fixed grid left a dead cell at the end of the row (user
    // screenshot: three chips with a hole beside them). Each chip takes an equal
    // share of whatever the row holds.
    + '.tr-plan-chips{display:flex;gap:5px;margin-top:2px}'
    + '.tr-plan-chip{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:44px;padding:5px 2px;border-radius:9px;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font:800 9px/1.1 Inter,system-ui,sans-serif;letter-spacing:0.3px;cursor:pointer}'
    + '.tr-plan-chip:hover{border-color:color-mix(in srgb, var(--accent,#06b6d4) 55%, transparent);color:var(--text-primary,#f8fafc)}'
    + '.tr-plan-chip:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-plan-chip-ico{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--accent,#06b6d4)}'
    + '.tr-plan-chip-ico svg{width:16px;height:16px}'
    + '.tr-plan-chip-count{display:inline-block;margin-left:3px;min-width:14px;padding:0 4px;border-radius:999px;background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc);font-size:9px;font-weight:800;line-height:1.4;text-align:center;vertical-align:middle}'
    // ── The briefing dialog body (shared modal) ────────────────────
    + '.tr-brief{display:flex;flex-direction:column;gap:12px;color:var(--text-primary,#f8fafc);font-family:Inter,system-ui,sans-serif}'
    + '.tr-brief-sum{font-size:11px;font-weight:800;color:var(--text-secondary,#94a3b8);letter-spacing:0.3px}'
    + '.tr-brief-sec{display:flex;flex-direction:column;gap:7px}'
    + '.tr-brief-h{margin:0;font:850 10px/1.2 Sora,sans-serif;letter-spacing:0.6px;text-transform:uppercase;color:var(--accent,#06b6d4);outline:none}'
    + '.tr-brief-rows{display:flex;flex-direction:column;gap:5px}'
    + '.tr-brief-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;font-size:11.5px;line-height:1.35}'
    + '.tr-brief-k{color:var(--text-tertiary,#64748b);font-weight:700}'
    + '.tr-brief-v{color:var(--text-primary,#f8fafc);font-weight:750;text-align:right}'
    + '.tr-brief-note{font-size:10.5px;font-weight:700;color:var(--text-secondary,#94a3b8)}'
    + '.tr-brief-check{display:grid;grid-template-columns:12px minmax(0,1fr);gap:7px;align-items:center;font-size:11px;color:var(--text-secondary,#94a3b8)}'
    + '.tr-brief-check-dot{width:8px;height:8px;border-radius:50%;border:1.5px solid var(--warning,#f59e0b);justify-self:center}'
    + '.tr-brief-empty{font-size:11px;color:var(--text-tertiary,#64748b);padding:2px 0}'
    + '.tr-brief-sketch{border:1px solid rgba(255,255,255,0.08);border-radius:10px;background:rgba(255,255,255,0.02);padding:4px}'
    + '.tr-brief-sketch svg{display:block;width:100%;height:auto;color:color-mix(in srgb, var(--accent,#06b6d4) 70%, #fff)}'
    + '.tr-brief-dot--start{fill:#22d3ee}'
    + '.tr-brief-dot--end{fill:#f43f5e}'
    + '.tr-brief-btn{align-self:flex-start;min-height:44px;padding:0 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.04);color:var(--text-primary,#f8fafc);font:800 11px/1 Inter,system-ui,sans-serif;cursor:pointer}'
    + '.tr-brief-btn:hover{border-color:color-mix(in srgb, var(--accent,#06b6d4) 60%, transparent)}'
    + '.tr-brief-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-brief-figs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}'
    + '.tr-brief-fig{background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:8px;padding:7px 4px;text-align:center}'
    + '.tr-brief-fig-val{font:850 13px/1.15 Sora,sans-serif;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums}'
    + '.tr-brief-fig-lbl{font:800 8.5px/1.1 Inter,system-ui,sans-serif;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.4px;margin-top:3px}'
    + '.tr-brief-stops{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:5px}'
    + '.tr-brief-stop{display:grid;grid-template-columns:18px minmax(0,1fr);grid-template-areas:"num name" ". meta";column-gap:8px;align-items:center;font-size:11.5px}'
    + '.tr-brief-stop-num{grid-area:num;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;border:1.5px solid var(--accent,#06b6d4);color:var(--text-primary,#f8fafc);font:850 9px/1 Sora,sans-serif}'
    + '.tr-brief-stop-name{grid-area:name;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:750}'
    + '.tr-brief-stop-meta{grid-area:meta;color:var(--text-tertiary,#64748b);font-size:10px;font-weight:700}'
    + '.tr-brief-pois{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}'
    + '.tr-brief-poi{display:flex;align-items:baseline;justify-content:space-between;gap:10px;font-size:11.5px}'
    + '.tr-brief-poi-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.tr-brief-poi-km{flex:0 0 auto;color:var(--text-tertiary,#64748b);font-size:10px;font-weight:700}'
    // The shared step renderer's own class family (RouteUiHelpers.routeStepsHtml
    // with prefix 'tr-brief-step') — this card owns its styling, not the panel's.
    + '.tr-brief-step-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px}'
    + '.tr-brief-step-row{display:grid;grid-template-columns:16px minmax(0,1fr) auto;gap:7px;align-items:baseline;font-size:11px}'
    + '.tr-brief-step-num{color:var(--text-tertiary,#64748b);font:800 9px/1.3 Sora,sans-serif}'
    + '.tr-brief-step-instr{min-width:0;color:var(--text-secondary,#94a3b8)}'
    + '.tr-brief-step-dist{color:var(--text-tertiary,#64748b);font-size:10px;font-weight:700;font-variant-numeric:tabular-nums}'
    + '.tr-brief-step-leg{display:flex;flex-direction:column;gap:1px;margin-top:5px;font-size:10px}'
    + '.tr-brief-step-leg-kicker{font:850 9.5px/1.2 Sora,sans-serif;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8)}'
    + '.tr-brief-step-leg-meta,.tr-brief-step-mark{color:var(--text-tertiary,#64748b);font-size:10px;font-weight:700}'
    + '.tr-mini-preview{display:none;gap:8px;align-items:center;min-width:0}'
    + '[data-widget-state="mini"] .tr-widget-root{display:none!important}'
    + '[data-widget-state="mini"] .tr-mini-preview{display:flex!important}'
    // The shell owns the mini row at 28px. These preview contents fit
    // inside that row without restating its box geometry.
    + '.tr-mp-ico{width:24px;height:24px;box-sizing:border-box;border-radius:7px;background:linear-gradient(135deg,rgba(16,185,129,0.16),rgba(6,182,212,0.1));border:1px solid rgba(16,185,129,0.3);display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0}'
    + '.tr-mp-txt{min-width:0;flex:1}'
    + '.tr-mp-name{font-family:Sora,sans-serif;font-weight:800;font-size:11px;line-height:12px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-mp-sub{font-size:9px;line-height:9px;color:var(--text-tertiary,#64748b);font-weight:700;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    // Empty state.
    + '.tr-empty{padding:10px 6px 6px;text-align:center}'
    + '.tr-empty-ic{font-size:30px;margin-bottom:6px;opacity:0.9;display:block}'
    + '.tr-empty-title{font-size:12px;font-weight:800;color:var(--text-secondary,#94a3b8);margin-bottom:4px}'
    + '.tr-empty-desc{font-size:10.5px;color:var(--text-tertiary,#64748b);line-height:1.5;max-width:250px;margin:0 auto 10px}'
    + '.tr-empty-cta{height:32px;padding:0 14px;border-radius:8px;border:1px solid rgba(6,182,212,0.3);background:linear-gradient(135deg,rgba(6,182,212,0.16),rgba(6,182,212,0.08));color:var(--accent,#06b6d4);font-weight:800;font-size:10px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all 0.15s;font-family:inherit;text-transform:uppercase;letter-spacing:0.3px}'
    + '.tr-empty-cta:hover{background:rgba(6,182,212,0.22);border-color:rgba(6,182,212,0.5);transform:translateY(-1px)}'
    + '.tr-empty-cta:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    // Current-waypoint / check-in row (user request 2026-09): the Waypoint
    // Check-In card's action moved onto the row that owns the pointer, so one
    // card shows the route AND records where the trip is. 44px button — the
    // only primary on-trail action in the card, so it meets the touch target.
    + '.tr-here{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;border:1px solid rgba(6,182,212,0.3);background:linear-gradient(135deg,rgba(6,182,212,0.1),rgba(15,23,42,0.4))}'
    + '.tr-here--done{border-color:rgba(16,185,129,0.35);background:linear-gradient(135deg,rgba(16,185,129,0.12),rgba(15,23,42,0.4));padding:5px 10px}'
    + '.tr-here-info{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}'
    + '.tr-here-lbl{font-size:8.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;color:var(--accent,#06b6d4)}'
    + '.tr-here--done .tr-here-lbl{color:var(--success,#10b981)}'
    + '.tr-here-name{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.tr-here-meta{font-size:9.5px;color:var(--text-secondary,#94a3b8);font-family:var(--font-mono,monospace)}'
    + '.tr-here-pace{font-size:10px;font-weight:800;color:var(--success,#10b981);margin-top:1px}'
    + '.tr-here-pace--neutral{color:var(--text-tertiary,#64748b);font-weight:700}'
    + '.tr-checkin-btn{flex-shrink:0;min-height:44px;width:fit-content}'
    + '.tr-break-row{display:flex;align-items:center;gap:8px;padding:4px 2px 0}'
    + '.tr-break-row.is-open{border-radius:8px;background:rgba(251,191,36,0.1);padding:6px 8px}'
    + '.tr-break-txt{font-size:9.5px;line-height:1.35;color:var(--text-tertiary,#64748b);flex:1;min-width:0}'
    + '.tr-break-row.is-open .tr-break-txt{color:#fde68a;font-weight:700}'
    + '.tr-break-btn{display:inline-flex;align-items:center;gap:4px;min-height:44px;width:fit-content;margin:0;padding:4px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.12);background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);font:700 10px/1.4 Inter,sans-serif;cursor:pointer}'
    + '.tr-break-btn:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc)}'
    + '.tr-break-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.tr-break-btn--end{border-color:rgba(251,191,36,0.45);color:#fde68a}'
    + '@media (prefers-reduced-motion:reduce){.tr-wp-pill,.tr-empty-cta{transition:none!important}.tr-wp-pill:hover,.tr-empty-cta:hover{transform:none}}';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _t(key, fallback) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var v = window.globalT(key);
        if (v && v !== key) return v;
      }
    } catch (_) { /* pre-boot / tests — keep fallback */ }
    return fallback || key;
  }

  // ── Tiny local formatters (RouteUiHelpers fallbacks — the canonical
  // window.RouteUiHelpers bridge is used when present, same as the map
  // panel; these copies keep the widget self-contained for tests). ──

  function _haversineKm(lat1, lon1, lat2, lon2) {
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers && typeof window.RouteUiHelpers.haversineKm === 'function') {
        return window.RouteUiHelpers.haversineKm(lat1, lon1, lat2, lon2);
      }
    } catch (_) {}
    // Last-resort inline fallback (same math as RouteUiHelpers.haversineKm).
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function _fmtDist(km) {
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.fmtRouteDist === 'function') {
      try { return window.RouteUiHelpers.fmtRouteDist(km); } catch (_) {}
    }
    return (typeof km === 'number' && isFinite(km)) ? km.toFixed(1) + ' km' : '--';
  }

  function _fmtElev(m) {
    if (typeof m !== 'number' || !isFinite(m) || m <= 0) return '--';
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.fmtRouteElev === 'function') {
      try { return window.RouteUiHelpers.fmtRouteElev(m); } catch (_) {}
    }
    return Math.round(m).toLocaleString ? Math.round(m).toLocaleString() + ' m' : Math.round(m) + ' m';
  }

  // route.duration is stored in SECONDS (SavedRoutesPanel contract).
  function _fmtDur(totalSec) {
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.fmtDuration === 'function') {
      try { return window.RouteUiHelpers.fmtDuration(totalSec); } catch (_) {}
    }
    if (typeof totalSec !== 'number' || !isFinite(totalSec) || totalSec <= 0) return '--';
    var hrs = Math.floor(totalSec / 3600);
    var mins = Math.round((totalSec % 3600) / 60);
    if (hrs > 0 && mins > 0) return hrs + 'h ' + mins + 'm';
    if (hrs > 0) return hrs + 'h';
    return (mins || 1) + 'm';
  }

  function _tripIsStarted() {
    try {
      var cs = (typeof window.tdTripConfirmState === 'object' && window.tdTripConfirmState) ? window.tdTripConfirmState : null;
      var tripState = cs && cs.tripState;
      var completed = !!(cs && (cs.isComplete || tripState === 'complete'));
      if (completed) return false;
      var started = !!(cs && (Number(cs.startedAt) > 0 || tripState === 'active'));
      var locked = !!(typeof localStorage !== 'undefined' && localStorage.getItem('is_mission_locked') === 'true');
      return started || (locked && !completed);
    } catch (_) { return false; }
  }

  function _fmtPaceKph(speedMps) {
    if (!(typeof speedMps === 'number') || !isFinite(speedMps) || speedMps <= 0.2) return '';
    var kph = speedMps * 3.6;
    var v = Math.round(kph * 10) / 10;
    return (v % 1 === 0 ? v.toFixed(0) : v.toFixed(1)) + ' km/h';
  }

  function _liveGpsPaceText() {
    try {
      if (!_tripIsStarted()) return '';
      var api = (typeof window !== 'undefined') ? window.TripDialedGps : null;
      if (!api || typeof api.getSnapshot !== 'function') return '';
      var snap = api.getSnapshot();
      if (!snap || snap.status !== 'connected') return '';
      return _fmtPaceKph(Number(snap.speed));
    } catch (_) { return ''; }
  }

  function _looksLikeCoords(str) {
    if (!str) return false;
    return /^-?\d{1,2}\.?\d*\s*,\s*-?\d{1,3}\.?\d*$/.test(String(str).trim());
  }

  function _wpLabel(wp) {
    if (!wp) return '';
    if (wp.name && String(wp.name).trim() && !_looksLikeCoords(String(wp.name))) return String(wp.name).trim();
    if (typeof wp.lat === 'number' && typeof wp.lon === 'number') {
      return wp.lat.toFixed(3) + ', ' + wp.lon.toFixed(3);
    }
    return '';
  }

  function _wpType(i, total) {
    if (total <= 0) return 'stop';
    if (i === 0) return 'start';
    if (i === total - 1) return 'dest';
    return 'stop';
  }

  // ── Check-in state ("where are we on this route?") ─────────────────

  // Canonical waypoint id: the waypoint's own id, else 'wp-<index>' — the SAME
  // derivation WaypointCheckins.waypointId uses, so a record written by the
  // check-in widget resolves here. The local form is the pre-boot fallback.
  function _wpId(WC, wp, i) {
    if (WC && typeof WC.waypointId === 'function') {
      try { return WC.waypointId(wp, i); } catch (_) { /* fall through */ }
    }
    return (wp && wp.id != null && String(wp.id)) ? String(wp.id) : 'wp-' + i;
  }

  // The trip's route-scoped check-in bucket. Same rule the Active Trip and the
  // check-in widget use (route-ui-helpers.activeRouteKey): the saved route's
  // id, else 'default'. `data.routeId` is preferred when the assembler already
  // resolved one (tests / pre-assembled hosts pass routeData directly).
  function _routeKey(data) {
    // ONE key rule (user request 2026-11-21: the card and the panel must read
    // the identical bucket): the TRIP's own route id wins, resolved through the
    // shared helper every other surface uses. A host that assembled a route the
    // draft does not name — and every test — falls back to the route's own id;
    // the route data must never override the trip's bucket.
    try {
      var draft = _readDraftForRoute();
      if (draft) {
        if (window.RouteUiHelpers && typeof window.RouteUiHelpers.activeRouteKey === 'function') {
          return window.RouteUiHelpers.activeRouteKey(draft);
        }
        return draft.routeId ? String(draft.routeId) : 'default';
      }
      if (data && data.routeId) return String(data.routeId);
      return 'default';
    } catch (_) {
      return (data && data.routeId) ? String(data.routeId) : 'default';
    }
  }

  /**
   * Where the trip is on THIS route: the canonical check-in pointer —
   * `WaypointCheckins.currentWaypoint(waypoints, checkins)` — resolved over the
   * widget's OWN waypoint list and the route-scoped bucket every surface reads
   * and writes (the Waypoint Check-In widget, the AT hero band, the home-base
   * card). Deriving it from the list being rendered means the marks can never
   * disagree with the pills, and no second "where am I" model is introduced.
   *
   * Returns null when the check-ins module isn't loaded (pre-boot / sandbox) or
   * the route has no waypoints; `{ passed:{}, currentId:null }` when nothing is
   * checked in yet.
   */
  /**
   * When THIS trip started, in ms, or null when nothing states it.
   *
   * The check-in store is route-scoped and a start-only trip's bucket is
   * 'default' with stable ids, so a new trip at the same trailhead would
   * otherwise inherit the previous trip's records and read as complete. Every
   * shape the hosts use is accepted; null keeps the old behaviour rather than
   * guessing a start time.
   */
  function _tripStartedAtMs(data) {
    var cands = [];
    if (data) {
      cands.push(data.startedAt, data.tripStartedAt, data.startTimestamp, data.startAt);
    }
    try {
      var draft = (typeof _readDraftForRoute === 'function') ? _readDraftForRoute() : null;
      if (draft) {
        cands.push(draft.startedAt, draft.tripStartedAt, draft.startTimestamp, draft.startAt);
        if (draft.startDate && draft.startTime) {
          var parsed = Date.parse(String(draft.startDate) + ' ' + String(draft.startTime));
          if (isFinite(parsed)) cands.push(parsed);
        }
      }
    } catch (_) { /* no draft — no start stated */ }
    for (var i = 0; i < cands.length; i++) {
      var v = cands[i];
      var n = (typeof v === 'number') ? v : (typeof v === 'string' && v.trim() ? Date.parse(v) : NaN);
      if (isFinite(n) && n > 0) return n;
    }
    return null;
  }

  /** The trip-start rule this card filters by, from the store that owns it.
   *  Read by the RENDER and by the check-in PRESS, so the action cannot refuse
   *  a stop the card is showing as undone (user report 2026-11-21: the press
   *  was a no-op because a previous trip's record sat in the bucket). The
   *  store's rule is the only one used when it exists: a fallback to the local
   *  derivation would reintroduce the planned `startDate + startTime` guess the
   *  store deliberately does not make. */
  function _tripSince(data) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (WC && typeof WC.tripStartMs === 'function') {
      try { return WC.tripStartMs(_readDraftForRoute()); } catch (_) { return null; }
    }
    return _tripStartedAtMs(data);
  }

  function _checkinState(data) {
    var wps = (data && data.waypoints) || [];
    if (!wps.length || typeof window === 'undefined') return null;
    var WC = window.WaypointCheckins;
    if (!WC || typeof WC.loadCheckins !== 'function'
        || typeof WC.currentWaypoint !== 'function') return null;
    var checkins = [];
    try { checkins = WC.loadCheckins(window.localStorage, _routeKey(data)) || []; } catch (_) { checkins = []; }
    // ONE list, filtered by the STORE's own trip-start rule before ANY fact is
    // read from it (user report 2026-11-21: this card counted a previous trip's
    // Start record — its action offered "Check in · Finish" — while the route
    // panel, which applies this filter, stated 0/3 and still pointed at the
    // Start). `passed`, `times`, `current`, `done` and the progress projection
    // now all read this one list, so the card cannot answer twice.
    var since = _tripSince(data);
    if (since != null && typeof WC.sinceFilter === 'function') {
      try { checkins = WC.sinceFilter(checkins, since) || []; } catch (_) { /* keep the raw list */ }
    }
    var passed = {};
    var times = {};
    for (var c = 0; c < checkins.length; c++) {
      if (checkins[c] && checkins[c].wpId != null && String(checkins[c].wpId)) {
        var cid = String(checkins[c].wpId);
        passed[cid] = true;
        // Clock time of the record, for the marker popup (the retired check-in
        // card listed it per waypoint — the information moves here, not away).
        if (typeof checkins[c].timestamp === 'number') {
          try {
            var tf = (typeof window !== 'undefined' && window.TimeFormat) ? window.TimeFormat : null;
            times[cid] = (tf && typeof tf.formatClock === 'function')
              ? (tf.formatClock(checkins[c].timestamp) || '')
              : new Date(checkins[c].timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          } catch (_) { /* no clock formatting — the tick still shows */ }
        }
      }
    }
    var current = null;
    // Always resolved, even with no records: before the first check-in the
    // pointer is the FIRST waypoint ("you are at the start"), which is exactly
    // what the AT hero band shows — the two must not disagree.
    try { current = WC.currentWaypoint(wps, checkins); } catch (_) { current = null; }
    var done = 0;
    for (var i = 0; i < wps.length; i++) {
      if (passed[_wpId(WC, wps[i], i)]) done++;
    }
    var progress = null;
    try {
      progress = buildTrailProgress({ waypoints: wps, checkins: checkins, since: since });
    } catch (_) { progress = null; }
    return {
      passed: passed,
      times: times,
      currentId: current ? current.id : null,
      currentIndex: current ? current.index : -1,
      done: done,
      total: wps.length,
      // Every CHECKPOINT reached, from the shared projection. It knows the
      // return role is one more checkpoint rather than a second waypoint, so a
      // round trip is not complete before the return is recorded. The local
      // pointer rule remains only as the fallback when the projection cannot
      // build (no check-ins module in a bare mount).
      complete: progress ? !!progress.complete : (checkins.length > 0 && !current),
      // Exposed for the mini preview / hosts that want the distance-weighted
      // answer; never re-derived here.
      percent: progress ? progress.percent : null,
      // The projection's checkpoint shape is `{ id, index, name, role }`.
      nextId: (progress && progress.next) ? progress.next.id : null,
      // The checkpoint's own name — a loop's return reads "Return to start",
      // where the waypoint's label is just "Start".
      nextName: (progress && progress.next && progress.next.name) ? String(progress.next.name) : '',
      // The records themselves: the position line runs the shared estimate over
      // them instead of re-deriving elapsed distance here.
      checkins: checkins
    };
  }

  // ── Check-in (the retired Waypoint Check-In card's action) ──────────
  //
  // ONE card owns the waypoint list AND the check-in (user request 2026-09):
  // the current waypoint's row carries the action, so the pills, the row and
  // every other surface read the same pointer. The write goes through the
  // same store seam they all use (js/waypoint-checkins.mjs → saveCheckins),
  // under the same route-scoped bucket and the same canonical waypoint id.

  // ── Resupply stops (the user's own plan) ───────────────────────────────
  //
  // Which waypoints this trip can restock water/food at. Route-scoped by the
  // SAME `_routeKey` bucket as the check-ins and keyed by the same canonical
  // waypoint id, because a tagged stop and a check-in are the same waypoint by
  // the same rule. The tags themselves — and the rule that turns them into leg
  // boundaries — are owned by js/waypoint-checkins.mjs; the hydration planner
  // reads them from there, so tagging here changes the actual resupply maths
  // instead of decorating the card.
  //
  // It replaces the derived `props.resupplyLegs` the pills used to read: no
  // caller ever passed that prop (the route data does not carry one), so the
  // badge never rendered — and the one branch that DID read a resupply value
  // read an undeclared identifier, which threw in start-only mode.
  function _resupplyTags(data) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof WC.loadResupplyStops !== 'function') return null;
    var list = [];
    try { list = WC.loadResupplyStops(window.localStorage, _routeKey(data)) || []; } catch (_) { list = []; }
    var byId = {};
    var ids = [];
    for (var i = 0; i < list.length; i++) {
      var id = (list[i] && list[i].wpId != null) ? String(list[i].wpId) : '';
      if (!id || byId[id]) continue;
      byId[id] = true;
      ids.push(id);
    }
    return { byId: byId, ids: ids, count: ids.length };
  }
  // ── Data ───────────────────────────────────────────────────────────

  // Canonical trip-route assembler (same source as the AT map button).
  // props.routeData overrides the live read for tests / pre-assembled hosts.
  /**
   * The geometry vertex where the WALKED track ends, or -1 when nothing is
   * behind the user yet — the ONE shared rule
   * (RouteUiHelpers.routeCoveredEndIndex), fed by the check-ins this card
   * already renders (the pills' own state, so the line can never disagree with
   * them). The stop indices come from the canonical id derivation
   * (WaypointCheckins.waypointId) under the same rule the store writes with.
   */
  function _coveredEndIndex(data, lineLatLngs, state) {
    try {
      var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (!RH || typeof RH.routeCoveredEndIndex !== 'function') return -1;
      if (!lineLatLngs || lineLatLngs.length < 3) return -1;
      if (!state || !state.done) return -1;
      var wps = (data && data.waypoints) || [];
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var stops = (typeof RH.routeStopPositions === 'function') ? RH.routeStopPositions(data) : [];
      var done = [];
      for (var i = 0; i < wps.length; i++) {
        if (state.passed[_wpId(WC, wps[i], i)]) done.push(i);
      }
      return RH.routeCoveredEndIndex({
        stopPositions: stops,
        doneIndices: done,
        lineLength: lineLatLngs.length,
        complete: !!state.complete,
        // A manual route is drawn from its located stops, so the split is a
        // position on that chain rather than a vertex of a geometry it has not
        // got. Same predicate the line resolver itself branches on.
        stopChain: !_hasRouteGeometry(data)
      });
    } catch (_) { return -1; }
  }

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

  // Simple hand-built out-and-back (no destination/routeId, start only): the trip
  // ends by returning to the start, so the check-in chain includes a derived
  // Return stop (Trail Companion / Active Trip semantics). Append a virtual
  // return waypoint so this surface shows "start check-in -> return pending"
  // instead of a dead-end start-only card or premature completion.
  function _withDerivedReturn(data) {
    data = data || { routeId: null, routeName: '', routeFeature: null, transportMode: 'walk', waypoints: [], pendingNames: [] };
    var wps = Array.isArray(data.waypoints) ? data.waypoints.slice() : [];
    try {
      var draft = _readDraftForRoute();
      var hasReturn = !!(draft && !draft.destination && !draft.routeId && wps.length === 1);
      if (!hasReturn) return data;
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var returnId = (WC && WC.RETURN_WP_ID) ? String(WC.RETURN_WP_ID) : 'wp-return';
      var start = wps[0] || {};
      var startName = _wpLabel(start) || String(data.startPoint || draft.startPoint || '').trim();
      var retName = _t('widget.tripRoute.returnStop', 'Return');
      if (startName) {
        retName = _t('widget.tripRoute.returnTo', 'Return to {name}').replace('{name}', startName);
      }
      var ret = { id: returnId, name: retName, type: 'dest', _derivedReturn: true };
      if (typeof start.lat === 'number' && isFinite(start.lat)) ret.lat = start.lat;
      if (typeof start.lon === 'number' && isFinite(start.lon)) ret.lon = start.lon;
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
    if (props.routeData && props.routeData.waypoints) return _withDerivedReturn(props.routeData);
    if (typeof window !== 'undefined' && typeof window.globalGetActiveTripRoute === 'function') {
      try {
        var data = window.globalGetActiveTripRoute();
        if (data && Array.isArray(data.waypoints)) return _withDerivedReturn(data);
      } catch (_) {}
    }
    return { routeId: null, routeName: '', routeFeature: null, transportMode: 'walk', waypoints: [], pendingNames: [] };
  }

  /** Does this route carry a drawn track (the router's polyline)?
   *
   *  A CALCULATED route's shape lives in `routeFeature.geometry.coordinates`
   *  (the ORS LineString) — the same field the map panel, the Saved Routes
   *  preview and the exporters read. The stop list is annotation on top of it.
   */
  function _hasRouteGeometry(data) {
    var feat = data && data.routeFeature;
    var coords = (feat && feat.geometry && Array.isArray(feat.geometry.coordinates))
      ? feat.geometry.coordinates
      : ((data && data.feature && data.feature.geometry
          && Array.isArray(data.feature.geometry.coordinates)) ? data.feature.geometry.coordinates : null);
    return !!coords && coords.length >= 2;
  }

  /** The latlngs the map's route line is drawn from.
   *
   *  Geometry FIRST, stops second. Drawing the preview from the waypoint list
   *  alone turned every calculated route back into straight hops between its
   *  stops — the route was loaded and the numbers were right, but the line the
   *  user calculated was nowhere on screen (user report: "it loads the route
   *  but it is not displaying the calculated route"). The conversion goes
   *  through the shared map module's converter (the one the Saved Routes
   *  preview uses) so the shapes cannot drift; a local fallback keeps the
   *  widget working before that bridge is up.
   */
  function _routeLineLatLngs(data, wpLatLngs) {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RH && typeof RH.routeLineLatLngs === 'function') {
      try { return RH.routeLineLatLngs(data, wpLatLngs); } catch (_) { /* fall through */ }
    }
    return Array.isArray(wpLatLngs) ? wpLatLngs : [];
  }

  // Stats: saved route carries real distance/ascent/descent/duration; the
  // trip's own start → destination fallback computes straight-line distance
  // via haversine and reports null where no data exists (never fabricated).
  // When the shared RouteUiHelpers bridge exposes computeRouteStats (the
  // canonical aggregator the map panel + designer preview card consume), USE
  // IT — descent + per-waypoint legs come from one shared source (user
  // request: the widget and the td-canvas-map-card must never diverge).
  function _computeStats(data) {
    if (typeof window !== 'undefined' && window.RouteUiHelpers &&
        typeof window.RouteUiHelpers.computeRouteStats === 'function') {
      try {
        var shared = window.RouteUiHelpers.computeRouteStats(data || {});
        if (shared && typeof shared === 'object') return shared;
      } catch (_) { /* corrupt input — fall through to local */ }
    }
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    var dist = (typeof data.distance === 'number' && isFinite(data.distance)) ? data.distance : null;
    var ascent = (typeof data.ascent === 'number' && isFinite(data.ascent)) ? data.ascent : null;
    var descent = (typeof data.descent === 'number' && isFinite(data.descent)) ? data.descent : null;
    var duration = (typeof data.duration === 'number' && isFinite(data.duration)) ? data.duration : null;
    if (dist == null) {
      dist = 0;
      for (var i = 1; i < wps.length; i++) {
        var a = wps[i - 1], b = wps[i];
        if (!a || !b || typeof a.lat !== 'number' || typeof a.lon !== 'number' ||
            typeof b.lat !== 'number' || typeof b.lon !== 'number') continue;
        dist += _haversineKm(a.lat, a.lon, b.lat, b.lon);
      }
      dist = Math.round(dist * 10) / 10;
    }
    // Per-waypoint cumulative km legs (waypoint-only routes) so popups can
    // show km-along-route + proportional leg durations.
    var legs = [];
    var cum = 0;
    for (var li = 0; li < wps.length; li++) {
      if (li > 0) {
        var wa = wps[li - 1], wb = wps[li];
        if (wa && wb && typeof wa.lat === 'number' && typeof wa.lon === 'number' &&
            typeof wb.lat === 'number' && typeof wb.lon === 'number') {
          cum += _haversineKm(wa.lat, wa.lon, wb.lat, wb.lon);
        }
      }
      legs.push(Math.round(cum * 100) / 100);
    }
    return {
      dist: dist == null ? null : dist,
      ascent: ascent,
      descent: descent,
      duration: duration,
      count: wps.length,
      legs: legs
    };
  }

  // Transport mode label (walk/cycle/car/bus from the saved-route contract)
  // via the shared RouteUiHelpers vocabulary, with a tiny local fallback.
  function _modeMeta(mode) {
    var emoji = { walk: '🚶', cycle: '🚴', car: '🚗', bus: '🚌' }[mode] || '';
    var fallback = { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' }[mode] || '';
    var label = fallback;
    if (typeof window !== 'undefined' && window.RouteUiHelpers) {
      var RH = window.RouteUiHelpers;
      if (RH.TRANSPORT_EMOJI && RH.TRANSPORT_LABELS) {
        emoji = RH.TRANSPORT_EMOJI[mode] || emoji;
        label = RH.TRANSPORT_LABELS[mode] || label;
      }
    }
    if (mode) {
      var key = 'widget.tripRoute.transport.' + mode;
      var localized = _t(key, fallback);
      if (localized && localized !== key) label = localized;
    }
    return { emoji: emoji, label: label };
  }

  // Proportional per-leg duration (seconds) from a known total: each leg
  // gets its km share of the trip duration. Null when no total duration.
  function _legDurationSec(stats, idx) {
    if (!stats || typeof stats.duration !== 'number' || !isFinite(stats.duration) || stats.duration <= 0) return null;
    var legs = stats.legs || [];
    var totalKm = stats.dist;
    if (!totalKm || totalKm <= 0 || idx <= 0 || idx >= legs.length) return null;
    var prev = legs[idx - 1] || 0;
    var legKm = legs[idx] - prev;
    if (legKm <= 0) return null;
    return Math.round(stats.duration * (legKm / totalKm));
  }

  // ── Rendering ──────────────────────────────────────────────────────

  // Stats strip — FIVE figures plus the transport mode in TWO rows (user
  // request: "condense tr-stats and tr-mode into 2 rows"). One grid does it:
  // three cells per row, the mode occupying the sixth cell, so the card cannot
  // grow a third row as the values widen. The mode used to be its own pill row
  // between the strip and the waypoint pills — three stacked rows for what is
  // one block of trip facts.
  // Duration cell — the route's own routing ETA when it has one, otherwise the
  // shared ESTIMATE (distance + elevation at the activity's pace). A manual
  // chain has no ETA by definition, so the cell used to read `--` for a route
  // whose length both the strip and the map already knew (user report: "why we
  // are not able to show this? this is the estimated duration"). The estimate
  // is marked `~` + "est." so it is never read as a measured figure.
  // The rule itself is shared (RouteUiHelpers.routeDurationDisplay), so the
  // card strips and the full panel cannot mark a derived figure differently.
  function _durationCell(data, stats) {
    try {
      if (typeof window !== 'undefined' && window.RouteUiHelpers
          && typeof window.RouteUiHelpers.routeDurationDisplay === 'function') {
        var cell = window.RouteUiHelpers.routeDurationDisplay(data, stats);
        if (cell && typeof cell.text === 'string') return cell;
      }
    } catch (_) { /* partial boot — fall through to the measured-only cell */ }
    return { text: _fmtDur(stats && stats.duration), estimated: false };
  }

  /** The CURRENT LEG's facts, when the trip is on trail — distance to the next
   *  stop, its climb/drop and its share of the route duration. The totals stay
   *  one sentence away as the cell titles, so the card answers "what is left of
   *  this leg" without losing "how big is the route". */
  function _onTrailLeg(data, stats, state) {
    var nextIdx = _nextStopIndex(data, state);
    if (nextIdx < 0) return null;
    var wps = (data && data.waypoints) || [];
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var fromIdx = 0;
    for (var i = nextIdx - 1; i >= 0; i--) {
      if (state && state.passed && state.passed[_wpId(WC, wps[i], i)]) { fromIdx = i; break; }
    }
    var legs = (stats && Array.isArray(stats.legs)) ? stats.legs : [];
    var kmTo = null;
    if (typeof legs[nextIdx] === 'number') {
      var prev = (typeof legs[fromIdx] === 'number') ? legs[fromIdx] : 0;
      kmTo = Math.max(0, legs[nextIdx] - prev);
    }
    if (!(kmTo > 0) && nextIdx > 0) return null;
    return {
      nextIdx: nextIdx,
      kmTo: kmTo,
      climb: (stats && stats.legAscent && typeof stats.legAscent[nextIdx] === 'number') ? stats.legAscent[nextIdx] : null,
      drop: (stats && stats.legDescent && typeof stats.legDescent[nextIdx] === 'number') ? stats.legDescent[nextIdx] : null,
      sec: _legDurationSec(stats, nextIdx)
    };
  }

  function _statsCells(stats, modeHtml, data, state, onTrail) {
    var dur = _durationCell(data, stats);
    // A cell with no figure is a GAP, not information (user report: a route
    // with nothing measured printed "0,0 km" beside three "--" tiles and a
    // waypoint count, i.e. a whole second row of absences). Cells are built
    // only when they carry a value, so the same 3-column grid packs them into
    // one row instead of two.
    var cells = [];
    var leg = onTrail ? _onTrailLeg(data, stats, state) : null;
    if (leg) {
      var totalDistTxt = (typeof stats.dist === 'number' && stats.dist > 0) ? _fmtDist(stats.dist) : '';
      // Raw text here, escaped at the attribute: `_esc` at the boundary is the
      // one place that owns the attribute context.
      var totalHint = totalDistTxt
        ? (_t('widget.tripRoute.routeTotal', 'Whole route') + ': ' + totalDistTxt) : '';
      if (leg.kmTo > 0) {
        cells.push('<div class="tr-stat"' + (totalHint ? ' title="' + _esc(totalHint) + '"' : '') + '>'
          + '<div class="tr-stat-val accent">' + _esc(_fmtDist(leg.kmTo)) + '</div>'
          + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.toNext', 'To next')) + '</div></div>');
      }
      // `legAscent` / `legDescent` default to 0 for every stop, so a route
      // without an elevation line reports 0 m of climb — which `_fmtElev`
      // renders as "--". A dash is not a measurement: the tile is omitted
      // instead of shipped as a placeholder (user report 2026-11-25: the whole
      // strip was "Leg climb --" + "Leg drop --" beside a third empty column).
      if (leg.climb != null && _fmtElev(leg.climb) !== '--') {
        cells.push('<div class="tr-stat">'
          + '<div class="tr-stat-val green">' + _esc(_fmtElev(leg.climb)) + '</div>'
          + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.legClimb', 'Leg climb')) + '</div></div>');
      }
      if (leg.drop != null && _fmtElev(leg.drop) !== '--') {
        cells.push('<div class="tr-stat">'
          + '<div class="tr-stat-val pink">' + _esc(_fmtElev(leg.drop)) + '</div>'
          + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.legDrop', 'Leg drop')) + '</div></div>');
      }
      if (leg.sec != null && _fmtDur(leg.sec) !== '--') {
        cells.push('<div class="tr-stat tr-stat--est" title="' + _esc(_t('widget.tripRoute.legTimeHint', 'This leg\u2019s share of the route duration')) + '">'
          + '<div class="tr-stat-val">' + _esc(_fmtDur(leg.sec)) + '</div>'
          + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.legTime', 'Leg time'))
             + ' ' + _esc(_t('widget.tripRoute.estSuffix', 'est.')) + '</div></div>');
      }
    }
    // A leg that measured nothing must not leave the strip as a row of dashes.
    // When the current leg produced no factual tile, the ROUTE TOTALS take the
    // strip — the same figures the card states off trail. (The totals used to
    // be gated on `!leg`, so a leg with no elevation printed two "--" tiles
    // instead of the route it belongs to: the reported 2026-11-25 state.)
    if (!cells.length) {
      // A route with no located stop has no length to show: `_computeStats`
      // reports 0 for it, and "0,0 km" is a fabricated figure, not a fact.
      if (typeof stats.dist === 'number' && isFinite(stats.dist) && stats.dist > 0) {
        cells.push('<div class="tr-stat"><div class="tr-stat-val accent">' + _esc(_fmtDist(stats.dist))
          + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.distance', 'Distance')) + '</div></div>');
      }
      if (stats.ascent != null && isFinite(Number(stats.ascent)) && _fmtElev(stats.ascent) !== '--') {
        cells.push('<div class="tr-stat"><div class="tr-stat-val green">' + _esc(_fmtElev(stats.ascent))
          + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.ascent', 'Ascent')) + '</div></div>');
      }
      if (stats.descent != null && isFinite(Number(stats.descent)) && _fmtElev(stats.descent) !== '--') {
        cells.push('<div class="tr-stat"><div class="tr-stat-val pink">' + _esc(_fmtElev(stats.descent))
          + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.descent', 'Descent')) + '</div></div>');
      }
      if (dur && dur.text && dur.text !== '--') {
        cells.push('<div class="tr-stat' + (dur.estimated ? ' tr-stat--est' : '') + '"'
          + (dur.estimated ? ' title="' + _esc(_t('widget.tripRoute.durationEstimated', 'Estimated from this route\u2019s distance and elevation \u2014 it carries no routing ETA')) + '"' : '') + '>'
          + '<div class="tr-stat-val">' + _esc(dur.text) + '</div>'
          + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.duration', 'Duration'))
            + (dur.estimated ? ' ' + _esc(_t('widget.tripRoute.estSuffix', 'est.')) : '') + '</div></div>');
      }
      if (stats.count) {
        // ON TRAIL, "how many are left" is the question (user request
        // 2026-11-27: "indicate how many were already done, so 2/2 if the trip
        // is on trail; otherwise just the total"). The numerator is the SAME
        // projection the pills and the check-in CTA read, so the count cannot
        // disagree with them; before departure there is nothing done to state
        // and the cell keeps the plain total.
        var doneN = 0;
        try {
          var cst = _checkinState(data);
          if (cst && cst.passed) {
            for (var pk in cst.passed) {
              if (Object.prototype.hasOwnProperty.call(cst.passed, pk) && cst.passed[pk]) doneN++;
            }
          }
        } catch (_) { doneN = 0; }
        var stopsVal = (onTrail && doneN > 0) ? (doneN + '/' + stats.count) : String(stats.count);
        cells.push('<div class="tr-stat"><div class="tr-stat-val">' + _esc(stopsVal)
          + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.waypoints', 'Stops')) + '</div></div>');
      }
      if (modeHtml) cells.push(modeHtml);
    }
    var paceTxt = _liveGpsPaceText();
    if (paceTxt) {
      cells.push('<div class="tr-stat"><div class="tr-stat-val">' + _esc(paceTxt)
        + '</div><div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.pace', 'Pace')) + '</div></div>');
    }
    return cells;
  }

  // One column count for both the first render and the in-place repaint.
  function _statsModifier(n) {
    return n === 1 ? 'tr-stats--1' : (n === 2 ? 'tr-stats--2' : '');
  }

  function _statsStripHtml(stats, modeHtml, data, state, onTrail) {
    var cells = _statsCells(stats, modeHtml, data, state, onTrail);
    var mod = _statsModifier(cells.length);
    return '<div class="tr-stats' + (mod ? ' ' + mod : '') + '">' + cells.join('') + '</div>';
  }

  /** One tap to the FULL map (user request 2026-12-03). The card tap opens this
   *  trip's own panel; this opens the shared map — read-only, framed on this
   *  route — which is the surface that can be panned, zoomed and read at size. */
  function _mapOpenHtml(data) {
    // No stops → nothing to frame: a start-only card keeps the map preview and
    // offers no door to a map that would open empty.
    if (!data || !Array.isArray(data.waypoints) || !data.waypoints.length) return '';
    var label = _t('widget.tripRoute.openMap', 'Open the full map');
    return '<button type="button" class="tr-map-open" data-tr-map-open'
      + ' aria-label="' + _esc(label) + '" title="' + _esc(label) + '">'
      + '<span class="tr-map-open-ico" aria-hidden="true">'
      + '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false">'
      + '<path d="M9 3H5a2 2 0 0 0-2 2v4"></path><path d="M15 3h4a2 2 0 0 1 2 2v4"></path>'
      + '<path d="M21 15v4a2 2 0 0 1-2 2h-4"></path><path d="M3 15v4a2 2 0 0 0 2 2h4"></path>'
      + '</svg></span>' + _esc(_t('widget.tripRoute.openMapShort', 'Map')) + '</button>';
  }

  /** The full map, in the inspector's fullscreen modal, on THIS ride's route.
   *  Read-only on purpose: the map is for reading the day, and every waypoint
   *  edit belongs to the designer (`props.readOnly` is the panel's own viewer
   *  contract — see SavedRoutesPanel's "view on map"). */
  function _openTripMapModal(data) {
    if (typeof window === 'undefined') return false;
    var live = null;
    try { live = _readDraftForRoute() || null; } catch (_) { live = null; }
    var routeLive = null;
    try {
      var tState = (typeof window.atDeriveTripState === 'function') ? window.atDeriveTripState() : '';
      if (tState === 'active' || tState === 'paused') {
        routeLive = { routeKey: _routeKey(data) };
        if (live && live.liveSince) routeLive.liveSince = live.liveSince;
        var _dk = Number((live && live.distanceKm) || (data && data.distanceKm) || 0);
        if (_dk > 0) routeLive.routeDistanceKm = _dk;
        if (live && live.planDurationMin != null) routeLive.planDurationMin = Number(live.planDurationMin) || 0;
        var _livePois = Array.isArray(data && data.waypoints) ? data.waypoints : (Array.isArray(live && live.waypoints) ? live.waypoints : []);
        if (_livePois.length) routeLive.livePois = _livePois;
      }
    } catch (_) { routeLive = null; }
    // THE SAME FULL MAP THE TRIP ROUTE PANEL OPENS (user report 2026-12-11:
    // "tapping here should open the same as tapping this" — the card's preview
    // and the full route panel's own map opened two different surfaces for one
    // route). That panel's map tap goes through `atOpenCanvasMapReadOnly`, the
    // app's full-screen read-only map; this is the same seam, asked first. The
    // map panel below stays the fallback for a host with no Active Trip canvas.
    try {
      if (typeof window.atOpenCanvasMapReadOnly === 'function') {
        var canvasEl = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
          ? document.querySelector('#at-canvas') : null;
        if (canvasEl && window.atOpenCanvasMapReadOnly(canvasEl, null, null, routeLive ? { routeLive: routeLive } : {})) return true;
      }
    } catch (_) { /* no canvas map → the panel below */ }
    var ri = window.globalRightInspector;
    if (!ri || typeof ri.mountPanel !== 'function') return false;
    var wps = (data && Array.isArray(data.waypoints) && data.waypoints.length)
      ? data.waypoints
      : ((live && Array.isArray(live.waypoints)) ? live.waypoints : []);
    if (!wps.length) return false;
    // The ROUTED line rides along (user report: "it shows a straight line in the
    // map view"). Handing the map only the stops left it to join them with a
    // chord, while the card's own preview drew the calculated geometry. The
    // panel's viewer mount already accepts `routeFeature` — Active Trip and the
    // full Trip Route panel pass it — so this is that contract, not a new one.
    var feat = (data && data.routeFeature && data.routeFeature.geometry)
      ? data.routeFeature
      : ((live && live.routeFeature && live.routeFeature.geometry) ? live.routeFeature : null);
    var props = {
      readOnly: true,
      openTab: 'stops',
      waypoints: wps,
      transportMode: (data && data.transportMode) || (live && live.transportMode) || 'walk',
      routeName: _routeName(data || {}) || String((live && live.routeName) || ''),
      // The CHECK-IN bucket this ride uses (the card's own key rule), so the
      // map's on-route HUD reads the records the card already shows instead of
      // resolving a key of its own.
      routeKey: _routeKey(data)
    };
    if (feat) props.routeFeature = feat;
    if (data && data.routeId) props.routeId = data.routeId;
    if (routeLive) {
      props.routeLive = true;
      if (routeLive.routeKey) props.routeKey = routeLive.routeKey;
      if (routeLive.liveSince) props.liveSince = routeLive.liveSince;
      if (typeof routeLive.routeDistanceKm === 'number') props.routeDistanceKm = routeLive.routeDistanceKm;
      if (typeof routeLive.planDurationMin === 'number') props.planDurationMin = routeLive.planDurationMin;
      if (Array.isArray(routeLive.livePois)) props.livePois = routeLive.livePois;
    }
    try { ri.mountPanel('map', props, { push: true, fullscreen: true }); return true; }
    catch (_) { return false; }
  }

  /** The next-location check-in — the ONE action this card offers, and only on
   *  trail. It writes through the same canonical store as the route pane and
   *  the full panel (`WaypointCheckins.checkIn`), so the marks, the progress
   *  line and every other surface move together. */
  function _checkinCtaHtml(data, state, onTrail) {
    if (!onTrail) return '';
    var idx = _nextStopIndex(data, state);
    var wps = (data && data.waypoints) || [];
    var out = '';
    if (idx >= 0) {
      var rawName = _nextStopName(data, state) || _wpLabel(wps[idx]) || ('#' + (idx + 1));
      // A COORDINATE IS NOT A NAME — but it is still a PLACE. `_wpLabel` falls
      // back to "38.984, -3.931" for a stop the draft never named; a later
      // stop keeps that text, and the departure states it as the place it is
      // (user request 2026-12-04: "it should mention the coordinates").
      var named = !!rawName && !_looksLikeCoords(String(rawName)) && !/^#\d+$/.test(String(rawName));
      var coordTxt = '';
      try {
        var wpAt = wps[idx] || null;
        if (wpAt && typeof wpAt.lat === 'number' && typeof wpAt.lon === 'number'
            && isFinite(wpAt.lat) && isFinite(wpAt.lon)) {
          coordTxt = wpAt.lat.toFixed(3) + ', ' + wpAt.lon.toFixed(3);
        } else if (_looksLikeCoords(String(rawName))) {
          coordTxt = String(rawName).trim();
        }
      } catch (_) { coordTxt = ''; }
      var doneN = 0;
      try {
        if (state && state.passed) {
          for (var pk2 in state.passed) {
            if (Object.prototype.hasOwnProperty.call(state.passed, pk2) && state.passed[pk2]) doneN++;
          }
        }
      } catch (_) { doneN = 0; }
      // THE FIRST CHECK-IN IS THE DEPARTURE (user request 2026-12-03: "if this is
      // start, we can … say something like START from here: name of the location.
      // or are you here? check in"). The trip's first act is confirming you are
      // AT the trailhead, so the button says that; later stops keep the plain
      // "Check in · stop", where the question is progress, not departure.
      var isDeparture = idx === 0 && doneN === 0;
      var isFinal = !isDeparture && wps.length > 1 && idx === wps.length - 1;
      var label;
      if (isDeparture) {
        if (named) {
          label = _t('widget.tripRoute.startFromHereNamed', 'Start from here \u00b7 {name}').replace('{name}', rawName);
        } else if (coordTxt) {
          // THE PLACE IS THE COORDINATES when the draft never named it: a
          // departure button that says only "Start from here" asks the walker
          // to confirm a spot the card does not state.
          label = _t('widget.tripRoute.startFromHereAt', 'Start from here \u00b7 {at}').replace('{at}', coordTxt);
        } else {
          label = _t('widget.tripRoute.startFromHere', 'Start from here');
        }
      } else if (isFinal) {
        // A STOP THAT NAMES THE RETURN IS THE ROLE (user request 2026-12-14:
        // "we need here either final destination or return to, but not both").
        // The designer writes the closing stop as "Return to <place>", so adding
        // "Final destination" in front said the same thing twice in one label.
        var namesReturn = /\breturn\s+to\b|\bvolver\s+a\b|\bregreso\s+a\b/i.test(rawName);
        label = namesReturn
          ? _t('widget.tripRoute.checkIn', 'Check in') + ' \u00b7 ' + rawName
          : _t('widget.tripRoute.checkInFinal', 'Check in \u00b7 Final destination \u00b7 {name}').replace('{name}', rawName);
      } else {
        label = _t('widget.tripRoute.checkIn', 'Check in') + ' \u00b7 ' + rawName;
      }
      var hint = isDeparture
        ? _t('widget.tripRoute.checkInStartHint', 'Confirm you are at the departure point')
        : (isFinal
          ? _t('widget.tripRoute.checkInFinalHint', 'Record that you reached the final destination')
          : _t('widget.tripRoute.checkInHint', 'Record that you reached this stop'));
      var checkinIcon = isFinal
        ? '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true"><path d="M5 21V4"></path><path d="M5 4h14l-3 4.5 3 4.5H5z"></path></svg>'
        : '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" focusable="false"><circle cx="12" cy="12" r="9"></circle><path d="m8 12.5 2.6 2.6L16 9.6"></path></svg>';
      out += '<button type="button" class="tr-checkin" data-tr-checkin data-tr-wp-idx="' + idx + '"'
        + ' aria-label="' + _esc(label) + '"'
        + ' title="' + _esc(hint) + '">'
        + '<span class="tr-checkin-ico" aria-hidden="true">'
        + checkinIcon
        + '</span><span class="tr-checkin-txt">' + _esc(label) + '</span></button>';
    } else if (wps.length > 0) {
      // Every stop checked in: same completion state as the full route view,
      // plus a finish CTA that triggers the Active Trip finish flow.
      out += '<div class="tr-remain tr-remain--done" role="status">'
        + _esc(_t('widget.tripRoute.allCheckedIn', 'Trip complete — every stop checked in'))
        + '</div>';
      out += '<button type="button" class="tr-finish-trip" data-tr-finish-trip="1" aria-label="' + _esc(_t('at.cta.finishTripAria', 'Finish trip and view wrap')) + '">'
        + '<span class="tr-finish-trip-ico" aria-hidden="true">🏁</span>'
        + '<span class="tr-finish-trip-txt">' + _esc(_t('at.cta.finishTrip', 'Finish trip &amp; view wrap')) + '</span>'
        + '</button>';
      // No break CTA after completion — trip is ready to finish.
      if (!out) return '';
      return '<div class="tr-nextcta tr-nextcta--done">' + out + '</div>';
    }
    // Directions sit beside the check-in: what is left of this leg, and how to
    // walk it, are the two questions an on-trail card answers.
    out += _dirsCtaHtml(data);
    out += _breakCtaHtml(data);
    if (!out) return '';
    return '<div class="tr-nextcta">' + out + '</div>';
  }

  /** The pause, read from the ONE break store (same route bucket, same writer
   *  the route pane footer and the dialer toggle). Null when the store has no
   *  break seam, so the card offers nothing rather than a dead button. */
  function _breakState(data) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (!WC || typeof window === 'undefined' || !window.localStorage) return null;
    if (typeof WC.loadBreaks !== 'function' || typeof WC.activeBreak !== 'function') return null;
    var key = _routeKey(data);
    var list = [];
    try { list = WC.loadBreaks(window.localStorage, key) || []; } catch (_) { list = []; }
    var rec = null;
    try { rec = WC.activeBreak(list, key); } catch (_) { rec = null; }
    if (!rec || typeof rec.startedAt !== 'number' || !isFinite(rec.startedAt)) return { open: false };
    var clock = '';
    try {
      var tf = (typeof window !== 'undefined') ? window.TimeFormat : null;
      clock = (tf && typeof tf.formatClock === 'function') ? (tf.formatClock(rec.startedAt) || '') : '';
    } catch (_) { clock = ''; }
    return {
      open: true,
      clock: clock,
      note: clock ? _t('widget.tripRoute.breakSince', 'On break since {time}').replace('{time}', clock) : ''
    };
  }

  function _breakCtaHtml(data) {
    var brk = _breakState(data);
    if (brk == null) return '';
    var on = !!brk.open;
    // The accessible name STARTS with the visible label (WCAG 2.5.3) and the
    // wording is the route pane's own keys, so the two surfaces cannot word one
    // pause two ways.
    var label = on ? _t('widget.activeTrip.route.endBreak', 'End break')
      : _t('widget.activeTrip.route.takeBreak', 'Take a break');
    var aria = on
      ? _t('widget.activeTrip.route.endBreakAria', 'End break \u2014 check-ins and the trip clock keep running')
      : _t('widget.activeTrip.route.breakAria', 'Take a break \u2014 check-ins and the trip clock keep running');
    return '<button type="button" class="tr-break" data-tr-break-toggle aria-pressed="' + (on ? 'true' : 'false') + '"'
      + ' aria-label="' + _esc(aria) + '" title="' + _esc(aria) + '">'
      + '<span class="tr-break-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 8h12v4.5a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 4 12.5V8Z"></path><path d="M16 9h1.5a2.5 2.5 0 0 1 0 5H16"></path><path d="M7 3v2"></path><path d="M10.5 3v2"></path><path d="M14 3v2"></path></svg></span>'
      + '<span class="tr-break-txt">' + _esc(label) + '</span>'
      + (on && brk.note ? '<span class="tr-break-note">' + _esc(brk.note) + '</span>' : '')
      + '</button>';
  }

  // DIRECTIONS, FOR REAL (user question 2026-12-04: "does it support
  // directions?"). The tile that read `Directions` only ever stated the
  // TRANSPORT MODE, and the handoff to a navigation app lived in the full
  // widget's stop dialog — so the card that says "Directions" never opened any.
  // This is the request a walker actually makes: from here to the next stop,
  // with the trip's own travel mode. The URL is the app's existing directions
  // pattern (MapPanel, TripRouteFullWidget), opened with noopener so the map
  // tab can never reach back into this page.
  /** The route's own calculated steps — the ONE list every step surface
   *  reads. Empty when the route was never calculated, which is the honest
   *  answer the card hides its directions for (user request 2026-12-04: "if the
   *  route doesn't have a calculated route or direction, don't show this CTA"). */
  function _calculatedSteps(data) {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    try {
      if (RH && typeof RH.routeSteps === 'function') return RH.routeSteps(data) || [];
    } catch (_) { /* the inline reader below still answers */ }
    var segs = (data && data.routeFeature && data.routeFeature.properties
      && data.routeFeature.properties.segments) || [];
    var out = [];
    for (var s = 0; s < segs.length; s++) {
      var steps = segs[s] && segs[s].steps;
      if (!Array.isArray(steps)) continue;
      for (var i = 0; i < steps.length; i++) out.push(steps[i]);
    }
    return out;
  }
  function _dirsTarget(data, state) {
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    if (!wps.length) return null;
    var idx = -1;
    try { idx = _nextStopIndex(data, state || _checkinState(data)); } catch (_) { idx = -1; }
    if (idx < 0 || idx >= wps.length) idx = wps.length - 1;
    var wp = wps[idx] || null;
    if (!wp || typeof wp.lat !== 'number' || typeof wp.lon !== 'number') return null;
    return wp;
  }
  function _openDirections(data) {
    // OUR OWN STEP LIST, NOT A MAP APP (user request 2026-12-04: "don't go to
    // google. we have our own step by step list"). The card opens the briefing
    // dialog at its step-by-step section — the shared renderer the full panel
    // and the saved-routes modal use — instead of handing the trip to a map.
    if (!_calculatedSteps(data).length) return false;
    try { return _openBrief(data, _planBriefing(), 'steps'); } catch (_) { return false; }
  }
  /** Icon-only on the card: the CTA row already carries the check-in and the
   *  pause, and a third word would push both out of the rail. The arrow is the
   *  shared stroke look; the accessible name says the whole thing. */
  function _dirsCtaHtml(data) {
    // A route with no calculated steps has no directions to offer: the CTA is
    // omitted rather than opening an empty list (user request 2026-12-04).
    if (!_dirsTarget(data) || !_calculatedSteps(data).length) return '';
    var label = _t('widget.tripRoute.directions', 'Directions');
    var aria = _t('widget.tripRoute.directionsAria', 'Step-by-step directions to the next stop');
    return '<button type="button" class="tr-dirs" data-tr-dirs'
      + ' aria-label="' + _esc(aria) + '" title="' + _esc(aria) + '">'
      + '<span class="tr-dirs-ico" aria-hidden="true">'
      + '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" focusable="false">'
      + '<path d="M12 20V5"></path><path d="m6.5 10.5 5.5-5.5 5.5 5.5"></path></svg></span>'
      + '<span class="tr-dirs-txt">' + _esc(label) + '</span></button>';
  }

  function _popupHtml(wp, i, total, stats, state, tags) {
    var type = _wpType(i, total);
    var typeLabel = type === 'start' ? _t('widget.tripRoute.start', 'Start')
      : type === 'dest' ? _t('widget.tripRoute.dest', 'Destination')
      : _t('widget.tripRoute.stop', 'Stop');
    // Waypoint elevation (the retired check-in card listed it per waypoint).
    var elev = _fmtElev(wp.elev != null ? wp.elev : wp.z);
    var extra = '';
    // Check-in state — the same pointer the pills mark.
    var id = _wpId((typeof window !== 'undefined') ? window.WaypointCheckins : null, wp, i);
    // The popup is its own context (Leaflet's own container, no `.tr-wp-pill`
    // ancestor), so the tagged waypoint names itself here rather than inheriting
    // the pill's `::after` badge.
    var tagged = !!(tags && tags.byId && tags.byId[id]);
    if (tagged) {
      extra += '<br><span class="tr-rs-badge-note">⬡ ' + _esc(_t('widget.tripRoute.resupplyStopAria', 'resupply stop')) + '</span>';
    }
    if (state && state.currentId != null && state.currentId === id) {
      // If previous waypoint is checked, this is the next target (in transit),
      // not the user's current position.
      var _inTransitPopup = false;
      if (i > 0 && state.passed) {
        _inTransitPopup = !!(state.passed['wp-' + (i - 1)]);
      }
      extra += '<br><span style="font-size:10px;opacity:0.85">📍 ' + _esc(_inTransitPopup
        ? _t('widget.tripRoute.headingTo', 'Heading to')
        : _t('widget.tripRoute.here', 'You are here')) + '</span>';
    } else if (state && state.passed[id]) {
      var at = (state.times && state.times[id]) ? ' · ' + state.times[id] : '';
      extra += '<br><span style="font-size:10px;opacity:0.85">✓ ' + _esc(_t('widget.tripRoute.checkedIn', 'Checked in') + at) + '</span>';
    }
    // km-along-route + proportional leg duration (user request: richer
    // waypoint popups). Both only render when real data exists.
    var legs = stats && stats.legs;
    if (legs && Array.isArray(legs) && i > 0 && typeof legs[i] === 'number') {
      var kmTxt = _fmtDist(legs[i]);
      var legDur = _legDurationSec(stats, i);
      var durTxt = legDur != null ? ' · ' + _fmtDur(legDur) : '';
      // Append — the check-in line above must survive.
      extra += '<br><span style="font-size:10px;opacity:0.75">' + _esc(kmTxt + ' along route' + durTxt) + '</span>';
    }
    return '<strong>' + _esc(_wpLabel(wp) || ('#' + (i + 1))) + '</strong>'
      + '<br><span style="font-size:10px;opacity:0.75">'
      + _esc(typeLabel + (elev !== '--' ? ' · ⛰️ ' + elev : '')) + '</span>' + extra;
  }

  function _routeName(data) {
    if (data.routeName && String(data.routeName).trim()) return String(data.routeName).trim();
    var wps = data.waypoints || [];
    if (wps.length >= 2) {
      var a = _wpLabel(wps[0]);
      var b = _wpLabel(wps[wps.length - 1]);
      if (a && b) return a + ' → ' + b;
    }
    return '';
  }

  /** The canonical preview host (mapLeaflet.mapPreviewHtml). Returns '' when
   *  the shared map module is absent — a degraded env loses the picture, it
   *  never gets a bespoke host that defeats the shared box and inline-chrome
   *  rules. `id: null` because this widget keeps its OWN Leaflet instance: the
   *  canonical contract asks a private preview not to grow a second
   *  #map-inline-container, which MapView.html's read-only detection reads by
   *  document id and the shared modal would otherwise mount into. */
  function _mapPreviewHostHtml() {
    var ml = (typeof window !== 'undefined') && window.mapLeaflet;
    return (ml && typeof ml.mapPreviewHtml === 'function')
      ? ml.mapPreviewHtml({
        ariaLabel: _t('widget.tripRoute.mapAria', 'Route preview map'),
        id: null,
        extraClass: 'tr-map-host'
      })
      : '';
  }
  // ONE progress line, from the shared projection (`_checkinState` wraps
  // buildTrailProgress): how far along, and what is next. A read-only card
  // states the fact once; it never offers the action that changes it.
  /** The stop `state.nextId` points at, or '' — ONE resolution shared by the
   *  render and the in-place repaint, so the card's two paths cannot name
   *  different next stops. */
  /** The INDEX of the stop `state.nextId` points at, or -1. Same resolution as
   *  `_nextStopName` so the name, the leg stats and the check-in action always
   *  describe the same stop. */
  function _nextStopIndex(data, state) {
    if (!state || state.complete) return -1;
    var wps = (data && data.waypoints) || [];
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    if (state.nextId) {
      for (var i = 0; i < wps.length; i++) {
        if (_wpId(WC, wps[i], i) === String(state.nextId)) return i;
      }
    }
    // The projection names the next CHECKPOINT (it knows a loop's return is one
    // more checkpoint); when it cannot build, the first stop not yet recorded
    // still IS the next one — walking a route is sequential by construction.
    for (var j = 0; j < wps.length; j++) {
      if (!(state.passed && state.passed[_wpId(WC, wps[j], j)])) return j;
    }
    return -1;
  }

  function _nextStopName(data, state) {
    var idx = _nextStopIndex(data, state);
    if (idx < 0) return '';
    if (state && state.nextName) return String(state.nextName);
    return _wpLabel(((data && data.waypoints) || [])[idx]);
  }

  /** The ONE answer to "how far along", and the only place it is computed.
   *  Confirmed at a check-in, clock-estimated inside the leg being walked (the
   *  shared RouteUiHelpers.routeProgressEstimate). The bar, its percentage and
   *  the position line all read this, so they cannot state different walks.
   *  Null when the route has no measurable length. */
  function _progressModel(data, stats, state) {
    if (!state || !state.total) return null;
    var wps = (data && data.waypoints) || [];
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var legs = (stats && Array.isArray(stats.legs)) ? stats.legs : [];
    var dist = (stats && typeof stats.dist === 'number' && stats.dist > 0) ? stats.dist : 0;
    var startMs = 0;
    try { startMs = Number(_tripStartedAtMs(data)) || 0; } catch (_) { startMs = 0; }
    var lastIdx = -1;
    for (var i = wps.length - 1; i >= 0; i--) {
      if (state.passed && state.passed[_wpId(WC, wps[i], i)]) { lastIdx = i; break; }
    }
    var km = (lastIdx >= 0 && typeof legs[lastIdx] === 'number') ? legs[lastIdx] : 0;
    var isEstimate = false;
    var nowMs = Date.now();
    try {
      var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (RH && typeof RH.routeProgressEstimate === 'function') {
        var est = RH.routeProgressEstimate({
          legs: legs,
          routeDist: dist,
          routeDuration: (stats && stats.duration),
          waypoints: wps,
          checkins: (state.checkins || []),
          lastDoneIdx: lastIdx,
          wpId: function (wp, j) { return _wpId(WC, wp, j); },
          startMs: startMs,
          nowMs: nowMs
        });
        if (est && isFinite(est.km)) { km = est.km; isEstimate = !!est.isEstimate; }
      }
    } catch (_) { /* the confirmed checkpoint still stands */ }
    return {
      km: km,
      isEstimate: isEstimate,
      dist: dist,
      done: state.done || 0,
      nowMs: nowMs,
      startMs: startMs,
      elapsedSec: (startMs && nowMs > startMs) ? Math.max(0, Math.round((nowMs - startMs) / 1000)) : 0
    };
  }

  /** The bar's percentage from the same model. Capped at 99% until the route is
   *  complete: an estimate must never draw a full bar for an unfinished walk. */
  function _progressPct(model, state) {
    if (state && state.complete) return { pct: 100, isEstimate: false };
    if (model && model.dist > 0) {
      return {
        pct: Math.max(0, Math.min(99, Math.round((model.km / model.dist) * 100))),
        isEstimate: !!model.isEstimate
      };
    }
    var fallback = (state && state.percent != null)
      ? Math.round(state.percent)
      : Math.round((((state && state.done) || 0) / ((state && state.total) || 1)) * 100);
    return { pct: Math.max(0, Math.min(100, fallback)), isEstimate: false };
  }

  /** Where the walk is, as ONE line: km done, time out, km left. Same model as
   *  the bar above it, and hedged with "~" whenever a figure is estimated. */
  function _positionLineText(data, stats, state) {
    if (!state || !state.total) return '';
    var model = _progressModel(data, stats, state);
    if (!model) return '';
    var hedge = model.isEstimate ? '~' : '';
    var parts = [];
    if (model.done > 0 || model.km > 0) {
      parts.push(_t('widget.tripRoute.posDone', '{km} done').replace('{km}', hedge + _fmtDist(model.km)));
    }
    if (model.elapsedSec > 0) {
      parts.push(_t('widget.tripRoute.posElapsed', '{time} on trail').replace('{time}', _fmtDur(model.elapsedSec)));
    }
    if (model.dist > 0) {
      parts.push(_t('widget.tripRoute.posLeft', '{km} left').replace('{km}', hedge + _fmtDist(Math.max(0, model.dist - model.km))));
    }
    return parts.join(' \u00b7 ');
  }

  // The caption under the bar wears the status bar's own label class too, so the
  // block reads like the dialer's bar without a second, duplicate line.
  function _positionLineHtml(data, stats, state) {
    var txt = _positionLineText(data, stats, state);
    return txt ? '<div class="tr-progress-next atf-status-bar-lbl">' + _esc(txt) + '</div>' : '';
  }

  /** Ticks where the walk already passed a stop — placed by the ROUTE's share,
   *  never by the clock. Before the first check-in the bar itself measures the
   *  trip window (the shared rule), and a stop tick left of that fill is the
   *  honest statement: on the route you are still at the start. The marks above
   *  are clock-placed because they are the timeline's own minutes, so each
   *  layer states the measure it belongs to instead of borrowing the other's. */
  function _routeTicksHtml(data, stats, state) {
    var wps = (data && data.waypoints) || [];
    var legs = (stats && Array.isArray(stats.legs)) ? stats.legs : [];
    var dist = (stats && typeof stats.dist === 'number' && stats.dist > 0) ? stats.dist : 0;
    if (!wps.length) return '';
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var cum = 0;
    var html = '';
    var nextDrawn = false;
    for (var i = 0; i < wps.length; i++) {
      cum += (typeof legs[i] === 'number' ? legs[i] : 0);
      var pct = dist > 0 ? (cum / dist) * 100 : ((i + 1) / wps.length) * 100;
      pct = Math.round(Math.max(0.5, Math.min(99.5, pct)) * 10) / 10;
      var id = _wpId(WC, wps[i], i);
      var done = !!(state && state.passed && state.passed[id]);
      var current = !!(state && state.currentId != null && String(state.currentId) === String(id));
      // ONE stop ahead of the one being walked is drawn too (user request
      // 2026-12-11: "make the markers better and more useful"): the bar then
      // answers "how far is the NEXT stop from me", not only "where have I
      // been". Everything further stays off the 6px track — the list above
      // already carries the whole order.
      var todo = !done && !current && !nextDrawn;
      if (!done && !current && !todo) continue;
      if (todo) nextDrawn = true;
      var nm = String((wps[i] && (wps[i].name || wps[i].label)) || '').trim();
      var title = done
        ? _t('widget.tripRoute.tickDone', 'Checked in')
        : (current ? _t('widget.tripRoute.tickNext', 'Next stop') : _t('widget.tripRoute.tickTodo', 'Still ahead'));
      if (nm) title += ' \u00b7 ' + nm;
      html += '<span class="atf-status-bar-tick'
        + (done ? '' : (current ? ' atf-status-bar-tick--next' : ' atf-status-bar-tick--todo'))
        + '" style="left:' + pct + '%;" title="' + _esc(title) + '"></span>';
    }
    return html;
  }

  /** The timeline's next-per-category rows on the same bar (user request
   *  2026-11-21). Placed and labelled exactly as the Trip Dialer places them,
   *  from the same seams: the window owner (WeatherHazards) and the Active Trip
   *  view's mark reader. No window → no marks, never a guessed position. */
  /** The trip WINDOW the marks are placed against, resolved in the order the
   *  Trip Dialer's own bar resolves it — forecast owner first, then the Active
   *  Trip's planned window, then the plan's own clock + duration. The card used
   *  to ask only the forecast owner, so on a real Active Trip (no forecast
   *  payload on this card) the bar carried no marks while the dialer's bar, next
   *  to it, showed every category (user report 2026-11-21). A window that
   *  cannot be resolved still means no marks: a position without a span is a
   *  guess, never a mark. */
  function _marksWindow(data) {
    if (typeof window === 'undefined') return null;
    try {
      var WH = window.WeatherHazards;
      var w = (WH && typeof WH.tripWindowFromDraft === 'function')
        ? WH.tripWindowFromDraft(data || {}) : null;
      if (w && Number(w.endMs) > Number(w.startMs)) {
        return { startMs: Number(w.startMs), endMs: Number(w.endMs) };
      }
    } catch (_) { /* no forecast seam → next owner */ }
    // THE DIALER'S OWN PAIR: the plan's start, and the Active Trip's planned
    // end. This card carries the ROUTE, so its `data` often has no startDate at
    // all — readTrailWindow in the dialer falls back to the trip draft, and a
    // card that skipped that fallback declared "no window" on a live trip whose
    // bar next to it was marking every category (user report 2026-11-21).
    var planStart = 0;
    var planDays = 0;
    var pick = function (src) {
      if (!src) return;
      try {
        if (!(planStart > 0) && src.startDate) {
          var sd = new Date(src.startDate);
          if (!isNaN(sd.getTime())) planStart = sd.getTime();
        }
        if (!(planDays > 0) && typeof src.durationDays === 'number'
            && isFinite(src.durationDays) && src.durationDays > 0) {
          planDays = src.durationDays;
        }
      } catch (_) { /* unreadable source → next one */ }
    };
    pick(data);
    if (!(planStart > 0)) {
      try { pick((typeof window.atReadRawTripDraft === 'function') ? window.atReadRawTripDraft() : null); } catch (_) {}
    }
    if (!(planStart > 0)) {
      try { pick((typeof window.atReadTripDraft === 'function') ? window.atReadTripDraft() : null); } catch (_) {}
    }
    try {
      var info = (typeof window.atTripWindowEndInfo === 'function') ? window.atTripWindowEndInfo() : null;
      var s = planStart > 0 ? planStart : (info ? Number(info.plannedStartMs) || 0 : 0);
      var e = info ? Number(info.plannedEndMs) || 0 : 0;
      if (s > 0 && e > s) return { startMs: s, endMs: e };
      if (s > 0) {
        var days0 = planDays > 0 ? planDays : 1;   // readTrailWindow's own default
        return { startMs: s, endMs: s + days0 * 86400000 };
      }
    } catch (_) { /* no Active Trip seam → next owner */ }
    return null;
  }

  function _timelineMarksHtml(data) {
    try {
      if (typeof window === 'undefined') return '';
      if (typeof window.atTimelineUpcomingMarks !== 'function') return '';
      var win = _marksWindow(data);
      if (!win) return '';
      var startMs = win.startMs;
      var span = win.endMs - startMs;
      var marks = window.atTimelineUpcomingMarks(Date.now()) || [];
      var seen = {};
      var picks = [];
      for (var i = 0; i < marks.length && i < 8; i++) {
        var mk = marks[i] || {};
        var at = Number(mk.at);
        if (!isFinite(at) || at < startMs || at > startMs + span) continue;
        var cat = String(mk.cat || 'plan');
        if (seen[cat]) continue;
        seen[cat] = true;
        var pct = Math.round(Math.max(0.5, Math.min(99.5, ((at - startMs) / span) * 100)) * 10) / 10;
        var tm = '';
        try { tm = new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) { tm = ''; }
        picks.push({
          pct: pct, at: at, cat: cat, kind: String(mk.kind || ''),
          lbl: (tm ? tm + ' \u00b7 ' : '') + String(mk.label || ''), more: 0
        });
      }
      // MARKS THAT COLLIDE ARE ONE MARK (user request 2026-12-11: "make the
      // markers better and more useful"). Sunset, a water stop and a hazard can
      // land within minutes of each other; as separate 8px bars they overlaid
      // into one unreadable blob and only the last was clickable. A cluster
      // keeps the first moment's time (its door opens that row) and states how
      // many others share the spot in its name.
      // MARKS THAT COLLIDE ARE SPREAD, NEVER SWALLOWED (user request
      // 2026-12-11: "make the markers better and more useful"). Sunset, a water
      // stop and a hazard can land within minutes of each other; as 8px bars at
      // one spot they overlaid into a blob and only the last was clickable, and
      // folding them into a count would have thrown away the doors. Each mark
      // keeps its own row and its own time — only its DRAWN position is nudged
      // right, to the minimum spacing a finger can hit. The time in its name and
      // in `data-tp-tl-at` stays the real one.
      var out = [];
      var minGap = 2.6;
      var lastPos = -Infinity;
      for (var k = 0; k < picks.length; k++) {
        var mk2 = picks[k];
        if (mk2.pct - lastPos < minGap) mk2.pct = Math.min(99, Math.round((lastPos + minGap) * 10) / 10);
        lastPos = mk2.pct;
        out.push(mk2);
      }
      var html = '';
      for (var j = 0; j < out.length; j++) {
        var m = out[j];
        var aria = m.lbl + ' \u2014 ' + _t('widget.tripRoute.markOpen', 'Open this row in the timeline');
        html += '<button type="button" class="tp-progress-mark tp-progress-mark--' + _esc(m.cat)
          + (j === 0 ? ' tp-progress-mark--soon' : '') + '"'
          + ' style="left:' + m.pct + '%;" data-tp-tl-at="' + m.at + '"'
          + ' data-tp-tl-kind="' + _esc(m.kind) + '"'
          + ' title="' + _esc(aria) + '" aria-label="' + _esc(aria) + '"></button>';
      }
      return html;
    } catch (_) { return ''; }
  }

  // A span of time in the card's own units: "1 h 12 min", "18 min", "2 d 3 h".
  // Past the planned finish the distance from the window's end is the number
  // that matters, and the bar cannot state it (a progress bar stops at 100%).
  function _spanLabel(ms) {
    var mins = Math.max(1, Math.round(Number(ms) / 60000));
    var days = Math.floor(mins / 1440);
    var hours = Math.floor((mins % 1440) / 60);
    var rest = mins % 60;
    if (days > 0) return days + ' d ' + hours + ' h';
    if (hours > 0) return hours + ' h' + (rest ? ' ' + rest + ' min' : '');
    return rest + ' min';
  }

  /** The walker's own face for the "you are here" marker.
   *
   *  The avatar the topbar already shows, from the same caches: the auth
   *  identity first, then the saved profile. An avatar URL is user-editable
   *  free text, so only http(s) is ever loaded into an <img> — anything else
   *  falls back to the initial (which is what the app shows too). No identity
   *  at all is a person glyph, never a broken image. */
  function _youInnerHtml() {
    var id = null;
    try {
      if (typeof window !== 'undefined' && window.__userIdentity && typeof window.__userIdentity === 'object') {
        id = window.__userIdentity;
      }
      if (!id && typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_user_profile');
        if (raw) id = JSON.parse(raw) || null;
      }
    } catch (_) { id = null; }
    var url = id ? String(id.avatarUrl || id.photoURL || '') : '';
    if (url && /^https?:\/\//i.test(url)) {
      return '<img class="tr-you-pic" src="' + _esc(url) + '" alt="" aria-hidden="true">';
    }
    var name = id ? String(id.name || id.displayName || '') : '';
    var initial = name ? name.trim().charAt(0).toUpperCase() : '';
    if (initial) return '<span aria-hidden="true">' + _esc(initial) + '</span>';
    return '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true">'
      + '<circle cx="12" cy="7.6" r="3.6"></circle>'
      + '<path d="M4.4 20.4c0-3.9 3.4-6.4 7.6-6.4s7.6 2.5 7.6 6.4z"></path></svg>';
  }

  function _progressRowHtml(data, stats, state) {
    if (!state || !state.total) return '';
    // ONE BAR PER TRAIL (user request 2026-12-11: the progress bar MOVED to the
    // Active Trip hero footer, beside the CTA). While that footer is carrying it
    // for this trip — the Active Trip canvas, trip on trail — this card does not
    // draw a second one. Anywhere else (the dashboard, a pre-start plan) the
    // footer does not exist and the card keeps its bar.
    try {
      if (typeof window !== 'undefined' && typeof window.atHeroProgressOwnsBar === 'function'
          && window.atHeroProgressOwnsBar()) return '';
    } catch (_) { /* no seam → the card's own bar stands */ }
    var pp = _progressPct(_progressModel(data, stats, state), state);
    var pct = pp.pct;
    var pctTxt = (pp.isEstimate ? '~' : '') + pct + '%';
    var label = state.complete
      ? _t('widget.tripRoute.routeComplete', 'Route complete')
      : _t('widget.tripRoute.progress', 'Progress');
    // THE WINDOW DRIVES THE BAR UNTIL THE FIRST CHECK-IN — the Trip Dialer's own
    // rule (user request 2026-11-21). Stop shares need records; until one lands
    // this bar read 0% for the whole first leg and looked dead. The trip window
    // needs no GPS, so it fills the bar and says so in the caption; from the
    // first check-in on, the stops walked are the honest measure and the clock
    // only tints the bar ahead/behind.
    var win = _marksWindow(data);
    var clockPct = null;
    if (win) {
      var span = win.endMs - win.startMs;
      // ONLY A WINDOW THAT HAS BEGUN IS A CLOCK. A trip started EARLY — the START
      // CTA allows it, and it is the normal case away from the planned minute —
      // made this share negative, and the clamp turned that into a 0% clock for a
      // window that had not opened. Null is the honest answer, and it is what the
      // bar's share and the caption already switch on.
      if (span > 0 && Date.now() >= win.startMs) {
        clockPct = Math.round(Math.max(0, Math.min(100, ((Date.now() - win.startMs) / span) * 100)));
      }
    }
    var doneStops = Number(state.done) || 0;
    var tripSt = '';
    try { tripSt = (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') ? String(window.atDeriveTripState() || '') : ''; } catch (_) {}
    // THE TRIP'S OWN START OUTRANKS THE CLOCK (user report 2026-12-03: "we are
    // missing the progress bar when we just start the trip. only shows when we
    // resume the trip"). The bar was hidden while the clock had not reached the
    // planned start, so a trip started EARLY showed no progress at all until the
    // next mount — where the forecast window is often unavailable, which is the
    // only reason a resume appeared to fix it. A LIVE trip always states its
    // progress: `atDeriveTripState()` is the record of the press that started it.
    var tripLive = tripSt === 'active';
    if (!state.complete && doneStops === 0 && !tripLive) {
      if (win && clockPct == null) return '';
      if (tripSt && tripSt !== '') return '';
    }
    var barPct = (doneStops > 0 || clockPct == null) ? pct : clockPct;
    // A WINDOW THAT HAS RUN OUT IS A FACT, NOT A COLOUR (user request
    // 2026-12-03: "detect if trip is behind schedule or even past the time",
    // over a bar that read 100% and "on schedule"). `clockPct` is clamped at
    // 100, so past the planned finish the bar kept claiming the trip was on
    // time — and before the first check-in the pace was never graded at all
    // (it needs a walked share), so "on schedule" was printed on no evidence.
    var overMs = (win && Date.now() > win.endMs) ? (Date.now() - win.endMs) : 0;
    var overdue = overMs > 0 && !state.complete;
    var pace = 'on';
    if (clockPct != null && doneStops > 0 && !state.complete) {
      if (pct - clockPct >= 8) pace = 'ahead';
      else if (clockPct - pct >= 8) pace = 'behind';
    }
    // The strongest true word wins: a trip past its planned finish is behind
    // whatever the walked share says, and its bar wears the attention tint.
    if (overdue) pace = 'behind';
    // The tint always has a word beside it (§5.2 — never colour alone).
    var paceWord = overdue
      ? _t('widget.activeTrip.status.windowPast', '{span} past the planned finish')
        .replace('{span}', _spanLabel(overMs))
      : (pace === 'ahead'
        ? _t('widget.activeTrip.status.windowAhead', 'ahead of schedule')
        : (pace === 'behind'
          ? _t('widget.activeTrip.status.windowBehind', 'behind schedule')
          : (doneStops > 0
            ? _t('widget.activeTrip.status.windowOn', 'on schedule')
            // No walk recorded yet: the window share is all this card knows, so
            // it says that instead of claiming a schedule nobody measured.
            : _t('widget.activeTrip.status.windowNoCheckin', 'no check-in yet'))));
    var posText = _positionLineText(data, stats, state);
    var windowCaption = ((doneStops === 0 || overdue) && clockPct != null && !state.complete)
      ? _t('dashboard.widget.tripDialer.windowProgress', '{pct}% of the trip window \u00b7 {pace}')
        .replace('{pct}', String(barPct)).replace('{pace}', paceWord)
      : '';
    // The caption keeps the position line's own node class, so the check-in
    // repaint (which rewrites .tr-progress-next) replaces the window sentence
    // with the walk instead of leaving a stale share behind.
    var posLine = windowCaption
      ? '<div class="tr-progress-next atf-status-bar-lbl">' + _esc(windowCaption) + '</div>'
      : _positionLineHtml(data, stats, state);
    var barTxt = (doneStops === 0 && clockPct != null) ? barPct + '%' : pctTxt;
    var ticks = _routeTicksHtml(data, stats, state);
    var marks = _timelineMarksHtml(data);
    // ── WHERE THE WALKER IS, AND WHERE THE CLOCK IS ──────────────────────
    // Both measures, drawn on the one track: the fill states the walk (the
    // share the bar's own value states), the clock its own edge, and the band
    // between them is the drift. Clamped inside the track so the 18px marker
    // and the edge never hang off either end.
    var youPct = Math.round(Math.max(4, Math.min(96, pct)) * 10) / 10;
    var clockPos = (clockPct != null)
      ? Math.round(Math.max(1.5, Math.min(98.5, clockPct)) * 10) / 10 : null;
    var driftHtml = '';
    var clockHtml = '';
    if (clockPos != null && !state.complete) {
      var driftLo = Math.min(youPct, clockPos);
      var driftW = Math.abs(clockPos - youPct);
      if (driftW >= 1.5) {
        driftHtml = '<span class="tr-progress-drift tr-progress-drift--' + pace + '"'
          + ' style="left:' + driftLo + '%;width:' + driftW + '%;" aria-hidden="true"></span>';
      }
      var clockTxt = _t('widget.tripRoute.clockShare', '{pct}% of the trip window elapsed')
        .replace('{pct}', String(clockPct));
      clockHtml = '<span class="tr-progress-clock" style="left:' + clockPos + '%;"'
        + ' title="' + _esc(clockTxt) + '"></span>';
    }
    // A recorded departure at 0 km is a walk that has STARTED — "not started
    // yet" would contradict the tick beside it, so only a trip with no records
    // at all says that.
    var youTxt = (pct > 0 || doneStops > 0)
      ? _t('widget.tripRoute.youHere', 'You are here \u00b7 {pct}% walked').replace('{pct}', String(pct))
      : _t('widget.tripRoute.youHereStill', 'You are here \u00b7 not started yet');
    var youHtml = '<span class="tr-you tr-you--' + pace + '" style="left:' + youPct + '%;"'
      + ' role="img" aria-label="' + _esc(youTxt) + '" title="' + _esc(youTxt) + '">'
      + _youInnerHtml() + '</span>';
    // The caption can already carry the share ("5% of the trip window"), and
    // prefixing it again read "5% · 5% of the trip window · no check-in yet" to
    // a screen reader. The position line has no figure in it, so that one still
    // needs the percentage in front.
    var ariaTxt = windowCaption ? windowCaption : (barTxt + (posText ? ' \u00b7 ' + posText : ''));
    // The clock edge is a shape, and a shape is not a value: the bar's own
    // aria value carries the second measure in words (§5.2 — never shape or
    // colour alone).
    if (clockPct != null && !state.complete) {
      ariaTxt += ' \u00b7 ' + _t('widget.tripRoute.clockShare', '{pct}% of the trip window elapsed')
        .replace('{pct}', String(clockPct));
    }
    return '<div class="tr-progress" role="group" aria-label="' + _esc(label) + '">'
      + '<div class="tr-progress-head">'
      +   '<span class="tr-progress-lbl">' + _esc(label) + '</span>'
      +   '<span class="tr-progress-pct">' + barTxt + '</span>'
      + '</div>'
      + '<div class="tr-progress-track">'
      +   '<div class="atf-status-bar atf-status-bar--' + pace + '" role="progressbar" aria-valuemin="0" aria-valuemax="100"'
      +     ' aria-valuenow="' + barPct + '" aria-valuetext="' + _esc(ariaTxt) + '" aria-label="' + _esc(label) + '">'
      +     '<span class="atf-status-bar-fill tr-progress-fill" style="width:' + barPct + '%"></span>'
      +     '<span class="atf-status-bar-ticks" aria-hidden="true">' + ticks + '</span>'
      +   '</div>'
      +   driftHtml
      +   clockHtml
      +   (marks
        ? '<div class="tp-progress-marks" role="group" aria-label="' + _esc(_t('widget.tripRoute.marksAria', 'Next in the timeline')) + '">' + marks + '</div>'
        : '')
      // The walker's marker rides ABOVE the bar layers (and outside the clipping
      // status bar), so it is never cut by the rounded track.
      +   youHtml
      + '</div>'
      // ONE caption under the bar: the position line wears the bar's own label
      // class, so the block reads like the dialer's without saying it twice.
      + (posLine || '<span class="atf-status-bar-lbl">' + _esc(barTxt) + '</span>')
      + '</div>';
  }

  // One moment in the user's clock, the same shape the timing line uses.
  function _fmtMoment(ms) {
    try {
      return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (_) { return ''; }
  }

  // BEFORE-START MODE (user request 2026-11-18): pre-departure the card states
  // how the trip is PLANNED. Every value comes from the Active Trip's own
  // briefing (atComposePreStartBriefing), which reads the trip log, the check
  // list, TripSummaryChips and RouteUiHelpers — this function only formats.
  //
  // The card is deliberately the SMALL surface (user request 2026-12-04: "in the
  // widget we should have the minimum and simple info but the user could click on
  // the elements and show a dialog with extra info"). Each plan line and each of
  // the four chips is a door to the shared modal, which carries what a rail card
  // cannot: the route's shape, the steps, the profile, the stops with their
  // times and the saved places near the line. Both surfaces read
  // `_planRowsList` / `_planPoints`, so a time or a distance cannot differ
  // between the card and the dialog it opens.
  function _planBriefing() {
    try {
      if (typeof window !== 'undefined' && typeof window.atComposePreStartBriefing === 'function') {
        return window.atComposePreStartBriefing() || null;
      }
    } catch (_) { /* dashboard-only boot → the card states what it has */ }
    return null;
  }

  function _planRowsList(b) {
    if (!b) return [];
    var out = [];
    function add(label, val) { if (val) out.push({ label: label, val: val }); }
    add(_t('widget.tripRoute.planStart', 'Planned departure'), b.plannedStartMs ? _fmtMoment(b.plannedStartMs) : '');
    add(_t('widget.tripRoute.planReturn', 'Planned return'), b.plannedReturnMs ? _fmtMoment(b.plannedReturnMs) : '');
    if (b.recommendedStartMs) add(_t('widget.tripRoute.planRecStart', 'Recommended start'), _fmtMoment(b.recommendedStartMs));
    add(_t('widget.tripRoute.planDuration', 'Duration'), b.durationLabel);
    add(_t('widget.tripRoute.planPace', 'Suggested pace'), b.paceLabel);
    return out;
  }

  // The line the route is, as points the projection can draw: the route's own
  // geometry when it has one, else the located stops (never a fabricated leg).
  function _planPoints(data) {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    var chain = [];
    for (var i = 0; i < wps.length; i++) {
      var w = wps[i];
      if (w && typeof w.lat === 'number' && typeof w.lon === 'number'
          && isFinite(w.lat) && isFinite(w.lon)) chain.push({ lat: w.lat, lon: w.lon });
    }
    if (RH && typeof RH.routeLinePoints === 'function') {
      try {
        var line = RH.routeLinePoints(data, chain, 400);
        if (Array.isArray(line) && line.length >= 2) return line;
      } catch (_) { /* fall through to the stop chain */ }
    }
    return chain;
  }

  function _planPois(points) {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (!RH || typeof RH.routePoisNearby !== 'function') return [];
    if (!Array.isArray(points) || points.length < 2) return [];
    try { return RH.routePoisNearby(points) || []; } catch (_) { return []; }
  }

  /** Does the line have a SHAPE to draw? Two stops at one point project to a
   *  single dot (a round trip whose waypoints repeat, a start/return pair): the
   *  sketch then drew `M91 16 L91 16` — a flat line claiming a route. ~11 m of
   *  extent is the floor; below it the dialog says so and offers the map. */
  function _planSketchUsable(points) {
    if (!Array.isArray(points) || points.length < 2) return false;
    var minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (var i = 0; i < points.length; i++) {
      var p = points[i] || {};
      if (typeof p.lat !== 'number' || typeof p.lon !== 'number' || !isFinite(p.lat) || !isFinite(p.lon)) continue;
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    if (!isFinite(minLat) || !isFinite(minLon)) return false;
    return (maxLat - minLat) > 1e-4 || (maxLon - minLon) > 1e-4;
  }

  function _planProfile(data) {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (!RH || typeof RH.routeElevationProfile !== 'function') return null;
    try { return RH.routeElevationProfile(data) || null; } catch (_) { return null; }
  }

  /** THE ELEVATION CHIP IS THE CHART'S OWN DOOR (user report 2026-12-12:
   *  "tapping here [the Elevation chip] should do the same as tapping [the
   *  chart]"). The card's sparkline opens the INTERACTIVE profile
   *  (`ElevationProfile.openProfileDialog`), so the chip lands on that same
   *  surface instead of the briefing, which put the figures one modal away from
   *  the chart they describe. The fallbacks are the Elevation card's own: the
   *  widget's full panel, then the inspector. A press that opens nothing
   *  announces nothing. */
  function _openProfileDoor(data) {
    var profile = _planProfile(data);
    var EP = (typeof window !== 'undefined') ? window.ElevationProfile : null;
    var totalKm = (profile && typeof profile.distance === 'number' && profile.distance > 0)
      ? profile.distance
      : (Number(data && data.distance) || 0);
    try {
      if (EP && typeof EP.openProfileDialog === 'function' && profile
          && Array.isArray(profile.points) && profile.points.length >= 2) {
        var stops = (totalKm > 0 && typeof EP.stopsAlongRoute === 'function')
          ? (EP.stopsAlongRoute(data, profile.points, totalKm) || []) : [];
        var cursorKm = (typeof EP.gpsCursorKm === 'function') ? EP.gpsCursorKm(data) : null;
        var opened = EP.openProfileDialog({
          pts: profile.points,
          totalKm: totalKm,
          stops: stops,
          routeName: _routeName(data) || '',
          initialKm: (cursorKm != null && cursorKm > 0) ? cursorKm : 0,
          title: _t('widget.tripRoute.detail.elevation', 'Elevation')
        });
        if (opened) return true;
      }
    } catch (_) { /* fall through to the panel seams */ }
    try {
      if (typeof window.globalOpenWidgetFullPanel === 'function'
          && window.globalOpenWidgetFullPanel('ElevationProfile')) return true;
    } catch (_) { /* fall through */ }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        window.globalRightInspector.mountPanel('ElevationProfileFull');
        return true;
      }
    } catch (_) { /* no elevation surface on this shell */ }
    return false;
  }

  // The stop times are the itinerary schedule's own (the plan the timeline
  // renders), matched by waypoint id, then index, then name — never re-derived.
  function _planSchedule() {
    try {
      var TIS = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
      if (TIS && typeof TIS.readTripItinerarySchedule === 'function') {
        return TIS.readTripItinerarySchedule() || null;
      }
    } catch (_) { /* no schedule module — the stop rows keep their other facts */ }
    return null;
  }

  function _planStopTime(sched, wp, i) {
    if (!sched || !Array.isArray(sched.stops)) return '';
    var id = 'wp-' + i;
    var nm = (wp && wp.name) ? String(wp.name).trim().toLowerCase() : '';
    var hit = null;
    for (var s = 0; s < sched.stops.length; s++) {
      var st = sched.stops[s];
      if (!st) continue;
      if (String(st.waypointId || '') === id
          || (typeof st.index === 'number' && st.index === i)) { hit = st; break; }
    }
    if (!hit && nm) {
      for (var k = 0; k < sched.stops.length; k++) {
        var st2 = sched.stops[k];
        if (st2 && String(st2.name || '').trim().toLowerCase() === nm) { hit = st2; break; }
      }
    }
    if (!hit) return '';
    var v = hit.plannedArrivalAt || hit.plannedDepartureAt || '';
    if (!v) return '';
    var ms = Date.parse(v);
    if (isFinite(ms)) {
      try { return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (_) {}
    }
    return String(v);
  }

  // The checks the trip is still waiting on, by NAME. The card's Next row says
  // only the first pending one; a briefing that hid the rest would make the user
  // hunt for them (user request: "Weather warnings to review etc.").
  function _planPendingChecks() {
    var out = [];
    try {
      if (typeof window === 'undefined' || typeof window.atBuildTripChecks !== 'function') return out;
      var cs = (typeof window.atLoadConfirmState === 'function') ? (window.atLoadConfirmState() || {}) : {};
      var checks = window.atBuildTripChecks(cs) || [];
      for (var i = 0; i < checks.length; i++) {
        var c = checks[i];
        if (!c || c.applicable === false || c.na || c.done) continue;
        var label = _t(c.key || '', c.fb || '');
        // A check states its own variables ("Meals to confirm · {n} servings
        // planned" → "… · 3 servings planned"). Printing the label without them
        // showed a raw `{n}` in the briefing (user report).
        if (label && c.vars && typeof c.vars === 'object') {
          for (var vk in c.vars) {
            if (Object.prototype.hasOwnProperty.call(c.vars, vk)) {
              label = String(label).split('{' + vk + '}').join(String(c.vars[vk]));
            }
          }
        }
        if (label) out.push(String(label));
      }
    } catch (_) { out = []; }
    return out;
  }

  function _planChip(label, section, ico, count) {
    var n = (typeof count === 'number' && isFinite(count) && count > 0) ? Math.floor(count) : 0;
    return '<button type="button" class="tr-plan-chip" data-tr-plan-open="' + _esc(section) + '">'
      + '<span class="tr-plan-chip-ico" aria-hidden="true">' + (ico || '') + '</span>'
      + '<span class="tr-plan-chip-lbl">' + _esc(label) + (n ? ' <span class="tr-plan-chip-count">' + n + '</span>' : '') + '</span></button>';
  }

  /** Only the doors that have something behind them: a chip for an empty
   *  section is a promise the card cannot keep. */
  function _planChipsHtml(data) {
    var points = _planPoints(data);
    var ICON = (typeof window !== 'undefined' && window.UL_ICONS) ? window.UL_ICONS : {};
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    var hasSteps = false;
    try {
      var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (RH && typeof RH.routeSteps === 'function') hasSteps = ((RH.routeSteps(data) || []).length > 0);
    } catch (_) { hasSteps = false; }
    var chips = [];
    if (points.length >= 2) {
      chips.push(_planChip(_t('widget.tripRoute.detail.chipRoute', 'Route'), 'map', ICON.svgRoute || ICON.svgMap || ''));
    }
    if (_planProfile(data)) {
      chips.push(_planChip(_t('widget.tripRoute.detail.chipElevation', 'Elevation'), 'elev', ICON.svgMountain || ''));
    }
    if (wps.length >= 2 && hasSteps) {
      chips.push(_planChip(_t('widget.tripRoute.detail.chipStops', 'Stops'), 'stops', ICON.svgPin || ''));
    }
    var poisCount = _planPois(points).length;
    if (poisCount) {
      chips.push(_planChip(_t('widget.tripRoute.detail.chipNearby', 'Nearby'), 'poi', ICON.svgCompass || '', poisCount));
    }
    if (!chips.length) return '';
    return '<div class="tr-plan-chips">' + chips.join('') + '</div>';
  }

  // ONE line of measured figures where the strip used to spend two tiles (user
  // direction 2026-12-04: "less height"). Only what was measured: a route with
  // no located stop has no length, so it is left out instead of read as "0,0
  // km" — the strip's own rule, at a tenth of the height.
  function _planSummaryHtml(data) {
    var stats = _computeStats(data || {});
    var parts = [];
    if (stats && typeof stats.dist === 'number' && isFinite(stats.dist) && stats.dist > 0) {
      parts.push(_fmtDist(stats.dist));
    }
    if (stats && stats.duration) parts.push(_durationCell(data, stats).text);
    if (stats && stats.ascent) parts.push('+' + _fmtElev(stats.ascent));
    if (!parts.length) return '';
    return '<div class="tr-plan-sum">' + _esc(parts.join(' \u00b7 ')) + '</div>';
  }

  function _preStartHtml(b, data) {
    var rows = _planRowsList(b);
    var chips = _planChipsHtml(data || {});
    if (!rows.length && !chips) return '';
    var title = _t('widget.tripRoute.planTitle', 'Before you go');
    var rowAria = _t('widget.tripRoute.detail.rowAria', '{label}: {val}. Open details.');
    var cells = '';
    for (var i = 0; i < rows.length; i++) {
      var aria = rowAria.replace('{label}', rows[i].label).replace('{val}', rows[i].val);
      var wide = String(rows[i].val || '').length > 22;
      cells += '<button type="button" class="tr-plan-cell' + (wide ? ' tr-plan-cell--wide' : '')
        + '" data-tr-plan-open="timing" aria-label="' + _esc(aria) + '">'
        + '<span class="tr-plan-lbl">' + _esc(rows[i].label) + '</span>'
        + '<span class="tr-plan-val">' + _esc(rows[i].val) + '</span>'
        + '</button>';
    }
    return '<div class="tr-plan" role="group" aria-label="' + _esc(title) + '">'
      + '<div class="tr-plan-head">' + _esc(title) + '</div>'
      + _planSummaryHtml(data) + '<div class="tr-plan-grid">' + cells + '</div>'
      + chips + '</div>';
  }

  // ── The briefing dialog ───────────────────────────────────────────────
  // One body for every door; the door only says where to land. Every section is
  // rendered from the same data the card read, and an empty section says so
  // instead of disappearing (a chip that opens nothing is a dead end).
  function _briefH(id, text) {
    return '<h3 class="tr-brief-h" id="tr-brief-' + id + '" tabindex="-1">' + _esc(text) + '</h3>';
  }

  function _briefHtml(data, briefing) {
    var stats = _computeStats(data || {});
    var points = _planPoints(data);
    var profile = _planProfile(data);
    var pois = _planPois(points);
    var wps = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
    var sched = _planSchedule();
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    // No navigation handoff in the dialog: its own Step-by-step section IS the
    // list, so a second door to a map app would be the same trip twice.
    var h = '<div class="tr-brief">';

    // The route's own figures, in one line: the dialog never opens without
    // saying which trip it is about.
    var figs = [];
    if (stats && stats.dist) figs.push(_fmtDist(stats.dist));
    if (stats && stats.duration) figs.push(_durationCell(data, stats).text);
    if (stats && stats.ascent) figs.push('+' + _fmtElev(stats.ascent));
    if (stats && stats.descent) figs.push('-' + _fmtElev(stats.descent));
    if (figs.length) h += '<div class="tr-brief-sum">' + _esc(figs.join(' \u00b7 ')) + '</div>';

    // 1. Timing — the plan lines, plus how far through the checks the trip is.
    var rows = _planRowsList(briefing);
    h += '<section class="tr-brief-sec" data-tr-brief-sec="timing">'
      + _briefH('timing', _t('widget.tripRoute.detail.timing', 'Timing'));
    if (rows.length) {
      h += '<div class="tr-brief-rows">';
      for (var i = 0; i < rows.length; i++) {
        h += '<div class="tr-brief-row"><span class="tr-brief-k">' + _esc(rows[i].label)
          + '</span><span class="tr-brief-v">' + _esc(rows[i].val) + '</span></div>';
      }
      h += '</div>';
    } else {
      h += '<div class="tr-brief-empty">'
        + _esc(_t('widget.tripRoute.detail.noTiming', 'No departure time on this trip yet.')) + '</div>';
    }
    if (briefing && briefing.checksTotal) {
      var prog = _t('widget.tripRoute.detail.checksProgress', '{done} of {total} checks done')
        .replace('{done}', String(briefing.checksDone || 0))
        .replace('{total}', String(briefing.checksTotal));
      h += '<div class="tr-brief-note">' + _esc(prog) + '</div>';
    }
    var pending = _planPendingChecks();
    if (pending.length) {
      h += '<div class="tr-brief-rows">';
      for (var pc = 0; pc < pending.length; pc++) {
        h += '<div class="tr-brief-check"><span class="tr-brief-check-dot" aria-hidden="true"></span>'
          + '<span>' + _esc(pending[pc]) + '</span></div>';
      }
      h += '</div>';
    }
    h += '</section>';

    // 2. The route's shape — a projection of the line, never a tile map: the
    //    dialog must open on a train with no map provider, and the full Leaflet
    //    map is one button away (the same panel the card's Map button opens).
    if (points.length >= 2) {
      var svg = null;
      try {
        if (RH && typeof RH.projectRouteSvg === 'function' && _planSketchUsable(points)) {
          svg = RH.projectRouteSvg(points, { width: 320, height: 170, pad: 16, aspect: 'meet' });
        }
      } catch (_) { svg = null; }
      if (!svg || svg.empty || !svg.pathD) {
        // No shape to draw (one point), but the door to the map still stands.
        svg = null;
        h += '<section class="tr-brief-sec" data-tr-brief-sec="map">'
          + _briefH('map', _t('widget.tripRoute.detail.routeShape', 'Route shape'))
          + '<div class="tr-brief-empty">'
          + _esc(_t('widget.tripRoute.detail.sketchFlat', 'The stops sit at one point, so there is no line to draw — open the map for the area around them.'))
          + '</div>'
          + '<button type="button" class="tr-brief-btn" data-tr-brief-map>'
          + _esc(_t('widget.tripRoute.detail.openMap', 'Open the full map')) + '</button>'
          + '</section>';
      }
      if (svg) {
        h += '<section class="tr-brief-sec" data-tr-brief-sec="map">'
          + _briefH('map', _t('widget.tripRoute.detail.routeShape', 'Route shape'))
          + '<div class="tr-brief-sketch">'
          + '<svg viewBox="0 0 320 170" role="img" aria-label="'
          + _esc(_t('widget.tripRoute.detail.sketchAlt', 'Sketch of the route line')) + '">'
          + '<path class="tr-brief-line" d="' + svg.pathD + '" fill="none" stroke="currentColor"'
          + ' stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></path>'
          + (svg.start ? '<circle class="tr-brief-dot tr-brief-dot--start" cx="'
            + svg.start.x.toFixed(1) + '" cy="' + svg.start.y.toFixed(1) + '" r="5"></circle>' : '')
          + (svg.end ? '<circle class="tr-brief-dot tr-brief-dot--end" cx="'
            + svg.end.x.toFixed(1) + '" cy="' + svg.end.y.toFixed(1) + '" r="5"></circle>' : '')
          + '</svg></div>'
          + '<button type="button" class="tr-brief-btn" data-tr-brief-map>'
          + _esc(_t('widget.tripRoute.detail.openMap', 'Open the full map')) + '</button>'
          + '</section>';
      }
    }

    // 3. Step by step — the shared step renderer, so a detour reads the same
    //    here as in the saved-routes panel and the full Trip Route panel.
    var stepsHtml = '';
    try {
      if (RH && typeof RH.routeStepsHtml === 'function') {
        stepsHtml = RH.routeStepsHtml(data, { prefix: 'tr-brief-step' }) || '';
      }
    } catch (_) { stepsHtml = ''; }
    h += '<section class="tr-brief-sec" data-tr-brief-sec="steps">'
      + _briefH('steps', _t('widget.tripRoute.detail.steps', 'Step by step'))
      + (stepsHtml || ('<div class="tr-brief-empty">'
        + _esc(_t('widget.tripRoute.detail.noSteps', 'No turn-by-turn directions for this route.')) + '</div>'))
      + '</section>';

    // 4. Elevation — the profile's own figures, and its full chart on request
    //    (ElevationProfile owns that dialog: one profile surface, not two).
    h += '<section class="tr-brief-sec" data-tr-brief-sec="elev">'
      + _briefH('elev', _t('widget.tripRoute.detail.elevation', 'Elevation'));
    if (profile) {
      var fmtM = function (m) {
        return (typeof m === 'number' && isFinite(m)) ? Math.round(m).toLocaleString() + ' m' : '--';
      };
      var elevFigs = [
        [_t('widget.tripRoute.detail.ascent', 'Ascent'), '+' + fmtM(profile.ascent)],
        [_t('widget.tripRoute.detail.descent', 'Descent'), '-' + fmtM(profile.descent)],
        [_t('widget.tripRoute.detail.high', 'High point'), fmtM(profile.max)],
        [_t('widget.tripRoute.detail.low', 'Low point'), fmtM(profile.min)]
      ];
      h += '<div class="tr-brief-figs">';
      for (var ef = 0; ef < elevFigs.length; ef++) {
        h += '<div class="tr-brief-fig"><div class="tr-brief-fig-val">' + _esc(elevFigs[ef][1])
          + '</div><div class="tr-brief-fig-lbl">' + _esc(elevFigs[ef][0]) + '</div></div>';
      }
      h += '</div>';
      h += '<button type="button" class="tr-brief-btn" data-tr-brief-profile>'
        + _esc(_t('widget.tripRoute.detail.openProfile', 'Open the elevation profile')) + '</button>';
    } else {
      h += '<div class="tr-brief-empty">'
        + _esc(_t('widget.tripRoute.detail.noElevation', 'This route carries no elevation data.')) + '</div>';
    }
    h += '</section>';

    // 5. Stops — where the plan puts you, how far along and at what time.
    if (wps.length) {
      h += '<section class="tr-brief-sec" data-tr-brief-sec="stops">'
        + _briefH('stops', _t('widget.tripRoute.detail.stops', 'Stops'))
        + '<ol class="tr-brief-stops">';
      for (var s = 0; s < wps.length; s++) {
        var wp = wps[s] || {};
        var name = _wpLabel(wp) || ('#' + (s + 1));
        var meta = [];
        var legKm = (stats && Array.isArray(stats.legs)) ? stats.legs[s] : null;
        if (typeof legKm === 'number' && isFinite(legKm) && legKm > 0) meta.push(_fmtDist(legKm));
        var el = Number(wp.elev != null ? wp.elev : wp.elevation);
        if (isFinite(el)) meta.push(Math.round(el).toLocaleString() + ' m');
        var tt = _planStopTime(sched, wp, s);
        if (tt) meta.push(tt);
        h += '<li class="tr-brief-stop">'
          + '<span class="tr-brief-stop-num" aria-hidden="true">' + (s + 1) + '</span>'
          + '<span class="tr-brief-stop-name">' + _esc(name) + '</span>'
          + (meta.length ? '<span class="tr-brief-stop-meta">' + _esc(meta.join(' \u00b7 ')) + '</span>' : '')
          + '</li>';
      }
      h += '</ol></section>';
    }

    // 6. Places nearby — the saved POIs within the shared radius of the LINE,
    //    each stating its own distance (the rule routePoisNearby owns).
    h += '<section class="tr-brief-sec" data-tr-brief-sec="poi">'
      + _briefH('poi', _t('widget.tripRoute.detail.nearby', 'Places nearby'));
    if (pois.length) {
      var poiRows = '';
      for (var p = 0; p < pois.length; p++) {
        var hit = pois[p] || {};
        var pname = String(hit.name || (hit.poi && hit.poi.name) || '').trim();
        if (!pname) continue;
        var rk = Number(hit.routeKm);
        poiRows += '<li class="tr-brief-poi"><span class="tr-brief-poi-name">' + _esc(pname) + '</span>'
          + (isFinite(rk)
            ? '<span class="tr-brief-poi-km">'
              + _esc(_t('widget.tripRoute.detail.poiFromRoute', '{km} km from the route').replace('{km}', rk.toFixed(1)))
              + '</span>'
            : '')
          + '</li>';
      }
      h += poiRows
        ? '<ul class="tr-brief-pois">' + poiRows + '</ul>'
        : '<div class="tr-brief-empty">' + _esc(_t('widget.tripRoute.detail.noPoi', 'No saved places near this route.')) + '</div>';
    } else {
      h += '<div class="tr-brief-empty">'
        + _esc(_t('widget.tripRoute.detail.noPoi', 'No saved places near this route.')) + '</div>';
    }
    h += '</section>';

    return h + '</div>';
  }

  function _openBrief(data, briefing, section) {
    if (typeof window === 'undefined' || typeof window.globalShowSharedModal !== 'function') return false;
    var body = '';
    try { body = _briefHtml(data, briefing); } catch (_) { body = ''; }
    if (!body) return false;
    var overlay = null;
    try {
      overlay = window.globalShowSharedModal({
        id: 'tr-trip-briefing',
        title: _t('widget.tripRoute.detail.title', 'Trip briefing'),
        bodyHtml: body
      });
    } catch (_) { return false; }
    if (!overlay || typeof overlay.querySelector !== 'function') return true;
    // The map door hands over to the full panel (the card's own Map button), so
    // there is one map surface, not a second one with fewer controls.
    var mapBtn = overlay.querySelector('[data-tr-brief-map]');
    if (mapBtn && typeof mapBtn.addEventListener === 'function') {
      mapBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        if (typeof window.globalCloseSharedModal === 'function') {
          try { window.globalCloseSharedModal('tr-trip-briefing'); } catch (_) {}
        }
        _openTripMapModal(data);
      });
    }
    var profBtn = overlay.querySelector('[data-tr-brief-profile]');
    if (profBtn && typeof profBtn.addEventListener === 'function') {
      profBtn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        // ONE door for the profile (see `_openProfileDoor`): the button inside
        // the briefing opens exactly what the chip and the sparkline open.
        _openProfileDoor(data);
      });
    }
    // Land where the door said: a chip that opens the top of the dialog makes
    // the user find the section they asked for.
    // THE STOPS CHIP IS THE DIRECTIONS DOOR (user report 2026-12-12: "tapping
    // here should show a dialog with the step by step info"). The chip is drawn
    // only when the route HAS turn-by-turn steps, so that is what its press must
    // land on; the stops list stays one section below it, for whoever wants it.
    var landOn = String(section || 'timing');
    if (landOn === 'stops') {
      var stepsHead = null;
      try { stepsHead = overlay.querySelector('#tr-brief-steps'); } catch (_) { stepsHead = null; }
      if (stepsHead) landOn = 'steps';
    }
    var target = null;
    try { target = overlay.querySelector('#tr-brief-' + landOn); } catch (_) { target = null; }
    if (target) {
      if (typeof target.scrollIntoView === 'function') {
        try { target.scrollIntoView({ block: 'start' }); } catch (_) {}
      }
      if (typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch (_) {}
      }
    }
    // Elevation chip should also surface the full profile chart.
    if (String(section || '') === 'elev' && profBtn && typeof profBtn.click === 'function') {
      try { profBtn.click(); } catch (_) { /* best-effort */ }
    }
    return true;
  }

  function _buildBody(slotEl, data, opts, state) {
    opts = opts || {};
    // Before start there is no progress to report: the plan takes its place.
    // A host without the briefing (dashboard-only boot) keeps the old card.
    var briefing = _planBriefing();
    var preStart = !!(briefing && briefing.beforeStart);
    var stats = _computeStats(data);
    var name = _routeName(data);
    var wps = data.waypoints || [];
    var mode = _modeMeta(data.transportMode);
    // On trail = the trip is running. Only then does the card state the
    // CURRENT LEG and offer a check-in; off trail it stays the read-only route
    // card (docs/active-trip-on-trail-timeline-audit.md §6.4).
    var onTrail = false;
    try {
      onTrail = (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function')
        ? window.atDeriveTripState() === 'active' : false;
    } catch (_) { onTrail = false; }
    var modeHtml = mode.label
      ? '<div class="tr-stat tr-stat--mode" title="' + _esc(_t('widget.tripRoute.transportMode', 'Transport mode')) + '">'
        + '<div class="tr-stat-val tr-stat-mode-val">' + _esc(mode.emoji) + ' ' + _esc(mode.label) + '</div>'
        + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.mode', 'Mode')) + '</div>'
        + '</div>'
      : '';
    var startOnlyHtml = '';
    // Start-only mode (user request): an active trip has at least a start
    // point (the assembler returns a 1-waypoint list when no destination /
    // saved route exists) — show the origin pin + name instead of the
    // dead-end empty state.
    //
    // A start-only trip states each thing ONCE (user report: "we are repeating
    // info"). It has no route, so the stats strip printed "0,0 km" beside four
    // "--" cells and "1 waypoint" — three restatements of the same absence —
    // and the single waypoint pill named the same place the block below already
    // names. Both are omitted in this mode; the block IS the card's content.
    if (opts.startOnly && wps.length === 1) {
      var startLabel = _wpLabel(wps[0]) || data.startPoint || '';
      startOnlyHtml = '<div class="tr-startonly">'
        + '<span class="tr-startonly-lbl">📍 ' + _esc(_t('widget.tripRoute.startOnly', 'Trip start')) + '</span>'
        + '<span class="tr-startonly-name">' + _esc(startLabel) + '</span>'
        + '<span class="tr-startonly-desc">' + _esc(_t('widget.tripRoute.startOnlyDesc', 'Set a destination to calculate and display the full route.')) + '</span>'
        + '</div>';
    }
    var mapPlaceholder = '';
    if (!opts.startOnly) {
      mapPlaceholder = '<div class="tr-map-placeholder" id="tr-map-placeholder">🗺️ ' + _esc(_t('widget.tripRoute.mapLoading', 'Loading map…')) + '</div>';
    }
    var timingHtml = '';
    if (!opts.startOnly) {
      try {
        var _td = _readDraftForRoute();
        var _sMs = 0, _eMs = 0;
        if (_td && _td.startDate) { var _sd2 = new Date(_td.startDate); if (!isNaN(_sd2.getTime())) _sMs = _sd2.getTime(); }
        if (_td && (_td.endDate || _td.end)) { var _ed2 = new Date(_td.endDate || _td.end); if (!isNaN(_ed2.getTime())) _eMs = _ed2.getTime(); }
        var _sLabel = '', _eLabel = '';
        var _fmtT = function(ms){ try { return new Date(ms).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}); } catch(_){ return ''; } };
        var _fmtSched = function(v){ var _sv=(v==null)?'':String(v).trim(); if(!_sv) return ''; var _d=new Date(_sv); if(!isNaN(_d.getTime())){ try { return _d.toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}); } catch(_){} } var _m=/^(\d{1,2}):(\d{2})/.exec(_sv); return _m?((_m[1].length===1?'0':'')+_m[1]+':'+_m[2]):''; };
        try {
          var _sched = (_td && _td.itinerarySchedule && typeof _td.itinerarySchedule === 'object' && !Array.isArray(_td.itinerarySchedule)) ? _td.itinerarySchedule : null;
          var _stops = (_sched && Array.isArray(_sched.stops)) ? _sched.stops : [];
          for (var _si = 0; _si < _stops.length; _si++) {
            var _ss = _stops[_si]; if (!_ss) continue;
            if (!_sLabel && _ss.plannedDepartureAt && (_ss.kind === 'start' || _ss.index === 0 || String(_ss.waypointId||'') === 'wp-0')) _sLabel = _fmtSched(_ss.plannedDepartureAt);
            if (!_eLabel && (_ss.kind === 'return' || _ss.kind === 'destination') && (_ss.plannedArrivalAt || _ss.plannedDepartureAt)) {
              _eLabel = _fmtSched(_ss.plannedArrivalAt || _ss.plannedDepartureAt);
            }
          }
          if (!_sLabel) { for (var _sj = 0; _sj < _stops.length; _sj++) { var _ss2 = _stops[_sj]; if (_ss2 && _ss2.plannedDepartureAt) { _sLabel = _fmtSched(_ss2.plannedDepartureAt); break; } } }
          // The reverse fallback must not hand back the START stop: an
          // origin-only trip's plan has one stop, so its departure was being
          // printed as "planned return: <same time as start>" — a return that
          // is the same instant as departure is the same event, not a plan.
          if (!_eLabel) { for (var _sk = _stops.length - 1; _sk >= 0; _sk--) { var _ss3 = _stops[_sk]; if (!_ss3 || _ss3.kind === 'start' || _ss3.index === 0) continue; if (_ss3.plannedArrivalAt || _ss3.plannedDepartureAt) { _eLabel = _fmtSched(_ss3.plannedArrivalAt || _ss3.plannedDepartureAt); break; } } }
        } catch (_) {}
        // ONE planned return (user report 2026-11-17): the trip's end is the
        // designer's `tdTripEndDate` — the SAME owner the Active Trip window
        // and timeline state. The itinerary schedule is a DERIVED cache and
        // can be stale: the reported overnight plan read "Return: 17 Nov,
        // 14:48" (the schedule's destination arrival) beside a window ending
        // 18 Nov 08:23. A legacy start + durationDays * 24h return had the
        // same problem. The canonical end wins whenever the plan is sized;
        // the schedule stays the fallback for a draft that cannot size one.
        try {
          var _canonEndMs = 0;
          if (typeof window !== 'undefined' && typeof window.tdTripEndDate === 'function') {
            var _ce = window.tdTripEndDate(_td);
            // Duck-typed for the same reason as ActiveTripView's atTripEndMs:
            // a Date from another realm fails `instanceof Date`.
            if (_ce && typeof _ce.getTime === 'function' && !isNaN(_ce.getTime())) _canonEndMs = _ce.getTime();
          }
          if (_canonEndMs) _eLabel = _fmtT(_canonEndMs);
        } catch (_) { /* the schedule's answer still stands */ }
        if (!_sLabel && _sMs) _sLabel = _fmtT(_sMs);
        if (!_eLabel && _eMs) _eLabel = _fmtT(_eMs);
        // A "return" that reads exactly like the start is not a separate plan.
        if (_eLabel && _sLabel && _eLabel === _sLabel) _eLabel = '';
        // On trail the line answers "how long am I out, and when do I get back"
        // — the plan is one panel away. The ETA is the pace actually being
        // walked (km done over time out), not the plan's finishing time.
        var _liveParts = [];
        if (onTrail) {
          var _pm = null;
          try { _pm = _progressModel(data, stats, state); } catch (_) { _pm = null; }
          if (_pm && _pm.elapsedSec > 0) {
            _liveParts.push(_t('widget.tripRoute.posElapsed', '{time} on trail')
              .replace('{time}', _fmtDur(_pm.elapsedSec)));
            var _etaMs = 0;
            if (_pm.km > 0 && _pm.dist > 0 && _pm.elapsedSec > 0) {
              var _kph = _pm.km / (_pm.elapsedSec / 3600);
              if (isFinite(_kph) && _kph > 0) {
                _etaMs = _pm.nowMs + Math.round(((_pm.dist - _pm.km) / _kph) * 3600000);
              }
            }
            if (!_etaMs && _eMs) _etaMs = _eMs;
            var _etaLbl = _etaMs > 0 ? _fmtT(_etaMs) : '';
            if (_etaLbl) {
              _liveParts.push(_t('widget.tripRoute.eta', 'ETA {time}').replace('{time}', _etaLbl));
            }
          }
        }
        if (_liveParts.length) {
          timingHtml = '<div class="tr-timing">'
            + _liveParts.map(function (x) { return '<span class="tr-timing-item">' + _esc(x) + '</span>'; }).join('') + '</div>';
        } else if (_sLabel || _eLabel) {
          var parts = [];
          if (_sLabel) parts.push({ k: _t('widget.activeTrip.route.plannedStartShort', 'Start'), v: _sLabel });
          if (_eLabel) parts.push({ k: _t('widget.activeTrip.route.plannedReturnShort', 'Return'), v: _eLabel });
          if (parts.length) {
            timingHtml = '<div class="tr-timing">'
              + parts.map(function (p) {
                return '<span class="tr-timing-item"><span class="tr-timing-k">' + _esc(p.k)
                  + '</span><span class="tr-timing-v">' + _esc(p.v) + '</span></span>';
              }).join('') + '</div>';
          }
        }
      } catch (_) {}
    }
    var body = ''
      + '<div class="tr-body">'
      + '<div class="tr-map-wrap">'
      + '<div class="tr-map-stack">'
      + _mapPreviewHostHtml()
      + mapPlaceholder
      + '</div>'
      + _mapOpenHtml(data)
      + '</div>'
      // The pre-departure card states the route in ONE line (see
      // `_planSummaryHtml`); the two-tile strip is the on-trail card's, where
      // the leg being walked is the fact that matters.
      + (opts.startOnly ? '' : (preStart ? '' : _statsStripHtml(stats, modeHtml, data, state, onTrail)))
      + (opts.startOnly || preStart ? '' : timingHtml)
      + startOnlyHtml
      // READ-ONLY CARD (docs/active-trip-on-trail-timeline-audit.md §6.4).
      // The dashboard card states the route, its honest stats and ONE progress
      // line; tapping it opens the operator surfaces. Check-in, breaks,
      // resupply marks and the waypoint pills live in the Active Trip route
      // pane and the Trip Route full panel — one operator per context, so a
      // reader can never complete the same trip in three places and see three
      // answers. The completion line went with them: completion is stated by
      // the card/chronology, from the same projection this line formats.
      + (opts.startOnly ? '' : (preStart ? _preStartHtml(briefing, data) : (_progressRowHtml(data, stats, state) + _checkinCtaHtml(data, state, onTrail))))
      + '</div>';
    return { body: body, name: name, stats: stats };
  }

  // The collapsed row's one-line summary. Same rule as the strip: a route with
  // no located stop has no length, so it is left out instead of read as "0,0
  // km"; the waypoint count is a fact either way.
  function _miniSubStats(stats, state) {
    var parts = [];
    if (stats && typeof stats.dist === 'number' && isFinite(stats.dist) && stats.dist > 0) {
      parts.push(_fmtDist(stats.dist));
    }
    if (stats && stats.count) parts.push(stats.count + ' ' + _t('widget.tripRoute.waypoints', 'Stops'));
    if (state && state.done) parts.push(state.done + '/' + state.total);
    return parts.join(' · ');
  }

  function _renderPopulated(slotEl, props, data, opts) {
    opts = opts || {};
    var name = _routeName(data);
    var stats = _computeStats(data);
    // "Where are we on this route" — the check-in pointer, resolved once and
    // handed to the pills, the mini preview and the map markers so all three
    // name the same waypoint.
    var state = _checkinState(data);
    var h = window.BaseWidget.header('🗺️', _t('widget.title.tripRoute', 'Trip Route'), '', {
      titleId: 'trip-route-widget-title',
      i18nKey: 'widget.title.tripRoute'
    });
    var mini = '<div class="widget-mini-preview tr-mini-preview">'
      + '<div class="tr-mp-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</div>'
      + '<div class="tr-mp-txt">'
      + '<div class="tr-mp-name">' + _esc(name || (opts.startOnly
        ? _t('widget.tripRoute.startOnlyMiniName', 'Start set — no route yet')
        : _t('widget.title.tripRoute', 'Trip Route'))) + '</div>'
      + '<div class="tr-mp-sub" data-bind="tr-mp-sub">' + (opts.startOnly
        ? _esc(_t('widget.tripRoute.startOnlyMiniSub', '📍 Trip start set — add a destination'))
        : _esc(_miniSubStats(stats, state)))
      + '</div>'
      + '</div>'
      + '</div>';
    slotEl.innerHTML = '<style>' + TR_CSS + '</style>' + window.BaseWidget.container(
      h + mini + '<div class="tr-widget-root">' + _buildBody(slotEl, data, opts, state).body + '</div>',
      null,
      { labelledBy: 'trip-route-widget-title' }
    );
    _wire(slotEl, props, data, opts);
    _wireCheckinSync(slotEl, data);
    _wireProgressMarks(slotEl);
    // Deferred so the synchronous AT step-layout mini pass (which runs right
    // after mountProfile) has applied data-widget-state="mini" before we
    // decide — a card that is about to collapse must not boot Leaflet.
    try { setTimeout(function () { _ensureMap(slotEl, data, opts); }, 60); } catch (_) {
      _ensureMap(slotEl, data, opts);
    }
  }

  function _renderEmpty(slotEl, props) {
    var h = window.BaseWidget.header('🗺️', _t('widget.title.tripRoute', 'Trip Route'), null, {
      titleId: 'trip-route-widget-title',
      i18nKey: 'widget.title.tripRoute'
    });
    var mini = '<div class="widget-mini-preview tr-mini-preview">'
      + '<div class="tr-mp-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</div>'
      + '<div class="tr-mp-txt">'
      + '<div class="tr-mp-name">' + _esc(_t('widget.tripRoute.miniNoRoute', 'No route yet')) + '</div>'
      + '<div class="tr-mp-sub">' + _esc(_t('widget.tripRoute.emptyDesc', 'Pick a start & destination in the Trip Designer.')) + '</div>'
      + '</div>'
      + '</div>';
    slotEl.innerHTML = '<style>' + TR_CSS + '</style>' + window.BaseWidget.container(
      h + mini + '<div class="tr-widget-root"><div class="tr-empty">'
        + '<span class="tr-empty-ic" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMap || '') + '</span>'
        + '<div class="tr-empty-title">' + _esc(_t('widget.tripRoute.emptyTitle', 'No route loaded for this trip')) + '</div>'
        + '<div class="tr-empty-desc">' + _esc(_t('widget.tripRoute.emptyDesc', 'Add a saved route or pick start & destination in the Trip Designer to see the map here.')) + '</div>'
        + '<button type="button" class="tr-empty-cta" id="tr-empty-cta">✏️ ' + _esc(_t('widget.tripRoute.openDesigner', 'Open Trip Designer')) + '</button>'
        + '</div></div>',
      null,
      { labelledBy: 'trip-route-widget-title' }
    );
    var cta = slotEl.querySelector('#tr-empty-cta');
    if (cta && typeof cta.addEventListener === 'function') {
      cta.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        _openDesigner();
      });
    }
  }

  // Designer CTA — mirrors the AT canvas-head ← Trip Designer badge
  // (locked once the trip has started).
  function _openDesigner() {
    if (typeof window === 'undefined') return;
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_active_trip_confirm_state');
      var cs = raw ? JSON.parse(raw) : null;
      if (cs && cs.tripState === 'active') {
        if (typeof window.globalShowToast === 'function') {
          try { window.globalShowToast('🔒 ' + _t('widget.tripRoute.lockedToast', 'Trip has started — the itinerary is locked.'), 'warning'); } catch (_) {}
        }
        return;
      }
    } catch (_) {}
    // Route through the AT module's helper so shell globals (the
    // __tdEditActivePending edit flag + mode flip) stay owned by
    // ActiveTripView.mjs (window-namespace gate).
    try {
      if (typeof window.globalOpenTripDesignerEdit === 'function') {
        window.globalOpenTripDesignerEdit();
      } else if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    } catch (_) { /* best-effort */ }
  }

  // ── Map ────────────────────────────────────────────────────────────

  // ONE definition of a waypoint marker's icon, used for the initial draw and
  // for the live re-mark after a check-in (a second copy would drift).
  function _markerIconOpts(i, total, done, current, stacked, ordinal) {
    var type = _wpType(i, total);
    var cls = 'tr-marker'
      + (type === 'start' ? ' tr-marker--start' : (type === 'dest' ? ' tr-marker--dest' : ''))
      + (current ? ' tr-marker--active' : '');
    return {
      className: cls,
      // A checked-in waypoint shows the ✓ the check-in widget's list uses;
      // otherwise its ordinal.
      // THE STOP'S OWN NUMBER, not its position among the DRAWABLE stops. A
      // waypoint with no coordinates is still stop 2 in the list and in the
      // full panel, so dropping it must not renumber the destination to 2
      // (user report 2026-11-27: "here it shows waypoint 1 and 2, but there it
      // shows 1 and 3"). `ordinal` carries the waypoint's index in the trip.
      html: '<span>' + (done ? '\u2713' : (ordinal || (i + 1))) + '</span>',
      // Two stops can share a coordinate — a loop's return is its start — so
      // the second marker is nudged up-left instead of drawn exactly on top of
      // the first. The anchor moves with it, keeping the tip near the point.
      iconSize: [22, 22], iconAnchor: [11 + (stacked || 0) * 10, 22 + (stacked || 0) * 10]
    };
  }

  // Lazy Leaflet init — only when the widget is EXPANDED (the AT secondary
  // grid collapses to mini by default; a 0-height map would mis-fit). The
  // slot attribute is set by WidgetRegistry.setWidgetState; the wrapper
  // mirror (.widget[data-widget-state]) is set by the same call — check
  // both so a mount that is about to collapse never boots the map.
  function _ensureMap(slotEl, data, opts) {
    opts = opts || {};
    if (!slotEl || !data || !Array.isArray(data.waypoints) || data.waypoints.length < 1) return;
    // A route with fewer than two LOCATED stops still has a track when it was
    // calculated: the router's polyline is the shape, the stops are just
    // annotation (user report: the widget "loads the route but does not display
    // the calculated route"). For a derived-return out-and-back (no route
    // geometry), allow the two-point chain so markers/check-in stay visible.
    if (!opts.startOnly && data.waypoints.length < 2 && !_hasRouteGeometry(data) && !data._derivedReturnTrip) return;
    var host = slotEl.querySelector('.tr-map-host');
    if (!host) return;
    var isExpanded = !(slotEl.getAttribute && slotEl.getAttribute('data-widget-state') === 'mini');
    if (isExpanded && typeof slotEl.querySelector === 'function') {
      var wrapper = slotEl.querySelector('.widget');
      if (wrapper && wrapper.getAttribute && wrapper.getAttribute('data-widget-state') === 'mini') isExpanded = false;
    }
    if (!isExpanded) return;
    if (typeof window === 'undefined') return;
    if (!window.L) {
      if (window.mapLeaflet && typeof window.mapLeaflet.ensureLeaflet === 'function') {
        window.mapLeaflet.ensureLeaflet()
          .then(function () { _ensureMap(slotEl, data, opts); })
          .catch(function () { /* offline — keep the placeholder */ });
      }
      return;
    }
    try { _initMap(slotEl, data, opts); } catch (_) { /* best-effort — Leaflet partial */ }
  }

  /**
   * The drawn line of a LOOP, closed back to its origin. The rule is shared
   * (RouteUiHelpers.routeClosedLoopLatLngs) so this card and the Trip Route
   * panel cannot disagree about whether a loop's return leg is ahead.
   */
  function _closeLoopLine(data, line) {
    try {
      var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (!RH || typeof RH.routeClosedLoopLatLngs !== 'function') return line;
      return RH.routeClosedLoopLatLngs(data, line);
    } catch (_) { return line; }
  }


  function _initMap(slotEl, data, opts) {
    opts = opts || {};
    var host = slotEl.querySelector('.tr-map-host');
    if (!host) return;
    var stats = _computeStats(data);
    // Each drawable waypoint keeps the number it has in the TRIP's own list,
    // even when a sibling has no coordinates and cannot be drawn — the card and
    // the full panel number the same stop the same way.
    var wps = [];
    for (var wi = 0; wi < (data.waypoints || []).length; wi++) {
      var ww = data.waypoints[wi];
      if (!ww || typeof ww.lat !== 'number' || typeof ww.lon !== 'number') continue;
      var copy = {};
      for (var k in ww) { if (Object.prototype.hasOwnProperty.call(ww, k)) copy[k] = ww[k]; }
      copy._ord = wi + 1;
      wps.push(copy);
    }
    // The LINE is the calculated route's geometry when there is one; the stop
    // latlngs are only the fallback (and the marker anchors).
    var latlngs = wps.map(function (w) { return [w.lat, w.lon]; });
    var lineLatLngs = _closeLoopLine(data, _routeLineLatLngs(data, latlngs));
    if (wps.length < 2 && lineLatLngs.length < 2 && !opts.startOnly && !data._derivedReturnTrip) return;
    var placeholder = slotEl.querySelector('.tr-map-placeholder');
    if (placeholder && placeholder.parentNode) {
      try { placeholder.parentNode.removeChild(placeholder); } catch (_) {}
    }
    if (!host._trMap) {
      // Passive, matching every other canonical preview map: the shared
      // mapPreviewHtml box sets pointer-events:none, so pan/zoom gestures
      // can never reach the container. The pins stay tappable — Leaflet's own
      // `.leaflet-marker-icon.leaflet-interactive` rule re-enables
      // pointer-events on them — which is why the marker click handler below
      // (opens the bound popup + highlights the pill) is live, not dead code.
      // The waypoint pills are the second path to the same popup.
      var map = window.L.map(host, {
        zoomControl: false, attributionControl: true,
        dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
        boxZoom: false, keyboard: false, tap: false, touchZoom: false
      });
      // Same basemap the map panel uses (F11) — honours the user's tile
      // choice and stays inside the shared SW tile whitelist.
      if (window.mapLeaflet && typeof window.mapLeaflet.createBaseLayer === 'function') {
        window.mapLeaflet.createBaseLayer(window.L, window.mapLeaflet.activeTileId()).addTo(map);
      } else {
        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map);
      }
      // Start-only mode: a single route start has no polyline — the map
      // shows the origin pin alone (user request: at least use the start
      // point info instead of a dead empty state).
      // The line is the canonical route line, drawn through the shared track
      // seam (mapLeaflet.drawRouteTrack) so a LIVE trip shows the covered /
      // remaining split here exactly as the Trip Route panel does — this card
      // used to build one private solid polyline, so the trip's own map was the
      // one place the walked track was invisible. Fallback keeps the widget
      // self-contained before the bridge is loaded.
      var checkState = _checkinState(data);
      var resupplyTags = _resupplyTags(data);
      var coveredEndIdx = _coveredEndIndex(data, lineLatLngs, checkState);
      var track = null;
      var poly = null;
      if (lineLatLngs.length >= 2 && !(data && data._derivedReturnTrip && !_hasRouteGeometry(data))) {
        if (window.mapLeaflet && typeof window.mapLeaflet.drawRouteTrack === 'function') {
          track = window.mapLeaflet.drawRouteTrack(map, lineLatLngs, { weight: 3, coveredEndIndex: coveredEndIdx });
          poly = track ? (track.line || track.covered) : null;
        } else {
          poly = (window.mapLeaflet && typeof window.mapLeaflet.createRoutePolyline === 'function')
            ? window.mapLeaflet.createRoutePolyline(lineLatLngs, { weight: 3 })
            : window.L.polyline(lineLatLngs, { color: '#06b6d4', weight: 3, opacity: 0.9 });
          if (poly && typeof poly.addTo === 'function') poly.addTo(map);
        }
      }
      var markers = [];
      var markerOffsets = [];
      var seenAt = {};
      for (var si = 0; si < latlngs.length; si++) {
        var sk = Number(latlngs[si][0]).toFixed(5) + ',' + Number(latlngs[si][1]).toFixed(5);
        markerOffsets[si] = seenAt[sk] || 0;
        seenAt[sk] = markerOffsets[si] + 1;
      }
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      for (var i = 0; i < wps.length; i++) {
        var mid = _wpId(WC, wps[i], i);
        var mDone = !!(checkState && checkState.passed[mid]);
        var mCurrent = !!(checkState && checkState.currentId != null && checkState.currentId === mid);
        var m = window.L.marker(latlngs[i], {
          icon: window.L.divIcon(_markerIconOpts(i, wps.length, mDone, mCurrent, markerOffsets[i], wps[i] && wps[i]._ord)),
          riseOnHover: true
        }).addTo(map);
        m.bindPopup(_popupHtml(wps[i], i, wps.length, stats, checkState, resupplyTags), { closeButton: false });
        m.on('click', function (idx) {
          return function () { _setActivePill(slotEl, idx); };
        }(i));
        markers.push(m);
      }
      // Framed on the LINE, not on the stops: a calculated route that bulges
      // away from its stops must still be fully in view.
      var bounds = window.L.latLngBounds(lineLatLngs.length >= 2 ? lineLatLngs : latlngs);
      host._trMap = map;
      // The card grows when the widget expands or the inspector widens; the
      // one-shot invalidate below only covers the first paint, so the grid would
      // keep the size it measured while the card was small and leave a tile-less
      // strip (a black band) where it later grew.
      try {
        if (window.mapLeaflet && typeof window.mapLeaflet.watchResize === 'function') {
          window.mapLeaflet.watchResize(map, host);
        }
      } catch (_) {}
      host._trPolyline = poly;
      host._trTrack = track;
      host._trMarkers = markers;
      host._trMarkerOffsets = markerOffsets;
      host._trBounds = bounds;
      // Nearby saved places (user request): the card's map is the one place a
      // walker sees the route AND what is around it, so the pins ride here too.
      _drawRoutePois(host, lineLatLngs.length >= 2 ? lineLatLngs : latlngs, wps);
      _drawUserLocation(host);
      try {
        // `maxZoom` caps the frame (user report 2026-11-28: the preview was
        // zoomed to street level): a short route — or a round trip whose ends
        // share a point — asked fitBounds for the closest zoom it could give,
        // which showed two hundred metres of an 8 km day.
        if (lineLatLngs.length >= 2) {
          map.fitBounds(bounds, { padding: [28, 28], maxZoom: TR_MAP_MAX_FIT_ZOOM });
        } else {
          map.setView(latlngs[0], Math.min(15, TR_MAP_MAX_FIT_ZOOM));
        }
        // The box has no height until layout settles, and a fit run against a
        // zero-height container resolves to the maximum zoom it is allowed. The
        // size check therefore re-runs the SAME frame — invalidateSize alone
        // kept the over-zoom it had just measured.
        setTimeout(function () {
          try {
            map.invalidateSize();
            if (lineLatLngs.length >= 2) map.fitBounds(bounds, { padding: [28, 28], maxZoom: TR_MAP_MAX_FIT_ZOOM });
            else map.setView(latlngs[0], Math.min(15, TR_MAP_MAX_FIT_ZOOM));
          } catch (_) {}
        }, 60);
      } catch (_) {}
    } else {
      // Update in place (route swap after refresh while still expanded).
      try {
        var restate = _checkinState(data);
        var rWC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
        // The split belongs to the same refresh as the line: a check-in added
        // while the card was collapsed must grow the covered track on the next
        // mount, not on the one after it.
        var nextCovered = _coveredEndIndex(data, lineLatLngs, restate);
        if (host._trTrack && window.mapLeaflet && typeof window.mapLeaflet.updateRouteTrack === 'function') {
          host._trTrack = window.mapLeaflet.updateRouteTrack(host._trMap, host._trTrack, lineLatLngs,
            { weight: 3, coveredEndIndex: nextCovered });
          host._trPolyline = host._trTrack.line || host._trTrack.covered;
        } else if (host._trPolyline && typeof host._trPolyline.setLatLngs === 'function') {
          host._trPolyline.setLatLngs(lineLatLngs);
        }
        for (var mi = 0; mi < host._trMarkers.length && mi < wps.length; mi++) {
          var rid = _wpId(rWC, wps[mi], mi);
          host._trMarkers[mi].setLatLng(latlngs[mi]);
          host._trMarkers[mi].setIcon(window.L.divIcon(_markerIconOpts(mi, wps.length,
            !!(restate && restate.passed[rid]),
            !!(restate && restate.currentId != null && restate.currentId === rid),
            (host._trMarkerOffsets && host._trMarkerOffsets[mi]) || 0,
            wps[mi] && wps[mi]._ord)));
          host._trMarkers[mi].bindPopup(_popupHtml(wps[mi], mi, wps.length, stats, restate, _resupplyTags(data)), { closeButton: false });
        }
        host._trBounds = window.L.latLngBounds(lineLatLngs.length >= 2 ? lineLatLngs : latlngs);
        _drawRoutePois(host, lineLatLngs.length >= 2 ? lineLatLngs : latlngs, wps);
        _drawUserLocation(host);
        _drawRecordedTrail(host);
        if (lineLatLngs.length >= 2) {
          host._trMap.fitBounds(host._trBounds, { padding: [28, 28], maxZoom: TR_MAP_MAX_FIT_ZOOM });
        } else {
          host._trMap.setView(latlngs[0], Math.min(15, TR_MAP_MAX_FIT_ZOOM));
        }
        setTimeout(function () {
          try {
            host._trMap.invalidateSize();
            if (lineLatLngs.length >= 2) host._trMap.fitBounds(host._trBounds, { padding: [28, 28], maxZoom: TR_MAP_MAX_FIT_ZOOM });
            else host._trMap.setView(latlngs[0], Math.min(15, TR_MAP_MAX_FIT_ZOOM));
          } catch (_) {}
        }, 60);
      } catch (_) {}
    }
  }

  function _drawRecordedTrail(host) {
    try {
      var map = host && host._trMap;
      if (!map || !window.mapLeaflet || typeof window.mapLeaflet.renderRecordedTrail !== 'function') return;
      window.mapLeaflet.renderRecordedTrail(map);
    } catch (_) {}
  }

  /** WHERE THE USER IS (user request 2026-11-28). Read from the shell's ONE GPS
   *  source (`window.TripDialedGps.getSnapshot`) — the same snapshot the GPS
   *  status chip reads — so this card never opens a second geolocation stream
   *  and never prompts for permission. A snapshot that is not connected simply
   *  draws no dot: an app that has no fix has nothing honest to show. The dot is
   *  decorative (no interaction, no tab stop) and sits under the stops. */
  function _drawUserLocation(host) {
    try {
      var map = host && host._trMap;
      var gps = (typeof window !== 'undefined') ? window.TripDialedGps : null;
      if (!map) return;
      var snap = (gps && typeof gps.getSnapshot === 'function') ? gps.getSnapshot() : null;
      var lat = snap ? Number(snap.lat) : NaN;
      var lon = snap ? Number(snap.lon) : NaN;
      var ok = !!(snap && snap.status === 'connected' && isFinite(lat) && isFinite(lon));
      if (!ok) {
        if (host._trUserDot) {
          try { map.removeLayer(host._trUserDot); } catch (_) {}
          host._trUserDot = null;
        }
        return;
      }
      if (host._trUserDot) {
        try { host._trUserDot.setLatLng([lat, lon]); } catch (_) {}
        return;
      }
      host._trUserDot = window.L.marker([lat, lon], {
        icon: window.L.divIcon({
          className: 'tr-user-dot', html: '',
          iconSize: [14, 14], iconAnchor: [7, 7]
        }),
        interactive: false,
        keyboard: false,
        zIndexOffset: -1000
      }).addTo(map);
    } catch (_) { /* no GPS, no dot — the route still draws */ }
  }

  /** The small landmark pin a nearby POI gets on this card's map. Shape, not a
   *  number: two pins must never look like route stops. */
  function _poiPinHtml() {
    return '<span aria-hidden="true" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%">'
      + '<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" focusable="false">'
      + '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path>'
      + '<circle cx="12" cy="11" r="2"></circle></svg></span>';
  }

  /** The saved places near this route — asked of the SAME `routePoisNearby`
   *  rule the map's "Near route" pill, the Saved Routes row, the Nearby Trails
   *  card and the printed report use (POI_NEARBY_MAX_KM to the route LINE, one
   *  place counted once), so this card can never disagree about what "nearby"
   *  means. Stops are excluded: a numbered stop already has its pin. */
  function _nearbyPoiPins(points, wps) {
    try {
      var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (!RH || typeof RH.routePoisNearby !== 'function') return [];
      if (!Array.isArray(points) || points.length < 2) return [];
      var hits = RH.routePoisNearby(points) || [];
      var taken = {};
      for (var i = 0; i < (wps || []).length; i++) {
        var w = wps[i] || {};
        if (typeof w.lat === 'number' && typeof w.lon === 'number') {
          taken[w.lat.toFixed(5) + ',' + w.lon.toFixed(5)] = true;
        }
      }
      var out = [];
      for (var j = 0; j < hits.length; j++) {
        var poi = hits[j] && hits[j].poi;
        if (!poi) continue;
        var plat = Number(poi.lat);
        var plon = Number(poi.lon);
        if (!isFinite(plat) || !isFinite(plon)) continue;
        var key = plat.toFixed(5) + ',' + plon.toFixed(5);
        if (taken[key]) continue;
        taken[key] = true;
        out.push({ lat: plat, lon: plon, name: String(poi.name || '').trim() });
      }
      return out;
    } catch (_) { return []; }
  }

  /** Draw those pins in their OWN layer group, so a place beside the route can
   *  never stretch the fit bounds (the card frames the route LINE) and a route
   *  swap replaces them instead of stacking a second set. */
  function _drawRoutePois(host, points, wps) {
    if (!host || !host._trMap) return;
    var L = (typeof window !== 'undefined') ? window.L : null;
    if (host._trPoiGroup) {
      try { host._trMap.removeLayer(host._trPoiGroup); } catch (_) {}
      host._trPoiGroup = null;
    }
    if (!L || typeof L.layerGroup !== 'function') return;
    var pins = _nearbyPoiPins(points, wps);
    if (!pins.length) return;
    var group = L.layerGroup();
    for (var i = 0; i < pins.length; i++) {
      var marker;
      try {
        marker = L.marker([pins[i].lat, pins[i].lon], {
          icon: L.divIcon({
            html: _poiPinHtml(), className: 'tr-poi-marker',
            iconSize: [16, 16], iconAnchor: [8, 8]
          }),
          // A preview is read-only: the pin is a landmark, not a tab stop.
          keyboard: false, riseOnHover: true
        });
      } catch (_) { continue; }
      if (pins[i].name && typeof marker.bindTooltip === 'function') {
        try {
          marker.bindTooltip(pins[i].name, {
            direction: 'top', offset: [0, -8], className: 'tr-poi-tip', permanent: false
          });
        } catch (_) { /* a pin without its label still shows the place */ }
      }
      group.addLayer(marker);
    }
    group.addTo(host._trMap);
    host._trPoiGroup = group;
  }

  function _teardownMap(slotEl) {
    if (!slotEl) return;
    var host = slotEl.querySelector ? slotEl.querySelector('.tr-map-host') : null;
    if (host && host._trMap) {
      try { host._trMap.remove(); } catch (_) {}
      host._trMap = null;
      host._trPolyline = null;
      host._trTrack = null;
      host._trMarkers = null;
      host._trPoiGroup = null;
      host._trBounds = null;
    }
  }

  function _setActivePill(slotEl, idx) {
    if (!slotEl) return;
    var pills = slotEl.querySelectorAll ? slotEl.querySelectorAll('.tr-wp-pill') : [];
    for (var i = 0; i < pills.length; i++) {
      var on = Number(pills[i].getAttribute('data-tr-wp')) === idx;
      pills[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on && typeof pills[i].scrollIntoView === 'function') {
        try { pills[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (_) {}
      }
    }
    var host = slotEl.querySelector('.tr-map-host');
    if (host && host._trMarkers && host._trMarkers[idx]) {
      try {
        host._trMarkers[idx].openPopup();
      } catch (_) {}
    }
  }

  // ── Wiring ─────────────────────────────────────────────────────────

  function _watchExpand(slotEl, data, opts) {
    if (!slotEl || typeof MutationObserver === 'undefined') return;
    if (slotEl.__trStateObs) return;
    try {
      var obs = new MutationObserver(function () {
        if (slotEl.getAttribute('data-widget-state') !== 'mini') {
          _ensureMap(slotEl, data, opts);
        }
      });
      obs.observe(slotEl, { attributes: true, attributeFilter: ['data-widget-state'] });
      slotEl.__trStateObs = obs;
    } catch (_) {}
  }

  // ── Whole-card tap → the FULL Trip Route panel (user request) ─────
  // The card's body lives in the right inspector as TripRouteFull. Canonical
  // opener first (globalOpenWidgetFullPanel → the TripRouteFull registry
  // variant), then a direct mount for a pre-load race / sandbox — the same
  // two-step the Score and Hydration cards use.
  function _openTripRouteFullPanel() {
    if (typeof window === 'undefined') return;
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { if (window.globalOpenWidgetFullPanel('TripRoute')) return; } catch (_) { /* fall through */ }
    }
    try {
      if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function' &&
          typeof window.mountTripRouteFull === 'function') {
        var fullName = 'TripRouteFull';
        if (typeof window.globalRightInspector.getPanel !== 'function' ||
            !window.globalRightInspector.getPanel(fullName)) {
          window.globalRightInspector.registerPanel(fullName, {
            mount: function (el, p) { window.mountTripRouteFull(el, p || {}); },
            unmount: function (el) { if (typeof window.unmountTripRouteFull === 'function') window.unmountTripRouteFull(el); }
          });
        }
        window.globalRightInspector.mountPanel(fullName);
      }
    } catch (_) { /* best-effort */ }
  }

  /**
   * The card is one tap target, but its body holds REAL buttons — the waypoint
   * pills, the check-in action, the ⋯ menu trigger. So the root takes a bare
   * click (bailing on any interactive descendant, and both of those handlers
   * already stopPropagation) and does NOT take role="button"/tabindex:
   * nesting buttons inside a button is invalid ARIA. The keyboard path lives
   * on the map hero instead — no controls inside it, so it CAN be a button,
   * and Enter/Space on a focused pill still jumps to that pill's waypoint.
   */
  function _wireCardTap(slotEl, data) {
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    var root = slotEl.querySelector('.tr-widget-root');
    if (root && !root.__trCardTap) {
      root.__trCardTap = function (ev) {
        var t = ev && ev.target;
        var interactive = (t && typeof t.closest === 'function')
          ? t.closest('button, a, input, select, textarea, .wam-trigger')
          : null;
        if (interactive) return;
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openTripRouteFullPanel();
      };
      root.addEventListener('click', root.__trCardTap);
    }
    var hero = slotEl.querySelector('.tr-map-stack');
    if (hero && !hero.__trHeroWired && typeof hero.addEventListener === 'function') {
      hero.__trHeroWired = true;
      // TAPPING THE MAP OPENS THE MAP — the SAME full map the full route panel
      // opens when its own map is tapped (user report 2026-12-11: "tapping here
      // should open the same as tapping this"). One route, one map surface:
      // both taps go through `_openTripMapModal`, which asks the app's full-screen
      // read-only map first. With nothing to frame (no stops, no canvas route)
      // the panel stays the destination, so the tap is never a dead one.
      var openMap = function () {
        if (_openTripMapModal(data)) return;
        _openTripRouteFullPanel();
      };
      hero.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        openMap();
      });
      hero.addEventListener('keydown', function (ev) {
        if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
        if (typeof ev.preventDefault === 'function') ev.preventDefault();
        openMap();
      });
      if (hero.setAttribute) {
        hero.setAttribute('tabindex', '0');
        hero.setAttribute('role', 'button');
        // The accessible name states the destination, which is now the map.
        hero.setAttribute('aria-label', _t('widget.tripRoute.openMap', 'Open the full map'));
      }
      if (hero.style) hero.style.cursor = 'pointer';
    }
  }

  /** The next-location check-in handler. Delegated on the card root so it
   *  survives a stats repaint, and it writes through `WaypointCheckins.checkIn`
   *  — the same canonical writer the route pane and the full panel use, so the
   *  marks, the progress line and every other surface move together. */
  function _wireCheckinCta(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var root = slotEl.querySelector('.tr-widget-root');
    if (!root || root.__trCheckinWired || typeof root.addEventListener !== 'function') return;
    root.__trCheckinWired = true;
    root.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      // THE PLAN'S DOORS (user request 2026-12-04): before departure each plan
      // line and each chip opens the briefing dialog at the section it names.
      // Handled on the delegated root so a repaint cannot orphan the listener.
      var planBtn = (t && typeof t.closest === 'function') ? t.closest('[data-tr-plan-open]') : null;
      if (planBtn) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var want = '';
        try { want = planBtn.getAttribute('data-tr-plan-open') || ''; } catch (_) { want = ''; }
        // Elevation is the chart's door, not a section of the briefing.
        if (want === 'elev') { _openProfileDoor(data); return; }
        _openBrief(data, _planBriefing(), want || 'timing');
        return;
      }
      // ONE CLICK TO THE MAP (user request 2026-12-03). Handled here, on the
      // delegated root, so it survives a stats repaint like the other controls,
      // and stopped before the card-tap handler sees it.
      var mapBtn = (t && typeof t.closest === 'function') ? t.closest('[data-tr-map-open]') : null;
      if (mapBtn) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openTripMapModal(data);
        return;
      }
      // The navigation handoff (user question 2026-12-04: "does it support
      // directions?"): the tile now says Mode, and this is the offer that opens
      // an actual route to the next stop.
      var dirsBtn = (t && typeof t.closest === 'function') ? t.closest('[data-tr-dirs]') : null;
      if (dirsBtn) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        _openDirections(data);
        return;
      }
      // The other half of the on-trail controls (user request 2026-11-21): the
      // pause toggles through the same store the route pane footer uses.
      var brkBtn = (t && typeof t.closest === 'function') ? t.closest('[data-tr-break-toggle]') : null;
      if (brkBtn) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var WCb = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
        var next = null;
        try {
          if (WCb && typeof WCb.toggleTripBreak === 'function') {
            next = WCb.toggleTripBreak(window.localStorage, _readDraftForRoute(), Date.now(), _routeKey(data));
          }
        } catch (_) { next = null; }
        if (next && typeof window.globalShowToast === 'function') {
          window.globalShowToast(next.open
            ? _t('widget.tripRoute.breakStarted', 'Break started')
            : _t('widget.tripRoute.breakEnded', 'Break ended'), next.open ? 'info' : 'success');
        } else if (!next && typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('widget.activeTrip.route.breakFail', 'Could not update the break'), 'warning');
        }
        try { _repaintOnTrail(slotEl, data); } catch (_) { /* cosmetic only */ }
        return;
      }
      var finishBtn = (t && typeof t.closest === 'function') ? t.closest('[data-tr-finish-trip]') : null;
      if (finishBtn) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        try {
          var finishCta = document.getElementById('at-finish-trip-cta')
            || (document.querySelector && document.querySelector('[data-wired-finish-cta]'));
          if (finishCta && typeof finishCta.click === 'function') { finishCta.click(); return; }
        } catch (_) {}
        try { if (typeof window.globalOpenActiveTrip === 'function') window.globalOpenActiveTrip(); } catch (_) {}
        return;
      }
      var btn = (t && typeof t.closest === 'function') ? t.closest('[data-tr-checkin]') : null;
      if (!btn) return;
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      var idx = parseInt(btn.getAttribute && btn.getAttribute('data-tr-wp-idx'), 10);
      var wps = (data && data.waypoints) || [];
      if (!(idx >= 0) || !wps[idx]) return;
      var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      if (!WC || typeof WC.checkIn !== 'function' || !window.localStorage) return;
      var name = _wpLabel(wps[idx]) || ('#' + (idx + 1));
      var res = null;
      try {
        res = WC.checkIn(window.localStorage, null, {
          waypoints: wps, index: idx, routeKey: _routeKey(data), since: _tripSince(data)
        });
      } catch (_) { res = null; }
      if (res && res.ok) {
        // Distinct check-in sound (only when sound effects are enabled).
        try {
          if (window.NotificationCenter && typeof window.NotificationCenter.playSound === 'function') {
            window.NotificationCenter.playSound('checkin');
          }
        } catch (_) { /* sound is best-effort */ }
        // Repaint from the stores immediately: a bare mount may have no window
        // event bus, and the card must not sit on the previous stop's numbers.
        try { _applyCheckinMarks(slotEl, data); } catch (_) {}
        if (typeof window.globalShowToast === 'function') {
          // The confirmation carries the recovery (user request 2026-11-21): a
          // mis-tapped check-in moves the pointer, the pace sample and the ETA,
          // so the toast that announces it offers the store's own removal, for
          // the record it just wrote — never a re-derived guess.
          var undoKey = _routeKey(data);
          var undoWp = (res && res.wpId) ? String(res.wpId) : '';
          window.globalShowToast(
            _t('widget.tripRoute.checkInDone', 'Checked in \u00b7 {name}').replace('{name}', name),
            'success',
            {
              action: {
                label: _t('at.trail.undo', 'Undo'),
                ariaLabel: _t('at.trail.undoAria', 'Undo this check-in'),
                onPress: function () {
                  try {
                    var list = WC.loadCheckins(window.localStorage, undoKey) || [];
                    if (!undoWp || typeof WC.removeCheckin !== 'function' || typeof WC.saveCheckins !== 'function') return;
                    var next = WC.removeCheckin(list, { wpId: undoWp, routeKey: undoKey });
                    if (!next || next.length === list.length) return;
                    WC.saveCheckins(next, window.localStorage);
                    _applyCheckinMarks(slotEl, data);
                    _repaintOnTrail(slotEl, data);
                  } catch (_) { /* nothing to undo — the toast is gone already */ }
                }
              }
            });
        }
        _repaintOnTrail(slotEl, data);
      } else if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('widget.tripRoute.checkInFail', 'Could not record the check-in'), 'warning');
      }
    });
  }

  function _wire(slotEl, props, data, opts) {
    if (!slotEl) return;
    _watchExpand(slotEl, data, opts);
    _wireCardTap(slotEl, data);
    _wireCheckinCta(slotEl, data);
  }
  // The announcement the check-ins store fires on every write (its own
  // constant when loaded, so a rename there cannot silently unsync this).
  function _checkinEventName() {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    return (WC && WC.EVENT) ? WC.EVENT : 'td:waypoint-checkin';
  }

  function _onTrailNow() {
    try {
      return (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function')
        ? window.atDeriveTripState() === 'active' : false;
    } catch (_) { return false; }
  }

  // Repaint the on-trail facts (strip + action) in place. A check-in changes
  // which leg is current, so the distances, the climb and the CTA's target are
  // part of the same move as the pills — a card showing last leg's numbers
  // beside the new "next" stop would be two answers to one question.
  function _repaintOnTrail(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var state = _checkinState(data);
    var stats = _computeStats(data);
    var mode = _modeMeta(data.transportMode);
    var modeHtml = mode.label
      ? '<div class="tr-stat tr-stat--mode" title="' + _esc(_t('widget.tripRoute.transportMode', 'Transport mode')) + '">'
        + '<div class="tr-stat-val tr-stat-mode-val">' + _esc(mode.emoji + ' ' + mode.label) + '</div>'
        + '<div class="tr-stat-lbl">' + _esc(_t('widget.tripRoute.mode', 'Mode')) + '</div>'
        + '</div>'
      : '';
    var onTrail = _onTrailNow();
    try {
      var strip = slotEl.querySelector('.tr-stats');
      if (strip && strip.innerHTML != null) {
        var stripCells = _statsCells(stats, modeHtml, data, state, onTrail);
        strip.innerHTML = stripCells.join('');
        if (strip.classList) {
          strip.classList.remove('tr-stats--1');
          strip.classList.remove('tr-stats--2');
          var stripMod = _statsModifier(stripCells.length);
          if (stripMod) strip.classList.add(stripMod);
        }
      }
    } catch (_) { /* cosmetic only */ }
    try {
      var cta = slotEl.querySelector('.tr-nextcta');
      var html = _checkinCtaHtml(data, state, onTrail);
      if (cta && cta.innerHTML != null) {
        cta.innerHTML = html ? html.replace(/^<div class="tr-nextcta">/, '').replace(/<\/div>$/, '') : '';
        if (cta.hidden != null) cta.hidden = !html;
      }
    } catch (_) { /* cosmetic only */ }
  }

  // Re-mark the pills + markers + check-in row from the store as it is NOW.
  // The marks are baked at render, so a check-in recorded here or elsewhere
  // has to be applied in place — re-mounting would tear down and re-boot
  // Leaflet on every check-in.
  // ── Timeline marks on the bar: one delegated listener ────────────────────
  // The marks are rebuilt with the bar on every mount, so a per-mark listener
  // would die with its own innerHTML. The seam that owns the row
  // (`atTimelineFocusRow` in the Active Trip view) switches to the Timeline tab
  // and scrolls to it; this card never builds a second copy of that route.
  function _wireProgressMarks(slotEl) {
    if (!slotEl || typeof slotEl.addEventListener !== 'function') return;
    if (slotEl.__trTlMarkWired) return;
    slotEl.__trTlMarkWired = true;
    slotEl.addEventListener('click', function (ev) {
      var t = ev && ev.target;
      var mark = (t && t.closest) ? t.closest('[data-tp-tl-at]') : null;
      if (!mark) return;
      if (ev && ev.stopPropagation) ev.stopPropagation();
      var at = Number(mark.getAttribute && mark.getAttribute('data-tp-tl-at'));
      var kind = (mark.getAttribute && mark.getAttribute('data-tp-tl-kind')) || '';
      try {
        if (typeof window !== 'undefined' && typeof window.atTimelineFocusRow === 'function') {
          window.atTimelineFocusRow(at, kind);
        }
      } catch (_) { /* the timeline still opens from its own tab */ }
    });
  }

  function _applyCheckinMarks(slotEl, data) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return;
    var wps = (data && data.waypoints) || [];
    if (!wps.length) return;
    var state = _checkinState(data);
    // READ-ONLY CARD (audit §6.4): a check-in recorded on another surface
    // re-marks the MAP only. This card has no pills and no action to move, and
    // its progress line is rebuilt by the next mount.
    // The progress line is the SAME fact as the marks — how far along, and what
    // is next — so it moves with them. A dashboard card is not remounted when a
    // check-in lands on another surface, and leaving "0%" beside a map that
    // already shows the arrival is two answers to one question (user request
    // 2026-11-20).
    try {
      var pctEl = slotEl.querySelector('.tr-progress-pct');
      if (pctEl && state && state.total) {
        var pp = _progressPct(_progressModel(data, _computeStats(data), state), state);
        pctEl.textContent = (pp.isEstimate ? '~' : '') + pp.pct + '%';
        var fillEl = slotEl.querySelector('.tr-progress-fill');
        if (fillEl && fillEl.style) fillEl.style.width = pp.pct + '%';
        var nextEl = slotEl.querySelector('.tr-progress-next');
        if (nextEl) {
          var posText = _positionLineText(data, _computeStats(data), state);
          nextEl.textContent = posText;
          nextEl.hidden = !posText;
        }
      }
    } catch (_) { /* cosmetic only */ }
    // On trail the strip and the CTA name the CURRENT leg, so they move with
    // the pointer too (a check-in elsewhere advances both).
    try { _repaintOnTrail(slotEl, data); } catch (_) { /* cosmetic only */ }
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var host = (typeof slotEl.querySelector === 'function') ? slotEl.querySelector('.tr-map-host') : null;
    if (host && host._trMarkers && typeof window !== 'undefined' && window.L) {
      var stats = _computeStats(data);
      for (var m = 0; m < host._trMarkers.length && m < wps.length; m++) {
        var mid = _wpId(WC, wps[m], m);
        try {
          host._trMarkers[m].setIcon(window.L.divIcon(_markerIconOpts(m, wps.length,
            !!(state && state.passed[mid]),
            !!(state && state.currentId != null && state.currentId === mid),
            (host._trMarkerOffsets && host._trMarkerOffsets[m]) || 0,
            wps[m] && wps[m]._ord)));
          // Re-bind the popup too: it names the position ("You are here" /
          // "Checked in · 10:42"), so leaving the render-time text would let
          // the marker contradict the pills and the row after a check-in.
          if (typeof host._trMarkers[m].bindPopup === 'function') {
            host._trMarkers[m].bindPopup(_popupHtml(wps[m], m, wps.length, stats, state, _resupplyTags(data)), { closeButton: false });
          }
        } catch (_) { /* marker gone / Leaflet partial — the pills still moved */ }
      }
    }
  }

  // Keep the marks in step with check-ins made on any surface. Registered once
  // per slot and removed on unmount (the slot owns the handler identity), but
  // the route it reads is re-bound on every render — a re-mount with a
  // DIFFERENT route must not keep marking the previous route's waypoints.
  function _wireCheckinSync(slotEl, data) {
    if (!slotEl) return;
    if (slotEl.__trCheckinHandler) { slotEl.__trCheckinHandler.data = data; return; }
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    var event = _checkinEventName();
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    var breakEvent = (WC && WC.BREAK_EVENT) ? WC.BREAK_EVENT : 'td:trip-break';
    var slot = { event: event, data: data, fn: null, breakEvent: breakEvent, breakFn: null };
    slot.fn = function () {
      try { _applyCheckinMarks(slotEl, slot.data); } catch (_) { /* cosmetic only */ }
    };
    // A pause begun anywhere (the route pane's footer, the mission clock, the
    // dialer) moves this control too — the store announces every write.
    slot.breakFn = function () {
      try { _repaintOnTrail(slotEl, slot.data); } catch (_) { /* cosmetic only */ }
    };
    // THE PLAN BLOCK IS DERIVED, NOT FROZEN (user request 2026-12-03: "this
    // should be dynamic, i.e. the next: weather warnings to review, was
    // completed already"). Its Next row is the first check still pending, and
    // every confirmation moves it; `atSaveConfirmState` announces each change
    // on this event, so the card is re-rendered from that state instead of
    // keeping the paint it was born with.
    slot.planFn = function () {
      try {
        if (slotEl.__trProps) mountTripRouteWidget(slotEl, slotEl.__trProps);
      } catch (_) { /* the next render states it */ }
    };
    slotEl.__trCheckinHandler = slot;
    try {
      window.addEventListener(event, slot.fn);
      window.addEventListener(breakEvent, slot.breakFn);
      window.addEventListener('at:confirm-state-changed', slot.planFn);
    } catch (_) { slotEl.__trCheckinHandler = null; }
  }
  // ── Mount / unmount / refresh ─────────────────────────────────────

  function mountTripRouteWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    // The props this card was built from: the plan block is derived from the
    // confirm state, so a confirmation on any surface re-renders the SAME card
    // rather than a bare route.
    slotEl.__trProps = props;
    if (typeof window !== 'undefined' && window.PluginEventBus &&
        typeof window.PluginEventBus.on === 'function') {
      // Re-render when saved routes change (the trip's route may have been
      // replaced by the user from the Routes panel).
      try { window.PluginEventBus.on('saved-routes', 'data:updated', _handleUpdate); } catch (_) {}
    }
    _teardownMap(slotEl);
    var data = _readRoute(props);
    if (data && Array.isArray(data.waypoints) && data.waypoints.length >= 2) {
      _renderPopulated(slotEl, props, data);
    } else if (data && Array.isArray(data.waypoints) && data.waypoints.length === 1) {
      // Start-only mode (user request): the assembler returns a single
      // waypoint when the trip has a start but no destination/saved route.
      // Render the populated card WITH the origin pin + "Trip start" block
      // instead of the dead-end empty state.
      _renderPopulated(slotEl, props, data, { startOnly: true });
    } else {
      _renderEmpty(slotEl, props);
    }
  }

  function unmountTripRouteWidget(slotEl) {
    if (!slotEl) return;
    _teardownMap(slotEl);
    if (slotEl.__trStateObs) {
      try { slotEl.__trStateObs.disconnect(); } catch (_) {}
      slotEl.__trStateObs = null;
    }
    if (slotEl.__trCheckinHandler && typeof window !== 'undefined'
        && typeof window.removeEventListener === 'function') {
      try { window.removeEventListener(slotEl.__trCheckinHandler.event, slotEl.__trCheckinHandler.fn); } catch (_) {}
      if (slotEl.__trCheckinHandler.breakEvent && slotEl.__trCheckinHandler.breakFn) {
        try { window.removeEventListener(slotEl.__trCheckinHandler.breakEvent, slotEl.__trCheckinHandler.breakFn); } catch (_) {}
      }
      if (slotEl.__trCheckinHandler.planFn) {
        try { window.removeEventListener('at:confirm-state-changed', slotEl.__trCheckinHandler.planFn); } catch (_) {}
      }
    }
    slotEl.__trProps = null;
    slotEl.__trCheckinHandler = null;
    if (slotEl.__trResupplyHandler && typeof window !== 'undefined'
        && typeof window.removeEventListener === 'function') {
      try { window.removeEventListener(slotEl.__trResupplyHandler.event, slotEl.__trResupplyHandler.fn); } catch (_) {}
    }
    slotEl.__trResupplyHandler = null;
    if (typeof window !== 'undefined' && window.PluginEventBus &&
        typeof window.PluginEventBus.off === 'function') {
      try { window.PluginEventBus.off('saved-routes', 'data:updated', _handleUpdate); } catch (_) {}
    }
    slotEl.innerHTML = '';
  }

  function refreshTripRouteWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data && data.waypoints) props.routeData = data;
    mountTripRouteWidget(slotEl, props);
  }

  function _handleUpdate() {
    try {
      if (typeof document !== 'undefined') {
        var slots = document.querySelectorAll('[data-widget="TripRoute"]');
        for (var si = 0; si < slots.length; si++) {
          mountTripRouteWidget(slots[si], {});
        }
      }
    } catch (_) {}
  }

  if (typeof window !== 'undefined') {
    window.mountTripRouteWidget = mountTripRouteWidget;
    window.unmountTripRouteWidget = unmountTripRouteWidget;
    window.refreshTripRouteWidget = refreshTripRouteWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('TripRoute', {
        mount: mountTripRouteWidget,
        unmount: unmountTripRouteWidget
      });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountTripRouteWidget, refreshTripRouteWidget, unmountTripRouteWidget };