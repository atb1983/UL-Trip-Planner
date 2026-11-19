/* state.mjs — TripDesigner shared state (single source of truth).
 * Every file-scope declaration from the former monolith is attached to
 * globalThis. Decomposed modules read it via bare names (which resolve to the
 * global object in both the test bundler and real ES modules) and write via
 * globalThis.X. No local bindings => no cross-module divergence.
 */
// Activity glyphs and tints have ONE home: `js/activity-icons.mjs`, published as
// `globalThis.ActivityIcons` (the shell imports it before this module). The grid
// tiles below ask it instead of carrying their own SVG copies — the same
// drawing, tint and id normaliser every other surface uses.
function tdActivityIcon(id) {
  var api = (typeof globalThis !== 'undefined') ? globalThis.ActivityIcons : null;
  return (api && typeof api.svg === 'function') ? api.svg(id) : '';
}
function tdActivityTint(id) {
  var api = (typeof globalThis !== 'undefined') ? globalThis.ActivityIcons : null;
  return (api && typeof api.tint === 'function') ? api.tint(id) : 'currentColor';
}
globalThis.TD_HERO_CHIPS_MARKUP = (typeof window !== 'undefined' && window.TripSummaryChips && window.TripSummaryChips.CHIP_TEMPLATE)
    ? window.TripSummaryChips.CHIP_TEMPLATE
    : '<span class="trip-chip" data-chip="location" hidden><span class="trip-chip-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgPin || '📍') + '</span><span class="trip-chip-txt"></span></span>' +
      '<span class="trip-chip" data-chip="activity" hidden><span class="trip-chip-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgMountain || '') + '</span><span class="trip-chip-txt"></span></span>' +
      '<span class="trip-chip" data-chip="crew" hidden><span class="trip-chip-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgUser || '👤') + '</span><span class="trip-chip-txt"></span></span>' +
      '<span class="trip-chip" data-chip="start" hidden><span class="trip-chip-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCalendar || '📅') + '</span><span class="trip-chip-txt"></span></span>' +
      '<span class="trip-chip" data-chip="duration" hidden><span class="trip-chip-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgClock || '⏱') + '</span><span class="trip-chip-txt"></span></span>';
globalThis.TD_HERO_RING_MARKUP =
    '<span class="td-ready-indicator" id="td-hero-ring" role="img" aria-label="Trip readiness: 0 of 5 required fields complete" title="0 of 5 required fields complete" data-hr-ring="1">' +
      '<span class="td-ready-num" id="td-hero-ring-num">0<span class="td-ready-total">/5</span></span>' +
    '</span>';
globalThis.HEADER_TEMPLATE = `
<section class="designer-card" aria-labelledby="td-title">
  <!-- Row 1 of the START BAND: the trip's identity (name, preview, chips,
       Departing badge, completion ring). Row 2 is Quick Presets, emitted
       directly below this section — the two share one card (see the
       .designer-card / .presets-banner radius split in TripDesignerView.html).
       The 64px robot tile that opened this card is GONE (user request: combine
       the hero with the presets and stop paying a display tile for one line of
       state). -->
  <div class="row1">
    <div class="td-header-content">
      <h1 id="td-title" data-i18n="designer.header.title">YOUR NEXT ADVENTURE</h1>
      <!-- The "Tell us where, when, and how" sub-line was REMOVED (user request) —
           the hero chips + trip preview below already say what the trip needs. -->
      <!-- The preview sentence ("A trip from ciudad real starting Nov 10 ·
           starts soon") repeated the chips below it AND the Departing pill to
           its right, so it is visually hidden now: the chips say where, when and
           how in scannable form, the pill says how soon. It stays in the DOM as
           the start band's live region — that is what announces a change for a
           screen reader, and the chips do not. -->
      <div class="trip-preview sr-only" id="trip-preview" aria-live="polite"></div>
      <!-- The chips are the trip's summary and they are ALWAYS visible now.
           They used to be revealed on card hover, with a three-dot "Set
           location and dates" hint swapped in underneath for everyone else —
           which meant a mouse user, a keyboard user and a touch user saw three
           different headers (and a keyboard user saw no summary at all until
           something inside the card took focus). The hint element and its
           swap are gone with the hover rule. -->
      <div class="td-hero-chips" id="td-hero-chips" aria-label="Trip summary chips" data-i18n-aria-label="designer.hero.tripSummaryChipsAria">
        ${TD_HERO_CHIPS_MARKUP}
      </div>
    </div>
    <!-- Day + Time badge (right of the trip preview/name) — pretty green→
         cyan pill fed by tdRefreshHeroStart from state.startDate (same
         surface the Active Trip hero reuses). Hidden until a start is set. -->
    <div class="td-hero-end">
      <div class="td-hero-start" id="td-hero-start" hidden>
        <span class="td-hero-start-ico" aria-hidden="true"><svg class="td-hero-start-ico-svg" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="13" r="8"></circle><path d="M12 9v4l3 2"></path><path d="M9 3h6"></path><path d="M12 3v2"></path></svg></span>
        <span class="td-hero-start-day" id="td-hero-start-day">—</span>
        <span class="td-hero-start-sep" aria-hidden="true">·</span>
        <span class="td-hero-start-time" id="td-hero-start-time">—</span>
        <span class="td-hero-start-count" id="td-hero-start-count" hidden></span>
        <button type="button" class="td-when-fix-btn" id="td-hero-fix-past" style="display:none;" title="Set start to now" data-i18n-title="designer.insp.pastFixTitle" data-i18n="designer.insp.pastFixBtn">Fix</button>
      </div>
      <!-- The live now-clock was REMOVED (user request): the current date +
           time belongs to the shared shell footer pill (#footer-datetime),
           never duplicated in the designer hero. The completion ring is not
           here either: it measures the same required fields the deploy bar's
           hint names, so it lives in that bar (see .td-sticky-lead below). -->
    </div>
  </div>
</section>
`;
globalThis.PRESETS_BANNER_TEMPLATE = `
<section class="presets-banner" aria-label="Quick trip presets" data-i18n-aria-label="designer.presets.label" id="td-presets-banner">
  <div class="presets-banner-h" id="td-presets-toggle" role="button" tabindex="0" aria-expanded="true" aria-label="Toggle quick presets" data-i18n-aria-label="designer.presets.toggleAria">
    <span class="presets-banner-title"><span class="presets-banner-ico" aria-hidden="true">⚡</span> <span data-i18n="designer.presets.title">Quick Trip Presets</span></span>
    <!-- Starting-point gate hint: an OVERLAY that floats above the
         banner (CSS positions it absolutely over the title) while the
         banner is the ACTIVE gate — fresh plan / after Reset. Bigger than
         a header pill, bounces, and auto-dismisses after a few seconds.
         aria-hidden: decorative; the banner header is the toggle. -->
    <span class="td-gate-hint" id="td-gate-hint" aria-hidden="true">👇 <span data-i18n="designer.presets.startHere">Start here</span></span>
    <span class="td-preset-picked" id="td-preset-picked" hidden></span>
    <span class="td-preset-notset" id="td-preset-notset" data-i18n="designer.presets.notSet" hidden>— Not set</span>
    <button type="button" class="td-presets-config-btn" id="td-presets-config" aria-label="Idea settings" title="Idea settings" data-i18n-aria-label="designer.presets.configAria" data-i18n-title="designer.presets.configAria"><span class="td-presets-config-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg></span></button>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-presets" role="group" aria-label="Quick trip presets" data-i18n-aria-label="designer.presets.label" id="td-presets">
    <!-- dayhike, quickfix, weekend, backcountry, thruhike presets removed per user request -->
    <button type="button" class="td-preset" data-preset="custom" aria-pressed="false" data-preset-info="Activity: your choice\nDuration: your choice\nDistance: your choice\nCrew: your choice">
      <span class="pi" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3c.6 4.6 3 7 7.6 7.6C15 11.2 12.6 13.6 12 18.2 11.4 13.6 9 11.2 4.4 10.6 9 10 11.4 7.6 12 3Z"></path><path d="M18.5 16.5v3"></path><path d="M17 18h3"></path></svg></span>
      <span class="pn" data-i18n="designer.preset.custom">Custom</span>
      <span class="pd" data-i18n="designer.preset.custom.d">Set it all yourself</span>
    </button>
    <!-- The 🪄 "Trip idea" tile is RETIRED (user request: hide it). The ideas
         row below is the door to Inspiration — its 💡 More-ideas chip calls
         tdOpenIdeas — so the same surface keeps its entry point without a
         second chip sitting beside Custom, and the strip is one control wide. -->
    <span class="td-presets-sep" aria-hidden="true" id="td-suggested-sep"></span>
    <div class="td-suggested" id="td-suggested-presets"></div>
  </div>
      <!-- Next-step callout — appears once a starting point is picked and
           required sections are still missing, so the handoff from "picked
           a preset" to "fill the highlighted sections" is explicit. Hidden
           on a fresh roadmap / Reset; tdRefreshNextStep populates it. -->
      <div class="td-next-step" id="td-next-step" role="status" hidden>
        <span class="td-next-step-ico" aria-hidden="true">⬇</span>
        <span class="td-next-step-text" id="td-next-step-text" data-bind="next-step-text"></span>
        <!-- A ⬇ at the right edge, not the ▾ the section headers and the
             banner toggle use for "expand me": this strip is a status line
             (role="status") that points at the sections BELOW it, and it is
             deliberately excluded from the collapsed banner's click-anywhere
             re-expand, so it must not advertise a control it does not have. -->
        <span class="td-next-step-arrow" aria-hidden="true">⬇</span>
      </div>
    </section>
    `;
