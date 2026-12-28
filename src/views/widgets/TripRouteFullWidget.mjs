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
    + '.trf-live{display:flex;flex-direction:column;flex:1;min-height:0}'
    + '.trf-live[hidden]{display:none !important}'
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
    // states only its own HEIGHT — HALF the shared 210px preview box (user
    // request 2026-11-23: "half the height and zoom to fit (only in that
    // component)"). The shared rule stays the owner of everything else, so the
    // box cannot drift, and no other preview inherits the shorter strip.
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
    + '.trf-map .mp-cond-map.trf-map-host{height:105px;min-height:105px}'
    // IN THE PANEL the map is the surface, so it gets twice the room (user
    // request 2026-11-27: "if showing in the trip route full widget we need to
    // double the height. only in that full widget"). The embedded tab keeps
    // 105px: there the map is one band above the stop list, not the page.
    + '.trf-body:not(.trf-body--embedded) .trf-map .mp-cond-map.trf-map-host{height:210px;min-height:210px}'
    + '.trf-body:not(.trf-body--embedded) .trf-map-empty{height:210px}'
    + '.trf-map-empty[hidden]{display:none}'
    + '.trf-map .map-actions-ctrl{margin-top:4px !important}'
    + '.trf-map .leaflet-control-attribution{display:none !important}'
    // EMBEDDED (Active Trip's Route & Stops tab). The tab is the title, and the
    // trip header beside it already states totals, so the panel's own hero name
    // and four-tile matrix were a second copy of the same numbers. The map keeps
    // its tap-to-open affordance and drops the Leaflet chrome: a passive preview
    // inside a tab does not need zoom, fit, locate or reset controls.
    + '.trf-body--embedded .trf-route{display:none}'
    + '.trf-body--embedded .trf-tiles{display:none}'
    + '.trf-body--embedded .trf-hero{margin-bottom:6px}'
    + '.trf-body--embedded .trf-map .leaflet-control-container{display:none !important}'
    + '.trf-body--embedded .trf-map-host{pointer-events:none}'
    // THE FULL PANEL'S MAP IS DRAGGABLE (user request 2026-11-27). The shared
    // preview box (`.mp-cond-map`) disables pointer events because a condensed
    // THUMBNAIL must not steal the pan; this host is rendered with
    // `interactive: true` and is the panel's whole map, so it takes the
    // pointer back. The embedded (mockup) variant above stays inert.
    + '.trf-map .mp-cond-map.trf-map-host{pointer-events:auto;cursor:grab;user-select:none}'
    + '.trf-map .mp-cond-map.trf-map-host:active{cursor:grabbing}'
    + '.trf-body--embedded .trf-map-wrap{cursor:pointer}'
    // Route ends are the SAME numbered teardrop chips the sidebar preview uses
    // (user request 2026-11-27): one marker language across both map surfaces,
    // stated here because a panel may mount without the Trip Route widget whose
    // stylesheet would otherwise own these rules.
    + '.trf-map .tr-marker{display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:var(--surface-2,#0f1624);border:2px solid var(--accent,#06b6d4);box-shadow:0 2px 8px rgba(0,0,0,0.45);color:var(--text-primary,#f8fafc);font:800 10px/1 Sora,sans-serif}'
    + '.trf-map .tr-marker.tr-marker--start{border-color:#22d3ee}'
    + '.trf-map .tr-marker.tr-marker--dest{border-color:#f43f5e}'
    + '.trf-map .tr-poi-marker{display:flex;align-items:center;justify-content:center;border-radius:50%;background:rgba(167,139,250,0.95);border:1px solid rgba(255,255,255,0.65);box-shadow:0 1px 5px rgba(0,0,0,0.45);color:#1e1b4b}'
    + '.trf-map .tr-poi-tip{font:800 10px/1.3 Inter,system-ui,sans-serif;padding:3px 6px}'
    + '.trf-map-empty{display:none;align-items:center;justify-content:center;height:105px;border:1px dashed rgba(255,255,255,0.12);border-radius:var(--radius-sm,8px);color:var(--text-tertiary,#64748b);font-size:10px}'
    // Waypoint rows — the card's pills, given the room to be a real list.
    + '.trf-wps{display:flex;flex-direction:column;gap:4px}'
    // A stop is a ROW of text on the panel, not a card inside the card (user
    // report 2026-11-27: the list read as boxes stacked in a box). No outline:
    // the current stop is stated by its tint and a 2px accent rule on the left.
    // Stop row: index + body. State/check-in live inside the body footer so they
    // sit above nearby places and stay grouped with the row content.
    + '.trf-wp{display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-areas:"idx body";align-items:center;column-gap:7px;row-gap:0;padding:7px 10px;border:1px solid rgba(255,255,255,0.06);border-radius:10px;background:rgba(255,255,255,0.025)}'
    + '.trf-wp--current{background:rgba(6,182,212,0.08);box-shadow:inset 2px 0 0 rgba(6,182,212,0.75)}'
    + '.trf-wp--done{background:rgba(45,68,62,0.28);border-color:rgba(16,185,129,0.10)}'
    + '.trf-wp--done .trf-wp-name,.trf-wp--done .trf-wp-meta{opacity:0.72}'
    + '.trf-wp-idx{flex:0 0 auto;width:18px;height:18px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:Sora,sans-serif;font-size:9px;font-weight:850;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.07);border:0}'
    + '.trf-wp--done .trf-wp-idx{color:#9fcfbc;background:rgba(16,185,129,0.14)}'
    + '.trf-wp--current .trf-wp-idx{color:#cffafe;background:rgba(6,182,212,0.24)}'
    // Two lines, not three (user request 2026-11-27: "more compact, especially
    // height wise"): the name takes the full first line, and the distance and
    // the departure time share the second, baseline-aligned.
    // THE BRIEFING'S NEXT-STOP LAYOUT (user request 2026-12-04: the briefing's
    // card "is very good … we need to apply the ui of the former"): two columns
    // — the stop's name and its numbers stacked on the left, its one action in
    // the right column of the SAME row — with the nearby places taking the full
    // width underneath. It replaced a wrapping flex body whose foot claimed a
    // third line, so a stop read as three stacked statements.
    + '.trf-wp-body{grid-area:body;min-width:0;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px 8px}'
    + '.trf-wp-name{grid-column:1;grid-row:1;font-size:12px;font-weight:750;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.trf-wp-meta{grid-column:1;grid-row:2;display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;font-size:9px;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums;margin-top:0;line-height:1.3}'
    // The two halves of the meta line (ground, time) are items of ONE row, so a
    // narrow panel wraps them as a pair instead of stacking them by default.
    + '.trf-wp-meta-seg{display:inline-flex;flex-wrap:wrap;align-items:center;gap:0}'
    // Ground and time SHARE a line when they fit (user report 2026-11-29: the
    // row read as four stacked statements); the body's 8px column gap keeps the
    // two facts apart, and no separator glyph is added because a wrapped line
    // would then open or close on a stray dot.
    + '.trf-wp-meta--time{margin-top:0}'
    // Stroke glyphs on the meta lines (user request 2026-11-21: "add some stroke
    // svgs for the elevation, distance, or estimated times"): small enough to
    // ride inside 9px text, and aria-hidden because the number is the fact.
    + '.trf-meta-part{display:inline-flex;align-items:center;gap:3px}'
    + '.trf-meta-ico{display:inline-flex;align-items:center;flex:0 0 auto;color:var(--text-tertiary,#64748b)}'
    + '.trf-meta-ico .ul-ico-svg{display:block;width:10px;height:10px;stroke:currentColor}'
    + '.trf-meta-sep{display:inline-flex;align-items:center;color:var(--text-tertiary,#64748b)}'
    // Sentence case, no tracking (user report 2026-11-27): shouted uppercase
    // beside the button made the row look like two competing controls.
    + '.trf-wp-idx{grid-area:idx;align-self:start;margin-top:0}'
    // THE FOOT IS A LINE OF ITS OWN (user report 2026-11-29, with a screenshot:
    // "Estás aquí" and the green Registrar block were squeezing onto the meta
    // line, pushing both out of the row's reading order). Full-bleed basis so
    // it wraps under the meta no matter how short the stop's numbers are.
    // THE FOOT (rebuilt 2026-12-03): one line — a STATUS chip that says what
    // this stop IS to the walk, and ONE action at the far end. The chip is a
    // pill with a dot (so the state reads at a glance instead of as a caption),
    // the action is a real 44px target (the old face was 32px with an inset
    // pseudo-element standing in for the floor), and the tone is carried by a
    // data attribute instead of three separate overrides.
    // ONE LINE, NOT TWO (user report 2026-12-14: "the body has too much left gap
    // and empty real space"). A stacked state + 44px press was taller than the
    // name and its numbers together, so the two text rows stretched to fit it and
    // the stop read as a tall empty block. Side by side, the foot is as tall as
    // the line it sits beside, and it wraps on a narrow panel instead of pushing
    // the name into a sliver.
    + '.trf-wp-foot{grid-column:2;grid-row:1 / span 2;display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:flex-end;justify-content:center;gap:4px;margin-top:0;min-width:0}'
    + '.trf-wp-state{display:inline-flex;align-items:center;gap:5px;min-height:20px;padding:1px 9px 1px 7px;border-radius:999px;border:1px solid rgba(148,163,184,0.22);background:rgba(255,255,255,0.04);font:800 10px/1.2 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8);white-space:nowrap;letter-spacing:0.1px}'
    + '.trf-wp-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:currentColor;box-shadow:0 0 0 3px rgba(148,163,184,0.12)}'
    + '.trf-wp-state-wait{font-weight:700;opacity:0.8}'
    + '.trf-wp-foot[data-trf-wp-tone="now"] .trf-wp-state{border-color:rgba(6,182,212,0.45);background:rgba(6,182,212,0.14);color:#a5f3fc}'
    + '.trf-wp-foot[data-trf-wp-tone="now"] .trf-wp-dot{background:#22d3ee;box-shadow:0 0 0 3px rgba(6,182,212,0.2);animation:trf-wp-pulse 2.4s ease-in-out infinite}'
    + '.trf-wp-foot[data-trf-wp-tone="done"] .trf-wp-state{border-color:rgba(16,185,129,0.18);background:rgba(16,185,129,0.06);color:#86c9ad}'
    + '.trf-wp-foot[data-trf-wp-tone="done"] .trf-wp-dot{background:#34d399;box-shadow:0 0 0 3px rgba(16,185,129,0.18)}'
    + '@keyframes trf-wp-pulse{0%,100%{box-shadow:0 0 0 3px rgba(6,182,212,0.2)}50%{box-shadow:0 0 0 5px rgba(6,182,212,0.06)}}'
    + '@media (prefers-reduced-motion:reduce){.trf-wp-dot{animation:none!important}}'
    // The one filled control of a row: a 44px pill, so the target is the face
    // itself and no invisible inset has to stand in for it.
    + '.trf-wp-checkin{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0 12px;margin-left:0;border:1px solid rgba(16,185,129,0.5);border-radius:999px;background:rgba(16,185,129,0.18);color:#d1fae5;font-family:inherit;font-size:11px;font-weight:850;letter-spacing:0.1px;text-transform:none;cursor:pointer}'
    + '.trf-wp-checkin-ico{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;background:rgba(16,185,129,0.3);font-size:9px;font-weight:900;color:#d1fae5}'
    + '.trf-wp-checkin:hover{background:rgba(16,185,129,0.3);border-color:rgba(16,185,129,0.75)}'
    + '.trf-wp-checkin:focus-visible,.trf-wp-undo:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    // A locked stop is still the same pill, dashed and quiet, with its lock
    // glyph: the row states that the press exists and is not available yet.
    + '.trf-wp-checkin--locked{border-style:dashed;border-color:rgba(148,163,184,0.35);background:rgba(148,163,184,0.08);color:var(--text-tertiary,#64748b);cursor:not-allowed}'
    + '.trf-wp-checkin--locked:hover{background:rgba(148,163,184,0.08);border-color:rgba(148,163,184,0.35)}'
    + '.trf-wp-lock{font-size:9px;opacity:0.8}'
    // The undo is the same shape, quieter: it takes back, it does not act. Its
    // rule lives with the foot (see `.trf-wp-undo` below) so one declaration
    // owns the button's size.
    + '.trf-wp-undo-ico{font-size:10px;line-height:1}'
    // The nearby-place row under a stop (user request 2026-11-27): what the
    // place IS, its name, how far it sits, and the two doors it needs. Sits
    // inside the stop's own body, so it reads as that stop's detail, not as a
    // second stop.
    // Nearby places the route passes, drawn INSIDE the current stop's body
    // (user request 2026-11-27: the per-row POI caption was a third statement of
    // the same fact; one list now rides the row that still asks for a check-in).
    // A pin alone is not enough — a place that sits exactly on a stop is
    // deliberately NOT re-pinned on the map, so without this list it would only
    // exist inside that stop's meta line.
    + '.trf-pois{margin-top:1px}'
    // INDENTED under the stop it belongs to: a left rule and an inset carry the
    // nesting, so the list reads as part of row 1 rather than a section that
    // happens to follow it.
    // The nesting rule is the indent now (user request 2026-12-11: "reduce the
    // left gap"): 4px beside the 2px rule instead of 8px, so the places line up
    // with the stop's own text block rather than a column further in.
    // THE LIST TAKES THE ROW'S WIDTH, not the body's (user report 2026-12-14:
    // "too much left gap"). It is a child of the body, so its first column began
    // after the 18px index and the 7px gap — the places sat one column further in
    // than the stop they belong to, with empty row to their left. The negative
    // margin gives that column back; the rule marks the row's own edge.
    + '.trf-pois--in-row{grid-column:1 / -1;flex:none;margin-left:calc(-25px);padding:0 0 2px 6px;border-top:0;border-left:2px solid rgba(167,139,250,0.28)}'
    // The section is toggled by the [hidden] attribute, and a bare rule must not
    // outrank it (same trap the demo badge fixed globally).
    + '.trf-pois[hidden]{display:none!important}'
    + '.trf-pois-head{display:flex;align-items:center;gap:4px;font-size:8.5px;font-weight:800;letter-spacing:0.3px;text-transform:uppercase;color:var(--text-tertiary,#64748b);margin:0 0 2px;line-height:1.2}'
    + '.trf-pois-list{display:flex;flex-direction:column;gap:2px}'
    // The tail of the list: a native <details>, so the three-closest rule needs
    // no control of its own — the summary IS the control, keyboard included.
    + '.trf-pois-rest{display:flex;flex-direction:column;gap:2px;margin-top:2px}'
    + '.trf-pois-more{position:relative;display:flex;align-items:center;justify-content:center;min-height:28px;padding:2px 8px;border:1px dashed rgba(167,139,250,0.3);border-radius:8px;background:rgba(167,139,250,0.09);color:var(--text-secondary,#94a3b8);font-family:var(--font-sans,"Inter",sans-serif);font-size:9.5px;font-weight:800;letter-spacing:0.2px;cursor:pointer;list-style:none}'
    + '.trf-pois-more::-webkit-details-marker{display:none}'
    + '.trf-pois-more::after{content:"";position:absolute;inset:-6px}'
    + '.trf-pois-more:hover{background:rgba(167,139,250,0.16);color:var(--text-primary,#f8fafc)}'
    + '.trf-pois-more:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.trf-pois-rest[open]>.trf-pois-more{margin-bottom:2px}'
    + '.trf-pois-row{position:relative;display:flex;align-items:center;gap:6px;width:100%;min-height:36px;padding:2px 8px;border:1px solid rgba(167,139,250,0.22);border-radius:8px;background:rgba(167,139,250,0.07);color:var(--text-primary,#f8fafc);font-family:inherit;font-size:10.5px;font-weight:700;text-align:left;cursor:pointer}'
    + '.trf-pois-row::after{content:"";position:absolute;inset:-4px}'
    + '.trf-pois-row:hover{background:rgba(167,139,250,0.16)}'
    + '.trf-pois-row:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:1px}'
    + '.trf-pois-ico{flex:0 0 auto;display:inline-flex;color:#c4b5fd;font-size:11px}'
    + '.trf-pois-name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.trf-pois-km{flex:0 0 auto;font-size:9.5px;font-weight:700;color:var(--text-tertiary,#64748b);font-variant-numeric:tabular-nums}'
    + '.trf-pois-go{flex:0 0 auto;color:#c4b5fd}'
    + '.trf-wp-checkin:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    // A stop behind an un-checked predecessor cannot be logged yet (user request
    // 2026-11-21): the control stays visible and named, so the row still says
    // what it will offer, and reads as unavailable rather than missing.
    + '.trf-wp-checkin--locked{opacity:0.45;cursor:not-allowed;border-color:rgba(148,163,184,0.3);background:rgba(148,163,184,0.1);color:var(--text-tertiary,#94a3b8)}'
    + '.trf-wp-checkin--locked:hover{background:rgba(148,163,184,0.1)}'
    // Undo a check-in (user request 2026-11-21): only the stop the walk LAST
    // reached offers it, so the chain the pace log is built from never gets a
    // hole. Quiet chrome — it is a correction, not a next step.
    // ONE LINE, AS SHORT AS THE CHIP BESIDE IT (user report 2026-12-05: "the undo
    // cta height is too much — make it as narrow in terms of height as possible").
    // A correction does not need a 44px face: the visible button is 26px, level
    // with the status pill it sits under, and the inset pseudo-element keeps the
    // 44px touch target the accessibility floor asks for — the same trade the
    // maybe-place rows make.
    + '.trf-wp-undo{flex:0 0 auto;min-height:26px;padding:0 9px;gap:4px;position:relative;display:inline-flex;align-items:center;border:0;border-radius:7px;background:rgba(148,163,184,0.12);color:var(--text-secondary,#94a3b8);font-family:inherit;font-size:10px;font-weight:700;letter-spacing:0;text-transform:none;cursor:pointer}'
    + '.trf-wp-undo::after{content:"";position:absolute;inset:-9px -6px}'
    + '.trf-wp-undo:hover{background:rgba(148,163,184,0.22);color:#e2e8f0}'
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
    // The map + the stop-count subline are ONE collapsible region (user request
    // 2026-11-21): collapsed for a user who has never chosen, remembered once
    // they have. Hidden through the ATTRIBUTE, not an inline style, so one rule
    // owns the hide and the map layer can re-measure on reveal.
    + '.trf-sub[hidden],.trf-map-wrap[hidden]{display:none !important}'
    + '.trf-foot{margin-top:auto;display:flex;gap:8px;position:sticky;bottom:0;z-index:5;padding:10px 0 calc(10px + env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,rgba(15,23,42,0) 0%,var(--panel-bg,var(--bg-panel,#0f172a)) 18%,var(--panel-bg,var(--bg-panel,#0f172a)) 100%)}'
    + '.trf-foot[hidden]{display:none !important}'
    + '.trf-foot .atf-sub-btn{flex:1;min-height:44px;padding:7px 10px;border-radius:8px;font-family:inherit;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);color:var(--text-secondary,#94a3b8);margin:0}'
    + '.trf-foot .atf-sub-btn:hover{background:rgba(255,255,255,0.1);color:#fff}'
    + '.trf-foot .atf-sub-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.trf-foot .atf-tl-ico{display:inline-flex;align-items:center;color:#fbbf24}'
    + '.trf-foot .atf-tl-ico .ul-ico-svg{width:1em;height:1em;stroke:currentColor}'
    + '.trf-foot .atf-foot-break:hover{background:rgba(251,191,36,0.16);border-color:rgba(251,191,36,0.42);color:#fde68a}'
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
    dist: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 9v6"></path><path d="M19 9v6"></path><path d="M8 12h8"></path></svg>',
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
      '<div class="trf-live" id="trf-live" data-bind="trf-live">' +
        '<div class="trf-hero">' +
          '<div class="trf-route" data-bind="trf-route">--</div>' +
          // NO "Show the map" CONTROL HERE (user request 2026-11-23): this
          // widget always shows the map, so a button whose only job was to
          // reveal it was a step with nothing on the other side.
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
        '<div class="trf-map-wrap" data-bind="trf-map-wrap">' +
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
        // The nearby-places list is NOT a footer block any more: it is painted
        // inside the current stop's row (`currentRowExtra` in
        // RouteUiHelpers.routeStopRows), so the list and the stop that asks for
        // a check-in are one reading unit (user request 2026-11-27).
        '<div class="trf-wps" role="list" aria-label="' + _esc(_t('widget.tripRoute.waypoints', 'Stops')) + '" data-bind="trf-wps"></div>' +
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

  // NO ROUTE IS NOT NO PLAN (user request 2026-12-02: "if route is not loaded we
  // need to use the duration based on the trip's window"). The Duration tile
  // read `--` whenever the track carried no routing ETA, which says the trip has
  // no length rather than that it has no track. The plan's own start → planned
  // return is a fact the card can state without one.
  function _planWindowSec() {
    var draft = _readDraftForRoute();
    if (!draft) return 0;
    var startMs = 0;
    try {
      var sd = new Date(draft.startDate);
      if (!isNaN(sd.getTime())) startMs = sd.getTime();
    } catch (_) { startMs = 0; }
    if (!startMs) return 0;
    var endMs = 0;
    try {
      // The designer's own end rule (sub-day, day trip, overnight, multi-day)
      // when it is loaded; the duration arithmetic is the partial-boot fallback.
      if (typeof window !== 'undefined' && typeof window.tdTripEndDate === 'function') {
        var end = window.tdTripEndDate(draft);
        if (end && typeof end.getTime === 'function' && !isNaN(end.getTime())) endMs = end.getTime();
      }
    } catch (_) { endMs = 0; }
    if (!endMs) {
      var dur = Number(draft.durationDays);
      if (isFinite(dur) && dur > 0) endMs = startMs + dur * 86400000;
    }
    if (!endMs || endMs <= startMs) return 0;
    return Math.round((endMs - startMs) / 1000);
  }

  // The tile's window state, painted wherever the route cannot time itself.
  function _paintWindowDuration(slotEl) {
    try {
      var sec = _planWindowSec();
      setBind(slotEl, 'trf-dur', sec > 0 ? _fmtDuration(sec) : '--');
      setBind(slotEl, 'trf-dur-lbl', sec > 0
        ? _t('widget.tripRoute.durationWindow', 'Plan window')
        : _t('widget.tripRoute.durationPlan', 'Plan duration'));
      var tile = (slotEl && typeof slotEl.querySelector === 'function')
        ? slotEl.querySelector('#trf-dur-tile') : null;
      if (tile && sec > 0 && typeof tile.setAttribute === 'function') {
        tile.setAttribute('title', _t('widget.tripRoute.durationWindowHint',
          'The trip\u2019s planned window \u2014 its start to its planned return. No route is loaded to time.'));
      }
    } catch (_) { /* the tile keeps its dash */ }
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

  /** The trip's start, read through the store's own rule (the same one
   *  `_checkinState` filters with), or null when nothing states it. */
  function _tripStart(data) {
    var WC = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
    try {
      if (WC && typeof WC.tripStartMs === 'function') return WC.tripStartMs(_readDraftForRoute());
    } catch (_) { return null; }
    return null;
  }

  /** The route-scoped check-in bucket — same key rule as the card + the AT. */
  function _routeKey(data) {
    // The SAME one rule the route card uses (user request 2026-11-21): the
    // trip's own route id wins, through the shared helper. The route data's id
    // is the fallback for a host that assembled a route the draft does not
    // name, never an override — two surfaces reading two buckets is how a
    // check-in lands where the other one cannot see it.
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
    var fallback = { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' }[mode] || '';
    var label = fallback;
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    if (RH && RH.TRANSPORT_EMOJI && RH.TRANSPORT_LABELS) {
      emoji = RH.TRANSPORT_EMOJI[mode] || emoji;
      label = RH.TRANSPORT_LABELS[mode] || label;
    }
    var key = 'widget.tripRoute.transport.' + mode;
    var localized = _t(key, fallback);
    if (localized && localized !== key) label = localized;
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

  /** The row's badge for ONE place: the place TYPE's stroke glyph from the
   *  shared catalog, tinted with the type's own family colour — not a bare
   *  emoji, which is a font's opinion and says "some place" for every place
   *  (user report 2026-12-12: the nearby list showed 📍 for a water source, a
   *  shelter and a restaurant alike). A place with no type, or a custom one,
   *  keeps the neutral pin, which is what the map draws for it too.
   *  Returns `{ html, tint }`; `tint` is '' when the shared module is absent,
   *  so the row falls back to its own colour rather than to a wrong one. */
  function _poiTypeGlyph(poi) {
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    var key = (poi && poi.pointType) ? String(poi.pointType) : '';
    if (key === 'location') key = '';
    var layout = 'viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor"'
      + ' stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
    // The neutral pin: the catalog's own answer for "no type".
    var neutral = '<svg ' + layout + '>'
      + '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path>'
      + '<circle cx="12" cy="11" r="2"></circle></svg>';
    if (!RH || typeof RH.pointTypeSvgHtml !== 'function') return { html: neutral, tint: '' };
    var html = '';
    try { html = RH.pointTypeSvgHtml(key, 12) || ''; } catch (_) { html = ''; }
    var tint = '';
    try { tint = (typeof RH.pointTypeTint === 'function') ? RH.pointTypeTint(key) : ''; } catch (_) { tint = ''; }
    return { html: html || neutral, tint: String(tint || '') };
  }

  function _trfPoiPinHtml() {
    return '<span aria-hidden="true" style="display:flex;align-items:center;justify-content:center;width:100%;height:100%">'
      + '<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" focusable="false">'
      + '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path>'
      + '<circle cx="12" cy="11" r="2"></circle></svg></span>';
  }

  /** Every saved place the route passes — the ONE answer the pins and the list
   *  read (`routePoisNearby`: POI_NEARBY_MAX_KM measured to the route LINE).
   *  `km` is the distance TO THE ROUTE the rule already computed. */
  function _trfNearbyPois(points) {
    try {
      var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (!RH || typeof RH.routePoisNearby !== 'function') return [];
      if (!Array.isArray(points) || points.length < 2) return [];
      var hits = RH.routePoisNearby(points) || [];
      var out = [];
      for (var i = 0; i < hits.length; i++) {
        var hit = hits[i] || {};
        var poi = hit.poi;
        if (!poi) continue;
        var plat = Number(poi.lat);
        var plon = Number(poi.lon);
        if (!isFinite(plat) || !isFinite(plon)) continue;
        out.push({
          lat: plat,
          lon: plon,
          name: String(poi.name || hit.name || '').trim(),
          // The type travels with the place so the full map can draw the pin
          // this panel already knows it is (water, camp, …), not a blank dot.
          pointType: String(poi.pointType || ''),
          customPointType: String(poi.customPointType || ''),
          km: (typeof hit.routeKm === 'number' && isFinite(hit.routeKm)) ? hit.routeKm : null
        });
      }
      return out;
    } catch (_) { return []; }
  }

  /** The pins: every detected place EXCEPT the ones a numbered stop already
   *  marks — a second marker under a stop chip is noise, not information. */
  function _trfPoiPins(points, wps) {
    var all = _trfNearbyPois(points);
    if (!all.length) return [];
    var taken = {};
    for (var i = 0; i < (wps || []).length; i++) {
      var w = wps[i] || {};
      if (typeof w.lat === 'number' && typeof w.lon === 'number') {
        taken[w.lat.toFixed(5) + ',' + w.lon.toFixed(5)] = true;
      }
    }
    var out = [];
    for (var j = 0; j < all.length; j++) {
      var key = all[j].lat.toFixed(5) + ',' + all[j].lon.toFixed(5);
      if (taken[key]) continue;
      taken[key] = true;
      out.push(all[j]);
    }
    return out;
  }

  function _trfDrawRoutePois(host, points, wps) {
    if (!host) return;
    var map = host._tdLeafletMap;
    if (!map) return;
    var L = (typeof window !== 'undefined') ? window.L : null;
    if (host._trfPoiGroup) {
      try { map.removeLayer(host._trfPoiGroup); } catch (_) {}
      host._trfPoiGroup = null;
    }
    if (!L || typeof L.layerGroup !== 'function') return;
    var pins = _trfPoiPins(points, wps);
    if (!pins.length) return;
    var group = L.layerGroup();
    for (var i = 0; i < pins.length; i++) {
      var marker;
      try {
        marker = L.marker([pins[i].lat, pins[i].lon], {
          icon: L.divIcon({
            html: _trfPoiPinHtml(), className: 'tr-poi-marker',
            iconSize: [16, 16], iconAnchor: [8, 8]
          }),
          keyboard: false, riseOnHover: true
        });
      } catch (_) { continue; }
      if (pins[i].name && typeof marker.bindTooltip === 'function') {
        try { marker.bindTooltip(pins[i].name, { direction: 'top', offset: [0, -8], className: 'tr-poi-tip', permanent: false }); } catch (_) {}
      }
      group.addLayer(marker);
    }
    group.addTo(map);
    host._trfPoiGroup = group;
  }

  /** The LIST of detected places (user request 2026-11-27: "include the POI
   *  detected"). One row per place, stating how far it sits from the route, and
   *  each row is a door to the Nearby POIs view — the surface that can show the
   *  place on a map and filter it. Hidden when nothing is detected. */
  function _renderNearbyPois(slotEl, points, wps) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    // What this panel last measured, so a re-painted stop list can refill the
    // box it just re-created without recomputing the route line.
    slotEl._trfNearbyPts = points;
    // The box lives INSIDE the stop rows now, so it is looked up through the
    // rows host that painted it (the panel may not hold it directly).
    var rowsHost = (typeof slotEl.querySelector === 'function')
      ? slotEl.querySelector('[data-bind="trf-wps"]') : null;
    var root = rowsHost || slotEl;
    var box = root.querySelector('[data-bind="trf-pois"]');
    var list = root.querySelector('[data-bind="trf-pois-list"]');
    if (!box || !list) return;
    var RH = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
    // WHICH STOP HOSTS THIS BOX, and therefore what "nearby" means. The box
    // rides ONE stop's row (the one the walk is heading to), so a place beside
    // the route 8 km before that stop is NOT beside the stop — listing it there
    // said "nearby places" and then "0,8 km from the route" under a stop it
    // never approaches (user report 2026-12-05: "the POI is not near by the
    // second waypoint, it is like 8km away!").
    var stopIdx = -1;
    try { stopIdx = Number(box.getAttribute('data-trf-pois-stop')); } catch (_) { stopIdx = -1; }
    var stopWp = (isFinite(stopIdx) && stopIdx >= 0 && Array.isArray(wps)) ? (wps[stopIdx] || null) : null;
    var pois = [];
    if (stopWp) {
      // The radius and the distance are the shared rule's (`poisNearStop` is
      // `poisWithinKm` around one stop), so this list and the row's own count
      // can never describe "nearby" two ways. Distances are measured TO THE
      // STOP now, which is the claim the header makes.
      var all = _trfNearbyPois(points);
      var nearStop = (RH && typeof RH.poisWithinKm === 'function')
        ? RH.poisWithinKm(all, Number(stopWp.lat), Number(stopWp.lon),
          (typeof RH.POI_NEARBY_MAX_KM === 'number') ? RH.POI_NEARBY_MAX_KM : 2)
        : [];
      for (var ni = 0; ni < nearStop.length; ni++) {
        var hitPoi = nearStop[ni].poi || null;
        if (!hitPoi) continue;
        pois.push({
          lat: hitPoi.lat,
          lon: hitPoi.lon,
          name: hitPoi.name,
          pointType: hitPoi.pointType,
          customPointType: hitPoi.customPointType,
          // The distance this row states is the one it is asking about.
          km: (typeof nearStop[ni].km === 'number' && isFinite(nearStop[ni].km)) ? nearStop[ni].km : null
        });
      }
    }
    if (!pois.length) {
      list.innerHTML = '';
      box.hidden = true;
      return;
    }
    // CLOSEST FIRST (user request 2026-12-08: "show just the closest and
    // mention that there are a few more"). The radius is documented as sorted,
    // but this list is the thing the reader trusts, so the order is stated here
    // rather than inherited: `km` is what each row prints, so it is what it
    // sorts on. A place with no measured distance goes last, never first.
    pois = pois.slice().sort(function (a, b) {
      var ka = (a.km == null) ? Infinity : a.km;
      var kb = (b.km == null) ? Infinity : b.km;
      return ka - kb;
    });
    // A row OPENS THE MAP on its place (user request 2026-11-27): the same
    // read-only route map the preview opens, framed on the place you pressed —
    // not the Nearby POIs panel, which was a different destination from the one
    // the map beside it opens. The list is cached so the press can read the
    // place by row index (coordinates in markup would be a second copy).
    slotEl._trfNearbyPoisList = pois;
    var openLbl = _t('widget.tripRouteFull.poisOpenMap', 'Show {name} on the map');
    var rowHtml = [];
    for (var i = 0; i < pois.length; i++) {
      var nm = pois[i].name || _t('widget.tripRouteFull.poiUnnamed', 'Saved place');
      var glyph = _poiTypeGlyph(pois[i]);
      var kmTxt = '';
      if (pois[i].km != null && RH && typeof RH.fmtRouteDist === 'function') {
        try {
          var dist = RH.fmtRouteDist(pois[i].km);
          if (dist) kmTxt = _t('widget.tripRouteFull.poiFromStop', '{km} from this stop').replace('{km}', dist);
        } catch (_) { kmTxt = ''; }
      }
      rowHtml.push('<button type="button" class="trf-pois-row" data-trf-poi="' + i + '"'
        + ' aria-label="' + _esc(openLbl.replace('{name}', nm)) + '"'
        + (kmTxt ? ' title="' + _esc(kmTxt) + '"' : '') + '>'
        + '<span class="trf-pois-ico" aria-hidden="true"'
        + (glyph.tint ? ' style="color:' + _esc(glyph.tint) + '"' : '') + '>'
        + glyph.html + '</span>'
        + '<span class="trf-pois-name">' + _esc(nm) + '</span>'
        + (kmTxt ? '<span class="trf-pois-km">' + _esc(kmTxt) + '</span>' : '')
        + '<span class="trf-pois-go" aria-hidden="true">\u2192</span>'
        + '</button>');
    }
    // THE CLOSEST THREE, THEN THE REST ON REQUEST (user request 2026-12-08:
    // "we have too many POIs nearby … show just the closest and mention that
    // there are a few more, and click here to see them all"). A stop inside a
    // town answers with twenty bars, churches and water taps, and that wall
    // pushed the check-in this row exists for off the card. The tail is the
    // SAME markup inside a native <details>, so nothing is lost, the rows keep
    // their indices (the map press reads the cached list), and the disclosure
    // needs no listener of its own.
    var visibleRows = 3;
    var rows = rowHtml.slice(0, visibleRows).join('');
    if (rowHtml.length > visibleRows) {
      rows += '<button type="button" class="trf-pois-more" data-trf-pois-all="1">'
        + _esc(_t('widget.tripRouteFull.poisMore', 'See all {n} places')
          .replace('{n}', String(rowHtml.length)))
        + '</button>';
    }
    list.innerHTML = rows;
    box.hidden = false;
  }

  /** The Nearby POIs view — the same door the on-trail POI cell uses (one
   *  destination for one question), with the panel id as the fallback. */
  function _openNearbyPoisPanel() {
    if (typeof window === 'undefined') return false;
    if (typeof window.globalOpenWidgetFullPanel === 'function') {
      try { if (window.globalOpenWidgetFullPanel('NearbyTrails')) return true; } catch (_) { /* fall through */ }
    }
    if (typeof window.globalShowPanel === 'function') {
      try { if (window.globalShowPanel('nearby-trails')) return true; } catch (_) { /* no panel */ }
    }
    return false;
  }

  // ZOOM TO FIT, FRAMED BY THIS PANEL (user request 2026-11-23: "half the
  // height and zoom to fit (only in that component)"). The shared seam fits
  // once at render, but Leaflet caches the container size at creation and this
  // strip is half the box every other preview uses — so re-measure first, then
  // fit the route's own vertices with a tight padding that suits 105px instead
  // of leaving the shared 24–30px gutter to eat half of it. Component-local on
  // purpose: no other preview changes its framing, and every call is guarded so
  // a host without Leaflet (the SVG fallback) keeps the shared render's view.
  function _fitRouteMap(host, points) {
    try {
      var inst = host && host._tdLeafletMap;
      if (!inst || typeof inst.fitBounds !== 'function') return;
      if (typeof inst.invalidateSize === 'function') inst.invalidateSize();
      var lls = [];
      for (var i = 0; i < (points || []).length; i++) {
        var p = points[i];
        if (p && isFinite(p.lat) && isFinite(p.lon)) lls.push([p.lat, p.lon]);
      }
      if (lls.length < 2) return;
      // Plain [lat, lon] pairs: `fitBounds` normalises them through
      // `L.latLngBounds` itself, so this panel holds no `window.L` handle of
      // its own and a host without Leaflet simply has no instance to fit.
      inst.fitBounds(lls, { padding: [16, 16] });
    } catch (_) { /* a map that cannot fit keeps the shared render's view */ }
  }

  function _drawMap(slotEl, points, stops, tripData, tripStats, coveredEndIndex) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var wrap = slotEl.querySelector('.trf-map');
    if (!wrap) return;
    // The map region states what it has (user report 2026-11-27): with no line
    // to draw, the whole region collapses, and the full-screen CTA goes with it
    // — a button offering a bigger view of nothing, floating over an empty box,
    // is what the panel used to show. A route that merely could not be DRAWN
    // (offline, or a boot without the map module) keeps its box and its
    // explanation, because that state has something to say; it still loses the
    // CTA, because there is nothing larger to open.
    var outer = slotEl.querySelector('[data-bind="trf-map-wrap"]');
    var expBtn = slotEl.querySelector('[data-bind="trf-map-expand"]');
    // ONE LOCATION IS STILL A MAP. A trip whose start and destination are the
    // same place — a there-and-back with no destination picked, or a loop the
    // router gave no geometry for — arrives with one drawable point and no
    // line, and this panel used to collapse the whole region for it: a trip
    // WITH coordinates showed no map unless a saved route supplied a second
    // point (user report 2026-11-29: "it shows when we have a saved route
    // loaded but it should work without it as well"). A place still draws —
    // the shared single-location preview centres on it.
    var hasLine = !!(points && points.length >= 2);
    var hasSpot = !hasLine && !!(points && points.length === 1
      && isFinite(points[0].lat) && isFinite(points[0].lon));
    if (outer) outer.hidden = !(hasLine || hasSpot);
    // The full-screen CTA stays a route's action: there is no larger view of a
    // single point to offer.
    if (expBtn) expBtn.hidden = !hasLine || expBtn._trfCanOpen === false;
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
    if (hasSpot) {
      // The point's own name rides into the marker tooltip; the shared renderer
      // owns the icon and the framing.
      var spotName = '';
      try {
        spotName = (stops && stops[0] && stops[0].name) ? String(stops[0].name) : '';
      } catch (_) { spotName = ''; }
      // A host is the shared module's markup: without it there is no box to
      // centre on, so the region stands down like the line path does.
      if (!host) { if (outer) outer.hidden = true; return; }
      var drewSpot = false;
      try {
        if (ml && typeof ml.renderLocationPreview === 'function') {
          drewSpot = ml.renderLocationPreview({
            host: host, lat: points[0].lat, lon: points[0].lon, zoom: 13, label: spotName
          });
        }
      } catch (_) { drewSpot = false; }
      if (empty) empty.hidden = drewSpot;
      return;
    }
    if (!host || !ml || typeof ml.renderMiniRouteMap !== 'function') {
      // A route exists but nothing could be drawn into it: keep the region (its
      // own explanation is the state) and drop the CTA — there is no larger
      // view of an undrawn map.
      if (expBtn) expBtn.hidden = true;
      return;
    }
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
      // The same numbered chips the sidebar preview draws (user request
      // 2026-11-27: "unify the map preview route's symbols"), numbered by the
      // route's own stop count so the panel's last chip never says "2" on a
      // five-stop trip.
      // `stops` here is the WHOLE chain (origin, middles, destination) — the
      // shared resolver returns every located waypoint with its role — so the
      // destination's ordinal is the LAST stop's own ordinal, not one past the
      // number of stops (user report 2026-11-28: "the last waypoint shows as 4
      // instead of 3" on a three-stop out-and-back). Ordinals are chain
      // positions (`index + 1`), so the maximum wins over the array length when
      // an unlocatable stop was dropped.
      var endOrdinal = 0;
      if (stops && stops.length) {
        for (var sxi = 0; sxi < stops.length; sxi++) {
          if (stops[sxi] && typeof stops[sxi].index === 'number') {
            endOrdinal = Math.max(endOrdinal, stops[sxi].index + 1);
          }
        }
        if (!endOrdinal) endOrdinal = stops.length;
      }
      drawn = ml.renderMiniRouteMap({
        host: host, points: points, stops: enrichedStops, fitPadding: [16, 16], weight: 4,
        startLabel: 1, endLabel: endOrdinal || 2,
        interactive: true,
        // Forwarded VERBATIM: the rule's answer is already a line index (-1 for
        // "no split"), and the shared drawing seam decides whether a given index
        // is a usable split. A `> 0` guard here silently restated that rule.
        coveredEndIndex: (typeof coveredEndIndex === 'number') ? coveredEndIndex : -1
      });
    } catch (_) { drawn = false; }
    // A <2-point route has no line to draw — surface the reason, not a blank box.
    if (empty) empty.hidden = !!drawn;
    // Still the map's own answer, not the mount's guess: an undrawn map is not
    // something a full-screen view can open.
    if (expBtn) expBtn.hidden = !drawn || expBtn._trfCanOpen === false;
    if (drawn) host.hidden = false;
    // The shared seam framed the route for a 210px preview; this strip is half
    // that, so it frames the route for the box it actually has.
    if (drawn) _fitRouteMap(host, points);
    if (drawn) {
      var wpsForPoi = (tripData && Array.isArray(tripData.waypoints)) ? tripData.waypoints : [];
      _trfDrawRoutePois(host, points, wpsForPoi);
    }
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
    if (host && host._trfPoiGroup && host._tdLeafletMap) {
      try { host._tdLeafletMap.removeLayer(host._trfPoiGroup); } catch (_) {}
      host._trfPoiGroup = null;
    }
    if (host && ml && typeof ml.destroyMiniRouteMap === 'function') {
      try { ml.destroyMiniRouteMap(host); } catch (_) { /* best-effort */ }
    }
  }

  // ── Mount / unmount ─────────────────────────────────────────────

  function mountTripRouteFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    // The panel is ONE component with two hosts: the inspector slot, and the
    // Active Trip's Route & Stops tab. `idPrefix` keeps the tab's copy from
    // claiming the ids the inspector copy owns (both can exist in one document)
    // — `trf-live`, `trf-details-toggle`, `trf-foot-*` stay unique per mount.
    var idp = String(props.idPrefix || '');
    var tpl = TEMPLATE;
    if (props.embedded) {
      // The tab already names the surface; a second title + badge bar is
      // chrome the host provides.
      tpl = tpl.replace(/<div class="at-insp-panel-head">[\s\S]*?<\/div>/, '');
      // One class carries the whole simplification (hero name, tiles, map
      // controls), so the two hosts stay ONE component with one markup.
      tpl = tpl.replace('class="at-insp-panel trf-body"', 'class="at-insp-panel trf-body trf-body--embedded"');
    }
    if (idp) {
      tpl = tpl.replace(/\bid="([a-zA-Z0-9-]+)"/g, function (_m, id) { return 'id="' + idp + id + '"'; })
        .replace(/aria-labelledby="at-insp-trip-route-title"/, 'aria-labelledby="' + idp + 'at-insp-trip-route-title"')
        .replace(/aria-controls="trf-details-body"/, 'aria-controls="' + idp + 'trf-details-body"');
    }
    slotEl.innerHTML = tpl;
    if (props.embedded) {
      // The map here is a passive preview (no gestures, no controls), so the
      // WHOLE box is the "open the full map" press instead of a dead surface the
      // reader has to find the corner icon on. The button stays the one action.
      try {
        var _wrap = slotEl.querySelector('.trf-map-wrap');
        var _exp = slotEl.querySelector('[data-bind="trf-map-expand"]');
        if (_wrap && _exp && _wrap.addEventListener) {
          _wrap.addEventListener('click', function (ev) {
            if (ev && ev.target && ev.target.closest
                && ev.target.closest('[data-bind="trf-map-expand"]')) return;
            if (typeof _exp.click === 'function') _exp.click();
          });
        }
      } catch (_) { /* a host without a map still renders the panel */ }
    }
    function _byId(base) {
      return (slotEl && typeof slotEl.querySelector === 'function')
        ? slotEl.querySelector('#' + idp + base) : null;
    }

    var live = _byId('trf-live');
    var empty = slotEl.querySelector('[data-bind="trf-empty"]');

    // THE MAP AND THE STOP COUNT ARE ALWAYS SHOWN HERE (user request
    // 2026-11-23: "hide this in the trip route full widget — we always show the
    // map there"). This panel IS the route's full view, so a control that hid
    // its own subject was a step with nothing on the other side. The toggle
    // button, the localStorage preference it wrote and the test seam that drove
    // it are retired together: nothing sets `hidden` on this region any more, so
    // Leaflet measures a real box at init instead of being re-measured after a
    // reveal.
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
    // A loop's return leg is not in the router's Start → Finish geometry; the
    // shared rule appends it (real segment geometry when the route has it, else
    // the straight hop) so this panel's split can draw it as AHEAD too.
    if (RH && typeof RH.routeClosedLoopPoints === 'function') {
      linePts = RH.routeClosedLoopPoints(data, linePts);
    }
    var renderable = stopPts;

    // A route needs two points to be a route; one point is a trip start, which
    // the card already explains — this panel is the full view of a real track.
    // A calculated track without located stops is still a track, so the
    // geometry counts on its own.
    if (!data || ((renderable.length < 2 && linePts.length < 2) && !(data && data._derivedReturnTrip && wps.length >= 2))) {
      if (live) live.style.display = 'none';
      if (empty) empty.style.display = 'block';
      setBind(slotEl, 'trf-badge', '--');
      // The tiles travel with the live block, but the value is still answered:
      // a panel that later shows them must not show a dash for a sized trip.
      _paintWindowDuration(slotEl);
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
    // …and when even that has nothing to measure (no route, or a chain with no
    // length), the TRIP'S WINDOW answers: it is the plan's length, which is what
    // the tile claims to state.
    var durFromWindow = false;
    if (!durCell.text || durCell.text === '--') {
      var _winSec = _planWindowSec();
      if (_winSec > 0) {
        durCell = { text: _fmtDuration(_winSec), estimated: false };
        durFromWindow = true;
      }
    }
    setBind(slotEl, 'trf-dur', durCell.text);
    // The tile is the PLAN's duration, not what is left of it — labelled as
    // such so it cannot be read as "time remaining" beside the pace row.
    setBind(slotEl, 'trf-dur-lbl', durFromWindow
      ? _t('widget.tripRoute.durationWindow', 'Plan window')
      : _t('widget.tripRoute.durationPlan', 'Plan duration')
        + (durCell.estimated ? ' ' + _t('widget.tripRoute.estSuffix', 'est.') : ''));
    if (durFromWindow) {
      var winTile = _byId('trf-dur-tile');
      if (winTile && typeof winTile.setAttribute === 'function') {
        winTile.setAttribute('title', _t('widget.tripRoute.durationWindowHint',
          'The trip\u2019s planned window \u2014 its start to its planned return. No route is loaded to time.'));
      }
    } else if (durCell.estimated) {
      var durTile = _byId('trf-dur-tile');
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
     * The places the on-route map may log from: the nearby POIs this panel
     * already lists, plus every stop the trip has NOT visited yet — a resupply
     * or camp stop is a stop, and the walker standing at one wants to check in
     * there instead of waiting for it to be "next" (user request). Checked stops
     * are left out so the HUD never offers a press that is a no-op, and the id
     * is the card's own (`_wpId`), so a record written here is the one the card
     * and the trip progress read.
     */
    function _trfRouteLivePlaces(mapPois) {
      var WCp = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
      var out = [];
      var i;
      var list = Array.isArray(mapPois) ? mapPois : [];
      for (i = 0; i < list.length; i++) {
        var p = list[i] || {};
        if (!p.name || !isFinite(Number(p.lat)) || !isFinite(Number(p.lon))) continue;
        // The place's POINT TYPE travels with it: the HUD draws the canonical
        // glyph and tint for that type, so a water/shop/camp place is
        // recognisable at a glance instead of every row wearing one pin.
        out.push({
          kind: 'poi', name: p.name,
          lat: Number(p.lat), lon: Number(p.lon),
          pointType: p.pointType || '', customPointType: p.customPointType || '',
          id: String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)
        });
      }
      var wpsL = (data && Array.isArray(data.waypoints)) ? data.waypoints : [];
      if (!WCp || !wpsL.length) return out;
      var done = {};
      try {
        var recs = WCp.loadCheckins(window.localStorage, _routeKey(data)) || [];
        if (typeof WCp.sinceFilter === 'function') recs = WCp.sinceFilter(recs, _tripStart(data));
        for (i = 0; i < recs.length; i++) {
          if (recs[i] && recs[i].wpId != null) done[String(recs[i].wpId)] = true;
        }
      } catch (_) { done = {}; }
      // Resupply / camp are the stores' own classifications (`isResupplyStop`
      // reads the resupply list, not the draft), so the label on a stop comes
      // from the store that decides it, never from a name guess here.
      var resList = [];
      var campList = [];
      try { resList = WCp.loadResupplyStops(window.localStorage, _routeKey(data)) || []; } catch (_) { resList = []; }
      try { campList = WCp.loadCampStops(window.localStorage, _routeKey(data)) || []; } catch (_) { campList = []; }
      for (i = 1; i < wpsL.length; i++) {
        var wp = wpsL[i] || {};
        if (!isFinite(Number(wp.lat)) || !isFinite(Number(wp.lon))) continue;
        var id = _wpId(WCp, wp, i);
        if (!id || done[String(id)]) continue;
        var isRes = false;
        var isCamp = false;
        try {
          isRes = !!(typeof WCp.isResupplyStop === 'function'
            && WCp.isResupplyStop(resList, _routeKey(data), id));
          isCamp = !!(typeof WCp.isCampStop === 'function'
            && WCp.isCampStop(campList, _routeKey(data), id));
        } catch (_) { isRes = false; isCamp = false; }
        out.push({
          kind: isRes ? 'resupply' : (isCamp ? 'camp' : 'stop'), stopIndex: i,
          name: wp.name || _t('widget.tripRoute.stop', 'Stop'),
          lat: Number(wp.lat), lon: Number(wp.lon),
          // The stop's own place type when it states one (a water stop keeps
          // its droplet), else the role its store assigned it.
          pointType: wp.pointType || '',
          customPointType: wp.customPointType || ''
        });
      }
      return out;
    }

    /**
     * Open this trip on the full READ-ONLY map. The drill-in is the host's own
     * (`atOpenCanvasMapReadOnly` in the Active Trip — the same one the canvas
     * map card's tap and ⛶ run), so this panel never mounts a second map rule;
     * the direct inspector mount is the fallback for a host without it.
     */
    function openFullMap() {
      var opened = false;
      // The places this panel LISTS travel with the drill-in: the preview drew
      // them (user report 2026-11-27: the route's POIs were missing from the
      // full map), so the larger view must draw the same ones. They ride
      // `focusPois` — the panel's documented "coordinates the caller points
      // at" contract — never the waypoints, so opening the map cannot turn a
      // saved place into a stop.
      var mapPois = [];
      try { mapPois = _trfNearbyPois(linePts); } catch (_) { mapPois = []; }
      var focusPois = [];
      for (var mpI = 0; mpI < mapPois.length; mpI++) {
        focusPois.push({
          lat: mapPois[mpI].lat, lon: mapPois[mpI].lon, name: mapPois[mpI].name,
          pointType: mapPois[mpI].pointType || '',
          customPointType: mapPois[mpI].customPointType || ''
        });
      }
      // ON-ROUTE MODE (user request): the map opened from a live trip is where
      // the walker is standing, so it opens with the HUD — elapsed time, pace,
      // ETA, next stop — and a Registrar for the next stop AND for the places /
      // resupply stops around it. The live knobs ride their own props; the map
      // stays read-only either way.
      var liveOpts = { routeLive: true, routeKey: _routeKey(data), liveSince: _tripStart(data) };
      // `data` here IS the trip the card drew (the same object `_drawMap` reads
      // as `tripData`): its planned distance and duration give the HUD a plan
      // rate, which is the fallback ETA before the first check-in produces a
      // measured one.
      if (data && typeof data.distance === 'number' && data.distance > 0) {
        liveOpts.routeDistanceKm = data.distance;
      }
      if (data && typeof data.duration === 'number' && data.duration > 0) {
        liveOpts.planDurationMin = data.duration / 60;
      }
      try { liveOpts.livePois = _trfRouteLivePlaces(mapPois); } catch (_) { liveOpts.livePois = []; }
      try {
        if (typeof window !== 'undefined' && typeof window.atOpenCanvasMapReadOnly === 'function') {
          var canvasEl = (typeof document !== 'undefined' && typeof document.querySelector === 'function')
            ? document.querySelector('#at-canvas') : null;
          // `focusPois` rides only when there ARE places (the host's contract:
          // an absent key means "draw your own empty viewer", not an empty list).
          var openOpts = { routeLive: liveOpts };
          if (focusPois.length) openOpts.focusPois = focusPois;
          opened = !!window.atOpenCanvasMapReadOnly(canvasEl || slotEl, null, data, openOpts);
        }
      } catch (_) { opened = false; }
      if (!opened && typeof window !== 'undefined' && window.globalRightInspector
          && typeof window.globalRightInspector.mountPanel === 'function' && data) {
        try {
          window.globalRightInspector.mountPanel('map', {
            routeId: data.routeId, routeName: data.routeName || '',
            waypoints: Array.isArray(data.waypoints) ? data.waypoints : [],
            transportMode: data.transportMode || 'walk',
            routeFeature: data.routeFeature || null, readOnly: true,
            focusPois: focusPois,
            routeLive: true, routeKey: liveOpts.routeKey, liveSince: liveOpts.liveSince,
            routeDistanceKm: liveOpts.routeDistanceKm,
            planDurationMin: liveOpts.planDurationMin,
            livePois: liveOpts.livePois
          }, { push: true, fullscreen: true });
          opened = true;
        } catch (_) { opened = false; }
      }
      return opened;
    }
    /**
     * The same read-only map, framed on ONE saved place (user request
     * 2026-11-27): the full view shows the route, that place, and — when the
     * device has a fix — the walker's own position, which the map panel draws
     * itself. `focusPois` is the panel's framing contract: the place is framed
     * with the route, never seeded as a waypoint, so opening its map cannot
     * turn it into a stop.
     */
    function openFullMapAt(poi) {
      if (!poi || !isFinite(Number(poi.lat)) || !isFinite(Number(poi.lon))) return openFullMap();
      var ri = (typeof window !== 'undefined') ? window.globalRightInspector : null;
      if (data && ri && typeof ri.mountPanel === 'function') {
        try {
          ri.mountPanel('map', {
            routeId: data.routeId, routeName: data.routeName || '',
            waypoints: Array.isArray(data.waypoints) ? data.waypoints : [],
            transportMode: data.transportMode || 'walk',
            routeFeature: data.routeFeature || null, readOnly: true,
            focusPois: [{ lat: Number(poi.lat), lon: Number(poi.lon), name: poi.name || '' }]
          }, { push: true, fullscreen: true });
          return true;
        } catch (_) { /* fall through to the plain map */ }
      }
      return openFullMap();
    }

    /**
     * The extra row under a stop: the places beside it, stated ONCE — the same
     * count the meta line used to print on its own, then the nearest place as
     * type · name · distance, and one door to the read-only map framed on it
     * (user request 2026-11-27: "perhaps combine it with '1 POI nearby: …'").
     * The shared row renderer drops its own POI line when this row is supplied,
     * because two halves of one stop must not state the count differently.
     *
     * ONE button: the check-in this row used to repeat is the stop's own CTA a
     * few lines above — a second button with the same press said nothing new
     * and, at a phone width, pushed both of them off the card.
     *
     * "Which places are near this stop" is the shared rule (`poisNearStop`), so
     * this row and the panel's place list can never count different places.
     */
    // The nearby-places list used to sit in the panel's footer as a second
    // block, and every stop also carried its own one-line POI blurb with a
    // "Map" button — the same fact stated twice, in two shapes (user request
    // 2026-11-27: "remove [the row blurb] and move [the list] under the row
    // where the user still needs to check in"). ONE block now rides the current
    // stop's own body: it is the stop the walker is standing at, so that is
    // where "what is near me" belongs. `_renderNearbyPois` still fills it (the
    // data-bind is the contract), whoever painted the row.
    function _nearbyPoisBoxHtml(wp, i) {
      return '<div class="trf-pois trf-pois--in-row" data-bind="trf-pois" hidden'
        // The refill runs after the rows are re-painted, so the hosting stop is
        // read from the markup rather than carried in a closure that a re-paint
        // would outlive.
        + ' data-trf-pois-stop="' + Number(i) + '">'
        + '<div class="trf-pois-head">' + _esc(_t('widget.tripRouteFull.poisTitle', 'Nearby places')) + '</div>'
        + '<div class="trf-pois-list" role="group" data-bind="trf-pois-list"'
        + ' aria-label="' + _esc(_t('widget.tripRouteFull.poisTitle', 'Nearby places')) + '"></div>'
        + '</div>';
    }
    var subBase = wps.length + ' ' + _t('widget.tripRoute.waypoints', 'Stops');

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
      var draft = null;
      try { draft = _readDraftForRoute(); } catch (_) { draft = null; }
      // ONE row renderer (`js/route-ui-helpers.mjs` → routeStopRows): the Active
      // Trip Route tab consumes the same function, so the two surfaces cannot
      // describe one walk two ways. Everything this panel keeps is its own —
      // the map, the legend, the remaining line, the pace row — while the rows
      // themselves are shared data → markup.
      var rowsOut = null;
      try {
        var RHS = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
        if (RHS && typeof RHS.routeStopRows === 'function') {
          rowsOut = RHS.routeStopRows({
            route: data,
            stats: stats,
            now: now,
            draft: draft,
            routeKey: _routeKey(data),
            env: window,
            t: _t,
            esc: _esc,
            fmtDist: _fmtDist,
            fmtElev: _fmtElev,
            fmtDuration: _fmtDuration,
            wpId: function (wp, i) { return _wpId(WC, wp, i); },
            hasCoords: function (wp) { return !!_wpCoords(wp); },
            currentRowExtra: _nearbyPoisBoxHtml
          });
        }
      } catch (_) { rowsOut = null; }
      if (wpsEl) wpsEl.innerHTML = rowsOut ? rowsOut.html : '';
      // The nearby-places box rides the CURRENT stop's row, so re-painting the
      // rows re-creates it empty. Refill it from the line measured for this
      // panel (a check-in re-renders the list, and the list must not vanish
      // with the row that hosted it).
      if (slotEl._trfNearbyPts) {
        try { _renderNearbyPois(slotEl, slotEl._trfNearbyPts, wps); } catch (_) { /* best-effort */ }
      }
      var _lastDoneIdx = rowsOut ? rowsOut.lastDoneIdx : -1;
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
          // The inspector's row is the LAST-HOUR warning, not the card's
          // six-hour heads-up: hours of light left only restate the plan, so
          // the row appears inside the final hour and names the golden hour
          // the walker is in by then (user request 2026-11-24).
          html = TDC.renderTrailSunWarningHtml({
            draft: draft || {},
            env: { weatherData: wData },
            maxSunsetLeftMins: 60,
            goldenHourNote: true
          }) || '';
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
      // Where the walk IS comes from the shared seam (`routeProgressEstimate`),
      // the same one the Active Trip progress bar reads: confirmed at a check-in,
      // clock-estimated inside the leg being walked. The OBSERVED pace still uses
      // the confirmed distance, because that is the walking actually recorded.
      var posKm = doneKmP;
      var isEst = false;
      try {
        var RHP = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
        if (RHP && typeof RHP.routeProgressEstimate === 'function') {
          var ciRecs = (WC && window.localStorage && typeof WC.loadCheckins === 'function')
            ? (WC.loadCheckins(window.localStorage, _routeKey(data)) || []) : [];
          var est = RHP.routeProgressEstimate({
            legs: legsP,
            routeDist: totalKmP,
            routeDuration: stats.duration,
            waypoints: wps,
            checkins: ciRecs,
            lastDoneIdx: lastDone,
            wpId: function (wp, i) { return _wpId(WC, wp, i); },
            startMs: startMsP,
            nowMs: nowMsP
          });
          if (est && isFinite(est.km)) { posKm = est.km; isEst = !!est.isEstimate; }
        }
      } catch (_) { posKm = doneKmP; isEst = false; }
      return {
        startMs: startMsP,
        nowMs: nowMsP,
        doneKm: doneKmP,
        positionKm: posKm,
        isEstimate: isEst,
        kmLeft: Math.max(0, totalKmP - posKm),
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
        // ONE observed pace. The Trip Dialer's pace suggestion reads
        // PaceEngine.checkInPace over the same check-in records; computing a
        // second average here let one panel say "1.4 km/h" while the dialer said
        // "0.5 km/h" about the same walk. When the engine is present its number
        // wins; the local division stays only as the fallback for a bare mount.
        try {
          var _pe = (typeof window !== 'undefined') ? window.PaceEngine : null;
          var _wc = (typeof window !== 'undefined') ? window.WaypointCheckins : null;
          var _store = (typeof window !== 'undefined') ? window.localStorage : null;
          if (_pe && typeof _pe.checkInPace === 'function' && _wc && _store
              && typeof _wc.loadCheckins === 'function') {
            var _recs = _wc.loadCheckins(_store, _routeKey(data)) || [];
            var _base = 0;
            try {
              if (window.RouteUiHelpers && typeof window.RouteUiHelpers.baseKphForActivity === 'function') {
                _base = Number(window.RouteUiHelpers.baseKphForActivity(data && data.activity, 0)) || 0;
              }
            } catch (_) { _base = 0; }
            var _pr = _pe.checkInPace(_recs, _base > 0 ? { baseKph: _base } : {});
            if (_pr && _pr.ok && isFinite(_pr.realKph) && _pr.realKph > 0) curKph = _pr.realKph;
          }
        } catch (_) { /* the local average stands */ }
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

      // Where the walk is, from the ONE position model (shared seam), and the
      // time at the pace ACTUALLY being walked when there is one.
      var tpR = tripProgress(lastDone);
      var kmLeft = tpR.kmLeft;
      var secLeft = tpR.curKph > 0
        ? Math.round((kmLeft / tpR.curKph) * 3600)
        : (totalKmR > 0 ? Math.round((kmLeft / totalKmR) * totalSecR) : 0);
      // `~` marks a position the clock estimated between two check-ins.
      var kmTxt = (tpR.isEstimate ? '~' : '') + _fmtDist(kmLeft);
      var stopsLeft = Math.max(0, ((now && typeof now.total === 'number') ? now.total : wps.length) - doneCount);
      var txt;
      if (stopsLeft <= 0) {
        txt = _t('widget.tripRoute.remainDone', 'Trip complete — every stop checked in');
      } else if (stopsLeft === 1) {
        txt = _t('widget.tripRoute.remainOne', '{km} · ~{time} left · 1 stop to go')
          .replace('{km}', kmTxt).replace('{time}', _fmtDuration(secLeft));
      } else {
        txt = _t('widget.tripRoute.remain', '{km} · ~{time} left · {n} stops to go')
          .replace('{km}', kmTxt).replace('{time}', _fmtDuration(secLeft))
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
        if (lastDoneIdxL < 0) {
          try {
            var infoW = (typeof window.atTripWindowEndInfo === 'function') ? window.atTripWindowEndInfo() : null;
            var draftW = _readDraftForRoute();
            var planStartW = 0;
            try { planStartW = Date.parse(String(draftW && draftW.plan && draftW.plan.start || '')) || 0; } catch (_) { planStartW = 0; }
            var sW = planStartW > 0 ? planStartW : (infoW ? Number(infoW.plannedStartMs) || 0 : 0);
            var eW = infoW ? Number(infoW.plannedEndMs) || 0 : 0;
            if (sW > 0 && !(eW > sW)) {
              var daysW = Math.max(1, Math.floor(Number(draftW && draftW.plan && (draftW.plan.days != null ? draftW.plan.days : (draftW.plan.totalDays != null ? draftW.plan.totalDays : (draftW.plan.duration != null ? draftW.plan.duration : draftW.plan.totalDurationDays)))) || 1));
              eW = sW + daysW * 86400000;
            }
            if (sW > 0 && eW > sW) fillPct = Math.max(0, Math.min(100, ((Date.now() - sW) / (eW - sW)) * 100));
          } catch (_) {}
        }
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
          routeKey: _routeKey(data),
          // The same trip-start rule the rows are read with: a previous trip's
          // record must not turn this press into a no-op.
          since: _tripStart(data)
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
      // Remembered on the node so `_drawMap` can re-assert after it knows
      // whether a map actually exists (this wiring runs before the draw).
      mapExpandBtn._trfCanOpen = !!canOpen;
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
        // A collapsed region has nothing to open (no route to draw).
        if (mapWrap.hidden) return;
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
    // The nearby-places rows: ONE delegated listener on the PANEL, not on the
    // list box — the box now lives inside the current stop's row, and the stop
    // list is re-painted on every check-in (a listener bound to the old node
    // would die with it and the rows would stop opening anything). The press
    // never reaches the map's one-tap handler beside it.
    if (typeof slotEl.addEventListener === 'function') {
      slotEl.addEventListener('click', function (e) {
        var target = e && e.target;
        if (target && typeof target.closest === 'function') {
          var allBtn = target.closest('[data-trf-pois-all]');
          if (allBtn) {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            _openNearbyPoisPanel();
            return;
          }
        }
        var row = (target && typeof target.closest === 'function')
          ? target.closest('[data-trf-poi]') : null;
        if (!row) return;
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        var idx = parseInt(row.getAttribute && row.getAttribute('data-trf-poi'), 10);
        var place = (slotEl._trfNearbyPoisList || [])[isNaN(idx) ? -1 : idx];
        if (place) openFullMapAt(place); else openFullMap();
      });
    }

    // Live-trip exits (user request 2026-11-21): Take a break and Stop trip on
    // the route pane itself. The break reads and writes the ONE break store
    // (`WaypointCheckins`), Stop trip is the same lifecycle abort the panel
    // footer asks through, behind the same shared confirmation — so the two
    // surfaces cannot describe the end of a trip differently.
    var footEl = slotEl.querySelector('[data-bind="trf-foot"]');
    var footBreakBtn = _byId('trf-foot-break');
    var footStopBtn = _byId('trf-foot-stop');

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
            // An anchor click, not `location.href =` (audit:redirect-targets):
            // the destination is the app's own maps URL, but the app never hands
            // the browser a bare navigation target — external destinations go
            // out through a link, exactly as the GPX mail funnel does.
            try {
              window.open(url, '_blank', 'noopener,noreferrer');
            } catch (_) {
              try {
                var a = document.createElement('a');
                a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
                a.style.display = 'none';
                document.body.appendChild(a);
                a.click();
                try { document.body.removeChild(a); } catch (__) {}
              } catch (__) {}
            }
          };
          var gpsApi = (typeof window !== 'undefined') ? window.TripDialedGps : null;
          if (gpsApi && typeof gpsApi.getFix === 'function') {
            gpsApi.getFix({ timeout: 6000 }).then(function (fix) {
              openDir(fix && typeof fix.lat === 'number' ? fix.lat : null, fix && typeof fix.lon === 'number' ? fix.lon : null);
            }).catch(function () { openDir(null, null); });
          } else if (navigator.geolocation && typeof navigator.geolocation.getCurrentPosition === 'function') {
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
        var toggleEl = _byId('trf-details-toggle');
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
    // The detected places, listed beside the map that pins them. Measured on
    // the ROUTE LINE (`linePts`), not on the draw points: an out-and-back with
    // one repeated vertex is short of a line to measure against.
    _renderNearbyPois(slotEl, (linePts && linePts.length >= 2) ? linePts : drawPts, wps);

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
