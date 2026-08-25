/**
 * TripDesignerView templates.
 * All HTML template strings extracted from TripDesignerView.mjs.
 */

// Canonical hero-chips row: the shared TripSummaryChips template (location ·
// activity · crew · start · duration — same order as the form sections
// Where → What → Who → When). CHIP_TEMPLATE is consumed at module-eval time,
// so TripSummaryChips.mjs must load BEFORE this view (index-shell include
// contract). The static fallback keeps the sandbox / a broken include order
// from crashing the designer (identical markup, so syncChips still works).
export const TD_HERO_CHIPS_MARKUP =
  (typeof window !== 'undefined' && window.TripSummaryChips && window.TripSummaryChips.CHIP_TEMPLATE)
    ? window.TripSummaryChips.CHIP_TEMPLATE
    : '<span class="trip-chip" data-chip="location" hidden><span class="trip-chip-ico" aria-hidden="true">📍</span><span class="trip-chip-txt"></span></span>' +
      '<span class="trip-chip" data-chip="activity" hidden><span class="trip-chip-ico" aria-hidden="true">🏔️</span><span class="trip-chip-txt"></span></span>' +
      '<span class="trip-chip" data-chip="crew" hidden><span class="trip-chip-ico" aria-hidden="true">👤</span><span class="trip-chip-txt"></span></span>' +
      '<span class="trip-chip" data-chip="start" hidden><span class="trip-chip-ico" aria-hidden="true">📅</span><span class="trip-chip-txt"></span></span>' +
      '<span class="trip-chip" data-chip="duration" hidden><span class="trip-chip-ico" aria-hidden="true">⏱</span><span class="trip-chip-txt"></span></span>';

// Canonical hero completion ring: the shared HeroRing component (SVG +
// dashoffset, .hr-* styles from _hero-ring.css). HeroRing.mjs must load
// BEFORE this view (index-shell include contract); the static fallback
// below keeps the sandbox / a broken include order from crashing the
// designer (identical structure, same #td-hero-ring* ids, so the legacy
// tdRefreshCompletion sync still works). idPrefix keeps the ids the tests
// and sync code rely on.
export const TD_HERO_RING_MARKUP =
  (typeof window !== 'undefined' && window.HeroRing && window.HeroRing.html)
    ? window.HeroRing.html({
        idPrefix: 'td-hero-ring', value: 0, total: 5, label: 'required',
        ariaLabel: 'Completion progress', title: '0 of 5 required fields complete'
      })
    : '<div class="hr-ring" id="td-hero-ring" role="img" aria-label="Completion progress" title="0 of 5 required fields complete" data-hr-ring="1">' +
        '<svg viewBox="0 0 100 100" class="hr-svg" aria-hidden="true">' +
          '<circle cx="50" cy="50" r="40" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="7" />' +
          '<circle cx="50" cy="50" r="40" fill="none" stroke="var(--hr-color, var(--accent, #06b6d4))" stroke-width="7" stroke-linecap="round" stroke-dasharray="251.32741228718345" stroke-dashoffset="251.32741228718345" class="hr-fill" id="td-hero-ring-fill" transform="rotate(-90 50 50)" />' +
        '</svg>' +
        '<div class="hr-num" id="td-hero-ring-num">0<span class="hr-total">/5</span></div>' +
        '<div class="hr-label">required</div>' +
      '</div>';

// Designer card header — title + quick-actions + status strip + presets.
// The status strip chips carry `data-field` so the mount() can flip
// `.complete`/`.incomplete` as the form fills. `td-progress` width is set
// from the completion count at mount + on every state change.
export const HEADER_TEMPLATE = `
<section class="designer-card" aria-labelledby="td-title">
  <div class="row1">
    <div class="peak hero-icon hero-icon--lg" aria-hidden="true"><img class="td-peak-img" src="assets/world robot.svg" alt="" draggable="false"></div>
    <div class="td-header-content">
      <h1 id="td-title" data-i18n="designer.header.title">YOUR NEXT ADVENTURE</h1>
      <div class="sub">
        <span data-i18n="designer.header.sub">Tell us where, when, and how — we will dial in the rest.</span>
      </div>
      <div class="trip-preview" id="trip-preview" aria-live="polite"></div>
      <div class="td-hero-chips" id="td-hero-chips" aria-label="Trip summary chips">
        ${TD_HERO_CHIPS_MARKUP}
      </div>
    </div>
    <!-- Day + Time badge (right of the trip preview/name) — pretty green→
         cyan pill fed by tdRefreshHeroStart from state.startDate (same
         surface the Active Trip hero reuses). Hidden until a start is set. -->
    <div class="td-hero-end">
      <div class="td-hero-start" id="td-hero-start" hidden>
        <span class="td-hero-start-ico" aria-hidden="true"><img class="td-hero-start-ico-img" src="assets/start trip.svg" alt="" draggable="false"></span>
        <span class="td-hero-start-day" id="td-hero-start-day">—</span>
        <span class="td-hero-start-sep" aria-hidden="true">·</span>
        <span class="td-hero-start-time" id="td-hero-start-time">—</span>
        <span class="td-hero-start-count" id="td-hero-start-count" hidden></span>
        <button type="button" class="td-when-fix-btn" id="td-hero-fix-past" style="display:none;" title="Set start to now">Fix</button>
      </div>
      <!-- The live now-clock was REMOVED (user request): the current date +
           time belongs to the shared shell footer pill (#footer-datetime),
           never duplicated in the designer hero. -->
      ${TD_HERO_RING_MARKUP}
    </div>
  </div>
</section>
`;