globalThis.TD_PRESETS_FLASH_MS = 3600;
globalThis.TD_GATE_HINT_DISMISS_MS = 4800;
globalThis.TD_PRESETS_ENTRY_FLASH_DELAY_MS = 450;
globalThis.WHERE_TEMPLATE = `
  <section class="td-form-section collapsed" role="region" aria-labelledby="td-where-title" id="td-sec-where">
    <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
      <span class="num">1</span>
      <span class="title" id="td-where-title" data-i18n="designer.where.title">Where</span>
      <span class="sec-sub-label">— Start & End point</span>
      <span class="td-sec-peek" data-peek="where"></span>
      <span class="badge" data-badge="where">✓ Set</span>
      <span class="td-sec-chevron" aria-hidden="true">▾</span>
    </div>
    <div class="td-section-body">
      <!-- THE INPUT LAYER (user request 2026-11-18: "get rid of id=\"td-route-chain\"
           and only show the roadmap component"). The pills are no longer a visible
           surface: they are the data the road renders, and the road's nodes call
           their controls (the location pickers, the clear/remove and move
           buttons). The hidden attribute keeps them out of layout AND out of
           the tab order, so the ONE visible route control is the road below. -->
      <div class="td-route-inputs" id="td-route-inputs" hidden>

      <div class="td-location-pill" id="td-pill-origin" data-field="origin" tabindex="0" role="button" aria-label="Set origin location" data-i18n-aria-label="designer.where.originPillAria">
        <span class="td-pill-ico" aria-hidden="true">📍</span>
        <span class="td-pill-text" id="td-pill-origin-text" data-i18n="designer.where.origin.empty">Set start point</span>
        <!-- Pencil edit affordance (mockup pattern): hidden until the
             pill holds a valid starting point. Mouse/touch-only visual
             hint — aria-hidden + tabindex=-1 so it never appears as a
             nested interactive control (the pill itself is the keyboard
             + screen-reader control for the same action, Enter/Space). -->
        <button type="button" class="td-pill-edit" id="td-pill-origin-edit" aria-hidden="true" tabindex="-1" aria-label="Edit start point" data-i18n-aria-label="designer.where.editStartAria">${(window.UL_ICONS || {}).svgPencil || ''}</button>
        <!-- Start-point clear affordance (user request): mirrors the end
             point's ✕ — hidden until the pill holds a value, then a
             right-aligned ✕ that REMOVES the start point. Removing it is
             not a local edit: the end point and every stop sit after the
             start, so the confirm + the discard both live in
             tdRequestClearStartPoint / tdClearStartPoint (location.mjs).
             Same aria-hidden + tabindex=-1 convention as the pencil (the
             pill itself stays the keyboard control). -->
        <button type="button" class="td-pill-clear" id="td-pill-origin-clear" aria-hidden="true" tabindex="-1" aria-label="Clear start point" title="Clear start point" data-i18n-aria-label="designer.where.clearStartAria" data-i18n-title="designer.where.clearStartAria">✕</button>
      </div>
      <!-- The route, top-down = travel order. A route is a sequence, and the
           end point is the sequence's LAST stop — it used to sit beside the
           start, above the stops that come before it, which read as "start,
           end, then some places after the end" (user request 2026-11: "the
           last stop would be the destination"). Stops are added here, between
           the start and the end, and can be reordered — tdMoveExtraStop.

           The trigger opens the Set-stop location picker; the stop pill only
           materializes once a valid location is confirmed (tdSetField creates
           it on apply). -->
      <div class="td-extra-dests" id="td-extra-dests"></div>
      <!-- The chain's last step: the END point, where every stop above it
           leads. -->
      <div class="td-location-pill td-route-dest" id="td-pill-dest" data-field="destination" tabindex="0" role="button" aria-label="Set end point" data-i18n-aria-label="designer.where.destPillAria">
        <span class="td-pill-ico" aria-hidden="true">🏁</span>
        <span class="td-pill-text" id="td-pill-dest-text" data-i18n="designer.where.dest.empty">Add end point</span>
        <!-- Destination pill pencil edit affordance (mirrors the origin
             pill): hidden until the pill holds a value, then
             right-aligned; tapping it re-opens the destination location
             picker. aria-hidden + tabindex=-1 — mouse/touch-only, no
             nested interactive control (the pill itself is the keyboard
             + screen-reader control for the same action, Enter/Space). -->
        <button type="button" class="td-pill-edit" id="td-pill-dest-edit" aria-hidden="true" tabindex="-1" aria-label="Edit end point" data-i18n-aria-label="designer.where.editEndAria">${(window.UL_ICONS || {}).svgPencil || ''}</button>
        <!-- Destination clear affordance (user request): lets the user
             remove the end point once set. Mirrors the extra-stop
             .td-pill-remove pattern — hidden until the pill is filled,
             then a right-aligned ✕ that clears the destination. Same
             aria-hidden + tabindex=-1 convention as the pencil (the
             pill itself stays the keyboard control). -->
        <button type="button" class="td-pill-clear" id="td-pill-dest-clear" aria-hidden="true" tabindex="-1" aria-label="Clear end point" title="Clear end point" data-i18n-aria-label="designer.where.clearEndAria" data-i18n-title="designer.where.clearEndAria">✕</button>
      </div>
      </div><!-- /td-route-inputs -->

    <!-- ONE ROUTE SURFACE (user request 2026-11-18): the road, its facts and
         the route lifecycle share ONE card under the pills. A loaded or
         calculated route is still this road — the pills above may stand down
         while the panel keeps showing the path, its numbers and its actions,
         so "load a route" never swaps in a different surface. -->
    <div class="td-route-panel" id="td-route-panel">
      <!-- A LITTLE ROADMAP (user request 2026-11-18): the pills name the
           places, but nothing shows them as one road. This strip draws the trip
           as linked stops in travel order, and each stop is a button that jumps
           to its pill — so the two views point at each other. Built by
           tdRenderRouteRoadmap (location.mjs) FROM THE PILLS, so it can never
           list a place the chain does not hold. It is ALWAYS on screen (user
           request 2026-11-18: "only show the roadmap component"): a filled
           place shows its name, an empty start/end is the way to set it. -->
      <div class="td-route-roadmap" id="td-route-roadmap" role="group"
        aria-label="Route map" data-i18n-aria-label="designer.where.roadmap.label" hidden>
        <span class="td-roadmap-line" aria-hidden="true"></span>
        <div class="td-roadmap-track" id="td-roadmap-track"></div>
        <!-- ROUND TRIP, SAID ON THE ROAD (user request 2026-11-18): the road
             draws the way OUT only, so a round trip has to be shown, not
             inferred. This dashed line runs back under the road and ends in an
             arrow pointing at the start; with nothing but a start point it
             becomes a spur whose length grows with the trip's distance, so an
             out-and-back is readable at a glance. Decorative — the shape
             control states the choice — so it is never focusable and the
             renderer (tdRenderRouteRoadmap) owns hidden / data-mode / width. -->
        <div class="td-roadmap-return" id="td-roadmap-return" aria-hidden="true" hidden>
          <span class="td-roadmap-return-line">
            <!-- A CURVE, not a bar (user request 2026-11-19): the line leaves the
                 last node, drops below the road and comes back to the start,
                 so the return reads as a U-turn. The arc stretches with the
                 road's width (preserveAspectRatio none) while the stroke keeps
                 its weight (non-scaling-stroke); the arrowhead is CSS so it
                 never distorts. -->
            <svg class="td-roadmap-return-arc" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <path d="M99 1 C 99 12.5, 1 12.5, 3 3" fill="none" stroke="currentColor" stroke-width="2"
                stroke-dasharray="5 4" stroke-linecap="round" vector-effect="non-scaling-stroke"></path>
            </svg>
          </span>
          <span class="td-roadmap-return-lbl" id="td-roadmap-return-lbl" data-i18n="designer.where.shape.hint">Returns to start</span>
        </div>
        <!-- ADD STOP LIVES ON THE ROAD (user request 2026-11-18: "use our new
             roadmap for all of the route handling"). It is the road's last
             node, so the control that extends the route sits on the route
             itself rather than in a row of its own under the chain. Static
             markup, not renderer output: wiring binds it once (tdWireAddStop)
             and tdRefreshAddStopCap owns its gate, disabled state and name. -->
        <button type="button" class="td-roadmap-node td-roadmap-add" id="td-roadmap-add" aria-label="Add stop" data-i18n-aria-label="designer.where.addStop" hidden>
          <span class="td-roadmap-dot" aria-hidden="true">＋</span>
          <span class="td-roadmap-name" data-i18n="designer.where.addStop">Add stop</span>
        </button>
      </div>
      <!-- Stop-cap hint (v13): discoverable BEFORE the limit is hit. Hidden
           until the route reaches the soft cap, then it names the rule (and
           at the ceiling the reason the road's Add-stop node is disabled).
           role="status" so a screen reader hears the change without a focus
           move. Filled by tdRefreshAddStopCap — never by static copy, so the
           count and the message can't disagree. -->
      <div class="td-stop-cap-hint" id="td-stop-cap-hint" role="status" hidden></div>
      <!-- Shape and distance are ONE decision line (user request
           2026-11-18: "lets have a segmented control and then the total
           distance"): the segmented control says whether the way back is
           included, and the total sitting right beside it is the number
           that choice changes — two halves of one answer, so they share a
           row. Both keep their own ids and hidden rules; the row collapses
           when neither has anything to say. -->
      <!-- Route actions live in #td-route-bar, which is the PANEL's footer
           (user request 2026-11-18: one route surface) — the panel holds the
           road, its facts and the lifecycle; the chain above holds only the
           places that feed them. -->

      <!-- Route bar: loads a saved route (fills the pills chain above) or,
           once applied, becomes an informational chip with only a ✕ clear.
           Sits BELOW the chain so the form reads top-down: pills → route.
           While a route is loaded the chain is hidden — the chip carries
           the details (start → end point · stops · km). -->
      <div class="td-route-bar" id="td-route-bar">
        <!-- The shape capsule is the BAR's first child (user request 2026-11-19:
             "move #td-route-foot inside #td-route-bar as its first child, drop
             the capsule to width: auto, and let the bar's existing flex-wrap
             decide"). On a wide rail it shares the identity line with the
             card; on a narrow one the grid wraps it above. It stays a child of
             the bar in BOTH route states, so the shape control never
             disappears with the applied card. -->
        <div class="td-route-foot" id="td-route-foot">
          <!-- ONE CAPSULE (user request 2026-11-19: "this can be integrated into 1
               single row and in a better component"). The shape choice and the
               total it changes are two halves of one answer, so they are one
               control: segmented options, a divider, then the number — instead
               of a toggle on the left and a total floating on the right. -->
          <div class="td-route-shapebar">
            <div class="td-route-shape" id="td-route-shape" role="radiogroup" aria-label="Trip shape" data-i18n-aria-label="designer.where.tripShapeAria">
              <button type="button" class="td-route-shape-opt is-active" id="td-route-shape-oneway" data-shape="oneway" role="radio" aria-checked="true">
                <span aria-hidden="true">→</span> <span data-i18n="designer.where.shape.oneWay">One way</span>
              </button>
              <button type="button" class="td-route-shape-opt" id="td-route-shape-roundtrip" data-shape="roundtrip" role="radio" aria-checked="false">
                <span aria-hidden="true">↺</span> <span data-i18n="designer.where.shape.roundTrip">Round trip</span>
              </button>
            </div>
          <div class="td-route-conn" hidden>
            <span class="td-route-dist" id="td-route-dist" hidden>
              <span class="td-route-dist-total" data-bind="td-route-dist-total" aria-live="polite" aria-atomic="true"></span>
              <span class="td-route-dist-est" id="td-route-dist-est" data-i18n="designer.where.distEstimated" hidden>Estimated (straight line)</span>
              <span class="td-route-dist-legs td-sr-only" data-bind="td-route-dist-legs"></span>
            </span>
            <!-- The estimated TIME of the same total (user request 2026-11-19):
                 row 1 is the line's facts, so the duration belongs beside the
                 distance it was derived from, not only on the applied card. -->
            <span class="td-route-time" id="td-route-time" hidden></span>
          </div>
          </div>
          <!-- Elevation rides ROW ONE (user request 2026-11-19): the facts of
               the line — distance, time, climb — answer one question, so they
               share the shape capsule's line. The group is addressed by id, so
               moving it out of the card changes no writer. -->
          <span class="td-route-facts" id="td-route-facts" role="group" aria-label="Route summary" data-i18n-aria-label="designer.where.facts.label" hidden>
            <span class="td-route-fact" id="td-route-fact-ascent" hidden></span>
            <span class="td-route-fact" id="td-route-fact-pois" hidden></span>
          </span>
        </div>
        <button type="button" class="td-route-trigger" id="td-route-open" aria-haspopup="true" aria-expanded="false" data-i18n-aria-label="designer.where.loadRouteAria" aria-label="Load a saved route into this trip">
          <!-- The route glyph LEADS the control it belongs to (user report:
               "duplicated icon"). It used to be a bare <span> SIBLING of this
               button, there only to carry an auto margin that parked the
               lifecycle actions at the right end of the bar. Applying a route
               hides the trigger (map.mjs) but not a sibling, so the bar kept a
               glyph with nothing to press right above the applied chip's own
               identical one. Inside the button it means "open saved routes",
               so it leaves with the button. -->
          <span class="td-route-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgRoute || ''}</span>
          <span class="td-route-lbl td-route-lbl--full" data-i18n="designer.where.loadRoute">Load a saved route</span>
          <span class="td-route-hint" data-i18n="designer.where.loadRouteHint">Fills in the start, stops and end point</span>
          <!-- The QUIET state is the SAME control, not a second one. It used to be
               a bare <span> that sat OUTSIDE this button, and the stylesheet hid
               the button in favour of it: so once a start point was set
               (td-route-bar--manual) the bar showed an underlined, pointer-cursored
               "Load a saved route instead" that had no handler and did nothing -
               loading a saved route became impossible (user report: "this doesnt
               work ... it is also button"). One control, two presentations. -->
          <span class="td-route-lbl td-route-lbl--quiet" data-i18n="designer.where.loadRouteQuiet">Load a saved route instead</span>
        </button>
        <!-- Route actions — the route LIFECYCLE (user request: "integrate it
             with #td-route-bar"): Calculate → routed geometry, applied inline;
             Save to My Routes → the explicit library write. They live IN the bar,
             beside the library entry point, so the WHERE section's route
             affordances are ONE control row below the chain they describe
             ("build one → calculate it → keep it") instead of a second row
             above it. Visibility is NOT re-derived here:
             TripMapPreviewCard.actionState() is the single owner and
             tdRefreshRouteActions mirrors it, so the two surfaces can never
             disagree about when an action is available. Note the bar is
             OUTSIDE the always-hidden input layer, so a route being applied
             cannot take it away — the row stays reachable regardless: an applied
             LIBRARY route yields neither action (canCalculate needs no
             route; canSave needs an id-less one), while a trip's OWN
             restored record still offers Save when it describes a path
             (≥2 located waypoints — a single-start trip's one-point route
             yields nothing, so the empty row hides). -->
        <!-- NO action strip of its own any more (user request 2026-11-19: "move
             [td-route-calc] inside the class td-route-applied-row"): Calculate is
             one more route action, so it rides the applied row beside Save and
             Download instead of sitting in a second row above the card. The
             wrapper id below is kept because tdRefreshRouteActions owns its
             hidden flag (and the empty-chain case hides it with the card). -->
        <!-- THE CARD IS THE SWAP SURFACE (user request 2026-11-19: "remove the
             tappable feature here, we need to enable it for the whole
             id=td-route-applied"). It was a <button> wrapping the icon and the
             duration, so only that sliver opened the picker; the card itself is
             the target now. It stays a plain div with role=group — NOT
             role=button — because it CONTAINS buttons (✕, Directions, Save,
             Download, Calculate, the map preview) and nesting interactive
             controls inside a button role is invalid. Keyboard: the card is
             focusable and Enter/Space open the picker; pointer: any click that
             did not land on a control opens it. -->
        <div class="td-route-applied" id="td-route-applied" role="group"
          data-i18n-aria-label="designer.where.routeSwap" aria-label="Change route" hidden>
          <div class="td-route-applied-row">
            <span class="td-route-applied-btn" id="td-route-applied-btn">
              <span class="td-route-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgRoute || ''}</span>
              <span class="td-route-meta" id="td-route-meta"></span>
              <!-- The swap is a REAL button now (user request 2026-11-19: "making
                   the visible Change chip the button and dropping the card's
                   tabindex"). A focusable non-interactive container was the old
                   affordance; the chip that already said what pressing it does is
                   the control, so the card needs no tab stop of its own. -->
              <button type="button" class="td-route-check" id="td-route-swap"
                data-i18n="designer.where.routeSwapShort" data-i18n-aria-label="designer.where.routeSwap">Change ›</button>
            </span>
            <!-- ONE band (user request 2026-11-18: "we could even get rid of
                 #td-route-applied … perhaps we could unify"). This card used to
                 stack a name row over a detail row, repeating what the road
                 already shows (the places) and what the distance line already
                 shows (the km), and pushing the actions down a tier. The name
                 IS the swap control and the stats are the few facts the road
                 cannot show, so they share one wrapping line and the ✕ closes
                 it. The card itself stays: the road knows the PLACES, but only
                 this row knows WHICH SAVED ROUTE they came from, and carries
                 swap, clear, save, the offline control and the badges. -->
            <span class="td-route-applied-detail">
            <!-- The applied route states only what the OTHER surfaces cannot
                 (user request 2026-11-18: "here we don't need to show the name
                 again, the waypoints are not needed as we have the roadmap
                 component showing so. only the POIs is needed, the activity
                 type is not needed either as we update the WHAT section based
                 on the selected route"). Gone from this row: the route name
                 (the road names every place), the waypoint/stop counter (the
                 road IS the list) and the activity (WHAT owns it). What stays:
                 the path facts the road cannot show — ascent and the tagged
                 POIs — plus the calculated/saved/cache badges, Directions, the
                 offline control and the lifecycle actions. -->
            <!-- Distance and ascent are NOT repeated here (user request
                 2026-11-18: "combine all the elements, remove duplications"):
                 the trip's distance is stated once, on the shape/distance line
                 above, and its ascent once, in the facts row. This row carries
                 only what is unique to an applied route — activity, the
                 waypoint count, and the calculated/saved/offline state. -->
            <span class="td-route-detail-status" id="td-route-detail-status" data-detail-route-status hidden>
              <!-- 📋 (not the retired checkmark SVG): the SAME calculated
                   marker the Saved Routes row draws, with the 💾/⚠️ offline
                   badges to its right. Hidden by default; shown only for a
                   routed/calculated route. -->
              <span class="td-route-status-item is-calc" title="Step-by-step directions" data-i18n-title="designer.route.calcTitle" hidden><span aria-hidden="true">${(window.UL_ICONS || {}).svgCopy || '📋'}</span> <span class="td-route-status-label" data-i18n="designer.route.calcBadge">Steps ready</span></span>
              <!-- No Saved badge (user request 2026-11-19): this row IS a saved
                   route being loaded, so "Saved" restated the surface the user
                   came from. A route calculated in place says Directions (the
                   step list it now opens, user wording 2026-11-19); once
                   saved it simply stops offering Save. -->
              <span class="td-route-status-item is-cache" title="Cached offline" data-i18n-title="designer.route.cachedTitle" hidden><span aria-hidden="true">\uD83D\uDCBE</span> <span class="td-route-status-label" data-i18n="designer.route.cached">Cached</span></span>
              <span class="td-route-status-item is-partial" title="Partial offline coverage" data-i18n-title="designer.route.partialTitle" hidden><span aria-hidden="true">\u26A0\uFE0F</span> <span class="td-route-status-label" data-i18n="designer.route.partial">Partial</span></span>
            </span>
              <!-- NO separate "View on map" chip (user request 2026-11-19: it and
                   #td-route-preview "could be combined"). The preview thumbnail at
                   the end of this row IS that control now — the shape you tap is
                   the shape you open — so the row carries one affordance instead
                   of a text button and a picture of the same thing. -->

              <span class="td-cma-est" data-bind="td-route-cache-hint" hidden></span>
              <button type="button" class="td-cma-btn td-cma-btn--cache" data-bind="td-route-cache" hidden><span data-bind="td-route-cache-label">💾 Cached</span></button>
              <!-- STROKE glyph, not the 💾 emoji (user request 2026-11-19), and it
                   swaps to a CHECK when the record is saved: the button then states
                   the fact and stops being a control (see tdRefreshRouteActions). -->
              <button type="button" class="td-route-action td-route-action--save" id="td-route-save" hidden>
                <span class="td-route-action-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgSave || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><path d="M17 21v-8H7v8"></path><path d="M7 3v5h8"></path></svg>'}</span> <span id="td-route-save-label" data-i18n="designer.canvas.map.saveRoute">Save to My Routes</span>
              </button>
              <button type="button" class="td-route-action td-route-action--dl" id="td-route-download" hidden
                data-i18n="designer.where.cacheDownload">Download map</button>
            </span>
          </div>
          <!-- The ACTION line (user request 2026-11-19: "place the CTAs and map
               view in a second row and leave the first one for the segmented
               control, estimated time and estimated distance"). The offline
               control, Save, Download, Calculate and the map preview are the
               things you can DO with this route, so they ride their own row
               instead of competing with the identity line for width. -->
          <div class="td-route-applied-foot">
            <!-- PRIMARY FIRST (user request 2026-11-19): the journey order of
                 the action row is Calculate / View steps → Save → Download /
                 offline → map → Directions → ✕. The thing most trips need is
                 first, the keep-it actions follow, and the destructive ✕ stays
                 last. -->
            <div class="td-route-actions" id="td-route-actions" hidden>
              <button type="button" class="td-route-action td-route-action--calc" id="td-route-calc" data-mode="calc" hidden>
                <span class="td-route-action-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgCompass || ''}</span> <span id="td-route-calc-label" data-i18n="designer.where.calculateDirections">Calculate directions</span>
              </button>
            </div>
            <span class="td-route-applied-actions">
              <!-- STROKE glyph, not the 💾 emoji (user request 2026-11-19), and it
                   swaps to a CHECK when the record is saved: the button then states
                   the fact and stops being a control (see tdRefreshRouteActions). -->
              <button type="button" class="td-route-action td-route-action--save" id="td-route-save" hidden>
                <span class="td-route-action-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgSave || '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path><path d="M17 21v-8H7v8"></path><path d="M7 3v5h8"></path></svg>'}</span> <span id="td-route-save-label" data-i18n="designer.canvas.map.saveRoute">Save to My Routes</span>
              </button>
              <button type="button" class="td-route-action td-route-action--dl" id="td-route-download" hidden
                data-i18n="designer.where.cacheDownload">Download map</button>
              <!-- NO separate "View on map" chip (user request 2026-11-19: it and
                   #td-route-preview "could be combined"). The preview thumbnail IS
                   that control — the shape you tap is the shape you open — so the
                   row carries one affordance instead of a text button and a picture
                   of the same thing. The offline control closes the keep-it run. -->
              <span class="td-cma-est" data-bind="td-route-cache-hint" hidden></span>
              <button type="button" class="td-cma-btn td-cma-btn--cache" data-bind="td-route-cache" hidden><span data-bind="td-route-cache-label">💾 Cached</span></button>
            </span>
          </div>
          <!-- A small map + the elevation profile (user request 2026-11-19: "we
               are missing a small map or something of the route … we are
               missing the route elevation profile"). Painted by
               tdRefreshRouteDetailsCard from the route's OWN geometry and
               elevation samples, so it can never draw a shape the route does not
               have; hidden until it has one. -->
          <!-- The preview IS the View-on-map control (user request 2026-11-19):
               one button, so tapping the shape opens the full map in the same
               modal the Map panel mounts (tdOpenRouteInMap). Wiring keeps its
               id (td-route-view-map); the painter fills the shape and the
               sparkline and hides the whole target when the route has neither. -->
          <button type="button" class="td-route-preview" id="td-route-view-map"
            data-i18n-aria-label="designer.where.viewOnMap" aria-label="View on map"
            title="View on map" hidden>
            <svg class="td-route-preview-map" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <path class="td-route-preview-line" id="td-route-preview-line" d=""></path>
              <circle class="td-route-preview-dot" cx="0" cy="0" r="4"></circle>
              <circle class="td-route-preview-dot is-end" cx="0" cy="0" r="4"></circle>
            </svg>
            <span class="td-route-preview-spark" id="td-route-preview-spark" hidden></span>
            <!-- THE SHAPE SAYS WHAT IT DOES (user request 2026-11-19: "make it
                 more obvious that this is tappable and it will open the map").
                 A hint chip rides the shape with an expand glyph and the same
                 words as the accessible name; aria-hidden keeps it from being
                 announced twice, and pointer-events stay off it so the whole
                 shape remains one hit area. -->
            <span class="td-route-preview-hint" aria-hidden="true">
              <span class="td-route-preview-hint-ico"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M15 3h6v6"></path><path d="M9 21H3v-6"></path><path d="M21 3l-7 7"></path><path d="M3 21l7-7"></path></svg></span>
              <span data-i18n="designer.where.viewOnMap">View on map</span>
            </span>
          </button>
          <!-- Directions stands to the RIGHT of the shape (user request 2026-11-19):
               the thumbnail IS the line, so opening its steps belongs on the same
               side of the card rather than back in the actions strip. It is a
               sibling of the preview and of the ✕, still inside #td-route-applied,
               which is where tdRefreshRouteFacts looks for it. A routed line with
               steps shows it; anything else hides it. -->
          <button type="button" class="td-route-fact td-route-fact--dirs" id="td-route-dirs" hidden
            data-i18n-aria-label="designer.where.dirs" aria-label="Directions">
            <span class="td-route-action-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgList || (window.UL_ICONS || {}).svgCopy || ''}</span> <span data-i18n="designer.where.dirs">Directions</span>
          </button>
          <!-- ✕ is the card's LAST control (user request 2026-11-19), not the row's:
               the applied card is ONE flex line and the preview is part of it, so
               leaving the ✕ at the end of the applied ROW rendered it BEFORE the
               map — the close sat mid-line. It is a sibling of the row and of the
               preview, never nested in either, which also makes it last in the
               card's tab order. (No backticks in this comment: it lives inside a
               template literal.) -->
          <button type="button" class="td-route-clear" id="td-route-clear" data-i18n-aria-label="designer.where.routeClear" aria-label="Clear route">✕</button>
        </div>
        <!-- The stops micro-hint used to sit here ("Stops go between start and
             end point.", #td-stops-hint, removed on user request). The rule it
             stated is stated where it is ACTED on: the Add-stop trigger is
             hidden without an end point to sit between and carries
             aria-disabled + its own accessible name at the cap
             (tdRefreshAddStopCap is that ONE writer), so no row pays a line for
             a sentence about a control that is not on screen. -->
      </div>
    </div><!-- /td-route-panel -->

      <!-- The offline-map cache notice used to sit here, under the route bar.
           It MOVED into the Offline & freshness card's map row (user request:
           the offline story belongs in one section, not scattered between the
           Where form and the side preview). It keeps its #td-cache-readiness
           ids, its Download action, and its dismiss latch — see
           OFFLINE_READINESS_TEMPLATE. -->

      <!-- Hidden inputs for backward JS compat with tdSetField etc. -->
      <input type="hidden" id="td-origin" data-field="origin">
      <input type="hidden" id="td-dest" data-field="destination">
    </div>
  </section>
  `;
globalThis.WHAT_TEMPLATE = `
<section class="td-form-section collapsed" role="region" aria-labelledby="td-what-title" id="td-sec-what">
  <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
    <span class="num">2</span>      <span class="title" id="td-what-title" data-i18n="designer.what.title">What</span>
      <span class="sec-sub-label" data-i18n="designer.what.activityLabel">— Activity & Intensity</span>
      <span class="td-sec-peek" data-peek="what"></span>
      <span class="badge" data-badge="what">✓ Set</span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-section-body">
    <div class="td-activity-scroll" role="radiogroup" aria-label="Activity and intensity" data-i18n-aria-label="designer.what.gridAria" id="td-activity-grid">
      <!-- The ✏️ Custom tile is a SLOT: the radio and its pencil are SIBLINGS.
           With a saved definition the tile only SELECTS and the pencil EDITS
           (user request) — a <button> cannot hold another <button> (the parser
           closes the outer one), so the edit control lives beside the radio in
           the wrapper that occupies the grid cell. -->
      <div class="td-activity-slot">
        <button type="button" class="td-activity-opt td-activity-opt-custom" role="radio" aria-checked="false" data-activity="custom" data-intensity="" data-custom-defined="false">
          <div class="ai" aria-hidden="true" style="color:${tdActivityTint('custom')}">${tdActivityIcon('custom')}</div>
          <div class="an" id="td-custom-activity-label" data-i18n="designer.what.activity.custom">Custom</div>
          <div class="al td-custom-al" id="td-custom-activity-al" hidden></div>
        </button>
        <button type="button" class="td-activity-edit" id="td-custom-activity-edit" aria-label="Edit custom activity" title="Edit custom activity" data-i18n-aria-label="designer.what.customEditAria" data-i18n-title="designer.what.customEditAria" hidden><span aria-hidden="true">${tdActivityIcon('custom')}</span></button>
      </div>
      <span class="td-activity-sep" aria-hidden="true"></span>
      <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="walk" data-intensity="low">
        <div class="ai" aria-hidden="true" style="color:${tdActivityTint('walk')}">${tdActivityIcon('walk')}</div><div class="an" data-i18n="designer.what.activity.walk">Walk</div><div class="al low" data-i18n="designer.what.intensity.low">Low</div>
      </button>
      <!-- The presets run up the effort LADDER (user request): low → mod →
           high → veryHigh, so Run sits last and states its real tier instead of
           sharing Cycle's "High". The order is also the arrow-key walk. -->
      <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="hike" data-intensity="mod">
        <div class="ai" aria-hidden="true" style="color:${tdActivityTint('hike')}">${tdActivityIcon('hike')}</div><div class="an" data-i18n="designer.what.activity.hike">Hike</div><div class="al mod" data-i18n="designer.what.intensity.mod">Mod</div>
      </button>
      <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="cycle" data-intensity="high">
        <div class="ai" aria-hidden="true" style="color:${tdActivityTint('cycle')}">${tdActivityIcon('cycle')}</div><div class="an" data-i18n="designer.what.activity.cycle">Cycle</div><div class="al high" data-i18n="designer.what.intensity.high">High</div>
      </button>
      <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="run" data-intensity="veryHigh">
        <div class="ai" aria-hidden="true" style="color:${tdActivityTint('run')}">${tdActivityIcon('run')}</div><div class="an" data-i18n="designer.what.activity.run">Run</div><div class="al veryHigh" data-i18n="designer.what.intensity.veryHigh">Very High</div>
      </button>
    </div>

  </div>
</section>
`;
globalThis.WHO_TEMPLATE = `
<section class="td-form-section collapsed" role="region" aria-labelledby="td-who-title" id="td-sec-who">
  <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
    <span class="num">3</span>      <span class="title" id="td-who-title" data-i18n="designer.who.title">Who</span>
      <span class="sec-sub-label" data-i18n="designer.what.crewLabel">— Adventure Crew</span>
      <span class="td-sec-peek" data-peek="who"></span>
      <span class="badge" data-badge="who">✓ Set</span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-section-body">
    <div class="crew-members" id="td-crew-members-list">
      <!-- Rendered dynamically -->
    </div>
    <div class="td-field-sub" data-i18n="designer.who.help" aria-live="polite">Tap avatars to toggle. Supports people and pet companions.</div>
  </div>
</section>
`;
globalThis.WHEN_TEMPLATE = `
  <section class="td-form-section collapsed" role="region" aria-labelledby="td-when-title" id="td-sec-when">
    <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
      <span class="num">4</span>
      <span class="title" id="td-when-title" data-i18n="designer.when.title">When</span>
      <span class="sec-sub-label">— Date & Duration</span>
      <span class="td-sec-peek" data-peek="when"></span>
      <!-- Past-start badge and Fix action (user request: Fix after the
           ⏰ In the past badge). The badge states the problem; the repair used
           to live two surfaces away (the hero start pill and the Trip Summary
           row), so a user reading a collapsed When header was told the start
           was in the past with no way to act on it. The hidden attribute is
           authoritative (the preamble's baseline), and the VISIBILITY is owned
           by the same whenPast flag that writes the badge text
           (tdRefreshCompletion in inspector.mjs) — one condition, so the badge
           and its Fix can never disagree. The id differs from the summary row's
           own #td-when-fix-past on purpose: that one is looked up root-wide,
           and two elements sharing an id would wire whichever came first in the
           document.

           A control INSIDE the disclosure header has to survive the header's
           own toggle — wiring.mjs guards both the header's click and its
           Enter/Space keydown on closest('button'), the same rule the Conditions
           card's header uses. Not a 44px mobile target: this is the dense
           desktop rail, the documented exception .td-when-fix-btn (hero pill,
           summary row) already carries. -->
      <span class="badge" data-badge="when">✓ Set</span>
      <button type="button" class="td-when-fix-btn" id="td-when-badge-fix" hidden
        data-i18n="designer.insp.pastFixBtn" data-i18n-title="designer.insp.pastFixTitle"
        title="Set start to now">Fix</button>
      <span class="td-sec-chevron" aria-hidden="true">▾</span>
    </div>
    <div class="td-section-body">
      <div class="td-when-group">
        <div class="td-when-group-label" data-i18n="designer.when.group.start">Trip Start</div>
        <div class="td-when-segments" role="group" aria-label="Quick start" data-i18n-aria-label="designer.when.seg.startAria">
          <!-- The chip states its recommendation in words — "Best start:" —
               and the computed time follows it. The label lives in the dict
               value because the i18n walker rewrites this node's text; the
               accessible name matches those words, and the hover/focus tooltip
               adds the why. No title attribute: the chip shows the rich tip. -->
          <button type="button" class="td-when-chip td-when-chip-rec" data-start-segment="recommended" aria-pressed="false" aria-describedby="td-when-rec-tip" data-i18n-aria-label="designer.when.rec.startAria" data-i18n="designer.when.rec.start">Best start:</button>
          <!-- Chip labels are i18n'd (user report: Spanish users saw English
               chips). The icon belongs in the DICT VALUE, not the markup —
               a [data-i18n] node is rewritten to textContent, so an icon
               left in the button is stripped on the first i18n walk (the
               🌙 Overnight chip's lesson, see the view dict). -->
          <button type="button" class="td-when-chip" data-start-segment="now" aria-pressed="false" data-i18n="designer.when.chip.soon">Soon</button>
          <button type="button" class="td-when-chip" data-start-segment="today" aria-pressed="false" data-i18n="designer.when.chip.today">Today</button>
          <button type="button" class="td-when-chip" data-start-segment="tomorrow" aria-pressed="false" data-i18n="designer.when.chip.tomorrow">Tomorrow</button>
          <button type="button" class="td-when-chip" data-start-segment="+2" aria-pressed="false" data-i18n="designer.when.chip.plus2">+2d</button>
        </div>
      </div>
      <div class="td-when-group">
        <div class="td-when-group-label" data-i18n="designer.when.group.duration">Trip Duration</div>
        <div class="td-when-segments" role="group" aria-label="Quick duration" data-i18n-aria-label="designer.when.seg.durationAria">
          <button type="button" class="td-when-chip td-when-chip-rec" data-duration-days="recommended" aria-pressed="false" aria-describedby="td-when-rec-tip" data-i18n-aria-label="designer.when.rec.durationAria" data-i18n="designer.when.rec.duration">Best return:</button>
          <button type="button" class="td-when-chip" data-duration-days="0.1" aria-pressed="false" data-i18n="designer.when.chip.quick">Quick (2-3h)</button>
          <button type="button" class="td-when-chip" data-duration-days="1" aria-pressed="false" data-i18n="designer.when.chip.daytrip">Day Trip</button>
          <!-- Overnight (user request): back as soon as the NEXT day's sun is
               up — a night out that ends at sunrise, not at a fixed day
               count. Its duration is therefore computed from the chosen
               start (see tdOvernightDays), so the chip carries a segment key
               rather than a days value. -->
          <button type="button" class="td-when-chip" data-duration-days="overnight" aria-pressed="false" data-i18n="designer.when.duration.overnight">Overnight</button>
          <button type="button" class="td-when-chip" data-duration-days="2" aria-pressed="false" data-i18n="designer.when.chip.2day">2-Day</button>
        </div>
      </div>
      <!-- Start/End range pill — the canonical TripRangePicker (7-day
           dual-handle timeline, mockup section 7) replaces the two ⚙️
           CUSTOM chips: one control sets BOTH start AND duration. -->
      <div class="td-when-range-row">
        <!-- The pill supersedes the two chip groups (it sets start AND
             duration at once), and nothing on screen said so — a user who set
             a duration by chip and then opened the pill got both restated
             (audit). The wording is the fix: "or set an exact range" states
             the relationship without collapsing a group the user may still
             want to change. -->
        <span class="td-when-range-or" data-i18n="designer.when.rangeOr">or set an exact range</span>
        <button type="button" class="td-when-chip td-when-range-pill" id="td-range-pill" aria-haspopup="dialog" aria-expanded="false">
          <!-- No fixed CUSTOM prefix label (user request: "we are showing
               custom twice"): it claimed "custom" for EVERY start, including
               one taken from a quick chip, while the value already carries an
               ✨ Custom chip whenever the plan really was fine-tuned in the
               picker. One claim, and it is the true one. -->
          <span class="td-when-range-val" id="td-range-val">Start &amp; End</span>
        </button>
      </div>
      <div class="td-inline-picker" id="td-inline-range-picker" role="dialog" aria-label="Start & End" data-i18n-aria-label="designer.when.startEnd" hidden>
        <div id="td-inline-range-host"></div>
      </div>
      <!-- Pace sanity note (user request 2026-11-18): the WHEN section is where
           the departure and the return are chosen, so it is where "this window
           may be unrealistic for this route" belongs — stated beside the Best
           start / Best return chips the user is comparing against. Reads the
           ONE feasibility verdict the Trip Score charges (atRouteFeasibility);
           hidden when there is nothing to grade. role=status: it is announced
           when it appears, without stealing focus from the chips. -->
      <p class="td-when-pace-note" id="td-when-pace-note" role="status" hidden></p>
      <!-- The FIX, not just the finding (user request 2026-11-18: "suggest to
           use the BEST RETURN option. should make the trip realistic"): one
           click applies the designer's own recommendation, so an unrealistic
           window has an answer on the spot. Shown only when that recommendation
           actually lands a feasible window (todRefreshWhenPaceNote decides). -->
      <button type="button" class="td-when-pace-apply" id="td-when-pace-apply" hidden
        data-i18n="designer.when.paceApply">Use Best return</button>
      <!-- Recommended-start/duration tooltip: explains the safest-departure
           reasoning (sunrise/sunset + weather) for the 🛡️ chips. Positioned
           via JS near the hovered/focused chip (position: fixed). -->
      <div class="td-when-rec-tip" id="td-when-rec-tip" role="tooltip" hidden></div>
    </div>
  </section>
  `;