// Presets banner — collapsible header + horizontal-scroll chip strip below the hero card.
// The header shows "⚡ Quick Presets" + a toggle button (▾) that collapses/expands
// the chip row. State is persisted to localStorage.
export const PRESETS_BANNER_TEMPLATE = `
<section class="presets-banner" aria-label="Quick trip presets" id="td-presets-banner">
  <div class="presets-banner-h" id="td-presets-toggle" role="button" tabindex="0" aria-expanded="true" aria-label="Toggle quick presets">
    <span class="presets-banner-title">⚡ Quick Presets</span>
    <!-- Starting-point gate hint: an OVERLAY that floats above the
         banner (CSS positions it absolutely over the title) while the
         banner is the ACTIVE gate — fresh plan / after Reset. Bigger than
         a header pill, bounces, and auto-dismisses after a few seconds.
         aria-hidden: decorative; the banner header is the toggle. -->
    <span class="td-gate-hint" id="td-gate-hint" aria-hidden="true">👇 <span data-i18n="designer.presets.startHere">Start here</span></span>
    <span class="td-preset-picked" id="td-preset-picked" hidden></span>
    <span class="td-preset-notset" id="td-preset-notset" hidden>— Not set</span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-presets" role="group" aria-label="Quick trip presets" id="td-presets">
    <!-- dayhike, quickfix, weekend, backcountry, thruhike presets removed per user request -->
    <button type="button" class="td-preset ai-preset" data-preset="ai" aria-pressed="false" data-preset-info="Trip: Surprise Me\nActivity: smart pick\nDuration: 1-3d\nDistance: 10-30km\nCrew: solo\nPack: ~8kg">
      <span class="pi" aria-hidden="true">🪄</span>
      <span class="pn" data-i18n="designer.preset.surprise">Surprise Me</span>
      <span class="pd" data-i18n="designer.preset.surprise.d">Smart trip idea</span>
    </button>
    <button type="button" class="td-preset" data-preset="custom" aria-pressed="false" data-preset-info="Trip: Custom\nActivity: your choice\nDuration: your choice\nDistance: your choice\nCrew: your choice">
      <span class="pi" aria-hidden="true">✨</span>
      <span class="pn" data-i18n="designer.preset.custom">Custom</span>
      <span class="pd" data-i18n="designer.preset.custom.d">Build from scratch</span>
    </button>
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
      <span class="td-next-step-arrow" aria-hidden="true">▾</span>
    </div>
  </section>
  `;

// Section 1 — Where (origin + destination pills).
// Hidden inputs mirror pill values so tdSetField's querySelector path works.
export const WHERE_TEMPLATE = `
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
    <!-- Route bar: loads a saved route (fills the pills chain below) or,
         once applied, becomes an informational chip with only a ✕ clear.
         Sits ABOVE the pills so it reads top-down: route → its chain.
         While a route is loaded the chain is hidden — the chip carries
         the details (start → end point · stops · km). -->
    <div class="td-route-bar" id="td-route-bar">
      <button type="button" class="td-route-trigger" id="td-route-open" aria-haspopup="true" aria-expanded="false">
        <span class="td-route-ico" aria-hidden="true">🗺️</span>
        <span data-i18n="designer.where.loadRoute">Load a route…</span>
        <span class="td-route-hint" data-i18n="designer.where.loadRouteHint">fills start · stops · end</span>
        <span class="td-pill-chevron" aria-hidden="true">▸</span>
      </button>
      <div class="td-route-applied" id="td-route-applied" hidden>
        <!-- Tapping the chip re-opens the saved-routes drawer so the user
             can SWAP routes; the ✕ sibling clears the route. The info row
             is a real <button> (native keyboard + focus); the clear is a
             separate sibling control (no nested-interactive violation). -->
        <div class="td-route-applied-row">
          <button type="button" class="td-route-applied-btn" id="td-route-applied-btn" data-i18n-aria-label="designer.where.routeSwap" aria-label="Change route">
            <span class="td-route-ico" aria-hidden="true">🗺️</span>
            <span class="td-route-name" id="td-route-name"></span>
            <span class="td-route-meta" id="td-route-meta"></span>
            <span class="td-route-check">✓ Route</span>
          </button>
          <button type="button" class="td-route-clear" id="td-route-clear" data-i18n-aria-label="designer.where.routeClear" aria-label="Clear route">✕</button>
        </div>
        <div class="td-route-applied-detail">
          <!-- Non-repeating stats under the chip: activity · stops · ascent.
               The start → end path is NOT shown here (it duplicates the
               route name when the name is auto-generated from waypoints;
               the map card's saved-route mode carries the path). Stats
               are hidden when zero so the row stays compact. Separators
               come from .td-route-stat + .td-route-stat::before, so a
               hidden stat never leaves a dangling dot. -->
          <span class="td-route-stat" id="td-route-detail-act"></span>
          <span class="td-route-stat" id="td-route-detail-stops"></span>
          <span class="td-route-stat" id="td-route-detail-ascent"></span>
        </div>
      </div>
    </div>

    <!-- Pills chain — hidden while a route is loaded (the chip carries it) -->
    <div class="td-route-chain" id="td-route-chain">

    <div class="td-route-pills-row">
      <div class="td-location-pill" id="td-pill-origin" data-field="origin" tabindex="0" role="button" aria-label="Set origin location">
        <span class="td-pill-ico" aria-hidden="true">📍</span>
        <span class="td-pill-text" id="td-pill-origin-text" data-i18n="designer.where.origin.empty">Set start point</span>
        <!-- Pencil edit affordance (mockup pattern): hidden until the
             pill holds a valid starting point. Mouse/touch-only visual
             hint — aria-hidden + tabindex=-1 so it never appears as a
             nested interactive control (the pill itself is the keyboard
             + screen-reader control for the same action, Enter/Space). -->
        <button type="button" class="td-pill-edit" id="td-pill-origin-edit" aria-hidden="true" tabindex="-1" aria-label="Edit start point">✏️</button>
        <!-- Chevron affordance: signals the pill opens the location picker
             (aria-hidden — decorative, the pill is the real control). -->
        <span class="td-pill-chevron" aria-hidden="true">▸</span>
      </div>
      <div class="td-route-arrow" aria-hidden="true">➔</div>
      <div class="td-location-pill" id="td-pill-dest" data-field="destination" tabindex="0" role="button" aria-label="Set end point">
        <span class="td-pill-ico" aria-hidden="true">🏁</span>
        <span class="td-pill-text" id="td-pill-dest-text" data-i18n="designer.where.dest.empty">Add end point</span>
        <!-- Destination pill pencil edit affordance (mirrors the origin
             pill): hidden until the pill holds a value, then
             right-aligned; tapping it re-opens the destination location
             picker. aria-hidden + tabindex=-1 — mouse/touch-only, no
             nested interactive control (the pill itself is the keyboard
             + screen-reader control for the same action, Enter/Space). -->
        <button type="button" class="td-pill-edit" id="td-pill-dest-edit" aria-hidden="true" tabindex="-1" aria-label="Edit end point">✏️</button>
        <!-- Destination clear affordance (user request): lets the user
             remove the end point once set. Mirrors the extra-stop
             .td-pill-remove pattern — hidden until the pill is filled,
             then a right-aligned ✕ that clears the destination. Same
             aria-hidden + tabindex=-1 convention as the pencil (the
             pill itself stays the keyboard control). -->
        <button type="button" class="td-pill-clear" id="td-pill-dest-clear" aria-hidden="true" tabindex="-1" aria-label="Clear end point" title="Clear end point">✕</button>
        <!-- Chevron affordance: signals the pill opens the location picker
             (aria-hidden — decorative, the pill is the real control). -->
        <span class="td-pill-chevron" aria-hidden="true">▸</span>
      </div>
    </div>
    <!-- Extra stops + the Add stop trigger. The trigger opens the
         Set-stop location picker; the stop pill only materializes once a
         valid location is confirmed (tdSetField creates it on apply).
         The container holds the dynamically-added stop pills; the button
         sits below the route row so the section reads as a route
         builder, not a two-field form. -->
    <div class="td-extra-dests" id="td-extra-dests"></div>
    <button type="button" class="td-add-stop-btn" id="td-add-stop" data-i18n-aria-label="designer.where.addStop">
      <span class="td-add-stop-ico" aria-hidden="true">＋</span>
      <span data-i18n="designer.where.addStop">Add stop</span>
    </button>

    </div><!-- /td-route-chain -->
    <div class="td-stops-hint" data-i18n="designer.where.stopsHint">Stops go between start and end point.</div>

    <!-- Hidden inputs for backward JS compat with tdSetField etc. -->
    <input type="hidden" id="td-origin" data-field="origin">
    <input type="hidden" id="td-dest" data-field="destination">
  </div>
</section>
`;

// Section 2 — What (activity, intensity derived).
export const WHAT_TEMPLATE = `
<section class="td-form-section collapsed" role="region" aria-labelledby="td-what-title" id="td-sec-what">
  <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
    <span class="num">2</span>
    <span class="title" id="td-what-title" data-i18n="designer.what.title">What</span>
      <span class="sec-sub-label" data-i18n="designer.what.activityLabel">— Activity & Intensity</span>
      <span class="td-sec-peek" data-peek="what"></span>
      <span class="badge" data-badge="what">✓ Set</span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-section-body">
    <div class="td-activity-scroll" role="radiogroup" aria-label="Activity and intensity" id="td-activity-grid">
      <button type="button" class="td-activity-opt td-activity-opt-custom" role="radio" aria-checked="false" data-activity="custom" data-intensity="">
        <div class="ai" aria-hidden="true">✏️</div>
        <div class="an" id="td-custom-activity-label" data-i18n="designer.what.activity.custom">Custom</div>
        <div class="al td-custom-al" id="td-custom-activity-al" hidden></div>
      </button>
      <span class="td-activity-sep" aria-hidden="true"></span>
      <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="walk" data-intensity="low">
        <div class="ai" aria-hidden="true">🚶</div><div class="an" data-i18n="designer.what.activity.walk">Walk</div><div class="al low" data-i18n="designer.what.intensity.low">Low</div>
      </button>
      <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="hike" data-intensity="mod">
        <div class="ai" aria-hidden="true">🏔️</div><div class="an" data-i18n="designer.what.activity.hike">Hike</div><div class="al mod" data-i18n="designer.what.intensity.mod">Mod</div>
      </button>
      <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="run" data-intensity="high">
        <div class="ai" aria-hidden="true">🏃</div><div class="an" data-i18n="designer.what.activity.run">Run</div><div class="al high" data-i18n="designer.what.intensity.high">High</div>
      </button>
      <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="cycle" data-intensity="high">
        <div class="ai" aria-hidden="true">🚴</div><div class="an" data-i18n="designer.what.activity.cycle">Cycle</div><div class="al high" data-i18n="designer.what.intensity.high">High</div>
      </button>
    </div>
  </div>
</section>
`;

// Section 3 — Who (Adventure Crew list of avatars).
export const WHO_TEMPLATE = `
<section class="td-form-section collapsed" role="region" aria-labelledby="td-who-title" id="td-sec-who">
  <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
    <span class="num">3</span>
    <span class="title" id="td-who-title" data-i18n="designer.who.title">Who</span>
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

// Section 4 — When (start segments + duration presets + detail panel).
export const WHEN_TEMPLATE = `
<section class="td-form-section" role="region" aria-labelledby="td-when-title" id="td-sec-when">
  <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
    <span class="num">4</span>
    <span class="title" id="td-when-title" data-i18n="designer.when.title">When</span>
    <span class="sec-sub-label">— Date & Duration</span>
    <span class="td-sec-peek" data-peek="when"></span>
    <span class="badge" data-badge="when">✓ Set</span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-section-body">
    <div class="td-when-group">
      <div class="td-when-group-label">Trip Start</div>
      <div class="td-when-segments" role="group" aria-label="Quick start">
        <button type="button" class="td-when-chip td-when-chip-rec" data-start-segment="recommended" aria-pressed="false" aria-describedby="td-when-rec-tip" data-i18n="designer.when.rec.start">🪄</button>
        <button type="button" class="td-when-chip" data-start-segment="now" aria-pressed="false">⚡ SOON</button>
        <button type="button" class="td-when-chip" data-start-segment="today" aria-pressed="false">☀️ TODAY</button>
        <button type="button" class="td-when-chip" data-start-segment="tomorrow" aria-pressed="false">🌅 TOMORROW</button>
        <button type="button" class="td-when-chip" data-start-segment="+2" aria-pressed="false">📅 +2d</button>
      </div>
    </div>
    <div class="td-when-group">
      <div class="td-when-group-label">Trip Duration</div>
      <div class="td-when-segments" role="group" aria-label="Quick duration">
        <button type="button" class="td-when-chip td-when-chip-rec" data-duration-days="recommended" aria-pressed="false" aria-describedby="td-when-rec-tip" data-i18n="designer.when.rec.duration">🪄</button>
        <button type="button" class="td-when-chip" data-duration-days="0.1" aria-pressed="false">⚡ Quick (2-3h)</button>
        <button type="button" class="td-when-chip" data-duration-days="1" aria-pressed="false">🥾 Day Trip</button>
        <button type="button" class="td-when-chip" data-duration-days="2" aria-pressed="false">⛺ 2-Day</button>
        <button type="button" class="td-when-chip" data-duration-days="3" aria-pressed="false">🏔️ 3-Day</button>
      </div>
    </div>
    <!-- Start/End range pill — the canonical TripRangePicker (7-day
         dual-handle timeline, mockup section 7) replaces the two ⚙️
         CUSTOM chips: one control sets BOTH start AND duration. -->
    <div class="td-when-range-row">
      <button type="button" class="td-when-chip td-when-range-pill" id="td-range-pill" aria-haspopup="dialog" aria-expanded="false">
        <span class="td-when-range-ico" data-i18n="designer.when.custom">CUSTOM</span>
        <span class="td-when-range-val" id="td-range-val">Start & End</span>
        <span class="td-pill-chevron" aria-hidden="true">▾</span>
      </button>
    </div>
    <div class="td-inline-picker" id="td-inline-range-picker" role="dialog" aria-label="Start & End" hidden>
      <div id="td-inline-range-host"></div>
    </div>
    <!-- Recommended-start/duration tooltip: explains the safest-departure
         reasoning (sunrise/sunset + weather) for the 🛡️ chips. Positioned
         via JS near the hovered/focused chip (position: fixed). -->
    <div class="td-when-rec-tip" id="td-when-rec-tip" role="tooltip" hidden></div>
  </div>