globalThis.DETAILS_TEMPLATE = `
  <section class="td-form-section collapsed" role="region" aria-labelledby="td-details-title" id="td-sec-details">
    <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
      <span class="num">5</span>
      <span class="title" id="td-details-title" data-i18n="designer.details.title">Details</span>
      <span class="sec-sub-label" data-i18n="designer.details.sub">— Name + optional extras</span>
      <span class="td-sec-peek" data-peek="details"></span>
      <span class="badge" data-badge="details">✓ Set</span>
      <span class="td-sec-chevron" aria-hidden="true">▾</span>
    </div>
    <div class="td-section-body">
      <div class="td-details-grid">
        <div class="td-details-group">
          <label class="td-field-label" for="td-trip-name" data-i18n="designer.details.name">Trip Name</label>
          <div class="td-input-wrap">
            <span class="td-input-icon" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="3" y="6" width="18" height="12" rx="2"></rect><circle cx="8" cy="12" r="1.5"></circle><path d="M12 10h6"></path><path d="M12 14h4"></path></svg></span>
            <input type="text" id="td-trip-name" class="td-form-input" placeholder="e.g. Summer Sierra Trek" data-i18n-placeholder="designer.details.tripNamePlaceholder" autocomplete="off" maxlength="60" />
          </div>
        </div>
        <div class="td-details-group">
          <label class="td-field-label" for="td-distance-km-input" data-i18n="designer.details.distance">Distance</label>
          <!-- Metric-pill: editable distance (km) + picker button opens canonical TripDistancePicker. -->
          <div class="cp-metric-pill td-metric-pill td-distance-pill" id="td-distance-pill" aria-haspopup="dialog" aria-expanded="false">
            <span class="cp-metric-pill-main">
              <input class="cp-input cp-metric-pill-input" id="td-distance-km-input" name="td-distance-km-input" type="text" inputmode="decimal" maxlength="8"
                     aria-label="Distance (km)" data-i18n-aria-label="designer.details.distance" placeholder="" value="" />
              <span class="cp-metric-pill-unit" aria-hidden="true">km</span>
            </span>
            <button type="button" class="cp-metric-pill-pick" id="td-distance-pick-btn" aria-label="Distance (km)" title="Distance (km)" data-i18n-aria-label="designer.details.distance" data-i18n-title="designer.details.distance">▾</button>
          </div>
          <!-- Legacy hook kept for label refresh compatibility in tests/wiring paths that read pill value. -->
          <span id="td-distance-pill-val" hidden aria-hidden="true"></span>
          <div class="td-inline-picker" id="td-inline-distance-picker" role="dialog" aria-label="Distance" data-i18n-aria-label="designer.details.distance" hidden>
            <div id="td-inline-distance-host"></div>
          </div>
        </div>
        <!-- Elevation gain (user request): metric-pill style, editable ascent (m) + picker. -->
        <div class="td-details-group">
          <label class="td-field-label" for="td-elevation-m-input" data-i18n="designer.details.elevation">Elevation gain</label>
          <div class="cp-metric-pill td-metric-pill td-elevation-pill" id="td-elevation-pill" aria-haspopup="dialog" aria-expanded="false">
            <span class="cp-metric-pill-main">
              <input class="cp-input cp-metric-pill-input" id="td-elevation-m-input" name="td-elevation-m-input" type="text" inputmode="numeric" maxlength="8"
                     aria-label="Elevation gain (m)" data-i18n-aria-label="designer.details.elevation" placeholder="" value="" />
              <span class="cp-metric-pill-unit" aria-hidden="true">m</span>
            </span>
            <button type="button" class="cp-metric-pill-pick" id="td-elevation-pick-btn" aria-label="Elevation gain" title="Elevation gain" data-i18n-aria-label="designer.details.elevation" data-i18n-title="designer.details.elevation">▾</button>
          </div>
          <!-- Legacy hook kept for label refresh compatibility. -->
          <span id="td-elevation-pill-val" hidden aria-hidden="true"></span>
          <div class="td-inline-picker" id="td-inline-elevation-picker" role="dialog" aria-label="Elevation gain" data-i18n-aria-label="designer.details.elevation" hidden>
            <div id="td-inline-elevation-host"></div>
          </div>
        </div>
      </div>
      <div class="td-details-group">
        <label class="td-field-label" for="td-notes" data-i18n="designer.details.tripDescription">Trip description</label>
        <div class="td-input-wrap td-notes-wrap">
          <span class="td-input-icon" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 3h8l4 4v14H6z"></path><path d="M14 3v4h4"></path><path d="M9 12h6"></path><path d="M9 16h4"></path></svg></span>
          <textarea id="td-notes" class="td-form-input td-notes-field" rows="3" maxlength="500" data-i18n-placeholder="designer.details.descPh" placeholder="Trip objectives, strategy, resupply plan…"></textarea>
        </div>
        <!-- Character counter (audit: maxlength=500 truncated a long note
             with no warning). The reading is DERIVED at the point of use —
             the field's own maxlength is the limit and its value is the count
             — by tdRefreshDetailPillLabels, the Details section's one label
             pass, so there is no second number to keep in step and no new
             state. aria-hidden: the control already enforces the cap, so this
             is a visual aid rather than an announcement on every keystroke. -->
        <div class="td-notes-meta">
          <span class="td-notes-count" id="td-notes-count" aria-hidden="true">0/500</span>
        </div>
      </div>
      <!-- The SAME condition pills the gear checklist's forecast strip shows,
           PLUS this trip's triggers as pills (tdBuildTripTriggers), rendered
           from the canonical GearKit owner (triggerBadges / triggerBadgesHtml)
           rather than a second copy of the thresholds — see
           tdRefreshDetailConditions (triggers.mjs). The ✨ Triggers button +
           popover that used to sit above this strip are GONE (user request):
           the strip already states the same rows, so the popover was a second
           home for one answer. -->
      <!-- The strip's TITLE (user request: "add a title label saying 'Important
           info about the trip' or something similar"). The block carries the
           label AND the strip so ONE hidden attribute retires both: an empty
           strip already collapses through its own :empty rule, and a title
           left over an empty box would name nothing. tdRefreshDetailConditions
           owns that toggle (it is the one writer of the strip's contents). -->
      <div class="td-detail-cond-block" id="td-detail-cond-block" hidden>
        <span class="td-field-label" data-i18n="designer.details.conditionsTitle">Important info about the trip</span>
        <div class="td-fc-strip td-detail-conditions" id="td-detail-conditions" aria-label="Conditions" data-i18n-aria-label="designer.env.band.conditions"></div>
      </div>
    </div>
  </section>
  `;
globalThis.MAP_PREVIEW_TEMPLATE = `  <div class="td-insp-card" id="td-insp-map-card">
    <div class="td-insp-head">
      <div class="h">
        <span class="emoji" aria-hidden="true">🌍</span>
        <span class="title" data-i18n="designer.insp.map.title">Map Preview</span>
    </div>
    <span class="ic" data-bind="insp-map-pill">📍 Pending</span>
  </div>
  <div class="td-insp-map" role="img" aria-label="Map preview showing trip origin" data-i18n-aria-label="designer.map.previewAria">
    <div class="map-pin" data-bind="insp-map-pin" style="display: none;">📍</div>
    <div class="map-overlay">
      <span class="mo-l" data-bind="insp-map-coords">—</span>
      <span data-bind="insp-map-zoom">No origin set</span>
    </div>
  </div>
</div>
`;
globalThis.SUMMARY_TEMPLATE = `
<div class="td-summary-card td-insp-card">
  <div class="td-insp-head td-summary-head-toggle" id="td-summary-head-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-insp-summary">
    <div class="h">
      <span class="emoji" aria-hidden="true">📋</span>
      <span class="title" data-i18n="designer.insp.summary.title">Plan Review</span>
    </div>
    <span class="td-summary-head-right">
      <!-- No "4/5 required" pill: the completion ring beside the deploy CTA
           owns that number (it is sticky; this card scrolls with the rail).
           The rows below say WHICH fields are pending, which is this card's
           own question. -->
      <span class="td-sec-chevron" aria-hidden="true">▾</span>
    </span>
  </div>
  <div class="td-insp-summary" id="td-insp-summary">
    <div class="td-insp-summary-row incomplete" data-field="origin" tabindex="0" role="button" aria-label="Edit origin" data-i18n-aria-label="designer.summary.editOrigin">
      <span class="sr-l"><span class="sr-ico">${(window.UL_ICONS || {}).svgPin || ''}</span><span class="sr-name" data-i18n="designer.insp.summary.origin">Start point</span></span>
      <span class="sr-status" data-bind="insp-sum-origin">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="destination" tabindex="0" role="button" aria-label="Edit destination" data-i18n-aria-label="designer.summary.editDestination">
      <span class="sr-l"><span class="sr-ico">${(window.UL_ICONS || {}).svgFlag || ''}</span><span class="sr-name" data-i18n="designer.insp.summary.dest">End point</span></span>
      <span class="sr-status" data-bind="insp-sum-destination">Optional</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="activity" tabindex="0" role="button" aria-label="Edit activity" data-i18n-aria-label="designer.summary.editActivity">
      <span class="sr-l"><span class="sr-ico">${(window.UL_ICONS || {}).svgMountain || ''}</span><span class="sr-name" data-i18n="designer.insp.summary.activity">Activity</span></span>
      <span class="sr-status" data-bind="insp-sum-activity">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="crew" tabindex="0" role="button" aria-label="Edit crew" data-i18n-aria-label="designer.summary.editCrew">
      <span class="sr-l"><span class="sr-ico">${(window.UL_ICONS || {}).svgUser || ''}</span><span class="sr-name" data-i18n="designer.insp.summary.crew">Crew</span></span>
      <span class="sr-status" data-bind="insp-sum-crew">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="start" tabindex="0" role="button" aria-label="Edit start" data-i18n-aria-label="designer.summary.editStart">
      <span class="sr-l"><span class="sr-ico">${(window.UL_ICONS || {}).svgCalendar || ''}</span><span class="sr-name" data-i18n="designer.insp.summary.start">Start</span></span>
      <span class="sr-status" data-bind="insp-sum-start">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="duration" tabindex="0" role="button" aria-label="Edit duration" data-i18n-aria-label="designer.summary.editDuration">
      <span class="sr-l"><span class="sr-ico">${(window.UL_ICONS || {}).svgClock || ''}</span><span class="sr-name" data-i18n="designer.insp.summary.duration">Duration</span></span>
      <span class="sr-status" data-bind="insp-sum-duration">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <!-- Details (optional) rows come last — the summary reads top-to-
         bottom like the roadmap sections: Where → What → Who → When →
         Details (user request). -->
    <div class="td-insp-summary-row incomplete" data-field="distance" tabindex="0" role="button" aria-label="Edit distance" data-i18n-aria-label="designer.summary.editDistance">
      <span class="sr-l"><span class="sr-ico">${(window.UL_ICONS || {}).svgRuler || ''}</span><span class="sr-name" data-i18n="designer.insp.summary.distance">Distance</span></span>
      <span class="sr-status" data-bind="insp-sum-distance">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <!-- No past-start class here: that is the start row's past-date state
         (inspector.mjs re-derives it from field.past on every refresh) and
         elevation has no past. Carried on the template it painted the row
         RED until the first refresh stripped it back off. -->
    <div class="td-insp-summary-row incomplete" data-field="elevation" tabindex="0" role="button" aria-label="Edit elevation gain" data-i18n-aria-label="designer.summary.editElevation">
      <span class="sr-l"><span class="sr-ico">${(window.UL_ICONS || {}).svgMountain || ''}</span><span class="sr-name" data-i18n="designer.insp.summary.elevation">Elevation gain</span></span>
      <span class="sr-status" data-bind="insp-sum-elevation">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
  </div>
</div>
`;
globalThis.TD_INSPECTOR_TEMPLATE = '<div class="td-inspector">' +
    SUMMARY_TEMPLATE +
    MAP_PREVIEW_TEMPLATE +
  '</div>';
/* Shared Trip Map Preview card (TripMapPreviewCard.mjs). It is include-loaded
 * and attaches window.TripMapPreviewCard — but ESM hoisting evaluates this
 * module's ENTIRE import graph before the inlined include ever runs, so the
 * global is still undefined at this point. Reading its TEMPLATE here therefore
 * resolved to '' and silently dropped the card from the canvas side (user
 * report: the designer had no trip map). Emit an inert host instead and let
 * the mount swap the real card in via tdResolveCanvasMapCard — by mount time
 * the include has definitely executed, whatever the include order.
 * (TripSummaryChips/HeroRing above survive the same trap only because they
 * carry a static fallback; this card is too large to duplicate, so it is
 * resolved lazily instead.)
 */
globalThis.MAP_PREVIEW_CANVAS_PLACEHOLDER = '<div id="td-canvas-map-host" hidden></div>';
/* Journey band host — same trap as the map card above: this module's import
   graph is hoisted above the inlined includes, so window.TripPrepSteps does
   not exist yet when this template literal is built. The mount swaps the real
   band in (tdResolvePrepSteps); a partial bootstrap leaves the inert empty
   host rather than a band that lost its stages. Resolved rather than
   duplicated, so the band has exactly one owner. The host lands inside
   .canvas-head-lead, i.e. on the canvas head row beside the surface title. */
const PREP_STEPS_CANVAS_HOST = '<div id="td-prep-steps-host" class="td-prep-host"></div>';
globalThis.PREP_STEPS_CANVAS_HOST = PREP_STEPS_CANVAS_HOST;
/** The band's markup at a stage, from its ONE owner (PrepSteps.mjs) — '' when
 *  the component has not loaded, so a partial bootstrap leaves its host alone
 *  rather than a band that lost its stages. The id is the designer's; the
 *  Active Trip builds its own band from the same owner. */
globalThis.tdPrepStepsBandHtml = function (stage) {
  var tp = (typeof window !== 'undefined') ? window.TripPrepSteps : null;
  if (!tp || typeof tp.html !== 'function') return '';
  return tp.html(stage, { id: 'td-prep-steps' });
};
/** Swap the host for the shared band. No-op when the component hasn't loaded.
 *
 *  It resolves at the NOT-YET-COMPLETE stage, and that is deliberate: this runs
 *  while the template string is BUILT, before the mount hydrates any state, so
 *  the readiness question cannot be asked yet. A fresh plan is not complete, so
 *  "still planning" is the honest first answer and the mount's completion pass
 *  (tdRefreshPrepSteps, flash.mjs) states the real one — the same pass that
 *  enables or disables the deploy CTA the readiness comes from. */
globalThis.tdResolvePrepSteps = function (html) {
  var tp = (typeof window !== 'undefined') ? window.TripPrepSteps : null;
  var stage = (tp && tp.DESIGNER_STAGE_INCOMPLETE) || 'plan';
  var band = tdPrepStepsBandHtml(stage);
  if (!band) return html;
  return String(html).split(PREP_STEPS_CANVAS_HOST).join(band);
};
/** Swap the host for the shared card's template. No-op when the component
 *  hasn't loaded (partial bootstrap), leaving the inert hidden host behind
 *  rather than breaking the canvas-side markup. */
globalThis.tdResolveCanvasMapCard = function (html) {
  var tpl = (typeof window !== 'undefined' && window.TripMapPreviewCard
    && window.TripMapPreviewCard.TEMPLATE) || '';
  // Both halves must be non-empty: split('') explodes the string into
  // per-character parts and joins the template between every one of them.
  if (!MAP_PREVIEW_CANVAS_PLACEHOLDER) return html;
  if (!tpl) {
    // The card module never loaded (a partial bootstrap, not a slow one — the
    // include has definitely run by mount time). Swapping in this readable
    // state instead of leaving the inert host means the gap is stated rather
    // than silent (audit: the map slot was the one card with no failure
    // state). Keeps the host id so nothing that looks the slot up finds
    // nothing, and adds no behaviour beyond the copy.
    return String(html).split(MAP_PREVIEW_CANVAS_PLACEHOLDER).join(MAP_PREVIEW_UNAVAILABLE_TEMPLATE);
  }
  return String(html).split(MAP_PREVIEW_CANVAS_PLACEHOLDER).join(tpl);
};
/** The map card host's own failure state, used when the shared card module is
 *  absent. Deliberately tiny: the title the card would have carried plus one
 *  line saying the map is unavailable, so the column keeps its shape. */
globalThis.MAP_PREVIEW_UNAVAILABLE_TEMPLATE = '<div class="td-insp-card td-canvas-map-card td-map-unavailable" id="td-canvas-map-host">'
  + '<div class="td-insp-head"><div class="h"><span class="emoji" aria-hidden="true">🌍</span>'
  + '<span class="title" data-i18n="designer.insp.map.title">Map Preview</span></div></div>'
  + '<div class="td-map-unavailable-body" role="status" data-i18n="designer.insp.map.unavailable">Map unavailable — the map module did not load.</div>'
  + '</div>';