</section>
`;

// Section 5 — Details (optional: trip name + distance + notes).
// Collapsed by default. Name + distance sit in a compact 2-col grid;
// notes span the full width below. IDs are stable (td-trip-name /
// td-distance-* / td-notes) so tdWireDetails + preset fill paths work.
export const DETAILS_TEMPLATE = `
<section class="td-form-section collapsed" role="region" aria-labelledby="td-details-title" id="td-sec-details">
  <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
    <span class="num">5</span>
    <span class="title" id="td-details-title" data-i18n="designer.details.title">Details</span>
    <span class="sec-sub-label">— Optional</span>
    <span class="td-sec-peek" data-peek="details"></span>
    <span class="badge" data-badge="details">✓ Set</span>
    <span class="td-sec-chevron" aria-hidden="true">▾</span>
  </div>
  <div class="td-section-body">
    <div class="td-details-grid">
      <div class="td-details-group">
        <label class="td-field-label" for="td-trip-name" data-i18n="designer.details.name">Trip Name</label>
        <div class="td-input-wrap">
          <span class="td-input-icon" aria-hidden="true">📛</span>
          <input type="text" id="td-trip-name" class="td-form-input" placeholder="e.g. Summer Sierra Trek" autocomplete="off" maxlength="60" />
        </div>
      </div>
      <div class="td-details-group">
        <label class="td-field-label" data-i18n="designer.details.distance">Distance</label>
        <!-- Compact pill → popover with the canonical TripDistancePicker
             (mockup pattern, same as the 📐 Start & End range pill). -->
        <button type="button" class="td-detail-pill" id="td-distance-pill"
                aria-haspopup="dialog" aria-expanded="false">
          <span class="td-detail-pill-ico" aria-hidden="true">📏</span>
          <span class="td-detail-pill-val" id="td-distance-pill-val">No distance set</span>
          <span class="td-pill-chevron" aria-hidden="true">▾</span>
        </button>
        <div class="td-inline-picker" id="td-inline-distance-picker" role="dialog" aria-label="Distance" hidden>
          <div id="td-inline-distance-host"></div>
        </div>
      </div>
    </div>
    <div class="td-details-group">
      <label class="td-field-label" for="td-notes" data-i18n="designer.details.additionalDescription">Additional description</label>
      <div class="td-input-wrap td-notes-wrap">
        <span class="td-input-icon" aria-hidden="true">📝</span>
        <textarea id="td-notes" class="td-form-input td-notes-field" rows="3" maxlength="500" data-i18n-placeholder="designer.details.notesPh" placeholder="e.g. Resupply at White Pass, microspikes for the pass, start before 6am"></textarea>
      </div>
    </div>
  </div>
</section>
`;

// ─── P3.2 Inspector templates ────────────────────────────────────────────
// The inspector mounts into #shell-inspector via globalRightInspector.
// Each card is a static HTML string that gets injected at mount time
// and then selectively updated by tdRefreshInspector via data-bind
// selectors — no full re-render on each keystroke.

export const MAP_PREVIEW_TEMPLATE = `  <div class="td-insp-card" id="td-insp-map-card">
    <div class="td-insp-head">
      <div class="h">
        <span class="emoji" aria-hidden="true">🌍</span>
        <span class="title" data-i18n="designer.insp.map.title">Map Preview</span>
    </div>
    <span class="ic" data-bind="insp-map-pill">📍 Pending</span>
  </div>
  <div class="td-insp-map" role="img" aria-label="Map preview showing trip origin">
    <div class="map-pin" data-bind="insp-map-pin" style="display: none;">📍</div>
    <div class="map-overlay">
      <span class="mo-l" data-bind="insp-map-coords">—</span>
      <span data-bind="insp-map-zoom">No origin set</span>
    </div>
  </div>
</div>
`;

export const SUMMARY_TEMPLATE = `
<div class="td-summary-card td-insp-card">
  <div class="td-insp-head">
    <div class="h">
      <span class="emoji" aria-hidden="true">📋</span>
      <span class="title" data-i18n="designer.insp.summary.title">Trip Summary</span>
    </div>
    <span class="ic accent" data-bind="insp-summary-counter">0/5 required</span>
  </div>
  <div class="td-insp-summary" id="td-insp-summary">
    <div class="td-insp-summary-row incomplete" data-field="origin" tabindex="0" role="button" aria-label="Edit origin">
      <span class="sr-l"><span class="sr-ico">📍</span><span class="sr-name" data-i18n="designer.insp.summary.origin">Start point</span></span>
      <span class="sr-status" data-bind="insp-sum-origin">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="destination" tabindex="0" role="button" aria-label="Edit destination">
      <span class="sr-l"><span class="sr-ico">🏁</span><span class="sr-name" data-i18n="designer.insp.summary.dest">End point</span></span>
      <span class="sr-status" data-bind="insp-sum-dest">Optional</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="activity" tabindex="0" role="button" aria-label="Edit activity">
      <span class="sr-l"><span class="sr-ico">🏔️</span><span class="sr-name" data-i18n="designer.insp.summary.activity">Activity</span></span>
      <span class="sr-status" data-bind="insp-sum-activity">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="crew" tabindex="0" role="button" aria-label="Edit crew">
      <span class="sr-l"><span class="sr-ico">👤</span><span class="sr-name" data-i18n="designer.insp.summary.crew">Crew</span></span>
      <span class="sr-status" data-bind="insp-sum-crew">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="start" tabindex="0" role="button" aria-label="Edit start">
      <span class="sr-l"><span class="sr-ico">📅</span><span class="sr-name" data-i18n="designer.insp.summary.start">Start</span></span>
      <span class="sr-status" data-bind="insp-sum-start">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <div class="td-insp-summary-row incomplete" data-field="duration" tabindex="0" role="button" aria-label="Edit duration">
      <span class="sr-l"><span class="sr-ico">⏱</span><span class="sr-name" data-i18n="designer.insp.summary.duration">Duration</span></span>
      <span class="sr-status" data-bind="insp-sum-duration">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
    <!-- Details (optional) rows come last — the summary reads top-to-
         bottom like the roadmap sections: Where → What → Who → When →
         Details (user request). -->
    <div class="td-insp-summary-row incomplete" data-field="distance" tabindex="0" role="button" aria-label="Edit distance">
      <span class="sr-l"><span class="sr-ico">📏</span><span class="sr-name" data-i18n="designer.insp.summary.distance">Distance</span></span>
      <span class="sr-status" data-bind="insp-sum-distance">Pending</span>
      <span class="sr-edit-hint" aria-hidden="true">✎</span>
    </div>
  </div>