globalThis.ENVIRONMENT_PREVIEW_TEMPLATE = `
<div class="td-insp-card td-canvas-env-card" id="td-canvas-env">
  <div class="td-insp-head td-env-head-toggle" id="td-env-head-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-env-content" aria-label="Show or hide conditions" data-i18n-aria-label="designer.env.toggleConditions">
    <div class="h">
      <span class="emoji" aria-hidden="true">☀️</span>
      <span class="title" data-i18n="designer.env.title">Trip conditions</span>
    </div>
    <span class="td-env-collapsed-summary" id="td-env-collapsed-summary" data-bind="env-collapsed-summary" hidden></span>
    <span class="td-env-head-right">
      <!-- Demo-data badge (canonical widget pattern): shown when the
           weather plugin is disabled or its API key is missing, so the
           card never claims live data. Same gold .plugin-demo-badge +
           deep-link-to-API-key-config behavior as the dashboard widgets
           (user request). Filled by tdEnvRenderDemoBadge; wired by
           tdWireEnvRefresh. -->
      <span class="td-env-demo-badge" id="td-env-demo-badge" hidden></span>
      <!-- Stale chip (user request): amber status pill that is ALSO the
           refresh affordance — tapping it re-runs the forced forecast
           refresh. A real <button> (native Enter/Space + focus ring) rather
           than a clickable span; the card's toggle header ignores clicks
           that land on a button, so the chip never collapses the card.
           aria-label/title reuse the refresh control's own key so no two
           refresh entry points can be described differently. -->
      <button type="button" class="ic td-env-stale-badge" id="td-env-stale-badge" data-i18n="designer.env.stale.badge" data-i18n-aria-label="designer.env.refresh.aria" data-i18n-title="designer.env.refresh.aria" aria-label="Refresh forecast" title="Refresh forecast" hidden>Stale</button>
      <!-- Refresh (user request: "trip's condition's card, we need a refresh
           button"). This is the card's PERSISTENT action control, and it is a
           SECOND button beside the ⛅ below, not a reinterpretation of it: ⛅
           OPENS the Forecast full panel (a different surface entirely), while
           this re-fetches the trip's conditions in place. The Stale chip above
           stays as what it always was — STATUS copy that is also a refresh
           entry point, and the only one on screen when the payload is merely
           old — so the three controls stay three distinct statements.

           Both entry points (plus the empty/error strip's own button) call the
           ONE _tdEnvDoRefresh, so a press can never mean two things. The id is
           deliberately NOT the retired "td-env-refresh-btn": that name belonged
           to the body ↻ this control's own comment history describes, and two
           stale measurement probes still look it up.

           The hidden attribute ships ON: the RENDER pass owns this control's
           visibility, read from the same tdEnvRefreshControls predicate the chip
           asks (a control
           that cannot act is not offered). Do not wire a mount-time rule. -->
      <button type="button" class="ic-muted td-env-head-refresh" id="td-env-head-refresh" data-i18n-aria-label="designer.env.refresh.aria" data-i18n-title="designer.env.refresh.aria" aria-label="Refresh forecast" title="Refresh forecast" hidden><span class="td-env-refresh-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgRefresh || ''}</span></button>
      <!-- Full forecast (user request — an emoji, not the detail-view chart
           the chrome→SVG migration left here). The sun-behind-cloud U+26C5 is
           the glyph this app can actually ship in an emoji position: it is a
           fully-emoji pictograph (no U+FE0F owed to it) and it sits OUTSIDE
           the weather family MIGRATED_TO_SVG covers (U+1F321‑U+1F32C). The
           cloud-sun the button used to wear (U+1F324) is not usable here: it
           is text-default, so bare it asks for a text glyph no font carries,
           and carrying U+FE0F still fails the emoji-presentation audit as
           an element's only content (a hand-written escape does not help:
           the audit reads the rendered markup). Do not swap in a member of
           that
           family. -->
      <!-- Open the full view (user request — canonical control, not a glyph of
           our own): the widget chrome's ⛶ .wam-expand. The ID and the ONE
           handler that owns the action (flash.mjs tdWireEnvRefresh →
           globalOpenWidgetFullPanel('Forecast')) are unchanged, so the button
           is the same entrance it always was; only the control is canonical
           now. For collapse/expand the head closes with the SAME shared
           .td-sec-chevron + .collapsed pattern the sun, lunar, offline and
           Quick Risks cards use, wired to the card's single collapse owner
           (tdToggleEnvCard) rather than a second mechanism. The chevron is
           decorative markup rotated by CSS, so the head is the ONE collapse
           control and names itself through designer.env.toggleConditions
           (its subtree also holds the refresh and full-view buttons, which
           would otherwise be read out as its name). -->
      <button type="button" class="wam-expand td-env-forecast-btn" id="td-env-forecast-btn" data-wam-expand="Forecast" aria-label="Open full view" title="Open full forecast" data-i18n-aria-label="designer.env.openFullView" data-i18n-title="designer.env.openForecast"><span aria-hidden="true" class="wam-expand-ico">⛶</span></button>
      <span class="td-sec-chevron" aria-hidden="true">▾</span>
    </span>
  </div>
  <div class="td-env-content" role="region" aria-label="Conditions details" data-i18n-aria-label="designer.env.conditionsDetailsAria" id="td-env-content">

    <div class="td-env-band td-env-band--forecast" data-env-band="forecast" data-env-band-needs="td-env-loc-row td-env-day-row">
      <div class="td-env-band-more">
        <div class="td-env-band-cap td-env-range-cap">
          <span class="td-env-band-lbl" data-i18n="designer.env.tripWindow">Trip window</span>
        </div>
    <!-- Trip range (user request): placed above the Locations band so the trip
         window is visible before location/forecast details. Filled by
         tdEnvRenderTripRange; hidden until a start date + duration exist. -->
    <div class="td-env-range" id="td-env-range" hidden>
      <span class="td-env-range-seg td-env-range-start">
        <span class="td-env-range-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgCalendar || ''}</span>
        <span class="td-env-range-day" data-bind="env-range-start-day">—</span>
        <span class="td-env-range-time" data-bind="env-range-start-time"></span>
      </span>
      <span class="td-env-range-arrow" aria-hidden="true">→</span>
      <span class="td-env-range-seg td-env-range-end">
        <span class="td-env-range-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgFlag || ''}</span>
        <span class="td-env-range-day" data-bind="env-range-end-day">—</span>
        <span class="td-env-range-time" data-bind="env-range-end-time"></span>
      </span>
    </div>
    <!-- The recommended window sits ON the range line it proposes a shift to
         (audit 2026-11-10), so "what I planned" and "what is best" are one
         comparison instead of two blocks. Buttons, not tiles: the 44px touch
         target is kept, the card chrome is not. -->
    <div class="td-env-actions" id="td-env-actions" hidden>
      <button type="button" class="td-env-pill td-env-pill-depart" id="td-env-pill-depart" aria-label="Apply Best Start" data-i18n-aria-label="designer.env.applyRecStart">
        <span class="td-env-pill-ico" aria-hidden="true">🕘</span>
        <span class="td-env-pill-copy">
          <span class="td-env-pill-label" data-i18n="designer.env.recDepartLabel">Best Start</span>
          <span class="td-env-pill-val" data-bind="env-best-depart">—</span>
        </span>
      </button>
      <button type="button" class="td-env-pill td-env-pill-arrive" id="td-env-pill-arrive" aria-label="Apply Best Return" data-i18n-aria-label="designer.env.applyRecReturn">
        <span class="td-env-pill-ico" aria-hidden="true">🕕</span>
        <span class="td-env-pill-copy">
          <span class="td-env-pill-label" data-i18n="designer.env.recArriveLabel">Best Return</span>
          <span class="td-env-pill-val" data-bind="env-best-arrive">—</span>
        </span>
      </button>
    </div>
      </div>
      <div class="td-env-band-cap" title="More detail">
        <span class="td-env-band-lbl" data-i18n="designer.env.band.forecast">Locations</span>
      </div>
      <div class="td-env-band-body">
    <!-- Location bar (was "Freshness + location"): the forecast-location
         line on top (which place the numbers below describe + the refresh),
         the location chips row beneath it.

         The freshness/cache half is GONE from this bar (user request): it
         reported a second, differently-measured cache story next to the
         Offline & freshness card ("Cached · Updated 2h ago", plus a green /
         amber tint on the whole bar) — the card is the ONE owner of that
         answer now, and the header keeps its own Stale badge. So no status
         dot, no label, no age, no state tint here: a bar that says nothing
         about freshness cannot contradict the card that measures it.
         Both legacy IDs are preserved for the render + wire seams. -->
    <div class="td-env-loc-row" id="td-env-loc-row" hidden>
      <!-- ONE line (user request: "consolidate and remove duplicated text and
           save some height"): the place or the chips. The chips used to sit on
           a row of their own BELOW a status line whose only content was the
           chips' own caption, so the bar spent two lines saying one thing. The
           status text is the place statement for the single-location case
           (where there is no chip to state it) and yields to the pressed chip
           otherwise — one element, two modes, never two statements of the same
           fact. The body ↻ was removed (user request) — the header Stale chip
           is the refresh path. tdEnvRenderFreshness owns the text,
           tdEnvRenderLocationSelector fills the chips. -->
      <div class="td-env-status-row">
        <!-- The pin rides BESIDE the bind span, never inside it: the renderer
             writes this line's textContent, which would erase a child icon.
             Hidden until the line names a place (tdEnvRenderFreshness owns the
             toggle, together with the text it belongs to). -->
        <span class="td-env-fresh-ico" id="td-env-fresh-ico" aria-hidden="true" hidden><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg></span>
        <span class="td-env-fresh-text" data-bind="env-fresh-text">—</span>
        <!-- Missing-forecast warning for the single-location bar (no chip to
             carry it). With a location choice each chip badges its own place
             instead — one warning per place, never two for one fact. Painted
             by tdEnvRenderFreshness from tdEnvLocForecastMissing; cleared on
             the next paint after a successful Refresh. -->
        <span class="td-env-miss-badge" id="td-env-miss-badge" hidden></span>
        <!-- The graded trip-window min/max that used to sit here is retired
             (user request): the row states the PLACE the forecast describes,
             and the numbers themselves belong to the forecast surfaces that
             own them. -->
        <div class="td-env-loc-row-inner">
          <div class="td-env-loc-chips" id="td-env-loc-chips" role="group" aria-label="Forecast location" data-i18n-aria-label="designer.env.loc.aria"></div>
        </div>
      </div>
      <!-- Empty-state guidance (moved INTO the freshness bar — user
           request): the bar carries the cache/live/offline status + the
           selected location, so when there is nothing to preview yet (no
           start date) or no forecast exists for the selected location, the
           guidance lives in the same panel instead of a second strip below.
           tdRefreshEnvironmentPreview fills title/desc + toggles visibility. -->
      <div class="td-env-empty" id="td-env-empty" role="status" hidden>
        <!-- Two decorations, one slot: the sun stands for "nothing here yet",
             the spinner for "a fetch is travelling". A CSS spinner (not a
             glyph) and no [hidden] juggling — the strip's
             .td-env-empty--loading modifier swaps which one paints, and
             tdRefreshEnvironmentPreview applies that class on EVERY repaint so
             it can never outlive the fetch that set it. -->
        <span class="td-env-empty-ico" aria-hidden="true">🌅</span>
        <span class="td-env-empty-spin" aria-hidden="true"></span>
        <div class="td-env-empty-copy">
          <span class="td-env-empty-title" data-i18n="designer.env.empty.title" data-bind="env-empty-title">Waiting for a start date</span>
          <span class="td-env-empty-desc" data-i18n="designer.env.empty.desc" data-bind="env-empty-desc">Set your start date to preview sunrise, sunset & daylight — temps & wind follow once your location's weather loads.</span>
        </div>
        <!-- THE REFRESH THE STRIP TALKS ABOUT. The strip says "Hit Refresh",
             so the control it names has to be HERE: the header Stale chip only
             renders when a payload is stale or the trip has coverage gaps, and a
             card with no payload at all has neither (user report: "there is not
             refresh button"). Shown only when a refresh can actually act
             (tdForecastRefreshAvailable) — a button that cannot fetch is worse
             than no button, and the copy beside it states that case instead. -->
        <button type="button" class="td-env-empty-act" id="td-env-empty-refresh"
          data-i18n="designer.env.refresh.act" data-i18n-aria-label="designer.env.refresh.ariaLabel"
          aria-label="Fetch conditions for this location" data-i18n-aria-label="designer.env.fetchAria" data-i18n="designer.env.refresh" hidden>Refresh</button>
      </div>
    </div>
    <!-- Day selector row (v2, user request): the day-selector chips.
         Multi-day trips only (the whole row hides for a 1-day trip). The
         row had a redundant date-label button beside the chips showing the
         same day the active chip already highlights — removed (user
         request: "duplicated information"); the chips are the single day
         selector. -->
    <div class="td-env-day-row" id="td-env-day-row" hidden>
      <!-- Day chips use the CANONICAL day-tab pills (.wt-mn-tabs / .wt-mn-tab,
           shared with WeatherTimeline) — the td-env-day-strip class only adds
           the horizontal-scroll behavior. -->
      <div class="td-env-day-strip wt-mn-tabs" id="td-env-day-strip" hidden>
        <button type="button" class="td-env-day-chip wt-mn-tab" data-date="" aria-label="Select day"><span class="td-env-day-name">—</span></button>
      </div>
    </div>
      </div>
    </div>

    <div class="td-env-band td-env-band--conditions" data-env-band="conditions" data-env-band-needs="td-env-weather-grid td-env-envelope">
      <!-- The caption states WHAT the numbers are and WHICH scope they cover
           (user request 2026-11-11: "it should say Conditions for the whole
           trip"): the label is static, the scope span is written by
           tdEnvBandScopeText — "for the whole trip" for the window, "Now" or
           "Day 2 · Sat 19" when the card is narrowed. The condition WORD itself
           lives with the reading it describes (visually hidden; the icon
           states it), never here. -->
      <div class="td-env-band-cap td-env-cond-cap">
        <span class="td-env-band-lbl" data-bind="env-cond-cap" data-i18n="designer.env.band.conditions">Conditions</span>
        <span class="td-env-band-scope" data-bind="env-band-scope"></span>
      </div>
      <div class="td-env-band-body">
    <!-- Weather detail rows (v2 — user request): banner + stat tiles merged
         into ONE compact hero row. Wind and rain sit UNDER the temperature
         reading (user request 2026-10-18: the right-hand pair made the banner
         busy), disclosed by the card hover and collapsed to zero height until
         then, so the resting banner is just icon + temperature + feels-like. -->
    <div class="td-env-grid td-env-weather-grid" id="td-env-weather-grid" hidden>
      <div class="td-env-wx-banner td-env-wx-hero" id="td-env-wx-banner">
        <span class="td-env-wx-cond" data-bind="env-cond-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgThermometer || ''}</span>
        <!-- The condition WORD is announced with the reading (the icon above is
             decorative), never used as the band's heading. -->
        <span class="sr-only" data-bind="env-cond"></span>
        <span class="td-env-wx-main">
          <span class="td-env-wx-temp" data-bind="env-temp-now">—</span>
          <span class="td-env-wx-feel" data-bind="env-feel"></span>
        </span>
        <!-- Wind + rain share ONE stats strip under the reading, spanning the
             banner's two columns. Boxed tiles inside the hero read as nested
             chrome; a rule between two flat stats does not. -->
        <span class="td-env-wx-metrics">
            <span class="td-env-wx-tile">
              <span class="td-env-wx-tile-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgWind || ''}</span>
              <span class="td-env-wx-tile-body">
                <span class="td-env-wx-tile-lbl" data-i18n="designer.env.wind">Wind</span>
                <span class="td-env-wx-tile-val td-env-wind-grad" data-bind="env-wind">—</span>
                <!-- Gusts, on their own line (user request: "in the wind
                     section we should include GUSTS"): the steady wind is the
                     headline, the gust is the number a tent stakes itself
                     against. It follows the SAME scope as the value above it
                     (the current slot on Now, the scope's peak on a day or the
                     window) and stays hidden when the provider states no gust
                     — never a 0 that would read as "calm". -->
                <span class="td-env-wx-tile-sub" data-bind="env-gust" hidden></span>
              </span>
            </span>
            <span class="td-env-wx-tile">
              <span class="td-env-wx-tile-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgCloudRain || ''}</span>
              <span class="td-env-wx-tile-body">
                <span class="td-env-wx-tile-lbl" data-i18n="designer.env.rain">Rain</span>
                <span class="td-env-wx-tile-val" data-bind="env-rain">—</span>
                <!-- Precipitation AMOUNT (user request: "also in the rain
                     section we should include the mm"). Chance and amount
                     answer different questions, so the % keeps the value line
                     and the millimetres get their own — the peak 3h block of
                     the scope, hidden when the provider measures none. -->
                <span class="td-env-wx-tile-sub" data-bind="env-rain-mm" hidden></span>
              </span>
            </span>
          </span>
      </div>
    </div>
      </div>
      <div class="td-env-band-more">
    <!-- Trip weather envelope (docs/weather-providers.md): the overall
         weather across the WHOLE trip — coldest low → warmest high, peak
         wind and hazard chips — not a forecast per waypoint. Reuses the
         waypoints row styling (no new card CSS). -->
    <div class="td-env-waypoints td-env-envelope" id="td-env-envelope" hidden>
      <span class="td-env-waypoints-list" id="td-env-envelope-list"></span>
    </div>
      </div>
    </div>

    <div class="td-env-band td-env-band--plan" data-env-band="plan" data-env-band-needs="td-env-risks">
      <div class="td-env-band-cap">
        <span class="td-env-band-lbl" data-i18n="designer.env.band.plan">Plan</span>
      </div>
      <div class="td-env-band-body">
    <!-- The recommended start/return now sit on the trip-range line they
         describe (audit 2026-11-10); this band keeps the plan in ONE card:
         the next-hour nowcast above the hazard rows (user request
         2026-11-10 — two stacked boxes stated one subject twice). The
         nowcast stays OUT of the collapsible body, so collapsing the risks
         never hides an imminent change. -->
    <div class="td-insp-card td-risk-card" id="td-env-risks" hidden>
      <div class="td-risk-card-h" id="td-env-risks-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-env-risks-body">
        <span class="td-risk-card-title"><span class="br-chip" aria-hidden="true">${(window.UL_ICONS || {}).svgFlag || ''}</span> <span data-i18n="designer.env.risks.title">Quick Risks</span></span>
        <!-- Count badge + ⛶ + chevron are ONE right-aligned group (user
             request: the ⛶ sits immediately left of the chevron, exactly like
             the score card's .td-score-h-right). Spread across the head, the
             hidden badge left the ⛶ parked mid-row. -->
        <div class="td-risks-h-right">
          <span class="td-risks-count-badge" id="td-env-risks-count" hidden></span>
          <button type="button" class="wam-expand" data-wam-expand="Insights" aria-label="Open full view" title="Open full insights" data-i18n-aria-label="designer.env.openFullView"><span aria-hidden="true" class="wam-expand-ico">⛶</span></button>
          <span class="td-sec-chevron" aria-hidden="true">▾</span>
        </div>
      </div>
      <div class="td-nowcast td-nowcast--inline" id="td-nowcast" hidden>
        <div class="td-nowcast-ico" aria-hidden="true" data-bind="nowcast-ico">${(window.UL_ICONS || {}).svgCloudSun || ''}</div>
        <div class="td-nowcast-copy">
          <!-- No detail line: it re-quoted the rain chance and condition the
               Conditions band above already states (audit 2026-11-10). The
               sentence carries what the banner cannot — when it changes. -->
          <span class="td-nowcast-msg" data-bind="nowcast-msg">No significant changes expected in the next hour</span>
        </div>
      </div>
      <div class="td-risk-card-body" id="td-env-risks-body">
        <div class="br-risks-list" id="td-env-risks-list"></div>
      </div>
    </div>
      </div>
    </div>

    <div class="td-env-band td-env-band--assessment" data-env-band="assessment" data-env-band-needs="td-env-score-card">
      <div class="td-env-band-cap">
        <span class="td-env-band-lbl" data-i18n="designer.env.band.assessment">Assessment</span>
      </div>
      <div class="td-env-band-body">
    <!-- Trip Score (v2) — card component below Quick Risks, gated by insights plugin -->
    <div class="td-insp-card td-risk-card td-score-card" id="td-env-score-card" hidden>
      <!-- The head IS the collapse/expand control, exactly like Quick Risks
           above (user request: "clicking on the header it should collapse and
           expand the card"): role=button + aria-expanded/aria-controls, wired
           to tdToggleScoreCard. It closes with the same shared
           .td-sec-chevron span every other card here uses (CSS rotates it off
           .collapsed) and keeps the widget chrome's ⛶ .wam-expand for the full
           Score view, so no nested toggle button sits in the header. It names
           itself because its subtree also holds those real buttons. -->
      <div class="td-risk-card-h td-score-card-h" id="td-env-score-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-env-score-body" aria-label="Show or hide trip score" data-i18n-aria-label="designer.score.toggle">
        <span class="td-risk-card-title td-score-card-title"><span class="br-chip" aria-hidden="true">${(window.UL_ICONS || {}).svgChart || ''}</span> <span data-i18n="designer.env.score.title">Trip Score</span></span>
        <div class="td-score-h-right" style="display:flex;align-items:center;gap:6px;">
          <span class="td-score-val-badge" id="td-env-score-badge" data-bind="env-score-badge">—</span>
          <button type="button" class="wam-expand" data-wam-expand="Score" aria-label="Open full view" title="Open full score" data-i18n-aria-label="designer.env.openFullView" data-i18n-title="designer.score.openFull"><span aria-hidden="true" class="wam-expand-ico">⛶</span></button>
          <span class="td-sec-chevron" aria-hidden="true">▾</span>
        </div>
      </div>
      <!-- ONE statement, no dial (audit 2026-11-10): the head already prints
           the score as a badge, so the dial repeated the same number in a 72px
           ring, and the verdict line repeated its own sub-line ("Challenging
           conditions" / "Difficult conditions — consider postponing"). The body
           keeps the actionable sentence only. -->
      <div class="td-risk-card-body td-score-card-body" id="td-env-score-body">
        <div class="td-score-sub" id="td-env-score-sub" data-bind="env-score-sub">—</div>
      </div>
    </div>
      </div>
    </div>

    <!-- The ROUTE band was removed (user request 2026-11-19): the WHERE
         roadmap is the surface that names the trip's places in travel order, so
         this card restating them was a second copy of the same chain. -->


  </div>
</div>
`;
// Sun path card — its OWN inspector card (user request: "create a card with
// .td-env-sun-head and move it outside conditions"). The designer mounts it
// after the Conditions card; the ConditionsPreview bridge appends it after
// the env card on other surfaces (briefing). Same bindings + ids as the old
// inline block so the render pipeline (tdRefreshEnvironmentPreview) and the
// CSS night selectors keep working unchanged.
/* Offline & freshness (user request): the trip's availability answer in ONE
 * place — "will I have this with no signal, and is it still current?" —
 * instead of a freshness row in the Conditions card, a dismissible banner
 * under the route bar, and a plugin capability badge in Preferences.
 *
 * Every state is MEASURED by js/offline-readiness.mjs (the AppCache store
 * entry for the trip's forecast location, the REAL service-worker tile
 * coverage, local-first storage counts) and painted by tdRenderOfflineReadiness;
 * the module returns state keys + numbers only, so all copy stays in the i18n
 * dictionary. The map row CARRIES the former Where banner (#td-cache-readiness
 * and its action/close ids) so the download flow, its progress labels and its
 * dismiss latch keep working unchanged. */