</div>
`;

// Inspector root template — 2 cards in a scrollable column.
// Scoped name (TD_*) avoids `var TD_INSPECTOR_TEMPLATE` collision with the
// same-named `var DASH_INSPECTOR_TEMPLATE` declared in DashboardView.mjs.
// Vite's minifier rewrites both `var`s to `const` in public/index.html,
// which produces `SyntaxError: redeclaration of const TD_INSPECTOR_TEMPLATE / DASH_INSPECTOR_TEMPLATE`
// at console-load time. Scoping the name prevents the collision.
export const TD_INSPECTOR_TEMPLATE =
  '<div class="td-inspector">' +
    SUMMARY_TEMPLATE +
    MAP_PREVIEW_TEMPLATE +
  '</div>';

// P3.x placeholder — canvas-side Trip Map Preview card. Reuses the
// already-styled .td-insp-card / .td-insp-map / .map-overlay selectors so
// the user sees a visible Map Preview regardless of inspector-slot wiring
// (`#shell-inspector` is width:0 by default, expands to 420px only when
// InspectorSlot.open() fires). Lives between the header card and the
// first form section so it acts as a top-of-form anchor visible while
// the user taps through Where/What/When/Conditions. Uses data-i18n keys
// `designer.canvas.map.title` + `designer.canvas.map.hint` from
// TripDesignerView.html so it can stay localized via the same walker.
export const MAP_PREVIEW_CANVAS_PLACEHOLDER =
  (typeof window !== 'undefined' && window.TripMapPreviewCard && window.TripMapPreviewCard.TEMPLATE)
    ? window.TripMapPreviewCard.TEMPLATE
    : '';