globalThis.OFFLINE_READINESS_TEMPLATE = `
<div class="td-insp-card td-canvas-off-card" id="td-canvas-offline" hidden>
  <!-- Canonical collapsible header (user request: "id='td-canvas-offline' we
       need our canonical toggle for collapsing and expanding. we need to
       persist it too"): the .td-insp-head IS the role=button toggle, exactly
       like the Conditions card / sun card / Quick Risks — title + chevron in
       the header, body hidden under .collapsed, aria-expanded carrying the
       state. The VERDICT stays in the header so a collapsed card still reads
       "Offline & freshness · Ready offline", which is the whole reason the
       card exists. Owned by tdSetOfflineCard / tdToggleOfflineCard /
       tdRestoreOfflineCardState (offline.mjs); the state persists in
       td_offline_collapsed, the same 'true'/'' encoding the presets banner
       uses. -->
  <div class="td-insp-head td-off-head-toggle" id="td-off-head-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-off-body">
    <div class="h">
      <span class="emoji" aria-hidden="true">📶</span>
      <span class="title" data-i18n="designer.offline.title">Offline & freshness</span>
    </div>
    <span class="td-off-verdict" id="td-off-verdict" data-bind="td-off-verdict" data-level="unknown">—</span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
    <!-- Collapsed-state summary (user request): the verdict says HOW ready the
         trip is, but a collapsed card used to hide WHAT that verdict covers.
         One line, both measured rows, painted by _paintVerdict so the two never
         disagree. Hidden (CSS) while expanded, where the rows state it fully. -->
    <span class="td-off-summary" id="td-off-summary" data-bind="td-off-summary"></span>
  </div>
  <div class="td-off-body" id="td-off-body">
    <!-- Verdict lead: one sentence naming exactly what needs a signal, so a
         user can leave the house without decoding three rows. aria-live so a
         re-check announces the change. -->
    <p class="td-off-lead" id="td-off-lead" data-bind="td-off-lead" role="status" aria-live="polite"></p>
    <div class="td-off-job" id="td-off-job" data-bind="td-off-job" role="status" aria-live="polite" hidden></div>
    <ul class="td-off-rows" id="td-off-rows">
      <li class="td-off-row" data-off-row="forecast">
        <span class="td-off-ico" aria-hidden="true">📡</span>
        <span class="td-off-col">
          <span class="td-off-name" data-i18n="designer.offline.row.forecast">Weather forecast</span>
          <span class="td-off-sub" data-bind="td-off-forecast-sub">—</span>
        </span>
        <span class="td-off-state" data-bind="td-off-forecast-state" data-state="unknown">—</span>
      </li>
      <li class="td-off-row" data-off-row="map">
        <!-- Inline SVG, not a glyph: the map pictograph is text-default, so a
             text font cannot draw it and the platform answers with a box. -->
        <span class="td-off-ico td-off-ico-svg" aria-hidden="true">${(window.UL_ICONS || {}).svgMap || ''}</span>
        <span class="td-off-col">
          <span class="td-off-name" data-i18n="designer.offline.row.map">Map area</span>
          <span class="td-off-sub" data-bind="td-off-map-sub">—</span>
        </span>
        <span class="td-off-state" data-bind="td-off-map-state" data-state="unknown">—</span>
        <!-- Tile-cache notice (relocated from the Where section). States:
             checking / ready(hidden) / partial / missing / error, set by
             tdRefreshCacheReadiness. Download + ✕ are flex SIBLINGS of the
             text span: the sentence is written via textContent and would
             destroy any control nested inside it. -->
        <div class="td-cache-readiness" id="td-cache-readiness" hidden>
          <div class="td-cache-readiness-inner">
            <span class="td-cache-readiness-ico" data-bind="td-cache-readiness-ico" aria-hidden="true">⚠️</span>
            <!-- The sentence is THREE flat siblings (prefix / estimate / suffix)
                 around one non-wrapping wrapper, never a parent whose
                 textContent gets reassigned: writing textContent detaches
                 every child, which is how the old nested markup lost its own
                 Download control and how the estimate node vanished after the
                 first paint. Each piece is written on its own node now. -->
            <span class="td-cache-readiness-msg">
              <span class="td-cache-readiness-text" data-bind="td-cache-readiness-text">Map not available offline — </span>
              <strong class="td-cache-readiness-est" data-bind="td-cache-readiness-est">—</strong>
              <span class="td-cache-readiness-suffix" data-bind="td-cache-readiness-suffix"></span>
            </span>
            <button type="button" class="td-cache-readiness-action" id="td-cache-readiness-action" data-i18n="designer.where.cacheDownload">Download map</button>
            <button type="button" class="td-cache-readiness-close" id="td-cache-readiness-close" data-i18n-aria-label="designer.where.cacheDismiss" aria-label="Dismiss map cache notice">✕</button>
          </div>
        </div>
      </li>

    </ul>
    <div class="td-off-foot">
      <span class="td-off-checked" data-bind="td-off-checked"></span>
      <!-- ONE press for the whole card (user request 2026-11: "perhaps a single
           button that is able to cache everything would be even more useful"):
           stores a fresh forecast for EVERY location the trip needs, then hands
           the map download to the tile cache's own Download control so no
           second copy of that flow lives here. -->
      <button type="button" class="td-off-cache-all" id="td-off-cache-all" data-i18n="designer.offline.cacheAll">Cache everything</button>
      <button type="button" class="td-off-recheck" id="td-off-recheck" data-i18n="designer.offline.recheck">Re-check</button>
    </div>
  </div>
</div>
`;
globalThis.SUN_PREVIEW_TEMPLATE = `
<div class="td-insp-card td-canvas-sun-card" id="td-env-sun-card">
  <!-- Canonical collapsible header (user request: "td-env-sun-card needs
       a header and a collapsable/expandable toggle (canonical)"): the
       .td-insp-head is the role=button toggle (same pattern as the
       Conditions card / Quick Risks). The header shows title + chevron AND
       the condensed value — a collapsed card that hid the remaining time
       answered its own title with nothing, so the renderer mirrors the body
       value into .td-env-sun-head-val, which CSS reveals only under
       .collapsed. All data-binds/ids preserved for the render pipeline +
       CSS night selectors. -->
  <div class="td-insp-head td-env-sun-toggle" id="td-env-sun-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-env-sun-body">
    <div class="h">
      <span class="emoji" data-bind="env-daylight-icon" aria-hidden="true">☀️</span>
      <span class="title" data-bind="env-daylight-label" data-i18n="designer.env.daylight">Daylight left</span>
    </div>
    <span class="td-env-sun-head-val" data-bind="env-daylight-head">—</span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-env-sun-body" id="td-env-sun-body">
    <span class="td-env-sun-val-col">
      <span class="td-env-val" data-bind="env-daylight">—</span>
      <span class="td-env-sub" data-bind="env-daylight-sub" hidden>—</span>
    </span>
    <div class="td-env-sun-path" id="td-env-sun-path">
      <!-- Night sky (revealed by .td-env-night): a starfield + lunar
           trajectory arc so a "time until sunrise" (dark) start shows the
           moon path instead of the day sun arc (user request). -->
      <span class="td-env-stars" aria-hidden="true"></span>
      <span class="td-env-sun-arc" aria-hidden="true"></span>
      <span class="td-env-moon-arc" aria-hidden="true"></span>
      <span class="td-env-sun-marker" id="td-env-sun-marker" aria-hidden="true">☀️</span>
    </div>
    <div class="td-env-sun-times">
      <span class="td-env-sun-time">
        <span class="td-env-sun-time-line"><span aria-hidden="true">🌅</span><span data-i18n="designer.env.sunrise">Sunrise</span> <span class="td-env-sun-time-val" data-bind="env-sunrise">—</span></span>
      </span>
      <span class="td-env-sun-time">
        <span class="td-env-sun-time-line"><span aria-hidden="true">🌇</span><span data-i18n="designer.env.sunset">Sunset</span> <span class="td-env-sun-time-val" data-bind="env-sunset">—</span></span>
      </span>
    </div>
  </div>
</div>
`;
// Lunar phase preview card — the same standalone inspector-card treatment as
// the sun path. It is hidden unless the Lunar plugin is enabled by
// tdSyncPluginSections; values are hydrated by tdRefreshEnvironmentPreview.
globalThis.LUNAR_PREVIEW_TEMPLATE = `  <div class="td-insp-card td-canvas-lunar-card collapsed" id="td-env-lunar-card">
  <div class="td-insp-head td-env-lunar-toggle" id="td-env-lunar-toggle" role="button" tabindex="0" aria-expanded="false" aria-controls="td-env-lunar-body">
    <div class="h">
      <span class="emoji" data-bind="env-lunar-icon" aria-hidden="true">🌙</span>
      <span class="title" data-bind="env-lunar-label">Lunar phase</span>
    </div>
    <span class="td-env-lunar-val-col">
      <span class="td-env-val" data-bind="env-lunar-phase">—</span>
      <span class="td-env-sub" data-bind="env-lunar-illum">—</span>
    </span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-env-lunar-copy" data-bind="env-lunar-copy">—</div>
  <div class="td-env-lunar-body" id="td-env-lunar-body">
    <div class="td-env-lunar-visual">
      <span class="td-lunar-disc-wrap" data-bind="env-lunar-disc" aria-hidden="true">🌙</span>
      <span class="td-env-lunar-meta">
        <span class="td-env-lunar-phase" data-bind="env-lunar-phase-lg">—</span>
        <span class="td-env-lunar-illum-lg" data-bind="env-lunar-illum-lg">—</span>
      </span>
    </div>
    <!-- Best-to-see line (user request 2026-09): shown only when the trip
         window actually holds a dark, bright-moon night — the meta names
         the first dark moment inside the window + a cloud-derived clarity
         bar. Filled by tdRefreshEnvironmentPreview. -->
    <div class="td-env-lunar-see" data-bind="env-lunar-see" hidden></div>
    <!-- Open full lunar forecast (user request 2026-09): opens the
         LunarPhaseFull widget in a full modal view (tdOpenLunarFullModal);
         when the modal/widget path is unavailable the wiring falls back to
         the rail panel (globalShowPanel('lunar')). Wired once per element
         in tdRefreshEnvironmentPreview. -->
    <button type="button" class="td-env-lunar-open" id="td-env-lunar-open" data-i18n="designer.env.lunar.open" aria-label="Open lunar forecast" aria-controls="td-lunar-modal">🔭 <span data-i18n="designer.env.lunar.open">Open lunar forecast</span></button>
  </div>
</div>
`;
globalThis.LOCATION_PICKER_TEMPLATE = `
<aside class="td-picker-panel td-location-picker-redesigned" id="td-picker-panel" aria-label="Pick a location" data-i18n-aria-label="designer.location.pickAria" hidden>
  <!-- The canonical SetLocationPicker surface (window.globalGetSetLocationPickerHtml
       / globalInitSetLocationPicker) is rendered here by tdOpenLocationPicker each
       time the drawer opens — it owns the header, smart input + validation, recent &
       suggested chips, map preview, and the apply action (see src/components/
       SetLocationPicker.mjs). The old hand-rolled search card, favourites/discover
       sections, back-button header, and Cancel/Apply footer are gone. -->
</aside>
`;
import { getCustomActivityPickerHtml } from './custom-activity-picker.mjs';