// Environment preview card — sunlight, temperature, and conditions at a glance.
// Mounts in .td-canvas-side between the Trip Summary and Map Preview cards.
// Uses tdComputeSunTimes for a deterministic sunrise/sunset approximation
// based on the trip's start date. Temperature/weather sections show "—"
// until forecast data is available (future PR: wire real weather API).
export const ENVIRONMENT_PREVIEW_TEMPLATE = `
<div class="td-insp-card td-canvas-env-card" id="td-canvas-env">
  <div class="td-insp-head td-env-head-toggle" id="td-env-head-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-env-content">
    <div class="h">
      <span class="emoji" aria-hidden="true">☀️</span>
      <span class="title" data-i18n="designer.env.title">Conditions</span>
    </div>
    <span class="td-env-head-right">
      <!-- Demo-data badge (canonical widget pattern): shown when the
           weather plugin is disabled or its API key is missing, so the
           card never claims live data. Same gold .plugin-demo-badge +
           deep-link-to-API-key-config behavior as the dashboard widgets
           (user request). Filled by tdEnvRenderDemoBadge; wired by
           tdWireEnvRefresh. -->
      <span class="td-env-demo-badge" id="td-env-demo-badge" hidden></span>
      <span class="ic td-env-stale-badge" id="td-env-stale-badge" data-i18n="designer.env.stale.badge" hidden>Stale</span>
      <button type="button" class="ic ic-muted td-env-forecast-btn" id="td-env-forecast-btn" aria-label="Open full forecast" title="Forecast">🌤️</button>
      <button type="button" class="ic ic-muted td-env-date-btn" id="td-env-date-label" data-bind="env-date-label" aria-label="Select preview day" title="Select preview day">—</button>
      <span class="td-sec-chevron" aria-hidden="true">▾</span>
    </span>
  </div>
  <div class="td-env-content" role="region" aria-label="Conditions details" id="td-env-content">

    <!-- Freshness + location card (v2, one component): a compact two-row
         panel — status line (dot + freshness text + refresh) on top, and a
         forecast-location row (label + dropdown) beneath it. The whole card
         is tinted by the freshness state class (green cached / amber stale /
         neutral none). Both legacy IDs are preserved on the same element
         for the render + wire seams. -->
    <div class="td-env-loc-row" id="td-env-loc-row" hidden>
      <div class="td-env-status-row">
        <span class="td-env-fresh-dot" aria-hidden="true"></span>
        <span class="td-env-fresh-text" data-bind="env-fresh-text">—</span>
        <button type="button" class="td-env-refresh" id="td-env-refresh-btn" aria-label="Refresh forecast" title="Refresh forecast">↻</button>
      </div>
      <div class="td-env-loc-row-inner">
        <span class="td-env-loc-lbl">
          <span aria-hidden="true">📍</span>
          <span data-i18n="designer.env.loc.lbl">Forecast for</span>
        </span>
        <select class="td-env-loc-select" id="td-env-loc-select" aria-label="Forecast location">
          <option value="home">🏠 Home</option>
          <option value="destination">🏔️ Destination</option>
        </select>
      </div>
    </div>

    <!-- Day selector strip (v2) -->
    <div class="td-env-day-strip" id="td-env-day-strip" hidden>
      <button type="button" class="td-env-day-chip" data-date="" aria-label="Select day"><span class="td-env-day-name">—</span><span class="td-env-day-num">—</span></button>
    </div>

    <!-- Sun path (user request: combine sunrise / sunset / daylight left
         into one visual row — the arc shows the daylight window, the
         marker shows where the start lands in it). -->
    <div class="td-env-sun-card" id="td-env-sun-card">
      <div class="td-env-sun-head">
        <span class="td-env-sun-lbl">
          <span class="td-env-icon" data-bind="env-daylight-icon" aria-hidden="true">☀️</span>
          <span data-bind="env-daylight-label" data-i18n="designer.env.daylight">Daylight left</span>
        </span>
        <span class="td-env-sun-val-col">
          <span class="td-env-val" data-bind="env-daylight">—</span>
          <span class="td-env-sub" data-bind="env-daylight-sub" hidden>—</span>
        </span>
      </div>
      <div class="td-env-sun-path" id="td-env-sun-path">
        <span class="td-env-sun-arc" aria-hidden="true"></span>
        <span class="td-env-sun-marker" id="td-env-sun-marker" aria-hidden="true">☀️</span>
      </div>
      <div class="td-env-sun-times">
        <span class="td-env-sun-time"><span aria-hidden="true">🌅</span><span data-i18n="designer.env.sunrise">Sunrise</span> <span class="td-env-sun-time-val" data-bind="env-sunrise">—</span></span>
        <span class="td-env-sun-time"><span aria-hidden="true">🌇</span><span data-i18n="designer.env.sunset">Sunset</span> <span class="td-env-sun-time-val" data-bind="env-sunset">—</span></span>
      </div>
    </div>

    <div class="td-env-sep" role="separator" aria-hidden="true"></div>

    <!-- Recommended start / return pills (user request): the depart +
         arrive values mirror the 🛡️ Recommended WHEN chips. -->
    <div class="td-env-actions" id="td-env-actions" hidden>
      <button type="button" class="td-env-pill td-env-pill-depart" id="td-env-pill-depart" aria-label="Apply recommended start time">
        <span class="td-env-pill-ico" aria-hidden="true">🕗</span>
        <span class="td-env-pill-copy">
          <span class="td-env-pill-label" data-i18n="designer.env.recDepartLabel">Recommended start</span>
          <span class="td-env-pill-val" data-bind="env-best-depart">—</span>
        </span>
      </button>
      <button type="button" class="td-env-pill td-env-pill-arrive" id="td-env-pill-arrive" aria-label="Apply recommended return time">
        <span class="td-env-pill-ico" aria-hidden="true">🕕</span>
        <span class="td-env-pill-copy">
          <span class="td-env-pill-label" data-i18n="designer.env.recArriveLabel">Recommended return</span>
          <span class="td-env-pill-val" data-bind="env-best-arrive">—</span>
        </span>
      </button>
    </div>

    <!-- Weather detail rows (user request): current temp + min/max over
         the trip range, max wind over the range, and rain over the range. -->
    <div class="td-env-grid td-env-weather-grid" id="td-env-weather-grid" hidden>
      <!-- Condition banner (user request: show the data the weather
           service actually provides, color-graded) -->
      <div class="td-env-wx-banner" id="td-env-wx-banner">
        <span class="td-env-wx-cond" data-bind="env-cond-ico" aria-hidden="true">🌡️</span>
        <span class="td-env-wx-main">
          <span class="td-env-wx-temp" data-bind="env-temp-now">—</span>
          <span class="td-env-wx-feel" data-bind="env-feel"></span>
        </span>
        <span class="td-env-wx-cond-txt" data-bind="env-cond"></span>
      </div>
      <!-- Color-graded stat tiles -->
      <div class="td-env-wx-tiles">
        <div class="td-env-wx-tile">
          <span class="td-env-wx-tile-ico" aria-hidden="true">🌗</span>
          <span class="td-env-wx-tile-body">
            <span class="td-env-wx-tile-lbl" data-i18n="designer.env.temp">Min / Max</span>
            <span class="td-env-wx-tile-val td-env-temp-grad" data-bind="env-temp">—</span>
          </span>
        </div>
        <div class="td-env-wx-tile">
          <span class="td-env-wx-tile-ico" aria-hidden="true">🌬️</span>
          <span class="td-env-wx-tile-body">
            <span class="td-env-wx-tile-lbl" data-i18n="designer.env.wind">Wind</span>
            <span class="td-env-wx-tile-val td-env-wind-grad" data-bind="env-wind">—</span>
          </span>
        </div>
        <div class="td-env-wx-tile">
          <span class="td-env-wx-tile-ico" aria-hidden="true">💧</span>
          <span class="td-env-wx-tile-body">
            <span class="td-env-wx-tile-lbl" data-i18n="designer.env.humidity">Humidity</span>
            <span class="td-env-wx-tile-val" data-bind="env-humidity">—</span>
          </span>
        </div>
        <div class="td-env-wx-tile">
          <span class="td-env-wx-tile-ico" aria-hidden="true">🌧️</span>
          <span class="td-env-wx-tile-body">
            <span class="td-env-wx-tile-lbl" data-i18n="designer.env.rain">Rain</span>
            <span class="td-env-wx-tile-val" data-bind="env-rain">—</span>
          </span>
        </div>
        <div class="td-env-wx-tile">
          <span class="td-env-wx-tile-ico" aria-hidden="true">☀️</span>
          <span class="td-env-wx-tile-body">
            <span class="td-env-wx-tile-lbl" data-i18n="designer.env.uvi">UV index</span>
            <span class="td-env-wx-tile-val" data-bind="env-uvi">—</span>
          </span>
        </div>
        <div class="td-env-wx-tile">
          <span class="td-env-wx-tile-ico" aria-hidden="true">☁️</span>
          <span class="td-env-wx-tile-body">
            <span class="td-env-wx-tile-lbl" data-i18n="designer.env.clouds">Clouds</span>
            <span class="td-env-wx-tile-val" data-bind="env-clouds">—</span>
          </span>
        </div>
      </div>
    </div>

    <!-- Quick Risks (v2) -->
    <!-- Quick Risks (v2) — card component with canonical chevron +
         .collapsed toggle (same pattern as the form sections / env card). -->
    <div class="td-insp-card td-risk-card" id="td-env-risks" hidden>
      <div class="td-risk-card-h" id="td-env-risks-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-env-risks-body">
        <span class="td-risk-card-title"><span class="br-chip" aria-hidden="true">🚩</span> <span data-i18n="designer.env.risks.title">Quick Risks</span></span>
        <span class="td-sec-chevron" aria-hidden="true">▾</span>
      </div>
      <div class="td-risk-card-body" id="td-env-risks-body">
        <div class="br-risks-list" id="td-env-risks-list"></div>
      </div>
    </div>

  </div>
  <!-- Empty-state guidance: shown only while NO start date is set (every
       value reads "—"). Explains what appears and when, so the dashes read
       as "waiting for input" rather than a broken card. tdRefreshEnvironmentPreview
       toggles it — sunrise/sunset/daylight appear as soon as a start date
       exists; temps & wind follow once the location's weather loads. -->
  <div class="td-env-empty" id="td-env-empty" role="status" hidden>
    <span class="td-env-empty-ico" aria-hidden="true">🌅</span>
    <div class="td-env-empty-copy">
      <span class="td-env-empty-title" data-i18n="designer.env.empty.title" data-bind="env-empty-title">Waiting for a start date</span>
      <span class="td-env-empty-desc" data-i18n="designer.env.empty.desc" data-bind="env-empty-desc">Set your start date to preview sunrise, sunset & daylight — temps & wind follow once your location's weather loads.</span>
    </div>
  </div>
</div>
`;