globalThis.CUSTOM_PACK_PANEL_TEMPLATE = `
<aside id="td-custom-pack-panel" class="td-picker-panel td-custom-pack-panel" aria-label="Custom Activity Pack" data-i18n-aria-label="designer.what.customPackAria" hidden>
  <header class="td-picker-head">
    <div class="td-custom-head-title">
      <span class="emoji">✏️</span>
      <span class="title">Custom Activity Pack</span>
    </div>
    <!-- The ✕ IS the cancel (user request: one dismiss control, in the header,
         like every other picker panel). The footer keeps only the actions that
         change the activity: 🗑️ delete and ✨ save. -->
    <button type="button" class="td-custom-pack-close-btn" id="td-custom-pack-close" aria-label="Close" data-i18n-aria-label="designer.action.close" title="Close" data-i18n-title="designer.action.close">✕</button>
  </header>
  ${getCustomActivityPickerHtml()}
  <footer class="td-custom-pack-actions">
    <button type="button" class="td-qa-btn td-custom-delete-btn" id="td-custom-pack-delete" hidden data-i18n-aria-label="designer.what.customDeleteBtn" aria-label="Delete custom activity" title="Delete custom activity"><span data-i18n="designer.what.customDeleteBtn">🗑️ Delete Activity</span></button>
    <div class="td-custom-pack-actions-right">
      <button type="button" class="td-qa-btn td-qa-primary td-custom-save-btn" id="td-custom-pack-save">✨ Save Activity</button>
    </div>
  </footer>
</aside>
`;
globalThis.ROUTE_PICKER_CANVAS_TEMPLATE = `
<aside class="td-picker-panel td-route-picker-panel td-route-picker-card" id="td-route-picker" role="dialog" aria-label="Saved routes" data-i18n-aria-label="designer.route.savedRoutesAria" hidden>
  <header class="td-picker-head">
    <span class="td-picker-title"><span aria-hidden="true">${(window.UL_ICONS || {}).svgRoute || ''}</span> <span data-i18n="designer.routePicker.title">Saved routes</span></span>
    <button type="button" class="td-route-picker-back" id="td-route-picker-back" aria-label="Close saved routes" data-i18n-aria-label="designer.routePicker.backAria"><span aria-hidden="true">${(window.UL_ICONS || {}).svgX || (window.UL_ICONS || {}).svgClose || '✕'}</span></button>
  </header>
  <div class="td-picker-body td-route-picker-body">
    <div class="td-route-search-wrap">
      <span class="td-route-search-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgSearch || '🔍'}</span>
      <input type="text" class="td-route-search" id="td-route-search" placeholder="Search routes…" data-i18n-placeholder="designer.routePicker.searchPh" autocomplete="off" />
    </div>
    <div class="td-route-list" id="td-route-list" role="listbox" aria-label="Saved routes" data-i18n-aria-label="designer.route.savedRoutesAria"></div>
    <div class="td-route-picker-empty" id="td-route-picker-empty" hidden>
      <span class="td-route-empty-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgInbox || (window.UL_ICONS || {}).svgRoute || '📭'}</span>
      <span class="td-route-empty-title" data-i18n="designer.routePicker.emptyTitle">No saved routes yet</span>
      <span class="td-route-empty-desc" data-i18n="designer.routePicker.emptyDesc">Draw a route on the map and it will show up here.</span>
    </div>
    <div class="td-route-picker-footer">
      <button type="button" class="td-route-create" id="td-route-create">
        <span class="td-route-btn-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgPlus || '+'}</span>
        <span data-i18n="designer.routePicker.create">Create a new route</span>
      </button>
      <button type="button" class="td-route-use" id="td-route-use" disabled>
        <span class="td-route-btn-ico" aria-hidden="true">${(window.UL_ICONS || {}).svgCheck || ''}</span>
        <span data-i18n="designer.routePicker.use">Use this route in this trip</span>
      </button>
    </div>
  </div>
</aside>
`;
globalThis.TRIPDESIGNER_TEMPLATE = '<div class="tripdesigner-view" id="tripdesigner-view">' +
        /* The back control names itself from its VISIBLE label (translated by
           the i18n walker onto the inner span), so there is no hand-written
           English aria-label to drift out of sync in Spanish — and the arrow is
           decoration, hidden from the accessible name. */
        '<div class="canvas-head"><button type="button" id="td-btn-back" class="td-qa-btn td-qa-btn-back"><span class="td-qa-btn-back-arrow" aria-hidden="true">←</span><span data-i18n="designer.action.back">Dashboard</span></button>'
        /* Lead group: the surface's NAME and the trip's JOURNEY on ONE line
           (title · Plan → Brief → Depart), with the tools still pinned right.
           The band is resolved at mount (PrepSteps.mjs, tdResolvePrepSteps) and
           lives here — in the canvas head, OUTSIDE the collapsible preview
           panel, which is where it used to be the panel's first child: collapsing
           that panel hid the trip's stages with it, and the band shared the
           panel's top-right corner with its collapse toggle (measured 12x28px). */
        + '<div class="canvas-head-lead">'
        /* A LABEL, not a heading: the surface name is shell chrome, and the
           canvas head renders before the start band, so an h2 here landed
           ABOVE the page's only h1 (the trip's own name) — a heading list that
           opens at level 2 and then jumps back to 1. */
        + '<p class="canvas-title" data-i18n="designer.canvas.title">Trip Designer</p>'
        + PREP_STEPS_CANVAS_HOST
        + '</div></div>' +
        HEADER_TEMPLATE +
        /* Quick Presets is ROW 2 of the same band as the identity row above.
           It used to sit inside .td-canvas-grid (so it spanned both columns);
           it now sits in the normal flow between the band and the grid, which
           is what lets the two sections share one card edge. Its own collapse
           contract is untouched. */
        PRESETS_BANNER_TEMPLATE +
        '<div class="td-canvas-grid">' +
          /* Vertical roadmap spine: a 2px spectrum rail that joins the
             step-number badges. tdLayoutSpine stretches it to the badge
             centers on mount + on every layout change (ResizeObserver). */
          '<div class="td-canvas-forms">' +
          '<div class="td-forms-spine" aria-hidden="true"></div>' +
        WHERE_TEMPLATE +
        WHAT_TEMPLATE +
        WHO_TEMPLATE +
        WHEN_TEMPLATE +
        DETAILS_TEMPLATE +
        '<div class="td-sticky-deploy" id="td-sticky-deploy">' +
          '<div class="td-sticky-head">' +
            /* Progress sits WITH the verdict it belongs to. The ring measures
               the same five required fields the hint below names, and it used
               to sit up in the identity band where it read as trip progress
               and competed with the journey band beside it. */
            '<div class="td-sticky-lead">' +
            '<span class="td-sticky-label" data-i18n="designer.sticky.label">Your trip</span>' +
            TD_HERO_RING_MARKUP +
            '</div>' +
            // The ✨ Triggers control is GONE from here (user request): it had
            // moved into the Details section, and is now removed outright —
            // the Details condition strip states the same rows as pills
            // (tdRefreshDetailConditions, triggers.mjs), so the popover was a
            // second home for one answer. The bar keeps only Reset + pin, so
            // nothing competes with the deploy CTA.
            '<div class="td-sticky-actions">' +
              '<button type="button" class="td-sticky-reset" id="td-btn-reset" data-i18n="designer.action.reset" data-i18n-aria-label="designer.action.reset">↺ Reset</button>' +
              '<button type="button" class="td-sticky-pin" id="td-sticky-pin" aria-pressed="true" aria-label="Keep the Create Trip bar pinned" title="Keep the Create Trip bar pinned" data-i18n-aria-label="designer.sticky.pin" data-i18n-title="designer.sticky.pin"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 17v5"></path><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path></svg></button>' +
            '</div>' +
          '</div>' +
          /* The CTA states the ACTION, not a slogan: sentence case, no emoji,
             no "& START PREP" trailer (the next-step caption below already
             names what follows the click). */
          '<button type="button" class="td-deploy-btn" id="td-btn-deploy-sticky" data-i18n="designer.action.createAndPrep">Create trip</button>' +
          /* The verdict that lives in WHEN also rides the CTA (user request
             2026-11-19: "the CREATE TRIP could become amber and show the
             simpler version of the pace note ... and a little cta to just fix
             it, so we allow the user to create the trip but there is that
             warning"). Subtext: the shortfall in one line, plus the same fix
             the WHEN note offers. Nothing here blocks the button — the user
             still owns the decision. */
          '<div class="td-deploy-warn" id="td-deploy-warn" hidden>' +
            '<span class="td-deploy-warn-text" id="td-deploy-warn-text"></span>' +
            '<button type="button" class="td-deploy-warn-fix" id="td-deploy-warn-fix" hidden ' +
              'data-i18n="designer.deploy.fixWarn" data-i18n-aria-label="designer.deploy.fixWarnAria">Fix it</button>' +
          '</div>' +
          '<div class="td-sticky-next" id="td-sticky-next" data-i18n="designer.action.nextStepsHint">Next: check weather &amp; forecast</div>' +
          '<div class="td-sticky-hint" id="td-sticky-hint" aria-live="polite"></div>' +
        '</div>' +
      '</div>' +
      /* The side panel carries an id so the two controls that show/hide it can
         point at it with aria-controls (the Active Trip side panel does the
         same: `id="at-canvas-side"`). A disclosure toggle that names the region
         it owns is what lets a screen reader say WHO collapsed, not just that
         something did. */
      '<aside class="td-canvas-side" id="td-canvas-side" aria-label="Trip preview side panel" data-i18n-aria-label="designer.side.previewAria">' +
        /* Collapse control. role/native button + aria-expanded carry the STATE;
           aria-controls names the region. The accessible name + tooltip resolve
           through the dict (designer.side.collapse), not a hard-coded English
           string — mount.mjs used to overwrite `title` with the literal
           "Collapse sidebar"/"Expand sidebar" at every state change, which
           clobbered the dict value on a locale switch; it no longer writes any
           label, so the i18n walker stays the single owner of the copy.
           NOT a 44px touch target on purpose — this is the dense desktop rail:
           the control is a 28px pointer affordance AND is `display: none`
           below 1180px (see the .td-side-collapse-btn rule in
           TripDesignerView.html, where the exception is documented). */
        '<button type="button" class="td-side-collapse-btn" id="td-side-collapse-btn" aria-controls="td-canvas-side" aria-label="Collapse sidebar" title="Collapse sidebar" data-i18n-aria-label="designer.side.collapse" data-i18n-title="designer.side.collapse" aria-expanded="true"><span class="td-side-collapse-arrow" aria-hidden="true">›</span></button>' +
        /* Trip Summary, Conditions Preview + Trip Map Preview. The map
           card doubles as the route-details surface when a route is
           applied (saved-route mode) — no separate Route details card
           (user request). The PICKER itself is a right-panel drawer. */
        SUMMARY_TEMPLATE +
        ENVIRONMENT_PREVIEW_TEMPLATE +
        SUN_PREVIEW_TEMPLATE +
        LUNAR_PREVIEW_TEMPLATE +
        /* Offline & freshness sits LAST in the column (user request): the
           trip's closing verdict, so it reads after every card it judges. */
        MAP_PREVIEW_CANVAS_PLACEHOLDER +
        OFFLINE_READINESS_TEMPLATE +
      '</aside>' +
      /* Expand tab — the collapsed state's control, so it is the one that must
         be reachable when the rail is gone (it is `display: none` above 1180px
         only, where it has no job). Same disclosure contract as the collapse
         button: aria-controls names the region, aria-expanded its state (false —
         the panel is down), and the visible "Preview" label gets its own span so
         data-i18n rewrites text without eating the arrow glyph. */
      '<button type="button" class="td-side-expand-tab" id="td-side-expand-tab" aria-controls="td-canvas-side" aria-label="Expand sidebar" title="Expand sidebar" data-i18n-aria-label="designer.side.expand" data-i18n-title="designer.side.expand" aria-expanded="false" hidden><span class="td-side-expand-arrow" aria-hidden="true">‹</span> <span data-i18n="designer.side.previewTab">Preview</span></button>' +
    '</div>' +
  '</div>' +
  ROUTE_PICKER_CANVAS_TEMPLATE +
  LOCATION_PICKER_TEMPLATE +
  CUSTOM_PACK_PANEL_TEMPLATE;
globalThis.REQUIRED_FIELDS_BASE = ['origin', 'activity', 'crew', 'startDate', 'durationDays'];
// The shortest plan the designer will hold = ONE HOUR (1/24 day). It used to be
// 0.1 day (2.4 h), which silently contradicted the ONE control that can express
// a shorter span: the 📐 Start & End picker's own floor is a 60-minute handle gap
// (TripRangePicker.MIN_GAP_MINS), so a confirmed "21:51 → 23:04 · 1h" was widened
// to 2.4 h on the way into the store and read back as "3h" (user report:
// "range is short, i.e. 1h — it ignores it and goes to 3h"). The floor and the
// picker now state the same minimum; `store.mjs`'s 0.1-day seed is still the
// untouched "Quick (2-3h)" default, which is a VALUE, not this floor.
globalThis.DURATION_MIN = 1 / 24;
globalThis.DURATION_MAX = 7;
globalThis.DESIGNER_DRAFT_KEY = 'td_shell_designer_draft';
globalThis.tdEditModeActive = false;
globalThis.TD_STICKY_DEPLOY_KEY = 'td_sticky_deploy';
// SURPRISE_FAVORITE_CHANCE is gone: the retired Surprise Me draw weighted the
// user's favourite activity by a flat ~1-in-4 dice roll. Nothing reads the
// chance any more (the idea chips are shapes, the themes live in Inspiration),
// so it is retired rather than left as a knob that does nothing.
// The activity → effort grade table MOVED to js/services/EffortGrade.mjs
// (ACTIVITY_GRADE): it was a private copy here plus another in
// conditions.mjs, and the Active Trip's hero badge and hydration graded the
// same trip differently because of it. Read it through the shared resolver
// (`tdIntensityFor` / `window.EffortGrade` / the service import) — never
// reintroduce this global. 'custom' is still deliberately NOT a key: its
// intensity is the user's own choice (draft.customIntensity) and the resolver
// reads it from there.
globalThis.PRESETS = {
  custom:      null, // no-op — user builds from scratch
};
globalThis.tdStartingPointChosen = false;
globalThis.TD_FORM_SECTION_IDS = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];
globalThis.tdAttentionEnabled = false;
globalThis.TD_FORM_SECTION_IDS = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];
globalThis.tdStartingPointChosen = false;
globalThis.tdAttentionEnabled = false;
globalThis.TD_MISSING_REVEAL_DELAY_MS = 340;
globalThis.TD_PRESET_INFO_ICONS = [
  { label: 'Trip:', ico: '\u{1F6A9}' },
  { label: 'Destination:', ico: '\u{1F4CD}' },
  { label: 'Activity:', ico: '\u{1F97E}' },
  { label: 'Duration:', ico: '\u{23F1}\u{FE0F}' },
  { label: 'Distance:', ico: '\u{1F4CF}' },
  { label: 'Crew:', ico: '\u{1F465}' },
  { label: 'Pack:', ico: '\u{1F98E}' }
];
globalThis._tdInspectorTimer = null;
globalThis.INSPECTOR_DEBOUNCE_MS = 250;
globalThis._tdForecastStableTimer = null;
globalThis._tdForecastPendingKey = null;
globalThis.FORECAST_LOCATION_STABILITY_MS = 900;
globalThis._tdRangeOverlay = { restore: null, anchorHandler: null };
globalThis._tdRecTipOverlay = { restore: null };
globalThis._tdDistOverlay = { restore: null, anchorHandler: null };
// The elevation popover gets its OWN overlay record: `tdAnchorPopoverOver` /
// `tdRestoreOverlayPopover` key the portal snapshot + scroll/resize handler off
// the record, so sharing the distance one would make restoring the distance
// popover also rip the elevation one out of <body> (and vice versa).
globalThis._tdElevOverlay = { restore: null, anchorHandler: null };
globalThis.tdStateStore = _createTdStateStore();
globalThis.TD_ROUTE_ACTIVITY_META = {
  hiking:  { ico: '🥾', label: 'Hike' },
  hike:    { ico: '🥾', label: 'Hike' },
  walking: { ico: '🚶', label: 'Walk' },
  walk:    { ico: '🚶', label: 'Walk' },
  running: { ico: '🏃', label: 'Run' },
  run:     { ico: '🏃', label: 'Run' },
  cycling: { ico: '🚴', label: 'Cycle' },
  cycle:   { ico: '🚴', label: 'Cycle' },
  bike:    { ico: '🚴', label: 'Cycle' }
};
globalThis._tdPickerField = null;
globalThis._tdPickerApi = null;
globalThis._tdPickerEscapeBound = false;
globalThis._tdRoutePickerEscapeBound = false;
globalThis.TD_WHEN_SEGMENTS = ['now', 'today', 'tomorrow', '+2'];
globalThis.TD_WHEN_DEFAULTS = {
  now:     { durationDays: 1, label: 'RIGHT NOW' },
  today:   { durationDays: 1, label: 'TODAY' },
  tomorrow:{ durationDays: 1, label: 'TOMORROW' },
  '+2':    { durationDays: 1, label: 'IN 2 DAYS' }
};
globalThis.ACTIVITY_DISPLAY_NAMES = {
  walk: 'walk', hike: 'hike', run: 'trail run', cycle: 'bike ride',
  custom: 'adventure'
};
globalThis.INTENSITY_ADJECTIVES = {
  low: 'easy', mod: 'moderate', high: 'challenging'
};
globalThis.tdDepartureTickerHandle = null;
globalThis.tdLastFlashState = null;
globalThis.tdLastChangedFields = [];
globalThis.tdFlashTimestamps = {};
globalThis.tdSuppressFlash = false;
globalThis.tdFlashingNodes = [];
globalThis.tdAutoTripName = '';
globalThis.tdAutoNameDisabled = false;
globalThis.TD_ENV_DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
globalThis.TD_ENV_MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
globalThis._tdEnvPreviewDay = null;
globalThis._tdEnvPreviewNow = false;
globalThis.RESET_CONFIRM_WINDOW_MS = 4000;