// ─── Location picker panel ───────────────────────────────────────────────
export const LOCATION_PICKER_TEMPLATE = `
<aside class="td-picker-panel td-location-picker-redesigned" id="td-picker-panel" aria-label="Pick a location" hidden>
  <!-- The canonical SetLocationPicker surface (window.globalGetSetLocationPickerHtml
       / globalInitSetLocationPicker) is rendered here by tdOpenLocationPicker each
       time the drawer opens — it owns the header, smart input + validation, recent &
       suggested chips, map preview, and the apply action (see src/components/
       SetLocationPicker.mjs). The old hand-rolled search card, favourites/discover
       sections, back-button header, and Cancel/Apply footer are gone. -->
</aside>
`;

// ─── Custom activity pack panel (right-side drawer) ───────────────────────
export const CUSTOM_PACK_PANEL_TEMPLATE = `
<aside id="td-custom-pack-panel" class="td-picker-panel td-custom-pack-panel" aria-label="Custom Activity Pack" hidden>
  <header class="td-picker-head">
    <div class="td-custom-head-title">
      <span class="emoji">✏️</span>
      <span class="title">Custom Activity Pack</span>
    </div>
  </header>
  <div class="td-picker-body td-custom-pack-body">
    <div class="td-custom-pack-card">
      <div class="td-custom-field-group">
        <label class="td-field-label" for="td-custom-name-input" data-i18n="designer.what.customName">Activity Name</label>
        <div class="td-custom-input-wrapper">
          <span class="td-custom-input-icon" aria-hidden="true">🎯</span>
          <input type="text" class="td-form-input td-custom-name-input" id="td-custom-name-input" placeholder="e.g. Kayaking, Trail Running, Skiing" autocomplete="off" />
        </div>
      </div>
      <div class="td-custom-field-group">
        <label class="td-field-label" data-i18n="designer.what.customIntensity">Target Intensity</label>
        <div class="td-intensity-panel" id="td-custom-intensity-panel" role="radiogroup" aria-label="Custom activity intensity">
          <button type="button" class="td-int-opt" data-intensity="low" role="radio" aria-checked="false">
            <span class="td-int-icon" aria-hidden="true">🐢</span>
            <span class="td-int-label">Low</span>
          </button>
          <button type="button" class="td-int-opt td-active" data-intensity="mod" role="radio" aria-checked="true">
            <span class="td-int-icon" aria-hidden="true">🚶</span>
            <span class="td-int-label">Moderate</span>
          </button>
          <button type="button" class="td-int-opt" data-intensity="high" role="radio" aria-checked="false">
            <span class="td-int-icon" aria-hidden="true">🏃</span>
            <span class="td-int-label">High</span>
          </button>
        </div>
      </div>
      <div class="td-custom-hint-box">
        <span class="hint-ico">💡</span>
        <span>Define your custom activity parameters. This will dynamically recalculate carry weight and briefing telemetry.</span>
      </div>
    </div>
  </div>
  <footer class="td-custom-pack-actions">
    <button type="button" class="td-qa-btn td-custom-cancel-btn" id="td-custom-pack-cancel">Cancel</button>
    <button type="button" class="td-qa-btn td-qa-primary td-custom-save-btn" id="td-custom-pack-save">✨ Save Activity</button>
  </footer>
</aside>
`;

// Route picker stage — the LIGHT saved-routes surface, mounted as a RIGHT
// panel drawer (same shell as the Set Location / Custom Pack drawers), not
// in the .td-canvas-side column (user request: "mount it on a right panel,
// not on the sidebar"). It reads routes via window.SavedRoutesPanel.getRoutes()
// (single source of truth — no second parser), renders a searchable list
// with the same sparkline + activity badges as the panel, and offers:
//   · per-row ✎ → open the route in the full MapPanel (drill-in, edit)
//   · footer 'Use this route in this trip' → tdApplyRoute fills the WHERE
//     chain (origin = first waypoint, stops = middle, end point = last)
//   · '➕ Create a new route' → MapPanel newRoute drill-in; saving there
//     persists via SavedRoutesPanel.saveRoute and re-appears here (fresh
//     read on every open). Select + footer pattern per the mockup audit.
// The .td-route-picker-card class is kept for the [hidden] display guard
// (it must beat .td-picker-panel's display:flex).
export const ROUTE_PICKER_CANVAS_TEMPLATE = `
<aside class="td-picker-panel td-route-picker-panel td-route-picker-card" id="td-route-picker" role="dialog" aria-label="Saved routes" hidden>
  <header class="td-picker-head">
    <span class="td-picker-title"><span aria-hidden="true">🗺️</span> <span data-i18n="designer.routePicker.title">Saved routes</span></span>
    <button type="button" class="td-route-picker-back" id="td-route-picker-back" aria-label="Close saved routes" data-i18n-aria-label="designer.routePicker.backAria">✕</button>
  </header>
  <div class="td-picker-body td-route-picker-body">
    <div class="td-route-search-wrap">
      <span class="td-route-search-ico" aria-hidden="true">🔍</span>
      <input type="text" class="td-route-search" id="td-route-search" placeholder="Search routes…" data-i18n-placeholder="designer.routePicker.searchPh" autocomplete="off" />
    </div>
    <div class="td-route-list" id="td-route-list" role="listbox" aria-label="Saved routes"></div>
    <div class="td-route-picker-empty" id="td-route-picker-empty" hidden>
      <span class="td-route-empty-ico" aria-hidden="true">📭</span>
      <span class="td-route-empty-title" data-i18n="designer.routePicker.emptyTitle">No saved routes yet</span>
      <span class="td-route-empty-desc" data-i18n="designer.routePicker.emptyDesc">Draw a route on the map and it will show up here.</span>
    </div>
    <div class="td-route-picker-footer">
      <button type="button" class="td-route-create" id="td-route-create" data-i18n="designer.routePicker.create">➕ Create a new route</button>
      <button type="button" class="td-route-use" id="td-route-use" disabled data-i18n="designer.routePicker.use">Use this route in this trip</button>
    </div>
  </div>
</aside>
`;

export const TRIPDESIGNER_TEMPLATE =
      '<div class="tripdesigner-view" id="tripdesigner-view">' +
        '<div class="canvas-head"><button type="button" id="td-btn-back" class="td-qa-btn td-qa-btn-back" aria-label="Back to Dashboard" data-i18n="designer.action.back">← Dashboard</button>'
        + '<h2 class="canvas-title" data-i18n="designer.canvas.title">Trip Designer</h2>'
        + '<div class="canvas-tools" id="td-canvas-tools">'
        + '</div></div>' +
        HEADER_TEMPLATE +
        '<div class="td-canvas-grid">' +
          PRESETS_BANNER_TEMPLATE +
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
            '<span class="td-sticky-label" data-i18n="designer.sticky.label">Your trip</span>' +
            '<div class="td-sticky-actions">' +
              '<button type="button" class="td-sticky-reset" id="td-btn-reset" data-i18n="designer.action.reset" data-i18n-aria-label="designer.action.reset">↺ Reset</button>' +
              '<button type="button" class="td-sticky-pin" id="td-sticky-pin" aria-pressed="true" aria-label="Keep the Create Trip bar pinned" title="Keep the Create Trip bar pinned" data-i18n-aria-label="designer.sticky.pin" data-i18n-title="designer.sticky.pin">📌</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="td-deploy-btn" id="td-btn-deploy-sticky" data-i18n="designer.action.createAndPrep">🚀 CREATE TRIP & START PREP</button>' +
          '<div class="td-sticky-next" id="td-sticky-next" data-i18n="designer.action.nextStepsHint">Next step: brief the weather and confirm the forecast</div>' +
          '<div class="td-sticky-hint" id="td-sticky-hint" aria-live="polite"></div>' +
        '</div>' +
      '</div>' +
      '<aside class="td-canvas-side" aria-label="Trip preview side panel">' +
        /* Pre-flight breadcrumbs: a compact 3-step indicator above the
           Trip Summary card so the user sees the forward path (Plan →
           Brief → Depart) before clicking CREATE TRIP. Step 2 reads Brief
           (weather + forecast review) — gear packing is an optional tool,
           not a numbered step (user request). Labels are i18n'd; the
           strip is purely informational (aria-hidden decorations, visible
           text for sighted users). */
        '<div class="td-prep-steps" id="td-prep-steps" aria-label="Trip preparation steps">' +
          '<span class="td-prep-step done"><span class="td-prep-num" aria-hidden="true">1</span><span class="td-prep-lbl" data-i18n="designer.steps.plan">Plan</span></span>' +
          '<span class="td-prep-arw" aria-hidden="true">→</span>' +
          '<span class="td-prep-step active"><span class="td-prep-num" aria-hidden="true">2</span><span class="td-prep-lbl" data-i18n="designer.steps.prep">Brief</span></span>' +
          '<span class="td-prep-arw" aria-hidden="true">→</span>' +
          '<span class="td-prep-step"><span class="td-prep-num" aria-hidden="true">3</span><span class="td-prep-lbl" data-i18n="designer.steps.depart">Depart</span></span>' +
        '</div>' +
        /* Trip Summary, Conditions Preview + Trip Map Preview. The map
           card doubles as the route-details surface when a route is
           applied (saved-route mode) — no separate Route details card
           (user request). The PICKER itself is a right-panel drawer. */
        SUMMARY_TEMPLATE +
        ENVIRONMENT_PREVIEW_TEMPLATE +
        MAP_PREVIEW_CANVAS_PLACEHOLDER +
      '</aside>' +
    '</div>' +
  '</div>' +
  ROUTE_PICKER_CANVAS_TEMPLATE +
  LOCATION_PICKER_TEMPLATE +
  CUSTOM_PACK_PANEL_TEMPLATE;

// ─── Constants & defaults ───────────────────────────────────────────────────

export const REQUIRED_FIELDS_BASE = ['origin', 'activity', 'crew', 'startDate', 'durationDays'];

// How long the post-Reset Quick Presets flash stays visible before the
// attention class self-clears (matches the 3× 1.1s tdPresetsFlash pulses
// plus a small buffer so the last frame is not cut short).
export const TD_PRESETS_FLASH_MS = 3600;
// How long the '👇 Start here' gate-hint overlay stays up before it
// auto-dismisses (JS adds .td-gate-hint-out → CSS fades it up). Reset
// re-arms it so the gate is re-explained after a blank-slate reset.
export const TD_GATE_HINT_DISMISS_MS = 4800;
// Entry attention: how long after the banner's expand transition settles
// the fresh-plan pulse starts (so the glow lands on a settled card, not
// mid-expansion). Kept small — the expand transition is ~0.4s.
export const TD_PRESETS_ENTRY_FLASH_DELAY_MS = 450;

export const DURATION_MIN = 0.1;
export const DURATION_MAX = 7;
export const DESIGNER_DRAFT_KEY = 'td_shell_designer_draft';
export const TD_STICKY_DEPLOY_KEY = 'td_sticky_deploy';
export const SURPRISE_FAVORITE_CHANCE = 0.25;

export const ACTIVITY_INTENSITY = {
  walk: { level: 'low', label: 'Low', emoji: '🐢' },
  hike: { level: 'mod', label: 'Moderate', emoji: '🚶' },
  run: { level: 'high', label: 'High', emoji: '🏃' },
  cycle: { level: 'high', label: 'High', emoji: '🚴' },
};

export const TD_FORM_SECTION_IDS = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];

export const INSPECTOR_DEBOUNCE_MS = 250;
export const FORECAST_LOCATION_STABILITY_MS = 900;

export const TD_ENV_DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

export const RESET_CONFIRM_WINDOW_MS = 4000;