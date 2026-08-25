/**
 * TripDesignerView.mjs — P3.2 PR-N — Trip Designer 4-section form + Live Preview inspector.
 * =====================================================================
 *
 * P3.1 (shipped): Mounts into the shell's canvas slot with the 4-section
 * plan-a-trip form (Where · What · When · Conditions) from
 * proposal/trip_designer_mockup.html.
 *
 * P3.2 (this PR): Adds the Live Preview inspector in #shell-inspector.
 * Four cards (Map Preview · Trip Summary · Forecast Glance · Est. Carry
 * Weight) react to form state via a 250ms debounced tdRefreshInspector.
 * CREATE TRIP becomes a real handler — stores a trip draft + shows a
 * success toast (full trip generation lands in P3.3 when providers wire).
 *
 * Inspector API: uses globalRightInspector (src/shell/InspectorSlot.mjs)
 * for open/close/setContent. The inspector template is a JS string const
 * (same pattern as the canvas templates) so tests can mock the DOM.
 *
 * Single-slot contract (mirrors DashboardView.mjs): P3.1 is the SECOND
 * owner of the canvas slot. It calls `globalShellRegistry.unregister(
 * 'canvas')` BEFORE registering its own mount — the registry throws on
 * duplicate per src/shell/registry.mjs#Option C. DashboardView set
 * `window.__tripDesignerReady = true` when this file loads; its PLAN NEW
 * TRIP click handler reads that flag and flips `globalShellMode.set(
 * 'designing')` (which unregisters the dashboard + registers this view
 * via the mode-change wiring in src/views/index-shell.html bootstrap).
 *
 * Form state lives on `window.__tripDesignerState` so the rail + the
 * legacy globalSwitchMainTab flow + future persistence (localStorage
 * `td_shell_designer_draft`) can read/write it. The state object:
 *   { origin, destination, activity, intensity, crew, startDate,
 *     startSource, durationDays, durationSource, forecastSource,
 *     completeFields: Set }
 *
 * Completion model (mockup: "5/5 REQ'D · 1 OPTIONAL"): required fields =
 * origin, activity, crew, startDate, durationDays, forecastSource (6).
 * destination is optional. CREATE TRIP stays aria-disabled until all 6
 * required are filled.
 *
 * Conventions (mirrors DashboardView.mjs + RailMounts.mjs):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - P2.10: listens for shellMode.onChange instead of auto-registering
 *     the canvas slot. DashboardView owns the canvas by default; Trip
 *     Designer mounts when shellMode flips to 'designing'.
 *
 * Tests: src/views/TripDesignerView.tests.js
 */

// ─── Templates ─────────────────────────────────────────────────────────────

// Canonical hero-chips row: the shared TripSummaryChips template (location ·
// activity · crew · start · duration — same order as the form sections
// Where → What → Who → When). CHIP_TEMPLATE is consumed at module-eval time,
// so TripSummaryChips.mjs must load BEFORE this view (index-shell include
// contract). The static fallback keeps the sandbox / a broken include order
// from crashing the designer (identical markup, so syncChips still works).
var TD_HERO_CHIPS_MARKUP =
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
var TD_HERO_RING_MARKUP =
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
var HEADER_TEMPLATE = `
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
var PRESETS_BANNER_TEMPLATE = `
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
      <span class="pd" data-i18n="designer.preset.custom.d">Build from scratch</span>        </button>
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


/** Show which quick preset was picked in the collapsed banner header — the
 *  replacement for the confirmation toast (which floated over the sticky
 *  CREATE TRIP bar). The label glows + pulses for ~2s after each pick.
 *  Pass a null/empty label to clear it (Reset / fresh mount). */
function tdShowPickedPreset(canvasEl, label) {
  if (!canvasEl) return;
  var el = canvasEl.querySelector('#td-preset-picked');
  if (!el) return;
  if (!label) {
    el.setAttribute('hidden', '');
    el.textContent = '';
    el.classList.remove('td-preset-picked-pop');
    tdRefreshPresetHeader(canvasEl);
    return;
  }
  el.textContent = label;
  el.removeAttribute('hidden');
  // Restart the glow animation on every pick (reflow trick).
  el.classList.remove('td-preset-picked-pop');
  void el.offsetWidth;
  el.classList.add('td-preset-picked-pop');
  tdRefreshPresetHeader(canvasEl);
}

// User request: with the banner collapsed and no preset picked, the header
// shows a dim "— Not set" badge so the collapsed state still communicates
// that the starting-point gate is open.
function tdRefreshPresetHeader(canvasEl) {
  if (!canvasEl) return;
  var toggle = canvasEl.querySelector('#td-presets-toggle');
  var picked = canvasEl.querySelector('#td-preset-picked');
  var notset = canvasEl.querySelector('#td-preset-notset');
  if (!toggle || !picked || !notset) return;
  try {
    var collapsed = (typeof toggle.getAttribute === 'function')
      ? toggle.getAttribute('aria-expanded') === 'false' : false;
    var hasPick = (typeof picked.hasAttribute === 'function')
      ? !picked.hasAttribute('hidden') && !!picked.textContent
      : !!picked.textContent;
    if (collapsed && !hasPick) notset.removeAttribute('hidden');
    else notset.setAttribute('hidden', '');
  } catch (_) { /* best-effort header badge — never block the banner */ }
}

function tdSetPresetsBanner(canvasEl, collapsed) {
  if (!canvasEl) return;
  var banner = canvasEl.querySelector('#td-presets-banner');
  var toggle = canvasEl.querySelector('#td-presets-toggle');
  if (!banner || !toggle) return;
  var collapsedState = !!collapsed;
  toggle.setAttribute('aria-expanded', collapsedState ? 'false' : 'true');
  banner.classList.toggle('collapsed', collapsedState);
  // Picking a starting point collapses the banner — the Reset attention
  // flash has served its purpose, drop it so the hint can't linger.
  if (collapsedState && banner.classList) banner.classList.remove('td-presets-attention');
  tdRefreshPresetHeader(canvasEl);
  // CSS rotation on .collapsed handles the visual toggle
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('td_presets_collapsed', collapsedState ? 'true' : '');
    }
  } catch (_) {}
}

// How long the post-Reset Quick Presets flash stays visible before the
// attention class self-clears (matches the 3× 1.1s tdPresetsFlash pulses
// plus a small buffer so the last frame is not cut short).
var TD_PRESETS_FLASH_MS = 3600;
// How long the '👇 Start here' gate-hint overlay stays up before it
// auto-dismisses (JS adds .td-gate-hint-out → CSS fades it up). Reset
// re-arms it so the gate is re-explained after a blank-slate reset.
var TD_GATE_HINT_DISMISS_MS = 4800;
// Entry attention: how long after the banner's expand transition settles
// the fresh-plan pulse starts (so the glow lands on a settled card, not
// mid-expansion). Kept small — the expand transition is ~0.4s.
var TD_PRESETS_ENTRY_FLASH_DELAY_MS = 450;

// After Reset: return the user to the top of the designer and pulse the
// Quick Presets banner for a few seconds so they see the (A) starting-
// point gate is the next interaction (pick a preset / Custom / Surprise).
// Gate-hint overlay auto-dismiss: the '👇 Start here' overlay floats
// above the Quick Presets banner only while it is the active starting-
// point gate (fresh plan / after Reset). It is decorative (aria-hidden)
// and auto-dismisses after a few seconds so it never lingers over the
// form. Re-showing (Reset) removes the dismiss class and re-arms.
function tdArmGateHintDismiss(canvasEl) {
  if (!canvasEl) return;
  var hint = canvasEl.querySelector('#td-gate-hint');
  if (hint && hint.classList) hint.classList.remove('td-gate-hint-out');
  if (canvasEl._tdGateHintTimer) {
    try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
    canvasEl._tdGateHintTimer = null;
  }
  canvasEl._tdGateHintTimer = setTimeout(function () {
    canvasEl._tdGateHintTimer = null;
    var h = canvasEl.querySelector('#td-gate-hint');
    if (h && h.classList && h.isConnected !== false) h.classList.add('td-gate-hint-out');
  }, TD_GATE_HINT_DISMISS_MS);
}

function tdFlashPresetsBanner(canvasEl, opts) {
  if (!canvasEl) return;
  opts = opts || {};
  // Scroll the whole designer back into view — the Reset CTA lives in the
  // pinned sticky bar, so the top of the form is usually off-screen. The
  // entry flash passes opts.scroll === false: a fresh plan mounts at the
  // top, and an unwanted smooth-scroll would fight the user.
  if (opts.scroll !== false) {
    var view = canvasEl.querySelector('#tripdesigner-view') || canvasEl;
    try { view.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {
      try { view.scrollIntoView(); } catch (__) {}
    }
  }
  var banner = canvasEl.querySelector('#td-presets-banner');
  if (!banner || !banner.classList) return;
  // Never flash a COLLAPSED banner — the attention glow belongs to the
  // expanded gate. The entry flash could otherwise land after the user
  // already picked a preset (banner collapsed within the 450ms window)
  // and glow the collapsed header for the whole flash window.
  if (banner.classList.contains('collapsed')) return;
  banner.classList.add('td-presets-attention');
  // Orphan-timer safety (mirrors the reveal-flash pattern): never mutate a
  // node that has already been collected from the DOM mid-flash.
  if (banner._tdPresetsFlashTimer) clearTimeout(banner._tdPresetsFlashTimer);
  var flashMs = (typeof window !== 'undefined' && typeof window.TD_PRESETS_FLASH_MS === 'number')
    ? window.TD_PRESETS_FLASH_MS
    : (typeof globalThis !== 'undefined' && typeof globalThis.TD_PRESETS_FLASH_MS === 'number'
        ? globalThis.TD_PRESETS_FLASH_MS
        : (typeof TD_PRESETS_FLASH_MS !== 'undefined' ? TD_PRESETS_FLASH_MS : 3600));
  banner._tdPresetsFlashTimer = setTimeout(function () {
    if (banner.isConnected !== false && banner.classList) {
      banner.classList.remove('td-presets-attention');
    }
  }, flashMs);
}

// Collapse/expand the presets banner chip row. Updates the chevron,
// persists the state to localStorage, and sets the banner's collapsed
// class for CSS transitions.
function tdTogglePresetsBanner(canvasEl) {
  if (!canvasEl) return;
  var toggle = canvasEl.querySelector('#td-presets-toggle');
  if (!toggle) return;
  tdSetPresetsBanner(canvasEl, toggle.getAttribute('aria-expanded') !== 'false');
}

// Restore the collapsed state of the presets banner from localStorage.
// Called from mount after the banner is rendered.
function tdRestorePresetsBannerState(canvasEl) {
  if (!canvasEl) return;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('td_presets_collapsed') === 'true') {
      var banner = canvasEl.querySelector('#td-presets-banner');
      var toggle = canvasEl.querySelector('#td-presets-toggle');
      if (banner && toggle) {
        toggle.setAttribute('aria-expanded', 'false');
        banner.classList.add('collapsed');
        // CSS rotation on .collapsed handles the visual toggle
      }
    }
  } catch (_) {}
}

      // Section 1 — Where (origin + destination pills).
  // Hidden inputs mirror pill values so tdSetField's querySelector path works.
  var WHERE_TEMPLATE = `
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
var WHAT_TEMPLATE = `
<section class="td-form-section collapsed" role="region" aria-labelledby="td-what-title" id="td-sec-what">
  <div class="sec-h" role="button" tabindex="0" aria-expanded="false">
    <span class="num">2</span>      <span class="title" id="td-what-title" data-i18n="designer.what.title">What</span>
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
var WHO_TEMPLATE = `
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

  // Section 3 — When (start segments + duration presets + detail panel).
  var WHEN_TEMPLATE = `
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
          <span class="td-when-range-val" id="td-range-val">Start &amp; End</span>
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
  var DETAILS_TEMPLATE = `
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

var MAP_PREVIEW_TEMPLATE = `  <div class="td-insp-card" id="td-insp-map-card">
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

var SUMMARY_TEMPLATE = `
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
var TD_INSPECTOR_TEMPLATE =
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
var MAP_PREVIEW_CANVAS_PLACEHOLDER =
  (typeof window !== 'undefined' && window.TripMapPreviewCard && window.TripMapPreviewCard.TEMPLATE)
    ? window.TripMapPreviewCard.TEMPLATE
    : '';

// Root template — header + canvas map placeholder + 4 sections, wrapped in view container.
// Trip Summary card (canvas-side mirror of the inspector-side summary).
// Mirrors MAP_PREVIEW_CANVAS_PLACEHOLDER: reuses `.td-insp-card` +
// `.td-insp-card` chrome + the existing `.td-insp-summary` /
// `.td-insp-summary-row` styles, but mounts in the canvas where the
// user sees it without depending on the shell-inspector slot firing.
// Row classes (.incomplete default; JS flips to .complete per row as
// the form fills), data-attrs (data-field for completion bookkeeping),
// and i18n hooks

// Environment preview card — sunlight, temperature, and conditions at a glance.
// Mounts in .td-canvas-side between the Trip Summary and Map Preview cards.
// Uses tdComputeSunTimes for a deterministic sunrise/sunset approximation
// based on the trip's start date. Temperature/weather sections show "—"
// until forecast data is available (future PR: wire real weather API).
var ENVIRONMENT_PREVIEW_TEMPLATE = `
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
         arrive values mirror the 🛡️ Recommended WHEN chips — the safest
         start and the safest return (start + recommended duration). -->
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
var LOCATION_PICKER_TEMPLATE = `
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
var CUSTOM_PACK_PANEL_TEMPLATE = `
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
var ROUTE_PICKER_CANVAS_TEMPLATE = `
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

var    TRIPDESIGNER_TEMPLATE =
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

var REQUIRED_FIELDS_BASE = ['origin', 'activity', 'crew', 'startDate', 'durationDays'];

/** Standardized active-state toggle for Trip Designer interactive elements.
 *  Toggles the `.td-active` CSS class AND the appropriate ARIA attribute
 *  (`aria-pressed` for buttons, `aria-checked` for radio/checkbox roles).
 *  Components with colored variants set --td-active-* custom properties
 *  on their own CSS rule to shift hue (e.g. green for success, amber for
 *  custom/warning, red for critical, purple for AI preset).
 *  @param {Element} el - The DOM element to toggle.
 *  @param {boolean} active - Whether to activate or deactivate.
 *  @param {string} [attr] - Optional: 'pressed' (default) or 'checked'.
 */
function tdSetActive(el, active, attr) {
  if (!el) return;
  attr = attr || 'pressed';
  el.classList.toggle('td-active', !!active);
  el.setAttribute('aria-' + attr, active ? 'true' : 'false');
}

function tdIsPluginEnabled(pluginId) {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
  } catch (_) { return true; }
}

// Map a lowercase designer activity id to the canonical CAPITALIZED
// localStorage label key the Activities plugin writes (activity_Walk,
// activity_Hike, activity_Cycle, activity_Run — NOT lowercase). The old
// tdFilterPresets read 'activity_' + act (lowercase), which never matched
// the real keys, so per-activity toggling silently did nothing there.
function tdActivityStorageLabel(activityId) {
  switch (activityId) {
    case 'walk': return 'Walk';
    case 'hike': return 'Hike';
    case 'run': return 'Run';
    case 'cycle': return 'Cycle';
    default: return null;
  }
}

// Does the user have a custom activity defined? Two storage seams feed
// this: the designer's own td_custom_activity (tdLoadCustomActivity) and
// the Activities config panel's flat customActivityName key. Either one
// counts — the config panel saves the flat key, the designer saves the
// JSON key, so quick presets must honor both (user request).
function tdHasCustomActivity() {
  var custom = tdLoadCustomActivity();
  if (custom && (custom.name || '').trim()) return true;
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return !!(window.localStorage.getItem('customActivityName') || '').trim();
  } catch (_) { return false; }
}

// Quick-preset activity availability (user request): with the activities
// customization plugin ON, only activities the user left enabled count
// (activity_<Label> !== 'false'), plus their custom activity when one is
// defined. With the plugin OFF every default activity is available
// (unchanged behavior). Unknown ids stay visible (defensive).
function tdActivityAvailable(activityId) {
  // Custom-activity chips require the activities customization plugin to be
  // ON (user request): a stale customActivityName in storage must not
  // surface a custom-activity chip when customization is unavailable.
  if (activityId === 'custom') return tdIsPluginEnabled('activities') && tdHasCustomActivity();
  var label = tdActivityStorageLabel(activityId);
  if (!label) return true;
  if (!tdIsPluginEnabled('activities')) return true;
  var ls = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
  try {
    return !ls || ls.getItem('activity_' + label) !== 'false';
  } catch (_) { return true; }
}

// First available activity for a Surprise-mood remap: prefers a default
// the user has, falls back to their custom activity, then 'walk'.
function tdFirstAvailableActivity() {
  var defaults = ['walk', 'hike', 'run', 'cycle'];
  for (var i = 0; i < defaults.length; i++) {
    if (tdActivityAvailable(defaults[i])) return defaults[i];
  }
  if (tdActivityAvailable('custom')) return 'custom';
  return 'walk';
}

function tdGetActiveRequiredFields() {
  var fields = REQUIRED_FIELDS_BASE.slice();
  if (!tdIsPluginEnabled('adventureTeam')) {
    fields = fields.filter(function (f) { return f !== 'crew'; });
  }
  if (!tdIsPluginEnabled('activities')) {
    fields = fields.filter(function (f) { return f !== 'activity'; });
  }
  return fields;
}

/**
 * Renumber the .num badges on visible form sections so they always read
 * 1, 2, 3… regardless of which sections are hidden (e.g. Who hidden when
 * adventureTeam plugin is off). Called at mount and after any
 * collapse/expand toggle.
 */
function tdRenumberSections(canvasEl) {
  if (!canvasEl) return;
  var sections = canvasEl.querySelectorAll('.td-form-section');
  var num = 0;
  for (var i = 0; i < sections.length; i++) {
    var sec = sections[i];
    if (sec.style.display === 'none') continue;
    num++;
    var numEl = sec.querySelector('.sec-h .num');
    if (numEl) numEl.textContent = num;
  }
}

/** Re-sync the plugin-driven presentation of the designer — single source
 *  of truth for BOTH the mount flow and live plugin toggles. Hides the
 *  What section when the activities plugin is off and the Who section when
 *  adventureTeam is off, renumbers the visible sections, re-filters
 *  activity presets, and re-runs the completion model (ring total, section
 *  badges, attention highlight, CREATE TRIP state).
 *  Non-destructive: toggling a plugin off hides the affected section but
 *  never clears the user's fields — the hidden Who section is seeded with
 *  the canonical 'solo' default ONLY on a fresh mount (no crew yet), while
 *  a live toggle-off preserves an existing crew selection ('alex,sam'
 *  stays) so re-enabling adventureTeam restores it exactly.
 *  Wired to mount and to plugin-change signals (storage event + the
 *  globalApplyPlugins wrap) so the UI can never show a stale required-
 *  field count after Adventure Team / Activities / activity toggles.
 *  @param {Object} [opts] - { refresh:false } skips the completion/
 *  inspector refresh (mount runs its own authoritative refresh later,
 *  after the fresh-trip activity clear). */
function tdSyncPluginSections(canvasEl, state, opts) {
  if (!canvasEl) return;
  var activitiesOn = tdIsPluginEnabled('activities');
  var teamOn = tdIsPluginEnabled('adventureTeam');
  var mapOn = tdIsPluginEnabled('map');
  // NOTE: tdIsPluginEnabled is the storage-level check (mirrors how
  // activities/adventureTeam/map gate here).
  var what = canvasEl.querySelector('#td-sec-what');
  var who = canvasEl.querySelector('#td-sec-who');
  if (what) what.style.display = activitiesOn ? '' : 'none';
  if (who) who.style.display = teamOn ? '' : 'none';
  // User request: Surprise Me + the recommended WHEN (start/duration)
  // chips are BASE-plugin features (always on) — they no longer depend on
  // the Discovery extension, so they are never hidden here (previously
  // gated on plugin_discovery).
  // User request: the Load-a-route feature is map-owned — a saved route
  // can only be created/edited on the In-App Map. When the map plugin is
  // off, hide the whole route bar (Load trigger + applied chip) AND the
  // route picker drawer so the designer shows nothing map-related. Both
  // are styled to no-op the legacy button width/margin leaks, so a plain
  // display:none toggle is safe and reversible on re-enable.
  var routeBar = canvasEl.querySelector('#td-route-bar');
  if (routeBar) routeBar.style.display = mapOn ? '' : 'none';
  var routePicker = canvasEl.querySelector('#td-route-picker');
  if (routePicker) routePicker.style.display = mapOn ? '' : 'none';
  // Trip Map Preview cards (canvas + inspector) are also map-owned: with
  // the In-App Map extension off the designer shows no map surfaces.
  var canvasMapCard = canvasEl.querySelector('#td-canvas-map-card');
  if (canvasMapCard) canvasMapCard.style.display = mapOn ? '' : 'none';
  var inspMapCard = (typeof document !== 'undefined') ? document.getElementById('td-insp-map-card') : null;
  if (inspMapCard) inspMapCard.style.display = mapOn ? '' : 'none';
  // Conditions Preview card is weather-owned: show only when weather plugin is enabled.
  var weatherOn = tdIsPluginEnabled('weather');
  var canvasEnvCard = canvasEl.querySelector('#td-canvas-env');
  if (canvasEnvCard) canvasEnvCard.style.display = weatherOn ? '' : 'none';
  // The 🪄 Recommended start/duration WHEN chips derive their "safest
  // departure" from the weather forecast — weather-owned. With the weather
  // plugin off there is no forecast to recommend from, so hide both chips
  // (user request); the NOW/TODAY/TOMORROW + duration presets remain.
  var recStartChip = canvasEl.querySelector('.td-when-chip[data-start-segment="recommended"]');
  if (recStartChip) recStartChip.style.display = weatherOn ? '' : 'none';
  var recDurationChip = canvasEl.querySelector('.td-when-chip[data-duration-days="recommended"]');
  if (recDurationChip) recDurationChip.style.display = weatherOn ? '' : 'none';
  // Hidden Who section keeps the canonical 'solo' default only when no
  // crew is selected yet; a live toggle-off preserves the user's crew so
  // re-enabling restores it (crew simply isn't counted while off).
  if (state && !teamOn && !state.crew) state.crew = 'solo';
  // Repopulate the roster (idempotent): keeps the hidden Who section ready
  // for re-enable and refreshes selection after a live plugin toggle.
  if (typeof tdRenderCrewMembers === 'function') tdRenderCrewMembers(canvasEl);
  tdRenumberSections(canvasEl);
  tdFilterPresets(canvasEl);
  // Quick presets are activity-aware: re-render the suggested chips when
  // the user's available-activity set changes (activities plugin toggle or
  // a per-activity flag flipped in Preferences) so a live toggle reflects
  // immediately — same-tab via the globalApplyPlugins wrap below, cross-tab
  // via the storage listener. Signature-compared to skip pointless rebuilds
  // (and the transient picked-chip highlight) when nothing relevant changed.
  // Skipped on the mount-time call ({ refresh: false }) — deferred init
  // renders the chips once; the sandbox also asserts an exact chip count.
  var isMountSync = !!(opts && opts.refresh === false);
  var availSig = ['walk', 'hike', 'run', 'cycle'].map(function (a) {
    return a + ':' + tdActivityAvailable(a);
  }).join(',') + '|custom:' + tdActivityAvailable('custom');
  if (!isMountSync && availSig !== canvasEl._tdLastAvailSig) {
    canvasEl._tdLastAvailSig = availSig;
    if (typeof tdRenderSuggestedPresets === 'function') tdRenderSuggestedPresets(canvasEl);
  }
  if (!(opts && opts.refresh === false)) {
    tdRefreshCompletion(canvasEl, state);
    if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
  }
}

var DURATION_MIN = 0.1;
var DURATION_MAX = 7;
// Default start date — next Friday 06:00 (mockup uses Aug 14). Deterministic
// in tests via props.startDateOverride.
var DESIGNER_DRAFT_KEY = 'td_shell_designer_draft';
// True while the designer is editing an EXISTING deployed trip (the
// __tdEditActivePending handoff from ActiveTripView). A fresh CREATE
// (including a Resume) clears the gear packed checklist so the new trip
// starts unpacked; an edit/update preserves the pack the user already made.
var tdEditModeActive = false;
// P4.1 reviewer R5 (ActiveTripView Round-2): TripDesignerView is the
// SOURCE OF TRUTH for the trip draft localStorage key. Pin the canonical
// value on `window.__tdDesignerDraftKey` so ActiveTripView (and any
// future view that needs to read the draft) can cross-check + adopt it
// rather than redeclaring its own. Done at module-load because
// TripDesignerView is included BEFORE ActiveTripView in index-shell.html,
// guaranteeing the pin is in place before any consumer reads it.
if (typeof window !== 'undefined') {
  window.__tdDesignerDraftKey = DESIGNER_DRAFT_KEY;
}
// Sticky deploy bar pin state — 'true' = pinned to the viewport bottom
// (default), 'false' = the bar scrolls with the form. Absent = pinned.
// Namespaced td_* per the localStorage audit contract; app-owned key.
var TD_STICKY_DEPLOY_KEY = 'td_sticky_deploy';

// ─── Canonical activity model ──────────────────────────────────────────
// Single source of truth for the activity picker. Mirrors the app's
// UNIFIED_ACTIVITIES (src/utils/Config.mjs): exactly 4 activities, each
// with a FIXED intensity. Intensity is DERIVED from the activity choice
// (not a separate picker) so the form stays consistent with how the rest
// of the app computes intensity (SituationReportPresenter.
// _getIntensityIndicator: walk→1/low, hike→2/mod, run→3/high, cycle→3/high).
// Any activity string stored in state that is NOT a key here is treated
// as 'hike'/'mod' for safety (the picker can only emit these 4 values).
// Surprise Me MIX gate (user request): ~1 in 4 surprises reuses the
// user's most-used activity from trip history instead of the preset's own.
var SURPRISE_FAVORITE_CHANCE = 0.25;
var ACTIVITY_INTENSITY = {
  walk:  'low',
  hike:  'mod',
  run:   'high',
  cycle: 'high',
  // 'custom' is intentionally NOT a key: its intensity is set by
  // the user via the inline Custom pack (draft.customIntensity) and
  // read via tdIntensityFor(state) — NOT via this lookup table.
};

// Derive the intensity label for a stored activity value. Accepts
// either an activity string OR the full state object so the 'custom'
// branch can read draft.customIntensity. Defensive: unknown activity
// strings (or no selection yet) fall back to 'mod'.
function tdIntensityFor(activityOrState) {
  var activity, customIntensity;
  if (activityOrState && typeof activityOrState === 'object') {
    activity = activityOrState.activity;
    customIntensity = activityOrState.customIntensity;
  } else {
    activity = activityOrState;
  }
  if (activity === 'custom') {
    return customIntensity || 'mod';
  }
  if (activity && Object.prototype.hasOwnProperty.call(ACTIVITY_INTENSITY, activity)) {
    return ACTIVITY_INTENSITY[activity];
  }
  return 'mod';
}

// First-character emoji extractor for the Custom activity fallback:
// users often type "🛶 Kayaking" — pull the emoji for the briefing
// card icon, fall back to ✏️ if there isn't one.
function tdExtractCustomEmoji(name) {
  if (!name) return '✏️';
  // Match the first grapheme cluster that looks like an emoji
  // (any codepoint >= 0x1F000, or a small set of common mid-range
  // emoji blocks like ⚙️✔️✏️). Conservative — if no match, return ✏️.
  var m = String(name).match(/^([\u{1F000}-\u{1FFFF}\u{2300}-\u{27BF}]+)/u);
  return (m && m[1]) ? m[1] : '✏️';
}

// ─── P3.3 Preset definitions ─────────────────────────────────────────────
// Each preset fills the form with a known good starting point. Custom is
// a no-op (user builds from scratch). Values chosen to match the mockup's
// preset descriptions (Day Hike = 8h light, Weekend = 2d tent, etc.).
// Activities are restricted to the 4 the app actually supports.
var PRESETS = {
  custom:      null, // no-op — user builds from scratch
};

/**
 * Hide preset buttons whose activity is not available.
 * Called during mount + whenever the activities plugin or individual
 * activity toggles change. Presets with `data-activity` are hidden if:
 *   - The activities plugin is OFF entirely, OR
 *   - The specific activity is disabled via `activity_<name>` localStorage.
 * The Custom and Surprise Me presets (no data-activity) are never hidden.
 */
function tdFilterPresets(canvasEl) {
  if (!canvasEl) return;
  var activitiesOn = tdIsPluginEnabled('activities');
  var presetBtns = canvasEl.querySelectorAll('#td-presets .td-preset[data-activity]');
  for (var i = 0; i < presetBtns.length; i++) {
    var act = presetBtns[i].getAttribute('data-activity');
    // Canonical check: activity_<Label> uses CAPITALIZED labels
    // (activity_Walk, not activity_walk). The custom activity counts as
    // available when defined. With the plugin OFF activity presets hide
    // (the What section is hidden too).
    var enabled = activitiesOn && tdActivityAvailable(act);
    presetBtns[i].style.display = enabled ? '' : 'none';
  }
  // Hide the separator when all activity presets are hidden — avoid a
  // lone vertical rule before the always-visible AI + Custom chips.
  var sep = canvasEl.querySelector('#td-presets .td-presets-sep');
  if (sep) {
    var anyVisible = false;
    for (var j = 0; j < presetBtns.length; j++) {
      if (presetBtns[j].style.display !== 'none') { anyVisible = true; break; }
    }
    sep.style.display = anyVisible ? '' : 'none';
  }
  // If the currently active preset is now hidden, revert to Custom.
  var activePreset = canvasEl.querySelector('#td-presets .td-preset.active, #td-presets .td-preset[aria-pressed="true"]');
  if (activePreset && activePreset.style.display === 'none') {
    tdSetActive(activePreset, false);
    var customBtn = canvasEl.querySelector('#td-presets .td-preset[data-preset="custom"]');
    if (customBtn) {
      tdSetActive(customBtn, true);
      // Preset-first: reverting to Custom reveals the form for full control.
      tdSetStartingPoint(canvasEl, true, {
        expand: TD_FORM_SECTION_IDS.slice(),
        attention: false
      });
    }
  }
}

/** Deactivate every suggested-trip chip (single-select semantics: picking a
 *  main preset — Custom included — must also clear a suggested pick, and
 *  vice versa). Reads the host's live children so it works across DOM
 *  hosts (standard .children vs the sandboxed test DOM's ._children).
 *
 *  Convention note: suggested chips toggle .td-active (via tdSetActive)
 *  while the main #td-presets buttons toggle .active directly. The split
 *  predates this helper and is load-bearing — tdFilterPresets queries
 *  #td-presets .td-preset.active and the CSS tints both selectors — so do
 *  not "unify" them without updating every consumer. */
function tdClearSuggestedSelection(canvasEl) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector('#td-suggested-presets');
  if (!host) return;
  var kids = (host.children && host.children.length) ? host.children : (host._children || []);
  for (var i = 0; i < kids.length; i++) {
    if (kids[i] && typeof kids[i].setAttribute === 'function' && kids[i].classList) {
      tdSetActive(kids[i], false);
    }
  }
}

// ── Progressive-disclosure starting point ─────────────────────────────
// On a fresh mount NO starting point is chosen: the form renders as a
// compact numbered roadmap with every section body collapsed so the user
// isn't overwhelmed with options. Picking a starting point (Surprise Me /
// suggested / Custom) or restoring a draft expands the relevant sections.
// The roadmap re-appears on Reset. In-progress work is never hidden.
var tdStartingPointChosen = false;
// The five collapsible form sections. Queried by id (not by class) so the
// collapsed-state toggle works in the sandboxed test DOM too.
var TD_FORM_SECTION_IDS = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];

// True while the starting point was chosen via a preset/Surprise (not
// Custom): still-missing required sections get the amber attention
// highlight so the user sees exactly what to fill next. Custom = full
// manual control (no nagging); a fresh/Reset roadmap has nothing to call
// out yet, so attention is off there too.
var tdAttentionEnabled = false;

/**
 * Content heuristic for the progressive-disclosure starting point. True
 * when the form holds explicit user work — NOT the mount's auto-seeded
 * defaults (activity blank, crew 'solo'/'alex', tripName 'Outing',
 * home-location origin, 'now' start date, 0.25d duration). Used on mount
 * (a restored draft expands the roadmap) and by tdLoadMostRecentDraft
 * (Resume expands it).
 */
/** The mount's auto-seeded crew value (first saved explorer, or the alex
 *  fallback when the roster is empty). tdRenderCrewMembers seeds state.crew
 *  with _tdMemberId(members[0]) on a fresh mount — the roster filter can
 *  never drop index 0 (nameless entries are kept, and at index 0 no name
 *  is seen yet), so the seed is exactly the first roster entry. Like the
 *  home-location origin prefill, this auto-seed must NOT count as user
 *  work in tdHasFormContent, or every new trip would wrongly expand the
 *  roadmap (the user's real CrewPanel ids are '__self__' / 'exp-*', which
 *  the old solo/alex-only exclusion missed). */
function tdMountCrewSeed() {
  try {
    var members = tdReadCrewMembers();
    return (members && members.length) ? _tdMemberId(members[0]) : '';
  } catch (_) { return ''; }
}

var TD_FORM_SECTION_IDS = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];
var tdStartingPointChosen = false;
var tdAttentionEnabled = false;

function tdHasFormContent(state) {
  if (!state) return false;
  // The mount auto-prefills origin from the home location (coords or a
  // named place) — that auto-fill must NOT count as user work.
  var homeName = null;
  var userLoc = tdGetAvailableUserLocation();
  if (userLoc) homeName = userLoc.name || userLoc.locationName || null;
  // The mount also auto-seeds crew with the first saved explorer — that
  // seed (and the solo/alex legacy seeds) must NOT count as user work.
  var seedCrew = tdMountCrewSeed();
  return !!(state.destination ||
    state.notes ||
    (typeof state.distance === 'number' && state.distance > 0) ||
    (state.destinations && state.destinations.length) ||
    (state.activity) ||
    (state.tripName && state.tripName !== 'Outing' && state.tripName !== tdAutoTripName) ||
    (state.crew && state.crew !== 'solo' && state.crew !== 'alex' && state.crew !== seedCrew) ||
    (state.origin && state.origin !== 'My Location' &&
      !tdLooksLikeCoords(state.origin) &&
      (!homeName || state.origin !== homeName)) ||
    // When-section-only drafts: a duration ≠ the 0.1d seed or a start
    // ≠ the 'now' seed is explicit user work.
    (typeof state.durationDays === 'number' && state.durationDays !== 0.1) ||
    (state.startDate && state.startDate !== tdStartISOForSegment('now')));
}

function tdSetStartingPoint(canvasEl, chosen, opts) {
  if (!canvasEl) return;
  tdStartingPointChosen = !!chosen;
  // Attention highlighting only makes sense after a preset/Surprise pick
  // (opts.attention): the reveal flow expands + highlights the sections
  // whose required fields are still missing. Custom / fresh roadmap /
  // Reset pass attention:false (or omit it).
  tdAttentionEnabled = !!(opts && opts.attention);
  for (var i = 0; i < TD_FORM_SECTION_IDS.length; i++) {
    var sec = canvasEl.querySelector(TD_FORM_SECTION_IDS[i]);
    if (!sec) continue;
    if (!tdStartingPointChosen) {
      // Compact roadmap: no starting point chosen yet — collapse every
      // section body so the form reads as a numbered overview.
      sec.classList.add('collapsed');
    } else if (opts && opts.expand && opts.expand.indexOf(TD_FORM_SECTION_IDS[i]) !== -1) {
      // Reveal exactly the sections the chosen starting point filled.
      sec.classList.remove('collapsed');
    }
  }
  // Fresh roadmap / Reset (no starting point) dismisses every open inline
  // picker popover (range pill + Details pills) — they live inside the
  // collapsed sections.
  if (!tdStartingPointChosen) {
    tdCloseAllInlinePopovers(canvasEl);
  }
  // Roadmap pulse gate: the section number badges only breathe while the
  // form is still a collapsed roadmap (no starting point chosen). Once a
  // starting point is picked the pulse stops — sections that were filled
  // by the preset stay collapsed, and their badges must NOT keep glowing.
  var formsHost = canvasEl.querySelector('.td-canvas-forms');
  if (formsHost && formsHost.classList) {
    formsHost.classList.toggle('td-start-chosen', !!tdStartingPointChosen);
  }
  // Keep the When summary bar in step with the seeded values (mount with a
  // draft, preset fills, Reset) — no timing-panel input exists to mirror.
  tdRefreshWhenSummary(canvasEl);
  // tdRefreshCompletion re-syncs the attention classes at its top, so no
  // separate call is needed here.
  // Keep the sticky deploy-bar hint honest about the starting-point state.
  // Suppress the amber flash: every starting-point flow (preset pick,
  // Surprise fill, suggestion, mount/draft, Reset) prefills state
  // programmatically — the flash is reserved for manual edits only.
  tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, tdGetState());
  tdSuppressFlash = false;
}

/** Stretch the vertical roadmap spine (.td-forms-spine) so it runs from
 *  the FIRST visible step-number badge's center to the LAST one's.
 *  Badges are absolutely positioned at left:-37px (width 26px), so their
 *  centers sit at the forms' left edge — the rail is a 2px line at
 *  left:-1px that this function glues to the nodes in every state:
 *  collapsed roadmap, expanded bodies, and plugin-hidden sections (a
 *  hidden badge reports a zero rect and is skipped, so the rail simply
 *  spans the remaining visible steps). The mount wires a ResizeObserver
 *  on the forms host, so any collapse/expand/reflow re-runs this
 *  automatically — no per-toggle hook points to maintain. */
function tdLayoutSpine(canvasEl) {
  if (!canvasEl) return;
  var forms = canvasEl.querySelector('.td-canvas-forms');
  var spine = canvasEl.querySelector('.td-forms-spine');
  if (!forms || !spine || typeof forms.getBoundingClientRect !== 'function' ||
      typeof spine.style !== 'object') return;
  var first = null;
  var last = null;
  var badges = canvasEl.querySelectorAll('.td-form-section .sec-h .num');
  for (var i = 0; i < badges.length; i++) {
    var badge = badges[i];
    if (!badge || typeof badge.getBoundingClientRect !== 'function') continue;
    var br = badge.getBoundingClientRect();
    // Skip plugin-hidden sections (display:none reports a zero rect).
    if (!br || (br.width === 0 && br.height === 0)) continue;
    var center = br.top + br.height / 2;
    if (first === null) first = center;
    last = center;
  }
  if (first === null || last === null) return;
  var fr = forms.getBoundingClientRect();
  var top = Math.max(0, first - fr.top);
  var height = Math.max(0, last - first);
  spine.style.top = top + 'px';
  spine.style.height = height + 'px';
}

/* Find the canvas scroller: the designer mounts DIRECTLY into the
   scroll container (#shell-canvas, overflow: auto), so canvasEl itself
   is checked first — walking from the parent would skip it and fall
   back to the documentElement height (the full window, zoom-multiplied
   under the shell's font-scale trap). Falls back to the nearest
   overflow-y auto/scroll/overlay ancestor, then the documentElement.
   Shared by the sidebar height cap and the scroll cushion so both
   measure the SAME real scrollport. Returns { vh, scroller }. */
function tdFindCanvasScroller(canvasEl) {
  var vh = 0;
  var scroller = null;
  if (canvasEl && typeof canvasEl.clientHeight === 'number') {
    var ownOy = '';
    try {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        ownOy = window.getComputedStyle(canvasEl).overflowY || '';
      }
    } catch (_) {}
    if (ownOy === 'auto' || ownOy === 'scroll' || ownOy === 'overlay') {
      vh = canvasEl.clientHeight;
      scroller = canvasEl;
    }
  }
  if (!vh && canvasEl) {
    var node = canvasEl.parentElement;
    while (node) {
      var oy = '';
      try {
        if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
          oy = window.getComputedStyle(node).overflowY || '';
        }
      } catch (_) {}
      if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
          typeof node.clientHeight === 'number') {
        vh = node.clientHeight;
        scroller = node;
        break;
      }
      node = node.parentElement;
    }
  }
  if (!vh && typeof document !== 'undefined' && document.documentElement &&
      typeof document.documentElement.clientHeight === 'number') {
    vh = document.documentElement.clientHeight;
  }
  return { vh: vh, scroller: scroller };
}

/* Cap the inspector sidebar to the canvas scroller's real height so it
   pins at top and scrolls internally, fully decoupled from the forms'
   height. Measured from JS rather than a vh unit: the fixed shell
   multiplies vh on descendants under the root font-scale zoom (the
   Shell.html viewport-unit trap), which would push the sidebar's bottom
   below the fold. Returns the scroller element used (for observing) or
   null. */
function tdSyncSidebarHeight(canvasEl) {
  if (!canvasEl) return null;
  var side = canvasEl.querySelector('.td-canvas-side');
  if (!side || !side.style) return null;
  // No independent scrollview (user request): the sidebar flows with the
  // main workspace scroll, so it takes NO height cap — just clear any
  // stale inline cap from an older build so the flow layout always wins
  // the cascade. The measured scroller is still returned so the resize
  // observer can watch it for shell-chrome changes (re-cushion + spine
  // re-layout); stacked layout (≤1180px) needs no measurement.
  side.style.maxHeight = '';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 1180px)').matches) {
    return null;
  }
  var m = tdFindCanvasScroller(canvasEl);
  return m && m.scroller ? m.scroller : null;
}

/* Scroll cushion: keep a full scrollport of bottom padding under the
   form. This is the REAL fix for "the sections slide down when I
   collapse one": the sticky CREATE bar (last child of the forms) pins
   at the viewport bottom while you're scrolled down, and collapsing a
   section shrinks the document — if the current scrollTop then exceeds
   the new max, the browser CLAMPS scrollTop (scroll clamping, not
   anchoring — overflow-anchor cannot prevent it), and every section
   appears to slide down around the pinned bar. The cushion keeps the
   document taller than the user's scroll position, so a collapse never
   clamps — the bound is h < clientHeight − 14 (a section as tall as the
   whole viewport could still clamp, but none approach that). vh is
   banned here (shell zoom trap), so the cushion is measured like the
   sidebar. */
function tdSyncScrollCushion(canvasEl) {
  if (!canvasEl) return;
  var forms = canvasEl.querySelector('.td-canvas-forms');
  if (!forms || !forms.style) return;
  var m = tdFindCanvasScroller(canvasEl);
  if (!m.vh) return;
  forms.style.paddingBottom = m.vh + 'px';
}

/** Map a required form field to its collapsible section selector. */
function tdRequiredSectionForField(field) {
  if (field === 'origin' || field === 'destination') return '#td-sec-where';
  if (field === 'activity') return '#td-sec-what';
  if (field === 'crew') return '#td-sec-who';
  if (field === 'startDate' || field === 'durationDays') return '#td-sec-when';
  return null;
}

/** True when the draft carries a start date/time that has already passed.
 *  Invalid/missing dates are NOT "past" — they are simply unfilled and are
 *  handled by the plain required-field rule. Used to keep the When section
 *  red + the Create/Update CTA disabled until a future start is picked
 *  (user request: a mandatory field in an invalid state is not complete). */
function tdWhenStartIsPast(state) {
  if (!state || !state.startDate) return false;
  var ms = Date.parse(state.startDate);
  return !isNaN(ms) && ms < Date.now();
}

/** List the active required fields still missing from state (same filled
 *  rules as tdRequiredComplete). A start date in the past is treated as
 *  missing: the section must be fixed before the trip can be created. */
function tdMissingRequiredFields(state) {
  var missing = [];
  if (!state) return missing;
  var req = tdGetActiveRequiredFields();
  for (var i = 0; i < req.length; i++) {
    var f = req[i];
    var v = state[f];
    var filled = f === 'durationDays' ? (typeof v === 'number' && v >= DURATION_MIN) : !!v;
    if (f === 'activity' && state.activity === 'custom' && !(state.customActivityName || '').trim()) {
      filled = false;
    }
    if (f === 'startDate' && tdWhenStartIsPast(state)) {
      filled = false;
    }
    if (!filled) missing.push(f);
  }
  return missing;
}

/** Toggle the amber .td-sec-needs-attention highlight on the sections that
 *  still hold missing required fields. No-op while attention is disabled
 *  (fresh roadmap, Custom, Reset). Runs on every completion refresh so the
 *  highlight clears the moment a field is filled. */
function tdRefreshRequiredAttention(canvasEl, state) {
  if (!canvasEl) return;
  var missing = tdAttentionEnabled ? tdMissingRequiredFields(state) : [];
  var missingSet = {};
  for (var i = 0; i < missing.length; i++) {
    var sec = tdRequiredSectionForField(missing[i]);
    if (sec) missingSet[sec] = true;
  }
  for (var j = 0; j < TD_FORM_SECTION_IDS.length; j++) {
    var secEl = canvasEl.querySelector(TD_FORM_SECTION_IDS[j]);
    if (!secEl || !secEl.classList) continue;
    secEl.classList.toggle('td-sec-needs-attention', !!missingSet[TD_FORM_SECTION_IDS[j]]);
  }
  // User request: a start date that has already passed turns the WHOLE
  // When section red (td-sec-past-start) — the mandatory When plan is in
  // an invalid state, so the section reads as not-completed until a
  // future start is picked (the red pill flag alone was easy to miss).
  var whenEl = canvasEl.querySelector('#td-sec-when');
  if (whenEl && whenEl.classList) {
    whenEl.classList.toggle('td-sec-past-start', tdWhenStartIsPast(state));
  }
}

/** Next-step callout (preset-first flow A1 → A2). Once the user picks a
 *  starting point (Surprise Me / suggested / Custom-reveal), the banner
 *  collapses and missing required sections expand + get the amber
 *  attention highlight. This callout makes the "what do I do now" step
 *  explicit: it lists the still-missing sections and marks the FIRST one
 *  with a pulsing .td-next-target ring + NEXT ↓ tag, so the eye lands
 *  exactly where to continue. Hides when everything is complete. Runs on
 *  every completion refresh (hooked at the top of tdRefreshCompletion). */
function tdRefreshNextStep(canvasEl, state) {
  if (!canvasEl) return;
  var callout = canvasEl.querySelector('#td-next-step');
  var textEl = canvasEl.querySelector('#td-next-step-text');
  var missingSecs = [];
  var missing = tdAttentionEnabled ? tdMissingRequiredFields(state) : [];
  for (var i = 0; i < missing.length; i++) {
    var sec = tdRequiredSectionForField(missing[i]);
    if (sec && missingSecs.indexOf(sec) === -1) missingSecs.push(sec);
  }
  // Mark the first visible missing section as the next target (skip
  // plugin-hidden sections like Who when adventureTeam is off).
  var firstTarget = null;
  for (var j = 0; j < missingSecs.length; j++) {
    var secEl = canvasEl.querySelector(missingSecs[j]);
    if (!secEl || (secEl.style && secEl.style.display === 'none')) continue;
    firstTarget = secEl;
    break;
  }
  for (var k = 0; k < TD_FORM_SECTION_IDS.length; k++) {
    var sEl = canvasEl.querySelector(TD_FORM_SECTION_IDS[k]);
    if (!sEl || !sEl.classList) continue;
    sEl.classList.toggle('td-next-target', sEl === firstTarget);
  }
  if (!callout || !textEl) return;
  if (!firstTarget) {
    // Idempotent — tdRefreshCompletion runs on every form change.
    if (callout.getAttribute('hidden') === null) callout.setAttribute('hidden', '');
    if (textEl.textContent) textEl.textContent = '';
    return;
  }
  // Label: "Next — fill Where, What" — name the still-missing sections so
  // the handoff is explicit, not just a generic nudge. Resolve each section
  // name from its i18n title key (deterministic, works in real DOM + tests)
  // rather than scraping the rendered header text.
  var SECTION_TITLE_KEYS = {
    '#td-sec-where': 'designer.where.title',
    '#td-sec-what': 'designer.what.title',
    '#td-sec-who': 'designer.who.title',
    '#td-sec-when': 'designer.when.title',
    '#td-sec-details': 'designer.details.title'
  };
  var names = [];
  for (var m = 0; m < missingSecs.length; m++) {
    var key = SECTION_TITLE_KEYS[missingSecs[m]];
    var name = key ? tdResolveBadgeText(key, '') : '';
    if (name && names.indexOf(name) === -1) names.push(name);
  }
  var label = tdResolveBadgeText('designer.nextstep.label',
    'Next — fill the highlighted sections');
  var text = names.length ? label + ': ' + names.join(', ') : label;
  // Idempotent write — tdRefreshCompletion runs on every form change;
  // avoid pointless live-region churn when nothing changed (mirrors the
  // sticky-hint guard below).
  if (textEl.textContent !== text) textEl.textContent = text;
  if (callout.getAttribute('hidden') !== null) callout.removeAttribute('hidden');
}

/** Compact crew summary for the Who section peek: "Alex · Sam +1".
 *  Resolves member ids through the crew roster (same store the Crew
 *  panel writes), so "__self__" renders as the explorer's name. */
function tdCrewPeekLabel(state) {
  if (!state || !state.crew) return '';
  var ids = String(state.crew).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!ids.length) return '';
  var members = tdReadCrewMembers();
  var byId = {};
  for (var i = 0; i < members.length; i++) byId[_tdMemberId(members[i])] = members[i];
  var names = [];
  for (var j = 0; j < ids.length; j++) {
    var m = byId[ids[j]];
    var name = (m && m.name) ? String(m.name).trim() : (ids[j] === '__self__' ? 'You' : ids[j]);
    if (name && names.indexOf(name) === -1) names.push(name);
  }
  if (names.length <= 2) return names.join(' + ');
  return names.slice(0, 2).join(' + ') + ' +' + (names.length - 2);
}

/** Fill each section header's compact peek (.td-sec-peek) with the values
 *  the user has selected so a collapsed section still communicates its
 *  content without expanding (e.g. "📍 Madrid ➔ Summit", "Hike · Mod").
 *  Sections with nothing selected show a muted "Not set". Runs on every
 *  completion refresh so peeks stay in lock-step with state. */
function tdRefreshSectionPeeks(canvasEl, state) {
  if (!canvasEl || !state) return;
  var notSet = tdResolveBadgeText('designer.sec.peek.notSet', 'Not set');
  // Plugin-hidden sections (What/Who) are display:none with their header —
  // skip them for consistency with the badge pass in tdRefreshCompletion.
  var hiddenPeeks = [];
  if (!tdIsPluginEnabled('activities')) hiddenPeeks.push('what');
  if (!tdIsPluginEnabled('adventureTeam')) hiddenPeeks.push('who');
  var setText = function (selector, text, optional) {
    var el = canvasEl.querySelector(selector);
    if (!el) return;
    // Required peeks fall back to the muted "Not set" hint in one write
    // (no intermediate empty DOM mutation); optional details stays silent.
    el.textContent = (text || (optional ? '' : notSet));
  };

  // Where — origin (+ destination when set). A loaded route takes over
  // the peek: the route name + stops read at a glance without expanding.
  var whereParts = [];
  if (state.routeId && state.routeName) {
    var rStops = Math.max(0, (state.destinations ? state.destinations.length : 0));
    whereParts.push('🗺️ ' + state.routeName + (rStops > 0 ? ' · ' + rStops + ' stops' : ''));
  } else {
    if (state.origin) whereParts.push(tdFormatLocation(state.originName || state.origin));
    if (state.destination) whereParts.push('➔ ' + tdFormatLocation(state.destination));
  }
  setText('[data-peek="where"]', whereParts.join(' '));

  // What — activity + intensity (custom uses the typed name).
  var whatText = '';
  if (state.activity) {
    var actLabel = state.activity === 'custom'
      ? ((state.customActivityName || '').trim() || 'Custom')
      : tdActivityChipLabel(state.activity);
    var intLabel = tdIntensityFor(state);
    whatText = actLabel + (intLabel ? ' · ' + intLabel.charAt(0).toUpperCase() + intLabel.slice(1) : '');
  }
  setText('[data-peek="what"]', whatText);

  // Who — crew names.
  setText('[data-peek="who"]', tdCrewPeekLabel(state));

  // When — start date + duration.
  var whenParts = [];
  if (state.startDate) whenParts.push(tdFormatDate(state.startDate));
  if (typeof state.durationDays === 'number' && state.durationDays >= DURATION_MIN) {
    whenParts.push(tdDurationLabel(state.durationDays));
  }
  setText('[data-peek="when"]', whenParts.join(' · '));

  // Details — trip name / distance / notes (optional: silent when empty;
  // its own badge already communicates the optional state).
  var detParts = [];
  if (state.tripName) detParts.push(state.tripName);
  if (typeof state.distance === 'number' && state.distance > 0) detParts.push(state.distance + ' km');
  if (state.notes) detParts.push('📝');
  setText('[data-peek="details"]', detParts.join(' · '), true);

  // Hidden plugin sections — leave their peek blank so no stale text lingers.
  for (var h = 0; h < hiddenPeeks.length; h++) {
    var hEl = canvasEl.querySelector('[data-peek="' + hiddenPeeks[h] + '"]');
    if (hEl) hEl.textContent = '';
  }
}

/** Defer the post-pick scroll until the presets-banner collapse (now an
 *  animated 0.3s height/opacity transition) + section-expand transition
 *  have settled — see tdRevealMissingRequired for why. */
var TD_MISSING_REVEAL_DELAY_MS = 340;

/** After a preset/Surprise pick: expand the sections whose required fields
 *  the preset did not fill, highlight them (amber), and scroll the first
 *  one into view. Filled sections stay collapsed — their values already
 *  landed in the Trip Summary card (A1 of the preset-first flow). */
function tdRevealMissingRequired(canvasEl, state) {
  if (!canvasEl) return;
  var missing = tdMissingRequiredFields(state);
  var missingSecs = [];
  for (var i = 0; i < missing.length; i++) {
    var sec = tdRequiredSectionForField(missing[i]);
    if (sec && missingSecs.indexOf(sec) === -1) missingSecs.push(sec);
  }
  var first = null;
  for (var j = 0; j < missingSecs.length; j++) {
    var secEl = canvasEl.querySelector(missingSecs[j]);
    // Skip plugin-hidden sections (e.g. Who when adventureTeam is off).
    if (!secEl || (secEl.style && secEl.style.display === 'none')) continue;
    secEl.classList.remove('collapsed');
    if (!first) first = secEl;
  }
  tdRefreshRequiredAttention(canvasEl, state);
  if (first) {
    // Defer the scroll+flash: every caller collapses the presets banner
    // synchronously right after this call (and the section body's
    // max-height transition is mid-flight). Waiting one tick means the
    // target position is computed against the final layout, so the
    // section lands at the top of the viewport instead of ~one
    // banner-height below it.
    setTimeout(function () {
      if (first && first.isConnected !== false) {
        tdScrollToMissingSection(first);
      }
    }, TD_MISSING_REVEAL_DELAY_MS);
  }
}

/** Scroll the first attention section into view + flash it. Honors
 *  prefers-reduced-motion (static 'auto' instead of 'smooth').
 *  Orphan-safe (mirrors handleResetClick): never mutates a node that has
 *  already been collected from the DOM mid-flash. */
function tdScrollToMissingSection(first) {
  if (!first || typeof first.scrollIntoView !== 'function') return;
  var reduced = !!(typeof window !== 'undefined' && window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  try {
    first.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  } catch (_) {
    try { first.scrollIntoView(); } catch (__) {}
  }
  first.classList.add('td-section-flash');
  setTimeout(function () {
    if (first && first.isConnected !== false && first.classList) {
      first.classList.remove('td-section-flash');
    }
  }, 1300);
}

/** Uppercase-first human label for a suggestion activity id ("hike" → "Hike"). */
function tdActivityChipLabel(activity) {
  if (!activity) return 'Trip';
  return activity.charAt(0).toUpperCase() + activity.slice(1);
}

/** Regenerate a suggested-chip description from the values that actually
 *  land on the chip (activity · duration · distance) instead of a static
 *  label. */
function tdSuggestedChipDesc(activity, durationDays, distance) {
  return tdActivityChipLabel(activity) + ' · ' + durationDays + 'd · ' + distance + 'km';
}

/** Nudge an archetype duration toward the user's average trip length while
 *  preserving the chips' spread (day trip < weekend < loop < expedition). */
function tdTuneSuggestionDuration(baseDuration, avgDuration) {
  if (typeof avgDuration !== 'number' || !isFinite(avgDuration) || avgDuration <= 0) return baseDuration;
  var tuned = Math.round(baseDuration + (avgDuration - 2) * 0.5);
  return Math.min(7, Math.max(1, tuned));
}

/** Round a km figure to the nearest 5 km (min 5) so chip labels stay tidy. */
function tdRoundDistanceKm(km) {
  if (typeof km !== 'number' || !isFinite(km) || km <= 0) return km;
  return Math.max(5, Math.round(km / 5) * 5);
}

/** Saved routes from localStorage as { name, distance } pairs ([] when none). */
/** Auto-generated saved-route names from unnamed waypoints — SavedRoutesPanel
 *  joins the first/last waypoint labels when a drawn route has no real name
 *  ("Waypoint 1 → Waypoint 2") — are junk as destination labels. They must
 *  never surface in the suggestion chips or the destination pill; real
 *  user-entered names ("Scenic River Trail") pass through untouched. */
function tdIsJunkWaypointName(name) {
  return typeof name === 'string' && /waypoint\s*\d/i.test(name);
}

function tdReadSavedSuggestionRoutes() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    var raw = window.localStorage.getItem('td_saved_routes');
    if (!raw) return [];
    var arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(function (r) { return r && r.name && !tdIsJunkWaypointName(r.name); })
      .map(function (r) {
        return {
          name: r.name,
          distance: (typeof r.distance === 'number' && r.distance > 0) ? r.distance : 0
        };
      });
  } catch (_) { return []; }
}

/** Favourite place names from localStorage ([] when none). */
function tdReadFavouriteSuggestionNames() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    var raw = window.localStorage.getItem('td_favourite_places');
    if (!raw) return [];
    var arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (p) { return p && p.name; }).map(function (p) { return p.name; });
  } catch (_) { return []; }
}

/** User request: wire a floating info popover over quick preset chips
 *  carrying [data-preset-info]. Shows destination, distance, duration,
 *  activity, crew + trip name on hover/focus. The popover is a single
 *  shared element appended to document.body with position:fixed — the
 *  banner's backdrop-filter creates a stacking context, so an absolutely
 *  positioned child could never escape it and would render behind the
 *  form sections below (user request: popover showed behind other
 *  elements). Fixed + body-level escapes every stacking context. */
var TD_PRESET_INFO_ICONS = [
  { label: 'Trip:', ico: '\u{1F6A9}' },
  { label: 'Destination:', ico: '\u{1F4CD}' },
  { label: 'Activity:', ico: '\u{1F97E}' },
  { label: 'Duration:', ico: '\u{23F1}\u{FE0F}' },
  { label: 'Distance:', ico: '\u{1F4CF}' },
  { label: 'Crew:', ico: '\u{1F465}' },
  { label: 'Pack:', ico: '\u{1F98E}' }
];

// data-preset-info is a \n-joined text blob ("Trip: X\nDestination: Y…").
// The popover re-renders it as escaped icon rows so it reads like a spec
// card instead of a raw dump (user request: break lines + add icons).
function _tdPopEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function tdRenderPresetInfoRows(info) {
  var html = '';
  // Split on literal backslash-n (the data attribute format) OR real
  // newlines (defensive — some callers may join with actual \n).
  var lines = String(info || '').split(/\\n|\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/\r/g, '');
    if (!line.trim()) continue;
    var ico = '\u2022';
    for (var k = 0; k < TD_PRESET_INFO_ICONS.length; k++) {
      if (line.indexOf(TD_PRESET_INFO_ICONS[k].label) === 0) { ico = TD_PRESET_INFO_ICONS[k].ico; break; }
    }
    html += '<div class="td-preset-popover-row"><span class="td-preset-popover-ico" aria-hidden="true">' + ico + '</span><span class="td-preset-popover-txt">' + _tdPopEsc(line) + '</span></div>';
  }
  return html;
}

function tdWirePresetPopovers(canvasEl) {
  var banner = canvasEl.querySelector('#td-presets-banner');
  if (!banner || banner.__tdPresetPopWired) return;
  // Build the shared popover element once.
  var pop = document.createElement('div');
  pop.className = 'td-preset-popover';
  pop.setAttribute('role', 'tooltip');
  pop.setAttribute('id', 'td-preset-popover');
  pop.innerHTML = '<div class="td-preset-popover-title"></div><div class="td-preset-popover-body"></div>';
  var popHost = null;
  try { popHost = (document.body || document.documentElement || document); } catch (_) {}
  if (!popHost || typeof popHost.appendChild !== 'function') return; // no host (tests/pre-load) — progressive enhancement
  banner.__tdPresetPopWired = true;
  popHost.appendChild(pop);
  var popTitle = typeof pop.querySelector === 'function' ? pop.querySelector('.td-preset-popover-title') : null;
  var popBody = typeof pop.querySelector === 'function' ? pop.querySelector('.td-preset-popover-body') : null;
  var hideTimer = null;

  function showFor(btn) {
    if (!btn) return;
    var info = typeof btn.getAttribute === 'function' ? btn.getAttribute('data-preset-info') : '';
    if (!info) return;
    var nameEl = typeof btn.querySelector === 'function' ? btn.querySelector('.pn') : null;
    if (popTitle) popTitle.textContent = (nameEl && nameEl.textContent) || 'Preset';
    if (popBody) popBody.innerHTML = tdRenderPresetInfoRows(info);
    // Position above the chip (or below if near the top edge) in VIEWPORT
    // coordinates (fixed positioning).
    var rect = btn.getBoundingClientRect();
    var vw = (typeof window !== 'undefined' && window.innerWidth) || 900;
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 700;
    var left = Math.max(8, Math.min(rect.left + rect.width / 2 - 90, vw - 208));
    pop.style.left = left + 'px';
    var above = rect.top > 140;
    pop.style.top = above ? 'auto' : (rect.bottom + 6) + 'px';
    pop.style.bottom = above ? (vh - rect.top + 6) + 'px' : 'auto';
    pop.classList.add('show');
  }
  function hide() {
    pop.classList.remove('show');
  }

  banner.addEventListener('mouseover', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (!btn) return;
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    showFor(btn);
  });
  banner.addEventListener('mouseout', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (!btn) return;
    hideTimer = setTimeout(hide, 120);
  });
  banner.addEventListener('focusin', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (btn) showFor(btn);
  });
  banner.addEventListener('focusout', function (ev) {
    var tgt = ev && ev.target;
    var btn = tgt && typeof tgt.closest === 'function' ? tgt.closest('[data-preset-info]') : null;
    if (btn) hide();
  });
}

/**
 * Populate the #td-suggested-presets container with compact AI-inspired trip
 * suggestion chips that fill the remaining horizontal space in the presets
 * banner. Each chip, on click, directly applies a rich preset (origin,
 * destination, activity, duration, crew, distance, tripName) to the form.
 * Uses tdReadTripHistory() to prioritize suggestions matching the user's
 * preferred activity — the user's top activity is always first.
 */
function tdRenderSuggestedPresets(canvasEl) {
  if (!canvasEl) return;
  var container = canvasEl.querySelector('#td-suggested-presets');
  if (!container) return;
  // Clear previous chips.
  container.innerHTML = '';

  // Define the 4 suggested trip presets (mirroring the Surprise Me modal data).
  // Destinations are NEVER archetype placeholders (user request): a chip
  // only ever carries a REAL place (saved route / favourite) filled below;
  // with none available the destination stays empty and the form is never
  // pre-filled with a made-up location. Same rule as crew — presets fill
  // trip structure (activity/duration/distance), never fabricated data.
  var suggestions = [
    { id: 'relax',   icon: '🏕️', name: 'Relaxing Getaway',  desc: 'Walk · 2d · 8km',  activity: 'walk',  durationDays: 2, crew: 'solo',  distance: 8,  packWeight: 5,  tripName: 'Relaxing Getaway' },
    { id: 'challenge', icon: '⛰️', name: 'Peak Challenge',     desc: 'Hike · 1d · 15km', activity: 'hike',  durationDays: 1, crew: 'solo',  distance: 15, packWeight: 10, tripName: 'Peak Challenge' },
    { id: 'scenic',  icon: '🏞️', name: 'Scenic Loop',        desc: 'Hike · 3d · 25km', activity: 'hike',  durationDays: 3, crew: 'solo',  distance: 25, packWeight: 8,  tripName: 'Scenic Loop' },
    { id: 'expedition', icon: '🥾', name: 'Expedition Lite',   desc: 'Hike · 5d · 50km', activity: 'hike',  durationDays: 5, crew: 'solo',  distance: 50, packWeight: 15, tripName: 'Expedition Lite' },
  ];

  // Quick presets are activity-aware (user request): with the activities
  // customization plugin ON, chips whose activity the user has disabled
  // (activity_<Label> === 'false') are dropped, and a chip for the user's
  // custom activity is offered when one is defined. With the plugin OFF
  // every archetype stays (unchanged behavior). Defensive: if every
  // archetype got filtered out, fall back to the full set so the row is
  // never empty (mirrors the inspiration widget's enable-all fallback).
  var availDefaults = ['walk', 'hike', 'run', 'cycle'];
  var allSuggestions = suggestions;
  suggestions = suggestions.filter(function (s) {
    return tdActivityAvailable(s.activity);
  });
  if (tdActivityAvailable('custom')) {
    var customDef = tdLoadCustomActivity();
    var customName = (customDef && (customDef.name || '').trim())
      || ((typeof window !== 'undefined' && window.localStorage)
        ? String(window.localStorage.getItem('customActivityName') || '').trim()
        : '')
      || 'Custom Activity';
    suggestions.push({
      id: 'custom-activity', icon: '✏️', name: customName,
      desc: customName + ' · 2d · 8km', activity: 'custom',
      durationDays: 2, crew: 'solo',
      distance: 8, packWeight: 5, tripName: customName
    });
  }
  if (suggestions.length === 0) suggestions = allSuggestions;

  // Reorder by relevance: the user's top activity comes first.
  var history = tdReadTripHistory();
  var favActivity = (history && history.topActivity) || '';
  if (favActivity) {
    suggestions.sort(function (a, b) {
      var aMatch = (a.activity === favActivity) ? 0 : 1;
      var bMatch = (b.activity === favActivity) ? 0 : 1;
      return aMatch - bMatch;
    });
  }

  // Personalize the chips with the user's saved context (user request):
  // destinations come from saved routes first, then favourite places,
  // falling back to each chip's archetype destination; durations are nudged
  // toward the user's average trip length; the user's common crew replaces
  // the hardcoded crews; and each description is regenerated from the
  // values that actually land on the chip. With no history, routes, or
  // favourites every chip renders exactly as before.
  var destPool = [];
  var savedRoutes = tdReadSavedSuggestionRoutes();
  for (var r = 0; r < savedRoutes.length; r++) destPool.push(savedRoutes[r]);
  var favouriteNames = tdReadFavouriteSuggestionNames();
  for (var f = 0; f < favouriteNames.length && destPool.length < suggestions.length; f++) {
    var dup = false;
    for (var d = 0; d < destPool.length; d++) {
      if (destPool[d].name === favouriteNames[f]) { dup = true; break; }
    }
    if (!dup) destPool.push({ name: favouriteNames[f], distance: 0 });
  }
  var personalCrew = (history && history.topCrew && history.topCrew !== 'solo') ? history.topCrew : null;
  for (var si = 0; si < suggestions.length; si++) {
    var sug = suggestions[si];
    // Exhaust the pool in order (never repeat a destination in one row);
    // chips past the pool carry NO destination — never an archetype
    // placeholder (user request: no fake destinations in suggested presets).
    var destPick = destPool[si] || null;
    sug.dest = destPick ? destPick.name : '';
    var tunedDur = (history && typeof history.avgDuration === 'number' && history.avgDuration > 0)
      ? tdTuneSuggestionDuration(sug.durationDays, history.avgDuration)
      : sug.durationDays;
    if (destPick && destPick.distance > 0) {
      // The saved route's own distance wins over the archetype figure.
      sug.distance = tdRoundDistanceKm(destPick.distance);
    } else if (tunedDur !== sug.durationDays) {
      // Scale the archetype distance with the tuned duration so the chip
      // stays internally consistent (per-day pace of the original figures).
      var pace = sug.durationDays > 0 ? sug.distance / sug.durationDays : 0;
      sug.distance = pace > 0 ? tdRoundDistanceKm(tunedDur * pace) : sug.distance;
    }
    if (personalCrew) sug.crew = personalCrew;
    sug.durationDays = tunedDur;
    if (sug.activity === 'custom') {
      // The custom-activity chip keeps the user's activity name in its
      // description (tdSuggestedChipDesc would collapse it to 'Custom').
      sug.desc = (sug.name || 'Custom Activity') + ' · ' + sug.durationDays + 'd · ' + sug.distance + 'km';
    } else {
      sug.desc = tdSuggestedChipDesc(sug.activity, sug.durationDays, sug.distance);
    }
  }

  // Get home origin for suggested trips.
  var userLoc = tdGetAvailableUserLocation();
  var homeOrigin = 'My Location';
  if (userLoc) {
    homeOrigin = userLoc.locationName || userLoc.name || 'My Location';
  }

  // Build and append each suggestion chip.
  for (var i = 0; i < suggestions.length; i++) {
    var s = suggestions[i];
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'td-preset td-suggested-preset';
    btn.setAttribute('data-suggested', s.id);

    // User request: info popover on each quick preset chip so the user
    // sees destination, distance, duration, activity, crew + the trip name
    // it will generate before picking. The data-attribute-driven popover
    // (tdWirePresetPopovers) renders it as icon rows; no native title —
    // the browser tooltip would duplicate it without icons or line breaks.
    var infoLines = [];
    if (s.tripName) infoLines.push('Trip: ' + s.tripName);
    if (s.dest) infoLines.push('Destination: ' + s.dest);
    else infoLines.push('Destination: (pick on map)');
    infoLines.push('Activity: ' + s.activity);
    infoLines.push('Duration: ' + s.durationDays + 'd');
    infoLines.push('Distance: ' + s.distance + 'km');
    if (s.crew) infoLines.push('Crew: ' + s.crew);
    if (s.packWeight) infoLines.push('Pack: ~' + s.packWeight + 'kg');
    // NOTE: join('\\n') produces LITERAL backslash-n (matches the static
    // chips' data-preset-info attributes). The popover splitter handles
    // both literal backslash-n and real newlines (tdRenderPresetInfoRows).
    var infoText = infoLines.join('\\n');
    btn.setAttribute('data-preset-info', infoText);
    btn.setAttribute('aria-describedby', 'td-preset-popover');

  var iconSpan = document.createElement('span');
  iconSpan.className = 'pi';
  iconSpan.setAttribute('aria-hidden', 'true');
  iconSpan.textContent = s.icon;
  btn.appendChild(iconSpan);

  var nameSpan = document.createElement('span');
  nameSpan.className = 'pn';
  nameSpan.textContent = s.name;
  btn.appendChild(nameSpan);

  var descSpan = document.createElement('span');
    descSpan.className = 'pd';
    descSpan.textContent = s.desc;
    btn.appendChild(descSpan);

    // Click handler: apply the suggested preset directly to the form.
    // Capture btn in the closure so each handler references its own button.
    btn.addEventListener('click', (function (suggest, homeOrigin, btnRef) {
      return function () {
        // Collapsed banner = no picking (same guard as the main presets).
        var banner = canvasEl.querySelector('#td-presets-banner');
        if (banner && banner.classList && banner.classList.contains('collapsed')) return;
        // Deactivate the currently active main preset button.
        var allPresets = canvasEl.querySelectorAll('#td-presets .td-preset[data-preset]');
        for (var p = 0; p < allPresets.length; p++) {
          allPresets[p].setAttribute('aria-pressed', 'false');
          allPresets[p].classList.remove('active');
        }

        // Activate the clicked suggestion chip, deactivate others.
        var allSuggested = canvasEl.querySelectorAll('#td-suggested-presets .td-preset');
        for (var ps = 0; ps < allSuggested.length; ps++) {
          tdSetActive(allSuggested[ps], false);
        }
        tdSetActive(btnRef, true);

        var state = tdGetState();
        // A suggested chip supplies an explicit trip name → auto-naming may
        // resume (Reset's blank-slate suppression ends here).
        tdAutoNameDisabled = false;
        state.activity = suggest.activity;
        // Destination is applied below — the origin pill is filled FIRST,
        // and the destination only when it's a real place (never an
        // auto-generated waypoint label like "Waypoint 1 → Waypoint 2").
        state.durationDays = suggest.durationDays;
        state.crew = suggest.crew;
        state.distance = suggest.distance;
        state.packWeight = suggest.packWeight || 0;
        state.tripName = suggest.tripName;

        // Attempt to fill origin from user's home location.
        if (homeOrigin && homeOrigin !== 'My Location') {
          state.origin = homeOrigin;
          var originPill = canvasEl.querySelector('#td-pill-origin-text');
          if (originPill) originPill.textContent = homeOrigin;
          var originInput = canvasEl.querySelector('#td-origin');
          if (originInput) originInput.value = homeOrigin;
        }

        // Set activity UI.
        var actBtns = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
        for (var a = 0; a < actBtns.length; a++) {
          var isMatch = actBtns[a].getAttribute('data-activity') === suggest.activity;
          actBtns[a].setAttribute('aria-checked', isMatch ? 'true' : 'false');
          actBtns[a].classList.toggle('active', isMatch);
        }

        // Set destination pill — only when the suggestion carries a REAL
        // destination (never an auto-generated waypoint label). Otherwise
        // the pill stays at its optional empty state and the destination
        // stays unset, so the trip preview can't claim "to Waypoint 1 → …".
        var realDest = (!tdIsJunkWaypointName(suggest.dest) && String(suggest.dest || '').trim())
          ? suggest.dest
          : '';
        state.destination = realDest;
        var destPill = canvasEl.querySelector('#td-pill-dest-text');
        if (destPill && realDest) destPill.textContent = realDest;
        var destInput = canvasEl.querySelector('#td-dest');
        if (destInput) destInput.value = realDest;

        // Set duration.
        if (typeof tdSetDuration === 'function') {
          tdSetDuration(canvasEl, suggest.durationDays);
        }

        // Set a smart start date for the preset (user request): day trip →
        // today at sunrise; weekend → Saturday at sunrise (or NOW on the
        // weekend); 3-day → Friday; 5-day → Monday.
        state.startSource = '';
        state.startDate = tdStartISOForPreset(suggest.durationDays);
        if (typeof tdRefreshWhenSummary === 'function') tdRefreshWhenSummary(canvasEl);

        // Set crew.
        if (typeof tdRenderCrewMembers === 'function') {
          tdRenderCrewMembers(canvasEl, suggest.crew);
        }

        // Set trip name and distance in the details section.
        var nameInput = canvasEl.querySelector('#td-trip-name');
        if (nameInput) nameInput.value = suggest.tripName || '';
        tdSetDistanceValue(canvasEl, suggest.distance || 0);

        // Set weather source to live.
        state.forecastSource = 'live';

        // Refresh completion and inspector. Suppress the amber flash — a
        // suggested-trip pick is prefilling, not a manual edit.
        tdSuppressFlash = true;
        if (typeof tdRefreshCompletion === 'function') {
          tdRefreshCompletion(canvasEl, state);
        }
        tdSuppressFlash = false;
        if (typeof tdScheduleInspectorRefresh === 'function') {
          tdScheduleInspectorRefresh(canvasEl);
        }
        // Preset-first: a suggested trip is a starting point — the values
        // land in state + the Trip Summary card, and any still-missing
        // required sections expand with an amber attention highlight so the
        // user knows exactly what to fill next (A1). The presets banner
        // steps aside (collapses) to give the form room.
        tdSetStartingPoint(canvasEl, true, { expand: [], attention: true });
        tdRevealMissingRequired(canvasEl, tdGetState());
        tdSetPresetsBanner(canvasEl, true);

        // Inline picked-preset label (replaces the confirmation toast,
        // which floated over the sticky CREATE TRIP bar).
        tdShowPickedPreset(canvasEl, suggest.name);
      };
    })(s, homeOrigin, btn));

    container.appendChild(btn);
  }

  // Show the suggested separator.
  var sep = canvasEl.querySelector('#td-suggested-sep');
  if (sep) sep.style.display = '';

  // Show the suggested container.
  container.style.display = '';
}

/**
 * Read the user's past trip logs and return an analysis of preferences.
 * Returns { topActivity, avgDuration, commonCrew } or null if no history.
 */
function tdReadTripHistory() {
  try {
    var raw = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem('trip_dialed_pastLogs_cache') : null;
    if (!raw) return null;
    var logs = JSON.parse(raw);
    if (!Array.isArray(logs) || !logs.length) return null;
    // Count activities
    var actCounts = {};
    var totalDays = 0;
    var crewCounts = {};
    for (var i = 0; i < logs.length; i++) {
      var l = logs[i];
      var act = (l && l.missionParams && l.missionParams.activity) || '';
      var days = (l && l.missionParams && typeof l.missionParams.durationDays === 'number') ? l.missionParams.durationDays : 0;
      var crew = (l && l.missionParams && l.missionParams.crew) || '';
      if (act) actCounts[act] = (actCounts[act] || 0) + 1;
      if (days > 0) totalDays += days;
      if (crew) crewCounts[crew] = (crewCounts[crew] || 0) + 1;
    }
    var topActivity = '';
    var topActCount = 0;
    for (var a in actCounts) {
      if (actCounts[a] > topActCount) { topActivity = a; topActCount = actCounts[a]; }
    }
    var avgDuration = logs.length > 0 ? Math.round(totalDays / logs.length) : 2;
    var topCrew = '';
    var topCrewCount = 0;
    for (var c in crewCounts) {
      if (crewCounts[c] > topCrewCount) { topCrew = c; topCrewCount = crewCounts[c]; }
    }
    return { topActivity: topActivity, avgDuration: avgDuration || 2, topCrew: topCrew || 'solo', tripCount: logs.length };
  } catch (_) { return null; }
}

/**
 * Detect if a string looks like GPS coordinates (e.g. "38.9839, -3.9304").
 * Returns true for raw lat/lon patterns; false for named locations.
 */
function tdLooksLikeCoords(str) {
  if (!str) return false;
  return /^-?\d{1,2}\.?\d*\s*,\s*-?\d{1,3}\.?\d*$/.test(String(str).trim());
}

/**
 * Canonical origin label for display (user request): when the start point
 * IS the user's own saved home location, show "My Location" instead of
 * raw coords or a reverse-geocoded town name. Otherwise mirror the pill
 * fallback chain — originName (non-coords) → origin (non-coords) →
 * 'My Location' for a coords-only value → '' when unset.
 */
function tdOriginLabel(state) {
  if (!state) return '';
  var val = state.origin || '';
  var m = null;
  if (tdLooksLikeCoords(val)) {
    m = String(val).trim().match(/^(-?\d{1,2}\.?\d*)\s*[,;\s]\s*(-?\d{1,3}\.?\d*)$/);
    if (m) {
      var lat = parseFloat(m[1]);
      var lon = parseFloat(m[2]);
      if (!isNaN(lat) && !isNaN(lon) && tdIsHomeCoords(lat, lon)) return 'My Location';
    }
  }
  if (state.originName && !tdLooksLikeCoords(state.originName)) return state.originName;
  if (val && !tdLooksLikeCoords(val)) return val;
  if (val) return 'My Location'; // coords only – friendly fallback
  return '';
}

// The user's own saved home coordinates, when available.
function tdHomeCoords() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem('user_location_coords');
    if (!raw) return null;
    var c = JSON.parse(raw);
    if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
  } catch (_) { /* best-effort */ }
  return null;
}

// True when `lat`/`lon` match the user's saved home location (within ~1km
// / 0.01°) — mirrors ActiveTripView._atHomeNameFor's tolerance so every
// surface agrees on what "the user's own location" means.
function tdIsHomeCoords(lat, lon) {
  var home = tdHomeCoords();
  return !!(home && Math.abs(home.lat - lat) < 0.01 && Math.abs(home.lon - lon) < 0.01);
}

/**
 * Helper: detect and return available user location object { lat, lon, name, locationName }
 * Reads window.userlocation, window.userLocation, window.__userLocation or localStorage.
 */
function tdGetAvailableUserLocation() {
  if (typeof window === 'undefined') return null;
  var loc = window.userlocation || window.userLocation || window.__userLocation;
  if (!loc && typeof localStorage !== 'undefined') {
    try {
      var raw = localStorage.getItem('userlocation') ||
                localStorage.getItem('user_location') ||
                localStorage.getItem('userLocation') ||
                localStorage.getItem('ul_user_location');
      // Also check the canonical location-store keys (set by dashboard geolocation flow).
      if (!raw) {
        var coordsRaw = localStorage.getItem('user_location_coords');
        var nameRaw = localStorage.getItem('user_location_name');
        if (coordsRaw) {
          try {
            var coords = JSON.parse(coordsRaw);
            if (coords && typeof coords.lat === 'number' && typeof coords.lon === 'number') {
              loc = { lat: coords.lat, lon: coords.lon, name: nameRaw || '', locationName: nameRaw || '' };
            }
          } catch (_) {}
        } else if (nameRaw) {
          loc = { name: nameRaw, locationName: nameRaw };
        }
      } else {
        if (raw.startsWith('{')) loc = JSON.parse(raw);
        else loc = { name: raw };
      }
    } catch (_) {}
  }
  if (!loc) return null;

  // Always prefer the canonical reverse-geocoded name if available,
  // even when coordinates came from a window global or legacy key.
  var _displayName = null;
  try {
    if (typeof localStorage !== 'undefined') {
      var cn = localStorage.getItem('user_location_name');
      if (cn && !tdLooksLikeCoords(cn)) _displayName = cn;
    }
  } catch (_) {}

  if (typeof loc === 'object') {
    var lat = loc.lat != null ? Number(loc.lat) : (loc.latitude != null ? Number(loc.latitude) : null);
    var lon = loc.lon != null ? Number(loc.lon) : (loc.lng != null ? Number(loc.lng) : (loc.longitude != null ? Number(loc.longitude) : null));
    var name = loc.name || loc.locationName || loc.city || loc.label || (lat != null && lon != null ? (lat.toFixed(4) + ', ' + lon.toFixed(4)) : '');
    // Prefer the canonical reverse-geocoded name over anything else.
    var finalName = _displayName || name;
    if (lat != null && lon != null) {
      return { lat: lat, lon: lon, name: finalName || (lat.toFixed(4) + ', ' + lon.toFixed(4)), locationName: finalName || (lat.toFixed(4) + ', ' + lon.toFixed(4)) };
    } else if (finalName) {
      return { name: finalName, locationName: finalName, lat: null, lon: null };
    }
  } else if (typeof loc === 'string' && loc.trim()) {
    return { name: _displayName || loc.trim(), locationName: _displayName || loc.trim(), lat: null, lon: null };
  }
  return null;
}

/** Haversine great-circle distance between two lat/lon points (in km). */
function tdComputeHaversineDistance(lat1, lon1, lat2, lon2) {
  var R = 6371; // Earth's mean radius in km
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Resolve the user's home location { lat, lon, name } | null.
 * Reads the canonical globalLocationStore (getHomeLocationFlat), falling
 * back to the legacy td_home_location localStorage shape. Never throws.
 */
function tdResolveHomeLocation() {
  var home = null;
  try {
    if (typeof window !== 'undefined' && window.globalLocationStore
        && typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
      home = window.globalLocationStore.getHomeLocationFlat();
    }
  } catch (_) { /* best-effort */ }
  if (!home && typeof window !== 'undefined' && window.localStorage) {
    try {
      var raw = window.localStorage.getItem('td_home_location');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.lat === 'number') {
          home = { lat: parsed.lat, lon: parsed.lon || parsed.lng, name: parsed.city || parsed.name || '' };
        }
      }
    } catch (_) { /* swallow */ }
  }
  return (home && typeof home.lat === 'number' && typeof home.lon === 'number') ? home : null;
}

/**
 * Best-known coordinates for the trip start (origin), as { lat, lon } | null.
 * Priority: picker-resolved originLat/Lon → originObj (set at prefill) →
 * raw "lat, lon" coords string. Used by both the home-match check and the
 * weather RPC payload so the fallback chain stays in one place.
 */
function tdResolveOriginCoords(state) {
  if (!state) return null;
  var lat = null, lon = null;
  if (typeof state.originLat === 'number') lat = state.originLat;
  if (typeof state.originLon === 'number') lon = state.originLon;
  if ((lat == null || lon == null) && state.originObj
      && typeof state.originObj.lat === 'number' && typeof state.originObj.lon === 'number') {
    lat = state.originObj.lat; lon = state.originObj.lon;
  }
  if ((lat == null || lon == null) && typeof state.origin === 'string') {
    var cm = state.origin.match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
    if (cm) { lat = parseFloat(cm[1]); lon = parseFloat(cm[2]); }
  }
  return (lat != null && lon != null) ? { lat: lat, lon: lon } : null;
}

/**
 * Does the trip's start (origin) match the user's home location?
 * Matches by exact name (case-insensitive) OR by coordinates within ~1 km
 * (haversine). Returns the home location object when matched, else null.
 */
function tdResolveHomeMatch(state) {
  if (!state || !state.origin) return null;
  var home = tdResolveHomeLocation();
  if (!home) return null;

  // Name match — exact, case-insensitive.
  var hName = String(home.name || '').trim().toLowerCase();
  var oName = String(state.originName || '').trim().toLowerCase();
  if (oName && hName && oName === hName) return home;

  // Coords match — within ~1 km counts as the same place.
  var coords = tdResolveOriginCoords(state);
  if (coords && tdComputeHaversineDistance(coords.lat, coords.lon, home.lat, home.lon) <= 1) return home;
  return null;
}

/**
 * Resolve the location payload for the weather RPC — honoring the
 * forecast-location dropdown (state.envForecastLoc) when the user picked
 * a destination or waypoint (user request: "the weather will be fetched
 * against that location").
 * Returns:
 *   - For origin (default): an object { lat, lon, name } when precise
 *     coordinates are known — preferring the user's home coordinates when
 *     the trip start matches the home location (so the forecast is correct
 *     even when origin is a bare label like "My Location" that the provider
 *     cannot geocode) — else the raw origin string (provider geocodes).
 *   - For destination/waypoints: the coords object when the field has
 *     resolved coordinates, else the display-name string.
 */
function tdResolveForecastLocation(state) {
  if (!state || !state.origin) return null;

  var locKey = tdEnvSelectedLocKey(state);
  if (locKey !== 'origin') {
    var payload = tdEnvLocPayload(state, locKey);
    if (payload) return payload;
    // Selected location no longer resolvable (cleared field) → fall back
    // to the origin chain below rather than returning null.
  }

  var homeMatch = tdResolveHomeMatch(state);
  if (homeMatch) {
    return { lat: homeMatch.lat, lon: homeMatch.lon, name: homeMatch.name || state.originName || 'Home' };
  }

  // Any known coords → send the object so the provider skips geocoding.
  var coords = tdResolveOriginCoords(state);
  if (coords) {
    return { lat: coords.lat, lon: coords.lon, name: state.originName || String(state.origin) };
  }
  return state.origin;
}

/**
 * Map a full normalized weather payload (client WeatherService shape:
 * { current: { temp, wind, ... }, days, sunrise, sunset, ... }) onto the
 * slim shape the Conditions Preview + forecast glance consume — the same
 * mapping the server's getCurrentWeather RPC produces, so the pre-fill and
 * the RPC path render identically.
 */
function tdMapWeatherToPreviewShape(data, locName) {
  if (!data || typeof data !== 'object') return null;
  var cur = (data.current && typeof data.current === 'object') ? data.current : {};
  if (typeof cur.temp !== 'number') return null;
  var firstDay = (data.days && data.days[0] && typeof data.days[0] === 'object') ? data.days[0] : {};
  return {
    location: data.location || locName || 'Current Location',
    dt: cur.dt || data.dt,
    temp: cur.temp,
    feel: cur.feel,
    wind: cur.wind,
    windDeg: cur.windDeg,
    humidity: cur.humidity,
    rain: cur.rain != null ? cur.rain : 0,
    uvi: cur.uvi,
    condition: cur.condition,
    clouds: cur.clouds,
    thermalIcon: cur.thermalIcon,
    // User request: the Conditions Preview card must know whether it holds
    // REAL or mock/demo data (the mock provider feeds this path when no
    // API key is configured — without the flag the card claimed "Live").
    // The WeatherService marks normalized demo payloads with isDemo.
    isDemo: !!(data.isDemo || data.demo || (cur.isDemo === true)),
    sunrise: data.sunrise || firstDay.sunrise,
    sunset: data.sunset || firstDay.sunset,
    moonrise: data.moonrise || firstDay.moonrise,
    moonset: data.moonset || firstDay.moonset,
    isNight: !!data.isNight,
    lastUpdatedRaw: data.lastUpdatedRaw || (cur.dt ? cur.dt * 1000 : Date.now()),
    lastUpdated: data.lastUpdated || 'N/A'
  };
}

/**
 * Pre-fill home weather for the Conditions Preview — synchronous, no RPC.
 * When the trip start is the user's home location, the app already knows
 * the exact home coords, and the home weather may already be cached:
 *   1. The client WeatherService keeps a warm in-memory TTL cache that the
 *      dashboard widgets populate whenever they fetch home weather.
 *   2. cachedRpc('getCurrentWeather') persists a previous fetch for the
 *      same coords in the shared AppCache (localStorage).
 * Reads both synchronously so the env card fills instantly; the RPC still
 * runs afterward to refresh. Returns the preview-shape payload or null.
 */
function tdPrefillHomeWeather(state) {
  if (typeof window === 'undefined') return null;
  var homeMatch = tdResolveHomeMatch(state);
  if (!homeMatch) return null;
  var locName = homeMatch.name || state.originName || 'Home';
  var locPayload = { lat: homeMatch.lat, lon: homeMatch.lon, name: locName };

  // 1) Shared AppCache FIRST — a previous getCurrentWeather RPC for these
  //    exact coords (earlier designer session, or the same fetch today).
  //    Pure synchronous localStorage read: zero network, never blocks.
  try {
    if (window.AppCache && typeof window.AppCache.get === 'function') {
      var cached = window.AppCache.get('getCurrentWeather', locPayload);
      if (cached && typeof cached === 'object' && typeof cached.temp === 'number') {
        return cached;
      }
    }
  } catch (_) { /* cache unavailable — continue */ }

  // 2) Warm client WeatherService cache (sync; same service the dashboard
  //    widgets use). forceRefresh=false so it only reads cached data — on a
  //    cold cache the provider may not short-circuit, so this stays last.
  try {
    if (window.__tdWeatherService && typeof window.__tdWeatherService.getWeatherData === 'function') {
      var clientData = window.__tdWeatherService.getWeatherData(locPayload, false, 'live');
      var shaped = tdMapWeatherToPreviewShape(clientData, locName);
      if (shaped) return shaped;
    }
  } catch (_) { /* provider unavailable in this env — fall through to RPC */ }
  return null;
}

// ─── P3.2 Debounce timer ─────────────────────────────────────────────────
let _tdInspectorTimer = null;
var INSPECTOR_DEBOUNCE_MS = 250;
// Location-stability gate for weather refetches (see tdScheduleForecastForLocation).
var _tdForecastStableTimer = null;
var _tdForecastPendingKey = null;
var FORECAST_LOCATION_STABILITY_MS = 900;
// Pill-anchored picker overlay state: each popover (📐 range + 📏 distance)
// owns its restore snapshot + re-anchor handler so the pill toggles can tell
// which popover is currently portaled to <body> (a true overlay above the
// sticky bar / shell chrome). See tdAnchorPopoverOver / tdRestoreOverlayPopover.
var _tdRangeOverlay = { restore: null, anchorHandler: null };
var _tdRecTipOverlay = { restore: null };
var _tdDistOverlay = { restore: null, anchorHandler: null };

/**
 * P1 PR-N — Minimal reactive state store for the Trip Designer form.
 * Wraps window.__tripDesignerState in a Proxy so every property write
 * fires change listeners — eliminating the need to manually call refresh
 * after every mutation. The Proxy only intercepts `set` operations
 * (property assignments like `state.origin = '...'`). Direct reads via
 * `state.origin` and bulk operations like `.push()` on arrays are NOT
 * intercepted, so array-level mutations (rare: only in the reverse-geocode
 * callback for extra destinations) still need an explicit refresh call.
 *
 * API:
 *   tdStateStore.get()       — returns the current state Proxy 
 *   tdStateStore.set(k, v)   — sets state[k] = v, emits 'change'
 *   tdStateStore.batch(obj)  — Object.assign(state, obj), emits 'change' once
 *   tdStateStore.reset()     — clears all fields to defaults, emits 'change'
 *   tdStateStore.onChange(fn) — subscribe; returns an unsubscribe function
 *   tdStateStore.off(fn)     — unsubscribe
 */
function tdSaveDraft(state, keyChanged, valChanged) {
  // Draft auto-save DISABLED (user request): the designer no longer
  // persists form state, so it always starts fresh. The state store
  // keeps calling this seam; re-enabling is a one-line change.
  if (!state || typeof window === 'undefined' || !window.localStorage) return;
  return;
}

function _createTdStateStore() {
  var _listeners = [];
  var _raw = null;
  var _proxy = null;  // cached Proxy instance, reused across get() calls

  function _ensureInitialized() {
    if (_raw) return;
    _raw = {
      origin: '',
      destination: '',
      activity: '',
      intensity: '',
      crew: '',
      startDate: '',
      startSource: '',
      durationDays: 0.1,
      durationSource: '',
      forecastSource: '',
      tripName: '',
      distance: 0,
      notes: '',
      completeFields: {},
    };
    if (typeof window !== 'undefined') {
      window.__tripDesignerState = _raw;
    }
  }

  var _emitting = false;
  function _emit() {
    if (_emitting) return;
    _emitting = true;
    for (var i = 0; i < _listeners.length; i++) {
      try { _listeners[i](_raw); } catch (_) { /* best-effort */ }
    }
    _emitting = false;
  }

  var _handler = {
    set: function (target, key, value) {
      var prev = target[key];
      target[key] = value;
      if (prev !== value && typeof window !== 'undefined' && window.__tdIsMounted && window.__tdAutoSaveDraft) {
        tdSaveDraft(target, key, value);
      }
      _emit();
      return true;
    },
    deleteProperty: function (target, key) {
      delete target[key];
      if (typeof window !== 'undefined' && window.__tdIsMounted && window.__tdAutoSaveDraft) {
        tdSaveDraft(target, key, undefined);
      }
      _emit();
      return true;
    },
  };

  var store = {
    get: function () {
      _ensureInitialized();
      // Return the cached Proxy, or create one. Caching ensures that
      // existing code holding a reference from a previous tdGetState()
      // call still gets mutation notifications (every set goes through
      // the same Proxy instance).
      if (_proxy) return _proxy;
      _proxy = new Proxy(_raw, _handler);
      return _proxy;
    },
    set: function (key, value) {
      _ensureInitialized();
      var prev = _raw[key];
      _raw[key] = value;
      if (prev !== value && typeof window !== 'undefined' && window.__tdIsMounted && window.__tdAutoSaveDraft) {
        tdSaveDraft(_raw, key, value);
      }
      _emit();
    },
    batch: function (updates) {
      _ensureInitialized();
      for (var k in updates) {
        if (Object.prototype.hasOwnProperty.call(updates, k)) {
          _raw[k] = updates[k];  // direct write, bypasses Proxy → no intermediate emissions
        }
      }
      if (typeof window !== 'undefined' && window.__tdIsMounted && window.__tdAutoSaveDraft) {
        tdSaveDraft(_raw);
      }
      _emit();  // single emission after all updates
    },
    reset: function () {
      _raw = null;
      _proxy = null;  // drop stale Proxy so next get() creates a fresh one
      _ensureInitialized();
      _emit();
    },
    onChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      _listeners.push(fn);
      return function () {
        var idx = _listeners.indexOf(fn);
        if (idx >= 0) _listeners.splice(idx, 1);
      };
    },
    off: function (fn) {
      var idx = _listeners.indexOf(fn);
      if (idx >= 0) _listeners.splice(idx, 1);
    },
  };

  // Expose on window so other modules (tests, rail, ActiveTripView)
  // can subscribe to state changes without coupling to this module.
  if (typeof window !== 'undefined') {
    window.tdStateStore = store;
  }

  return store;
}

var tdStateStore = _createTdStateStore();

/**
 * Backward-compatible accessor: returns the state object wrapped in a
 * Proxy so existing `state.xxx = yyy` mutations (used extensively across
 * the 55+ functions in this file) automatically fire change listeners
 * without any refactoring of call sites.
 *
 * The Proxy intercepts set/deleteProperty operations and emits change
 * events. Sub-object mutations (e.g. `state.destinations[0] = ...` and
 * `state.completeFields.foo = true`) are NOT proxied — those should use
 * tdStateStore.batch() or tdStateStore.set() for explicit notification.
 *
 * @returns {object}
 */
function tdGetState() {
  return tdStateStore.get();
}

// Defensive i18n resolver — mirrors DashboardView.applyI18n's flat-regex
// approach but only needs to cover the simple [data-i18n="key"] case (no
// nested children inside the data-i18n spans in this template). Kept local
// to the view so the template stays greppable + testable.
function tdApplyI18n(rootHtml, locale) {
  if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
  if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
  const dict = window.i18nDict;
  return rootHtml.replace(
    /<([a-z0-9]+)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
    function (_match, tag, attrsBefore, key, attrsAfter, inner) {
      const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
      return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
    }
  );
}

// ─── Completion helpers ─────────────────────────────────────────────────────

function tdRequiredComplete(state) {
  if (!state) return 0;
  let n = 0;
  for (const f of tdGetActiveRequiredFields()) {
    const v = state[f];
    let filled = f === 'durationDays' ? (typeof v === 'number' && v >= DURATION_MIN) : (!!v);
    // Custom activity MUST have a non-empty name (else the active-trip
    // briefing renders the generic "Custom activity" label instead of
    // the user's typed name — graceful but lossy).
    if (f === 'activity' && state.activity === 'custom' && !(state.customActivityName || '').trim()) {
      filled = false;
    }
    // A start in the past is NOT a filled mandatory field: the Create/
    // Update CTA stays disabled until the user picks a future start (the
    // save-time guard remains as defense in depth).
    if (f === 'startDate' && tdWhenStartIsPast(state)) {
      filled = false;
    }
    if (filled) n++;
  }
  return n;
}

function tdAllRequiredComplete(state) {
  return tdRequiredComplete(state) === tdGetActiveRequiredFields().length;
}

// ─── Mount ──────────────────────────────────────────────────────────────────

/**
 * Mount the Trip Designer 4-section form into the canvas slot. Idempotent.
 *
 * @param {Element} canvasEl - the #shell-canvas container
 * @param {object} [props]
 *   - props.locale ('en'|'es'): default detectLocale()
 *   - props.startDateOverride (string): seed the start-date input (tests)
 */
function globalMountTripDesignerView(canvasEl, props) {
    props = props || {};
    if (!canvasEl) return;

    // Fresh mount: auto-naming is always allowed again (a Reset may have
    // disabled it for the blank-slate pass; the next new trip must not
    // inherit that suppression).
    tdAutoNameDisabled = false;
    // Fresh mount: any preview-day selection belongs to a previous trip.
    _tdEnvPreviewDay = null;

    // Fresh-entry guarantee (user request): a "new trip" must always
    // mount with the compact roadmap — every section collapsed, no
    // leftover values from a previous trip. The ONLY pre-populated entry
    // is the Dashboard "Resume Draft" flow, which sets
    // window.__tdResumePending before flipping to 'designing'. Any other
    // mount (a mode change, or the direct re-mount fallback when the
    // mode is already 'designing') resets leftover state first so a
    // previous trip can never re-expand the roadmap.
    var resumePending = false;
    var inspirationPending = false;
    var editActivePending = false;
    if (typeof window !== 'undefined') {
      resumePending = !!window.__tdResumePending;
      window.__tdResumePending = false;
      // Inspiration "Create plan" prefill (user request): the Inspiration
      // widget writes a draft + sets this flag before flipping to
      // 'designing'. Consumed here so a later fresh mount never inherits it
      // (same pattern as __tdResumePending).
      inspirationPending = !!window.__tdInspirationDraft;
      window.__tdInspirationDraft = false;
      // Active Trip → "← Trip Designer" edit flow: the AT view sets this
      // before flipping to 'designing'. Consumed here so a later NEW-trip
      // mount never restores an old draft (same pattern as resume).
      editActivePending = !!window.__tdEditActivePending;
      window.__tdEditActivePending = false;
    }
    // Remember whether this mount is an edit of an existing trip so the
    // create handler can clear the packed checklist only for fresh creates.
    tdEditModeActive = editActivePending;
    if (!resumePending) {
      try { tdStateStore.reset(); } catch (_) {}
    }

    // Hide the left sidebar rail while the trip designer is active.
    var shellRail = document.getElementById('shell-rail');
    if (shellRail) shellRail.style.display = 'none';

    if (typeof window !== 'undefined') {
        window.__tdIsMounted = false;
        if (window.__tdAutoSaveDraft === undefined) window.__tdAutoSaveDraft = false;
    }

  // Clear dashboard hero from #shell-header (P2.12 split — defined in
  // DashboardView.mjs and exposed on window). Best-effort wrap in case
  // the helper module isn't loaded yet in a partial bootstrap state.
  try { window.globalClearShellHeader(); } catch (_) { /* best-effort */ }

  const locale = props.locale || 'en';
  // Store locale for tdResolveBadgeText + tdDurationLabel lookups.
  if (typeof window !== 'undefined') {
    window.__tripDesignerLocale = locale;
  }

  // Apply i18n first so the final innerHTML is locale-correct.
  let localized = tdApplyI18n(TRIPDESIGNER_TEMPLATE, locale);
  // Plugin-truthful first paint: the static templates hardcode the
  // 5-field baseline (hero ring + summary counter). Swap in the live
  // active-required total so a mount with Adventure Team / Activities off
  // never renders a wrong "/5" (tdRefreshCompletion re-syncs thereafter).
  var reqTotal = tdGetActiveRequiredFields().length;
  if (reqTotal !== 5) {
    localized = localized
      .replace('0 of 5 required fields complete', '0 of ' + reqTotal + ' required fields complete')
      // Hero ring initial paint (canonical HeroRing uses .hr-total; the
      // legacy fallback markup kept .td-hero-ring-total — cover both).
      .replace('>0<span class="hr-total">/5</span>', '>0<span class="hr-total">/' + reqTotal + '</span>')
      .replace('>0<span class="td-hero-ring-total">/5</span>', '>0<span class="td-hero-ring-total">/' + reqTotal + '</span>')
      .replace('0/5 required', '0/' + reqTotal + ' required');
  }
  canvasEl.innerHTML = localized;

  // Navigation transition (user request): entering the Trip Designer
  // derives its direction from the previous mode — deployed → back (slide
  // in from the left), dashboard → forward (slide in from the right).
  try {
    if (typeof window.globalAnimateCanvasEnter === 'function') {
      window.globalAnimateCanvasEnter();
    }
  } catch (_) { /* best-effort */ }

  // The inline canonical pickers (Trip Start Date/Time + Duration) are
  // The Start/End range picker is mounted lazily by tdWireRangePicker when
  // the 📐 pill is tapped — nothing to wire at mount time.

  if (typeof window.globalRenderScenarioBanners === 'function') {
    try {
      window.globalRenderScenarioBanners(canvasEl, '.designer-card', 'designing');
    } catch (_) { /* swallow — non-blocking */ }
  }

  // Read form state early so the start-date input can reflect a
  // pre-populated value (P2.10: Resume draft populates state before
  // mount fires).
  const state = tdGetState();

  // Prefill origin if userlocation is available and state.origin is empty
  if (state && !state.origin) {
    var userLoc = tdGetAvailableUserLocation();
    if (userLoc) {
      if (userLoc.lat != null && userLoc.lon != null) {
        // Set metadata BEFORE tdSetField so listeners see complete data.
        // Normalize raw full-precision coords to the canonical short form
        // (e.g. 38.9839, -3.9298) so downstream display sites never echo
        // 38.98396834577458,-3.929847980203057.
        state.originName = userLoc.name || userLoc.locationName;
        state.originObj = userLoc;
        tdSetField(canvasEl, 'origin', userLoc.lat.toFixed(4) + ',' + userLoc.lon.toFixed(4));
      } else if (userLoc.name) {
        state.originName = userLoc.name;
        state.originObj = userLoc;
        tdSetField(canvasEl, 'origin', userLoc.name);
      }
    } else if (typeof navigator !== 'undefined' && navigator.geolocation) {
      // Fallback: request browser GPS position if no stored location
      navigator.geolocation.getCurrentPosition(function (pos) {
        var lat = pos.coords.latitude;
        var lon = pos.coords.longitude;
        var curState = tdGetState();
        // Only fill if origin is still empty (user may have typed something)
        if (!curState.origin) {            curState.originName = 'My Location';
            curState.originObj = { lat: lat, lon: lon };
          tdSetField(canvasEl, 'origin', lat.toFixed(4) + ',' + lon.toFixed(4));
          // Persist coords immediately — the location name will be
          // persisted by tdSetField's reverse geocoding callback
          // once the RPC resolves (no setTimeout needed).
          try {
            var locObj = { lat: lat, lon: lon };
            if (typeof window !== 'undefined') window.userlocation = locObj;
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('userlocation', JSON.stringify(locObj));
            }
          } catch (_) {}
        }
      }, function () { /* user denied or unavailable — silent */ },
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 300000 });
    }
  }

  if (props && props.startDateOverride) {
    state.startSource = '';
    state.startDate = props.startDateOverride;
  }
  if (state && !state.startDate) {
    state.startDate = tdStartISOForSegment('now');
    // Highlight the NOW chip visually so the user sees the default selection.
    tdSetStartSegment(canvasEl, 'now');
    // Also highlight the default duration chip (Quick 2-3h).
    tdSetDuration(canvasEl, 0.1);
  }

  // Always-LIVE forecast source — no manual picker. Set on state + refresh UI.
  if (state && !state.forecastSource) {
    state.forecastSource = 'live';
    tdSetWeatherService('live');
  }

  // Plugin-driven section visibility (What hidden when the activities
  // plugin is off, Who when adventureTeam is off) — delegated to the
  // shared re-sync helper so mount and live plugin toggles stay in step.
  // refresh:false — mount runs its own authoritative completion refresh
  // later, after the fresh-trip activity clear below.
  tdSyncPluginSections(canvasEl, state, { refresh: false });
  // The What section always starts FRESH on a new trip (user request): NO
  // activity is pre-selected — neither a previous session's/draft's choice
  // (stale state singleton) nor a forced 'walk' default. The user picks
  // consciously (activity pills, preset chips, Surprise Me, AI) all AFTER
  // mount, so this clear is safe; the preset-first flow then highlights
  // What as a missing required field (A1) until one is chosen. The custom-
  // activity DEFINITION (name + intensity) is a persisted user preference
  // (user request): it survives Reset and new trips — the user can only
  // edit it via the ✏️ Custom pack panel. Restore it so the Custom opt
  // shows the saved name/intensity; only the *selection* starts blank.
  if (state) {
    state.activity = '';
    state.intensity = '';
    var savedCustom = tdLoadCustomActivity();
    state.customActivityName = (savedCustom && savedCustom.name) || '';
    state.customIntensity = (savedCustom && savedCustom.intensity) || '';
  }
  tdRenderCustomActivityOpt(canvasEl);
  // Inspiration "Create plan" prefill (user request): the Inspiration
  // widget wrote a draft + set window.__tdInspirationDraft. Hydrate the
  // full draft — INCLUDING activity/distance/trip name — unlike Resume,
  // which keeps the What section fresh by design. Runs after the
  // What-fresh clear so the restored activity survives the mount.
  if (inspirationPending) {
    try { tdHydrateInspirationDraft(canvasEl); } catch (_) {}
  }
  // Active Trip → "← Trip Designer" edit flow: restore the full deployed
  // draft — INCLUDING the What selection — and swap the deploy CTA to an
  // update action. Runs after the What-fresh clear so the restored
  // activity survives the mount (same pattern as the inspiration prefill).
  if (editActivePending) {
    try { tdHydrateEditDraft(canvasEl); } catch (_) {}
  }
  // No activity-opt aria sync needed here: activity is always blank after
  // the clear, so every option starts aria-checked="false" in the template
  // and the radio state is driven by tdWireWhat clicks / preset applies.
  // (Crew seeding for the hidden Who section happens inside
  // tdSyncPluginSections above.)

  // Subscribe to state changes for auto-refresh. Unsubscribe on unmount.
  var _unsub = tdStateStore.onChange(function () {
    tdScheduleInspectorRefresh(canvasEl);
    tdRefreshCompletion(canvasEl, tdGetState());
    // The When chips are derived read-only from state, so EVERY state
    // mutation (click, slider, preset, draft restore, Reset — current or
    // future write paths) re-syncs them here: each group always keeps
    // exactly one selected chip and can never drift to zero selection.
    tdSyncWhenChips(canvasEl);
  });
  canvasEl._tdStateUnsub = _unsub;

  // Plugin re-sync while mounted: the required-field count shown by the
  // completion ring / summary counter depends on plugin state, so toggling
  // Adventure Team / Activities (or a per-activity flag) elsewhere in the
  // app must refresh the designer immediately — not on the next form
  // interaction. Two seams: the app calls globalApplyPlugins() after every
  // plugin toggle (same-tab), and other tabs fire a storage event.
  // The wrap intentionally re-syncs on ANY plugin toggle while mounted:
  // it can't see which plugin changed (the storage listener scopes to
  // plugin_*/activity_*), and the refresh is cheap — don't narrow it.
  var _pluginStorageListener = function (e) {
    var k = (e && e.key) || '';
    if (k.indexOf('plugin_') === 0 || k.indexOf('activity_') === 0) {
      tdSyncPluginSections(canvasEl, tdGetState());
    }
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', _pluginStorageListener);
  }
  canvasEl._tdPluginStorageListener = _pluginStorageListener;
  if (typeof window !== 'undefined' && typeof window.globalApplyPlugins === 'function') {
    var _tdOrigApplyPlugins = window.globalApplyPlugins;
    var _tdWrappedApplyPlugins = function () {
      var r = _tdOrigApplyPlugins.apply(window, arguments);
      try { tdSyncPluginSections(canvasEl, tdGetState()); } catch (_) {}
      return r;
    };
    window.globalApplyPlugins = _tdWrappedApplyPlugins;
    canvasEl._tdApplyPluginsWrap = { original: _tdOrigApplyPlugins, wrapped: _tdWrappedApplyPlugins };
  }

  // Wire all interactive controls.
  tdWireHeader(canvasEl);

  tdWireWhere(canvasEl);
  tdWireWhat(canvasEl);
  tdWireWho(canvasEl);
  tdRenumberSections(canvasEl);
  tdWireWhen(canvasEl);
  tdWireDetails(canvasEl);
  // Wire section header clicks (chevron ▾ toggles collapse/expand).
  tdWireSectionHeaders(canvasEl);
  // Wire Trip Summary row clicks (tap to expand form sections).
  tdWireSummaryRowClicks(canvasEl);


      // shows the compact roadmap (all sections collapsed) or the expanded
      // form for an in-progress draft. The mount auto-seeds defaults
      // (activity blank, crew 'solo', 'now' startDate, auto-generated
      // tripName 'Outing', home-location origin coords) that must NOT count
      // as user work — only explicit choices expand the roadmap.
      var hasFormContent = tdHasFormContent(tdGetState());
      tdSetStartingPoint(canvasEl, hasFormContent,
        hasFormContent ? { expand: TD_FORM_SECTION_IDS.slice() } : undefined);

  // Mark as mounted synchronously — the DOM is wired and ready.
  if (typeof window !== 'undefined') {
    window.__tdIsMounted = true;
    window.__tdAutoSaveDraft = true;
  }

  // Vertical roadmap spine: stretch the rail to the step-number badge
  // centers, and keep it glued to them as sections expand/collapse or
  // plugins hide/show (a ResizeObserver on the forms host catches every
  // layout change — no manual hook points to maintain).
  tdLayoutSpine(canvasEl);
  // Cap the inspector sidebar to the canvas's real height (JS-measured —
  // see tdSyncSidebarHeight; vh is banned under the shell's zoom trap).
  var tdSideScroller = tdSyncSidebarHeight(canvasEl);
  // Scroll cushion: a viewport-sized bottom pad keeps collapsing sections
  // from clamping the canvas scroll (see tdSyncScrollCushion).
  tdSyncScrollCushion(canvasEl);
  if (typeof ResizeObserver === 'function' && !canvasEl._tdSpineObserver) {
    try {
      var spineFormsHost = canvasEl.querySelector('.td-canvas-forms');
      if (spineFormsHost) {
        canvasEl._tdSpineObserver = new ResizeObserver(function () {
          tdLayoutSpine(canvasEl);
          tdSyncSidebarHeight(canvasEl);
          tdSyncScrollCushion(canvasEl);
        });
        canvasEl._tdSpineObserver.observe(spineFormsHost);
        // Watch the canvas scroller too — shell chrome (topbar/header/
        // footer) changing resizes it, which must re-cap the sidebar +
        // re-cushion the form.
        if (tdSideScroller && typeof tdSideScroller.nodeType === 'number' && tdSideScroller.nodeType === 1) {
          canvasEl._tdSpineObserver.observe(tdSideScroller);
        }
      }
    } catch (_) { /* best-effort — a failed observer just leaves the rail
                     at its CSS default (height 0 = hidden) */ }
  }

  // Defer heavy init (localStorage reads, draft restoration, preset loading)
  // so the page renders first without freezing.
  setTimeout(function () {
    // Always exactly one selected chip per When group, derived read-only
    // from state (NOW for a fresh plan; the matching preset or CUSTOM for
    // a restored draft — tdSetStartSegment would clobber a restored
    // startDate, so the chips are synced without mutating state here).
    if (state) {
      tdSyncWhenChips(canvasEl);
      tdRefreshWhenSummary(canvasEl);
    }

    // Recreate extra destination pills from a restored draft.
    if (state && state.destinations && state.destinations.length > 0) {
      var savedDests = state.destinations.slice();
      state.destinations = [];
      for (var di = 0; di < savedDests.length; di++) {
        tdAddExtraDestination(canvasEl);
      }
      // Restore the original values (tdAddExtraDestination pushes empty strings).
      state.destinations = savedDests;
      tdRenderLocationPills(canvasEl, state);
    }

    // Recompute completion state + reflect it in the strip + CREATE button.
    tdRefreshCompletion(canvasEl, state);

    // Filter presets to hide activity-specific ones when the activity is off.
    tdFilterPresets(canvasEl);

    // Populate suggested AI trip chips in the presets banner.
    tdRenderSuggestedPresets(canvasEl);

    // Wire the presets banner collapse/expand toggle.
    var presetToggle = canvasEl.querySelector('#td-presets-toggle');
    if (presetToggle) {
      presetToggle.addEventListener('click', function () { tdTogglePresetsBanner(canvasEl); });
      presetToggle.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tdTogglePresetsBanner(canvasEl); }
      });
    }
    // User request: info popover on quick preset chips. Hover/focus any chip
    // carrying [data-preset-info] → show a floating card with destination,
    // km, duration, activity, crew + the trip name it will generate.
    tdWirePresetPopovers(canvasEl);
    // Whole-component toggle (collapsed only): when the banner is collapsed,
    // tapping ANYWHERE on the card — padding and gaps included — re-expands
    // it. Exclusions: the header row (owns its own clicks), the Next-step
    // callout (status text pointing at the sections, not a toggle) and ANY
    // button — a preset-chip click already collapses the banner synchronously
    // in the pick flow, and the bubbled event must not re-expand it.
    var presetBanner = canvasEl.querySelector('#td-presets-banner');
    if (presetBanner) {
      presetBanner.addEventListener('click', function (e) {
        if (!presetBanner.classList.contains('collapsed')) return;
        if (e.target && e.target.closest && e.target.closest('button, #td-presets-toggle, #td-next-step')) return;
        tdTogglePresetsBanner(canvasEl);
      });
    }

    // Fresh plan: the Quick Presets banner IS the starting-point gate —
    // keep it expanded so the choices (preset / custom / surprise me) are
    // visible (ignore any persisted collapsed state). A restored draft
    // keeps the persisted banner preference.
    var hasDraftContent = false;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var rawDraft = window.localStorage.getItem(DESIGNER_DRAFT_KEY);
        if (rawDraft) {
          var parsedDraft = JSON.parse(rawDraft);
          if (parsedDraft && (parsedDraft.destination || parsedDraft.origin || parsedDraft.activity || parsedDraft.notes || (typeof parsedDraft.distance === 'number' && parsedDraft.distance > 0) || tdHasFormContent(parsedDraft))) {
            hasDraftContent = true;
          }
        }
      }
    } catch (_) {}

    if (hasFormContent || hasDraftContent || tdHasFormContent(tdGetState())) {
      tdRestorePresetsBannerState(canvasEl);
    } else {
      tdSetPresetsBanner(canvasEl, false);
      // Entry attention: on a fresh plan the Quick Presets banner IS the
      // starting-point gate — pulse it once the expand transition settles
      // so the user's eye lands on the choices. No scroll (fresh mounts at
      // the top; the Reset path keeps its scroll-to-top via the default).
      var flashDelay = (typeof window !== 'undefined' && typeof window.TD_PRESETS_ENTRY_FLASH_DELAY_MS === 'number')
        ? window.TD_PRESETS_ENTRY_FLASH_DELAY_MS
        : (typeof globalThis !== 'undefined' && typeof globalThis.TD_PRESETS_ENTRY_FLASH_DELAY_MS === 'number'
            ? globalThis.TD_PRESETS_ENTRY_FLASH_DELAY_MS
            : (typeof TD_PRESETS_ENTRY_FLASH_DELAY_MS !== 'undefined' ? TD_PRESETS_ENTRY_FLASH_DELAY_MS : 450));
      canvasEl._tdEntryFlashTimer = setTimeout(function () {
        canvasEl._tdEntryFlashTimer = null;
        tdFlashPresetsBanner(canvasEl, { scroll: false });
      }, flashDelay);
      // The '👇 Start here' overlay floats above the banner while the gate
      // is active; auto-dismiss it after a few seconds (Reset re-arms).
      tdArmGateHintDismiss(canvasEl);
    }

    // Last-preset auto-restore removed (user request): the designer always
    // starts blank. Clear the stale key from older sessions so it can't be
    // mistaken for live state.
    try { if (typeof localStorage !== 'undefined') { localStorage.removeItem('td_last_preset'); } } catch (_) {}

    // Preset-first: a fresh plan keeps the compact roadmap — every section
    // stays collapsed until the user picks a starting point (Custom expands
    // all; a preset/Surprise reveals only the still-missing required
    // sections). Drafts already expanded synchronously in tdSetStartingPoint
    // at mount, so nothing re-expands here.

    // Refresh inspector (handles canvas-side map + env preview)
    tdScheduleInspectorRefresh(canvasEl);
  }, 0);
}




// Compute next-Friday 06:00 local ISO (without seconds) for the start input.
function tdDefaultStartISO() {
  try {
    const now = new Date();
    const day = now.getDay(); // 0 Sun .. 6 Sat
    let add = (5 - day + 7) % 7; // days until Friday
    if (add === 0) add = 7;     // always at least 1 week out
    const friday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add, 6, 0, 0, 0);
    const pad = function (n) { return String(n).padStart(2, '0'); };
    return friday.getFullYear() + '-' + pad(friday.getMonth() + 1) + '-' + pad(friday.getDate()) +
      'T' + pad(friday.getHours()) + ':' + pad(friday.getMinutes());
  } catch (_) {
    return '2026-08-14T06:00';
  }
}

// ─── Header wiring ──────────────────────────────────────────────────────────

function tdWireHeader(canvasEl) {
  // Back to Dashboard — close inspector + flip mode.
  const backBtn = canvasEl.querySelector('#td-btn-back');
  if (backBtn && typeof backBtn.addEventListener === 'function') {
    backBtn.addEventListener('click', function () {
      tdInspectorClose();
      if (typeof window !== 'undefined' && window.globalShellMode &&
          typeof window.globalShellMode.set === 'function') {
        try { window.globalShellMode.set('dashboard'); } catch (_) {}
      }
    });
  }
  // Reset — rendered in the sticky deploy bar head (the previous hosts —
  // the ⋯ more-menu #td-more-clear slot and the canvas-header — are gone;
  // the pinned Create Trip bar is the canonical Reset entry point).
  // 2-step confirm via handleResetClick: first click arms the amber
  // confirm mode, second click within the window wipes form + draft.
  var resetBtn = canvasEl.querySelector('#td-btn-reset');
  if (resetBtn && typeof resetBtn.addEventListener === 'function') {
    resetBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (typeof handleResetClick === 'function') handleResetClick(canvasEl, resetBtn);
    });
  }
  // CREATE TRIP — P3.2: stores a trip draft + shows success toast.
  var createHandler = function () {
    const state = tdGetState();
    if (!tdAllRequiredComplete(state)) return; // disabled guard
    // Past-start guard (user request): a trip can never be created OR
    // updated with a start date/time before now. The quick-segment chips
    // already clamp to now+5min (tdStartISOForSegment) and the range
    // picker clamps on confirm (tdApplyInlineRange), but the edit-restore
    // of a stale deployed draft (tdHydrateEditDraft) can carry a past
    // startDate — this save-time guard is the single choke point so every
    // input path hits the same rule. Blocking (not clamping) is
    // deliberate: silently shifting the start time would hide the stale
    // trip the deprecated banner warned about.
    var startMs = Date.parse(state.startDate || '');
    if (isNaN(startMs) || startMs < Date.now()) {
      if (typeof window !== 'undefined' && window.globalShowToast &&
          typeof window.globalShowToast === 'function') {
        try {
          window.globalShowToast(tdResolveBadgeText('designer.when.pastStart',
            '\u23F0 Pick a start date and time in the future — a trip can\'t start in the past.'), 'warning');
        } catch (_) {}
      }
      return;
    }
    // Fresh-trip gear reset (user request): a NEW trip always starts
    // unpacked — the checklist from a previous trip (leftover after a
    // discard/finish that predates the teardown fix, or a dashboard-shared
    // pack) must not reload into the new trip. An EDIT of an existing trip
    // preserves the pack the user already made. The deployed-mount then
    // seeds the empty checklist (key absent → fresh baseline).
    if (typeof window !== 'undefined' && window.localStorage && !tdEditModeActive) {
      try {
        window.localStorage.removeItem('td_gear_checklist');
        window.localStorage.removeItem('td_gear_used_state');
        window.localStorage.removeItem('gear_checklist_state');
      } catch (_) {}
    }
    // Persist the trip so ActiveTripView can render it — the active-trip
    // view builds from this key (ActiveTripView AT_DRAFT_KEY). This is a
    // functional trip handoff, NOT the draft auto-save (which stays
    // disabled — the designer still always starts fresh on mount).
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        var draft = {
          origin: state.origin,
          originName: state.originName || '',
          tripName: state.tripName || '',
          notes: state.notes || '',
          destination: state.destination || '',
          destinationName: state.destinationName || '',
          destinations: state.destinations || [],
          // Loaded-route reference (id + name) so ActiveTripView and the
          // gear surfaces can attribute the trip to a saved route without
          // re-reading the WHERE chain (which is hidden while loaded).
          routeId: state.routeId || '',
          routeName: state.routeName || '',
          activity: state.activity,
          intensity: state.intensity || '',
          // Custom activity sidecar fields — only meaningful when
          // activity === 'custom', but always included for shape
          // stability so consumers can check draft.customActivityName
          // without an `in` check.
          customActivityName: state.customActivityName || '',
          customIntensity: state.customIntensity || '',
          crew: state.crew,
          startDate: state.startDate,
          durationDays: state.durationDays,
          forecastSource: state.forecastSource,
          // Details goals: distance + pack weight ride along so ActiveTripView
          // and the gear surfaces can compare planned vs actual (schema is
          // looseObj — additive keys are safe).
          distance: state.distance || 0,
          packWeight: state.packWeight || 0,
          savedAt: new Date().toISOString(),
        };
        window.localStorage.setItem(DESIGNER_DRAFT_KEY, JSON.stringify(draft));
        // Phase 136 — persist trip to MongoDB for cross-device sync
        try { window.API && window.API.rpc('saveTripDraft', 'active', draft).catch(function(){}); } catch (_) {}
      } catch (_) { /* quota exceeded — non-critical */ }
    }
    // Show success toast if available.
    if (typeof window !== 'undefined' && window.globalShowToast &&
        typeof window.globalShowToast === 'function') {
      try {
        // Sub-day drafts store durationDays as a fraction of a day (0.1d /
        // 0.25d) — render those as hours ("6h") instead of "0.1d" so the
        // handoff toast reads naturally (user request).
        var durNum = Number(state.durationDays);
        var durLabel = (!isFinite(durNum) || durNum <= 0)
          ? '1d'
          : (durNum < 1 ? Math.max(1, Math.round(durNum * 24)) + 'h' : durNum + 'd');
        var deployMsg = tdResolveBadgeText('designer.deploy.toast',
          'Trip saved! Review weather conditions and pack gear to get trail-ready — {activity} in {origin}, {duration}')
          .replace('{activity}', state.activity || 'Adventure')
          .replace('{origin}', tdOriginLabel(state) || state.origin || 'the wild')
          .replace('{duration}', durLabel);
        window.globalShowToast(deployMsg, 'success');
      } catch (_) {}
      // Post-create handoff: the toast announces the trip is ready and the
      // mode flip below is the REAL navigation — deployed mode mounts
      // ActiveTripView, which reads DESIGNER_DRAFT_KEY. The "Opening your
      // trip" phrasing primes the user for the view swap so the transition
      // doesn't read as "the form vanished".
    }
    // Flip to deployed mode (cyan).
    if (typeof window !== 'undefined' && window.globalShellMode &&
        typeof window.globalShellMode.set === 'function') {
      try { window.globalShellMode.set('deployed'); } catch (_) {}
    }
  };

  const createBtn = canvasEl.querySelector('#td-btn-create');
  if (createBtn && typeof createBtn.addEventListener === 'function') {
    createBtn.addEventListener('click', createHandler);
  }
  // Wire sticky deploy button to the same handler.
  var stickyBtn = canvasEl.querySelector('#td-btn-deploy-sticky');
  if (stickyBtn && typeof stickyBtn.addEventListener === 'function') {
    stickyBtn.addEventListener('click', createHandler);
  }
  // ── Sticky deploy bar: pin toggle (persisted td_sticky_deploy) ──
  // Default ON (pinned to the viewport bottom). Unpinning keeps the bar
  // at the bottom of the form (it scrolls with the page) — CREATE TRIP
  // always remains reachable, so the toggle changes behavior, not
  // availability. State is re-applied on every mount.
  var stickyBar = canvasEl.querySelector('#td-sticky-deploy');
  var stickyPin = canvasEl.querySelector('#td-sticky-pin');
  function tdStickyIsPinned() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem(TD_STICKY_DEPLOY_KEY);
        return raw === null ? true : raw !== 'false';
      }
    } catch (_) {}
    return true;
  }
  function tdApplyStickyPinState(bar, pin) {
    var on = tdStickyIsPinned();
    if (bar) bar.classList.toggle('td-sticky-off', !on);
    if (pin) pin.setAttribute('aria-pressed', on ? 'true' : 'false');
    return on;
  }
  tdApplyStickyPinState(stickyBar, stickyPin);
  if (stickyPin && typeof stickyPin.addEventListener === 'function') {
    stickyPin.addEventListener('click', function () {
      var on = !tdStickyIsPinned();
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(TD_STICKY_DEPLOY_KEY, on ? 'true' : 'false');
        }
      } catch (_) {}
      tdApplyStickyPinState(stickyBar, stickyPin);
      // Pin/unpin feedback is the bar's own position + the pin's
      // aria-pressed state — no toast (toasts float over this bar).
    });
  }
  // P3.3: Quick presets — select one + fill form from preset data.
  const presets = canvasEl.querySelectorAll('#td-presets .td-preset');
  for (let i = 0; i < presets.length; i++) {
    presets[i].addEventListener('click', function () {
      // Collapsed banner = no picking: the chip strip is hidden, but the
      // buttons can still receive keyboard focus, so guard the handler too.
      var banner = canvasEl.querySelector('#td-presets-banner');
      if (banner && banner.classList && banner.classList.contains('collapsed')) return;
      var presetId = presets[i].getAttribute('data-preset');
      if (presetId === 'ai') {
        // Surprise Me is a BASE-plugin feature (always on, enabled by
        // default) — the Discovery extension is no longer required, so no
        // plugin guard here (previously gated on plugin_discovery).
        if (typeof window.__tdOpenSurpriseModal === 'function') {
          window.__tdOpenSurpriseModal();
        }
        return;
      }
      // Single-select across BOTH groups: clear every main preset AND every
      // suggested chip (picking Custom must also drop a suggested pick).
      for (let j = 0; j < presets.length; j++) {
        presets[j].setAttribute('aria-pressed', 'false');
        presets[j].classList.remove('active');
      }
      tdClearSuggestedSelection(canvasEl);
      presets[i].setAttribute('aria-pressed', 'true');
      presets[i].classList.add('active');
      // Apply preset values to the form.
      tdApplyPreset(canvasEl, presetId);
  // Preset-first: choosing Custom reveals the roadmap and expands ALL
  // sections (full manual control — approved flow, A3). The presets
  // banner steps aside (collapses) so the form gets the room.
  if (presetId === 'custom') {
    tdSetStartingPoint(canvasEl, true, {
      expand: TD_FORM_SECTION_IDS.slice(),
      attention: false
    });
    tdSetPresetsBanner(canvasEl, true);
    tdShowPickedPreset(canvasEl, tdResolveBadgeText('designer.preset.custom', 'Custom'));
  }
      tdRenumberSections(canvasEl);
    });
  }

  // Quick presets collapse / expand toggle
  const presetsToggle = canvasEl.querySelector('#td-presets-toggle');
  const presetsSection = canvasEl.querySelector('#td-presets-section');
  const presetsHeader = canvasEl.querySelector('#td-presets-header');

  // Restore persisted collapsed state from previous session.
  var wasCollapsed = false;
  try { if (typeof localStorage !== 'undefined') wasCollapsed = localStorage.getItem('td_presets_collapsed') === '1'; } catch (_) {}
  if (wasCollapsed && presetsSection) {
    presetsSection.classList.add('collapsed');
    if (presetsToggle) presetsToggle.setAttribute('aria-checked', 'false');
  }

  if (presetsSection && (presetsToggle || presetsHeader)) {
    const doToggle = function (e) {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      const isCollapsed = presetsSection.classList.toggle('collapsed');
      if (presetsToggle) presetsToggle.setAttribute('aria-checked', isCollapsed ? 'false' : 'true');
      // Persist the collapsed state across sessions.
      try { if (typeof localStorage !== 'undefined') localStorage.setItem('td_presets_collapsed', isCollapsed ? '1' : '0'); } catch (_) {}
    };
    if (presetsToggle) presetsToggle.addEventListener('click', doToggle);
    if (presetsHeader) {
      presetsHeader.addEventListener('click', function (e) {
        if (e && e.target && typeof e.target.closest === 'function' && e.target.closest('#td-presets-toggle')) return;
        doToggle(e);
      });
    }
  }
  tdSetupAiModal(canvasEl);

}

// ─── Section 1: Where ───────────────────────────────────────────────────────

function tdOpenLocationPicker(canvasEl, field) {
  if (!canvasEl) return;
  var target = field || 'origin';
  _tdPickerField = target;
  var panel = document.getElementById('td-picker-panel');
  if (!panel) return;

  // Tear down any previous instance + surface before re-rendering.
  if (_tdPickerApi && typeof _tdPickerApi.destroy === 'function') {
    try { _tdPickerApi.destroy(); } catch (_) {}
    _tdPickerApi = null;
  }

  // Render the canonical SetLocationPicker surface (owns header, input,
  // validation, chips, map preview, and apply action) inside the drawer.
  panel.innerHTML = '<div class="td-location-picker-body">' + _tdBuildLocationPickerHtml(target) + '</div>';
  panel.hidden = false;
  // Trigger CSS transition by forcing layout then adding .open.
  void panel.offsetWidth;
  panel.classList.add('open');

  _tdInitLocationPicker(canvasEl, target);

  // Escape closes the drawer (bound once; the component's own Escape
  // handling on the input/map stays scoped to those controls).
  if (!_tdPickerEscapeBound) {
    _tdPickerEscapeBound = true;
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && _tdPickerField) { tdCloseLocationPicker(); }
    });
  }
}

/** Close the picker panel. */
function tdCloseLocationPicker() {
  var panel = document.getElementById('td-picker-panel');
  if (panel) { panel.classList.remove('open'); }
  // Remove panel after transition completes.
  setTimeout(function () {
    if (panel && !panel.classList.contains('open')) { panel.hidden = true; }
  }, 350);
  // Release the canonical picker instance (rescues the shared map modal).
  if (_tdPickerApi && typeof _tdPickerApi.destroy === 'function') {
    try { _tdPickerApi.destroy(); } catch (_) {}
    _tdPickerApi = null;
  }
  _tdPickerField = null;
}

/** Render the location pills to reflect current state values. */
function tdRenderLocationPills(canvasEl, state) {
  if (!canvasEl || !state) return;
  var pillOrigin = canvasEl.querySelector('#td-pill-origin');
  var pillDest = canvasEl.querySelector('#td-pill-dest');
  var originText = canvasEl.querySelector('#td-pill-origin-text');
  var destText = canvasEl.querySelector('#td-pill-dest-text');
  if (pillOrigin && originText) {
    var display = tdOriginLabel(state);

    if (display && display.length > 0) {
      originText.textContent = display.length > 28 ? display.substring(0, 27) + '…' : display;
      pillOrigin.classList.add('filled');
    } else {
      originText.textContent = tdResolveBadgeText('designer.where.origin.empty', 'Set start point');
      pillOrigin.classList.remove('filled');
    }
  }

  if (pillDest && destText) {
    var dVal = state.destination || '';
    var dDisplay = '';
    if (state.destinationName && !tdLooksLikeCoords(state.destinationName)) dDisplay = state.destinationName;
    else if (dVal && !tdLooksLikeCoords(dVal)) dDisplay = dVal;
    else if (dVal) dDisplay = 'Pinned location';  // coords only – show friendly fallback

    if (dDisplay && dDisplay.length > 0) {
      destText.textContent = dDisplay.length > 28 ? dDisplay.substring(0, 27) + '…' : dDisplay;
      pillDest.classList.add('filled');
    } else {
      destText.textContent = tdResolveBadgeText('designer.where.dest.empty', 'Add end point (optional)');
      pillDest.classList.remove('filled');
    }
  }

  // ── Extra destination pills (state.destinations array) ────────────────
  var extraContainer = canvasEl.querySelector('#td-extra-dests');
  if (extraContainer && state.destinations && state.destinations.length > 0) {
    var extraPills = extraContainer.querySelectorAll('.td-location-pill-extra');
    for (var ep = 0; ep < extraPills.length; ep++) {
      var epIdx = ep;
      var epText = extraPills[ep].querySelector('.td-pill-text');
      var epInput = extraPills[ep].querySelector('input[type="hidden"]');
      if (!epText) continue;
      var epVal = state.destinations[epIdx] || (epInput ? epInput.value : '') || '';
      var epDisplay = epVal;
      // Check if there's a cached name for this extra destination.
      var nameKey = 'destination-' + (epIdx + 1) + 'Name';
      if (state[nameKey] && !tdLooksLikeCoords(state[nameKey])) epDisplay = state[nameKey];
      else if (epVal && !tdLooksLikeCoords(epVal)) epDisplay = epVal;
      else if (!epVal) epDisplay = '';

      if (epDisplay && epDisplay.length > 0) {
        epText.textContent = epDisplay.length > 22 ? epDisplay.substring(0, 21) + '…' : epDisplay;
        extraPills[ep].classList.add('filled');
      } else {
        epText.textContent = tdResolveBadgeText('designer.where.stop.empty', 'Stop {n}').replace('{n}', String(epIdx + 1));
        extraPills[ep].classList.remove('filled');
      }
    }
  }
}

/** Add an extra destination stop to the list. */
function tdAddExtraDestination(canvasEl) {
  if (!canvasEl) return;
  var container = canvasEl.querySelector('#td-extra-dests');
  if (!container) return;
  // Count existing stop pills to derive the next stop number. Some hosts
  // (test sandboxes) keep the child list under ._children instead of the
  // standard .children — count whichever is present.
  var childCount = (container.children && container.children.length) || (container._children && container._children.length) || 0;
  var idx = childCount + 1;
  var destId = 'td-dest-extra-' + idx;
  var pill = document.createElement('div');
  pill.className = 'td-location-pill td-location-pill-extra';
  pill.setAttribute('data-field', 'destination-' + idx);
  pill.setAttribute('tabindex', '0');
  pill.setAttribute('role', 'button');
  var stopLabel = tdResolveBadgeText('designer.where.stop.empty', 'Stop {n}').replace('{n}', String(idx));
  var removeStopLabel = tdResolveBadgeText('designer.where.stop.remove', 'Remove stop');
  pill.innerHTML =
    '<span class="td-pill-ico" aria-hidden="true">⚑</span>' +
    '<span class="td-pill-text">' + stopLabel + '</span>' +
    '<button type="button" class="td-pill-remove" aria-label="' + removeStopLabel + '" data-remove="' + destId + '">✕</button>' +
    '<span class="td-pill-arrow" aria-hidden="true">▸</span>' +
    '<input type="hidden" id="' + destId + '" />';
  container.appendChild(pill);

  // Wire the pill click to open picker. The handler reads data-field
  // dynamically so tdRenumberExtraDestinations doesn't need to rebind.
  pill.addEventListener('click', function (ev) {
    if (ev.target && typeof ev.target.closest === 'function' && ev.target.closest('.td-pill-remove')) return;
    var field = pill.getAttribute('data-field');
    tdOpenLocationPicker(canvasEl, field);
  });

  // Wire the remove button. Defensive: some hosts (test sandboxes) may
  // expose created elements without a full querySelector surface.
  var removeBtn = (pill && typeof pill.querySelector === 'function') ? pill.querySelector('.td-pill-remove') : null;
  if (removeBtn) {
    removeBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      pill.remove();
      tdRenumberExtraDestinations(canvasEl);
      // Removing a stop invalidates the Conditions Preview's selected
      // forecast location (a cleared 'destination-N' key must not linger)
      // — refresh the env card so the dropdown + weather follow the new
      // stop list (user report: preview not updated after clearing a
      // destination).
      if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
    });
  }

  // Track extra destinations in state.
  var state = tdGetState();
  if (!state.destinations) state.destinations = [];
  state.destinations.push('');

  // Render the new pill immediately so it shows the correct placeholder.
  tdRenderLocationPills(canvasEl, state);
}

/** Renumber extra destination pills after removal. */
function tdRenumberExtraDestinations(canvasEl) {
  if (!canvasEl) return;
  var container = canvasEl.querySelector('#td-extra-dests');
  if (!container) return;
  var pills = container.querySelectorAll('.td-location-pill-extra');
  var state = tdGetState();
  var newDests = [];
  for (var i = 0; i < pills.length; i++) {
    var num = i + 1;
    var textEl = pills[i].querySelector('.td-pill-text');
    if (textEl) textEl.textContent = tdResolveBadgeText('designer.where.stop.empty', 'Stop {n}').replace('{n}', String(num));
    pills[i].setAttribute('data-field', 'destination-' + num);
    var input = pills[i].querySelector('input[type="hidden"]');
    if (input) {
      input.id = 'td-dest-extra-' + num;
      newDests.push(input.value || '');
    }
    var remBtn = pills[i].querySelector('.td-pill-remove');
    if (remBtn) remBtn.setAttribute('data-remove', 'td-dest-extra-' + num);
    // The click handler on the pill reads data-field dynamically,
    // so we only need to update the attribute — no onclick reassignment.
  }
  if (state) state.destinations = newDests;
}
/* ── P2 — Extracted sub-handlers from tdWireWhere ──────────────── */
function tdWireLocationPills(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();

  // Origin pill: tap to open picker.
  var originPill = canvasEl.querySelector('#td-pill-origin');
  if (originPill) {
    originPill.setAttribute('aria-label', tdResolveBadgeText('designer.where.origin.aria', 'Set origin location'));
    originPill.addEventListener('click', function () {
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'origin');
    });
    originPill.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'origin');
      }
    });
  }

  // Pencil edit affordance on the FILLED origin pill (mockup pattern):
  // taps open the same origin picker. It is aria-hidden + tabindex=-1
  // (mouse/touch-only hint — the pill is the keyboard control), so only
  // the click path is wired. stopPropagation so the pill's own click
  // handler (which would also open the picker) doesn't double-fire.
  var originEdit = canvasEl.querySelector('#td-pill-origin-edit');
  if (originEdit) {
    originEdit.setAttribute('aria-label', tdResolveBadgeText('designer.where.origin.edit', 'Edit starting point'));
    originEdit.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'origin');
    });
  }

  // Destination pill pencil: same edit affordance as the origin pill —
  // hidden until the pill holds a value, then right-aligned. Also
  // aria-hidden + tabindex=-1 (mouse/touch-only hint; the pill is the
  // keyboard control), so only the click path is wired, with
  // stopPropagation so the pill's own click doesn't double-open.
  var destEdit = canvasEl.querySelector('#td-pill-dest-edit');
  if (destEdit) {
    destEdit.setAttribute('aria-label', tdResolveBadgeText('designer.where.dest.edit', 'Edit destination'));
    destEdit.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
    });
  }

  // Destination pill clear (user request): ✕ on a filled pill removes the
  // end point. Same mouse/touch-only convention as the pencil — hidden
  // until filled, stopPropagation so the pill's open-picker click doesn't
  // fire. Clearing resets the field + coords and re-renders the pills, the
  // Conditions Preview (its location dropdown self-heals the selection),
  // and the completion state.
  var destClear = canvasEl.querySelector('#td-pill-dest-clear');
  if (destClear) {
    destClear.setAttribute('aria-label', tdResolveBadgeText('designer.where.dest.clear', 'Clear end point'));
    destClear.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      var st = tdGetState();
      if (st) {
        st.destination = '';
        st.destinationName = '';
        st.destinationLat = null;
        st.destinationLon = null;
      }
      if (typeof tdRenderLocationPills === 'function') tdRenderLocationPills(canvasEl, st);
      if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(canvasEl, st);
      if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
      if (typeof globalShowToast === 'function') {
        globalShowToast(tdResolveBadgeText('designer.where.dest.cleared', 'End point cleared'), 'info');
      }
    });
  }

  // Destination pill: tap to open picker. The ✕ clear button sits inside
  // the pill — clicks on it must not bubble into the open-picker handler
  // (the clear handler above already stopPropagation'd, but guard the
  // closest() check for belt-and-suspenders like the extra-stop pills).
  var destPill = canvasEl.querySelector('#td-pill-dest');
  if (destPill) {
    destPill.setAttribute('aria-label', tdResolveBadgeText('designer.where.dest.aria', 'Set end point'));
    destPill.addEventListener('click', function (ev) {
      if (ev && ev.target && typeof ev.target.closest === 'function'
        && ev.target.closest('.td-pill-clear')) return;
      if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
    });
    destPill.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (typeof tdOpenLocationPicker === 'function') tdOpenLocationPicker(canvasEl, 'destination');
      }
    });
  }

  // Render initial state from any pre-populated values.
  tdRenderLocationPills(canvasEl, tdGetState());
}

function tdWireAddStop(canvasEl) {
  var addStopBtn = canvasEl.querySelector('#td-add-stop');
  if (addStopBtn) {
    addStopBtn.addEventListener('click', function () {
      // Add-stop flow (user request): the trigger opens the Set-stop
      // location picker for the NEXT stop slot instead of appending an
      // empty pill. The pill only materializes once a valid location is
      // confirmed (tdSetField creates it on apply), so the WHERE section
      // never shows a dangling empty stop.
      var container = canvasEl.querySelector('#td-extra-dests');
      var childCount = (container && ((container.children && container.children.length) || (container._children && container._children.length) || 0)) || 0;
      tdOpenLocationPicker(canvasEl, 'destination-' + (childCount + 1));
    });
  }
}

function tdAutoDetectOrigin(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();
  if (state.origin) return;
  var userLocName = (typeof window !== 'undefined' && window.__userLastLocationName) || '';
  if (!userLocName && typeof window !== 'undefined' && window.userLocationName) userLocName = window.userLocationName;
  if (!userLocName && typeof localStorage !== 'undefined') {
    try { userLocName = localStorage.getItem('ul_user_location_name') || ''; } catch (_) {}
  }
  var userLocCoords = '';
  if (!userLocName && typeof localStorage !== 'undefined') {
    try { userLocCoords = localStorage.getItem('ul_user_location') || ''; } catch (_) {}
  }
  var userLoc = userLocName || userLocCoords;
  if (userLoc) {
    tdSetField(canvasEl, 'origin', userLoc);
  }
}

function tdWireWhere(canvasEl) {
  if (!canvasEl) return;
  tdWireLocationPills(canvasEl);
  tdWireAddStop(canvasEl);
  tdWireRouteBar(canvasEl);
  tdAutoDetectOrigin(canvasEl);
}

// ─── Saved-route loading (WHERE section) ─────────────────────────────────
// The WHERE section's Route bar (mockup: trip_designer_where_route_pill_mockup.html)
// loads a saved route into the trip: origin = first waypoint, stops =
// middle waypoints, end point = last. While a route is loaded the pills
// chain is hidden — the applied chip carries the details (start → end ·
// stops · km) and the Route details card in .td-canvas-side confirms it.
// The picker is a LIGHT list in the side column (user decision: NOT the
// full SavedRoutesPanel mount) reading via window.SavedRoutesPanel.getRoutes()
// with a localStorage fallback (same canonical td_saved_routes key) for
// isolated test sandboxes. "Create a new route" and per-row ✎ escalate to
// the full MapPanel via globalRightInspector.mountPanel (drill-in).

/** Read the saved-routes store. Prefers the panel's public getRoutes()
 *  (single source of truth, same parser); falls back to reading the
 *  canonical td_saved_routes key directly (shape-identical) so the
 *  designer works in contexts where the panel isn't mounted. */
function tdReadSavedRoutes() {
  if (typeof window !== 'undefined' && window.SavedRoutesPanel
      && typeof window.SavedRoutesPanel.getRoutes === 'function') {
    try { return window.SavedRoutesPanel.getRoutes() || []; } catch (_) { return []; }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      var raw = localStorage.getItem('td_saved_routes');
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    }
  } catch (_) {}
  return [];
}

/** Display label for a route waypoint — prefers the saved name, falls
 *  back to compact coords (mirrors the location pills' display logic). */
function tdRouteWaypointLabel(wp) {
  if (!wp) return '';
  if (wp.name && String(wp.name).trim() && !tdLooksLikeCoords(String(wp.name))) return String(wp.name).trim();
  if (typeof wp.lat === 'number' && typeof wp.lon === 'number') {
    return wp.lat.toFixed(3) + ', ' + wp.lon.toFixed(3);
  }
  return '';
}

/** Local activity meta for saved routes (SavedRoutesPanel keeps its own
 *  private table; a tiny mirror avoids coupling the designer to it). */
var TD_ROUTE_ACTIVITY_META = {
  hiking:  { ico: '🥾', label: 'Hike' },
  walking: { ico: '🚶', label: 'Walk' },
  running: { ico: '🏃', label: 'Run' },
  cycling: { ico: '🚴', label: 'Cycle' },
  bike:    { ico: '🚴', label: 'Cycle' }
};

function tdRouteActivityMeta(act) {
  return TD_ROUTE_ACTIVITY_META[act] || TD_ROUTE_ACTIVITY_META.hiking;
}

/** Pull real per-point elevations from a saved route's GeoJSON geometry
 *  (z-value on each coordinate). Returns [] when the route has none —
 *  callers must never fabricate a profile from thin air.
 *  Delegates to the shared js/elevation-profile.mjs helper. */
function tdExtractElevationPoints(route) {
  if (typeof window !== 'undefined' && window.ElevationProfile
      && typeof window.ElevationProfile.extractPoints === 'function') {
    return window.ElevationProfile.extractPoints(route);
  }
  return [];
}

/** Real-elevation 10-bar sparkline: bars are sampled from the route's
 *  actual elevation profile (routeFeature geometry z-values), so the
 *  picker list mirrors the true shape of the climb. Returns '' when the
 *  route has no per-point elevation data — never random/fabricated bars.
 *  Pure string, no DOM side effects. */
function tdBuildRouteSparkline(route) {
  var pts = tdExtractElevationPoints(route);
  if (!pts || pts.length < 2) return '';
  // Shared sampling (js/elevation-profile.mjs) — same bar math the
  // SavedRoutesPanel uses; only the CSS classes are local.
  var sampled;
  if (typeof window !== 'undefined' && window.ElevationProfile
      && typeof window.ElevationProfile.sampleBars === 'function') {
    sampled = window.ElevationProfile.sampleBars(pts, 10);
  } else {
    sampled = [];
  }
  if (!sampled.length) return '';
  var bars = '';
  for (var b = 0; b < sampled.length; b++) {
    bars += '<span class="td-route-spark-bar" style="height:' + (3 + Math.round(sampled[b].norm * 11)) + 'px"></span>';
  }
  return '<span class="td-route-spark" aria-hidden="true">' + bars + '</span>';
}

/** Build one picker row: icon + name + ✎ (open in map), meta line
 *  (activity badge · distance · duration · stops), sparkline. */
function tdBuildRouteRow(route) {
  if (!route) return '';
  var meta = tdRouteActivityMeta(route.activity);
  var wps = route.waypoints || [];
  var stops = Math.max(0, wps.length - 2);
  var name = String(route.name || 'Untitled Route');
  var dist = ((typeof route.distance === 'number' && !isNaN(route.distance)) ? route.distance : 0).toFixed(1) + ' km';
  var dur = (typeof route.duration === 'number' && !isNaN(route.duration)) ? tdFormatDuration(route.duration) : '—';
  var escId = tdEscapeHtml(String(route.id || ''));
  var escName = tdEscapeHtml(name);
  return '<div class="td-route-row" role="option" data-route-id="' + escId + '" tabindex="0" aria-selected="false">' +
    '<div class="td-route-row-top">' +
      '<span class="td-route-row-ico" aria-hidden="true">' + meta.ico + '</span>' +
      '<span class="td-route-row-name">' + escName + '</span>' +
      '<button type="button" class="td-route-row-edit" data-route-id="' + escId + '" aria-label="' + tdEscapeHtml(tdResolveBadgeText('designer.routePicker.editAria', 'Open route in map')) + '" title="' + tdEscapeHtml(tdResolveBadgeText('designer.routePicker.editTitle', 'Edit route on map')) + '">✎</button>' +
    '</div>' +
    '<div class="td-route-row-meta">' +
      '<span class="td-route-row-badge">' + meta.label + '</span>' +
      '<span class="td-route-row-stat">' + dist + '</span>' +
      '<span class="td-route-row-sep" aria-hidden="true">·</span>' +
      '<span class="td-route-row-stat">' + dur + '</span>' +
      '<span class="td-route-row-sep" aria-hidden="true">·</span>' +
      '<span class="td-route-row-stat">' + stops + ' ' + tdResolveBadgeText('designer.routePicker.stops', 'stops') + '</span>' +
    '</div>' +
    tdBuildRouteSparkline(route) +
  '</div>';
}

/** Render the light route list into the picker card, filtered by the
 *  search query. Re-reads storage on EVERY render so routes created or
 *  edited elsewhere always appear (fresh-read contract). */
function tdRenderRouteList(canvasEl, query) {
  if (!canvasEl) return;
  var list = canvasEl.querySelector('#td-route-list');
  var empty = canvasEl.querySelector('#td-route-picker-empty');
  if (!list) return;
  var routes = tdReadSavedRoutes();
  query = (query || '').trim().toLowerCase();
  var filtered = [];
  for (var i = 0; i < routes.length; i++) {
    var r = routes[i];
    if (!query || String(r.name || '').toLowerCase().indexOf(query) !== -1) filtered.push(r);
  }
  if (filtered.length === 0) {
    list.innerHTML = '';
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;
  var html = '';
  for (var j = 0; j < filtered.length; j++) html += tdBuildRouteRow(filtered[j]);
  list.innerHTML = html;
  tdMarkRouteSelected(canvasEl);
}

/** Highlight the currently selected row + enable the Use footer button. */
function tdMarkRouteSelected(canvasEl) {
  if (!canvasEl) return;
  var rows = canvasEl.querySelectorAll('#td-route-list .td-route-row');
  var sel = canvasEl._tdSelectedRouteId;
  for (var i = 0; i < rows.length; i++) {
    var on = rows[i].getAttribute('data-route-id') === sel;
    rows[i].classList.toggle('selected', on);
    rows[i].setAttribute('aria-selected', on ? 'true' : 'false');
  }
  var useBtn = canvasEl.querySelector('#td-route-use');
  if (useBtn) useBtn.disabled = !sel;
}

/** Open the route picker RIGHT-PANEL drawer + render the list. Mirrors
 *  tdOpenLocationPicker: unhide, force a reflow so the CSS transform
 *  transition plays, then add .open (translateX(100%) → 0). Escape is
 *  bound once and closes the drawer while it is open. */
function tdOpenRoutePicker(canvasEl) {
  if (!canvasEl) return;
  var picker = canvasEl.querySelector('#td-route-picker');
  if (!picker) return;
  picker.hidden = false;
  void picker.offsetWidth;
  picker.classList.add('open');
  var search = canvasEl.querySelector('#td-route-search');
  if (search) {
    search.value = '';
    if (typeof search.focus === 'function') { try { search.focus(); } catch (_) {} }
  }
  tdRenderRouteList(canvasEl, '');
  if (!_tdRoutePickerEscapeBound) {
    _tdRoutePickerEscapeBound = true;
    // Bound once for the page's lifetime; the closure keeps the designer's
    // canvasEl. Safe here because the shell canvas NODE persists across
    // designer remounts (innerHTML is swapped, the node is not), so the
    // captured element stays the live drawer host. Mirrors the location
    // picker's bound-once Escape pattern.
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        var p = canvasEl && canvasEl.querySelector ? canvasEl.querySelector('#td-route-picker') : null;
        if (p && p.classList.contains('open')) tdCloseRoutePicker(canvasEl);
      }
    });
  }
}

/** Close the route picker drawer (slide out, then hide after the
 *  350ms transform transition — mirrors tdCloseLocationPicker). */
function tdCloseRoutePicker(canvasEl) {
  if (!canvasEl) return;
  var picker = canvasEl.querySelector('#td-route-picker');
  if (!picker) return;
  picker.classList.remove('open');
  setTimeout(function () {
    if (picker && !picker.classList.contains('open')) picker.hidden = true;
  }, 350);
}

/** Select a route row (click or Enter/Space). */
function tdSelectRoute(canvasEl, id) {
  if (!canvasEl || !id) return;
  canvasEl._tdSelectedRouteId = id;
  tdMarkRouteSelected(canvasEl);
}

/** Apply the selected route: fill origin/stops/end from its waypoints,
 *  hide the pills chain, show the applied chip + Route details card, and
 *  redraw the canvas map preview with the route. */
function tdApplyRoute(canvasEl, route) {
  if (!canvasEl || !route) return;
  var wps = route.waypoints || [];
  if (wps.length === 0) return;
  var state = tdGetState();
  canvasEl._tdRoute = route;
  if (state) {
    state.routeId = route.id;
    state.routeName = route.name || 'Untitled Route';
  }
  // Fill the chain from waypoints (origin → stops → end point).
  tdSetField(canvasEl, 'origin', tdRouteWaypointLabel(wps[0]));
  if (wps.length > 1) {
    tdSetField(canvasEl, 'destination', tdRouteWaypointLabel(wps[wps.length - 1]));
  } else {
    // Single-waypoint route: never inherit a stale end point from an
    // earlier route or manual entry.
    tdSetField(canvasEl, 'destination', '');
    if (state) state.destination = '';
  }
  // Middle waypoints → extra stops (dedupe the pill list first).
  var extraContainer = canvasEl.querySelector('#td-extra-dests');
  if (extraContainer) extraContainer.innerHTML = '';
  if (state) state.destinations = [];
  for (var i = 1; i < wps.length - 1; i++) {
    tdAddExtraDestination(canvasEl);
    tdSetField(canvasEl, 'destination-' + i, tdRouteWaypointLabel(wps[i]));
    // Explicit state sync (belt-and-braces): tdSetField updates
    // state.destinations via the hidden input; setting it directly here
    // too keeps the array authoritative even where the input lookup is
    // unavailable (test sandboxes without the dynamically-created input).
    if (state && state.destinations) state.destinations[i - 1] = tdRouteWaypointLabel(wps[i]);
  }
  // Hide the pills chain + the stops micro-hint — the applied chip +
  // the map card's saved-route mode carry the info.
  var chain = canvasEl.querySelector('#td-route-chain');
  if (chain) chain.hidden = true;
  var trigger = canvasEl.querySelector('#td-route-open');
  if (trigger) trigger.hidden = true;
  var stopsHint = canvasEl.querySelector('.td-stops-hint');
  if (stopsHint) stopsHint.hidden = true;
  var applied = canvasEl.querySelector('#td-route-applied');
  if (applied) applied.hidden = false;
  tdRefreshRouteDetailsCard(canvasEl, route);
  tdCloseRoutePicker(canvasEl);
  tdRefreshCompletion(canvasEl, state);
  if (typeof tdRefreshCanvasMapPreview === 'function') tdRefreshCanvasMapPreview(canvasEl, state);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
}

/** Clear the applied route: restore the pills chain + Load trigger + stops
 *  hint, hide the chip + the map card's saved-route details + map route
 *  layer, drop route state. Per user request, canceling a loaded route
 *  ALSO clears the location chain it filled — start/destination pills and
 *  any extra stops are reset to their empty placeholders. */
function tdClearRoute(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();
  canvasEl._tdRoute = null;
  canvasEl._tdSelectedRouteId = null;
  if (state) {
    state.routeId = '';
    state.routeName = '';
    // User request: the route's data was the origin/stops/end — canceling
    // it must not leave stale locations in the pills.
    state.origin = '';
    state.originName = '';
    state.originLat = null;
    state.originLon = null;
    state.destination = '';
    state.destinationName = '';
    state.destinationLat = null;
    state.destinationLon = null;
    state.destinations = [];
  }
  var chain = canvasEl.querySelector('#td-route-chain');
  if (chain) chain.hidden = false;
  var trigger = canvasEl.querySelector('#td-route-open');
  if (trigger) trigger.hidden = false;
  var stopsHint = canvasEl.querySelector('.td-stops-hint');
  if (stopsHint) stopsHint.hidden = false;
  var applied = canvasEl.querySelector('#td-route-applied');
  if (applied) applied.hidden = true;
  var details = canvasEl.querySelector('#td-canvas-route-details');
  if (details) details.hidden = true;
  var routeSvg = canvasEl.querySelector('#td-canvas-map-route');
  if (routeSvg) routeSvg.hidden = true;
  // Clear any materialized extra-stop pills + reset the hidden inputs so
  // the pills return to their empty placeholders (user request).
  var extraContainer = canvasEl.querySelector('#td-extra-dests');
  if (extraContainer) {
    if (typeof extraContainer.replaceChildren === 'function') {
      extraContainer.replaceChildren();
    } else {
      try { while (extraContainer.firstChild) extraContainer.removeChild(extraContainer.firstChild); } catch (_) {}
      if (extraContainer._children) extraContainer._children.length = 0; // test sandbox
    }
  }
  var originInput = canvasEl.querySelector('#td-origin');
  if (originInput) originInput.value = '';
  var destInput = canvasEl.querySelector('#td-dest');
  if (destInput) destInput.value = '';
  if (typeof tdRenderLocationPills === 'function') tdRenderLocationPills(canvasEl, state);
  tdCloseRoutePicker(canvasEl);
  tdRefreshCompletion(canvasEl, state);
  if (typeof tdRefreshCanvasMapPreview === 'function') tdRefreshCanvasMapPreview(canvasEl, state);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
}

/** Fill the applied-route surfaces from the applied route: (1) the applied
 *  chip in the WHERE section (name · meta · start → end path — previously
 *  never filled) and (2) the Trip Map Preview card's saved-route mode
 *  (name, activity badge, start → end path, distance · duration · ascent
 *  · stops) — ONE map card for both surfaces (user request). */
function tdRefreshRouteDetailsCard(canvasEl, route) {
  if (!canvasEl || !route) return;
  var meta = tdRouteActivityMeta(route.activity);
  var wps = route.waypoints || [];
  var stops = Math.max(0, wps.length - 2);
  var distTxt = ((typeof route.distance === 'number' && !isNaN(route.distance)) ? route.distance : 0).toFixed(1) + ' km';
  var durTxt = (typeof route.duration === 'number' && !isNaN(route.duration)) ? tdFormatDuration(route.duration) : '—';
  var startLabel = wps.length ? tdRouteWaypointLabel(wps[0]) : '';
  var endLabel = wps.length >= 2 ? tdRouteWaypointLabel(wps[wps.length - 1]) : '';
  var set = function (root, sel, txt) {
    var el = root.querySelector(sel);
    if (el) el.textContent = txt;
  };
  // (1) WHERE applied chip — name + meta (dist · dur) + non-repeating
  //     stats (activity · stops · ascent). The start → end path is NOT
  //     repeated here: when the route name is auto-generated from the
  //     waypoints it already reads "Waypoint 1 → Waypoint 2". The path
  //     lives in the map card's saved-route mode. Zero stats hide (the
  //     separator is a sibling ::before, so a hidden stat drops its dot).
  var chip = canvasEl.querySelector('#td-route-applied');
  if (chip) {
    set(chip, '#td-route-name', route.name || 'Untitled Route');
    set(chip, '#td-route-meta', (distTxt + ' · ' + durTxt));
    var actEl = chip.querySelector('#td-route-detail-act');
    if (actEl) actEl.textContent = meta.ico + ' ' + meta.label;
    var stopsEl = chip.querySelector('#td-route-detail-stops');
    if (stopsEl) {
      stopsEl.textContent = stops > 0 ? (String(stops) + (stops === 1 ? ' stop' : ' stops')) : '';
      stopsEl.hidden = stops <= 0;
    }
    var ascentTxt = ((typeof route.ascent === 'number' && !isNaN(route.ascent)) ? route.ascent : 0) + ' m';
    var ascentEl = chip.querySelector('#td-route-detail-ascent');
    if (ascentEl) {
      ascentEl.textContent = ascentTxt;
      ascentEl.hidden = ascentTxt === '0 m';
    }
  }
  // (2) Map card saved-route mode — delegated to the shared module so
  // the route-details strip is the same surface in both hosts.
  if (typeof window !== 'undefined' && window.TripMapPreviewCard) {
    try { window.TripMapPreviewCard.refreshRouteDetails(canvasEl, route); } catch (_) {}
  }
}
/** Escalate a route to the full MapPanel for editing (drill-in). Opens the
 *  sheet FULL directly with the loaded route in edit mode: opts.fullscreen
 *  forces the .rail-sheet-wrapper.fullscreen class (MapPanel syncs its
 *  view from it at mount), so the user lands in the full editor with the
 *  route's waypoints loaded, not a condensed preview. goBack() restores
 *  the pre-push fullscreen state from the nav stack. */
function tdOpenRouteInMap(canvasEl, route) {
  if (!route || typeof window === 'undefined') return;
  if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
    try {
      window.globalRightInspector.mountPanel('map', {
        routeId: route.id,
        routeName: route.name || '',
        waypoints: route.waypoints || [],
        transportMode: route.transportMode || 'walk',
        routeFeature: route.routeFeature || null
      }, { push: true, fullscreen: true });
    } catch (_) {}
  }
}

/** Escalate to a fresh MapPanel draw (new-route drill-in). Saving there
 *  persists via SavedRoutesPanel.saveRoute; the light list re-reads on
 *  next open (fresh-read contract). */
function tdCreateNewRoute(canvasEl) {
  if (typeof window === 'undefined') return;
  if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
    try {
      window.globalRightInspector.mountPanel('map', {
        newRoute: true,
        waypoints: [],
        transportMode: 'walk'
      }, { push: true });
    } catch (_) {}
  }
}

/** Wire the WHERE Route bar: Load trigger, applied-chip clear, picker
 *  card (back / search / list select+edit / Use / Create). */
function tdWireRouteBar(canvasEl) {
  if (!canvasEl) return;
  var openBtn = canvasEl.querySelector('#td-route-open');
  if (openBtn) {
    openBtn.addEventListener('click', function () {
      tdOpenRoutePicker(canvasEl);
    });
  }
  // Trip Map Preview tap-to-open (user request — no ⛶ button): the whole
  // preview map opens the applied route in the full MapPanel as a READ-ONLY
  // drill-in. The route stays uneditable here; editing happens via the route
  // picker's ✎ which reuses tdOpenRouteInMap. Only acts when the card marks
  // the map tappable (data-tappable="true" = a coordinate route is applied).
  var tdMapArea = canvasEl.querySelector('.td-insp-map');
  // === null (not truthiness): the guard attribute is set to '' on wire,
  // and '' is falsy — a truthiness check would re-wire on every call.
  if (tdMapArea && tdMapArea.getAttribute('data-wired-td-map-tap') === null) {
    tdMapArea.setAttribute('data-wired-td-map-tap', '');
    // Click-vs-drag disambiguation: when a REAL Leaflet map renders inside
    // the preview (coordinate route), dragging to pan also fires a click on
    // release. Track pointer-down so a genuine pan (>6px) does NOT open the
    // fullscreen drill-in — only a stationary tap does.
    var tdMapDown = null;
    tdMapArea.addEventListener('pointerdown', function (e) {
      tdMapDown = { x: e.clientX, y: e.clientY };
    });
    var tdOpenMapDrillIn = function (e) {
      if (tdMapArea.getAttribute('data-tappable') !== 'true') return;
      if (tdMapDown && e && typeof e.clientX === 'number') {
        var dx = e.clientX - tdMapDown.x;
        var dy = e.clientY - tdMapDown.y;
        tdMapDown = null;
        if (Math.sqrt(dx * dx + dy * dy) > 6) return; // drag = pan, not a tap
      }
      tdMapDown = null;
      var route = canvasEl._tdRoute;
      if (!window.globalRightInspector
          || typeof window.globalRightInspector.mountPanel !== 'function') return;
      try {
        if (route) {
          window.globalRightInspector.mountPanel('map', {
            routeId: route.id,
            routeName: route.name || '',
            waypoints: route.waypoints || [],
            transportMode: route.transportMode || 'walk',
            routeFeature: route.routeFeature || null,
            readOnly: true
          }, { push: true, fullscreen: true });
          return;
        }
        // No route applied — the live origin/destination preview map: open
        // the FULL read-only map at the preview coordinates. A lone origin
        // gets a local zoom; origin + destination fit together in bounds.
        var pm = tdMapArea._tdPreviewMap;
        if (!pm) return;
        var previewWaypoints = [{ lat: pm.lat, lon: pm.lon, name: 'Origin' }];
        if (pm.dest) previewWaypoints.push({ lat: pm.dest[0], lon: pm.dest[1], name: 'Destination' });
        window.globalRightInspector.mountPanel('map', {
          waypoints: previewWaypoints,
          readOnly: true
        }, { push: true, fullscreen: true });
      } catch (_) {}
    };
    tdMapArea.addEventListener('click', tdOpenMapDrillIn);
    tdMapArea.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        tdOpenMapDrillIn();
      }
    });
  }
  // Tapping the applied chip re-opens the saved-routes drawer (swap
  // routes); the ✕ sibling stays the clear affordance.
  var appliedBtn = canvasEl.querySelector('#td-route-applied-btn');
  if (appliedBtn) {
    appliedBtn.addEventListener('click', function () {
      tdOpenRoutePicker(canvasEl);
    });
  }
  var clearBtn = canvasEl.querySelector('#td-route-clear');
  if (clearBtn) {
    clearBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      tdClearRoute(canvasEl);
    });
  }
  var backBtn = canvasEl.querySelector('#td-route-picker-back');
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      tdCloseRoutePicker(canvasEl);
    });
  }
  var search = canvasEl.querySelector('#td-route-search');
  if (search) {
    search.addEventListener('input', function () {
      tdRenderRouteList(canvasEl, search.value);
    });
  }
  var list = canvasEl.querySelector('#td-route-list');
  if (list) {
    list.addEventListener('click', function (e) {
      var editBtn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.td-route-row-edit') : null;
      var row = e.target && typeof e.target.closest === 'function' ? e.target.closest('.td-route-row') : null;
      if (editBtn && row) {
        e.stopPropagation();
        var rid = row.getAttribute('data-route-id');
        var routes = tdReadSavedRoutes();
        for (var i = 0; i < routes.length; i++) {
          if (String(routes[i].id) === rid) { tdOpenRouteInMap(canvasEl, routes[i]); break; }
        }
        return;
      }
      if (row) tdSelectRoute(canvasEl, row.getAttribute('data-route-id'));
    });
    list.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var row = e.target && typeof e.target.closest === 'function' ? e.target.closest('.td-route-row') : null;
      if (!row) return;
      e.preventDefault();
      tdSelectRoute(canvasEl, row.getAttribute('data-route-id'));
    });
  }
  var useBtn = canvasEl.querySelector('#td-route-use');
  if (useBtn) {
    useBtn.addEventListener('click', function () {
      var routes = tdReadSavedRoutes();
      var selId = canvasEl._tdSelectedRouteId;
      for (var i = 0; i < routes.length; i++) {
        if (String(routes[i].id) === selId) { tdApplyRoute(canvasEl, routes[i]); return; }
      }
    });
  }
  var createBtn = canvasEl.querySelector('#td-route-create');
  if (createBtn) {
    createBtn.addEventListener('click', function () {
      tdCreateNewRoute(canvasEl);
    });
  }
}

// ─── Location picker panel ──────────────────────────────────────────────
var _tdPickerField = null;
var _tdPickerApi = null;
var _tdPickerEscapeBound = false;
var _tdRoutePickerEscapeBound = false;

/**
 * The drawer shell (LOCATION_PICKER_TEMPLATE) is empty; each open renders
 * the CANONICAL SetLocationPicker surface (src/components/SetLocationPicker.mjs
 * → window.globalGetSetLocationPickerHtml / globalInitSetLocationPicker) with
 * the active field's title/icon/initial value. The component owns the header,
 * smart input + validation, recent/suggested chips, map preview, and the apply
 * action — the old hand-rolled search card, favourites/discover sections,
 * back-button header, and Cancel/Apply footer are gone. Fields: 'origin',
 * 'destination', or extra stops 'destination-N'.
 */
function _tdBuildLocationPickerHtml(field) {
  if (typeof window === 'undefined' || typeof window.globalGetSetLocationPickerHtml !== 'function') {
    // Component not loaded (isolated tests / early boot) — bare fallback.
    return '<div class="sl-root td-loc-root"><div class="sl-root-inner"></div></div>';
  }
  var isOrigin = field === 'origin';
  var isDest = field === 'destination';
  var title = isOrigin
    ? tdResolveBadgeText('designer.picker.origin.title', 'Set start point')
    : (isDest
      ? tdResolveBadgeText('designer.picker.dest.title', 'Set end point')
      : tdResolveBadgeText('designer.picker.stop.title', 'Set stop'));
  var icon = isOrigin ? '📍' : (isDest ? '🏁' : '🛤️');
  var sub = isOrigin
    ? tdResolveBadgeText('designer.picker.origin.sub', 'Where does your trip begin? Search, use your current location, or pick on the map.')
    : (isDest
      ? tdResolveBadgeText('designer.picker.dest.sub', 'Where are you headed? Search, use your current location, or pick on the map.')
      : tdResolveBadgeText('designer.picker.stop.sub', 'Add a stop along the way. Search, use your current location, or pick on the map.'));
  // Custom header: component header chrome + a close affordance (Escape also
  // closes the drawer). The old "← Pick Location" header is removed.
  var headerHtml =
    '<div class="sl-header">' +
      '<div class="sl-icon">' + icon + '</div>' +
      '<div style="flex:1;min-width:0">' +
        '<div class="sl-title">' + title + '</div>' +
        '<div class="sl-sub">' + sub + '</div>' +
      '</div>' +
      '<button type="button" class="td-loc-close" id="td-loc-close" aria-label="' + tdResolveBadgeText('designer.picker.close.aria', 'Close picker') + '" title="' + tdResolveBadgeText('designer.picker.close.title', 'Close') + '">✕</button>' +
    '</div>';
  return window.globalGetSetLocationPickerHtml({
    prefix: 'td-loc',
    title: title,
    sub: sub,
    icon: icon,
    hasLocation: false,
    startInEdit: true,
    applyLabel: isOrigin
      ? tdResolveBadgeText('designer.picker.origin.apply', 'Set as start')
      : (isDest
        ? tdResolveBadgeText('designer.picker.dest.apply', 'Set as destination')
        : tdResolveBadgeText('designer.picker.stop.apply', 'Set stop')),
    hint: tdResolveBadgeText('designer.picker.hint', 'Type a place name or coordinates. Tap 📍 to use your current location.'),
    rootClass: 'sl-root td-loc-root',
    headerHtml: headerHtml
  });
}

/** Current value for the active trip field ('origin' | 'destination' |
 *  extra stops 'destination-N'). Extra stops live in state.destinations
 *  plus the 'destination-NName' cache. */
function _tdFieldHome(field) {
  var state = tdGetState();
  if (field === 'origin') {
    return { name: state.originName || state.origin || '', lat: state.originLat, lon: state.originLon };
  }
  if (field === 'destination') {
    return { name: state.destinationName || state.destination || '', lat: state.destinationLat, lon: state.destinationLon };
  }
  var m = /^destination-(\d+)$/.exec(field || '');
  var idx = m ? parseInt(m[1], 10) - 1 : -1;
  var arrName = (state.destinations && idx >= 0 && state.destinations[idx]) ? state.destinations[idx] : '';
  return { name: state[field + 'Name'] || arrName || '', lat: null, lon: null };
}

/** Wire the canonical picker instance for the active trip field. */
function _tdInitLocationPicker(canvasEl, field) {
  if (typeof window === 'undefined' || typeof window.globalInitSetLocationPicker !== 'function') return;
  var existing = _tdFieldHome(field || _tdPickerField || 'origin');
  var api = window.globalInitSetLocationPicker('td-loc', {
    onApply: function (value) {
      if (!value || value.lat == null || value.lon == null) {
        if (typeof globalShowToast === 'function') globalShowToast('Verify the location first.', 'warning');
        return;
      }
      var target = field || _tdPickerField || 'origin';
      tdSetField(canvasEl, target, value.name);
      var st = tdGetState();
      st[target + 'Lat'] = value.lat;
      st[target + 'Lon'] = value.lon;
      if (typeof globalShowToast === 'function') globalShowToast('📍 ' + value.name + ' set', 'success');
      tdCloseLocationPicker();
    }
  }, {
    initial: { name: existing.name, lat: existing.lat, lon: existing.lon },
    exitEditOnApply: false
  });
  _tdPickerApi = api;
  // Prefill an already-set location so edits start from the current value
  // (verified state → map preview + enabled apply).
  if (api && existing.lat != null && existing.lon != null && existing.name) {
    try { api.setValid(existing.name, existing.lat, existing.lon); } catch (_) {}
  } else if (api && existing.name) {
    var inputEl = document.getElementById('td-loc-input');
    if (inputEl) inputEl.value = existing.name;
  }
  var closeBtn = document.getElementById('td-loc-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', function () { tdCloseLocationPicker(); });
  }
}

function tdValidateManualLocation(canvasEl, field, rawValue) {
  if (!canvasEl || typeof window === 'undefined') return;
  var val = (rawValue || '').trim();
  var input = canvasEl.querySelector(field === 'origin' ? '#td-origin' : '#td-dest');
  // PR-TD.3: Validation classes target the .td-location-input wrapper div,
  // not the inner .td-li-val input. CSS uses :focus-within on the wrapper.
  var wrapper = canvasEl.querySelector(field === 'origin' ? '#td-origin-container' : '#td-dest-container');
  var msg = canvasEl.querySelector(field === 'origin' ? '#td-origin-msg' : '#td-dest-msg');
  if (!val) {
    // Clear validation state when empty.
    if (input) {
      try { if (wrapper) wrapper.classList.remove('valid', 'invalid', 'validating'); } catch (_) {}
    }
    if (msg) { msg.hidden = true; }
    return;
  }

  // Skip if the value hasn't changed from what's already set.
  var state = tdGetState();
  if (state[field] === val) return;

  // Set validating state.
  if (input) {
    try { if (wrapper) { wrapper.classList.remove('valid', 'invalid'); wrapper.classList.add('validating'); } } catch (_) {}
  }

  // Check if the input looks like "lat, lon" coordinates.
  var coordMatch = val.match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      // Looks like valid coordinates — reverse-geocode to get a display name.
      if (window.API && typeof window.API.rpc === 'function') {
        window.cachedRpc('reverseGeocode', { lat: lat, lon: lon }, { ttl: 21600 })
          .then(function (name) {
            var display = (name && typeof name === 'string') ? name : (lat.toFixed(4) + ', ' + lon.toFixed(4));
            tdSetField(canvasEl, field, display);
            if (input) { input.value = display; if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('valid'); } }
            if (msg) { msg.hidden = true; }
          })
          .catch(function () {
            var display = lat.toFixed(4) + ', ' + lon.toFixed(4);
            tdSetField(canvasEl, field, display);
            if (input) { input.value = display; if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('valid'); } }
            if (msg) { msg.hidden = true; }
          });
      } else {
        var display = lat.toFixed(4) + ', ' + lon.toFixed(4);
        tdSetField(canvasEl, field, display);
        if (input) { if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('valid'); } }
        if (msg) { msg.hidden = true; }
      }
      return;
    } else {
      // Invalid coordinate range.
      if (input) { if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('invalid'); } }
      if (msg) { msg.textContent = 'Invalid coordinates. Use: lat, lon (e.g. 42.3, -122.8)'; msg.hidden = false; }
      return;
    }
  }
  // Not coordinates — treat as a city/place name. Store as-is.
  tdSetField(canvasEl, field, val);
  if (input) { if (wrapper) { wrapper.classList.remove('validating'); wrapper.classList.add('valid'); } }
  if (msg) { msg.hidden = true; }
}

// ─── Section 2: What ────────────────────────────────────────────────────────

// ─── Custom activity definition (persisted user preference) ─────────────
// The custom activity name + intensity the user saves via the ✏️ Custom
// pack panel are a persisted user preference (user request): they survive
// Reset and new-trip mounts — the only way to change them is the pack
// panel itself. Stored under a namespaced td_* key per the localStorage
// audit contract. The *selection* (state.activity === 'custom') is still
// fresh per trip; only the definition is sticky.
var TD_CUSTOM_ACTIVITY_KEY = 'td_custom_activity';

function tdLoadCustomActivity() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    var raw = window.localStorage.getItem(TD_CUSTOM_ACTIVITY_KEY);
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      intensity: typeof parsed.intensity === 'string' ? parsed.intensity : ''
    };
  } catch (_) { return null; }
}

function tdSaveCustomActivity(name, intensity) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(TD_CUSTOM_ACTIVITY_KEY,
      JSON.stringify({ name: name || '', intensity: intensity || '' }));
  } catch (_) { /* storage unavailable — best-effort */ }
}

function tdI18nText(key, fallback) {
  if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
    var locale = (typeof window.__tripDesignerLocale !== 'undefined') ? window.__tripDesignerLocale : 'en';
    var entry = window.i18nDict[key];
    return (entry[locale] || entry.en) || fallback;
  }
  return fallback;
}

function tdIntensityLabel(intensity) {
  if (!intensity) return '';
  return tdI18nText('designer.what.intensity.' + intensity,
    intensity.charAt(0).toUpperCase() + intensity.slice(1));
}

// Render the saved custom activity definition onto the ✏️ Custom option:
// the name replaces the 'Custom' label and an intensity badge appears
// (mirroring the .al low|mod|high badges on the fixed activities). With no
// saved definition the option keeps the i18n 'Custom' default (the badge
// stays hidden).
function tdRenderCustomActivityOpt(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var state = tdGetState();
  var name = (state.customActivityName || '').trim();
  var intensity = state.customIntensity || '';
  var labelEl = canvasEl.querySelector('#td-custom-activity-label');
  var badgeEl = canvasEl.querySelector('#td-custom-activity-al');
  var opt = canvasEl.querySelector('#td-activity-grid [data-activity="custom"]');
  if (name) {
    if (labelEl) labelEl.textContent = name;
    if (badgeEl) {
      badgeEl.textContent = tdIntensityLabel(intensity);
      badgeEl.className = 'td-custom-al al ' + intensity;
      badgeEl.removeAttribute('hidden');
    }
    if (opt) opt.setAttribute('data-intensity', intensity);
  } else {
    // No saved definition: restore the i18n default label + hide badge.
    if (labelEl) {
      labelEl.textContent = tdI18nText('designer.what.activity.custom', 'Custom');
    }
    if (badgeEl) { badgeEl.textContent = ''; badgeEl.setAttribute('hidden', ''); }
    if (opt) opt.setAttribute('data-intensity', '');
  }
}

// Single write path for the ✏️ Custom pack (shared by the panel Save
// button and the exported API): set state, persist the definition, and
// re-render the Custom opt.
function tdApplyCustomActivity(canvasEl, name, intensity) {
  var customNameVal = name || 'Custom activity';
  var intVal = intensity || 'mod';
  if (typeof tdStateStore !== 'undefined' && tdStateStore.batch) {
    tdStateStore.batch({
      activity: 'custom',
      customActivityName: customNameVal,
      customIntensity: intVal,
      intensity: intVal
    });
  } else {
    var state = tdGetState();
    state.activity = 'custom';
    state.customActivityName = customNameVal;
    state.customIntensity = intVal;
    state.intensity = intVal;
  }
  tdSaveCustomActivity(customNameVal, intVal);
  tdRenderCustomActivityOpt(canvasEl);
}

function tdWireWhat(canvasEl) {
  const activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  for (let i = 0; i < activityOpts.length; i++) {
    activityOpts[i].addEventListener('click', function () {
      for (let j = 0; j < activityOpts.length; j++) {
        activityOpts[j].setAttribute('aria-checked', 'false');
      }
      activityOpts[i].setAttribute('aria-checked', 'true');
      const a = activityOpts[i].getAttribute('data-activity');
      const state = tdGetState();
      const intensity = a === 'custom'
        ? (state.customIntensity || 'mod')
        : tdIntensityFor(a);
      state.activity = a;
      state.intensity = intensity;
      if (a === 'custom') {
        tdOpenCustomPackPanel(canvasEl);
      }
      tdRefreshCompletion(canvasEl, state);
      tdScheduleInspectorRefresh(canvasEl);
    });
  }

  // Wire right panel custom pack drawer save/cancel buttons
  tdWireCustomPackPanel(canvasEl);
}

function tdOpenCustomPackPanel(canvasEl) {
  var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function') ? document : null;
  if (!root) return;
  var backdrop = root.querySelector('#td-custom-pack-backdrop');
  var panel = root.querySelector('#td-custom-pack-panel');
  if (!panel) return;
  var state = tdGetState();
  var nameInput = panel.querySelector('#td-custom-name-input');
  if (nameInput) nameInput.value = state.customActivityName || '';
  
  var intensity = state.customIntensity || 'mod';
  var opts = panel.querySelectorAll('#td-custom-intensity-panel .td-int-opt');
  for (var i = 0; i < opts.length; i++) {
    var isCurrent = opts[i].getAttribute('data-intensity') === intensity;
    opts[i].classList.toggle('td-active', isCurrent);
    opts[i].setAttribute('aria-checked', String(isCurrent));
  }
  
  if (backdrop) backdrop.hidden = false;
  panel.hidden = false;
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');
  if (nameInput) setTimeout(function () { try { nameInput.focus(); } catch (_) {} }, 100);
}

function tdCloseCustomPackPanel(canvasEl) {
  var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function') ? document : null;
  if (!root) return;
  var backdrop = root.querySelector('#td-custom-pack-backdrop');
  var panel = root.querySelector('#td-custom-pack-panel');
  if (panel) {
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    setTimeout(function () { panel.hidden = true; }, 300);
  }
  if (backdrop) backdrop.hidden = true;
}

function tdWireCustomPackPanel(canvasEl) {
  var root = (typeof document !== 'undefined' && typeof document.querySelector === 'function') ? document : null;
  if (!root) return;
  var closeBtn = root.querySelector('#td-custom-pack-close');
  var cancelBtn = root.querySelector('#td-custom-pack-cancel');
  var saveBtn = root.querySelector('#td-custom-pack-save');
  var backdrop = root.querySelector('#td-custom-pack-backdrop');
  
  if (closeBtn) closeBtn.addEventListener('click', function () { tdCloseCustomPackPanel(canvasEl); });
  if (cancelBtn) cancelBtn.addEventListener('click', function () { tdCloseCustomPackPanel(canvasEl); });
  if (backdrop) backdrop.addEventListener('click', function () { tdCloseCustomPackPanel(canvasEl); });

  var intensityOpts = root.querySelectorAll('#td-custom-intensity-panel .td-int-opt');
  for (var i = 0; i < intensityOpts.length; i++) {
    (function (opt) {
      opt.addEventListener('click', function () {
        for (var j = 0; j < intensityOpts.length; j++) {
          intensityOpts[j].classList.remove('td-active');
          intensityOpts[j].setAttribute('aria-checked', 'false');
        }
        opt.classList.add('td-active');
        opt.setAttribute('aria-checked', 'true');
      });
    })(intensityOpts[i]);
  }

  if (saveBtn) {
    saveBtn.addEventListener('click', function () {
      var nameInput = root.querySelector('#td-custom-name-input');
      var activeOpt = root.querySelector('#td-custom-intensity-panel .td-int-opt.td-active');
      var name = nameInput ? nameInput.value.trim() : '';
      var intensity = activeOpt ? activeOpt.getAttribute('data-intensity') : 'mod';
      var customNameVal = name || 'Custom activity';
      tdApplyCustomActivity(canvasEl, name, intensity);
      
      if (canvasEl && typeof canvasEl.querySelectorAll === 'function') {
        var activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
        for (var k = 0; k < activityOpts.length; k++) {
          activityOpts[k].setAttribute('aria-checked', 'false');
        }
        var customOpt = canvasEl.querySelector('.td-activity-opt-custom');
        if (customOpt) customOpt.setAttribute('aria-checked', 'true');
        
        var inlinePack = canvasEl.querySelector('#td-custom-pack');
        if (inlinePack) inlinePack.hidden = false;
        
        var inlineName = canvasEl.querySelector('#td-custom-name');
        if (inlineName) inlineName.value = customNameVal;
      }
      
      tdCloseCustomPackPanel(canvasEl);
      var curState = tdGetState();
      tdRefreshCompletion(canvasEl, curState);
      tdScheduleInspectorRefresh(canvasEl);
    });
  }
}

function _tdMemberId(m) {
  // Normalize the member id across shapes: CrewPanel members carry
  // memberId (exp-*/prt-*), legacy designer entries carried id. Name is the
  // last-resort key (self entry: '__self__' → name).
  return m.memberId || m.id || m.name;
}

function _tdEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// Attribute-safe background for the avatar tile. CrewPanel members carry no
// bg field, but legacy/self entries may — only allow a CSS gradient string
// (the shape all writer code emits) and never raw quotes or url() injection.
function _tdSafeBg(bg) {
  if (typeof bg !== 'string') return '';
  var trimmed = bg.trim();
  if (!trimmed) return '';
  if (trimmed.indexOf('linear-gradient(') !== 0 && trimmed.indexOf('radial-gradient(') !== 0) return '';
  if (/["'\\<]/.test(trimmed)) return '';
  return trimmed;
}

/**
 * Read the crew member roster — the same stores the Crew panel writes:
 * crew_explorers_list + crew_partners_list (explorers first). Falls back
 * to the two hardcoded legacy members when no roster exists yet. Used by
 * both tdRenderCrewMembers (avatar grid) and the summary avatar stack.
 */
function tdReadCrewMembers() {
  var members = [];
  try {
    var rawExp = window.localStorage && window.localStorage.getItem('crew_explorers_list');
    if (rawExp) {
      var exp = JSON.parse(rawExp);
      if (Array.isArray(exp)) members = members.concat(exp);
    }
    var rawPrt = window.localStorage && window.localStorage.getItem('crew_partners_list');
    if (rawPrt) {
      var prt = JSON.parse(rawPrt);
      if (Array.isArray(prt)) members = members.concat(prt);
    }
  } catch (_) {}
  if (!members.length) {
    members = [
      { id: 'alex', name: 'Alex', weight: 68, emoji: 'A', bg: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)' },
      { id: 'sam', name: 'Sam', weight: 72, emoji: 'S', bg: 'linear-gradient(135deg, #3b82f6 0%, #0ea5e9 100%)' }
    ];
  }
  return members;
}

/**
 * Small overlapping avatar preview for the Trip Summary crew row — instead
 * of raw member ids like "__self__" or "alex,sam", show one mini avatar
 * per selected crew member (image avatars, gradient tiles, or emoji), plus
 * a "+N" overflow chip past 5. Escapes every interpolated value; image
 * URLs are stripped of quotes/parens so they can never break out of the
 * background-image shorthand. Returns '' when no crew is selected.
 */
function tdCrewAvatarStackHtml(state) {
  if (!state || !state.crew) return '';
  var selected = [];
  String(state.crew).split(',').forEach(function (id) {
    if (id && id.trim()) selected.push(id.trim());
  });
  if (!selected.length) return '';
  var members = tdReadCrewMembers();
  var byId = {};
  for (var i = 0; i < members.length; i++) byId[_tdMemberId(members[i])] = members[i];
  var MAX_SHOWN = 5;
  var shown = selected.slice(0, MAX_SHOWN);
  var extra = selected.length - shown.length;
  var labelNames = [];
  for (var k = 0; k < selected.length; k++) {
    var mk = byId[selected[k]] || {};
    labelNames.push(mk.name || selected[k]);
  }
  var html = '<span class="td-crew-stack" role="img" aria-label="' + _tdEsc(labelNames.join(', ')) + '">';
  for (var j = 0; j < shown.length; j++) {
    var m = byId[shown[j]] || {};
    var name = m.name || shown[j];
    var emoji = m.emoji || (m.name ? String(m.name).charAt(0).toUpperCase() : '?');
    var bg = _tdSafeBg(m.bg);
    var img = (m.imgUrl && typeof m.imgUrl === 'string' && m.imgUrl.trim()) ? m.imgUrl.trim() : '';
    var style;
    var content;
    if (img) {
      // Strip quotes/parens/backslash so the URL can't escape the shorthand.
      var safeUrl = img.replace(/["'()\\]/g, '');
      style = 'background-image:url(' + safeUrl + ');background-size:cover;background-position:center';
      content = '';
    } else if (bg) {
      style = 'background:' + bg;
      content = _tdEsc(emoji);
    } else {
      style = 'background:linear-gradient(135deg, var(--td-accent, #06b6d4) 0%, var(--td-accent-blue, #3b82f6) 100%)';
      content = _tdEsc(emoji);
    }
    html += '<span class="td-crew-mini" style="' + style + '" title="' + _tdEsc(name) + '">' + content + '</span>';
  }
  if (extra > 0) {
    html += '<span class="td-crew-mini td-crew-more" title="' + selected.length + ' ' + _tdEsc(tdResolveBadgeText('designer.insp.summary.crew', 'Crew')) + '">+' + extra + '</span>';
  }
  html += '</span>';
  return html;
}

// Transient keep-one hint: when the user tries to deselect the last crew
// member, swap the Who hint line to explain the refusal and restore it
// shortly after. The hint line carries aria-live="polite", so screen
// readers announce the refusal too (the shake is visual-only).
function tdFlashCrewKeepOneNote(canvasEl) {
  var subEl = canvasEl && canvasEl.querySelector ? canvasEl.querySelector('.td-field-sub') : null;
  if (!subEl) return;
  var msg = tdResolveBadgeText('designer.who.keepOne', 'Keep at least one adventurer');
  if (subEl._tdKeepOnePrev === undefined) subEl._tdKeepOnePrev = subEl.textContent;
  subEl.textContent = msg;
  clearTimeout(subEl._tdKeepOneMsgTimer);
  subEl._tdKeepOneMsgTimer = setTimeout(function () {
    if (subEl._tdKeepOnePrev !== undefined) {
      subEl.textContent = subEl._tdKeepOnePrev;
      subEl._tdKeepOnePrev = undefined;
    }
  }, 1500);
}

function tdRenderCrewMembers(canvasEl, opts) {
  const container = canvasEl.querySelector('#td-crew-members-list');
  if (!container) return;
  // Reset renders crew with NO selection (opts.noAutoSeed): the blank-slate
  // contract must not quietly re-select the first explorer on reset.
  var noAutoSeed = !!(opts && opts.noAutoSeed);

  var members = tdReadCrewMembers();

  // Dedupe the self-entry: ModalsController seeds crew_explorers_list with
  // the user under the real per-user id, while CrewPanel also inserts the
  // user as memberId '__self__'. Both are the same person (same name), so
  // the list would show them twice. Prefer the real entry over the
  // placeholder regardless of order — a placeholder is only kept when no
  // real entry shares its name.
  var realByName = {};  // name → first real entry (wins over placeholders)
  var keepIdx = {};     // name → index of the single entry to keep
  var keepIsPh = {};    // name → true when the kept entry is a placeholder
  var drop = {};        // index → true for entries to remove
  for (var di = 0; di < members.length; di++) {
    var dm = members[di];
    var dnm = (dm.name || '').trim();
    if (!dnm) continue;
    var isPh = dm.id === 'explorer_0' || dm.memberId === 'explorer_0' || dm.id === '__self__' || dm.memberId === '__self__';
    if (isPh) {
      if (realByName[dnm] || keepIsPh[dnm]) { drop[di] = true; continue; }
      keepIdx[dnm] = di;
      keepIsPh[dnm] = true;
      continue;
    }
    // Real entry: wins over any placeholder with the same name.
    if (realByName[dnm]) { drop[di] = true; continue; }
    if (keepIsPh[dnm]) drop[keepIdx[dnm]] = true; // replace the placeholder
    realByName[dnm] = dm;
    keepIdx[dnm] = di;
    keepIsPh[dnm] = false;
  }
  members = members.filter(function (m, i) {
    return !drop[i];
  });

  const state = tdGetState();
  const selectedIds = new Set();
  if (state.crew && state.crew.trim()) {
    state.crew.split(',').forEach(function (id) {
      if (id.trim()) selectedIds.add(id.trim());
    });
  } else if (!state.crew && members[0] && !noAutoSeed) {
    // First mount: seed with the first member — unless the trip is a solo
    // trip (crew='solo'), which is a mode, not a member id. Reset skips this
    // so the Who section starts truly blank.
    var firstId = _tdMemberId(members[0]);
    selectedIds.add(firstId);
    state.crew = firstId;
  }

  var html = '';
  var fallbackBg = 'linear-gradient(135deg, #3b82f6 0%, #0ea5e9 100%)';
  for (var i = 0; i < members.length; i++) {
    var m = members[i];
    var id = _tdMemberId(m);
    var isSelected = selectedIds.has(id);
    var bg = _tdSafeBg(m.bg) || fallbackBg;
    var weight = m.weight || 70;
    var emoji = m.emoji || (m.name ? m.name.charAt(0).toUpperCase() : '?');
    var safeName = _tdEsc(m.name);
    var safeId = _tdEsc(id);
    var label = _tdEsc(m.name + ' - ' + weight + 'kg');

    html += '<div class="crew-member ' + (isSelected ? 'selected' : '') + '" role="button" aria-pressed="' + (isSelected ? 'true' : 'false') + '" tabindex="0" data-id="' + safeId + '" aria-label="' + label + '">'
      + '<div class="avatar" style="background: ' + bg + ';">' + emoji + '</div>'
      + '<div class="name">' + safeName + '</div>'
      + '<div class="weight">' + weight + 'kg</div>'
      + (isSelected ? '<div class="check">✓</div>' : '')
      + '</div>';
  }
  html += '<div class="crew-member crew-add" role="button" aria-pressed="false" tabindex="0" aria-label="Add person or pet companion" id="td-add-crew-member">'
    + '<div class="avatar">+</div>'
    + '<div class="name">Add</div>'
    + '</div>';

  container.innerHTML = html;

  // Update badge
  const badge = canvasEl.querySelector('[data-badge="who"]');
  if (badge) {
    badge.textContent = '✓ ' + selectedIds.size + ' selected';
    badge.classList.toggle('complete', selectedIds.size > 0);
  }

  // Wire avatar click handlers
  members.forEach(function (m) {
    const memberId = _tdMemberId(m);
    const el = canvasEl.querySelector('[data-id="' + memberId + '"]');
    if (el && typeof el.addEventListener === 'function') {
      el.addEventListener('click', function () {
        if (selectedIds.has(memberId) && selectedIds.size === 1) {
          // At least one adventurer must stay in the crew (user request):
          // the last selected member cannot be deselected. A brief shake
          // on the avatar + a hint-line note announce the refusal — no
          // toast, no dialog (aria-live on the hint line announces it).
          if (el.classList) {
            el.classList.add('crew-keep-one');
            clearTimeout(el._tdKeepOneTimer);
            el._tdKeepOneTimer = setTimeout(function () {
              if (el.classList) el.classList.remove('crew-keep-one');
            }, 600);
          }
          tdFlashCrewKeepOneNote(canvasEl);
          return;
        }
        if (selectedIds.has(memberId)) {
          selectedIds.delete(memberId);
        } else {
          selectedIds.add(memberId);
        }
        state.crew = Array.from(selectedIds).join(',');
        tdRenderCrewMembers(canvasEl);
        tdRefreshCompletion(canvasEl, state);
        tdScheduleInspectorRefresh(canvasEl);
      });
    }
  });

  const addBtn = canvasEl.querySelector('#td-add-crew-member');
  if (addBtn && typeof addBtn.addEventListener === 'function') {
    addBtn.addEventListener('click', function () {
      // Reuse the Crew panel's full add-member form (role, image, pet size,
      // notes) so both surfaces write the same member shape to the same
      // stores. On save, refresh the picker + state and select the member.
      if (typeof window !== 'undefined' && typeof window.globalOpenCrewMemberEditor === 'function') {
        window.globalOpenCrewMemberEditor('explorer', {
          onSaved: function (saved) {
            if (!saved) return;
            var st2 = tdGetState();
            var ids2 = new Set();
            if (st2.crew) {
              st2.crew.split(',').forEach(function (sid) { if (sid.trim()) ids2.add(sid.trim()); });
            }
            ids2.add(_tdMemberId(saved));
            st2.crew = Array.from(ids2).join(',');
            if (canvasEl) {
              tdRenderCrewMembers(canvasEl);
              tdRefreshCompletion(canvasEl, st2);
              tdScheduleInspectorRefresh(canvasEl);
            }
          }
        });
        return;
      }
      // No shared editor (isolated/legacy context) — nothing to open.
    });
  }
}

function tdWireWho(canvasEl) {
  tdRenderCrewMembers(canvasEl);
}

function tdSetupAiModal(canvasEl) {
  // ── Build the modal body HTML inline (2×2 mood grid + Generate CTA) ──
  var bodyHtml = '' +
'<div class="ai-smc-body">' +
  '<div class="ai-smc-body-desc">Pick a mood and we will set up a trip suited to it.</div>' +
  '<div class="ai-smc-opt-grid">' +
    '<button type="button" class="ai-smc-option" data-preset="weekend-relax">' +
      '<span class="ai-smc-option-emoji" aria-hidden="true">🏖️</span>A relaxing weekend' +
    '</button>' +
    '<button type="button" class="ai-smc-option" data-preset="peak-challenge">' +
      '<span class="ai-smc-option-emoji" aria-hidden="true">⛰️</span>A challenging peak' +
    '</button>' +
    '<button type="button" class="ai-smc-option" data-preset="scenic-views">' +
      '<span class="ai-smc-option-emoji" aria-hidden="true">🌄</span>Something with great views' +
    '</button>' +
    '<button type="button" class="ai-smc-option" data-preset="multi-day">' +
      '<span class="ai-smc-option-emoji" aria-hidden="true">🥾</span>A multi-day trek' +
    '</button>' +
  '</div>' +
  '<button type="button" class="ai-smc-generate" disabled aria-disabled="true">' +
    'Generate Trip' +
  '</button>' +
'</div>';

  var overlay = null;
  var selectedPreset = null;

  function openSurpriseModal() {
    if (typeof window.globalShowSharedModal !== 'function') return;
    overlay = window.globalShowSharedModal({
      id: 'smc-surprise-me',
      icon: '🪄',
      title: 'What kind of trip are you in the mood for?',
      bodyHtml: bodyHtml
    });
    if (!overlay) return;

    // Wire option clicks
    var opts = overlay.querySelectorAll('.ai-smc-option');
    var genBtn = overlay.querySelector('.ai-smc-generate');
    opts.forEach(function (opt) {
      opt.addEventListener('click', function () {
        opts.forEach(function (o) { o.classList.remove('selected'); });
        opt.classList.add('selected');
        selectedPreset = opt.getAttribute('data-preset');
        if (genBtn) { genBtn.disabled = false; genBtn.setAttribute('aria-disabled', 'false'); genBtn.style.opacity = '1'; }
      });
    });

    // Wire generate button
    if (genBtn) {
      genBtn.addEventListener('click', function () {
        if (!selectedPreset) return;
        // Fetch the canvas fresh on each click (not from closure) so
        // re-mounts don't operate on a stale DOM reference.
        var el = (typeof document !== 'undefined') ? document.getElementById('tripdesigner-view') : null;
        if (!el) return;
        var history = tdReadTripHistory();
        // Smarter origin: use the canonical home-location name (set by
        // dashboard geolocation flow) via tdGetAvailableUserLocation.
        // Falls back to legacy keys if unavailable.
        var homeOrigin = '';
        try {
          var userLoc = tdGetAvailableUserLocation();
          homeOrigin = (typeof localStorage !== 'undefined' && localStorage.getItem('user_location_name'))
            || (userLoc && (userLoc.locationName || userLoc.name))
            || (typeof localStorage !== 'undefined' && localStorage.getItem('ul_user_location_name'))
            || (typeof window !== 'undefined' && window.__userLastLocationName);
        } catch (_) {}
        var smartOrigins = {
          'weekend-relax': homeOrigin || 'Yosemite Valley',
          'peak-challenge': homeOrigin || 'Mt Whitney',
          'scenic-views': homeOrigin || 'Lake Tahoe',
          'multi-day': homeOrigin || 'PCT Section J'
        };
        var presetData = {
      // No demo crew names (same rule as the suggested presets above):
      // Surprise Me fills structure, crew stays 'solo' until chosen.
      'weekend-relax': { origin: smartOrigins['weekend-relax'], dest: 'Trailhead Vista', activity: 'walk', durationDays: 2, crew: 'solo', distance: 8, packWeight: 5, tripName: 'Weekend Escape' },
      'peak-challenge': { origin: smartOrigins['peak-challenge'], dest: 'Summit Base Camp', activity: 'hike', durationDays: 1, crew: 'solo', distance: 15, packWeight: 10, tripName: 'Peak Challenge' },
      'scenic-views': { origin: smartOrigins['scenic-views'], dest: 'Overlook Point', activity: 'hike', durationDays: 3, crew: 'solo', distance: 25, packWeight: 8, tripName: 'Scenic Route' },
      'multi-day': { origin: smartOrigins['multi-day'], dest: 'Section Trailhead', activity: 'hike', durationDays: 5, crew: 'solo', distance: 50, packWeight: 15, tripName: 'Multi-Day Trek' }
        }[selectedPreset];
        if (!presetData) return;

        // Surprise Me activity: MIX behavior (user request) — mostly the
        // preset's own activity, occasionally the user's most-used one
        // from trip history (so a "surprise" can nod to their favorite
        // without repeating it every time). ~1 in 4 picks the favorite.
        if (history && history.topActivity && ACTIVITY_INTENSITY[history.topActivity]
            && tdActivityAvailable(history.topActivity)
            && Math.random() < SURPRISE_FAVORITE_CHANCE) {
          presetData.activity = history.topActivity;
        }
        if (history && history.topCrew) {
          presetData.crew = history.topCrew;
        }
        // Quick presets are activity-aware (user request): never generate a
        // trip in an activity the user has disabled via the Activities
        // customization plugin — remap the mood's archetype activity to the
        // first available one (defaults first, then the user's custom
        // activity).
        if (!tdActivityAvailable(presetData.activity)) {
          presetData.activity = tdFirstAvailableActivity();
        }

        var state = tdGetState();      state.origin = presetData.origin;
      state.destination = presetData.dest || '';
      state.activity = presetData.activity;
      state.intensity = tdIntensityFor(presetData.activity);
      state.durationSource = '';
      state.durationDays = presetData.durationDays;
      // Surprise Me seeds a smart start date for its mood too: weekend moods
      // start Saturday sunrise (or NOW on the weekend), day-trip moods today
      // at sunrise, 3-day Friday, 5-day Monday.
      state.startSource = '';
      state.startDate = tdStartISOForPreset(presetData.durationDays);
      state.crew = presetData.crew;
      state.distance = presetData.distance || 0;
      state.packWeight = presetData.packWeight || 0;
      // Surprise Me supplies an explicit trip name → auto-naming may resume.
      tdAutoNameDisabled = false;
      state.tripName = presetData.tripName || '';
      state.forecastSource = 'live';

      tdSetField(el, 'origin', presetData.origin);
      if (presetData.dest) tdSetField(el, 'destination', presetData.dest);
      tdSetField(el, 'activity', presetData.activity);
      tdSetDuration(el, presetData.durationDays);
      if (presetData.distance) tdSetField(el, 'distance', presetData.distance);
      if (presetData.tripName) tdSetField(el, 'tripName', presetData.tripName);
      tdRenderCrewMembers(el);
        var activityOpts = el.querySelectorAll('#td-activity-grid .td-activity-opt');
        if (activityOpts && activityOpts.length) {
          activityOpts.forEach(function (opt) {
            var act = opt.getAttribute('data-activity');
            opt.setAttribute('aria-checked', String(act === presetData.activity));
          });
        }

        var allPresets = el.querySelectorAll('#td-presets .td-preset');
        allPresets.forEach(function (p) { p.setAttribute('aria-pressed', 'false'); p.classList.remove('active'); });

        state.forecastSource = 'live';
        tdSetWeatherService('live');
        // Suppress the amber flash — an AI-generated surprise trip is
        // prefilling, not a manual edit.
        tdSuppressFlash = true;
        tdRefreshCompletion(el, state);
        tdSuppressFlash = false;
        tdScheduleInspectorRefresh(el);
        // Preset-first: the AI-generated trip is a starting point — values
        // land in state + the summary, and any still-missing required
        // sections expand with the amber attention highlight (A1). The
        // presets banner steps aside (collapses).
        tdSetStartingPoint(el, true, { expand: [], attention: true });
        tdRevealMissingRequired(el, tdGetState());
        tdSetPresetsBanner(el, true);
        // Inline picked-preset label (replaces the toast that floated over
        // the sticky CREATE TRIP bar).
        tdShowPickedPreset(el, tdResolveBadgeText('designer.preset.surprise', 'Surprise Me'));

        if (typeof window.globalCloseSharedModal === 'function') {
          window.globalCloseSharedModal('smc-surprise-me');
        }
      });
    }
  }

  // Expose the open function on window so the preset click handler can call it.
  window.__tdOpenSurpriseModal = openSurpriseModal;
}

// ─── Section 3: When ────────────────────────────────────────────────────────

// ─── When segmented control helpers ────────────────────────────────────

var TD_WHEN_SEGMENTS = ['now', 'today', 'tomorrow', '+2'];
var TD_WHEN_DEFAULTS = {
  now:     { durationDays: 1, label: 'RIGHT NOW' },
  today:   { durationDays: 1, label: 'TODAY' },
  tomorrow:{ durationDays: 1, label: 'TOMORROW' },
  '+2':    { durationDays: 1, label: 'IN 2 DAYS' }
};

function tdFormatDateToISO(date) {
  var pad = function (n) { return String(n).padStart(2, '0'); };
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function tdStartISOForSegment(segment) {
  var now = new Date();
  // Minimum allowed start: now + 5 minutes (trips can't start in the past)
  var minDate = new Date(now.getTime() + 5 * 60 * 1000);
  var y = now.getFullYear(), m = now.getMonth(), d = now.getDate();

  /** Clamp a Date to minDate if it's in the past. */
  function _clampPast(date) {
    return date < minDate ? minDate : date;
  }

  switch (segment) {
    case 'now':
      return tdFormatDateToISO(_clampPast(minDate));
    case 'today':
      return tdFormatDateToISO(_clampPast(new Date(y, m, d, 8, 0, 0)));
    case 'tomorrow':
      return tdFormatDateToISO(_clampPast(new Date(y, m, d + 1, 8, 0, 0)));
    case '+2':
      return tdFormatDateToISO(_clampPast(new Date(y, m, d + 2, 8, 0, 0)));
    default:
      return '';
  }
}

/**
 * Smart start date for quick presets (user request): each preset kind seeds
 * a sensible start instead of leaving the mount's 'now' default.
 *   - Day trip (1d)     → today at sunrise, or NOW if sunrise already passed
 *   - Weekend (2d)      → next Saturday at sunrise, or NOW if today is
 *                         Sat/Sun (the weekend is already here)
 *   - 3-day trip        → next Friday at sunrise (long-weekend pattern)
 *   - 5-day expedition  → next Monday at sunrise (work-week expedition)
 * Sunrise uses the seasonal tdComputeSunTimes (~05:15–07:45 by season), and
 * the result is clamped to now+5min like every other start segment.
 */
function tdStartISOForPreset(durationDays) {
  var now = new Date();
  var day = now.getDay(); // 0 Sun .. 6 Sat
  var minDate = new Date(now.getTime() + 5 * 60 * 1000);

  // Days to add to reach the target weekday (0 = today).
  var targetDay;
  if (typeof durationDays !== 'number' || durationDays <= 0) {
    return tdStartISOForSegment('now');
  } else if (durationDays <= 1) {
    targetDay = day; // day trip: today
  } else if (durationDays <= 2) {
    // Weekend trip: if it's already the weekend, start right now.
    if (day === 6 || day === 0) return tdStartISOForSegment('now');
    targetDay = 6; // Saturday
  } else if (durationDays <= 3) {
    targetDay = 5; // Friday (long weekend)
  } else {
    targetDay = 1; // Monday (expedition)
  }

  var add = (targetDay - day + 7) % 7;
  var target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add);
  var sun = tdComputeSunTimes(target);
  var sunrise = new Date(target.getFullYear(), target.getMonth(), target.getDate(),
    Math.floor(sun.sunrise / 60), sun.sunrise % 60, 0, 0);
  return tdFormatDateToISO(sunrise < minDate ? minDate : sunrise);
}

function tdSetStartSegment(canvasEl, segment) {
  if (!canvasEl) return;
  var state = tdGetState();

  var buttons = canvasEl.querySelectorAll('.td-when-chip[data-start-segment]');
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].setAttribute('aria-pressed',
      buttons[i].getAttribute('data-start-segment') === segment ? 'true' : 'false');
  }

  // Start chips are now quick presets only (🛡️ Recommended / NOW/TODAY/
  // TOMORROW/+2d); the precise Start & End control lives in the canonical
  // TripRangePicker pill (td-range-pill). Any chip tap applies + dismisses
  // the range picker popover if it is open.
  tdCloseInlineRangePicker(canvasEl);
  // Intent flag: 🛡️ Recommended stays pressed even when its departure ISO
  // collides with the NOW value (daytime: both ≈ now+5min). Any explicit
  // chip / range-pill / preset pick clears it.
  state.startSource = (segment === 'recommended') ? 'recommended' : '';
  // 🛡️ Recommended — safest departure (sunrise-aware, weather-aware).
  state.startDate = (segment === 'recommended')
    ? tdRecommendedStartInfo(state).iso
    : tdStartISOForSegment(segment);
  tdApplyStartISO(canvasEl, null);
}

/** Apply a concrete start ISO to the trip with the same post-apply refresh
 *  chain the 🛡️ Recommended WHEN chip runs — hero start + countdown, When
 *  chips (aria-pressed), inspector, Conditions Preview, completion. Both the
 *  env recommend pills and the WHEN chips route through this so a tap
 *  updates the whole trip identically (user request: env pill tap == WHEN
 *  chip tap). Pass iso=null to keep state.startDate as-is (the chip paths
 *  already set it). */
function tdApplyStartISO(canvasEl, iso) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var state = tdGetState();
  if (iso) {
    state.startDate = iso;
    state.startSource = '';
  }
  tdCloseInlineRangePicker(canvasEl);
  tdHideRecommendedTip(canvasEl);
  tdRefreshWhenSummary(canvasEl);
  tdRefreshCompletion(canvasEl, state);
  tdScheduleInspectorRefresh(canvasEl);
}

function tdRefreshWhenSummary(canvasEl) {
  tdRefreshRangePillLabel(canvasEl);
  tdRefreshDetailPillLabels(canvasEl);
  if (!canvasEl) return;
  var state = tdGetState();
  var heroStart = canvasEl.querySelector('#td-hero-start');
  var heroDay = canvasEl.querySelector('#td-hero-start-day');
  var heroTime = canvasEl.querySelector('#td-hero-start-time');
  var heroFix = canvasEl.querySelector('#td-hero-fix-past');
  var inspStart = canvasEl.querySelector('[data-bind="insp-sum-start"]');

  var isPast = tdWhenStartIsPast(state);

  if (state && state.startDate) {
    var dt = new Date(state.startDate);
    if (!isNaN(dt.getTime())) {
      var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      var dayStr = days[dt.getDay()] + ' ' + (dt.getMonth() + 1) + '/' + dt.getDate();
      var hh = String(dt.getHours()).padStart(2, '0');
      var mm = String(dt.getMinutes()).padStart(2, '0');
      var timeStr = hh + ':' + mm;

      if (heroStart) heroStart.removeAttribute('hidden');
      if (heroDay) heroDay.textContent = dayStr;
      if (heroTime) heroTime.textContent = timeStr;

      if (heroStart) {
        if (isPast) heroStart.classList.add('td-hero-start-past');
        else heroStart.classList.remove('td-hero-start-past');
      }
      if (heroFix) {
        heroFix.style.display = isPast ? 'inline-flex' : 'none';
      }

      if (heroFix && !heroFix.__wired) {
        heroFix.__wired = true;
        heroFix.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          tdFixPastStart(canvasEl);
        });
      }

      if (inspStart) {
        var startRow = (typeof inspStart.closest === 'function') ? inspStart.closest('.td-insp-summary-row') : null;
        if (isPast) {
          if (startRow) startRow.classList.add('past-start');
          inspStart.innerHTML = '⏰ In the past <button type="button" class="td-when-fix-btn" id="td-when-fix-past" title="Set start to now">Fix</button>';
          var whenFix = inspStart.querySelector('#td-when-fix-past');
          if (whenFix) {
            whenFix.addEventListener('click', function (e) {
              if (e && e.stopPropagation) e.stopPropagation();
              tdFixPastStart(canvasEl);
            });
          }
        } else {
          if (startRow) startRow.classList.remove('past-start');
          inspStart.textContent = dayStr + ' ' + timeStr;
        }
      }
    }
  } else {
    if (heroStart) heroStart.setAttribute('hidden', '');
    if (heroFix) heroFix.style.display = 'none';
    if (inspStart) {
      var startRow = (typeof inspStart.closest === 'function') ? inspStart.closest('.td-insp-summary-row') : null;
      if (startRow) startRow.classList.remove('past-start');
      inspStart.textContent = 'Pending';
    }
  }
}

function tdFixPastStart(canvasEl) {
  var now = new Date(Date.now() + 5 * 60 * 1000);
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var nowIso = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes());
  var timeStr = pad(now.getHours()) + ':' + pad(now.getMinutes());

  // Update the canonical state store FIRST (the legacy tdSetState seam
  // never existed — without this the store kept the past start and every
  // refresh below re-rendered the 'In the past' state). batch() emits one
  // 'change' so the mounted onChange listener also refreshes completion /
  // summary / chips.
  if (typeof tdStateStore !== 'undefined' && typeof tdStateStore.batch === 'function') {
    tdStateStore.batch({ startDate: nowIso, startTime: timeStr, startSource: 'now' });
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      var draftKey = window.AT_DRAFT_KEY || 'td_shell_designer_draft';
      var r = window.localStorage.getItem(draftKey);
      var dObj = r ? JSON.parse(r) : {};
      dObj.startDate = nowIso;
      dObj.startTime = timeStr;
      dObj.startSource = 'now';
      window.localStorage.setItem(draftKey, JSON.stringify(dObj));
    } catch (_) {}
  }
  var cEl = canvasEl || (typeof document !== 'undefined' ? document.getElementById('shell-canvas') : null);
  if (cEl) {
    if (typeof tdRefreshWhenSummary === 'function') tdRefreshWhenSummary(cEl);
    if (typeof tdRefreshRangePillLabel === 'function') tdRefreshRangePillLabel(cEl);
    if (typeof tdSyncWhenChips === 'function') tdSyncWhenChips(cEl);
    if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(cEl);
  }
  if (typeof window !== 'undefined') {
    var toastFn = (typeof window.globalShowToast === 'function')
      ? window.globalShowToast
      : (typeof window.showToast === 'function' ? window.showToast : null);
    if (toastFn) toastFn('Start time set to ' + timeStr, 'success');
  }
}
if (typeof window !== 'undefined') {
  window.tdFixPastStart = tdFixPastStart;
}

/** Keep the 📐 Start & End pill label in step with state. */
function tdRefreshRangePillLabel(canvasEl) {
  if (!canvasEl) return;
  var pill = canvasEl.querySelector('#td-range-pill');
  var pillVal = canvasEl.querySelector('#td-range-val');
  if (!pillVal) return;
  var state = tdGetState();
  var start = state.startDate;
  var days = state.durationDays;
  if (!start || typeof days !== 'number' || days < DURATION_MIN) {
    pillVal.textContent = 'Start & End';
    if (pill && pill.classList && typeof pill.classList.remove === 'function') {
      pill.classList.remove('td-rng-past');
    }
    if (pill && typeof pill.removeAttribute === 'function') {
      pill.removeAttribute('aria-invalid');
    }
    return;
  }
  var startMs = new Date(start).getTime();
  var endMs = startMs + days * 86400000;
  var endISO = new Date(endMs);
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var endStr = pad(endISO.getMonth() + 1) + '/' + pad(endISO.getDate())
    + ' ' + pad(endISO.getHours()) + ':' + pad(endISO.getMinutes());
  var durStr = tdFormatDuration(days);
  var typeLabel = tdDurationLabel(days);
  var rel = tdRelativeStartCompact(start);
  // Structured label (user request): the pill reads as color-coded segments
  // — a 📅 start block (bright day + accent time), a 🏁 end block (same
  // split), then tinted ⏱ duration / type / ⏳ relative departure chips —
  // instead of one flat gray string, so the plan scans at a glance.
  var startStr = tdFormatDate(start); // 'Aug 14, 06:00'
  var startParts = startStr.split(', ');
  var startDay = startParts[0];
  var startTime = startParts.length > 1 ? startParts[1] : '';
  var endParts = endStr.split(' ');
  var endDay = endParts[0];
  var endTime = endParts.length > 1 ? endParts[1] : '';
  // Trip-type icon mirrors the duration chips (⚡ quick / 🥾 day / ⛺ weekend
  // / 🏔️ multi-day / 🧭 extended).
  var typeIco = days < 1 ? '\u26A1' : days <= 1 ? '\u{1F97E}' : days <= 2 ? '\u26FA' : days <= 4 ? '\u{1F3D4}\uFE0F' : '\u{1F9ED}';
  // User request: a start fine-tuned through the 📐 range picker is a
  // CUSTOM plan — prefix the structured value with an ✨ Custom chip so it
  // reads distinctly from the quick-start chips.
  var customPrefix = state.startSource === 'custom'
    ? '<span class="td-rng-chip td-rng-custom">\u2728 Custom</span>'
    : '';
  pillVal.innerHTML =
    customPrefix
    + '<span class="td-rng-start">'
      + '<span class="td-rng-ico" aria-hidden="true">\u{1F4C5}</span>'
      + '<span class="td-rng-day">' + tdEscapeHtml(startDay) + '</span>'
      + (startTime ? '<span class="td-rng-time">' + tdEscapeHtml(startTime) + '</span>' : '')
    + '</span>'
    + '<span class="td-rng-arrow" aria-hidden="true">\u2192</span>'
    + '<span class="td-rng-end">'
      + '<span class="td-rng-ico" aria-hidden="true">\u{1F3C1}</span>'
      + '<span class="td-rng-day">' + tdEscapeHtml(endDay) + '</span>'
      + (endTime ? '<span class="td-rng-time">' + tdEscapeHtml(endTime) + '</span>' : '')
    + '</span>'
    // User request: the duration + trip-type chips are combined into ONE
    // green tinted chip — '⛺ Weekend Trip · 1.5d' — so the pill reads as a
    // single at-a-glance segment instead of two separate tinted pills. The
    // relative ⏳ chip stays separate.
    + (typeLabel ? '<span class="td-rng-chip td-rng-type">' + typeIco + ' ' + tdEscapeHtml(typeLabel)
        + (durStr ? ' \u00B7 ' + tdEscapeHtml(durStr) : '') + '</span>'
      : (durStr ? '<span class="td-rng-chip td-rng-dur">\u23F1 ' + tdEscapeHtml(durStr) + '</span>' : ''))
    + (rel ? '<span class="td-rng-chip td-rng-rel">\u23F3 ' + tdEscapeHtml(rel) + '</span>' : '')
    // User request: flag the pill while editing when the picked start has
    // already passed — instead of only discovering it at Create/Update time
    // (the ⏰ warning toast). The red chip + invalid pill styling surface
    // the problem on the When section itself so it can be fixed earlier.
    + (startMs < Date.now() ? '<span class="td-rng-chip td-rng-past">\u23F0 in the past</span>' : '');
  // Mirror the invalid state on the pill button itself (red ring + aria
  // so screen readers announce the invalid start too).
  if (pill && pill.classList && typeof pill.classList.toggle === 'function') {
    pill.classList.toggle('td-rng-past', startMs < Date.now());
  }
  if (pill && typeof pill.setAttribute === 'function') {
    if (startMs < Date.now()) {
      pill.setAttribute('aria-invalid', 'true');
      pill.setAttribute('title', 'Start date and time are in the past — pick a future start.');
    } else {
      pill.removeAttribute('aria-invalid');
      if (pill.getAttribute && pill.getAttribute('title') === 'Start date and time are in the past — pick a future start.') {
        pill.removeAttribute('title');
      }
    }
  }
}

function tdRelativeStart(startDate) {
  if (!startDate) return '\u2014';
  var now = new Date();
  var start = new Date(startDate);
  if (isNaN(start.getTime())) return '\u2014';

  var diffMs = start.getTime() - now.getTime();
  var diffDays = Math.round(diffMs / 86400000);
  var diffHours = Math.round(diffMs / 3600000);

  // User request: departure-relative "now" reads SOON (the ⚡ chip + the
  // ⏳ rel chip both use this vocabulary).
  if (diffHours < 0) return 'started ' + Math.abs(diffHours) + 'h ago';
  if (diffHours === 0) return 'starts soon';
  if (diffHours < 24) return 'starts in ' + diffHours + 'h';
  if (diffDays === 0) return 'starts today';
  if (diffDays === 1) return 'starts tomorrow';
  if (diffDays <= 7) return 'starts in ' + diffDays + ' days';
  return 'starts in ' + diffDays + ' days';
}

/** Compact relative departure for the range pill: 'now' / 'in 3h' / 'tomorrow'. */
function tdRelativeStartCompact(startDate) {
  var rel = tdRelativeStart(startDate);
  if (!rel || rel === '\u2014') return '';
  return rel.replace(/^starts /, '');
}

/**
 * Canonical When-chip sync — every group ALWAYS has exactly one selected
 * chip, derived read-only from state (never mutates state). This closes the
 * "When section shows without selected elements" class of bugs: chips were
 * only highlighted on click or on a fresh-plan mount, so a restored draft
 * (startDate set), a non-preset duration (slider 1.5/4/14…), the old timing
 * drawer's NOW/Today/Tomorrow quick buttons, and Reset all left one or both
 * groups with zero selection.
 *
 * Start group: exact preset match (TODAY/TOMORROW/+2 carry canonical 08:00
 * times) wins; a start pinned to "right about now" (within ±45 min — e.g.
 * the NOW chip's now+5min value, or a draft that started moments ago) keeps
 * NOW highlighted; an empty start means a fresh plan → NOW (the default);
 * any other concrete date/time → CUSTOM.
 *
 * Duration group: exact preset match (0.1/1/2/3) wins; anything else
 * (2.4h→0.1 is Quick; 1.5, 4, 5, 14 → no preset) → CUSTOM.
 */
function tdSyncWhenChips(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();

  // Start group: a fresh plan (no startDate) highlights NOW; an exact
  // preset match (TODAY/TOMORROW/+2 carry canonical 08:00 times) wins;
  // a start pinned "right about now" (within ±45 min — e.g. the NOW
  // chip's now+5min value, or a draft that started moments ago) keeps
  // NOW highlighted. Any other concrete date/time — e.g. from the
  // Start/End range pill — leaves NO chip pressed (the range pill + the
  // When summary bar convey the precise value). The ⚙️ CUSTOM chip is
  // gone; the range pill replaced it.
  var startSegment = '';
  if (!state.startDate) {
    startSegment = 'now';
  } else if (state.startSource === 'recommended') {
    // 🛡️ Recommended intent: the user tapped the Recommended chip, so it
    // stays pressed. We rely on the intent flag, NOT an ISO match — during
    // daylight the recommended departure equals the NOW value (now+5min),
    // so a value match alone cannot distinguish intent.
    startSegment = 'recommended';
  } else {
    // 1) "Right about now" first: a fresh plan / NOW click stores
    //    now+5min, and TODAY's canonical 08:00 clamps to the same value
    //    once 08:00 has passed — exact-matching today first would
    //    mislabel a NOW start as TODAY after 08:00.
    var storedMs = new Date(state.startDate).getTime();
    if (!isNaN(storedMs) && Math.abs(Date.now() - storedMs) <= 45 * 60 * 1000) {
      startSegment = 'now';
    }
    // 2) Exact preset match for date-pinned starts (TODAY/TOMORROW/+2
    //    carry canonical 08:00 times).
    if (!startSegment) {
      var segChips = ['today', 'tomorrow', '+2'];
      for (var s = 0; s < segChips.length; s++) {
        if (state.startDate === tdStartISOForSegment(segChips[s])) {
          startSegment = segChips[s];
          break;
        }
      }
    }
  }
  var startButtons = canvasEl.querySelectorAll('.td-when-chip[data-start-segment]');
  for (var b = 0; b < startButtons.length; b++) {
    startButtons[b].setAttribute('aria-pressed',
      startButtons[b].getAttribute('data-start-segment') === startSegment ? 'true' : 'false');
  }

  // Duration group: exact preset match (0.1/1/2/3) highlights the chip;
  // any other value (2.4h→0.1 is Quick; 1.5, 4, 14, or a range-pill
  // duration) leaves NO chip pressed — the range pill + summary convey
  // it. The 🛡️ Recommended duration chip stays pressed while the stored
  // duration equals the recommended safest window. No CUSTOM fallback
  // exists anymore.
  var dur = state.durationDays;
  var recDurInfo = tdRecommendedDurationInfo(state);
  var durButtons = canvasEl.querySelectorAll('.td-when-chip[data-duration-days]');
  // The 🛡️ Recommended chip is pressed only when the user chose it (the
  // intent flag, not a value match — the recommendation resolves to a
  // concrete preset value like Quick/Day, which would otherwise collide).
  // Otherwise a numeric preset match presses exactly that one chip — never
  // two at once.
  var fromRec = state.durationSource === 'recommended';
  for (var d = 0; d < durButtons.length; d++) {
    var cv = durButtons[d].getAttribute('data-duration-days');
    var isPresetMatch = (cv !== 'recommended' && String(dur) === cv && !fromRec);
    var isRecMatch = (cv === 'recommended' && fromRec && dur === recDurInfo.days);
    durButtons[d].setAttribute('aria-pressed', (isPresetMatch || isRecMatch) ? 'true' : 'false');
  }

  // 🛡️ Recommended chips also show their concrete recommended value on the
  // label (not just "Recommended"): the start chip carries the safest
  // departure date/time, the duration chip the safest window's trip label
  // (e.g. 'Day Trip'). Re-derived from the same helpers the tap handlers +
  // tooltip use, so the label, the applied value, and the why-tooltip can
  // never disagree. Runs on every sync — covers mount, presets, chip taps,
  // range pill, Reset, and the weather-refetch re-sync.
  tdRefreshRecommendedChipLabels(canvasEl);
}

/** Write the concrete recommended values onto the 🪄 chips.
 *  Start chip: tdFormatDate of the safest departure ISO (e.g. 'Aug 8, 06:15').
 *  Duration chip: the recommended window's trip label (e.g. 'Day Trip').
 *  The chips keep the icon-only localized base (🪄) — the why-tooltip
 *  (aria-describedby) is what carries the "recommended" explanation, so
 *  the label itself reads as the concrete value (e.g. '🪄 Today 19:14')
 *  without repeating the word. No-op when the canvas/chips are absent. */
function tdRefreshRecommendedChipLabels(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var recStart = canvasEl.querySelector('.td-when-chip[data-start-segment="recommended"]');
  var recDur = canvasEl.querySelector('.td-when-chip[data-duration-days="recommended"]');
  if (!recStart && !recDur) return;
  var state = tdGetState();
  var startBase = tdResolveBadgeText('designer.when.rec.start', '🪄');
  var durBase = tdResolveBadgeText('designer.when.rec.duration', '🪄');
  if (recStart) {
    var iso = tdRecommendedStartInfo(state).iso;
    if (iso) recStart.textContent = startBase + ' ' + tdFormatDateSmart(iso);
  }
  if (recDur) {
    var info = tdRecommendedDurationInfo(state);
    if (info && info.label) recDur.textContent = durBase + ' ' + info.label;
  }
}

// ─── Start/End range picker (When section) ─────────────────────────
// The 📐 Start & End pill reveals the canonical TripRangePicker (7-day
// dual-handle timeline, mockup section 7) in the inline host. The range
// picker sets BOTH state.startDate AND state.durationDays (end − start);
// the two ⚙️ CUSTOM chips (start date/time + duration) are gone — one
// precise control replaces them. Component lives in
// src/components/TripRangePicker.mjs, included via index-shell.html.

/** 'YYYY-MM-DD' for today (local). */
function tdTodayISO() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    + '-' + String(d.getDate()).padStart(2, '0');
}

/** Sunrise/sunset as 'HH:MM' strings for the range picker sun presets. */
function tdBuildSunTimes(isoDate) {
  var d = isoDate ? new Date(isoDate) : new Date();
  var sun = tdComputeSunTimes(isNaN(d.getTime()) ? new Date() : d);
  var fmt = function (mins) {
    var hh = Math.floor(mins / 60) % 24;
    var mm = mins % 60;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  };
  return { sunrise: fmt(sun.sunrise), sunset: fmt(sun.sunset) };
}

function tdInlineHostHidden(canvasEl, id) {
  var host = canvasEl.querySelector(id);
  if (!host) return true;
  return !!(host.getAttribute && host.getAttribute('hidden') !== null);
}

function tdSetInlineHostVisible(canvasEl, id, visible) {
  var host = canvasEl.querySelector(id);
  if (!host) return;
  if (visible) {
    if (host.removeAttribute) host.removeAttribute('hidden');
    if (host.classList) host.classList.add('open');
  } else {
    if (host.setAttribute) host.setAttribute('hidden', '');
    if (host.classList) host.classList.remove('open');
  }
}

/** Seed a range picker value from state (startDate + durationDays). */
function tdRangeValueFromState(state) {
  var value = {};
  if (state && state.startDate) value.startDate = state.startDate;
  if (state && typeof state.durationDays === 'number') {
    value.durationDays = state.durationDays;
  }
  return value;
}

/** Inject the canonical TripRangePicker into the inline host (once). */
function tdMountInlineRangePicker(canvasEl) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector('#td-inline-range-host');
  if (!host) return;
  if (host.getAttribute && host.getAttribute('data-mounted') === '1') return;

  var state = tdGetState();
  var value = tdRangeValueFromState(state);
  var sun = tdBuildSunTimes(state.startDate || tdStartISOForSegment('now'));

  if (typeof window.globalGetTripRangePickerHtml === 'function') {
    host.innerHTML = window.globalGetTripRangePickerHtml({
      prefix: 'td-inline-range', label: 'Start & End', value: value, sunTimes: sun
    });
  }
  if (typeof window.globalInitTripRangePicker === 'function') {
    canvasEl._tdInlineRangeApi = window.globalInitTripRangePicker('td-inline-range', {
      onChange: function () {},
      onConfirm: function (range) { tdApplyInlineRange(canvasEl, range); },
      onCancel: function () { tdCloseInlineRangePicker(canvasEl); }
    }, { value: value, sunTimes: sun });
    // Only claim "mounted" once the component is actually registered, so a
    // failed include retries on the next open instead of wedging.
    host.setAttribute('data-mounted', '1');
  }
}

/** Re-seed the open range picker from state (e.g. a preset applied). */
function tdSeedInlineRangePicker(canvasEl) {
  if (!canvasEl) return;
  var api = canvasEl._tdInlineRangeApi;
  if (!api || typeof api.setValue !== 'function') return;
  var value = tdRangeValueFromState(tdGetState());
  if (value.startDate || typeof value.durationDays === 'number') {
    api.setValue(value);
  }
}

/** Portal + anchor the Start/End popover ABOVE its pill, floating over
 *  everything else on screen.
 *
 *  The popover normally lives inside #td-sec-when, whose .td-form-section
 *  backdrop-filter creates a stacking context — a popover trapped there can
 *  never paint above the sticky-deploy bar or the shell. So on open we move
 *  it to <body> (a true overlay), pin it with position:fixed just above the
 *  pill (flipping below when there's no room), and re-anchor on scroll /
 *  resize while it stays open. Skipped on phones (≤640px) where the popover
 *  is a bottom sheet, and gracefully no-ops in environments without a real
 *  DOM (the test sandbox has no document.body). */
/** Generic pill→popover overlay anchoring, shared by the 📐 Start & End
 *  range pill and the 📏 Distance pill. The popover normally lives inside a
 *  section whose .td-form-section backdrop-filter creates a stacking context
 *  — a popover trapped there can never paint above the sticky-deploy bar or
 *  the shell. So on open we portal it to <body> (a true overlay), pin it with
 *  position:fixed just ABOVE the pill (flipping below when there's no room),
 *  and re-anchor on scroll / resize while it stays open. Skipped on phones
 *  (≤640px, bottom sheet) and where there's no real DOM (tests). */
function tdAnchorPopoverOver(canvasEl, popoverId, pillId, ov) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var popover = canvasEl.querySelector(popoverId);
  if (!popover) return;
  var doc = (typeof document !== 'undefined') ? document : null;
  var win = (typeof window !== 'undefined') ? window : null;
  // A real overlay requires a <body> to portal into + a measurable pill;
  // the bottom-sheet phone layout stays as-is.
  if (!doc || !doc.body || typeof doc.body.appendChild !== 'function') return;
  if (!win || typeof win.matchMedia !== 'function' || win.matchMedia('(max-width: 640px)').matches) return;
  var pill = canvasEl.querySelector(pillId);
  if (!pill || typeof pill.getBoundingClientRect !== 'function') return;

  // Remember where the popover lived so close can restore it.
  if (!ov.restore) {
    ov.restore = {
      popover: popover,
      parent: popover.parentNode,
      ref: popover.nextSibling
    };
  }
  if (popover.parentNode !== doc.body) doc.body.appendChild(popover);
  if (popover.style) popover.style.position = 'fixed';

  var place = function () {
    // If the viewport crossed into the phone bottom-sheet layout while the
    // popover is open, drop the inline fixed anchoring and let the ≤640px
    // CSS rule take over (the popover keeps working as a bottom sheet).
    if (win.matchMedia && win.matchMedia('(max-width: 640px)').matches) {
      if (popover.style) {
        popover.style.position = '';
        popover.style.left = '';
        popover.style.top = '';
      }
      return;
    }
    var pr = pill.getBoundingClientRect();
    var prp = (typeof popover.getBoundingClientRect === 'function') ? popover.getBoundingClientRect() : null;
    var pw = (prp && prp.width) ? prp.width : (popover.offsetWidth || 420);
    var ph = (prp && prp.height) ? prp.height : (popover.offsetHeight || 420);
    var vw = win.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
    var left = Math.max(8, Math.min(pr.left, vw - pw - 8));
    var top = pr.top - ph - 10;
    if (top < 8) top = pr.bottom + 10; // no room above → flip below the pill
    if (popover.style) {
      popover.style.left = left + 'px';
      popover.style.top = top + 'px';
    }
  };
  place();

  // Keep the popover glued to its pill while open (the designer scrolls
  // inside #shell, so a capture-phase scroll listener catches it).
  if (!ov.anchorHandler) {
    ov.anchorHandler = function () { place(); };
    if (win.addEventListener) {
      win.addEventListener('scroll', ov.anchorHandler, true);
      win.addEventListener('resize', ov.anchorHandler);
    }
  }
}

/** Undo the portal + anchoring: move the popover back into its section,
 *  force the closed state (the earlier canvas hide lookup cannot see the
 *  portaled node in the real DOM) and clear the inline styles/listeners. */
function tdRestoreOverlayPopover(ov) {
  var saved = ov.restore;
  if (!saved) return;
  var popover = saved.popover;
  if (popover && saved.parent) {
    if (typeof saved.parent.insertBefore === 'function') {
      saved.parent.insertBefore(popover, saved.ref || null);
    } else if (typeof saved.parent.appendChild === 'function') {
      saved.parent.appendChild(popover);
    }
  }
  if (popover) {
    if (popover.setAttribute) popover.setAttribute('hidden', '');
    if (popover.classList && popover.classList.remove) popover.classList.remove('open');
    if (popover.style) {
      popover.style.position = '';
      popover.style.left = '';
      popover.style.top = '';
    }
  }
  ov.restore = null;
  if (ov.anchorHandler) {
    var win = (typeof window !== 'undefined') ? window : null;
    if (win && win.removeEventListener) {
      win.removeEventListener('scroll', ov.anchorHandler, true);
      win.removeEventListener('resize', ov.anchorHandler);
    }
    ov.anchorHandler = null;
  }
}

function tdAnchorRangePopover(canvasEl) {
  tdAnchorPopoverOver(canvasEl, '#td-inline-range-picker', '#td-range-pill', _tdRangeOverlay);
}

function tdRestoreRangePopover() {
  tdRestoreOverlayPopover(_tdRangeOverlay);
}

/** Same overlay treatment for the 📏 Distance popover in the Details section. */
function tdAnchorDetailPopover(canvasEl) {
  tdAnchorPopoverOver(canvasEl, '#td-inline-distance-picker', '#td-distance-pill', _tdDistOverlay);
}

function tdRestoreDetailPopover() {
  tdRestoreOverlayPopover(_tdDistOverlay);
}

function tdOpenInlineRangePicker(canvasEl) {
  if (!canvasEl) return;
  // One popover at a time — close any open Details picker popover.
  tdCloseDetailPopover(canvasEl);
  tdMountInlineRangePicker(canvasEl);
  tdSeedInlineRangePicker(canvasEl);
  tdSetInlineHostVisible(canvasEl, '#td-inline-range-picker', true);
  tdSetRangePillExpanded(canvasEl, true);
  // Focus while the popover is still inside the canvas, THEN portal it to
  // <body> — a post-portal canvas lookup for focus would miss it.
  tdFocusIntoPopover(canvasEl, '#td-inline-range-picker');
  tdAnchorRangePopover(canvasEl);
  tdSyncWhenChips(canvasEl);
}

function tdCloseInlineRangePicker(canvasEl) {
  if (!canvasEl) return;
  // Restore the popover to the section FIRST so the canvas lookups below can
  // find it again; tdRestoreRangePopover also forces the closed state.
  tdRestoreRangePopover();
  tdSetInlineHostVisible(canvasEl, '#td-inline-range-picker', false);
  tdSetRangePillExpanded(canvasEl, false);
  tdRestoreChipFocus(canvasEl, '#td-range-pill');
}

/** Mirror the popover open/closed state on the 📐 Start & End pill
 *  (aria-expanded = popover trigger semantics; the pill has no
 *  aria-pressed selection state — the pill + summary bar carry it). */
function tdSetRangePillExpanded(canvasEl, expanded) {
  if (!canvasEl) return;
  var pill = canvasEl.querySelector('#td-range-pill');
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', expanded ? 'true' : 'false');
}

function tdToggleInlineRangePicker(canvasEl) {
  // Once portaled to <body> the canvas lookup can't see the popover, so the
  // restore snapshot doubles as the open/closed flag in that case; otherwise
  // (phones / no portal) fall back to the hidden attribute as before.
  if (_tdRangeOverlay.restore || !tdInlineHostHidden(canvasEl, '#td-inline-range-picker')) {
    tdCloseInlineRangePicker(canvasEl);
  } else {
    tdOpenInlineRangePicker(canvasEl);
  }
}

/** Range Confirm → write BOTH startDate + durationDays to state. */
function tdApplyInlineRange(canvasEl, range) {
  if (!canvasEl || !range) return;
  var state = tdGetState();
  // The range picker is an explicit precise pick — clear any 🛡️
  // Recommended intent flags so the chips re-derive from the concrete
  // values only. The pick marks the plan as a CUSTOM start (the 📐 range
  // pill then carries an ✨ Custom prefix chip; quick chips / presets do
  // not).
  state.startSource = 'custom';
  state.durationSource = '';
  if (range.startDate) {
    // Past-start guard (user request): the range-picker timeline starts at
    // today-midnight, so it can offer earlier-today starts. Clamp to the
    // same now+5min floor the quick-start segments use (tdStartISOForSegment)
    // so a confirmed range can never land in the past; the createHandler
    // guard remains the hard save-time block for every other path.
    var pickMs = Date.parse(range.startDate);
    var minStartMs = Date.now() + 5 * 60 * 1000;
    if (!isNaN(pickMs) && pickMs < minStartMs) {
      state.startDate = tdFormatDateToISO(new Date(minStartMs));
    } else {
      state.startDate = range.startDate;
    }
  }
  if (typeof range.durationDays === 'number') {
    // Round to 2 decimals (e.g. 36h → 1.5d) and never below the min.
    state.durationDays = Math.max(DURATION_MIN, Math.round(range.durationDays * 100) / 100);
  }
  tdCloseInlineRangePicker(canvasEl);
  tdSyncWhenChips(canvasEl);
  tdRefreshWhenSummary(canvasEl);
  tdRefreshCompletion(canvasEl, state);
  tdScheduleInspectorRefresh(canvasEl);
}

/** A11y (AGENTS.md §5.2): move focus into the freshly opened popover so a
 *  keyboard user lands on the picker's first control instead of tabbing
 *  blind. Best-effort + sandbox-safe (mock nodes may lack .focus). */
function tdFocusIntoPopover(canvasEl, hostId) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector(hostId);
  if (!host) return;
  var focusables = (typeof host.querySelectorAll === 'function')
    ? host.querySelectorAll('button, input, [tabindex]')
    : [];
  for (var i = 0; i < focusables.length; i++) {
    var el = focusables[i];
    if (el && typeof el.focus === 'function' && el.getAttribute !== 'disabled') {
      try { el.focus(); } catch (_) {}
      return;
    }
  }
}

/** A11y: restore focus to the trigger pill when the popover closes, but
 *  only if focus is currently inside the popover (don't yank focus away
 *  from the page on an outside-click/Reset dismissal). */
function tdRestoreChipFocus(canvasEl, chipSelector) {
  if (!canvasEl || typeof document === 'undefined' || !document.activeElement) return;
  var active = document.activeElement;
  var inPopover = active && typeof active.closest === 'function'
    && active.closest('.td-inline-picker');
  if (!inPopover) return;
  var chip = canvasEl.querySelector(chipSelector);
  if (chip && typeof chip.focus === 'function') {
    try { chip.focus(); } catch (_) {}
  }
}

/** Wire the range pill trigger + inline popover chrome. */
function tdWireRangePicker(canvasEl) {
  if (!canvasEl) return;
  var pill = canvasEl.querySelector('#td-range-pill');
  if (pill) {
    pill.addEventListener('click', function () {
      tdToggleInlineRangePicker(canvasEl);
    });
  }
  // Popover dismissal: a click landing outside the popover (and outside
  // the 📐 trigger pill that toggles it) closes it; Escape also dismisses.
  // Registered once per mount; globalUnmount calls tdUnwireRangePicker.
  if (!canvasEl._tdInlineDocWired && typeof document !== 'undefined'
      && typeof document.addEventListener === 'function') {
    canvasEl._tdInlineDocWired = true;
    canvasEl._tdInlineDocClick = function (ev) {
      var target = ev && ev.target;
      var inside = target && typeof target.closest === 'function'
        && target.closest('.td-inline-picker, #td-range-pill, #td-distance-pill');
      if (inside) return;
      tdCloseAllInlinePopovers(canvasEl);
    };
    canvasEl._tdInlineDocKeydown = function (ev) {
      if (ev && ev.key === 'Escape') {
        tdCloseAllInlinePopovers(canvasEl);
      }
    };
    document.addEventListener('click', canvasEl._tdInlineDocClick);
    document.addEventListener('keydown', canvasEl._tdInlineDocKeydown);
  }
}

/** Release the popover dismissal listeners (called from unmount). */
function tdUnwireRangePicker(canvasEl) {
  if (!canvasEl || !canvasEl._tdInlineDocWired) return;
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    if (canvasEl._tdInlineDocClick) document.removeEventListener('click', canvasEl._tdInlineDocClick);
    if (canvasEl._tdInlineDocKeydown) document.removeEventListener('keydown', canvasEl._tdInlineDocKeydown);
  }
  canvasEl._tdInlineDocWired = false;
  canvasEl._tdInlineDocClick = null;
  canvasEl._tdInlineDocKeydown = null;
}

// ─── Details picker: pill + popover (📏 Distance) ──────────────────────
// The Details section shows a compact pill (📏 Distance); tapping it opens
// a popover with the full canonical picker. Same contract as the 📐 Start
// & End range pill: Confirm is authoritative, Cancel dismisses,
// outside-click/Escape closes, one popover at a time. (⚖️ Pack Weight was
// removed from the Details section per user request — the TripWeightPicker
// stays canonical for the gear/pack surface.)

/** Keep the 📏 Distance pill label in step with state. */
function tdRefreshDetailPillLabels(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();
  var distPill = canvasEl.querySelector('#td-distance-pill-val');
  if (distPill) {
    distPill.textContent = (typeof state.distance === 'number' && state.distance > 0)
      ? state.distance + ' km' : 'No distance set';
  }
}

function tdCloseDetailPopover(canvasEl) {
  if (!canvasEl) return;
  // Restore the popover to the section FIRST so the canvas lookups below can
  // find it again; tdRestoreDetailPopover also forces the closed state.
  tdRestoreDetailPopover();
  tdSetInlineHostVisible(canvasEl, '#td-inline-distance-picker', false);
  var pill = canvasEl.querySelector('#td-distance-pill');
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', 'false');
}

/** Close every open inline picker popover (range pill + Distance pill). */
function tdCloseAllInlinePopovers(canvasEl) {
  if (!canvasEl) return;
  tdCloseInlineRangePicker(canvasEl);
  tdCloseDetailPopover(canvasEl);
}

/** Inject the canonical picker into the popover host (once, lazily). */
function tdMountInlineDetailPicker(canvasEl) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector('#td-inline-distance-host');
  if (!host) return;
  var state = tdGetState();
  // Activity-aware presets (TODO): run/cycle chips swap in when the What
  // section's activity changes — pass the current activity at mount so the
  // canonical picker renders the matching preset set.
  var activity = (state && state.activity) || '';
  // Re-mount when the activity changed since the last mount: the preset
  // chips are baked into the HTML at mount time, so a run→cycle switch
  // must rebuild them (destroy the old instance first).
  var mountedAct = host.getAttribute && host.getAttribute('data-activity');
  if (host.getAttribute && host.getAttribute('data-mounted') === '1') {
    if (mountedAct === activity) return;
    if (canvasEl._tdDistanceApi && typeof canvasEl._tdDistanceApi.destroy === 'function') {
      try { canvasEl._tdDistanceApi.destroy(); } catch (_) {}
    }
    host.removeAttribute('data-mounted');
  }

  if (typeof window.globalGetTripDistancePickerHtml === 'function') {
    host.innerHTML = window.globalGetTripDistancePickerHtml({
      prefix: 'td-inline-dist', label: 'Distance',
      value: state.distance || 0, min: 0, activity: activity
    });
  }
  if (typeof window.globalInitTripDistancePicker === 'function') {
    canvasEl._tdDistanceApi = window.globalInitTripDistancePicker('td-inline-dist', {
      onChange: function () {}, // popover mode — Confirm is authoritative
      onConfirm: function (km) {
        var s2 = tdGetState();
        s2.distance = typeof km === 'number' ? km : 0;
        tdCloseDetailPopover(canvasEl);
        tdRefreshDetailPillLabels(canvasEl);
        tdScheduleInspectorRefresh(canvasEl);
      },
      onCancel: function () { tdCloseDetailPopover(canvasEl); }
    }, { initial: state.distance || 0, min: 0, activity: activity });
    host.setAttribute('data-mounted', '1');
    host.setAttribute('data-activity', activity);
  }
}

/** Re-seed an open detail popover from state (preset fill / reset paths). */
function tdSeedInlineDetailPicker(canvasEl) {
  var api = canvasEl && canvasEl._tdDistanceApi;
  if (!api || typeof api.setValue !== 'function') return;
  var st = tdGetState();
  api.setValue(typeof st.distance === 'number' ? st.distance : 0);
}

function tdOpenDetailPopover(canvasEl) {
  if (!canvasEl) return;
  // One popover at a time (mutual exclusion with the 📐 range pill).
  tdCloseInlineRangePicker(canvasEl);
  tdMountInlineDetailPicker(canvasEl);
  tdSeedInlineDetailPicker(canvasEl);
  tdSetInlineHostVisible(canvasEl, '#td-inline-distance-picker', true);
  var pill = canvasEl.querySelector('#td-distance-pill');
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', 'true');
  // Focus while the popover is still inside the canvas, THEN portal it to
  // <body> — a post-portal canvas lookup for focus would miss it.
  tdFocusIntoPopover(canvasEl, '#td-inline-distance-picker');
  tdAnchorDetailPopover(canvasEl);
}

function tdToggleDetailPopover(canvasEl) {
  // Portal-aware like the range toggle: the restore snapshot doubles as the
  // open/closed flag once the popover lives on <body>.
  if (_tdDistOverlay.restore || !tdInlineHostHidden(canvasEl, '#td-inline-distance-picker')) {
    tdCloseDetailPopover(canvasEl);
  } else {
    tdOpenDetailPopover(canvasEl);
  }
}

/** Wire the 📏 Distance pill trigger. */
function tdWireDetailPills(canvasEl) {
  if (!canvasEl) return;
  var distPill = canvasEl.querySelector('#td-distance-pill');
  if (distPill) {
    distPill.addEventListener('click', function () {
      tdToggleDetailPopover(canvasEl);
    });
  }
}

// ─── Section 4: When (segmented control) ────────────────────────────

function tdWireWhen(canvasEl) {
  if (!canvasEl) return;

  var startChips = canvasEl.querySelectorAll('.td-when-chip[data-start-segment]');
  for (var i = 0; i < startChips.length; i++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        tdSetStartSegment(canvasEl, btn.getAttribute('data-start-segment'));
      });
    })(startChips[i]);
  }

  var durationChips = canvasEl.querySelectorAll('.td-when-chip[data-duration-days]');
  for (var j = 0; j < durationChips.length; j++) {
    (function (btn) {
      btn.addEventListener('click', function () {
        tdCloseInlineRangePicker(canvasEl);
        var raw = btn.getAttribute('data-duration-days');
        var days = raw === 'recommended'
          ? tdRecommendedDurationInfo(tdGetState()).days
          : parseFloat(raw);
        if (raw === 'recommended' || !isNaN(days)) {
          tdSetDuration(canvasEl, days, raw === 'recommended' ? 'recommended' : '');
          tdRefreshWhenSummary(canvasEl);
        }
        tdHideRecommendedTip(canvasEl);
      });
    })(durationChips[j]);
  }

  // 🛡️ Recommended chips — hover/focus reveals the why (tooltip) for the
  // safest departure time + duration. position:fixed tooltip anchored to
  // the chip rect, hidden on mouseleave/blur/Escape.
  var recChips = [
    { chip: canvasEl.querySelector('.td-when-chip[data-start-segment="recommended"]'), kind: 'start' },
    { chip: canvasEl.querySelector('.td-when-chip[data-duration-days="recommended"]'), kind: 'duration' }
  ];
  for (var r = 0; r < recChips.length; r++) {
    (function (rec) {
      if (!rec.chip) return;
      rec.chip.addEventListener('mouseenter', function () { tdShowRecommendedTip(canvasEl, rec.kind, rec.chip); });
      rec.chip.addEventListener('focus', function () { tdShowRecommendedTip(canvasEl, rec.kind, rec.chip); });
      rec.chip.addEventListener('mouseleave', function () { tdHideRecommendedTip(canvasEl); });
      rec.chip.addEventListener('blur', function () { tdHideRecommendedTip(canvasEl); });
    })(recChips[r]);
  }

  // Start/End range pill trigger + popover dismissal wiring.
  tdWireRangePicker(canvasEl);
}


function tdWireDetails(canvasEl) {
  if (!canvasEl) return;

  // Trip name input — update state.tripName on input
  var nameInput = canvasEl.querySelector('#td-trip-name');
  if (nameInput) {
    var state = tdGetState();
    if (state.tripName) nameInput.value = state.tripName;
    nameInput.addEventListener('input', function () {
      // User typed a name → auto-naming is allowed again (Reset suppression ends).
      tdAutoNameDisabled = false;
      state.tripName = nameInput.value.trim();
      tdScheduleInspectorRefresh(canvasEl);
    });
  }

  // Notes textarea — update state.notes on input
  var notesInput = canvasEl.querySelector('#td-notes');
  if (notesInput) {
    var state = tdGetState();
    if (state.notes) notesInput.value = state.notes;
    notesInput.addEventListener('input', function () {
      state.notes = notesInput.value.trim();
      tdScheduleInspectorRefresh(canvasEl);
    });
  }

  // Distance + Pack Weight — canonical pickers in pill + popover form
  // (mockup pattern, same as the 📐 Start & End range pill): the Details
  // section shows compact pills; tapping one opens a popover with the
  // full picker (Cancel / Confirm footer — Confirm is authoritative).
  tdWireDetailPills(canvasEl);
  tdRefreshDetailPillLabels(canvasEl);
}

/** Programmatically set the distance picker (preset fills, Reset). */
function tdSetDistanceValue(canvasEl, km) {
  if (!canvasEl) return;
  if (canvasEl._tdDistanceApi && typeof canvasEl._tdDistanceApi.setValue === 'function') {
    canvasEl._tdDistanceApi.setValue(typeof km === 'number' ? km : 0);
  }
  tdRefreshDetailPillLabels(canvasEl);
}

function tdSetDuration(canvasEl, days, source) {
  const state = tdGetState();
  state.durationSource = source || '';
  state.durationDays = days;
  // Sync aria-pressed on duration chips so all paths (click, range pill,
  // preset) highlight correctly. Preset-only: exact matches highlight;
  // non-preset values (range-pill durations like 1.5/4/14) leave NO chip
  // pressed — the 📐 Start & End range pill + summary bar convey them.
  // The ⚙️ CUSTOM fallback chip no longer exists.
  var chips = canvasEl.querySelectorAll('.td-when-chip[data-duration-days]');
  for (var c = 0; c < chips.length; c++) {
    var chipDays = chips[c].getAttribute('data-duration-days');
    // Recommended click → only the 🛡️ chip presses; any other source →
    // exact preset match. (The source param keeps this direct loop from
    // clobbering the store-emit sync result.)
    var pressed = (source === 'recommended') ? chipDays === 'recommended' : String(days) === chipDays;
    chips[c].setAttribute('aria-pressed', pressed ? 'true' : 'false');
  }
  const pct = Math.max(0, (days - DURATION_MIN) / (DURATION_MAX - DURATION_MIN) * 100);
  const fill = canvasEl.querySelector('#td-duration-fill');
  if (fill) fill.style.width = pct + '%';
  const thumb = canvasEl.querySelector('#td-duration-thumb');
  if (thumb) thumb.style.left = pct + '%';
  const slider = canvasEl.querySelector('#td-duration');
  if (slider) slider.setAttribute('aria-valuenow', String(days));
  const valEl = canvasEl.querySelector('#td-duration-val');    if (valEl) valEl.textContent = tdFormatDurationHours(days);
  // Dynamic duration label.
  const lblEl = canvasEl.querySelector('[data-bind="td-duration-lbl"]');
  if (lblEl) {
    lblEl.textContent = tdDurationLabel(days);
  }
  tdRefreshCompletion(canvasEl, state);
  // P3.2: debounced inspector refresh.
  tdScheduleInspectorRefresh(canvasEl);
}

// Map days to a descriptive label, i18n-aware.
function tdDurationLabel(days) {
  if (days < 1) return tdResolveBadgeText('designer.when.duration.quick', 'Quick Trip');
  if (days <= 1) return tdResolveBadgeText('designer.when.duration.daytrip', 'Day Trip');
  if (days <= 2) return tdResolveBadgeText('designer.when.duration.2day', '2-Day Trip');
  if (days <= 4) return tdResolveBadgeText('designer.when.duration.multiday', 'Multi-Day Trek');
  return tdResolveBadgeText('designer.when.duration.extended', 'Extended Trek');
}

/** Format durationDays to a compact display string: '<1d' shows hours, '>=1d' shows days. */
/**
 * Centralised duration formatter — single source of truth for displaying
 * trip duration across all views (Trip Designer, Active Trip, Dashboard).
 * - Less than 1 day → human-readable hours ("6h")
 * - 1 day or more → raw days with "d" suffix ("1d", "3.5d")
 * - Invalid/empty → empty string
 * Exposed on window so ActiveTripView and other views share the same format.
 */
function tdFormatDuration(days) {
  if (typeof days !== 'number' || days <= 0) return '';
  if (days < 1) {
    var hours = Math.round(days * 24);
    return hours + 'h';
  }
  return days + 'd';
}

/**
 * Centralised location formatter — single source of truth for displaying
 * trip origin/destination across all views.
 * - Named locations → returned as-is
 * - GPS coordinates (lat, lon) → shorten to 2 decimal places
 * - Empty/missing → returns fallback or empty string
 * Exposed on window so ActiveTripView's atFormatLocation can delegate here.
 */
function tdFormatLocation(value, fallback) {
  if (!value) return fallback || '';
  var s = String(value).trim();
  if (!s) return fallback || '';
  // Detect raw lat,lon — shorten to 2 decimal places for display.
  var coordMatch = s.match(/^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/);
  if (coordMatch) {
    var lat = parseFloat(coordMatch[1]);
    var lon = parseFloat(coordMatch[2]);
    if (!isNaN(lat) && !isNaN(lon)) {
      // User request: when the coordinates ARE the user's stored home
      // location ("my location"), say so instead of printing raw coords
      // (e.g. the Where peek / AT hero show "My location" for the home
      // base, not "38.98, -3.93"). Match within ~half a hundredth of a
      // degree (the 2-decimal display precision) so a picker-verified home
      // (38.9839, -3.9306) still matches a raw "38.9840, -3.9306" trip
      // origin. Never a foreign place name — only the home base.
      var home = tdResolveHomeLocation();
      if (home && typeof home.lat === 'number' && typeof home.lon === 'number'
          && Math.abs(home.lat - lat) < 0.005 && Math.abs(home.lon - lon) < 0.005) {
        return tdResolveBadgeText('designer.where.myLocation', 'My location');
      }
      return lat.toFixed(2) + ', ' + lon.toFixed(2);
    }
  }
  // Named location — return as-is.
  return s;
}

// Expose on window so all views share the same canonical formatters.
if (typeof window !== 'undefined') {
  window.tdFormatDuration = tdFormatDuration;
  window.tdFormatLocation = tdFormatLocation;
}

// Backward-compatible alias so existing callers don't break.
function tdFormatDurationHours(days) {
  return tdFormatDuration(days);
}

// ─── Section 4: Conditions ──────────────────────────────────────────────────
// Forecast source is always LIVE — no manual picker. This function is a
// no-op kept for back-compat with the mount wire sequence.



/**
 * P6.1 DI: Create a WeatherService with the selected provider and store
 * it on window.__tdWeatherService. Falls back gracefully if the providers
 * aren't on window (tests, pre-load race, GAS env without ESM bridge).
 * @param {string} source - 'live' | 'mock'
 */
function tdSetWeatherService(source) {
  if (typeof window === 'undefined') return;
  var Provider = null;
  if (source === 'live') {
    Provider = window.OpenWeatherMapProvider;
  } else if (source === 'mock') {
    Provider = window.MockWeatherProvider;
  }
  if (Provider && window.WeatherService) {
    try {
      window.__tdWeatherService = new window.WeatherService(new Provider());
    } catch (_) {
      // Provider constructor threw (missing API key config, etc.) — fall
      // back to WeatherInteractor so dashboard widgets still get weather
      // data without requiring an OpenWeather API key.
      window.__tdWeatherService = window.WeatherInteractor || null;
    }
  } else {
    // Providers not on window yet (test sandbox, pre-load race).
    // Fall back to WeatherInteractor so dashboard widgets still work.
    window.__tdWeatherService = window.WeatherInteractor || null;
  }
}

// ─── Field setter + completion refresh ──────────────────────────────────────

function tdSetField(canvasEl, field, value) {
  const state = tdGetState();
  state[field] = value;

  // Helper: is this a location field (origin, destination, or extra stop)?
  var isLocationField = field === 'origin' || field === 'destination'
    || (typeof field === 'string' && /^destination-\d+$/.test(field));
  var isExtraDest = typeof field === 'string' && /^destination-\d+$/.test(field);

  if (isLocationField) {
    var inputId;
    if (field === 'origin') inputId = '#td-origin';
    else if (field === 'destination') inputId = '#td-dest';
    else inputId = '#td-dest-extra-' + field.replace('destination-', '');

    // Add-stop flow: materialize the stop pill only when a location value
    // is actually being set (the trigger opens the picker instead of
    // appending an empty pill — the pill is created here on apply). The
    // guard is STATE-based (destinations array), not DOM-based: the
    // sandbox's appendChild isn't visible to querySelector, and the route
    // apply path calls tdAddExtraDestination first — a DOM check would
    // double-add. As long as the slot already exists in the array the
    // pill was (or will be) created by its own tdAddExtraDestination call.
    if (isExtraDest) {
      var matIdx = parseInt(field.replace('destination-', ''), 10) - 1;
      var alreadyTracked = !!(state.destinations && matIdx >= 0 && matIdx < state.destinations.length);
      if (!alreadyTracked) tdAddExtraDestination(canvasEl);
    }

    var input = canvasEl.querySelector(inputId);
    if (input) {
      // Prefer the display-friendly name over raw coordinates.
      var displayVal = value;
      var coordMatch = (value && typeof value === 'string')
        ? value.match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/) : null;
      if (coordMatch) {
        var lat = parseFloat(coordMatch[1]);
        var lon = parseFloat(coordMatch[2]);
        // Store lat/lon only for origin and primary destination (not extra stops).
        if (field === 'origin' || field === 'destination') {
          state[field + 'Lat'] = lat;
          state[field + 'Lon'] = lon;
        }
        // Show compact coords initially; async reverse-geocode for a display name.
        if (state[field + 'Name'] && !tdLooksLikeCoords(state[field + 'Name'])) {
          displayVal = state[field + 'Name'];
        } else {
          displayVal = lat.toFixed(2) + ', ' + lon.toFixed(2);
        }
        if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
            && window.API && typeof window.API.rpc === 'function') {
          (function (inputEl, fieldName, latVal, lonVal, canvasRef, expectedCoords) {
            window.cachedRpc('reverseGeocode', { lat: latVal, lon: lonVal }, { ttl: 21600 }).then(function (name) {
  if (name && typeof name === 'string'
      && inputEl && inputEl.value === expectedCoords) {
    var st = tdGetState();
    st[fieldName] = name;
    st[fieldName + 'Name'] = name;
    inputEl.value = name;
    // Update extra destinations array if this is an extra stop.
    if (/^destination-\d+$/.test(fieldName)) {
      var destIdx = parseInt(fieldName.replace('destination-', ''), 10) - 1;
      if (st.destinations && destIdx >= 0 && destIdx < st.destinations.length) {
        st.destinations[destIdx] = name;
      }
    }
    // Persist resolved location name so subsequent auto-fills show the
    // human-readable name instead of raw coordinates.
    if (fieldName === 'origin' && typeof lat === 'number' && typeof lon === 'number') {
      try {
        var namedLoc = { lat: lat, lon: lon, name: name, locationName: name };
        if (typeof window !== 'undefined') window.userlocation = namedLoc;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('userlocation', JSON.stringify(namedLoc));
        }
      } catch (_) {}
    }
    tdRenderLocationPills(canvasRef, st);
    tdRefreshCompletion(canvasRef, st);
  }
})
              .catch(function () { /* keep compact coords */ });
          })(input, field, lat, lon, canvasEl, displayVal);
        }
      } else {
        // A plain name was passed — store it as the display name.
        state[field + 'Name'] = value;
      }
      input.value = displayVal;
      // If this is an extra destination, sync to state.destinations array.
      if (isExtraDest) {
        var destIdx = parseInt(field.replace('destination-', ''), 10) - 1;
        if (!state.destinations) state.destinations = [];
        while (state.destinations.length <= destIdx) state.destinations.push('');
        state.destinations[destIdx] = displayVal;
      }
      // Update the pill display to reflect the new value.
      tdRenderLocationPills(canvasEl, state);
    }
    // Toggle origin checkmark (matches mockup .li-check).
    if (field === 'origin') {
      const check = canvasEl.querySelector('#td-origin-check');
      if (check) {
        check.style.display = (value && String(value).length > 0) ? 'inline-flex' : 'none';
      }
    }
  }
  tdRefreshCompletion(canvasEl, state);
  // P3.2: debounced inspector refresh.
  tdScheduleInspectorRefresh(canvasEl);
}

function tdRefreshTrendsAndChips(canvasEl, state) {
  if (!canvasEl || !state) return;
  // Date hint — sunrise/sunset estimate. Kept as a no-op guard: the
  // #td-date-hint element was removed with the timing drawer, and the
  // canonical Time picker's sunrise/sunset pills now carry the estimate.
  tdRefreshDateHint(canvasEl, state.startDate);
}

// ── PR-TD.1: Trip preview sentence ──────────────────────────────────────
// Builds a dynamic preview sentence that updates as the form fills.
// Mirrors: proposal/trip_designer_mockup.html #trip-preview
//   "A moderate hike from Mt Whitney, CA to Lone Pine, CA starting Aug 14 for 4 days"

function tdEscapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

var ACTIVITY_DISPLAY_NAMES = {
  walk: 'walk', hike: 'hike', run: 'trail run', cycle: 'bike ride',
  custom: 'adventure'
};
var INTENSITY_ADJECTIVES = {
  low: 'easy', mod: 'moderate', high: 'challenging'
};

function tdBuildTripPreview(state) {
  if (!state) return '';
  var parts = [];
  // Activity + intensity: "A moderate hike" — only once an activity is
  // actually chosen. With no activity (or a nameless custom pick) we must
  // not invent one, so lead with a neutral "A trip" instead.
  var activity = state.activity;
  var intensity = tdIntensityFor(state);
  var hasNamedActivity = !!(activity && (activity !== 'custom' || (state.customActivityName || '').trim()));
  if (hasNamedActivity) {
    var activityName = (activity !== 'custom')
      ? (ACTIVITY_DISPLAY_NAMES[activity] || activity)
      : state.customActivityName.toLowerCase();
    var adj = INTENSITY_ADJECTIVES[intensity] || '';
    parts.push('A <span class="tp-accent" data-field="activity">' +
      (adj ? tdEscapeHtml(adj) + ' ' : '') + tdEscapeHtml(activityName) + '</span>');
  } else {
    parts.push('A <span class="tp-accent" data-field="activity">trip</span>');
  }
  // From origin — canonical label (user request): the user's own home
  // start point reads "My Location" instead of raw coords / a foreign
  // town name; named origins still win.
  var originDisplay = tdOriginLabel(state) || null;
  if (originDisplay) {
    parts.push('from <span class="tp-accent" data-field="origin">' + tdEscapeHtml(originDisplay) + '</span>');
  }
  // To destination (if set)
  var destDisplay = (state.destinationName && !tdLooksLikeCoords(state.destinationName))
    ? state.destinationName
    : ((state.destination && !tdLooksLikeCoords(state.destination)) ? state.destination : null);
  if (destDisplay) {
    parts.push('to <span class="tp-accent" data-field="destination">' + tdEscapeHtml(destDisplay) + '</span>');
  }
  // Starting date
  if (state.startDate) {
    try {
      var d = new Date(state.startDate);
      if (!isNaN(d.getTime())) {
        var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        parts.push('starting <span class="tp-accent" data-field="start">' + months[d.getMonth()] + ' ' + d.getDate() + '</span>');
        var rel = tdRelativeStart(state.startDate);
        if (rel && rel !== '\u2014') {
          parts.push('<span class="tp-rel">\u00b7 ' + tdEscapeHtml(rel) + '</span>');
        }
      }
    } catch (_) { /* best-effort */ }
  }
  // Duration
  if (typeof state.durationDays === 'number' && state.durationDays >= 1) {
    parts.push('for <span class="tp-accent" data-field="duration">' + state.durationDays + ' ' + (state.durationDays === 1 ? 'day' : 'days') + '</span>');
  }
  if (parts.length === 0) return '';
  return parts.join(' ') + '.';
}

function tdRefreshTripPreview(canvasEl, state) {
  if (!canvasEl) return;
  var el = canvasEl.querySelector('#trip-preview');
  if (!el) return;
  var html = tdBuildTripPreview(state);
  el.innerHTML = html;
  // Re-trigger CSS animation on content change.
  el.style.animation = 'none';
  void el.offsetHeight;
  el.style.animation = '';
}

/**
 * Update the hero card chips showing at-a-glance context (activity · crew ·
 * start · duration). Each chip is hidden when its value is unset.
 */
function tdRefreshHeroChips(canvasEl, state) {
  if (!canvasEl || !state) return;
  var container = canvasEl.querySelector('#td-hero-chips');
  if (!container) return;
  // PR-N: delegate to the canonical TripSummaryChips component — ONE
  // ordering (location → activity → crew → start → duration, matching the
  // Where → What → Who → When sections), ONE set of formatters, reused by
  // the Trip Designer, Active Trip and Dashboard. Location shows the
  // origin when the user has entered one (user request).
  if (window.TripSummaryChips && typeof window.TripSummaryChips.syncChips === 'function') {
    // durationType: the hero duration chip renders the combined
    // '⚡ Quick Trip · 2h' trip-type pill (same as the When range pill) —
    // user request. rel: the compact relative-departure chip ('SOON' /
    // 'in 3h' / 'in 5d') rides the hero row too.
    var relLabel = tdRelativeStartCompact(state.startDate);
    window.TripSummaryChips.syncChips(container, {
      location: state.origin,
      activity: state.activity,
      customActivityName: state.customActivityName,
      crew: state.crew,
      startDate: state.startDate,
      durationDays: state.durationDays,
      durationType: true,
      rel: relLabel || undefined
    });
    return;
  }
  // Fallback (sandbox without the shared component): hide every chip so
  // the row never renders empty pill chrome.
  var fallbackChips = container.querySelectorAll('.trip-chip');
  for (var f = 0; f < fallbackChips.length; f++) fallbackChips[f].hidden = true;
  container.style.display = 'none';
}

// ── Hero Departing badge (right of the trip preview/name) ─────────────
// Green→cyan pill showing the trip start. User request: the day label is
// the static DEPARTING word (the date itself lives in the trip preview
// chips) and the time is a 24-hour clock — the badge reads
// "🚀 Departing · 14:07". Hidden until a start is set. The shared
// TripSummaryChips.formatStartBadge is only used as a validity probe for
// the start date; day/time are formatted by this view's own helpers.
function tdHeroStartParts(iso) {
  if (!iso) return null;
  try {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    var h = d.getHours();
    var mins = String(d.getMinutes()).padStart(2, '0');
    return { day: 'Departing', time: String(h).padStart(2, '0') + ':' + mins };
  } catch (_) { return null; }
}

// Standardized departure countdown (user request): one human-scale unit —
// seconds under a minute, minutes under an hour, hours under a day, days
// under a month, months beyond. Never "200 hours" for a 5-day wait and
// never "0.01 days" for a 10-minute one. Empty when the start is missing
// or already in the past.
function tdCountdownLabel(iso) {
  if (!iso) return '';
  var diffMs = new Date(iso).getTime() - Date.now();
  if (!isFinite(diffMs) || diffMs <= 0) return '';
  var s = Math.floor(diffMs / 1000);
  if (s < 60) return Math.max(1, s) + 's';
  var m = Math.floor(s / 60);
  if (m < 60) return m + 'm';
  var h = Math.floor(m / 60);
  if (h < 24) return h + 'h';
  var d = Math.floor(h / 24);
  if (d < 30) return d + 'd';
  return Math.floor(d / 30) + 'mo';
}

// Live countdown ticker: browser-only (gated on requestAnimationFrame so
// the vm sandbox tests never leave a timer open). Re-reads every visible
// #td-hero-start-count node every 30s so the badge counts down to
// departure without waiting for a state change. Stopped on unmount.
var tdDepartureTickerHandle = null;
function tdEnsureDepartureTicker() {
  if (tdDepartureTickerHandle !== null) return;
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
  tdDepartureTickerHandle = setInterval(function () {
    try {
      var nodes = document.querySelectorAll('#td-hero-start-count');
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        var badge = node.closest ? node.closest('#td-hero-start') : null;
        if (!badge || badge.hidden || !badge.isConnected) continue;
        var isoEl = node.__tdCountdownIso;
        if (!isoEl) continue;
        var label = tdCountdownLabel(isoEl);
        if (label && !node.hidden) node.textContent = label;
      }
    } catch (_) { /* best-effort */ }
  }, 30000);
}
function tdStopDepartureTicker() {
  if (tdDepartureTickerHandle !== null) {
    try { clearInterval(tdDepartureTickerHandle); } catch (_) {}
    tdDepartureTickerHandle = null;
  }
}
function tdRefreshHeroStart(canvasEl, state) {
  if (!canvasEl || !state) return;
  var badge = canvasEl.querySelector('#td-hero-start');
  var dayEl = canvasEl.querySelector('#td-hero-start-day');
  var timeEl = canvasEl.querySelector('#td-hero-start-time');
  if (!badge || !dayEl || !timeEl) return;
  var valid = false;
  if (window.TripSummaryChips && typeof window.TripSummaryChips.formatStartBadge === 'function') {
    valid = !!window.TripSummaryChips.formatStartBadge(state.startDate);
  } else {
    valid = !!tdHeroStartParts(state.startDate);
  }
  if (valid) {
    var parts = tdHeroStartParts(state.startDate);
    dayEl.textContent = parts.day;
    timeEl.textContent = parts.time;
    badge.hidden = false;
    // User request: start in the past → tint the hero badge red + fix btn
    var isPast = tdWhenStartIsPast(state);
    badge.classList.toggle('td-hero-start-past', isPast);
    var heroFix = badge.querySelector('#td-hero-fix-past');
    if (heroFix) heroFix.style.display = isPast ? '' : 'none';
    if (isPast) {
      timeEl.textContent = '\u23F0 Past \u2022 ' + parts.time;
    }
    // Departure countdown (user request): 'in 5d' / 'in 3h' / 'in 10m' —
    // hidden once the start passes (the Fix button owns that state).
    var countEl = badge.querySelector('#td-hero-start-count');
    if (countEl) {
      var countLabel = isPast ? '' : tdCountdownLabel(state.startDate);
      countEl.hidden = !countLabel;
      if (countLabel) {
        countEl.textContent = countLabel;
        countEl.__tdCountdownIso = state.startDate;
        tdEnsureDepartureTicker();
      } else {
        delete countEl.__tdCountdownIso;
      }
    }
    // Wire the hero fix button (if present). Single canonical path:
    // tdFixPastStart updates the state store, persists the draft and
    // refreshes every surface (the old inline body only mutated the
    // in-memory proxy + toasted — the trip was never really fixed).
    var heroFixBtn = badge.querySelector('#td-hero-fix-past');
    if (heroFixBtn && !heroFixBtn.__wired) {
      heroFixBtn.__wired = true;
      heroFixBtn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
          window.tdFixPastStart(canvasEl);
        }
      });
    }
  } else {
    badge.hidden = true;
  }
}



// ── Recent-change amber flash (diff-driven) ────────────────────────────
// A short-lived amber glow on the elements that reflect a field the user
// just edited (user request): the Trip Summary row, the matching
// trip-preview sentence segment and the hero chip text pulse a few times
// then settle. tdRefreshCompletion diffs the current state against the
// last snapshot and flashes ONLY the fields that changed — never on the
// initial mount (the first call just snapshots). The trip-preview
// sentence is re-rendered on the debounced inspector refresh, so its
// segment flash is re-applied there via tdReapplyPreviewFlashes.
var tdLastFlashState = null;
var tdLastChangedFields = [];
var tdFlashTimestamps = {};
// Set while a *programmatic* fill runs — Reset (tdClearForm), preset /
// Surprise / suggested-trip picks, and draft restore all prefill many
// fields at once, so the amber "recent change" flash must NOT pulse every
// summary row as data lands. The snapshot still advances, so the next
// *manual* edit diffs cleanly and flashes only the field the user touched.
var tdSuppressFlash = false;
// Nodes currently mid-flash. Every new flash pass clears the previous set
// (class + timers) before starting the fresh set, so all recently-changed
// fields pulse in lock-step instead of drifting out of phase.
var tdFlashingNodes = [];

function tdSnapshotField(field, state) {
  if (!state) return '';
  switch (field) {
    case 'activity':
      return (state.activity || '') + '|' + tdIntensityFor(state) + '|' + (state.customActivityName || '');
    case 'crew':
      return String(state.crew || '');
    case 'start':
      return (state.startDate || '') + '|' + (state.startSegment || '');
    case 'duration':
      return (typeof state.durationDays === 'number' ? String(state.durationDays) : '') + '|' + (state.durationSegment || '');
    case 'origin':
      return (state.origin || '') + '|' + (state.originName || '');
    case 'destination':
      return (state.destination || '') + '|' + (state.destinationName || '');
    case 'distance':
      return state.distance == null ? '' : String(state.distance);
    default:
      return '';
  }
}

function tdHeroChipForField(field) {
  // PR-N: origin maps to the canonical location chip (TripSummaryChips).
  if (field === 'origin') return 'location';
  return (field === 'activity' || field === 'crew' || field === 'start' || field === 'duration') ? field : null;
}

/** Flash the elements reflecting `fields` as ONE synchronized pass:
 *  everything already flashing is stopped and cleared first, then every
 *  target starts its pulse together — so the hero chips and preview
 *  segments never drift out of phase. The Trip Summary rows are NOT part
 *  of the flash set (user request: no amber glow on the summary card).
 *  scope: 'persistent' (hero chip text — nodes updated in place, flash
 *  survives), 'preview' (the trip-preview segment — re-rendered on the
 *  debounced refresh, so it pulses after the fresh nodes exist), or
 *  'all' (hero + preview — used when the preview re-renders so the
 *  whole set restarts in lock-step). */
function tdFlashElementSet(canvasEl, fields, scope) {
  if (!canvasEl) return;
  var targets = [];
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    if (scope !== 'preview') {
      // Hero chip text (only chips that exist for this field). The Trip
      // Summary rows do NOT flash — user request: no amber glow on the
      // summary card (the hero chips + preview sentence keep the signal).
      var heroChip = tdHeroChipForField(field);
      if (heroChip) {
        // PR-N: canonical chip markup uses .trip-chip-txt (TripSummaryChips).
        var txts = canvasEl.querySelectorAll('#td-hero-chips [data-chip="' + heroChip + '"] .trip-chip-txt');
        for (var t = 0; t < txts.length; t++) targets.push(txts[t]);
      }
    }
    if (scope !== 'persistent') {
      var segs = canvasEl.querySelectorAll('#trip-preview .tp-accent[data-field="' + field + '"]');
      for (var s = 0; s < segs.length; s++) targets.push(segs[s]);
    }
  }
  // Global restart — stop everything already flashing so the new set
  // starts together (sync across fields and re-rendered segments).
  for (var n = 0; n < tdFlashingNodes.length; n++) {
    var prev = tdFlashingNodes[n];
    if (prev && prev.classList) {
      if (prev._tdFlashTimer) {
        clearTimeout(prev._tdFlashTimer);
        prev._tdFlashTimer = null;
      }
      prev.classList.remove('td-amber-flash');
    }
  }
  tdFlashingNodes = [];
  for (var m = 0; m < targets.length; m++) {
    var el = targets[m];
    if (!el || !el.classList) continue;
    el.classList.add('td-amber-flash');
    tdFlashingNodes.push(el);
    (function (node) {
      // Per-node removal-timer ownership: a re-flash cancels the previous
      // timer (see the global restart above), and the timer nulls itself
      // when it fires so a stale one can't kill a new flash.
      node._tdFlashTimer = setTimeout(function () {
        node._tdFlashTimer = null;
        var idx = tdFlashingNodes.indexOf(node);
        if (idx !== -1) tdFlashingNodes.splice(idx, 1);
        if (node && node.classList) node.classList.remove('td-amber-flash');
      }, 2900);
    })(el);
  }
}

function tdFlashChangedFields(canvasEl, state) {
  if (!canvasEl || !state) return;
  var fields = ['activity', 'crew', 'start', 'duration', 'origin', 'destination', 'distance'];
  var next = {};
  for (var i = 0; i < fields.length; i++) next[fields[i]] = tdSnapshotField(fields[i], state);
  if (tdLastFlashState) {
    var changed = [];
    for (var k = 0; k < fields.length; k++) {
      if (next[fields[k]] !== tdLastFlashState[fields[k]]) changed.push(fields[k]);
    }
    if (changed.length) {
      tdLastChangedFields = changed;
      // Skip element flashes during a programmatic fill (Reset wipe,
      // preset / Surprise / suggestion fill, draft restore) — the
      // snapshot still advances so the next manual change diffs cleanly.
      if (!tdSuppressFlash) {
        for (var c = 0; c < changed.length; c++) tdFlashTimestamps[changed[c]] = Date.now();
        // One pass for every changed field → a single synced pulse.
        tdFlashElementSet(canvasEl, changed, 'persistent');
      } else {
        // Manual-only rule: expire the re-pulse gate for any field the
        // prefill changed, so the debounced refresh can never re-pulse a
        // flash the user didn't manually trigger.
        for (var d = 0; d < changed.length; d++) tdFlashTimestamps[changed[d]] = 0;
      }
    }
  }
  tdLastFlashState = next;
}

/** Re-pulse after the debounced inspector refresh re-rendered the
 *  trip-preview sentence (fresh .tp-accent nodes), but only for changes
 *  still "live" (< 3.2s old — the 2.6s pulse + debounce margin) so stale
 *  flashes never repeat. Restarts the WHOLE set (rows + hero + preview)
 *  in one pass so everything stays in sync. */
function tdReapplyPreviewFlashes(canvasEl) {
  if (!canvasEl) return;
  var now = Date.now();
  var live = [];
  for (var i = 0; i < tdLastChangedFields.length; i++) {
    var f = tdLastChangedFields[i];
    if (now - (tdFlashTimestamps[f] || 0) < 3200) live.push(f);
  }
  if (live.length) tdFlashElementSet(canvasEl, live, 'all');
}

/**
 * Auto-generate a trip name when the trip name input is empty, based on
 * the characteristics of the selected fields (activity, intensity, duration,
 * location). Only writes to the DOM if the input is blank — user-typed
 * names are never overwritten.
 */
// Last auto-generated trip name (e.g. 'Outing', 'Outing in Madrid',
// 'Weekend in Yosemite') — used by tdHasFormContent so the gate never
// treats the mount's auto-filled name as user work.
var tdAutoTripName = '';
// Reset = truly blank slate (user request): while true, tdAutoGenerateTripName
// is suppressed so a Reset does not immediately re-fill a generated trip name
// ('My Adventure') into the Details section. Re-enabled when the user types a
// name or picks a starting point that supplies an explicit trip name (preset /
// suggested chip / Surprise Me).
var tdAutoNameDisabled = false;

// User-chosen signals that make an auto-generated name meaningful: a real
// activity, a named destination, or a non-seed duration. The mount's
// auto-seeds (blank activity, home-location origin, 0.1d duration) only
// produce placeholder names ('Outing', 'Outing in Madrid') that must NOT
// drive the header title or a fresh trip.
function tdAutoNameHasSignals(state) {
  if (!state) return false;
  if (state.activity) return true;
  var dest = state.destinationName || state.destination || '';
  if (dest && !tdLooksLikeCoords(dest)) return true;
  return (typeof state.durationDays === 'number' && state.durationDays !== 0.1);
}

function tdAutoGenerateTripName(canvasEl, state) {
  if (!canvasEl || !state) return;
  // Reset = blank slate: do NOT re-fill a generated name right after Reset.
  // (tdClearForm sets this; it is re-enabled when the user types or picks a
  // starting point that supplies an explicit trip name.)
  if (tdAutoNameDisabled) return;
  var nameInput = canvasEl.querySelector('#td-trip-name');
  if (!nameInput) return;
  // Never override a user-typed name — but DO keep regenerating while the
  // field still holds the previous AUTO-generated name (e.g. the mount's
  // 'Outing'), so the official name grows as activity, destination and
  // duration get filled in (user request: improve the autofill).
  var currentVal = nameInput.value.trim();
  if (currentVal.length > 0 && currentVal !== tdAutoTripName) return;
  // Blank-slate re-entry (Reset / leaving the designer): the stale DOM may
  // still hold the previous auto-name while the form is blank — never
  // regenerate a placeholder onto a fresh trip. (On a true first mount
  // BOTH are empty, so generation still runs.)
  if (currentVal.length > 0 && currentVal === tdAutoTripName && !tdAutoNameHasSignals(state)) return;

  var parts = [];

  // ── Activity label ──
  var activityLabels = {
    walk:  { adj: 'Leisurely', name: 'Walk' },
    hike:  { adj: 'Scenic',    name: 'Hike' },
    run:   { adj: 'Trail',     name: 'Run' },
    cycle: { adj: 'Cycle',     name: 'Ride' },
  };
  var act = state.activity;
  var actInfo = act ? activityLabels[act] : null;
  // Custom activity: use the user's own custom-activity name when set;
  // otherwise fall back to the intensity adjective.
  if (!actInfo && act === 'custom') {
    var customActivityName = String(state.customActivityName || '').trim();
    if (customActivityName && !tdLooksLikeCoords(customActivityName)) {
      actInfo = { adj: '', name: customActivityName };
    } else if (typeof tdIntensityFor === 'function') {
      var customIntensity = tdIntensityFor(state);
      var intensityAdj = { low: 'Casual', mod: 'Adventure', high: 'Intensive' };
      actInfo = { adj: intensityAdj[customIntensity] || 'Custom', name: 'Activity' };
    }
  }
  var actName = actInfo ? (actInfo.adj + ' ' + actInfo.name).trim() : '';

  // ── Location — destination FIRST (the trip goes TO somewhere; the
  // origin is usually the user's own home / 'My Location'). Named
  // reverse-geocoded values win; raw coords and generic placeholders are
  // filtered out; only the first segment (before comma/colon/dash) is kept
  // for a clean short name.
  function _tripNameLocation(nameVal, rawVal) {
    var loc = '';
    if (nameVal && !tdLooksLikeCoords(nameVal)) loc = nameVal;
    else if (rawVal && !tdLooksLikeCoords(rawVal) && rawVal !== 'My Location' && rawVal !== 'Current Location') loc = rawVal;
    var short = loc ? String(loc).split(/[,:;\-–—]/)[0].trim() : '';
    if (short && /^-?\d+\.?\d*$/.test(short)) short = '';
    return short;
  }
  var destShort = _tripNameLocation(state.destinationName, state.destination);
  var originShort = _tripNameLocation(state.originName, state.origin);

  // ── Duration label ──
  var durLabel = '';
  if (typeof state.durationDays === 'number' && state.durationDays >= DURATION_MIN) {
    if (state.durationDays < 1) {
      durLabel = 'Outing';
    } else if (state.durationDays <= 1) {
      durLabel = 'Day Trip';
    } else if (state.durationDays <= 3) {
      durLabel = 'Weekend';
    } else {
      durLabel = 'Expedition';
    }
  }

  // ── Build the official trip name — most descriptive pattern first ──
  if (actName && destShort) {
    // "Scenic Hike to Summit Ridge"
    parts.push(actName, 'to', destShort);
  } else if (actName && originShort) {
    // "Scenic Hike in Yosemite"
    parts.push(actName, 'in', originShort);
  } else if (durLabel && destShort) {
    // "Weekend in Summit Ridge"
    parts.push(durLabel, 'in', destShort);
  } else if (durLabel && originShort) {
    // "Weekend in Yosemite"
    parts.push(durLabel, 'in', originShort);
  } else if (actName && durLabel) {
    // "Scenic Hike Day Trip"
    parts.push(actName, durLabel);
  } else if (actName) {
    // "Scenic Hike"
    parts.push(actName);
  } else if (destShort) {
    // "Summit Ridge Adventure"
    parts.push(destShort, 'Adventure');
  } else if (originShort) {
    // "Yosemite Adventure"
    parts.push(originShort, 'Adventure');
  } else if (durLabel) {
    // "Day Trip"
    parts.push(durLabel);
  } else {
    parts.push('My', 'Adventure');
  }

  var generatedName = parts.join(' ');
  // Cap at 60 chars (matches maxlength on the input)
  if (generatedName.length > 60) {
    generatedName = generatedName.substring(0, 57) + '...';
  }

  nameInput.value = generatedName;
  state.tripName = generatedName;
  tdAutoTripName = generatedName;
}

// The designer header title (#td-title) shows the trip's OFFICIAL name
// once one exists (auto-generated from the filled fields or typed) — the
// same name the Details field holds and the Active Trip hero displays at
// at-trip-title (user request). Empty/generic placeholders restore the
// default "YOUR NEXT ADVENTURE" heading.
function tdRefreshDesignerTitle(canvasEl, state) {
  if (!canvasEl || !state) return;
  var titleEl = canvasEl.querySelector('#td-title');
  if (!titleEl) return;
  var name = String(state.tripName || '').trim();
  // 'Outing' (the duration-only mount seed) and 'My Adventure' (the
  // empty-form fallback) are placeholders, not names — keep the default
  // heading for those. An auto-generated name only drives the title when
  // it is based on real user signals (activity / destination / duration);
  // the home-origin-only placeholder ('Outing in Madrid') stays hidden so
  // a fresh Spanish mount never leaks English text into the header.
  var official = (name && name !== 'Outing' && name !== 'My Adventure'
    && (name !== tdAutoTripName || tdAutoNameHasSignals(state))) ? name : '';
  if (official) {
    if (titleEl.textContent !== official) {
      titleEl.textContent = official;
      // Drop data-i18n so a translation pass can never clobber the name.
      titleEl.removeAttribute('data-i18n');
    }
  } else if (titleEl.getAttribute && titleEl.getAttribute('data-i18n') === null) {
    // The title was swapped to a name before and the name is gone →
    // restore the default heading. Only fires when WE removed data-i18n
    // (a fresh mount keeps the locale-correct translated heading).
    titleEl.textContent = tdResolveBadgeText('designer.header.title', 'YOUR NEXT ADVENTURE');
    titleEl.setAttribute('data-i18n', 'designer.header.title');
  }
}

function tdRefreshCompletion(canvasEl, state) {
  if (!canvasEl || !state) return;
  // Recent-change amber flash: pulse the elements that reflect a field
  // that just changed (diff against the last snapshot). Runs first so
  // the flash lands on the freshly-updated nodes.
  tdFlashChangedFields(canvasEl, state);
  // Keep the amber required-attention highlight in sync: sections whose
  // required field is now filled lose the highlight immediately.
  tdRefreshRequiredAttention(canvasEl, state);
  // Next-step callout: once a starting point is picked and required
  // sections are still missing, point at the first one explicitly (the
  // A1 → A2 handoff). Hides the moment everything is complete.
  tdRefreshNextStep(canvasEl, state);
  // Collapsed-section quick peeks — keep the header summaries in step
  // with state on every change (fills before the badge pass below).
  tdRefreshSectionPeeks(canvasEl, state);
  tdRefreshTrendsAndChips(canvasEl, state);
  // Trip preview sentence is debounced via tdScheduleInspectorRefresh
  // to prevent jitter on every keystroke.
  const filled = {
    origin: !!state.origin,
    destination: !!state.destination, // optional — never blocks
    activity: !!state.activity,
    crew: !!state.crew,
    // A start in the past is not "filled" — the When section badge/chip
    // must read as incomplete so the red section + disabled CTA stay
    // consistent with tdRequiredComplete.
    startDate: !!state.startDate && !tdWhenStartIsPast(state),
    durationDays: (typeof state.durationDays === 'number' && state.durationDays >= DURATION_MIN),
    forecastSource: !!state.forecastSource,
    apikey: tdHasOpenWeatherKey(),
  };
  // Status strip chips. Skip fields whose parent section is hidden
  // (plugin-driven dynamic sections).
  var hiddenFields = [];
  if (!tdIsPluginEnabled('activities')) hiddenFields.push('activity');
  if (!tdIsPluginEnabled('adventureTeam')) hiddenFields.push('crew');
  const chips = canvasEl.querySelectorAll('#td-strip .td-chip');
  for (let i = 0; i < chips.length; i++) {
    const f = chips[i].getAttribute('data-field');
    if (!f || hiddenFields.indexOf(f) !== -1) {
      if (chips[i]) chips[i].style.display = 'none';
      continue;
    }
    if (chips[i]) chips[i].style.display = '';
    const isComplete = !!filled[f];
    chips[i].classList.toggle('complete', isComplete);
    chips[i].classList.toggle('incomplete', !isComplete);
  }
  // Section badges. Skip badges for hidden sections.
  const map = { where: 'origin', what: 'activity', who: 'crew', when: 'startDate' };
  var hiddenSections = [];
  if (!tdIsPluginEnabled('activities')) hiddenSections.push('what');
  if (!tdIsPluginEnabled('adventureTeam')) hiddenSections.push('who');
  for (const sec in map) {
    if (!Object.prototype.hasOwnProperty.call(map, sec)) continue;
    if (hiddenSections.indexOf(sec) !== -1) {
      // Plugin-hidden section: clear any stale marker classes so a
      // leftover red/green bar can't leak back when the plugin is
      // re-enabled (the section has no UI while hidden).
      const hEl = canvasEl.querySelector('#td-sec-' + sec);
      if (hEl && hEl.classList) hEl.classList.remove('td-sec-set', 'td-sec-missing');
      continue;
    }
    const badge = canvasEl.querySelector('[data-badge="' + sec + '"]');
    if (badge) {
      const on = !!filled[map[sec]];
      badge.classList.toggle('complete', on);
      // Preset-first reveal: a section still holding a missing required
      // field reads "Required" (amber via .td-sec-needs-attention CSS)
      // until it's filled.
      const secEl = canvasEl.querySelector('#td-sec-' + sec);
      // Obvious 'done' marker on the section card itself — a green accent
      // bar + soft glow (CSS). The green badge alone was easy to miss; the
      // card-level state makes the roadmap read complete at a glance, even
      // while the section stays collapsed.
      if (secEl && secEl.classList) {
        secEl.classList.toggle('td-sec-set', on);
        // Missing-required status — the inverted state of the done marker:
        // a required section with no data yet carries a red accent bar
        // (CSS ::before) so the roadmap reads green=done / red=pending at
        // a glance, alongside the amber attention pulse when active.
        secEl.classList.toggle('td-sec-missing', !on);
      }
      const attentionOn = !!(secEl && secEl.classList && secEl.classList.contains('td-sec-needs-attention'));
      // User request: a past start reads as a distinct error state on the
      // When badge (⏰ In the past) instead of the generic Required label.
      const whenPast = sec === 'when' && tdWhenStartIsPast(state);
      let badgeText = '';
      if (whenPast) {
        badgeText = tdResolveBadgeText('designer.badge.pastStart', '\u23F0 In the past');
      } else if (attentionOn) {
        badgeText = tdResolveBadgeText('designer.badge.required', 'Required');
      } else if (sec === 'who') {
        // Section 3 (Who) partial state: crew count shown once selected.
        const count = state.crew ? state.crew.split(',').filter(Boolean).length : 0;
        badgeText = count > 0 ? ('✓ ' + count + ' selected') : '';
      } else if (sec === 'where' && state.routeId) {
        // Loaded route: the chain is hidden, so the badge reads "✓ Route"
        // (the route fills origin + stops + end point together).
        badgeText = tdResolveBadgeText('designer.where.badge.route', '✓ Route');
      } else if (sec === 'where' && on && !filled.destination) {
        badgeText = tdResolveBadgeText('designer.where.badge.originOnly', '✓ Origin set');
      } else if (on) {
        badgeText = '✓ Set';
      }
      // User request: a section with NO data must not carry a fake "Set"
      // badge — empty badges are hidden entirely (the peek + red accent
      // bar already signal "pending").
      badge.textContent = badgeText;
      badge.style.display = badgeText ? '' : 'none';
    }
  }
  // Details (optional) badge — only shows once something is entered.
  const detailsBadge = canvasEl.querySelector('[data-badge="details"]');
  if (detailsBadge) {
    const hasDetails = !!(state.tripName || state.notes
      || (state.distance != null && String(state.distance).length > 0));
    detailsBadge.textContent = hasDetails ? '✓ Set' : '';
    detailsBadge.style.display = hasDetails ? '' : 'none';
    detailsBadge.classList.toggle('complete', hasDetails);
  }
  // Progress bar + count.
  const complete = tdRequiredComplete(state);
  const total = tdGetActiveRequiredFields().length;
  const pct = (complete / total) * 100;
  const allDone = complete >= total;
  // A2 of the preset-first flow: once every required field is set, the
  // Trip Summary card gets the green border + ✓ treatment (CSS drives the
  // visuals; this just flips the class). The inspector-side card is
  // toggled from tdRefreshTripSummary on the same state.
  const summaryCard = canvasEl.querySelector('.td-summary-card');
  if (summaryCard && summaryCard.classList) summaryCard.classList.toggle('td-summary-complete', allDone);
  const bar = canvasEl.querySelector('#td-progress-bar');
  if (bar) bar.style.width = pct + '%';

  // ── Hero completion ring ──────────────────────────────────────
  // Canonical: HeroRing.sync owns the SVG dashoffset + number text. The
  // inline fallback mirrors it for sandbox/pre-wire states (tests run the
  // designer without HeroRing loaded).
  var ring = canvasEl.querySelector('#td-hero-ring');
  if (ring) {
    var ringAria = 'Completion progress';
    var ringTitle = String(complete) + ' of ' + String(total) + ' required fields complete';
    if (typeof window !== 'undefined' && window.HeroRing && typeof window.HeroRing.sync === 'function') {
      window.HeroRing.sync(ring, complete, {
        total: total,
        ariaLabel: ringAria,
        title: ringTitle,
        completeClass: true
      });
    } else {
      var ringFill = canvasEl.querySelector('#td-hero-ring-fill');
      var ringNum = canvasEl.querySelector('#td-hero-ring-num');
      if (ringFill && ringNum) {
        var circumference = 251.32741228718345; // 2*PI*40
        var offset = circumference - (complete / total) * circumference;
        ringFill.style.strokeDashoffset = offset;
        ringNum.innerHTML = String(complete) + '<span class="td-hero-ring-total">/' + String(total) + '</span>';
      }
      ring.title = ringTitle;
      ring.classList.toggle('complete', complete >= total);
    }
  }

  // ── Hero context chips ─────────────────────────────────────────
  tdRefreshHeroChips(canvasEl, state);
  // ── Hero Day + Time badge (right of the trip preview/name) ───────
  tdRefreshHeroStart(canvasEl, state);
  // Counter pill — keeps the leading "X/Y" prefix so the legacy test
  // assert (TripDesignerView.tests.js Group 5 ~line 411) still passes
  // regardless of the suffix length.
  const num = canvasEl.querySelector('#td-progress-num');
  if (num) num.textContent = complete + '/' + total;
  // T.10 — unified progress summary text per mockup spec. The .td-progress-
  // label DOM node gets the localized sentence ("X/Y required — Destination
  // optional" or "All required set — Destination optional"); the placeholder
  // substitution runs in JS so we keep the i18nDict values template-shape
  // friendly. See proposal/trip_designer_mockup.html:553.
  const labelEl = canvasEl.querySelector('#td-progress-label');
  if (labelEl) {
    const text = allDone
      ? tdResolveBadgeText('designer.strip.label.complete', 'All required set — Destination optional')
      : tdResolveBadgeText(
          'designer.strip.label.partial',
          '{complete}/{total} required — Destination optional'
        )
          .replace('{complete}', String(complete))
          .replace('{total}', String(total));
    labelEl.textContent = text;
  }
  // T.10 — green-when-done bar. Toggle .complete on the .td-progress host so
  // CSS flips the bar to var(--td-success) via the .td-progress.complete .bar
  // rule in TripDesignerView.html.
  const progressHost = canvasEl.querySelector('#td-strip .td-progress');
  if (progressHost) progressHost.classList.toggle('complete', allDone);
  // CREATE TRIP button enabled only when all required complete.
  var createBtn = canvasEl.querySelector('#td-btn-create');
  var stickyBtn = canvasEl.querySelector('#td-btn-deploy-sticky');
  if (createBtn || stickyBtn) {
    var all = tdAllRequiredComplete(state);
    if (all && !state._wasCompleteToastShown) {
      state._wasCompleteToastShown = true;
      // Ready moment: the sticky bar's persistent green glow already marks
      // the tappable state — add a one-shot pop on top (replaces the old
      // completion toast, which floated over the bar).
      var popBar = stickyBtn && stickyBtn.closest ? stickyBtn.closest('.td-sticky-deploy') : null;
      if (popBar && popBar.classList) {
        popBar.classList.add('td-sticky-ready-pop');
        setTimeout(function () {
          if (popBar && popBar.classList) popBar.classList.remove('td-sticky-ready-pop');
        }, 2000);
      }
    } else if (!all) {
      state._wasCompleteToastShown = false;
    }
    if (createBtn) {
      if (all) { createBtn.removeAttribute('aria-disabled'); createBtn.disabled = false; }
      else { createBtn.setAttribute('aria-disabled', 'true'); createBtn.disabled = true; }
    }
    if (stickyBtn) {
      if (all) { stickyBtn.removeAttribute('aria-disabled'); stickyBtn.disabled = false; }
      else { stickyBtn.setAttribute('aria-disabled', 'true'); stickyBtn.disabled = true; }
    }
    // Sticky-bar progress hint — explains the locked state so the bar
    // reads as intentional launch chrome (polish: it was invisible while
    // the button was disabled), then flips to a ready message when the
    // trip is launchable. Ready-state uses allDone (the same completion
    // source as the ring + progress bar) so the hint can never disagree
    // with the visible progress UI.
    var stickyHint = canvasEl.querySelector('#td-sticky-hint');
    if (stickyHint) {
      var hint;
      if (!tdStartingPointChosen) {
        // Preset-first: no starting point yet — guide the first decision.
        hint = tdResolveBadgeText('designer.sticky.gate', 'Pick a starting point to begin');
      } else {
        hint = allDone
          ? tdResolveBadgeText('designer.sticky.ready', 'All set — launch your trip')
          : tdResolveBadgeText('designer.sticky.hint', '{done} of {total} required fields to go')
              .replace('{done}', String(complete))
              .replace('{total}', String(total));
      }
      // Idempotent write — avoids pointless live-region churn + DOM
      // mutations when the refresh runs on every form change.
      if (stickyHint.textContent !== hint) stickyHint.textContent = hint;
      stickyHint.classList.toggle('ready', allDone && tdStartingPointChosen);
    }
  }
  // Auto-generate trip name when empty (activity, duration, location)
  tdAutoGenerateTripName(canvasEl, state);
  // Designer header title mirrors the official trip name (user request):
  // once a name exists (auto or typed) #td-title shows it; empty/generic
  // placeholders keep the default heading.
  tdRefreshDesignerTitle(canvasEl, state);
}

// Best-effort i18n lookup for JS-driven badge text (not data-i18n, set at runtime).
function tdResolveBadgeText(key, fallback) {
  if (typeof window === 'undefined' || !window.i18nDict) return fallback;
  try {
    const locale = (window.__tripDesignerLocale) || 'en';
    const entry = window.i18nDict[key];
    return (entry && (entry[locale] || entry.en)) || fallback;
  } catch (_) { return fallback; }
}

// ─── P3.2 Inspector helpers ───────────────────────────────────────────────

/** Open the right inspector panel and inject the static card HTML. */
function tdInspectorOpen() {
  if (typeof window === 'undefined' || !window.globalRightInspector) return;
  var insp = window.globalRightInspector;
  if (insp.isOpen) return; // already open
  insp.setContent(TD_INSPECTOR_TEMPLATE);
  insp.open();
  // Map plugin off: hide the inspector map card so the lazy-open case
  // never shows a dead map surface (consistent with tdSyncPluginSections).
  if (!tdIsPluginEnabled('map')) {
    var mCard = (typeof document !== 'undefined') ? document.getElementById('td-insp-map-card') : null;
    if (mCard) mCard.style.display = 'none';
  }
}

/** Close the inspector panel. */
function tdInspectorClose() {
  if (typeof window === 'undefined' || !window.globalRightInspector) return;
  window.globalRightInspector.close();
}

/** Schedule a debounced inspector refresh. Called from every form-change point. */
function tdScheduleInspectorRefresh(canvasEl) {
  if (_tdInspectorTimer) clearTimeout(_tdInspectorTimer);
  _tdInspectorTimer = setTimeout(function () {
    _tdInspectorTimer = null;
    var state = tdGetState();
    tdTryInitLeafletMap(canvasEl, state);
    tdRefreshCanvasMapPreview(canvasEl, state);
    tdRefreshEnvironmentPreview(canvasEl, state);
    // Origin change → stability-gated weather refetch (fires only once the
    // typed location settles; the fetch itself throttles to new-or-stale >5h)
    // keeps the Conditions Preview + Recommended departure fresh.
    tdScheduleForecastForLocation(canvasEl, state);
    tdRefreshTripSummary(canvasEl, state);
    tdRefreshTripPreview(canvasEl, state);
    // The preview sentence was just re-rendered (fresh .tp-accent nodes) —
    // re-pulse the segments for changes that are still live so the amber
    // recent-change flash survives the re-render.
    tdReapplyPreviewFlashes(canvasEl);
  }, INSPECTOR_DEBOUNCE_MS);
}

// ── PR-TD.2: Canvas-side map preview refresh ──────────────────────────
// Updates the canvas-side map preview card (pill, pin visibility,
// coords, hint) when origin changes. Mirrors the inspector-side
// map-preview update in tdRefreshInspector.
function tdRefreshCanvasMapPreview(canvasEl, state) {
  // Delegates to the shared TripMapPreviewCard module (extracted for
  // reuse in ActiveTripView). The module owns the empty-state / origin-
  // pin / loaded-route SVG + Leaflet layers; this wrapper keeps the
  // designer's public function name + call sites stable.
  if (!canvasEl || !state) return;
  if (typeof window === 'undefined' || !window.TripMapPreviewCard) return;
  try {
    window.TripMapPreviewCard.refresh(canvasEl, state, canvasEl._tdRoute || null);
  } catch (_) { /* best-effort — never break the form refresh */ }
}
/**
 * Wire section header clicks — tapping .sec-h toggles the .collapsed
 * class on the parent .td-form-section, expanding/collapsing the body.
 * Called during mount. Per-section collapse state is intentionally NOT
 * persisted (preset-first contract): a new trip always mounts with the
 * compact roadmap — all sections collapsed — enforced by the mount's
 * tdSetStartingPoint(false); only the user's current-session header
 * clicks toggle sections. Legacy td_sec_*_collapsed keys written by
 * older builds are retired on mount so they can never re-expand the
 * sections again.
 */
/** Find the nearest scrollable ancestor (the designer scrolls inside
 *  #shell-canvas; the desktop webview may scroll the body instead). */
function tdFindScrollParent(el) {
  if (!el || typeof el.parentElement !== 'object') return null;
  var node = el.parentElement;
  while (node) {
    var oy = '';
    try {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        oy = window.getComputedStyle(node).overflowY || '';
      }
    } catch (_) {}
    if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
        typeof node.scrollHeight === 'number' && typeof node.clientHeight === 'number' &&
        node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

/** True when a post-toggle scroll drift is the anchoring jump we should
 *  undo: the offset moved by ~the card's height delta (the collapse/
 *  expand reflow). That is the classic scroll-anchoring signature which
 *  overflow-anchor:none suppresses in browsers but some embedded
 *  webviews ignore. A genuine user scroll can move any distance, so it is
 *  never mistaken for a jump. */
function tdIsAnchoringJump(before, after, delta) {
  var jump = after - before;
  return jump !== 0 && Math.abs(jump + delta) <= 3;
}

/** Toggle a section's collapse state while keeping the canvas scroll
 *  offset stable (user request: the forms' Y must not move on
 *  collapse/expand). Collapsing/expanding reflows the page, and a browser
 *  that ignores overflow-anchor:none silently shifts the whole forms'
 *  on-screen Y — the sections appear to jump down/up. After the collapse
 *  transition settles we detect that jump by its signature (offset drift
 *  ≈ the card's height delta) and restore the pre-toggle offset; a user's
 *  own scroll during the animation is left alone. */
function tdToggleFormSection(canvasEl, section) {
  if (!canvasEl || !section || !section.classList) return;
  var scroller = tdFindScrollParent(section);
  var getOffset = function () {
    if (scroller && typeof scroller.scrollTop === 'number') return scroller.scrollTop;
    if (typeof window !== 'undefined' && typeof window.pageYOffset === 'number') return window.pageYOffset;
    return 0;
  };
  var before = getOffset();
  var rect0 = (typeof section.getBoundingClientRect === 'function') ? section.getBoundingClientRect() : null;
  var h0 = rect0 ? rect0.height : 0;
  // Token: a rapid second toggle supersedes the first settle-restore.
  var token = (section._tdToggleSeq || 0) + 1;
  section._tdToggleSeq = token;
  section.classList.toggle('collapsed');
  // Keep aria-expanded in sync on the focusable header (a11y: the header
  // is a role=button with tabindex=0, so its state must match the card).
  var hdr = section.querySelector ? section.querySelector('.sec-h') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', section.classList.contains('collapsed') ? 'false' : 'true');
  }
  tdRenumberSections(canvasEl);
  // The collapse transition is max-height 0.4s (+ 0.3s gap/opacity) —
  // wait for the layout to settle, then undo an anchoring jump. The timer
  // is stored on the section so unmount can clear it (no stray restore).
  clearTimeout(section._tdToggleTimer);
  section._tdToggleTimer = setTimeout(function () {
    section._tdToggleTimer = null;
    if (section._tdToggleSeq !== token) return; // superseded by a newer toggle
    var rect1 = (typeof section.getBoundingClientRect === 'function') ? section.getBoundingClientRect() : null;
    var h1 = rect1 ? rect1.height : h0;
    var after = getOffset();
    if (!tdIsAnchoringJump(before, after, h1 - h0)) return;
    if (scroller) scroller.scrollTop = before;
    else if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      try { window.scrollTo(0, before); } catch (_) {}
    }
  }, 460);
}

function tdWireSectionHeaders(canvasEl) {
  if (!canvasEl) return;
  // Retire the legacy per-section collapse keys. The preset-first flow
  // requires a fresh plan to be fully collapsed; older builds restored
  // these keys on mount, which could resurrect a previous session's
  // expanded sections. Clear them once so the residue is inert.
  try {
    if (typeof localStorage !== 'undefined') {
      for (var k = 0; k < TD_FORM_SECTION_IDS.length; k++) {
        var secEl = canvasEl.querySelector(TD_FORM_SECTION_IDS[k]);
        var secId = secEl && secEl.getAttribute ? secEl.getAttribute('id') : null;
        if (secId) {
          localStorage.removeItem('td_sec_' + secId + '_collapsed');
        }
      }
    }
  } catch (_) {}
  var headers = canvasEl.querySelectorAll('.td-form-section .sec-h');
  for (var i = 0; i < headers.length; i++) {
    var section = headers[i].closest('.td-form-section');
    (function (hdr, section) {
      // Initial aria-expanded must match the card's collapsed class (the
      // templates render a default; the When section mounts expanded).
      if (typeof hdr.setAttribute === 'function') {
        hdr.setAttribute('aria-expanded', section.classList.contains('collapsed') ? 'false' : 'true');
      }
      hdr.addEventListener('click', function () {
        tdToggleFormSection(canvasEl, section);
      });
      // Keyboard toggle (a11y): the header is a role=button with
      // tabindex=0, so Enter/Space must do what a click does. Same
      // pattern as the presets-banner toggle and the location pills.
      hdr.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          tdToggleFormSection(canvasEl, section);
        }
      });
      // Whole-card toggle (collapsed only): the entire section card is a tap
      // target to expand — clicks on its padding/gap area included, not just
      // the narrow header row. The header already handles its own row, so
      // skip clicks inside it to avoid a double toggle; expanded cards keep
      // header-only toggling (the body holds interactive controls).
      section.addEventListener('click', function (e) {
        if (!section.classList.contains('collapsed')) return;
        if (e.target && e.target.closest && e.target.closest('.sec-h')) return;
        tdToggleFormSection(canvasEl, section);
      });
    })(headers[i], section);
  }
}

/**
 * Make Trip Summary rows tappable — clicking a row expands and scrolls
 * to the corresponding form section.
 * Mapping: origin/destination → Where, activity → What, crew → Who,
 * start/duration → When.
 */
function tdWireSummaryRowClicks(canvasEl) {
  if (!canvasEl) return;
  // Summary row → form section it edits.
  var FIELD_TO_SECTION = {
    origin: 'td-sec-where',
    destination: 'td-sec-where',
    distance: 'td-sec-details',
    tripName: 'td-sec-details',
    activity: 'td-sec-what',
    crew: 'td-sec-who',
    start: 'td-sec-when',
    duration: 'td-sec-when'
  };
  // Summary row → the specific field control to flash + focus after the
  // section expands (progressive-disclosure navigation hub).
  var FIELD_TO_TARGET = {
    origin: '#td-pill-origin',
    destination: '#td-pill-dest',
    distance: '#td-distance-pill',
    tripName: '#td-trip-name',
    activity: '#td-activity-grid',
    crew: '#td-crew-members-list',
    start: '#td-range-pill',
    duration: '#td-range-pill'
  };

  /** Jump to the section + flash/focus the field for a summary row. */
  var jumpToField = function (row) {
    var field = row.getAttribute('data-field');
    var secId = FIELD_TO_SECTION[field];
    if (!secId) return;
    var section = canvasEl.querySelector('#' + secId);
    if (!section) return;
    section.classList.remove('collapsed');
    try { section.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {
      section.scrollIntoView();
    }
    section.classList.add('td-section-flash');
    setTimeout(function () { section.classList.remove('td-section-flash'); }, 1300);
    // Field-level highlight: flash the target control and move focus
    // so the user lands directly on the field they clicked.
    var targetSel = FIELD_TO_TARGET[field];
    if (targetSel) {
      var target = canvasEl.querySelector(targetSel);
      if (target) {
        target.classList.add('td-field-flash');
        setTimeout(function () { target.classList.remove('td-field-flash'); }, 1600);
        // Move focus without a second scroll (the section already
        // scrollIntoView'd); non-focusable containers just flash.
        if (target.focus) {
          try { target.focus({ preventScroll: true }); } catch (_) {
            try { target.focus(); } catch (__) {}
          }
        }
      }
    }
  };

  /** Wire a NodeList of summary rows to expand + scroll + flash + focus. */
  var wireRows = function (rowList) {
    for (var i = 0; i < rowList.length; i++) {
      (function (row) {
        row.addEventListener('click', function () { jumpToField(row); });
        // Keyboard parity: rows are role="button" + tabindex="0".
        row.addEventListener('keydown', function (e) {
          if (e && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) {
            e.preventDefault && e.preventDefault();
            jumpToField(row);
          }
        });
      })(rowList[i]);
    }
  };

  // Inspector-side Trip Summary (right panel).
  if (typeof document !== 'undefined') {
    var inspRoot = document.getElementById('shell-inspector');
    if (inspRoot) {
      wireRows(inspRoot.querySelectorAll('.td-insp-summary-row[data-field]'));
    }
  }

  // Canvas-side Trip Summary (side panel).
  var sideSummary = canvasEl.querySelector('.td-canvas-side .td-insp-summary');
  if (sideSummary) {
    wireRows(sideSummary.querySelectorAll('.td-insp-summary-row[data-field]'));
  }
}

/**
 * Refresh the canvas-side Environment Preview card (sunlight, temp).
 * Uses tdComputeSunTimes for a deterministic sunrise/sunset approximation
 * based on the trip's start date. Temperature shows "—" until real
 * forecast data is available (future PR: wire weather API).
 */
/** Weather availability for the Conditions Preview card (demo strategy —
 *  docs/widget-readiness-demo-strategy.md): live requires the weather plugin
 *  AND an OpenWeather key. Uses the centralized PluginKeyAvailability helper
 *  first; falls back to the designer's own localStorage probe so the status
 *  strip chip and the env card always agree. */
function tdWeatherLive() {
  if (typeof window === 'undefined') return false;
  if (!tdIsPluginEnabled('weather')) return false;
  if (tdHasOpenWeatherKey()) return true;
  try {
    if (window.PluginKeyAvailability && typeof window.PluginKeyAvailability.computeStatus === 'function') {
      return window.PluginKeyAvailability.computeStatus('weather').available !== false;
    }
  } catch (_) { /* fall through to false */ }
  return false;
}

/**
 * Resolve the unified demo weather for the Conditions Preview card.
 * Same seam + scenario as every other weather surface (ForecastWidget,
 * Insights, Active Trip): the client WeatherService routes a disabled
 * provider to WeatherDemoState, so `getWeatherData` returns the scenario
 * the user picked (or the boot random). Previously the env card showed a
 * generic seasonal sample (only when a start date existed) or "—" — the
 * actual weather never reached it. Returns the slim preview shape or null.
 */
function tdResolveDemoWeather() {
  try {
    if (typeof window === 'undefined') return null;
    var ws = window.__tdWeatherService || window.WeatherInteractor || null;
    if (!ws || typeof ws.getWeatherData !== 'function') return null;
    var origin = '';
    try {
      var st = (typeof tdGetState === 'function') ? tdGetState() : null;
      if (st && st.origin) origin = st.origin;
      // Honor the forecast-location dropdown: demo weather resolves for the
      // SELECTED location (origin / destination / waypoint) so switching the
      // loc-row dropdown changes the preview in demo mode too (mockup v2:
      // '🏠 Home — Lisbon' / '🏔️ Destination — Yosemite' / waypoints).
      if (st && typeof tdEnvSelectedLocKey === 'function' && typeof tdResolveForecastLocation === 'function') {
        var selKey = tdEnvSelectedLocKey(st);
        if (selKey !== 'origin') {
          var payload = tdEnvLocPayload(st, selKey);
          if (typeof payload === 'string' && payload.trim()) origin = payload.trim();
          else if (payload && typeof payload.lat === 'number' && typeof payload.lon === 'number') {
            origin = payload.lat + ',' + payload.lon;
          }
        }
      }
    } catch (_) { /* state store unavailable */ }
    var locKey = origin || 'Mock City';
    var scenario = 'clear';
    try {
      if (window.WeatherDemoState && typeof window.WeatherDemoState.getDemoScenario === 'function') {
        scenario = window.WeatherDemoState.getDemoScenario(locKey);
      }
    } catch (_) { /* scenario seam unavailable — clear default */ }
    var w = ws.getWeatherData(locKey, true, 'mock', 'day', 0, 'gt18', scenario);
    var cur = (w && w.current) ? w.current : null;
    if (!cur) return null;
    // The mock provider's normalized slot carries the full demo field set
    // (temp/feel/wind/deg/humidity/rain/uvi/clouds/condition/thermalIcon) —
    // surface it all so the Conditions Preview grid shows the complete
    // scenario data, exactly like the live payload.
    var temp = (typeof cur.temp === 'number') ? cur.temp
      : (cur.main && typeof cur.main.temp === 'number' ? cur.main.temp : null);
    if (temp === null) return null;
    return {
      temp: temp,
      feel: (typeof cur.feel === 'number') ? cur.feel
        : (cur.main && typeof cur.main.feels_like === 'number' ? cur.main.feels_like : null),
      wind: (typeof cur.wind === 'number') ? cur.wind
        : (cur.wind && typeof cur.wind.speed === 'number' ? cur.wind.speed : null),
      windDeg: (typeof cur.windDeg === 'number') ? cur.windDeg
        : (cur.wind && typeof cur.wind.deg === 'number' ? cur.wind.deg : null),
      humidity: (typeof cur.humidity === 'number') ? cur.humidity
        : (cur.main && typeof cur.main.humidity === 'number' ? cur.main.humidity : null),
      rain: (typeof cur.rain === 'number') ? cur.rain
        : (cur.main && typeof cur.main.pop === 'number' ? cur.main.pop * 100 : null),
      uvi: (typeof cur.uvi === 'number') ? cur.uvi : null,
      clouds: (typeof cur.clouds === 'number') ? cur.clouds
        : (cur.clouds && typeof cur.clouds.all === 'number' ? cur.clouds.all : null),
      condition: cur.condition || (cur.weather && cur.weather[0] && cur.weather[0].main) || '',
      icon: cur.thermalIcon || (cur.weather && cur.weather[0] && cur.weather[0].icon) || '',
      isDemo: true,
      // Which forecast location this demo payload covers (the loc-row
      // dropdown key) — lets the no-forecast empty state tell a demo
      // payload for the selected location apart from one for another place.
      _locKey: locKey
    };
  } catch (_) { /* weather seam unavailable — fall through to seasonal */ }
  return null;
}


/* ── v2 Conditions Preview helpers ─────────────────────────────────────── */

/** Day names for the day strip. */
var TD_ENV_DAY_NAMES = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

/**
 * Preview-day override (multi-day trips): the user can browse conditions
 * for a later day of the trip WITHOUT mutating the trip's actual start
 * date — `_tdEnvPreviewDay` holds the ISO date of the day being previewed,
 * null while the preview follows the trip start. Kept on the module, not
 * in the persisted state, so selecting a day never leaks into the trip
 * payload (user request: "tap the day so the conditions will be applicable
 * to that day").
 */
var _tdEnvPreviewDay = null;

/**
 * Effective preview date for the Conditions Preview card: the day-strip
 * selection when it still belongs to the current trip (within
 * [startDate, startDate + duration)), else the trip start. Resets the
 * stored preview day when the trip start/duration changed so the strip
 * can never show a day from a previous trip.
 */
function tdEnvPreviewDate(state) {
  if (!state || !state.startDate) { _tdEnvPreviewDay = null; return ''; }
  if (!_tdEnvPreviewDay) return state.startDate;
  var tripDay = (state.startDate || '').slice(0, 10);
  var pDay = String(_tdEnvPreviewDay).slice(0, 10);
  if (tripDay && pDay && pDay !== tripDay) {
    var t0 = new Date(tripDay + 'T00:00:00');
    var p0 = new Date(pDay + 'T00:00:00');
    if (!isNaN(t0.getTime()) && !isNaN(p0.getTime())) {
      var diff = Math.round((p0 - t0) / 86400000);
      var days = (typeof state.durationDays === 'number')
        ? Math.max(1, Math.ceil(state.durationDays)) : 1;
      if (diff >= 0 && diff < days) return _tdEnvPreviewDay;
    }
  }
  _tdEnvPreviewDay = null;
  return state.startDate;
}

/**
 * Selected forecast-location key for the Conditions Preview: which of the
 * trip's places (origin/destination/waypoint) weather is fetched for.
 * Defaults to 'origin' (the home base). Persisted on the state so the
 * choice survives re-renders; the trip payload ignores it.
 */
function tdEnvSelectedLocKey(state) {
  return (state && state.envForecastLoc) || 'origin';
}

/** Display label for a forecast-location key (used in the dropdown + the
 *  freshness banner). Falls back through the same pill chains the Where
 *  section uses so the user sees "My Location"/names, never raw coords. */
function tdEnvSelectedLocLabel(state, key) {
  key = key || tdEnvSelectedLocKey(state);
  if (!state) return '';
  if (key === 'origin') return tdOriginLabel(state) || state.originName || state.origin || '';
  if (key === 'destination') {
    return (state.destinationName && !tdLooksLikeCoords(state.destinationName))
      ? state.destinationName : (state.destination || '');
  }
  var m = /^destination-(\d+)$/.exec(key);
  if (m) {
    var idx = parseInt(m[1], 10) - 1;
    var name = (state.destinations && state.destinations[idx]) ? state.destinations[idx] : '';
    return name || state[key + 'Name'] || '';
  }
  return '';
}

/**
 * Weather RPC payload for a specific trip field ('origin' | 'destination'
 * | 'destination-N'): precise coords object when known (so the provider
 * skips geocoding), else the display name string (provider geocodes).
 */
function tdEnvLocPayload(state, key) {
  if (!state) return null;
  key = key || tdEnvSelectedLocKey(state);
  if (key === 'destination') {
    if (typeof state.destinationLat === 'number' && typeof state.destinationLon === 'number') {
      return { lat: state.destinationLat, lon: state.destinationLon,
        name: state.destinationName || state.destination || 'Destination' };
    }
    var dName = (state.destinationName && !tdLooksLikeCoords(state.destinationName))
      ? state.destinationName : state.destination;
    return dName || null;
  }
  var m = /^destination-(\d+)$/.exec(key);
  if (m) {
    var idx = parseInt(m[1], 10) - 1;
    var name = (state.destinations && state.destinations[idx]) ? state.destinations[idx] : '';
    return name || state[key + 'Name'] || null;
  }
  // origin — no payload resolution here; tdResolveForecastLocation handles
  // the home/coords fallback chain for the start point.
  return null;
}

/**
 * Does the current __tdLastWeatherData hold a real forecast for the
 * selected location? Real (non-demo) data counts when its throttle key
 * matches the selected location's key — so a cached home forecast never
 * masquerades as a destination forecast. The one exception is caller-
 * supplied data WITHOUT fetch bookkeeping (window.__tdForecastOrigin
 * unset — direct assignment / legacy consumers / tests): that data is
 * authoritative by contract and renders live, matching the pre-existing
 * "caller-supplied data wins" behavior. Every real fetch path
 * (RPC success + home pre-fill) books __tdForecastOrigin, so once any
 * fetch has run, mismatches are detected.
 */
function tdEnvHasForecastFor(state, wx) {
  if (!wx || wx.isDemo || wx.demo || typeof wx.temp !== 'number') return false;
  var fetchedKey = (typeof window !== 'undefined') ? window.__tdForecastOrigin : null;
  if (!fetchedKey) return true;
  var locPayload = tdResolveForecastLocation(state);
  var locKey = (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload ? (locPayload.lat + ',' + locPayload.lon).toLowerCase() : '');
  return !!locKey && fetchedKey === locKey;
}

/** Does the current weather payload (real OR demo) cover the SELECTED
 *  forecast location? Real payloads use the same key match as
 *  tdEnvHasForecastFor; demo payloads carry the resolved _locKey tag set by
 *  tdResolveDemoWeather. A payload for the home base must never masquerade
 *  as a destination forecast — that mismatch drives the loc-row dropdown
 *  + empty state ('pick a location and hit Refresh'). */
function tdEnvPayloadCoversSelected(state, wx) {
  if (!state || !wx || typeof wx.temp !== 'number') return false;
  if (wx.isDemo || wx.demo) {
    // Demo payload: covered only when it was resolved FOR the selected
    // location (untagged legacy payloads are treated as covering — they
    // predate the loc-row and match the pre-existing demo behavior).
    if (wx._locKey) {
      var locPayload = tdResolveForecastLocation(state);
      var locKey = (typeof locPayload === 'string')
        ? String(locPayload).trim().toLowerCase()
        : (locPayload ? (locPayload.lat + ',' + locPayload.lon).toLowerCase() : '');
      return !!locKey && String(wx._locKey).toLowerCase() === locKey;
    }
    return true;
  }
  return tdEnvHasForecastFor(state, wx);
}

/** Render the day selector strip for a multi-day trip. */
function tdEnvRenderDayStrip(card, state) {
  var strip = card.querySelector('#td-env-day-strip');
  if (!strip) return;
  // The chip tap re-renders THIS card (not the document's #td-canvas-env,
  // which may be a different instance when the same preview is mounted on
  // another surface via window.ConditionsPreview).
  var previewCard = card;
  if (!state.startDate || !state.durationDays) { strip.hidden = true; return; }
  var days = Math.max(1, Math.ceil((typeof state.durationDays === 'number' ? state.durationDays : 0.1)));
  // Multi-day only: a 1-day trip has nothing to select between.
  if (days < 2) { strip.hidden = true; return; }
  var start = new Date(state.startDate);
  if (isNaN(start.getTime())) { strip.hidden = true; return; }
  strip.hidden = false;
  var previewDay = (tdEnvPreviewDate(state) || state.startDate).slice(0, 10);
  strip.innerHTML = '';
  for (var i = 0; i < days; i++) {
    var d = new Date(start.getTime() + i * 86400000);
    var dateStr = tdFormatDateToISO(d);
    var chip = document.createElement('button');
    chip.type = 'button';
    // Compare on the date part only (dateStr is a full YYYY-MM-DDTHH:mm
    // datetime, previewDay is the trip's day).
    chip.className = 'td-env-day-chip' + (dateStr.slice(0, 10) === previewDay ? ' active' : '');
    chip.setAttribute('data-date', dateStr);
    chip.setAttribute('aria-label', TD_ENV_DAY_NAMES[d.getDay()] + ' ' + d.getDate());
    var nameSpan = document.createElement('span');
    nameSpan.className = 'td-env-day-name';
    nameSpan.textContent = TD_ENV_DAY_NAMES[d.getDay()];
    var numSpan = document.createElement('span');
    numSpan.className = 'td-env-day-num';
    numSpan.textContent = d.getDate();
    chip.appendChild(nameSpan);
    chip.appendChild(numSpan);
    (function (chipEl, dayStr) {
      chipEl.addEventListener('click', function () {
        // Preview-only: switch the conditions to that day without touching
        // the trip's real start date (user request). The chip that matches
        // the preview day carries .active on the next render.
        _tdEnvPreviewDay = dayStr;
        var s = tdGetState();
        tdRefreshEnvironmentPreview(null, s, previewCard);
      });
    })(chip, dateStr);
    strip.appendChild(chip);
  }
}

/**
 * Render the freshness banner. States:
 *   - real forecast for the SELECTED location → green "Cached · <loc> ·
 *     Updated X ago · <min>°–<max>°C" (refresh affordance still there).
 *   - live weather configured but NO real forecast for the selected
 *     location (data for a different place, or nothing fetched yet) →
 *     amber "No forecast yet · <loc>" — the user asked to be told and be
 *     able to hit Refresh (user request: "tell the user and add a refresh
 *     button so he can fetch it").
 *   - demo mode → hidden (the demo notice owns the messaging).
 */
/** Freshness state of the Conditions Preview weather payload (mockup
 *  contract: `.td-env-fresh.cached` green / `.td-env-fresh.stale` amber +
 *  the header Stale badge). Same 5h staleness threshold as the refetch
 *  throttle, measured from the payload's own _fetchedAt when present (else
 *  the fetch bookkeeping). 'cached' = real forecast for the selected
 *  location under 5h old; 'stale' = real forecast older than 5h (or a demo
 *  payload older than 5h); 'none' = no usable payload. */
function tdEnvFreshState(state, wx) {
  if (!state || !state.origin || !state.startDate) return 'none';
  var hasReal = !!(wx && typeof wx.temp === 'number' && !wx.isDemo && !wx.demo);
  if (hasReal && tdEnvHasForecastFor(state, wx)) {
    return (typeof wx._fetchedAt === 'number' && (Date.now() - wx._fetchedAt) > 5 * 60 * 60 * 1000) ? 'stale' : 'cached';
  }
  // Demo / seasonal payload: it represents the current preview, so fresh
  // (< 5h) reads as cached, older as stale — never "no forecast". Scoped
  // to demo-marked payloads only: a real payload that merely lacks a
  // forecast for the selected location must stay 'none' (no forecast).
  if (wx && (wx.isDemo || wx.demo)) {
    if (typeof wx._fetchedAt === 'number') {
      return (Date.now() - wx._fetchedAt) > 5 * 60 * 60 * 1000 ? 'stale' : 'cached';
    }
    return 'none';
  }
  return 'none';
}

/** Render the canonical widget-style Demo-data badge into the env card
 *  header (user request): shown when the weather plugin is disabled or the
 *  OpenWeather key is missing — the same gold .plugin-demo-badge +
 *  deep-link strategy every dashboard widget uses (GearPackCore
 *  _weatherDemoBadge / ActiveTripView atWeatherDemoBadge). The badge is
 *  keyboard-operable (role=button + tabindex) and its click opens the
 *  canonical API-key config flow (globalOpenWeatherApiKeyConfig →
 *  DemoDataDialog.openApiKeyConfig → Preferences apikeys fallback). */
function tdEnvRenderDemoBadge(card) {
  if (!card || typeof card.querySelector !== 'function') return;
  var slot = card.querySelector('#td-env-demo-badge');
  if (!slot) return;
  var isDemo = !tdWeatherLive();
  if (!isDemo) { slot.hidden = true; slot.innerHTML = ''; return; }
  var badgeKey = '';
  try {
    var PKA = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
    if (PKA && typeof PKA.computeStatus === 'function') {
      var st = PKA.computeStatus('weather');
      badgeKey = st && st.keyName ? String(st.keyName) : '';
    }
  } catch (_) { /* best-effort badge key */ }
  var title = 'Weather API key required for live data — showing demo data. Click to manage API keys'
    + (badgeKey ? ' (' + badgeKey + ')' : '') + '.';
  slot.innerHTML = '<span class="plugin-demo-badge" data-gp-action="demo-api-keys" role="button" tabindex="0"'
    + ' aria-label="' + tdI18nText('designer.env.demo.badgeAria', 'Demo data — add API key') + '"'
    + ' title="' + title + '">'
    + '<span class="plugin-demo-badge-icon" aria-hidden="true">&#9888;&#65039;</span> '
    + tdI18nText('designer.env.demo.badge', 'Demo data')
    + '</span>';
  slot.hidden = false;
}

function tdEnvRenderFreshness(card, state, wx) {
  // The freshness banner merged with the location selector into ONE bar
  // (user request): the state classes now land on the merged #td-env-loc-row
  // element (the legacy #td-env-fresh ID is retired with the old banner).
  var fresh = card.querySelector('#td-env-loc-row');
  if (!fresh) return;
  var textEl = card.querySelector('[data-bind="env-fresh-text"]');
  var badge = card.querySelector('#td-env-stale-badge');
  if (!state.origin || !state.startDate) {
    fresh.hidden = true;
    if (badge) badge.hidden = true;
    return;
  }
  // The freshness banner is shown in every mode (live cached/stale, demo,
  // seasonal) — the mockup renders it for all three scenarios. The state
  // class drives the green/amber look.
  fresh.hidden = false;
  var stateKey = tdEnvFreshState(state, wx);
  var loc = tdEnvSelectedLocLabel(state) || state.origin || '';
  var when = '';
  if (wx && wx._fetchedAt) {
    var age = Date.now() - wx._fetchedAt;
    if (age < 600000) when = tdI18nText('designer.env.fresh.updatedJustNow', 'Updated just now');
    else if (age < 3600000) {
      var mins = Math.floor(age / 60000);
      when = tdI18nText('designer.env.fresh.updatedMin', 'Updated ' + mins + ' min ago').replace('{n}', String(mins));
    } else {
      var hrs = Math.floor(age / 3600000);
      when = tdI18nText('designer.env.fresh.updatedH', 'Updated ' + hrs + 'h ago').replace('{n}', String(hrs));
    }
  }
  var tempStr = '';
  var hasForLoc = tdEnvHasForecastFor(state, wx);
  if (hasForLoc && typeof wx.temp === 'number') {
    var hi = Math.round(wx.temp + 5);
    var lo = Math.round(wx.temp - 8);
    tempStr = lo + '°–' + hi + '°C';
  }
  var isDemoPayload = !!(wx && (wx.isDemo || wx.demo));
  var label = '';
  if (isDemoPayload) {
    // Demo mode (no API key / weather plugin off): the refresh button is
    // hidden (nothing to refetch) — label the demo scenario explicitly so
    // the bar never reads as a live cache. Keep the state tint (demo
    // payloads age like live ones), just own the copy.
    label = tdI18nText('designer.env.fresh.demo', 'Demo forecast');
  } else if (stateKey === 'cached') label = tdI18nText('designer.env.fresh.cached', 'Cached');
  else if (stateKey === 'stale') label = tdI18nText('designer.env.fresh.stale', 'Stale');
  else label = tdI18nText('designer.env.fresh.noForecast', 'No forecast yet');
  fresh.className = 'td-env-fresh ' + (stateKey === 'cached' ? 'cached' : 'stale');
  // Header Stale badge (mockup: ic demo → stale chip): shown only while the
  // payload is genuinely stale, hidden for cached / no-forecast.
  if (badge) {
    badge.hidden = stateKey !== 'stale';
    badge.textContent = tdI18nText('designer.env.stale.badge', 'Stale');
  }
  if (textEl) textEl.textContent = [label, loc, when, tempStr].filter(Boolean).join(' · ');
}

/**
 * Render the location selector row. Visible when the trip has more than
 * one place to fetch weather for (origin + destination/waypoints) or a
 * non-origin location is selected — the user picks the location the
 * Conditions Preview will fetch against, then hits Refresh (user request:
 * "if we have a destination or waypoint we need a droplist with those...
 * the user then clicks on refresh and the conditions preview and other
 * weather related elements will need to refresh / fetch data").
 * Shown in every mode (live + demo): demo weather resolves per selected
 * location, so the dropdown is meaningful without an API key too.
 */
function tdEnvRenderLocationSelector(card, state) {
  var row = card.querySelector('#td-env-loc-row');
  if (!row) return;
  if (!state.origin || !state.startDate) { row.hidden = true; return; }
  // The row is the merged freshness + location bar — its visibility is
  // owned by tdEnvRenderFreshness (the status text must show even when
  // there is no location choice). This function only manages the dropdown
  // + refresh inside it.
  var opts = tdEnvLocOptions(state);
  if (!opts.length) { return; }
  var sel = card.querySelector('#td-env-loc-select');
  var locRow = card.querySelector('.td-env-loc-row-inner');
  var selected = tdEnvSelectedLocKey(state);
  // Self-heal a stale selection: the persisted key can point at a field
  // that was cleared since (destination removed in the Where section,
  // route cleared, Reset, or an extra stop removed). When the key no
  // longer exists among the current options, reset it to the first
  // available option (origin) so the dropdown, freshness banner, and
  // payload-coverage checks all follow the live state instead of a
  // vanished location (user report: preview not updated after clearing
  // the destination).
  var selectedExists = false;
  for (var oi = 0; oi < opts.length; oi++) {
    if (opts[oi].key === selected) { selectedExists = true; break; }
  }
  if (!selectedExists && opts.length) {
    selected = opts[0].key;
    if (state) state.envForecastLoc = opts[0].key;
  }
  var hasChoice = opts.length > 1 || selected !== 'origin';
  // The refresh button lives in the STATUS row (owned by tdWireEnvRefresh:
  // live weather only). The dropdown row is what hides without a location
  // choice — the card itself stays visible so the freshness text always
  // renders.
  if (locRow) locRow.hidden = !hasChoice;
  if (sel) sel.hidden = !hasChoice;
  if (!hasChoice) return;
  if (sel) {
    // Rebuild options each render (labels follow origin/dest edits).
    sel.innerHTML = '';
    for (var i = 0; i < opts.length; i++) {
      var opt = document.createElement('option');
      opt.value = opts[i].key;
      opt.textContent = opts[i].label;
      if (opts[i].key === selected) opt.selected = true;
      sel.appendChild(opt);
    }
    if (!sel._wired) {
      sel._wired = true;
      sel.addEventListener('change', function () {
        var st = tdGetState();
        // Preview-only selection: mark the new forecast location; the card
        // flips to the "No forecast yet" state until the user hits Refresh
        // (no auto-fetch on dropdown change — deliberate).
        st.envForecastLoc = sel.value;
        tdRefreshEnvironmentPreview(null, st);
      });
    }
  }
}

/** Build the dropdown options for the forecast-location selector:
 *  origin (home base) first, then destination, then any extra waypoints
 *  (state.destinations). Each entry is { key, label, payload } with the
 *  label in the mockup's emoji + name shape (🏠 Home — Madrid). */
function tdEnvLocOptions(state) {
  var out = [];
  if (!state) return out;
  var originLabel = tdEnvSelectedLocLabel(state, 'origin');
  if (state.origin && originLabel) {
    out.push({ key: 'origin',
      label: '🏠 ' + tdI18nText('designer.env.loc.home', 'Home') + ' — ' + originLabel });
  }
  if (state.destination) {
    var dLabel = tdEnvSelectedLocLabel(state, 'destination');
    if (dLabel) {
      out.push({ key: 'destination',
        label: '🏔️ ' + tdI18nText('designer.env.loc.dest', 'Destination') + ' — ' + dLabel });
    }
  }
  if (state.destinations && state.destinations.length) {
    for (var i = 0; i < state.destinations.length; i++) {
      var wName = state.destinations[i];
      if (!wName) continue;
      out.push({ key: 'destination-' + (i + 1),
        label: '⛰️ ' + tdI18nText('designer.env.loc.waypoint', 'Waypoint') + ' — ' + wName });
    }
  }
  return out;
}

/** Compute best depart/arrive times from sun times. */
function tdEnvComputeBestTimes(sun, state) {
  if (!sun || !state.startDate) return null;
  var start = new Date(state.startDate);
  var dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  var fmt = function (mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };
  return { depart: fmt(sun.sunrise + 15), arrive: fmt(sun.sunset - 30) };
}

/**
 * Relative calendar-day label for the recommended-start/return pills.
 * Returns '' when the date is today (the plain time is unambiguous),
 * 'tomorrow' / 'in 2 days' for the near window, and a short localized
 * date (e.g. 'Aug 27') for anything farther out. This matters because the
 * recommended start rolls to TOMORROW's sunrise when it's already too
 * late today (tdRecommendedStartInfo), so a bare "06:57" would silently
 * point at the wrong day.
 */
function tdEnvRelativeDayLabel(iso) {
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var diff = Math.round((day.getTime() - today.getTime()) / 86400000);
  if (diff <= 0) return '';
  if (diff === 1) return tdI18nText('designer.env.day.tomorrow', 'tomorrow');
  if (diff === 2) return tdI18nText('designer.env.day.inDays', 'in 2 days').replace('{n}', '2');
  var locale = (typeof window !== 'undefined' && window.__tripDesignerLocale === 'es') ? 'es-ES' : 'en-US';
  try {
    return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  } catch (_) {
    return String(d.getDate()) + '/' + String(d.getMonth() + 1);
  }
}

/** Render best depart/arrive pills. */
function tdEnvRenderBestTimes(card, state, sun, canvasEl) {
  // Thread the canvas root onto the card so the pill tap handlers can run
  // the full post-apply refresh chain (tdApplyStartISO) on it. Resolved
  // here (once per render) rather than in the handler so re-renders keep
  // the freshest reference.
  if (card && canvasEl) card.canvasRoot = canvasEl;
  else if (card && typeof document !== 'undefined' && document.getElementById) {
    try {
      card.canvasRoot = document.getElementById('shell-canvas')
        || document.getElementById('td-canvas') || null;
    } catch (_) {}
  }
  var actions = card.querySelector('#td-env-actions');
  if (!actions) return;
  if (!sun || !state.startDate) { actions.hidden = true; return; }
  actions.hidden = false;
  var fmt = function (mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };
  // User request: the pills mirror the 🛡️ Recommended WHEN chips — the
  // safest start (tdRecommendedStartInfo) and the safest return
  // (start + recommended duration). Falls back to the sun-based best
  // times when no recommendation resolves (defensive; the recommendation
  // engine is sun-driven so it normally always resolves).
  var departIso = null, arriveIso = null;
  try {
    var recStart = tdRecommendedStartInfo(state);
    if (recStart && recStart.iso) {
      var recDate = new Date(recStart.iso);
      if (!isNaN(recDate.getTime())) departIso = recStart.iso;
    }
    var recDur = tdRecommendedDurationInfo(state);
    if (departIso && recDur && typeof recDur.days === 'number' && recDur.days > 0) {
      var ret = new Date(new Date(departIso).getTime() + recDur.days * 86400000);
      if (!isNaN(ret.getTime())) arriveIso = tdFormatDateToISO(ret);
    }
  } catch (_) { /* fall through to sun best times */ }
  var best = tdEnvComputeBestTimes(sun, state);
  if (!best) { actions.hidden = true; return; }
  var departLabel = best.depart, arriveLabel = best.arrive;
  var departApply = null, arriveApply = null;
  if (departIso) {
    var dd = new Date(departIso);
    departLabel = fmt(dd.getHours() * 60 + dd.getMinutes());
    departApply = departIso;
  }
  if (arriveIso) {
    var ad = new Date(arriveIso);
    arriveLabel = fmt(ad.getHours() * 60 + ad.getMinutes());
    arriveApply = arriveIso;
  }
  // Day context: when the recommended window lands on a later calendar day
  // (e.g. "too late today — wait for tomorrow's sunrise") the pill value
  // appends the relative day so the user knows which day the time is for.
  var departDay = tdEnvRelativeDayLabel(departIso || (state && state.startDate));
  var arriveDay = tdEnvRelativeDayLabel(arriveIso || departIso || (state && state.startDate));
  if (departDay) departLabel = departLabel + ' · ' + departDay;
  if (arriveDay) arriveLabel = arriveLabel + ' · ' + arriveDay;
  var departEl = card.querySelector('#td-env-pill-depart');
  var arriveEl = card.querySelector('#td-env-pill-arrive');
  // Tapping either pill updates the trip exactly like the 🛡️ Recommended
  // WHEN chip: apply the ISO and run the same full refresh chain (hero
  // start + countdown, When chip pressed states, inspector, Conditions
  // Preview, completion) via tdApplyStartISO, so every surface syncs, not
  // just this card. The canvas is threaded down from
  // tdRefreshEnvironmentPreview(canvasEl, …) so the chain runs on the same
  // root the rest of the designer refreshes use.
  var canvas = (typeof card.canvasRoot === 'object' && card.canvasRoot) ? card.canvasRoot : null;
  if (departEl) {
    var departVal = departEl.querySelector('[data-bind="env-best-depart"]');
    if (departVal) departVal.textContent = departLabel;
    if (departDay) departEl.setAttribute('aria-label', 'Apply recommended start time — ' + departDay);
    departEl._applyIso = departApply;
    if (!departEl._envPillWired) {
      departEl._envPillWired = true;
      departEl.addEventListener('click', function () {
        var s = tdGetState();
        var iso = departEl._applyIso;
        if (!iso && s && s.startDate) {
          var parts = String(s.startDate).split('T');
          iso = parts[0] + 'T' + departLabel + ':00';
        }
        if (canvas) tdApplyStartISO(canvas, iso);
      });
    }
  }
  if (arriveEl) {
    var arriveVal = arriveEl.querySelector('[data-bind="env-best-arrive"]');
    if (arriveVal) arriveVal.textContent = arriveLabel;
    if (arriveDay) arriveEl.setAttribute('aria-label', 'Apply recommended return time — ' + arriveDay);
    arriveEl._applyIso = arriveApply;
    if (!arriveEl._envPillWired) {
      arriveEl._envPillWired = true;
      arriveEl.addEventListener('click', function () {
        var s = tdGetState();
        var iso = arriveEl._applyIso;
        if (!iso && s && s.startDate) {
          var parts = String(s.startDate).split('T');
          iso = parts[0] + 'T' + arriveLabel + ':00';
        }
        if (canvas) tdApplyStartISO(canvas, iso);
      });
    }
  }
}

/** Apply color grading to a temp/wind value element. */
function tdEnvGradeValue(el, value, type) {
  if (!el || typeof value !== 'number') return;
  el.classList.add(type === 'temp' ? 'td-env-temp-grad' : 'td-env-wind-grad');
}

/** Derive quick risks from the briefing panel advisory seams. */
function tdEnvDeriveRisks(state) {
  var out = [];
  var seen = {};
  var push = function (a) {
    if (!a) return;
    var sev = a.severity;
    if (sev !== 'high' && sev !== 'med') return;
    var t = String(a.title || a.label || '').trim();
    if (!t || seen[t]) return;
    seen[t] = true;
    out.push({ icon: a.icon || (sev === 'high' ? '🚩' : '⚠️'), label: t, severity: sev });
  };
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveAdvisories === 'function' &&
        typeof window.atReadTripDraft === 'function') {
      var adv = window.atDeriveAdvisories(window.atReadTripDraft());
      if (Array.isArray(adv)) {
        for (var i = 0; i < adv.length; i++) push(adv[i]);
        if (out.length) return out;
      }
    }
  } catch (_) { /* fall through */ }
  try {
    if (typeof window !== 'undefined' && window.InsightsWidgetAdvisories &&
        typeof window.InsightsWidgetAdvisories.derive === 'function') {
      var wData = null;
      if (typeof window.InsightsWidgetAdvisories.fetch === 'function') {
        try { wData = window.InsightsWidgetAdvisories.fetch(state); } catch (_) {}
      }
      var adv2 = window.InsightsWidgetAdvisories.derive(state, wData);
      if (Array.isArray(adv2)) {
        for (var j = 0; j < adv2.length; j++) {
          push({ title: adv2[j].title, icon: adv2[j].icon, severity: adv2[j].severity || 'med' });
        }
        if (out.length) return out;
      }
    }
  } catch (_) { /* fall through */ }
  return out;
}

/** Render the Quick Risks section — visual severity chips (user request:
 *  "less detail, more visual, combine into nice chunk boxes"). Each risk is
 *  a colored chip box: icon in a tinted roundel + label + severity tag.
 *  Labels are escaped (innerHTML output boundary). */
function tdEnvRenderRisks(card, state) {
  var risks = card.querySelector('#td-env-risks');
  var list = card.querySelector('#td-env-risks-list');
  if (!risks || !list) return;
  if (!state.startDate) { risks.hidden = true; return; }
  var items = tdEnvDeriveRisks(state);
  risks.hidden = !items.length;
  // Collapse/expand toggle — canonical chevron + .collapsed pattern
  // (user request: wrap the risks in a card with a toggle).
  var toggleHdr = card.querySelector('#td-env-risks-toggle');
  if (toggleHdr && !toggleHdr._wired) {
    toggleHdr._wired = true;
    toggleHdr.addEventListener('click', function () {
      tdToggleRisksCard(risks);
    });
    toggleHdr.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tdToggleRisksCard(risks);
      }
    });
  }
  var sev = function (s) {
    return s === 'high'
      ? { key: 'high', color: '#f87171', bg: 'rgba(239,68,68,0.14)', border: 'rgba(239,68,68,0.38)', tag: 'HIGH', tagBg: 'rgba(239,68,68,0.24)' }
      : { key: 'med', color: '#fbbf24', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.34)', tag: 'MED', tagBg: 'rgba(245,158,11,0.20)' };
  };
  var esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var html = items.map(function (r) {
    var v = sev(r.severity);
    return '<div class="td-risk-chip" data-sev="' + v.key + '"'
      + ' style="--rk-c:' + v.color + ';--rk-bg:' + v.bg + ';--rk-bd:' + v.border + '">'
      + '<span class="td-risk-ico" aria-hidden="true">' + esc(r.icon || (v.key === 'high' ? '🚩' : '⚠️')) + '</span>'
      + '<span class="td-risk-txt">' + esc(r.label) + '</span>'
      + '<span class="td-risk-tag">' + v.tag + '</span>'
      + '</div>';
  }).join('');
  list.innerHTML = html;
}

/** Refresh handlers: freshness-banner button, location-row button, and
 *  the header date label (tap it to reveal the day selector strip). */
/** Toggle the Quick Risks card's collapsed state + sync the header
 *  aria-expanded (canonical chevron + .collapsed pattern). */
function tdToggleRisksCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-risks-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
}

/** Toggle the Conditions Preview card's collapsed state + sync the header
 *  aria-expanded (canonical chevron + .collapsed pattern — replaces the
 *  retired native <details>/<summary> collapsible). */
function tdToggleEnvCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-head-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
}

function tdWireEnvRefresh(card) {
  // Collapse/expand toggle — canonical chevron + .collapsed pattern (the
  // card used to be a native <details>/<summary>; removed so only the
  // shared .td-sec-chevron toggle exists, matching the form sections).
  var toggleHdr = card.querySelector('#td-env-head-toggle');
  if (toggleHdr && !toggleHdr._wired) {
    toggleHdr._wired = true;
    toggleHdr.addEventListener('click', function (e) {
      // Ignore clicks that land on the inner action buttons (forecast /
      // date) — they own their own handlers.
      if (e && e.target && e.target.closest && e.target.closest('button')) return;
      tdToggleEnvCard(card);
    });
    toggleHdr.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tdToggleEnvCard(card);
      }
    });
  }
  // Weather icon → open the full forecast as a right-side panel (user
  // request): the canonical globalOpenWidgetFullPanel seam mounts the
  // ForecastFull widget in the right inspector; falls back to mounting
  // ForecastFull directly when that seam is absent.
  var fcBtn = card.querySelector('#td-env-forecast-btn');
  if (fcBtn && !fcBtn._wired) {
    fcBtn._wired = true;
    fcBtn.addEventListener('click', function () {
      try {
        if (typeof window !== 'undefined' && typeof window.globalOpenWidgetFullPanel === 'function') {
          window.globalOpenWidgetFullPanel('Forecast');
          return;
        }
        if (typeof window !== 'undefined' && window.globalRightInspector &&
            typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('ForecastFull');
        }
      } catch (_) { /* best-effort */ }
    });
  }
  var btn = card.querySelector('#td-env-refresh-btn');
  if (btn && !btn._wired) {
    btn._wired = true;
    // The refresh is only meaningful with LIVE weather: in demo mode
    // tdRefreshForecastForLocation bails (no API key / no live forecast),
    // so the button would be a dead affordance — hide it and let the
    // freshness bar read "Demo forecast" instead (audit: dead UI).
    btn.hidden = !tdWeatherLive();
    btn.addEventListener('click', function () {
      var state = tdGetState();
      if (state && state.origin && typeof tdRefreshForecastForLocation === 'function') {
        tdRefreshForecastForLocation(null, state);
      }
    });
  }
  var dateBtn = card.querySelector('#td-env-date-label');
  if (dateBtn && !dateBtn._wired) {
    dateBtn._wired = true;
    dateBtn.addEventListener('click', function () {
      // Tap the header date chip to reveal/point at the day selector strip
      // (user request: "tap on ic ic-muted and select the day").
      var strip = (card.querySelector) ? card.querySelector('#td-env-day-strip') : null;
      if (strip && !strip.hidden) {
        if (typeof strip.scrollIntoView === 'function') {
          try { strip.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
        }
        strip.classList.remove('td-env-day-strip-glow');
        void strip.offsetWidth; // restart the animation
        strip.classList.add('td-env-day-strip-glow');
        setTimeout(function () { strip.classList.remove('td-env-day-strip-glow'); }, 1300);
      }
    });
  }
  // Demo-data badge → canonical API-key config flow (user request: same
  // behavior as the widgets). Click OR Enter/Space opens the key config;
  // stopPropagation keeps the click from collapsing the card (the badge
  // lives inside the toggle header). The badge content is re-rendered by
  // tdEnvRenderDemoBadge on every refresh, so the slot is re-wired each
  // pass (no _wired latch on the dynamic inner badge).
  var demoSlot = card.querySelector('#td-env-demo-badge');
  if (demoSlot && !demoSlot._wired) {
    demoSlot._wired = true;
    demoSlot.addEventListener('click', function (e) {
      var badge = e && e.target && e.target.closest ? e.target.closest('.plugin-demo-badge') : null;
      if (!badge) return;
      if (e.stopPropagation) e.stopPropagation();
      if (e.preventDefault) e.preventDefault();
      tdOpenWeatherApiKeyConfig();
    });
    demoSlot.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var badge = e && e.target && e.target.closest ? e.target.closest('.plugin-demo-badge') : null;
      if (!badge) return;
      if (e.stopPropagation) e.stopPropagation();
      if (e.preventDefault) e.preventDefault();
      tdOpenWeatherApiKeyConfig();
    });
  }
}

/** Canonical OpenWeather API-key config opener for the demo badge — the
 *  same seam chain the widgets use (globalOpenWeatherApiKeyConfig first,
 *  then DemoDataDialog.openApiKeyConfig, then the Preferences modal). */
function tdOpenWeatherApiKeyConfig() {
  if (typeof window === 'undefined') return;
  try {
    if (typeof window.globalOpenWeatherApiKeyConfig === 'function') {
      window.globalOpenWeatherApiKeyConfig();
      return;
    }
    if (window.DemoDataDialog && typeof window.DemoDataDialog.openApiKeyConfig === 'function') {
      window.DemoDataDialog.openApiKeyConfig('openweather');
      return;
    }
    if (typeof window.globalOpenPreferencesModal === 'function') {
      window.globalOpenPreferencesModal('apikeys');
    }
  } catch (_) { /* best-effort — badge stays informational */ }
}


function tdRefreshEnvironmentPreview(canvasEl, state, cardEl) {
  // Explicit card wins (reusable component seam — the Briefing panel mounts
  // its own clone via window.ConditionsPreview and passes it here so the
  // render pipeline never touches the designer's #td-canvas-env instance).
  var card = cardEl || null;
  if (!card && canvasEl && canvasEl.querySelector) {
    // Allow null canvasEl (called from forecast fetch path which
    // doesn't have a canvasEl reference). In that case, resolve
    // the card from the document root.
    card = canvasEl.querySelector('#td-canvas-env');
  }
  if (!card && typeof document !== 'undefined' && document.querySelector) {
    card = document.querySelector('#td-canvas-env');
  }
  if (!card || typeof card.querySelector !== 'function') return;
  // Use fresh state when none was passed (async callback may have stale ref).
  if (!state && typeof tdGetState === 'function') state = tdGetState();

  var fmt = function (mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };

  // Preview day: the day-strip selection when set (multi-day browsing),
  // else the trip's actual start. Every condition below (sun times, date
  // label, best depart/arrive, freshness) reads the preview day so the
  // card previews THAT day without mutating the trip start date.
  var prevDate = tdEnvPreviewDate(state) || state.startDate || '';
  var hasStart = !!state.startDate;

  // Empty-state guidance strip — visible while NO start date is set (every
  // row reads "—"), or while live weather is configured but no forecast
  // exists for the selected location yet (the user asked to be told + given
  // a Refresh path: "if the user uses a different location or start date
  // that we don't have the forecast data for, we need to tell the user and
  // add a refresh button so he can fetch it"). Demo mode skips the
  // no-forecast variant — the demo notice owns that messaging.
  var envEmpty = card.querySelector('#td-env-empty');
  var wxForEmpty = (typeof window !== 'undefined') ? window.__tdLastWeatherData : null;
  // The demo payload the card would render (same seam as the grid below):
  // in demo mode __tdLastWeatherData is null but demo data still renders,
  // so the empty strip must not fire just because there's no real payload.
  var wxDemoForEmpty = null;
  var hasRealForEmpty = !!(wxForEmpty && typeof wxForEmpty.temp === 'number' && !wxForEmpty.isDemo && !wxForEmpty.demo);
  var weatherLiveForEmpty = tdWeatherLive() || (hasRealForEmpty && tdEnvHasForecastFor(state, wxForEmpty));
  if (!hasRealForEmpty && !weatherLiveForEmpty) {
    wxDemoForEmpty = (wxForEmpty && typeof wxForEmpty.temp === 'number') ? wxForEmpty : tdResolveDemoWeather();
  }
  var emptyTitleEl = card.querySelector('[data-bind="env-empty-title"]');
  var emptyDescEl = card.querySelector('[data-bind="env-empty-desc"]');
  if (envEmpty) {
    if (!hasStart) {
      envEmpty.hidden = false;
      if (emptyTitleEl) emptyTitleEl.textContent = tdI18nText('designer.env.empty.title', 'Waiting for a start date');
      if (emptyDescEl) emptyDescEl.textContent = tdI18nText('designer.env.empty.desc',
        'Set your start date to preview sunrise, sunset & daylight — temps & wind follow once your location\u2019s weather loads.');
    } else if ((tdWeatherLive()
          || (wxDemoForEmpty && typeof wxDemoForEmpty.temp === 'number'))
        && !tdEnvPayloadCoversSelected(state, wxForEmpty)
        && !tdEnvPayloadCoversSelected(state, wxDemoForEmpty)) {
      // No forecast for the selected location — real payload for another
      // place, or no demo payload covering it either (mockup v2 loc-row:
      // switching the dropdown shows the empty state until Refresh). Shown
      // in live AND demo mode — the demo notice is gone, so this strip owns
      // the 'pick a location and hit Refresh' messaging. When neither a
      // live key nor a demo seam exists, the seasonal sample renders below
      // instead, so the strip stays hidden (pre-existing behavior).
      envEmpty.hidden = false;
      var noFcLoc = tdEnvSelectedLocLabel(state) || state.origin || '';
      if (emptyTitleEl) emptyTitleEl.textContent = tdI18nText('designer.env.empty.noForecast.title', 'No forecast for this location yet');
      if (emptyDescEl) {
        emptyDescEl.textContent = tdI18nText('designer.env.empty.noForecast.desc',
          'Pick a location and hit Refresh to fetch conditions for {loc}.')
          .replace('{loc}', noFcLoc);
      }
    } else {
      envEmpty.hidden = true;
    }
  }

  // Date label (e.g. "Jul 24" or "—") — shows the PREVIEW day so the
  // header chip stays in step with the day-strip selection.
  var dateLabel = card.querySelector('[data-bind="env-date-label"]');
  if (dateLabel) {
    if (prevDate) {
      try {
        var d = new Date(prevDate);
        if (!isNaN(d.getTime())) {
          var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
          dateLabel.textContent = months[d.getMonth()] + ' ' + d.getDate();
        } else { dateLabel.textContent = '\u2014'; }
      } catch (_) { dateLabel.textContent = '\u2014'; }
    } else { dateLabel.textContent = '\u2014'; }
  }

  // Sun times — computed from the preview day.
  var sun = null;
  if (prevDate) {
    try {
      var sd = new Date(prevDate);
      if (!isNaN(sd.getTime())) sun = tdComputeSunTimes(sd);
    } catch (_) {}
  }

  var setText = function (bind, val) {
    var el = card.querySelector('[data-bind="' + bind + '"]');
    if (el) el.textContent = val;
  };

  var daylightSubEl = card.querySelector('[data-bind="env-daylight-sub"]');
  var sunCard = card.querySelector('#td-env-sun-card');
  var sunMarker = card.querySelector('#td-env-sun-marker');
  var daylightIcon = card.querySelector('[data-bind="env-daylight-icon"]');
  var setNightStart = function (night) {
    if (sunCard) sunCard.classList.toggle('td-env-night', !!night);
    if (daylightIcon) daylightIcon.textContent = night ? '🌙' : '☀️';
    // The arc marker follows the mode too: a lunar marker on the night
    // card (purple glow is already applied by the .td-env-night rule).
    if (sunMarker) sunMarker.textContent = night ? '🌙' : '☀️';
  };
  // Position the sun/moon marker along the arc: the trip start (or preview
  // day) mapped onto the sunrise→sunset window, clamped to the edges.
  var setSunMarker = function () {
    if (!sunMarker) return;
    var pct = 50;
    if (sun) {
      var d = new Date(prevDate);
      if (!isNaN(d.getTime())) {
        var startMin = d.getHours() * 60 + d.getMinutes();
        var span = Math.max(1, sun.sunset - sun.sunrise);
        pct = Math.min(100, Math.max(0, Math.round(((startMin - sun.sunrise) / span) * 100)));
      }
    }
    sunMarker.style.setProperty('--sp', pct + '%');
    sunMarker.style.left = pct + '%';
  };
  if (sun) {
    setText('env-sunrise', fmt(sun.sunrise));
    setText('env-sunset', fmt(sun.sunset));
    // Moon card (user request): when the start is at/after sunset (0
    // daylight remaining), the sun-path card flips to its night variant
    // and shows how much DARKNESS is left until the next sunrise — a dark
    // start is actionable info, not a dead "0h 0m" reading.
    var nightStart = tdRemainingDaylightMinutes(sun, prevDate) === 0;
    setText('env-daylight', nightStart
      ? tdFormatDarknessRemaining(sun, prevDate)
      : tdFormatRemainingDaylight(sun, prevDate));
    setSunMarker();
    // Night start (at or after sunset — 0 daylight remaining): amber-
    // highlight the row + swap to a moon icon so the dark start stands out.
    setNightStart(nightStart);
    // Label follows the mode: "Daylight left" by day, "Darkness left" on
    // the moon card (same element — runtime i18n swap via the dict).
    var daylightLabelEl = card.querySelector('[data-bind="env-daylight-label"]');
    if (daylightLabelEl) {
      daylightLabelEl.textContent = tdResolveBadgeText(
        nightStart ? 'designer.env.darkness' : 'designer.env.daylight',
        nightStart ? 'Darkness left' : 'Daylight left');
    }
    // Multi-day trips: under the remaining value, show the full daylight
    // per day as context (e.g. "≈ 14h 52m/day") so a night start doesn't
    // read as "the whole trip is dark".
    if (daylightSubEl) {
      var dayMin = sun.sunset - sun.sunrise;
      var days = typeof state.durationDays === 'number' ? state.durationDays : 0;
      if (days >= 1) {
        daylightSubEl.textContent = '\u2248 ' + Math.floor(dayMin / 60) + 'h ' + (dayMin % 60) + 'm'
          + tdResolveBadgeText('designer.env.perDay', '/day');
        daylightSubEl.hidden = false;
      } else {
        daylightSubEl.hidden = true;
      }
    }
  } else {
    setText('env-sunrise', '\u2014');
    setText('env-sunset', '\u2014');
    setText('env-daylight', '\u2014');
    if (daylightSubEl) daylightSubEl.hidden = true;
    setNightStart(false);
    setSunMarker();
  }

  // Weather availability + demo strategy (docs/widget-readiness-demo-strategy.md):
  // the weather plugin and the OpenWeather key must both be present for live
  // weather. Caller-supplied data (RPC result / cache / home prefill) is
  // authoritative and always renders live. Without live weather, the card
  // renders the UNIFIED demo scenario (same source as every other weather
  // surface — never a dead "—" shell and never fake "live" values), badged
  // Demo with the setup notice. The old deterministic seasonal sample is
  // the last-resort fallback when even the demo seam is unavailable.
  var wx = (typeof window !== 'undefined') ? window.__tdLastWeatherData : null;
  // User request: mock/demo data must never count as "live" — the card
  // shows the Demo badge + setup notice instead (the demo fallback is a
  // single source of truth, but it is NOT live weather).
  var hasReal = !!(wx && typeof wx.temp === 'number' && !wx.isDemo && !wx.demo);
  // Real data only counts when it belongs to the SELECTED forecast
  // location: a cached home forecast must never masquerade as a
  // destination forecast (the freshness banner + empty strip say
  // "No forecast yet" and point at Refresh instead).
  var hasForLoc = tdEnvHasForecastFor(state, wx);
  var weatherLive = tdWeatherLive() || (hasReal && hasForLoc);
  // Demo fallback: prefer a demo payload already cached from the home
  // pre-fill — but ONLY when it covers the SELECTED forecast location (a
  // cached home-base demo must never masquerade as a destination forecast
  // now that the loc-row dropdown works in demo mode). Otherwise resolve
  // the scenario through the weather service for the selected location.
  var wxDemo = null;
  if (!hasReal && !weatherLive) {
    wxDemo = (wx && typeof wx.temp === 'number' && tdEnvPayloadCoversSelected(state, wx))
      ? wx : tdResolveDemoWeather();
  }
  // Deterministic day-of-year seed for the demo rain + seasonal fallback.
  var demoDoy = 0;
  if (prevDate) {
    var _sd2 = new Date(prevDate);
    if (!isNaN(_sd2.getTime())) {
      var _d0 = new Date(_sd2.getFullYear(), 0, 0);
      demoDoy = Math.floor((_sd2 - _d0) / 86400000);
    }
  }
  // Unify the payload sources into one shape, then render EVERY field the
  // weather service provides (user request): condition + icon, current
  // temp + feels-like, min/max range, wind + direction, humidity, rain,
  // UV, clouds — color-graded by value. Missing fields render an honest
  // dash; demo/seasonal payloads fill everything deterministically.
  var unify = function (src) {
    var cur = (src && src.current && typeof src.current === 'object') ? src.current : src;
    var main = (cur && cur.main && typeof cur.main === 'object') ? cur.main : cur;
    var num = function (v) { return (typeof v === 'number' && isFinite(v)) ? v : null; };
    // feels-like arrives as a string ('34°C') from the RPC / as a number from
    // the mock slot — parse both into a numeric °C.
    var feelNum = function (v) {
      if (v == null) return null;
      if (typeof v === 'number' && isFinite(v)) return v;
      var m = String(v).match(/[-+]?\d+(\.\d+)?/);
      return m ? parseFloat(m[0]) : null;
    };
    var temp = num(cur.temp != null ? cur.temp : main.temp);
    return {
      temp: temp,
      feel: feelNum(cur.feel != null ? cur.feel : main.feels_like),
      wind: num(cur.wind != null ? cur.wind : (cur.wind && cur.wind.speed)),
      windDeg: num(cur.windDeg != null ? cur.windDeg : (cur.wind && cur.wind.deg)),
      humidity: num(cur.humidity != null ? cur.humidity : main.humidity),
      rain: num(cur.rain != null ? cur.rain : (main.pop != null ? main.pop * 100 : null)),
      uvi: num(cur.uvi != null ? cur.uvi : (main.uvi != null ? main.uvi : null)),
      clouds: num(cur.clouds != null ? cur.clouds : (cur.clouds && cur.clouds.all)),
      condition: String(cur.condition || (cur.weather && cur.weather[0] && cur.weather[0].main) || ''),
      icon: String(cur.thermalIcon || (cur.weather && cur.weather[0] && cur.weather[0].icon) || ''),
    };
  };
  var wxAll = null;
  if (hasReal && hasForLoc) wxAll = unify(wx);
  else if (weatherLive) {
    // Live mode but no forecast for the selected location yet — honest
    // dashes while the "No forecast yet" banner + Refresh guide the user
    // (never substitute the home/demo payload for the selected location).
    wxAll = null;
  } else if (wxDemo) wxAll = unify(wxDemo);
  else if (sun && prevDate) {
    // Deterministic seasonal sample (presentation only — never persisted,
    // never sent to the server). sun being non-null guarantees the same
    // preview date already parsed above, so no error handling is needed here.
    var sd2 = new Date(prevDate);
    var d0 = new Date(sd2.getFullYear(), 0, 0);
    var doy = Math.floor((sd2 - d0) / 86400000);
    var season = Math.sin((doy - 80) / 365 * 2 * Math.PI); // -1 winter … 1 summer
    var demoAvg = Math.round(8 + season * 10);
    wxAll = { temp: demoAvg, feel: null, wind: 6 + (doy % 14), windDeg: null,
      humidity: 50 + (doy % 30), rain: doy % 19, uvi: Math.max(0, 4 + season * 5),
      clouds: 20 + (doy % 60), condition: demoAvg >= 20 ? 'Clear' : 'Clouds', icon: '' };
  }
  var setGrad = function (bind, grad, color) {
    var el = card.querySelector('[data-bind="' + bind + '"]');
    if (el) {
      el.setAttribute('data-grad', grad || '');
      if (color) el.style.setProperty('--gx', color);
    }
  };
  var tempColor = function (t) {
    if (t <= 0) return '#7dd3fc';
    if (t <= 10) return '#67e8f9';
    if (t <= 20) return '#6ee7b7';
    if (t <= 28) return '#fcd34d';
    return '#f87171';
  };
  var windColor = function (w) {
    if (w < 12) return '#6ee7b7';
    if (w < 25) return '#fcd34d';
    if (w < 40) return '#fb923c';
    return '#f87171';
  };
  var rainColor = function (r) {
    if (r <= 0) return '#93c5fd';
    if (r < 5) return '#60a5fa';
    if (r < 15) return '#38bdf8';
    return '#2563eb';
  };
  var uviColor = function (u) {
    if (u < 3) return '#6ee7b7';
    if (u < 6) return '#fcd34d';
    if (u < 8) return '#fb923c';
    return '#f87171';
  };
  var na = tdI18nText('designer.env.rain.na', 'n/a');
  if (wxAll && wxAll.temp !== null) {
    var hi2 = Math.round(wxAll.temp + 5);
    var lo2 = Math.round(wxAll.temp - 8);
    var condTxt = wxAll.condition;
    if (condTxt) {
      setText('env-cond', condTxt);
      setText('env-cond-ico', wxAll.icon || (condTxt === 'Rain' ? '🌧️'
        : (condTxt === 'Snow' ? '🌨️' : (condTxt === 'Thunderstorm' ? '⛈️'
        : (condTxt === 'Clouds' ? '☁️' : '☀️')))));
    }
    setText('env-temp-now', Math.round(wxAll.temp) + '°C');
    setText('env-temp', lo2 + '°–' + hi2 + '°C');
    setText('env-feel', wxAll.feel !== null
      ? tdI18nText('designer.env.feel', 'feels like') + ' ' + Math.round(wxAll.feel) + '°C'
      : '');
    setText('env-wind', wxAll.wind !== null
      ? Math.round(wxAll.wind) + ' km/h' + (wxAll.windDeg !== null ? ' · ' + wxAll.windDeg + '°' : '')
      : '\u2014');
    setText('env-humidity', wxAll.humidity !== null ? Math.round(wxAll.humidity) + '%' : '\u2014');
    setText('env-rain', wxAll.rain !== null
      ? Math.round(wxAll.rain) + ' mm'
      : na);
    setText('env-uvi', wxAll.uvi !== null ? Math.round(wxAll.uvi) : '\u2014');
    setText('env-clouds', wxAll.clouds !== null ? Math.round(wxAll.clouds) + '%' : '\u2014');
    setGrad('env-temp', 'temp', tempColor(wxAll.temp));
    setGrad('env-wind', 'wind', wxAll.wind !== null ? windColor(wxAll.wind) : null);
    setGrad('env-rain', 'rain', wxAll.rain !== null ? rainColor(wxAll.rain) : null);
    setGrad('env-uvi', 'uvi', wxAll.uvi !== null ? uviColor(wxAll.uvi) : null);
    setGrad('env-humidity', 'hum', wxAll.humidity !== null ? (wxAll.humidity > 80 ? '#38bdf8' : '#7dd3fc') : null);
    setGrad('env-clouds', 'cld', wxAll.clouds !== null ? (wxAll.clouds > 60 ? '#cbd5e1' : '#94a3b8') : null);
  } else {
    // No data — honest dashes everywhere.
    setText('env-temp-now', '\u2014');
    setText('env-temp', '\u2014');
    setText('env-wind', '\u2014');
    setText('env-rain', '\u2014');
    setText('env-feel', '');
    setText('env-humidity', '\u2014');
    setText('env-uvi', '\u2014');
    setText('env-clouds', '\u2014');
    setText('env-cond', '');
    setText('env-cond-ico', '🌡️');
    setGrad('env-temp', '', null); setGrad('env-wind', '', null);
    setGrad('env-rain', '', null); setGrad('env-uvi', '', null);
    setGrad('env-humidity', '', null); setGrad('env-clouds', '', null);
  }
  // Weather grid visibility: show when we have real weather data for the
  // selected location or demo data.
  var weatherGrid = card.querySelector('#td-env-weather-grid');
  var showWeather = (hasReal && hasForLoc) || wxDemo || (sun && prevDate);
  if (weatherGrid) weatherGrid.hidden = !showWeather;

  // Demo vs live chrome: tint the card so demo data reads as a preview
  // (the badge/notice were removed per user request; the tiles carry their
  // own color grading).
  card.classList.toggle('td-env-demo', !weatherLive);
  // Fade-in data rows when real weather for the selected location arrives.
  card.classList.toggle('td-env-loaded', hasReal && hasForLoc);

  // v2: day strip, best times, freshness, demo badge, location selector,
  // risks, refresh.
  tdEnvRenderDayStrip(card, state);
  tdEnvRenderBestTimes(card, state, sun, canvasEl);
  tdEnvRenderFreshness(card, state, wx);
  tdEnvRenderDemoBadge(card);
  tdEnvRenderLocationSelector(card, state);
  tdEnvRenderRisks(card, state);
  tdWireEnvRefresh(card);
}

/** Read form state and update all 4 inspector cards via data-bind selectors. */
function tdRefreshInspector(canvasEl) {
  if (!canvasEl) return;
  // The inspector DOM lives in #shell-inspector, not the canvas.
  var inspRoot = (typeof document !== 'undefined') ? document.getElementById('shell-inspector') : null;
  if (!inspRoot) return;
  var state = tdGetState();

  // ── Trip Summary ──────────────────────────────────────────────────
  var filled = {
    origin: !!state.origin,
    destination: !!state.destination,
    activity: !!state.activity,
    crew: !!state.crew,
    startDate: !!state.startDate && !tdWhenStartIsPast(state),
    durationDays: (typeof state.durationDays === 'number' && state.durationDays >= DURATION_MIN),
    forecastSource: !!state.forecastSource,
  };

  // Trip Summary — refresh every row on the inspector-side root (using
  // the 'insp-sum-' prefix that SUMMARY_TEMPLATE uses for its data-bind
  // selectors). The canvas-side mirror is updated separately via
  // tdRefreshInspector — called from the same debounced
  // path AND on mount, so it works in test sandboxes where the
  // inspector slot isn't mounted.
  if (inspRoot) {
    tdRefreshTripSummary(inspRoot, state);
  }

  // NOTE: canvas-side mirror is NOT called here because this function
  // bails out early when inspRoot is null (sandbox/early-boot case).
  // The mirror is fired from tdScheduleInspectorRefresh + globalMount*
  // directly via tdRefreshCanvasSummary so it runs even when the
  // inspector slot is absent.

  // ── Map Preview ───────────────────────────────────────────────────
  var mapPill = inspRoot.querySelector('[data-bind="insp-map-pill"]');
  var mapPin = inspRoot.querySelector('.map-pin');
  var mapCoords = inspRoot.querySelector('[data-bind="insp-map-coords"]');
  var mapZoom = inspRoot.querySelector('[data-bind="insp-map-zoom"]');
  if (state.origin) {
    if (mapPill) mapPill.textContent = '📍 ' + state.origin.substring(0, 18);
    if (mapPin) mapPin.style.display = 'flex';
    if (mapCoords) mapCoords.textContent = state.origin;
    if (mapZoom) mapZoom.textContent = 'Start point pinned';
  } else {
    if (mapPill) mapPill.textContent = '⏳ No origin';
    if (mapPin) mapPin.style.display = 'none';
    if (mapCoords) mapCoords.textContent = '—';
    if (mapZoom) mapZoom.textContent = 'Set an origin to pin the map';
  }
  // T.8/T.9: init real Leaflet map when origin has coordinates.
  tdTryInitLeafletMap(inspRoot, state);

  // ── Forecast Glance ───────────────────────────────────────────────
  var fcSource = inspRoot.querySelector('[data-bind="insp-fc-source"]');
  if (state.forecastSource === 'live') {
    if (fcSource) fcSource.textContent = 'Live · OpenWeather';
    // P5.5: show pseudo-random instantly (no flicker), then replace with
    // real weather from the server RPC when the Promise resolves.
    tdInspSetFakeForecast(inspRoot, state);
    tdFetchRealForecast(inspRoot, state);
  } else if (state.forecastSource === 'mock') {
    if (fcSource) fcSource.textContent = 'Mock · Simulator';
    tdInspSetFakeForecast(inspRoot, state);
  } else {
    if (fcSource) fcSource.textContent = 'No source selected';
    tdInspClearForecast(inspRoot);
  }
  // Forecast hint — use i18n if available, else fallback English.
  var fcHint = inspRoot.querySelector('[data-bind="insp-fc-hint"]');
  if (fcHint) {
    var days = (typeof state.durationDays === 'number') ? state.durationDays : 0;
    var hintKey = state.forecastSource ? 'designer.insp.forecast.hint' : 'designer.insp.forecast.hintNoSource';
    fcHint.textContent = tdResolveBadgeText(hintKey, state.forecastSource
      ? 'Context preview: based on your ' + days + '-day trip. Full forecast at CREATE TRIP.'
      : 'Select a forecast source to see estimated conditions.');
  }

  // ── Est. Carry Weight ─────────────────────────────────────────────
  tdInspRefreshWeight(inspRoot, state);
}
/**
 * Refresh every trip-summary row in the inspector-side SUMMARY_TEMPLATE.
 * The per-field formatter is shared so both roots render identical text.
 *
 * Each row uses `data-field` for completion accounting and
 * `[data-bind="insp-sum-<field>"]` for the value text. Flips the parent
 * `.td-insp-summary-row` class between `.complete` and `.incomplete` so the
 * green/dashed-border styling matches the live state.
  *
  * @param {Element} rootEl   - #shell-inspector wrapper
  * @param {object}  state    - current __tripDesignerState snapshot
  */
function tdRefreshTripSummary(rootEl, state) {
  if (!rootEl || !state) return;
  var filled = {
    origin: !!state.origin,
    destination: !!state.destination,
    activity: !!state.activity,
    crew: !!state.crew,
    startDate: !!state.startDate && !tdWhenStartIsPast(state),
    durationDays: (typeof state.durationDays === 'number' && state.durationDays >= DURATION_MIN),
    forecastSource: !!state.forecastSource,
  };
  function fmtTripName() {
    return state.tripName || '';
  }

  function fmtActivity() {
    if (!state.activity) return '';
    // Custom activity uses the user-typed name as the label (NOT
    // 'Custom' title-cased). Falls back to a generic label if blank.
    var label;
    if (state.activity === 'custom') {
      var cn = (state.customActivityName || '').trim();
      label = cn || 'Custom activity';
    } else {
      // Title-case the activity so 'hike' reads as 'Hike' (the underlying
      // state value matches what MissionPlanner accepts — case doesn't
      // matter there, so this is purely a presentation detail).
      label = state.activity.charAt(0).toUpperCase() + state.activity.slice(1);
    }
    return state.intensity
      ? label + ' · ' + state.intensity.charAt(0).toUpperCase() + state.intensity.slice(1)
      : label;
  }
  function fmtDuration() {
    if (!filled.durationDays) return '';
    var days = state.durationDays;
    return tdFormatDuration(days) + ' · ' + tdDurationLabel(days);
  }
  function fmtForecast() {
    if (!state.forecastSource) return '';
    return state.forecastSource === 'live'
      ? tdResolveBadgeText('designer.insp.forecast.sourceLive', 'Live · OpenWeather')
      : tdResolveBadgeText('designer.insp.forecast.sourceMock', 'Mock · Simulator');
  }
  function fmtStart() {
    return state.startDate ? tdFormatDate(state.startDate) : '';
  }
  // Field list — order matches the SUMMARY_TEMPLATE rows so the row order
  // on both surfaces is identical. Filter out fields whose plugin is
  // disabled so hidden sections don't count as incomplete.
  var hiddenFields = [];
  if (!tdIsPluginEnabled('activities')) hiddenFields.push('activity');
  if (!tdIsPluginEnabled('adventureTeam')) hiddenFields.push('crew');
  function fmtDistance() {
    // Prefer the user-set distance from the Details section over Haversine.
    if (typeof state.distance === 'number' && state.distance > 0) {
      return state.distance + ' km';
    }
    var originLat = state.originLat;
    var originLon = state.originLon;
    var destLat = state.destinationLat;
    var destLon = state.destinationLon;
    if (typeof originLat !== 'number' || typeof originLon !== 'number'
        || typeof destLat !== 'number' || typeof destLon !== 'number') {
      // Try originObj / destinationObj first (set when place names are resolved).
      if (typeof originLat !== 'number') {
        var originObj = state.originObj;
        if (originObj && typeof originObj.lat === 'number' && typeof originObj.lon === 'number') {
          originLat = originObj.lat;
          originLon = originObj.lon;
        }
      }
      if (typeof destLat !== 'number') {
        var destObj = state.destinationObj;
        if (destObj && typeof destObj.lat === 'number' && typeof destObj.lon === 'number') {
          destLat = destObj.lat;
          destLon = destObj.lon;
        }
      }
      // Fallback: parse from raw coordinate strings.
      if (typeof originLat !== 'number' && state.origin && typeof state.origin === 'string') {
        var om = state.origin.match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
        if (om) { originLat = parseFloat(om[1]); originLon = parseFloat(om[2]); }
      }
      if (typeof destLat !== 'number' && state.destination && typeof state.destination === 'string') {
        var dm = state.destination.match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
        if (dm) { destLat = parseFloat(dm[1]); destLon = parseFloat(dm[2]); }
      }
    }
    if (typeof originLat !== 'number' || typeof originLon !== 'number'
        || typeof destLat !== 'number' || typeof destLon !== 'number') {
      return '';
    }
    var distKm = tdComputeHaversineDistance(originLat, originLon, destLat, destLon);
    // Route: include extra destinations for cumulative distance.
    var extraStops = state.destinations;
    if (extraStops && extraStops.length > 0) {
      var prevLat = destLat;
      var prevLon = destLon;
      for (var di = 0; di < extraStops.length; di++) {
        var stopMatch = extraStops[di] && typeof extraStops[di] === 'string'
          ? extraStops[di].match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/) : null;
        if (stopMatch) {
          var sLat = parseFloat(stopMatch[1]);
          var sLon = parseFloat(stopMatch[2]);
          distKm += tdComputeHaversineDistance(prevLat, prevLon, sLat, sLon);
          prevLat = sLat;
          prevLon = sLon;
        }
      }
    }
    if (distKm < 1) return (distKm * 1000).toFixed(0) + ' m';
    return distKm.toFixed(1) + ' km';
  }
  var fields = [
    // Canonical origin label (user request): raw coords never appear —
    // the user's own home start point reads "My Location".
    { key: 'origin',      val: tdOriginLabel(state), optional: false },
    { key: 'destination', val: state.destination || '',            optional: true  },
    { key: 'tripName',    val: state.tripName || '',               optional: true  },
    { key: 'distance',    val: fmtDistance(),                      optional: true  },
    { key: 'activity',    val: fmtActivity(),                      optional: false },
    { key: 'crew',        val: state.crew
                             ? (state.crew.charAt(0).toUpperCase() + state.crew.slice(1))
                             : '',                                  optional: false },
    { key: 'start',       val: fmtStart(),                         optional: false, past: tdWhenStartIsPast(state) },
    { key: 'duration',    val: fmtDuration(),                      optional: false },
    { key: 'forecast',    val: fmtForecast(),                      optional: false },
  ];
  var prefix = 'insp-sum-';
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    if (hiddenFields.indexOf(field.key) !== -1) {
      var hiddenEl = rootEl.querySelector('[data-bind="' + prefix + field.key + '"]');
      if (hiddenEl && hiddenEl.parentNode) hiddenEl.parentNode.style.display = 'none';
      continue;
    }
    var el = rootEl.querySelector('[data-bind="' + prefix + field.key + '"]');
    if (!el) continue; // root might not host this surface — silently skip
    if (el.parentNode) el.parentNode.style.display = '';
    var parent = (el.parentNode && el.parentNode.classList) ? el.parentNode : null;
    if (parent) {
      parent.classList.remove('complete', 'incomplete', 'past-start');
      var isComplete = !!field.val;
      parent.classList.add(isComplete ? 'complete' : 'incomplete');
      // User request: a start date in the past turns the summary row red
      // with a distinct '⏰ In the past' status + fix button.
      if (field.past) {
        parent.classList.add('past-start');
      }
    }
    var text = field.val;
    // Start date in the past: show '⏰ In the past' + fix button
    if (field.key === 'start' && field.past && field.val) {
      el.innerHTML = '\u23F0 In the past <button type="button" class="td-when-fix-btn" id="td-when-fix-past" title="Set start to now">Fix</button>';
      continue;
    }
    if (field.optional && !text) text = tdResolveBadgeText('designer.insp.summary.optional', 'Optional');
    else if (!text)             text = tdResolveBadgeText('designer.insp.summary.pending',  'Pending');
    // Crew row — show a mini avatar preview of the people coming on the
    // trip instead of raw member ids like "__self__" or "alex,sam".
    // 'solo' is a trip mode (not a member id) so it keeps the text label.
    if (field.key === 'crew' && field.val && String(field.val).trim().toLowerCase() !== 'solo') {
      var crewStack = tdCrewAvatarStackHtml(state);
      if (crewStack) {
        el.innerHTML = crewStack;
        continue;
      }
    }
    el.textContent = text;
  }
  // Wire the 'Fix' button on the start-in-past summary row. Single
  // canonical path: tdFixPastStart updates the state store, persists the
  // draft and refreshes every surface (the old inline body only mutated
  // the in-memory proxy + toasted — the trip was never really fixed).
  try {
    var fixBtn = rootEl.querySelector('#td-when-fix-past');
    if (fixBtn && !fixBtn.__wired) {
      fixBtn.__wired = true;
      fixBtn.addEventListener('click', function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
          window.tdFixPastStart(rootEl);
        }
      });
    }
  } catch (_) {}
  // Counter pill at the top of the summary card.
  var done = tdRequiredComplete(state);
  var totalReq = tdGetActiveRequiredFields().length;
  var allFilled = done >= totalReq;
  var counterEl = rootEl.querySelector('[data-bind="insp-summary-counter"]');
  if (counterEl) {
    counterEl.textContent = allFilled ? (done + '/' + totalReq + " REQ'D · 1 OPTIONAL") : (done + '/' + totalReq + ' required');
  }
  // A2 of the preset-first flow: the whole summary card gets the green
  // border + ✓ check treatment once every required field is set. Also
  // toggled synchronously from tdRefreshCompletion for the canvas-side
  // card; this covers whichever root is refreshed (canvas or inspector).
  var summaryCard = rootEl.querySelector('.td-summary-card');
  if (summaryCard && summaryCard.classList) summaryCard.classList.toggle('td-summary-complete', allFilled);
}

/** Set text on a data-bind element inside the inspector root. */
function tdInspSetText(inspRoot, bindKey, text) {
  if (!inspRoot || typeof inspRoot.querySelector !== 'function') return;
  var el = inspRoot.querySelector('[data-bind="' + bindKey + '"]');
  if (el) el.textContent = text;
}

/**
 * Async fetch real weather for the Trip Designer inspector Forecast Glance.
 * Calls window.API.rpc('getCurrentWeather', origin, 'live', false) — same
 * contract as FloatingWeatherWidget. On success, writes real data into the
 * forecast cells. On failure (no API key, network error, server unavailable),
 * leaves the already-rendered pseudo-random values in place as a silent
 * fallback — the user already sees something, no error flash.
 *
 * State mutation: sets window.__tdForecastFetched = true on completion
 *
 * Canvas-flow wrapper (tdRefreshForecastForLocation) + Recommended-departure
 * refresh (tdRefreshRecommendedWithWeather) below.
 * so tests can await the flag instead of racing the Promise.
 */

/** Canvas-flow weather refresh: called from the debounced inspector refresh
 *  on every form change, so a new/edited origin (or >5h-stale data) triggers
 *  the throttled getCurrentWeather RPC — the throttle inside
 *  tdFetchRealForecast skips unchanged + fresh locations. The Conditions
 *  Preview card + the 🛡️ Recommended departure re-derive on arrival. */
/**
 * Stability gate for location-driven weather refetches. While the user types
 * or edits the origin, every keystroke resolves to a new location key; this
 * re-arms a timer on each key change and only delegates to
 * tdRefreshForecastForLocation once the key has stayed stable for
 * FORECAST_LOCATION_STABILITY_MS — so partial names ("Ma" → "Mad" → "Madr")
 * never each fire an RPC. The delegate's own 5h/new-location throttle then
 * decides whether an actual fetch is needed.
 */
function tdScheduleForecastForLocation(canvasEl, state) {
  if (!state || !state.origin) return;
  if (state.forecastSource !== 'live') return;
  var locPayload = tdResolveForecastLocation(state);
  if (!locPayload) return;
  var key = (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload.lat + ',' + locPayload.lon).toLowerCase();
  if (key !== _tdForecastPendingKey) {
    _tdForecastPendingKey = key;
    if (_tdForecastStableTimer) clearTimeout(_tdForecastStableTimer);
    _tdForecastStableTimer = setTimeout(function () {
      _tdForecastStableTimer = null;
      _tdForecastPendingKey = null; // re-arm allowed on the next schedule
      var cur = (typeof tdGetState === 'function') ? tdGetState() : state;
      tdRefreshForecastForLocation(canvasEl, cur);
    }, FORECAST_LOCATION_STABILITY_MS);
  }
}

function tdRefreshForecastForLocation(canvasEl, state) {
  if (!state || !state.origin) return;
  if (state.forecastSource !== 'live') return;
  var inspRoot = (typeof document !== 'undefined' && document.getElementById)
    ? document.getElementById('shell-inspector') : null;
  tdFetchRealForecast(inspRoot, state);
}

/** Keep the 🛡️ Recommended departure in step with fresh weather: when the
 *  user is on the Recommended start, re-derive it from the new forecast
 *  (hot-day sunrise buffers, depart-ASAP, tomorrow) and let the store emit
 *  re-sync the When chips + summaries. No-op otherwise. */
function tdRefreshRecommendedWithWeather(state) {
  if (!state || state.startSource !== 'recommended') return;
  var iso = tdRecommendedStartInfo(state).iso;
  if (iso && iso !== state.startDate) {
    state.startDate = iso;
  }
}

function tdFetchRealForecast(inspRoot, state) {
  if (typeof window === 'undefined') return;
  if (!state.origin) return;

  // Resolve the exact location payload — when the trip start is the user's
  // home location (by name or by coords), send the known home coordinates
  // so the provider returns the correct weather instead of failing to
  // geocode a bare label like "My Location".
  var locPayload = tdResolveForecastLocation(state);
  if (!locPayload) return;

  // ── Throttle: only fetch if location changed OR data is stale (>5h) ──
  var locKey = (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload.lat + ',' + locPayload.lon).toLowerCase();
  var now = Date.now();
  var STALE_MS = 5 * 60 * 60 * 1000; // 5 hours in milliseconds
  if (locKey === window.__tdForecastOrigin && window.__tdForecastFetchTime && (now - window.__tdForecastFetchTime) < STALE_MS) {
    // Location unchanged and data is still fresh — skip the RPC.
    // Still update the source pill to show data was previously fetched.
    if (window.__tdLastWeatherData) {
      var fcSource = (inspRoot && inspRoot.querySelector) ? inspRoot.querySelector('[data-bind="insp-fc-source"]') : null;
      if (fcSource) fcSource.textContent = 'Live · Refreshed';
    }
    window.__tdForecastFetched = true;
    return;
  }

  // Reset the fetched flag so tests can poll it.
  window.__tdForecastFetched = false;
  // Clear stale weather data so env card resets to "—" while fetching
  // for the new location.
  window.__tdLastWeatherData = null;
  var envCard = (typeof document !== 'undefined') ? document.querySelector('#td-canvas-env') : null;
  if (envCard) { envCard.classList.remove('td-env-loaded'); tdRefreshEnvironmentPreview(null, state); }
  // Pre-fill home weather synchronously (AppCache / client cache) so the
  // Conditions Preview fills instantly when the trip starts at home. The RPC
  // below still fires on purpose: it refreshes __tdLastWeatherData, populates
  // the inspector forecast-glance cells (tdSetRealForecastCells), and sets
  // the throttle keys — skipping it would leave those surfaces stale.
  var prefill = tdPrefillHomeWeather(state);
  if (prefill) {
    window.__tdLastWeatherData = prefill;
    if (prefill && typeof prefill === 'object') prefill._fetchedAt = Date.now();
    // Book the throttle keys for the prefill too, so the freshness banner
    // knows the cached payload IS for the currently-selected location
    // (otherwise it would read "No forecast yet" right after a home hit).
    window.__tdForecastOrigin = locKey;
    window.__tdForecastFetchTime = Date.now();
    tdRefreshEnvironmentPreview(null, state);
    tdRefreshRecommendedWithWeather(state);
  }
  // Guard: API must be available (not all envs have the RPC bridge).
  if (typeof window.API !== 'object' || typeof window.API.rpc !== 'function') {
    window.__tdForecastFetched = true;
    return;
  }
  // Fire the RPC — same signature as FloatingWeatherWidget._fetch().
  window.cachedRpc('getCurrentWeather', locPayload, 'live', false, { ttl: 900 })
    .then(function (res) {
      if (res && typeof res === 'object' && !res.error) {
        tdSetRealForecastCells(inspRoot, res);
        // Update source pill to show it's real data.
        var fcSource = (inspRoot && inspRoot.querySelector) ? inspRoot.querySelector('[data-bind="insp-fc-source"]') : null;
        if (fcSource) fcSource.textContent = 'Live · Refreshed';
        // Store for use by the Environment Preview card.
        window.__tdLastWeatherData = res;
        if (res && typeof res === 'object') res._fetchedAt = Date.now();
        // Update throttling bookkeeping.
        window.__tdForecastOrigin = locKey;
        window.__tdForecastFetchTime = now;
        // Refresh the env card with real temperature.
        tdRefreshEnvironmentPreview(null, state);
        // Keep the 🛡️ Recommended departure in step with the fresh forecast.
        tdRefreshRecommendedWithWeather(state);
      }
      window.__tdForecastFetched = true;
    })
    .catch(function () {
      // Silent fallback: pseudo-random values already rendered.
      window.__tdForecastFetched = true;
    });
}

/** Write real RPC weather data into the forecast glance cells.
 *
 * NOTE: getCurrentWeather returns current temp only (no forecast high/low),
 * so high/low use ± heuristic offsets from current temp — same pattern
 * as ActiveTripView's atHydrateWeatherCard. Rain% is NOT returned by the
 * RPC; we set it to "n/a" to avoid showing pseudo-random data alongside
 * real values (the user sees "Live · Refreshed" so every cell must be honest).
 */
function tdSetRealForecastCells(inspRoot, data) {
  if (typeof data.temp === 'number') {
    tdInspSetText(inspRoot, 'insp-fc-high', Math.round(data.temp + 5) + '°C');
    tdInspSetText(inspRoot, 'insp-fc-low', Math.round(data.temp - 8) + '°C');
  }
  if (typeof data.wind === 'number') {
    tdInspSetText(inspRoot, 'insp-fc-wind', Math.round(data.wind) + ' km/h');
  }
  // Rain% not in the slim RPC payload — overwrite the pseudo-random value
  // so the user doesn't see fake data next to real cells.
  tdInspSetText(inspRoot, 'insp-fc-rain', 'n/a');
  if (data.sunrise && typeof data.sunrise === 'string') {
    tdInspSetText(inspRoot, 'insp-fc-sunrise', data.sunrise);
  }
  if (data.sunset && typeof data.sunset === 'string') {
    tdInspSetText(inspRoot, 'insp-fc-sunset', data.sunset);
  }
}

/** Populate forecast glance cells with placeholder/estimated values. */
function tdInspSetFakeForecast(inspRoot, state) {
  // Seed deterministic fake forecast from the start date + duration.
  var seed = (state.startDate || '2026-08') + '|' + (state.durationDays || 4);
  var h = tdPseudoHash(seed);
  tdInspSetText(inspRoot, 'insp-fc-high',  (12 + (h % 12)) + '°C');
  tdInspSetText(inspRoot, 'insp-fc-low',   (-6 + (h % 14)) + '°C');
  tdInspSetText(inspRoot, 'insp-fc-wind',  (5 + (h % 35)) + ' km/h');
  tdInspSetText(inspRoot, 'insp-fc-rain',  (h % 61) + '%');
  tdInspSetText(inspRoot, 'insp-fc-sunrise', tdPseudoTime(h, 0));
  tdInspSetText(inspRoot, 'insp-fc-sunset',  tdPseudoTime(h, 1));
}

function tdInspClearForecast(inspRoot) {
  var cells = ['high', 'low', 'wind', 'rain', 'sunrise', 'sunset'];
  for (var i = 0; i < cells.length; i++) {
    tdInspSetText(inspRoot, 'insp-fc-' + cells[i], '—');
  }
}

/** Tiny deterministic hash for pseudo-random forecast values. */
function tdPseudoHash(s) {
  var hash = 0;
  for (var i = 0; i < s.length; i++) { hash = ((hash << 5) - hash) + s.charCodeAt(i); hash |= 0; }
  return Math.abs(hash);
}

function tdPseudoTime(hash, sunIndex) {
  var base = sunIndex === 0 ? 360 : 1080; // minutes from midnight: 06:00 or 18:00
  var offset = (hash % 120) - 60;          // ±60 min
  var mins = base + offset;
  var hh = Math.floor(mins / 60) % 24;
  var mm = mins % 60;
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

/** Format an ISO datetime-local string to a readable date. */
function tdFormatDate(iso) {
  try {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months[d.getMonth()] + ' ' + d.getDate() + ', ' +
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  } catch (_) { return iso; }
}

/**
 * Friendlier date for the 🪄 Recommended chip (TODO: "start date and format
 * in a better format"): Today/Tomorrow when adjacent, else the weekday
 * ("Sat 18:29"), falling back to the full month format for far dates.
 */
function tdFormatDateSmart(iso) {
  try {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var now = new Date();
    var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var diffDays = Math.round((dStart - dayStart) / 86400000);
    var time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (diffDays === 0) return 'Today ' + time;
    if (diffDays === 1) return 'Tomorrow ' + time;
    if (diffDays > 1 && diffDays <= 6) {
      var wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
      return wd + ' ' + time;
    }
    return tdFormatDate(iso);
  } catch (_) { return tdFormatDate(iso); }
}

/**
 * Update the start-date hint under the datetime picker. Shows the
 * formatted date plus a sunrise/sunset estimate for that day.
 *
 * Sun times are computed locally (no API dependency) so the hint is
 * always populated. If window.EnvironmentUtils ever exposes a
 * getSunTimes(date) helper we'd prefer that; here we use a self-contained
 * approximation keyed to the day of year (earlier sunrise / later sunset
 * in summer). The estimate is clearly labeled as approximate.
 *
 * @param {Element} canvasEl
 * @param {string} iso - datetime-local value (or '')
 */
function tdRefreshDateHint(canvasEl, iso) {
  if (!canvasEl) return;
  var hint = canvasEl.querySelector('#td-date-hint');
  if (!hint) return;
  if (!iso) {
    hint.textContent = '📅 Pick a future date';
    return;
  }
  var d = new Date(iso);
  if (isNaN(d.getTime())) {
    hint.textContent = '📅 ' + iso;
    return;
  }
  var sun = tdComputeSunTimes(d);
  // Sunrise/sunset minutes → "HH:MM".
  var fmt = function (mins) {
    var hh = Math.floor(mins / 60) % 24;
    var mm = mins % 60;
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  };
  hint.textContent = '📅 ' + tdFormatDate(iso) +
    '  ·  ⛅ Sunrise ' + fmt(sun.sunrise) + ' · sunset ' + fmt(sun.sunset) + ' (approx)';
}

/**
 * Deterministic, dependency-free sunrise/sunset approximation for a given
 * local date. Models the seasonal swing (±~2h) around fixed anchors
 * (sunrise 06:30 / sunset 19:30 at the equinox). Good enough for a
 * planning hint — not for navigation.
 * @param {Date} date
 * @returns {{sunrise:number, sunset:number}} minutes from midnight
 */
function tdComputeSunTimes(date) {
  try {
    if (typeof window !== 'undefined' && window.TripTimeAdvisor && typeof window.TripTimeAdvisor.computeSunTimes === 'function') {
      return window.TripTimeAdvisor.computeSunTimes(date);
    }
  } catch (_) {}
  try {
    var start = new Date(date.getFullYear(), 0, 0);
    var diff = date - start;
    var dayOfYear = Math.floor(diff / 86400000);
    var season = Math.sin((dayOfYear - 80) / 365 * 2 * Math.PI);
    var sunrise = Math.round(6 * 60 + 30 - season * 75);
    var sunset = Math.round(19 * 60 + 30 + season * 90);
    return { sunrise: sunrise, sunset: sunset };
  } catch (_) {
    return { sunrise: 6 * 60 + 20, sunset: 19 * 60 + 46 };
  }
}

// ─── Recommended departure / duration (safest window) ─────────────────
// The 🛡️ Recommended chips in the When section pick the SAFEST start time
// + duration for the trip: depart after sunrise (full daylight, never in
// the dark), beat the midday heat when it's hot, and pick a duration that
// fits inside the remaining daylight window so the hike ends before
// sunset. Deterministic (sun-times + clock) so the reasoning is always
// explainable in the tooltip.

function tdI18nFmt(key, fallback, vars) {
  var s = tdI18nText(key, fallback);
  for (var k in vars) {
    if (Object.prototype.hasOwnProperty.call(vars, k)) {
      s = s.split('{' + k + '}').join(String(vars[k]));
    }
  }
  return s;
}

function tdClock(mins) {
  var h = Math.floor(mins / 60) % 24;
  var m = mins % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

/**
 * Safest departure for the trip: sunrise + buffer on the start date. The
 * buffer is activity-aware (TODO follow-up): high-effort activities (run,
 * cycle, high-intensity custom) generate body heat, so they start right at
 * sunrise (or +15min when hot) to beat the midday heat; walk/hike keep the
 * full daylight buffer (60min, 15min when hot). Falls back to ASAP-now
 * while daylight remains, then to tomorrow's sunrise when it's already too
 * late today.
 * @returns {{iso: string, reason: string}} startDate ISO + tooltip reason.
 */
function tdRecommendedStartInfo(state) {
  var now = new Date();
  var base = (state && state.startDate) ? new Date(state.startDate) : now;
  if (isNaN(base.getTime())) base = now;
  var minMs = now.getTime() + 5 * 60 * 1000;
  var temp = null;
  if (typeof window !== 'undefined' && window.__tdLastWeatherData &&
      typeof window.__tdLastWeatherData.temp === 'number') {
    temp = window.__tdLastWeatherData.temp;
  }
  var hot = (temp !== null && temp >= 28);
  // Activity-aware start: high-effort activities (run/cycle/high custom)
  // start AT sunrise (buffer 0) — the effort generates body heat, so the
  // safest window begins at first light to beat the midday heat; walk/hike
  // get the full daylight buffer (60min, 15min when hot) so they never
  // start in the dark.
  var activity = (state && state.activity) || '';
  var intensity = tdIntensityFor(state);
  var highEffort = (activity === 'run' || activity === 'cycle'
    || (activity === 'custom' && intensity === 'high'));
  var buffer = highEffort ? 0 : (hot ? 15 : 60); // minutes after sunrise

  var sun = tdComputeSunTimes(base);
  var dayStart = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  var sunrise = new Date(dayStart.getTime() + sun.sunrise * 60000);
  var sunset = new Date(dayStart.getTime() + sun.sunset * 60000);

  var recMs = sunrise.getTime() + buffer * 60000;
  var reasonKey = highEffort ? 'designer.when.rec.startEffort' : 'designer.when.rec.startDefault';
  // Activity label for the reason: use the user's custom-activity NAME when
  // one is set (e.g. "Trail Running effort" instead of the awkward
  // "Custom effort"), else the built-in activity label.
  var activityLabel = (activity === 'custom' && state && state.customActivityName)
    ? String(state.customActivityName).trim()
    : tdActivityChipLabel(activity);
  var reasonVars = {
    time: tdClock(sun.sunrise + buffer),
    sunrise: tdClock(sun.sunrise),
    buffer: String(buffer),
    sunset: tdClock(sun.sunset),
    activity: activityLabel
  };

  if (recMs < minMs) {
    if (now.getTime() < sunset.getTime() - 30 * 60000) {
      // Sunrise already passed but there's daylight left — depart ASAP.
      recMs = Math.max(minMs, now.getTime());
      reasonKey = hot ? 'designer.when.rec.startLateHot' : 'designer.when.rec.startLate';
      reasonVars = { sunset: tdClock(sun.sunset), temp: temp === null ? '' : String(Math.round(temp)) };
    } else {
      // Too late today — wait for tomorrow's sunrise.
      var tmrw = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
      var sun2 = tdComputeSunTimes(tmrw);
      sunrise = new Date(new Date(tmrw.getFullYear(), tmrw.getMonth(), tmrw.getDate()).getTime() + sun2.sunrise * 60000);
      recMs = sunrise.getTime() + buffer * 60000;
      reasonKey = 'designer.when.rec.startTomorrow';
      reasonVars = {
        time: tdClock(sun2.sunrise + buffer),
        sunrise: tdClock(sun2.sunrise),
        buffer: String(buffer)
      };
    }
  } else if (hot) {
    reasonKey = 'designer.when.rec.startHot';
    reasonVars = {
      time: tdClock(sun.sunrise + buffer),
      sunrise: tdClock(sun.sunrise),
      buffer: String(buffer),
      temp: String(Math.round(temp))
    };
  }

  return {
    iso: tdFormatDateToISO(new Date(recMs)),
    reason: tdI18nFmt(reasonKey, 'Safest departure', reasonVars)
  };
}

/**
 * Safest duration: fits inside the remaining daylight window so the trip
 * ends before sunset — a Day Trip when starting in the morning with long
 * daylight, otherwise a Quick outing.
 * @returns {{days: number, label: string, reason: string}}
 */
function tdRecommendedDurationInfo(state) {
  var now = new Date();
  var base = (state && state.startDate) ? new Date(state.startDate) : now;
  if (isNaN(base.getTime())) base = now;
  var sun = tdComputeSunTimes(base);
  var hours = Math.round((sun.sunset - sun.sunrise) / 60 * 10) / 10;
  // Use the trip's own start hour (not the current clock) for the day-trip
  // cutoff — a future recommended start (e.g. Saturday sunrise) judges its
  // own departure time, so start + duration advice stay consistent.
  var startH = base.getHours() + base.getMinutes() / 60;
  var dayFits = (startH <= 11 && hours >= 8);
  // Activity-intensity-aware advice (TODO): the selected activity shapes
  // the recommended window — runs are quick outings, cycling fits a few
  // hours to half a day, walk/hike stretch into a full daylight window.
  var activity = (state && state.activity) || '';
  var days, reason, reasonVars;
  if (activity === 'run') {
    days = 0.1;
    reason = tdI18nFmt('designer.when.rec.durRun', 'Run intensity — keep it sharp', {
      label: tdDurationLabel(days)
    });
  } else if (activity === 'cycle') {
    days = 0.25;
    reason = tdI18nFmt('designer.when.rec.durCycle', 'Cycling — a half-day window', {
      label: tdDurationLabel(days)
    });
  } else if (dayFits) {
    days = 1;
    reason = tdI18nFmt('designer.when.rec.durDefault', 'Fits safely before dark', {
      sunrise: tdClock(sun.sunrise), sunset: tdClock(sun.sunset),
      hours: String(hours), label: tdDurationLabel(days)
    });
  } else {
    days = 0.1; // Quick (2-3h) — matches the ⚡ chip value, not 6h
    reason = tdI18nFmt('designer.when.rec.durShort', 'Keep it to a quick outing', { hours: String(hours) });
  }
  return { days: days, label: tdDurationLabel(days), reason: reason };
}

// Pure viewport-aware placement for the recommended-chip why-tooltip:
// centered on the anchor, clamped inside the viewport, and flipped BELOW
// the anchor when there's no room above (mirrors tdAnchorPopoverOver's
// anchoring philosophy). Pure so the sandbox can unit-test the math.
function tdRecTipPlacement(anchorRect, tipW, tipH, vw) {
  var centerX = anchorRect.left + anchorRect.width / 2;
  var left = Math.max(tipW / 2 + 8, Math.min(centerX, vw - tipW / 2 - 8));
  var aboveTop = anchorRect.top - tipH - 8;
  if (aboveTop >= 8) {
    return { left: left, top: aboveTop, transform: 'translate(-50%, -100%)' };
  }
  return { left: left, top: anchorRect.bottom + 8, transform: 'translate(-50%, 0)' };
}

// Apply viewport-aware anchoring to the why-tooltip: measure the tip
// (falling back to offsets/estimates), center on the anchor, clamp inside
// the viewport, flip below when there's no room above. Reads the CURRENT
// anchor at call time, so a scroll/resize re-anchor always targets the
// chip the user is actually hovering.
function tdPlaceRecTip(tip, anchorEl) {
  if (!tip || !tip.style || !anchorEl || typeof anchorEl.getBoundingClientRect !== 'function') return;
  var doc = (typeof document !== 'undefined') ? document : null;
  var win = (typeof window !== 'undefined') ? window : null;
  var r = anchorEl.getBoundingClientRect();
  var tipRect = (typeof tip.getBoundingClientRect === 'function') ? tip.getBoundingClientRect() : null;
  var tipW = (tipRect && tipRect.width) ? tipRect.width : (tip.offsetWidth || 300);
  var tipH = (tipRect && tipRect.height) ? tipRect.height : (tip.offsetHeight || 80);
  var vw = (win && win.innerWidth) || (doc && doc.documentElement && doc.documentElement.clientWidth) || 0;
  var p = tdRecTipPlacement(r, tipW, tipH, vw);
  tip.style.left = p.left + 'px';
  tip.style.top = p.top + 'px';
  tip.style.transform = p.transform;
}

function tdShowRecommendedTip(canvasEl, kind, anchorEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  // The tooltip may already be portaled to <body> (hovering the second rec
  // chip while the first is still open) — resolve via the saved snapshot
  // first, then fall back to the canvas lookup.
  var tip = (_tdRecTipOverlay.restore && _tdRecTipOverlay.restore.tip)
    || canvasEl.querySelector('#td-when-rec-tip');
  if (!tip) return;
  var state = tdGetState();
  var info = (kind === 'duration')
    ? tdRecommendedDurationInfo(state)
    : tdRecommendedStartInfo(state);
  var title = tdI18nText(kind === 'duration' ? 'designer.when.rec.durTitle' : 'designer.when.rec.startTitle', 'Why?');
  tip.textContent = title + ' — ' + info.reason;
  // Portal the tooltip to <body> (same overlay pattern as the range/distance
  // popovers): the When section has backdrop-filter, which creates a
  // containing block for position:fixed descendants — the tooltip's fixed
  // coordinates would be relative to the SECTION, not the viewport, and the
  // getBoundingClientRect() numbers below would land offset. On <body> the
  // fixed pinning is true viewport math. Guarded: no <body> in the test
  // sandbox, so the tooltip stays put and the old behavior holds there.
  var doc = (typeof document !== 'undefined') ? document : null;
  var win = (typeof window !== 'undefined') ? window : null;
  if (doc && doc.body && typeof doc.body.appendChild === 'function'
      && tip.parentNode && tip.parentNode !== doc.body) {
    if (!_tdRecTipOverlay.restore) {
      _tdRecTipOverlay.restore = { popover: tip, parent: tip.parentNode, ref: tip.nextSibling };
    }
    doc.body.appendChild(tip);
  }
  if (tip.removeAttribute) tip.removeAttribute('hidden');
  if (tip.classList) tip.classList.add('open');
  if (anchorEl && typeof anchorEl.getBoundingClientRect === 'function' && tip.style) {
    // Viewport-aware anchoring (same philosophy as tdAnchorPopoverOver):
    // center on the chip, clamp inside the viewport, and flip BELOW the
    // chip when there's no room above (e.g. the When section near the top
    // of the screen). Re-anchor on scroll/resize while the tip is open so
    // it stays glued to its chip instead of drifting. The re-anchor
    // handler reads the overlay's CURRENT anchor at fire time, so hovering
    // the second rec chip re-points it without a stale-closure jump.
    _tdRecTipOverlay.tipEl = tip;
    _tdRecTipOverlay.anchorEl = anchorEl;
    tdPlaceRecTip(tip, anchorEl);
    if (!_tdRecTipOverlay.anchorHandler) {
      _tdRecTipOverlay.anchorHandler = function () {
        if (_tdRecTipOverlay.tipEl && _tdRecTipOverlay.anchorEl) {
          tdPlaceRecTip(_tdRecTipOverlay.tipEl, _tdRecTipOverlay.anchorEl);
        }
      };
      if (win && win.addEventListener) {
        win.addEventListener('scroll', _tdRecTipOverlay.anchorHandler, true);
        win.addEventListener('resize', _tdRecTipOverlay.anchorHandler);
      }
    }
  }
}

function tdHideRecommendedTip(canvasEl) {
  // Portaled case: reuse the shared overlay restore — it re-parents the
  // tooltip to its original host, forces the closed state (hidden + no
  // .open), and clears the inline coords, the same teardown the range/
  // distance popovers use so the restore paths can never drift apart.
  if (_tdRecTipOverlay.restore) {
    tdRestoreOverlayPopover(_tdRecTipOverlay);
    return;
  }
  // Never-portaled case (no <body> in the test sandbox / never shown): the
  // tooltip is still in the canvas — force the closed state via the lookup
  // (the template starts hidden, so this is only meaningful after a show in
  // an environment without a body, e.g. the unit-test sandbox).
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var tip = canvasEl.querySelector('#td-when-rec-tip');
  if (!tip) return;
  if (tip.setAttribute) tip.setAttribute('hidden', '');
  if (tip.classList) tip.classList.remove('open');
  // Drop any re-anchor listeners registered by a sandbox show (the
  // portaled path clears them via tdRestoreOverlayPopover).
  if (_tdRecTipOverlay.anchorHandler) {
    var win = (typeof window !== 'undefined') ? window : null;
    if (win && win.removeEventListener) {
      win.removeEventListener('scroll', _tdRecTipOverlay.anchorHandler, true);
      win.removeEventListener('resize', _tdRecTipOverlay.anchorHandler);
    }
    _tdRecTipOverlay.anchorHandler = null;
  }
}

// Minutes of daylight remaining AFTER the trip's start time on the start
// day (clamped at 0 — a start after sunset means no daylight left that
// day). Returns null when the sun times or start date are unusable.
function tdRemainingDaylightMinutes(sun, startDate) {
  if (!sun || !startDate) return null;
  var d = new Date(startDate);
  if (isNaN(d.getTime())) return null;
  var startMin = d.getHours() * 60 + d.getMinutes();
  return Math.max(0, sun.sunset - Math.max(startMin, sun.sunrise));
}

// Format the daylight remaining after the trip start as "Xh Ym", with an
// "· after sunset" marker when the start is after sunset (0 remaining).
// Reuses tdResolveBadgeText (locale-aware runtime lookup) for the suffix.
function tdFormatRemainingDaylight(sun, startDate) {
  var mins = tdRemainingDaylightMinutes(sun, startDate);
  if (mins === null) return '\u2014';
  var hrs = Math.floor(mins / 60);
  var m = mins % 60;
  var base = hrs + 'h ' + m + 'm';
  return mins === 0
    ? base + ' \u00b7 ' + tdResolveBadgeText('designer.env.afterSunset', 'after sunset')
    : base;
}

// Minutes of DARKNESS remaining until the next sunrise after the trip's
// start (moon card — used when a night start leaves 0 daylight). During
// daylight it is 0; a pre-dawn start counts to sunrise; an after-sunset
// start runs to TOMORROW's sunrise. Returns null when unusable.
function tdDarknessRemainingMinutes(sun, startDate) {
  if (!sun || !startDate) return null;
  var d = new Date(startDate);
  if (isNaN(d.getTime())) return null;
  var startMin = d.getHours() * 60 + d.getMinutes();
  if (startMin < sun.sunrise) return sun.sunrise - startMin;
  if (startMin >= sun.sunset) return (sun.sunrise + 1440) - startMin;
  return 0;
}

// Format the darkness remaining as "Xh Ym · until sunrise" (moon card),
// mirroring tdFormatRemainingDaylight's "· after sunset" phrasing.
function tdFormatDarknessRemaining(sun, startDate) {
  var mins = tdDarknessRemainingMinutes(sun, startDate);
  if (mins === null || mins <= 0) return '\u2014';
  var hrs = Math.floor(mins / 60);
  var m = mins % 60;
  return hrs + 'h ' + m + 'm \u00b7 '
    + tdResolveBadgeText('designer.env.untilSunrise', 'until sunrise');
}

/** Estimate carry weight from trip profile. */
function tdEstimateWeight(state) {
  if (!state.activity) return 0;
  // Rough heuristic: activity base + days * per-day + crew multiplier.
  // Base weights align with the 4 canonical activities (Config.mjs).
  var base = { walk: 3.5, hike: 5, run: 2.5, cycle: 4 }[state.activity] || 5;
  var perDay = state.durationDays ? (state.durationDays * 0.8) : 0;
  var crewMult = state.crew === 'team' ? 1.6 : 1;
  return Math.round((base + perDay) * crewMult * 10) / 10;
}

function tdInspRefreshWeight(inspRoot, state) {
  var wt = 0;
  var hasActivity = !!state.activity;
  if (hasActivity) {
    wt = tdEstimateWeight(state);
    tdInspSetText(inspRoot, 'insp-wt-val', '~' + wt + ' kg');
    tdInspSetText(inspRoot, 'insp-wt-text', 'Estimated from trip profile. Refining with your gear closet…');
    // T.7: fire-and-forget async fetch from GearRepository for real weight.
    // Shows heuristic immediately, then overwrites when real data arrives.
    // Race guard: snapshot the current activity+duration so the callback
    // can bail if the user changed the form while the fetch was in flight.
    var wtSnapActivity = state.activity;
    var wtSnapDuration = state.durationDays;
    try {
      if (typeof window !== 'undefined' && window.GearRepository &&
          typeof window.GearRepository.getMasterGearValues === 'function') {
        window.GearRepository.getMasterGearValues().then(function (items) {
          // Race guard: if the user changed activity/duration since we
          // started the fetch, the callback is stale — skip the write.
          var cur = (typeof window !== 'undefined') ? window.__tripDesignerState : null;
          if (cur && (cur.activity !== wtSnapActivity || cur.durationDays !== wtSnapDuration)) return;
          if (!items || !items.length) return;
          var totalG = 0;
          for (var i = 0; i < items.length; i++) {
            totalG += (items[i].weight || 0);
          }
          var realKg = Math.round(totalG / 100) / 10;
          if (realKg > 0) {
            tdInspSetText(inspRoot, 'insp-wt-val', realKg + ' kg');
            tdInspSetText(inspRoot, 'insp-wt-text', 'From your saved gear closet (' + items.length + ' items). Final weight locks at CREATE TRIP when we generate the full pack list.');
          }
        }).catch(function () {
          tdInspSetText(inspRoot, 'insp-wt-text', 'Based on trip profile estimate. Add gear to your closet for a real weight.');
        });
      } else {
        tdInspSetText(inspRoot, 'insp-wt-text', 'Based on trip profile estimate. Add gear to your closet for a real weight.');
      }
    } catch (_) { /* best-effort */ }
  } else {
    tdInspSetText(inspRoot, 'insp-wt-val', '— kg');
    tdInspSetText(inspRoot, 'insp-wt-text', 'Select an activity to see an estimated carry weight.');
  }
}
// T.8/T.9: Initialize a real Leaflet map in a .td-insp-map container when
// origin coordinates are available. Falls back gracefully when Leaflet is
// not loaded (async dependency). Caches the map instance on the container
// element so repeated calls just update the marker + view.
/** Origin pin uses an explicit divIcon (emoji pin) instead of Leaflet's
 *  default marker-icon assets — those hit the CDN as 'distmarker-*' 404s
 *  when the CSS background-image detection races the stylesheet load. */
function tdLeafletOriginIcon(L) {
  if (!L || typeof L.divIcon !== 'function') return undefined;
  return L.divIcon({ className: 'td-leaflet-origin-icon', html: '📍', iconSize: [24, 24], iconAnchor: [12, 24] });
}
/** Parse destination coords from state when set. Returns [lat, lon] or null. */
function _resolveDestCoords(state) {
  if (!state || !state.destination || typeof state.destination !== 'string') return null;
  var m = state.destination.match(/^(\-?\d+\.?\d*)\s*[,;\s]\s*(\-?\d+\.?\d*)$/);
  if (!m) return null;
  var lat = parseFloat(m[1]);
  var lon = parseFloat(m[2]);
  if (isNaN(lat) || isNaN(lon)) return null;
  return [lat, lon];
}

function tdTryInitLeafletMap(rootEl, state) {
  if (!rootEl || typeof window === "undefined") return;
  // Need origin with coordinates.
  if (!state || !state.origin) return;
  // Lazy-load Leaflet via the shared mapLeaflet loader: window.L is only
  // set after a map surface boots, so without this the canvas preview
  // stayed a decorative placeholder until the user opened the fullscreen
  // map (which loaded Leaflet itself). ensureLeaflet is idempotent; on
  // resolve the re-entrant call runs the normal first-init path. State is
  // re-read at resolve time so a stale captured snapshot can't pin old
  // coordinates.
  if (!window.L) {
    if (window.mapLeaflet && typeof window.mapLeaflet.ensureLeaflet === 'function') {
      window.mapLeaflet.ensureLeaflet()
        .then(function () { tdTryInitLeafletMap(rootEl, tdGetState()); })
        .catch(function () { /* offline — keep the placeholder */ });
    }
    return;
  }
  // Parse coordinates from origin ("lat, lon" or "lat,lon" format).
  var coordMatch = state.origin.match(/^(\-?\d+\.?\d*)\s*[,;\s]\s*(\-?\d+\.?\d*)$/);
  if (!coordMatch) return;
  var lat = parseFloat(coordMatch[1]);
  var lon = parseFloat(coordMatch[2]);
  if (isNaN(lat) || isNaN(lon)) return;
  // Find the .td-insp-map container.
  var mapContainer = rootEl.querySelector(".td-insp-map");
  if (!mapContainer) return;
  try {
    // Cache check — reuse existing map instance.
    if (mapContainer._leafletMap) {
      mapContainer._leafletMap.setView([lat, lon], 10);
      if (mapContainer._leafletMarker) {
        mapContainer._leafletMarker.setLatLng([lat, lon]);
      } else {
        mapContainer._leafletMarker = window.L.marker([lat, lon], {
          icon: tdLeafletOriginIcon(window.L)
        }).addTo(mapContainer._leafletMap);
      }
      // Update destination marker + polyline on existing map.
      var destCoords = _resolveDestCoords(state);
      if (destCoords) {
        if (mapContainer._leafletDestMarker) mapContainer._leafletDestMarker.remove();
        if (mapContainer._leafletPolyline) mapContainer._leafletPolyline.remove();
        mapContainer._leafletDestMarker = window.L.marker(destCoords, {
          icon: window.L.divIcon({ className: 'td-leaflet-dest-icon', html: '🏁', iconSize: [24,24], iconAnchor: [12,12] })
        }).addTo(mapContainer._leafletMap);
        var _updBounds = window.L.latLngBounds([[lat, lon], destCoords]);
        mapContainer._leafletMap.fitBounds(_updBounds, { padding: [30, 30] });
        mapContainer._leafletPolyline = window.L.polyline([[lat, lon], destCoords], {
          color: '#06b6d4', weight: 2, dashArray: '6 8', opacity: 0.8
        }).addTo(mapContainer._leafletMap);
      }
      tdMarkPreviewTappable(mapContainer, lat, lon, destCoords);
      return;
    }
    // First init — clear the decorative overlay content and create the map.
    // If a loaded-route host map is attached to a child, tear it down
    // cleanly first so the wipe doesn't orphan a live Leaflet instance.
    var _routeHost = mapContainer.querySelector('#td-canvas-leaflet-host');
    if (_routeHost && _routeHost._tdLeafletMap) {
      try { _routeHost._tdLeafletMap.remove(); } catch (_) {}
      _routeHost._tdLeafletMap = null;
      _routeHost._tdLeafletPolyline = null;
      _routeHost._tdLeafletMarkers = null;
    }
    mapContainer.innerHTML = "";
    mapContainer.style.background = "none";
    var map = window.L.map(mapContainer, {
      zoomControl: false, attributionControl: true, dragging: false,
      scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false,
      keyboard: false, tap: false, touchZoom: false
    });
    map.setView([lat, lon], 10);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18
    }).addTo(map);    var marker = window.L.marker([lat, lon], {
      icon: tdLeafletOriginIcon(window.L)
    }).addTo(map);

    // Draw route preview line when both origin and destination have coords.
    var destCoords = _resolveDestCoords(state);
    if (destCoords) {
      // Clean up stale destination marker + polyline from previous renders.
      if (mapContainer._leafletDestMarker) { mapContainer._leafletDestMarker.remove(); }
      if (mapContainer._leafletPolyline) { mapContainer._leafletPolyline.remove(); }
      mapContainer._leafletDestMarker = window.L.marker(destCoords, {
        icon: window.L.divIcon({ className: 'td-leaflet-dest-icon', html: '🏁', iconSize: [24, 24], iconAnchor: [12, 12] })
      }).addTo(map);
      // Fit bounds to show both markers.
      var bounds = window.L.latLngBounds([[lat, lon], destCoords]);
      map.fitBounds(bounds, { padding: [30, 30] });
      // Dashed route line.
      mapContainer._leafletPolyline = window.L.polyline([[lat, lon], destCoords], {
        color: '#06b6d4', weight: 2, dashArray: '6 8', opacity: 0.8
      }).addTo(map);
    }

    mapContainer._leafletMap = map;
    mapContainer._leafletMarker = marker;
    tdMarkPreviewTappable(mapContainer, lat, lon, destCoords);
  } catch (_) { /* Leaflet may not be loaded — best-effort */ }
}

/** A live origin/destination preview map is itself tappable (user request:
 *  tapping it opens the FULL read-only map at the preview coordinates).
 *  Records the current preview coords on the element so the canvas tap
 *  handler (tdOpenMapDrillIn) can open them when no route is applied. */
function tdMarkPreviewTappable(mapContainer, lat, lon, destCoords) {
  if (!mapContainer) return;
  mapContainer._tdPreviewMap = { lat: lat, lon: lon, dest: destCoords || null };
  // Only the CANVAS host wires the tap handler (tdWireRouteBar). Marking the
  // inspector-side preview tappable too would give it a pointer cursor +
  // keyboard focus with no action — so the affordance stays canvas-only.
  var isCanvasHost = typeof mapContainer.closest === 'function'
    ? !!mapContainer.closest('#td-canvas-map-card')
    : false;
  if (!isCanvasHost) return;
  mapContainer.setAttribute('data-tappable', 'true');
  mapContainer.setAttribute('role', 'button');
  mapContainer.setAttribute('tabindex', '0');
  mapContainer.setAttribute('aria-label', 'Open map fullscreen');
}

/** Loaded-route mode for the CANVAS-side Trip Map Preview card
 *  (#td-canvas-leaflet-host). When the applied route's waypoints carry
 *  lat/lon and Leaflet is loaded, renders a REAL tile map with the full
 *  waypoint polyline + start/end markers fitted to bounds — the SVG layer
 *  is only the no-tiles fallback. Teardown (no route / <2 coordinate
 *  waypoints / no Leaflet): hides the host and destroys any live map so
 *  the decorative overlay returns. Returns true when a live map is
 *  showing (caller then hides the SVG), false otherwise. */
function tdTryInitCanvasRouteMap(canvasEl, route) {
  // Delegates to the shared TripMapPreviewCard.initRouteMap (Leaflet
  // host init/teardown for the loaded-route polyline). Kept as a thin
  // wrapper so the designer's call sites + tests stay stable.
  if (typeof window === 'undefined' || !window.TripMapPreviewCard) return false;
  try { return window.TripMapPreviewCard.initRouteMap(canvasEl, route); }
  catch (_) { return false; }
}
// Best-effort probe for an OpenWeather API key (mirrors DashboardView's
// globalHasOpenWeatherKey so the status strip's apikey chip is coherent).
function tdHasOpenWeatherKey() {
  if (typeof window === 'undefined') return false;
  try {
    const keys = window.localStorage && window.localStorage.getItem('td_api_keys');
    if (keys) {
      try {
        const parsed = JSON.parse(keys);
        if (parsed && typeof parsed === 'object' && parsed.openweather && String(parsed.openweather).trim()) return true;
      } catch (_) { /* fall through */ }
    }
    const legacy = window.localStorage && window.localStorage.getItem('openweather_key');
    if (legacy && String(legacy).trim()) return true;
  } catch (_) { /* swallow */ }
  return false;
}

// ─── P3.3 Apply preset ────────────────────────────────────────────────────

/** Fill the form with a preset's values. Custom preset is a no-op (clears to
 *  scratch). Mutates state + DOM (radios, slider, date input, location fields)
 *  then refreshes completion + inspector. */
function tdApplyPreset(canvasEl, presetId) {
  var preset = PRESETS[presetId];
  var state = tdGetState();

  if (presetId === 'custom' || !preset) {
    // Custom = build from scratch. Preserve any existing origin but clear
    // the rest. (Clear-all is the full reset; Custom just activates the
    // scratch preset without changing form data.)
    return;
  }
  // A real preset pick is a fresh starting point → auto-naming may resume
  // (Reset's blank-slate suppression ends with an explicit choice).
  tdAutoNameDisabled = false;

  // Activity radio.
  var activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  for (var i = 0; i < activityOpts.length; i++) {
    activityOpts[i].setAttribute('aria-checked', 'false');
    if (activityOpts[i].getAttribute('data-activity') === preset.activity) {
      activityOpts[i].setAttribute('aria-checked', 'true');
    }
  }
  state.activity = preset.activity;
  state.intensity = preset.intensity;

  // Crew selection — re-render avatars to reflect preset crew value.
  tdRenderCrewMembers(canvasEl);
  state.crew = preset.crew;

  // Duration slider.
  tdSetDuration(canvasEl, preset.durationDays);

  // Forecast source is always LIVE — set state + provider directly.
  state.forecastSource = 'live';
  tdSetWeatherService('live');

  // Refresh completion state (chips + progress + CREATE button). Suppress
  // the amber flash — a preset pick is prefilling, not a manual edit.
  tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, state);
  tdSuppressFlash = false;
  // Debounced inspector refresh.
  tdScheduleInspectorRefresh(canvasEl);
}

// ─── Clear form ─────────────────────────────────────────────────────────────

function tdClearForm(canvasEl) {
  // Reset = TRULY blank slate (user request): every field zeroed — no
  // duration '4d' prefill, no home-origin prefill, no auto-generated trip
  // name. Suppress auto-naming so the reset refresh pass cannot re-fill a
  // generated name into the blank Details section.
  tdAutoNameDisabled = true;
  // A cleared form invalidates any preview-day selection (the new trip has
  // its own days); the Conditions Preview follows the new start date.
  _tdEnvPreviewDay = null;
  // Reset state.
  const state = tdGetState();
  state.origin = '';
  state.originName = '';
  state.originObj = null;
  state.destination = '';
  state.destinationName = '';
  state.destinations = [];
  state.activity = '';
  state.intensity = '';
  // Custom activity DEFINITION persists across Reset (user request): only
  // editable via the ✏️ Custom pack panel. Reload the saved definition.
  var savedCustom = tdLoadCustomActivity();
  state.customActivityName = (savedCustom && savedCustom.name) || '';
  state.customIntensity = (savedCustom && savedCustom.intensity) || '';
  state.crew = '';
  state.startDate = '';
  state.startSource = '';
  state.durationDays = '';
  state.durationSource = '';
  state.tripName = '';
  state.distance = 0;
  state.packWeight = 0;
  state.notes = '';
  state.forecastSource = '';

  // Reset origin/destination inputs.
  const originInput = canvasEl.querySelector('#td-origin');
  if (originInput) originInput.value = '';
  const destInput = canvasEl.querySelector('#td-dest');
  if (destInput) destInput.value = '';

  // Reset location pills back to their empty placeholders (origin, dest,
  // and any extra destination pills all clear). tdRenderLocationPills only
  // updates pills that exist in state.destinations — it does NOT remove
  // already-appended extra pill DOM nodes, so blank the container directly.
  const extraDestContainer = canvasEl.querySelector('#td-extra-dests');
  if (extraDestContainer) extraDestContainer.innerHTML = '';
  // Drop stale per-stop name caches so a future extra stop starts unnamed.
  for (var dn = 1; dn <= 5; dn++) {
    if (state && state['destination-' + dn + 'Name']) state['destination-' + dn + 'Name'] = '';
  }
  if (typeof tdRenderLocationPills === 'function') tdRenderLocationPills(canvasEl, state);

  // Reset activity radio + custom intensity options.
  const activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  for (let i = 0; i < activityOpts.length; i++) activityOpts[i].setAttribute('aria-checked', 'false');
  const intOpts = canvasEl.querySelectorAll('.td-int-opt');
  for (let i = 0; i < intOpts.length; i++) {
    intOpts[i].setAttribute('aria-checked', 'false');
    intOpts[i].classList.remove('active');
  }
  // Re-render the ✏️ Custom opt from the persisted definition (unchanged
  // by Reset — it is a user preference, not trip state).
  tdRenderCustomActivityOpt(canvasEl);

  // Reset crew — re-render with NOTHING selected (blank Who).
  if (typeof tdRenderCrewMembers === 'function') {
    tdRenderCrewMembers(canvasEl, { noAutoSeed: true });
  }

  // Reset When: no duration display, no start-date display. The old timing-
  // panel inputs are gone with the right-side drawer; the When summary bar
  // is re-rendered by tdRefreshWhenSummary (via tdSetStartingPoint →
  // tdRefreshCompletion) and shows '—' for both when state is empty.
  const valEl = canvasEl.querySelector('#td-duration-val');
  if (valEl) valEl.textContent = '';
  const lblEl = canvasEl.querySelector('[data-bind="td-duration-lbl"]');
  if (lblEl) lblEl.textContent = '';

  // Reset Details: trip name, distance picker, notes.
  // (⚖️ Pack Weight UI was removed from the Details section — state.packWeight
  // is still zeroed with the rest of the state above; the canonical
  // TripWeightPicker remains available for the gear/pack surface.)
  const nameInput = canvasEl.querySelector('#td-trip-name');
  if (nameInput) nameInput.value = '';
  tdSetDistanceValue(canvasEl, 0);
  const notesInput = canvasEl.querySelector('#td-notes');
  if (notesInput) notesInput.value = '';

  // Forecast source is always LIVE — reset state + provider to live.
  state.forecastSource = 'live';
  tdSetWeatherService('live');

  // Reset presets — deselect all. Preset-first: no chip is default-active;
  // the starting-point gate asks the user to choose one again.
  const presets = canvasEl.querySelectorAll('#td-presets .td-preset');
  for (let i = 0; i < presets.length; i++) {
    presets[i].setAttribute('aria-pressed', 'false');
    presets[i].classList.remove('active');
  }

  // Re-derive the When chips from the reset state (startDate '' → NOW;
  // durationDays '' matches no preset → CUSTOM) so the Reset never leaves
  // a group unselected.
  if (typeof tdSyncWhenChips === 'function') tdSyncWhenChips(canvasEl);

  // Refresh completion UI. Suppress the amber "recent change" flash for
  // this pass — Reset is a deliberate wipe, not a user edit; pulsing every
  // section amber as it empties would read as an error state.
  tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, state);
  tdSuppressFlash = false;
  // P3.2: debounced inspector refresh.
  tdScheduleInspectorRefresh(canvasEl);
}

// ─── T.12: Reset Draft (canvas-header CTA) ─────────────────────────────────
// 2-step inline confirm UX (no window.confirm() — jarringly native in the
// glass-morphic shell). First click mutates the Reset button into a warn
// "Click again to confirm" affordance + amber border for RESET_CONFIRM_WINDOW_MS;
// a second click inside the window calls TripDesignerView.resetDraft() which
// clears the form + drops localStorage + re-applies the Custom preset + re-
// syncs completion/inspector/canvas-summary panels.
var RESET_CONFIRM_WINDOW_MS = 4000;

// TripDesignerView.resetDraft(canvasEl)
// Public API surface for the canvas-header Reset CTA + any future
// programmatic reset (shell menu, settings, "start fresh" actions).
// Strategy: trust tdClearForm() to wipe inputs/preset/weather/map; then
// layer (a) localStorage draft removal (which tdClearForm doesn't touch),
// (b) state.activePreset = null (DOM-only reset doesn't reach state), and
// (c) re-sync panel refresh helpers. No redundant DOM walks — tdClearForm
// already handles chip classification, completion, and Leaflet cleanup.
function resetDraft(canvasEl) {
  if (!canvasEl) return;
  if (typeof window !== 'undefined') window.__tdIsMounted = false;
  // Reset is a blank slate — the loaded route (if any) clears too: chip,
  // details card, map route layer, and route state all reset, and the
  // pills chain + Load trigger come back.
  if (typeof tdClearRoute === 'function') tdClearRoute(canvasEl);
  tdClearForm(canvasEl);
  try { localStorage.removeItem(DESIGNER_DRAFT_KEY); } catch (err) { console.warn('[TripDesignerView.resetDraft] localStorage.removeItem threw:', err); }
  // New trip in demo mode → pick a fresh random weather scenario so this
  // trip doesn't inherit the previous trip's mock conditions.
  try {
    if (typeof window !== 'undefined' && window.WeatherDemoState &&
        typeof window.WeatherDemoState.isWeatherDemo === 'function' &&
        window.WeatherDemoState.isWeatherDemo() &&
        typeof window.WeatherDemoState.setRandomDemoScenario === 'function') {
      window.WeatherDemoState.setRandomDemoScenario();
    }
  } catch (_) {}
  if (typeof tdGetState === 'function') {
    var state = tdGetState();
    if (state && typeof state === 'object') state.activePreset = null;
  }
  // Preset-first: reset returns to the starting-point gate (A) — every
  // section collapses again and the Quick Presets banner re-opens so the
  // user picks a starting point (preset / custom / surprise me) afresh.
  tdSetStartingPoint(canvasEl, false);
  tdSetPresetsBanner(canvasEl, false);
  tdShowPickedPreset(canvasEl, null);
  // User request: reset also clears the highlighted preset chip(s) — both
  // the main #td-presets buttons (.active / aria-pressed) and the suggested
  // chips (.td-active). Without this the previous pick stays highlighted
  // after a blank-slate reset.
  var allPresets = canvasEl.querySelectorAll('#td-presets .td-preset');
  for (var pi = 0; pi < allPresets.length; pi++) {
    var p = allPresets[pi];
    if (p.classList) p.classList.remove('active', 'td-active');
    if (p.setAttribute) {
      p.setAttribute('aria-pressed', 'false');
      p.removeAttribute('data-suggested-picked');
    }
  }
  // Blank-slate reset lands back at the top of the designer with the
  // Quick Presets banner pulsing so the user sees the next action.
  tdFlashPresetsBanner(canvasEl);
  // Re-show + re-arm the '👇 Start here' overlay — Reset returns to the
  // starting-point gate (A), so the hint re-explains where to begin.
  tdArmGateHintDismiss(canvasEl);
  var st = typeof tdGetState === 'function' ? tdGetState() : null;
  if (st && typeof tdRefreshCompletion === 'function') tdRefreshCompletion(canvasEl, st);
  if (typeof tdScheduleInspectorRefresh === 'function') tdScheduleInspectorRefresh(canvasEl);
  if (typeof tdApplyI18n === 'function') tdApplyI18n(canvasEl);
  if (typeof window !== 'undefined') {
    window.__tdIsMounted = true;
  }
}

// ─── Reset confirm helpers ───────────────────────────────────────────────

/** Show a cancel link next to the reset button during confirm mode. */
function tdShowResetCancel(btn) {
  tdClearResetCancel(btn); // remove any stale cancel element
  var cancel = document.createElement('span');
  cancel.className = 'td-reset-cancel';
  cancel.setAttribute('data-td-reset-cancel', '1');
  cancel.textContent = ' \u00d7 Cancel';
  cancel.addEventListener('click', function (ev) {
    ev.stopPropagation();
    tdClearResetConfirm(btn);
  });
  btn.parentNode && btn.parentNode.insertBefore(cancel, btn.nextSibling);
}

/** Revert the reset button to normal state and clean up timer + cancel link. */
function tdClearResetConfirm(btn) {
  if (!btn) return;
  if (btn._tdResetConfirmTimer) { clearTimeout(btn._tdResetConfirmTimer); btn._tdResetConfirmTimer = null; }
  btn.classList.remove('confirm-mode');
  btn.removeAttribute('data-confirm-i18n');
  if (btn.dataset) btn.dataset.tdResetConfirming = '0';
  btn.textContent = (function () {
    if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict['designer.action.reset']) {
      var dict = window.i18nDict['designer.action.reset'];
      var locale = (typeof window !== 'undefined' && window.i18nCurrentLocale) ? window.i18nCurrentLocale : 'en';
      if (locale === 'es' && dict.es) return dict.es;
      if (dict.en) return dict.en;
    }
    return '\u21BB Reset';
  })();
  tdClearResetCancel(btn);
}

/** Remove any cancel link adjacent to the reset button. */
function tdClearResetCancel(btn) {
  if (!btn || !btn.parentNode) return;
  var existing = btn.parentNode.querySelector('[data-td-reset-cancel]');
  if (existing) existing.parentNode.removeChild(existing);
}

// handleResetClick(canvasEl, btn)
// 2-step confirm UX. Mutates `btn` directly: adds .confirm-mode (amber border),
// swaps label to the warn text, sets a 4s timer that reverts on timeout.
// The second click within the timer calls resetDraft() + reverts the button.
// handleResetClick(canvasEl, btn)
// 2-step confirm UX. Mutates `btn` directly: first click adds .confirm-mode
// (amber border) + swaps the warn label + arms a 4s timer; second click
// within the window calls resetDraft() + reverts the button; if the timer
// expires, the button reverts on its own.
// Orphan-timer safety (Round-2 review Q7): the setTimeout callback gates on
// btn.isConnected so navigating away mid-window doesn't fire mutations on
// a node that's already been collected from the DOM tree.
function handleResetClick(canvasEl, btn) {
  if (!canvasEl || !btn) return;
  var RESET_CONFIRM_LABEL_FALLBACK = '\u26A0 Click again to confirm';
  function readI18n(dictKey, fallback) {
    if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[dictKey]) {
      var dict = window.i18nDict[dictKey];
      var locale = window.i18nCurrentLocale || 'en';
      if (locale === 'es' && dict.es) return dict.es;
      if (dict.en) return dict.en;
    }
    return fallback;
  }
  if (btn.dataset && btn.dataset.tdResetConfirming === '1') {
    if (btn._tdResetConfirmTimer) clearTimeout(btn._tdResetConfirmTimer);
    tdClearResetConfirm(btn);
    resetDraft(canvasEl);
    return;
  }
  if (btn._tdResetConfirmTimer) clearTimeout(btn._tdResetConfirmTimer);
  btn.classList.add('confirm-mode');
  btn.setAttribute('data-confirm-i18n', 'designer.action.reset.confirm');
  if (btn.dataset) btn.dataset.tdResetConfirming = '1';
  btn.textContent = readI18n('designer.action.reset.confirm', RESET_CONFIRM_LABEL_FALLBACK);

  // Show a cancel link next to the confirm button.
  tdShowResetCancel(btn);

  btn._tdResetConfirmTimer = setTimeout(function () {
    if (!btn.isConnected) return; // Q7: orphan-timer safety
    tdClearResetConfirm(btn);
  }, RESET_CONFIRM_WINDOW_MS);
}

// ─── P5.0: Placeholder wiring helpers ───────────────────────────────────────

/**
 * Request a geolocated location name via the browser GPS + reverseGeocode
 * RPC. Falls back to a typed prompt if geolocation is unavailable.
 * @param {Element} canvasEl — the #shell-canvas container
 * @param {string} field — 'origin' or 'destination'
 */
function tdRequestLocation(canvasEl, field) {
  if (typeof window === 'undefined') return;
  var label = field === 'origin' ? 'Start point' : 'End point';

  // Try the geolocation path first (same pattern as globalRequestHomeLocation).
  if (typeof navigator !== 'undefined' && navigator.geolocation &&
      typeof navigator.geolocation.getCurrentPosition === 'function') {
    try {
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          var lat = pos.coords.latitude;
          var lon = pos.coords.longitude;
          // Reverse geocode via the existing RPC contract.
          if (window.API && typeof window.API.rpc === 'function') {
            window.cachedRpc('reverseGeocode', { lat: lat, lon: lon }, { ttl: 21600 })
              .then(function (name) {
                if (name && typeof name === 'string') {
                  tdSetField(canvasEl, field, name);
                } else {
                  // RPC returned empty — fall through to formatted coords.
                  tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4));
                }
              })
              .catch(function () {
                // RPC failed — use formatted coords as fallback.
                tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4));
              });
          } else {
            tdSetField(canvasEl, field, lat.toFixed(4) + ', ' + lon.toFixed(4));
          }
        },
        function () {
          // Geolocation denied or failed — open MapView as location picker.
          tdOpenMapLocationPicker(canvasEl, field);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
      return;
    } catch (_) { /* fall through to map picker */ }
  }
  // Fallback: open MapView as a visual location picker (replaces browser prompt).
  tdOpenMapLocationPicker(canvasEl, field);
}

/**
 * Open the MapView as a location picker. Sets window.__mapViewOnClose so
 * when the user closes the map modal, the picked coordinates are reverse-
 * geocoded and the field is populated. Falls back to prompt() if MapView
 * isn't available (test sandbox, pre-auth).
 */
function tdOpenMapLocationPicker(canvasEl, field) {
  if (typeof window === 'undefined') return;
  // Guard: MapView must be available (not all envs have it).
  if (!window.MapService || typeof window.MapService.open !== 'function') {
    if (typeof window.prompt === 'function') {
      var label = field === 'origin' ? 'Start point' : 'End point';
      var val = window.prompt(label + ' location');
      if (val) tdSetField(canvasEl, field, val);
    }
    return;
  }
  // Set the on-close callback: when the user closes the map, reverse-
  // geocode the center coordinates and populate the field.
  window.__mapViewOnClose = function (center) {
    if (!center || typeof center.lat !== 'number' || typeof center.lon !== 'number') return;
    if (window.API && typeof window.API.rpc === 'function') {
      window.cachedRpc('reverseGeocode', { lat: center.lat, lon: center.lon }, { ttl: 21600 })
        .then(function (name) {
          if (name && typeof name === 'string') {
            tdSetField(canvasEl, field, name);
          } else {
            tdSetField(canvasEl, field, center.lat.toFixed(4) + ', ' + center.lon.toFixed(4));
          }
        })
        .catch(function () {
          tdSetField(canvasEl, field, center.lat.toFixed(4) + ', ' + center.lon.toFixed(4));
        });
    } else {
      tdSetField(canvasEl, field, center.lat.toFixed(4) + ', ' + center.lon.toFixed(4));
    }
  };
  // Open MapView in single-point mode. Use the user's home location from
  // localStorage as the initial center; fall back to central Europe if
  // no home is set (the user will pan/zoom from there).
  var defaultLat = 48, defaultLon = 2;
  try {
    var homeRaw = window.localStorage && window.localStorage.getItem('user_location_coords');
    if (homeRaw) {
      var home = JSON.parse(homeRaw);
      if (home && typeof home.lat === 'number' && typeof home.lon === 'number') {
        defaultLat = home.lat;
        defaultLon = home.lon;
      }
    }
  } catch (_) { /* blocked localStorage — use hardcoded default */ }
  window.MapService.open({ mode: 'single', lat: defaultLat, lon: defaultLon, name: 'Pick your ' + (field === 'origin' ? 'origin' : 'destination') + ' on the map, then close' });
  // P5.6 guard: if the map modal didn't open (pro gate blocked, error),
  // clear the callback so it doesn't leak to the next MapView session.
  // Schedule the check after the current tick so async opens can settle.
  setTimeout(function () {
    var modalEl = document.getElementById('map-view-modal');
    if (!modalEl || modalEl.classList.contains('hidden')) {
      window.__mapViewOnClose = null;
    }
  }, 500);
}

/**
 * Open the saved-location picker. The DialogSavedLocation flow is a
 * GAS HtmlService dialog — it opens via the legacy modal stack, not the
 * new shared-modal. For the new shell, show a toast directing users to
 * Preferences → Favourites until the dialog is ported to the shell.
 */
/**
 * Load the most recent draft from localStorage and populate the form
 * without a full re-mount. Updates state + individual form elements.
 * Mirrors the DashboardView Resume button logic (P2.10).
 */
function tdLoadMostRecentDraft(canvasEl) {
  if (!canvasEl || typeof window === 'undefined') return;
  try {
    var raw = window.localStorage && window.localStorage.getItem(DESIGNER_DRAFT_KEY);
    if (!raw) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('No saved draft found. Fill out the form to create one!', 'info');
      }
      return;
    }
    var draft = JSON.parse(raw);
    var st = tdGetState();
    st.origin = draft.origin || '';
    st.originName = draft.originName || '';
    st.destination = draft.destination || '';
    st.destinationName = draft.destinationName || '';
    // The What section always starts fresh (user request) — activity and
    // intensity are intentionally NOT restored from the draft; the mount
    // seeded a blank activity instead of a forced 'walk' default.
    st.crew = draft.crew || '';
    st.startDate = draft.startDate || '';
    st.durationDays = typeof draft.durationDays === 'number' ? draft.durationDays : 4;
    st.forecastSource = 'live';

    // Update individual form elements without a full re-mount.
    // Reuse existing helpers to avoid duplication.
    if (st.origin) tdSetField(canvasEl, 'origin', st.origin);
    if (st.destination) tdSetField(canvasEl, 'destination', st.destination);
    tdRestoreRadioGroup(canvasEl, '#td-activity-grid .td-activity-opt', 'data-activity', st.activity);
    tdHydrateCustomPack(canvasEl, st);
    tdRenderCrewMembers(canvasEl);
    // Duration — reuse tdSetDuration (P5.0 dedup: was inline dup). The
    // inline canonical pickers re-seed themselves on open.
    tdSetDuration(canvasEl, st.durationDays);
    // Always-LIVE weather service.
    tdSetWeatherService('live');
    // Completion refresh. Suppress the amber flash — a restored draft is
    // prefilling, not a manual edit.
    tdSuppressFlash = true;
    tdRefreshCompletion(canvasEl, st);
    tdSuppressFlash = false;
    tdScheduleInspectorRefresh(canvasEl);
    // Preset-first: a resumed draft is in-progress work — expand the
    // roadmap sections so the form is visible (no fill path may leave
    // the form collapsed on a draft resume).
    tdSetStartingPoint(canvasEl, true, { expand: TD_FORM_SECTION_IDS.slice() });

    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('Draft loaded: ' + (st.origin || 'Unnamed trip') + ' (' + st.durationDays + 'd)', 'success');
    }
  } catch (_) {
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('Failed to load draft (it may be corrupt).', 'error');
    }
  }
}

/**
 * Inspiration → "Create plan" prefill (user request): the Inspiration
 * widget writes a draft (destination/origin/activity/distance/duration/
 * tripName) to DESIGNER_DRAFT_KEY and sets window.__tdInspirationDraft
 * before flipping to 'designing'. The mount calls this AFTER its
 * What-fresh clear so the inspiration activity survives. Unlike Resume
 * (which keeps What blank by design), this flow restores the full draft —
 * the user explicitly picked a suggested trip to plan.
 */
function tdHydrateInspirationDraft(canvasEl) {
  if (!canvasEl || typeof window === 'undefined' || !window.localStorage) return;
  var raw = window.localStorage.getItem(DESIGNER_DRAFT_KEY);
  if (!raw) return;
  var draft;
  try { draft = JSON.parse(raw); } catch (_) { return; }
  if (!draft || typeof draft !== 'object') return;
  var st = tdGetState();

  // Where — origin/destination pills (same helpers as the draft resume).
  if (draft.origin) {
    st.origin = draft.origin;
    st.originName = draft.originName || draft.origin;
    tdSetField(canvasEl, 'origin', st.origin);
  }
  if (draft.destination) {
    st.destination = draft.destination;
    st.destinationName = draft.destinationName || draft.destination;
    tdSetField(canvasEl, 'destination', st.destination);
  }

  // What — map the display-name activity to a canonical designer id.
  // Intensity is DERIVED from the canonical activity (walk→low, hike→mod,
  // run/cycle→high) so the restored selection matches the app's model —
  // the widget's generic 'mod' default is not authoritative.
  var actId = tdMapInspirationActivity(draft.activity);
  if (actId) {
    st.activity = actId;
    st.intensity = tdIntensityFor(actId);
    tdRestoreRadioGroup(canvasEl, '#td-activity-grid .td-activity-opt', 'data-activity', st.activity);
    tdHydrateCustomPack(canvasEl, st);
  }

  // When — duration (chips + state via the canonical setter).
  if (typeof draft.durationDays === 'number') {
    tdSetDuration(canvasEl, draft.durationDays);
  }

  // Details — distance + trip name.
  if (typeof draft.estimatedDistance === 'number' && draft.estimatedDistance > 0) {
    st.distance = draft.estimatedDistance;
    tdSetDistanceValue(canvasEl, st.distance);
  }
  if (draft.tripName) {
    st.tripName = draft.tripName;
    var nameInput = canvasEl.querySelector('#td-trip-name');
    if (nameInput) nameInput.value = draft.tripName;
  }

  // Completion refresh. Suppress the amber flash — a prefill is not a
  // manual edit (same as the draft resume path).
  tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, st);
  tdSuppressFlash = false;
  tdScheduleInspectorRefresh(canvasEl);
  // Preset-first: a prefilled trip is in-progress work — expand the
  // roadmap sections so the form is visible.
  tdSetStartingPoint(canvasEl, true, { expand: TD_FORM_SECTION_IDS.slice() });
}

/**
 * Active Trip → "← Trip Designer" edit flow: the AT view sets
 * window.__tdEditActivePending before flipping to 'designing'. Restores
 * the FULL deployed draft — INCLUDING the What/activity selection —
 * because the user is editing an existing trip, not planning a new one
 * (Resume keeps What fresh by design). Runs after the mount's What-fresh
 * clear so the restored activity survives. Also swaps the deploy CTA to
 * an update action so CREATE TRIP reads as "Update and continue the trip".
 */
function tdHydrateEditDraft(canvasEl) {
  if (!canvasEl || typeof window === 'undefined' || !window.localStorage) return;
  var raw = window.localStorage.getItem(DESIGNER_DRAFT_KEY);
  if (!raw) {
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('No active trip found. Create a new trip to begin!', 'info');
    }
    return;
  }
  var draft;
  try { draft = JSON.parse(raw); } catch (_) { return; }
  if (!draft || typeof draft !== 'object') return;
  var st = tdGetState();

  // Where — origin/destination pills (same helpers as the draft resume).
  if (draft.origin) {
    st.origin = draft.origin;
    tdSetField(canvasEl, 'origin', st.origin);
    // tdSetField clobbers originName to the raw value for a plain name —
    // restore the draft's display name so the round-trip preserves it.
    st.originName = draft.originName || st.origin;
  }
  if (draft.destination) {
    st.destination = draft.destination;
    tdSetField(canvasEl, 'destination', st.destination);
    st.destinationName = draft.destinationName || st.destination;
  }
  // Loaded-route reference rides along so a re-save preserves it and the
  // active-trip map attribution survives an edit round-trip.
  st.destinations = draft.destinations || [];
  st.routeId = draft.routeId || '';
  st.routeName = draft.routeName || '';

  // What — the deployed draft stores CANONICAL designer activity ids (the
  // designer's own createHandler writes state.activity), so restore
  // directly; intensity follows the canonical mapping when absent.
  if (draft.activity) {
    st.activity = draft.activity;
    st.intensity = draft.intensity || tdIntensityFor(draft.activity);
    st.customActivityName = draft.customActivityName || '';
    st.customIntensity = draft.customIntensity || '';
    tdRestoreRadioGroup(canvasEl, '#td-activity-grid .td-activity-opt', 'data-activity', st.activity);
    tdHydrateCustomPack(canvasEl, st);
  }

  // Who — crew sidecar.
  st.crew = draft.crew || '';
  tdRenderCrewMembers(canvasEl);

  // When — duration + start date (canonical pickers re-seed on open).
  if (typeof draft.durationDays === 'number') {
    tdSetDuration(canvasEl, draft.durationDays);
  }
  st.startDate = draft.startDate || '';

  // Details — distance + trip name + notes.
  if (typeof draft.distance === 'number' && draft.distance > 0) {
    st.distance = draft.distance;
    tdSetDistanceValue(canvasEl, st.distance);
  }
  if (draft.tripName) {
    st.tripName = draft.tripName;
    var nameInput = canvasEl.querySelector('#td-trip-name');
    if (nameInput) nameInput.value = draft.tripName;
  }
  if (draft.notes) {
    st.notes = draft.notes;
    var notesInput = canvasEl.querySelector('#td-notes');
    if (notesInput) notesInput.value = draft.notes;
  }

  // Weather — always LIVE.
  st.forecastSource = 'live';
  tdSetWeatherService('live');

  // Deploy CTA becomes an update action for an existing trip.
  var deployBtn = canvasEl.querySelector('#td-btn-deploy-sticky');
  if (deployBtn) {
    deployBtn.textContent = tdResolveBadgeText('designer.action.updateAndContinue',
      '📝 UPDATE AND CONTINUE TRIP');
    deployBtn.setAttribute('data-i18n', 'designer.action.updateAndContinue');
  }

  // Completion refresh. Suppress the amber flash — an edit prefill is not
  // a manual edit (same as the draft resume path).
  tdSuppressFlash = true;
  tdRefreshCompletion(canvasEl, st);
  tdSuppressFlash = false;
  tdScheduleInspectorRefresh(canvasEl);
  // Preset-first: an edited trip is in-progress work — expand the roadmap
  // sections so the form is visible.
  tdSetStartingPoint(canvasEl, true, { expand: TD_FORM_SECTION_IDS.slice() });

  if (typeof window.globalShowToast === 'function') {
    var editName = draft.tripName || draft.originName || draft.origin || 'your trip';
    window.globalShowToast('Editing: ' + editName + ' — update and continue', 'success');
  }
}

/** Map an Inspiration display-name activity to a designer canonical id. */
function tdMapInspirationActivity(label) {
  if (!label) return '';
  var s = String(label).toLowerCase();
  if (s.indexOf('hike') !== -1 || s.indexOf('trek') !== -1) return 'hike';
  if (s.indexOf('walk') !== -1) return 'walk';
  if (s.indexOf('run') !== -1 || s.indexOf('jog') !== -1) return 'run';
  if (s.indexOf('cycl') !== -1 || s.indexOf('bike') !== -1) return 'cycle';
  return '';
}

/** Restore a radio-group selection (activity, crew, forecast). */// Reveal/hide the Custom input pack + populate the name/intensity
// fields when a draft with activity === 'custom' is hydrated. Mirrors
// the click-time behavior in tdWireWhat so reopening a saved draft
// doesn't leave the pack hidden or the inputs blank.
function tdHydrateCustomPack(canvasEl, state) {
  if (!canvasEl) return;
  var pack = canvasEl.querySelector('#td-custom-pack');
  var nameInput = canvasEl.querySelector('#td-custom-name');
  var intensitySeg = canvasEl.querySelector('#td-custom-intensity');
  var isCustom = state && state.activity === 'custom';
  if (pack) {
    pack.hidden = !isCustom;
  }
  if (!isCustom) return;
  if (nameInput) nameInput.value = state.customActivityName || '';
  if (intensitySeg && state.customIntensity) {
    var opts = intensitySeg.querySelectorAll('.td-int-opt');
    for (var io = 0; io < opts.length; io++) {
      var match = opts[io].getAttribute('data-intensity') === state.customIntensity;
      opts[io].classList.toggle('active', match);
      opts[io].setAttribute('aria-checked', String(match));
    }
  }
}

function tdRestoreRadioGroup(canvasEl, selector, attr, value) {
  if (!value || !canvasEl) return;
  var opts = canvasEl.querySelectorAll(selector);
  if (!opts || !opts.length) return;
  for (var i = 0; i < opts.length; i++) {
    var opt = opts[i];
    if (!opt || !opt.getAttribute) continue;
    var v = opt.getAttribute(attr);
    opt.setAttribute('aria-checked', v === value ? 'true' : 'false');
  }
}

// P5.0: tdUpdateFieldDisplay and tdUpdateDurationDisplay removed —
// tdSetField and tdSetDuration already handle the same logic.

// ─── Unmount ────────────────────────────────────────────────────────────────

function globalUnmountTripDesignerView(canvasEl) {
  if (!canvasEl) return;
  // Stop the departure countdown ticker (browser-only interval).
  tdStopDepartureTicker();
  // Release the canonical location picker instance (rescues the shared map
  // modal) if the drawer is open when the view unmounts.
  if (_tdPickerApi && typeof _tdPickerApi.destroy === 'function') {
    try { _tdPickerApi.destroy(); } catch (_) {}
    _tdPickerApi = null;
  }
  // Unsubscribe state change listener.
  if (canvasEl._tdStateUnsub) {
    try { canvasEl._tdStateUnsub(); } catch (_) {}
    canvasEl._tdStateUnsub = null;
  }
  // Release the roadmap-spine ResizeObserver so it can't fire against a
  // torn-down view.
  if (canvasEl._tdSpineObserver) {
    try { canvasEl._tdSpineObserver.disconnect(); } catch (_) {}
    canvasEl._tdSpineObserver = null;
  }
  // Clear the pending entry-attention timer — a stray flash must never
  // fire against a torn-down view (or a different one).
  if (canvasEl._tdEntryFlashTimer) {
    try { clearTimeout(canvasEl._tdEntryFlashTimer); } catch (_) {}
    canvasEl._tdEntryFlashTimer = null;
  }
  // Clear the pending gate-hint auto-dismiss timer — a stray dismissal
  // must never fire against a torn-down view (or a different one).
  if (canvasEl._tdGateHintTimer) {
    try { clearTimeout(canvasEl._tdGateHintTimer); } catch (_) {}
    canvasEl._tdGateHintTimer = null;
  }
  // Clear pending section-toggle settle timers — a stray scroll restore
  // must never fire against a torn-down view (or a different one).
  var toggleSections = canvasEl.querySelectorAll('.td-form-section');
  for (var ts = 0; ts < toggleSections.length; ts++) {
    if (toggleSections[ts] && toggleSections[ts]._tdToggleTimer) {
      try { clearTimeout(toggleSections[ts]._tdToggleTimer); } catch (_) {}
      toggleSections[ts]._tdToggleTimer = null;
    }
  }
  // Release the plugin re-sync hooks (storage listener + globalApplyPlugins
  // wrap) so they can't fire against a torn-down view.
  if (canvasEl._tdPluginStorageListener && typeof window !== 'undefined') {
    try { window.removeEventListener('storage', canvasEl._tdPluginStorageListener); } catch (_) {}
    canvasEl._tdPluginStorageListener = null;
  }
  if (canvasEl._tdApplyPluginsWrap && typeof window !== 'undefined') {
    try {
      if (window.globalApplyPlugins === canvasEl._tdApplyPluginsWrap.wrapped) {
        window.globalApplyPlugins = canvasEl._tdApplyPluginsWrap.original;
      }
    } catch (_) {}
    canvasEl._tdApplyPluginsWrap = null;
  }
  // Release the popover dismissal document listeners.
  tdUnwireRangePicker(canvasEl);
  canvasEl.innerHTML = '';
  // T.8/T.9: destroy Leaflet map instances before clearing DOM.
  try {
    var mapContainers = canvasEl.querySelectorAll(".td-insp-map");
    for (var mi = 0; mi < mapContainers.length; mi++) {
      if (mapContainers[mi]._leafletMap) {
        mapContainers[mi]._leafletMap.remove();
        mapContainers[mi]._leafletMap = null;
        mapContainers[mi]._leafletMarker = null;
      }
    }
    // Loaded-route host map (canvas-side real preview) lives on the host
    // element, not the .td-insp-map container — destroy it too.
    var routeHost = canvasEl.querySelector('#td-canvas-leaflet-host');
    if (routeHost && routeHost._tdLeafletMap) {
      routeHost._tdLeafletMap.remove();
      routeHost._tdLeafletMap = null;
      routeHost._tdLeafletPolyline = null;
      routeHost._tdLeafletMarkers = null;
    }
  } catch (_) {}
  // P3.2: Close the inspector when the view unmounts.
  tdInspectorClose();
  // Restore the left sidebar rail.
  var shellRail = document.getElementById('shell-rail');
  if (shellRail) shellRail.style.display = '';
  // Clear shared state via the store (resets _raw, drops stale Proxy).
  try { tdStateStore.reset(); } catch (_) { /* best-effort */ }
}

// ─── Auto-registration ──────────────────────────────────────────────────────

if (typeof window !== 'undefined') {
  // Expose the mount contract on window for the shell bootstrap + tests.
  window.globalMountTripDesignerView = globalMountTripDesignerView;
  window.globalUnmountTripDesignerView = globalUnmountTripDesignerView;
  window.globalApplyTripDesignerI18n = tdApplyI18n;
  window.__tripDesignerReady = true;

  // T.12 — Public API surface for the canvas-header Reset CTA. Other
  // callers (shell menus, settings, journal "start fresh" actions) can
  // invoke window.TripDesignerView.resetDraft(canvasEl) without going
  // through the 2-step confirm UX.
  if (typeof window.TripDesignerView !== 'object' || window.TripDesignerView === null) {
    window.TripDesignerView = {};
  }
  window.TripDesignerView.resetDraft = resetDraft;
  // T.12b — Custom activity definition (user preference): persists across
  // Reset/new trips; only editable via the ✏️ Custom pack panel.
  window.TripDesignerView.renderCustomActivityOpt = tdRenderCustomActivityOpt;
  window.TripDesignerView.applyCustomActivity = tdApplyCustomActivity;

  // Environment Preview helpers (v2 Conditions card) — exposed on window
  // so the generated bundle can call them from classic script context.
  window.tdRefreshEnvironmentPreview = tdRefreshEnvironmentPreview;
  window.tdEnvRenderDayStrip = tdEnvRenderDayStrip;
  window.tdEnvRenderBestTimes = tdEnvRenderBestTimes;
  window.tdEnvRenderFreshness = tdEnvRenderFreshness;
  window.tdEnvRenderLocationSelector = tdEnvRenderLocationSelector;
  window.tdEnvRenderRisks = tdEnvRenderRisks;
  window.tdWireEnvRefresh = tdWireEnvRefresh;
  window.tdEnvComputeBestTimes = tdEnvComputeBestTimes;
  window.tdEnvGradeValue = tdEnvGradeValue;
  window.tdEnvDeriveRisks = tdEnvDeriveRisks;
  window.tdEnvPreviewDate = tdEnvPreviewDate;
  window.tdEnvSelectedLocKey = tdEnvSelectedLocKey;
  window.tdEnvSelectedLocLabel = tdEnvSelectedLocLabel;
  window.tdEnvLocPayload = tdEnvLocPayload;
  window.tdEnvLocOptions = tdEnvLocOptions;
  window.tdEnvHasForecastFor = tdEnvHasForecastFor;
  window.tdComputeSunTimes = tdComputeSunTimes;
  window.tdRemainingDaylightMinutes = tdRemainingDaylightMinutes;
  window.tdFormatRemainingDaylight = tdFormatRemainingDaylight;
  window.tdDarknessRemainingMinutes = tdDarknessRemainingMinutes;
  window.tdFormatDarknessRemaining = tdFormatDarknessRemaining;
  window.tdWeatherLive = tdWeatherLive;
  window.tdResolveDemoWeather = tdResolveDemoWeather;
  window.tdI18nText = tdI18nText;
  window.tdRefreshWhenSummary = tdRefreshWhenSummary;
  window.tdFixPastStart = tdFixPastStart;

  // Reusable Conditions Preview component (window bridge): the full
  // designer Conditions Preview card, mounted into any slot. Used by the
  // Briefing panel (replaces its compact Start Conditions card) and by the
  // designer itself. The card is a clone of ENVIRONMENT_PREVIEW_TEMPLATE
  // with surface-unique IDs so a briefing instance never collides with the
  // designer's #td-canvas-env card in the same document. Collapse state
  // persists under the briefing's canonical td_br_conditions_visible key.
  window.ConditionsPreview = {
    BR_CONDITIONS_KEY: 'td_br_conditions_visible',
    /** Read the trip draft the briefing panel uses (same localStorage key). */
    _readDraft: function () {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return null;
        var raw = window.localStorage.getItem('td_shell_designer_draft');
        if (!raw) return null;
        var d = JSON.parse(raw);
        return (d && typeof d === 'object') ? d : null;
      } catch (_) { return null; }
    },
    /** Map the briefing draft + stored coords onto the designer state shape
     *  the render pipeline consumes (origin/start/destination + coords). */
    _deriveState: function () {
      // Prefer the live designer state when the designer is mounted (same
      // trip — the briefing and designer share the draft), else derive from
      // the draft + stored coords so the card still renders standalone.
      if (typeof window !== 'undefined' && typeof window.tdGetState === 'function') {
        try {
          var live = window.tdGetState();
          if (live && live.origin) return live;
        } catch (_) { /* fall through */ }
      }
      var d = this._readDraft() || {};
      var st = {
        origin: d.origin || null,
        originName: d.originName || d.origin || null,
        originLat: (typeof d.originLat === 'number') ? d.originLat : null,
        originLon: (typeof d.originLon === 'number') ? d.originLon : null,
        originObj: (d.originObj && typeof d.originObj.lat === 'number') ? d.originObj : null,
        destination: d.destination || null,
        destinationName: d.destinationName || d.destination || null,
        destinationLat: (typeof d.destinationLat === 'number') ? d.destinationLat : null,
        destinationLon: (typeof d.destinationLon === 'number') ? d.destinationLon : null,
        startDate: d.startDate || null,
        durationDays: (typeof d.durationDays === 'number') ? d.durationDays : null,
        envForecastLoc: d.envForecastLoc || null,
      };
      // Fall back to stored home coords when the draft has no origin coords.
      if ((st.originLat == null || st.originLon == null) && typeof window !== 'undefined' && window.localStorage) {
        try {
          var raw = window.localStorage.getItem('user_location_coords');
          var c = raw ? JSON.parse(raw) : null;
          if (c && typeof c.lat === 'number' && typeof c.lon === 'number' && !st.originLat && !st.originLon) {
            st.originLat = c.lat; st.originLon = c.lon;
          }
        } catch (_) {}
      }
      return st;
    },
    /** Mount (or re-render) the full Conditions Preview into slotEl. */
    mount: function (slotEl, opts) {
      if (!slotEl || typeof slotEl.querySelector !== 'function') return null;
      opts = opts || {};
      var state = opts.state || this._deriveState();
      if (!state || !state.origin) return null;

      var card = null;
      try {
        if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
          var host = document.createElement('div');
          host.innerHTML = ENVIRONMENT_PREVIEW_TEMPLATE;
          card = host.firstElementChild;
        }
      } catch (_) { /* fall through */ }
      if (!card) return null;

      // Surface-unique IDs so a mounted card never collides with the
      // designer's #td-canvas-env (or another surface's card) in the same
      // document. Callers pass opts.uid (e.g. the Forecast Full panel uses
      // 'td-forecast-env'); the briefing default keeps existing behavior.
      var uid = opts.uid || 'td-briefing-env';
      card.id = uid;
      var toggleHdr = card.querySelector('#td-env-head-toggle');
      if (toggleHdr) toggleHdr.setAttribute('aria-controls', 'td-env-content');

      var oldCard = slotEl.querySelector('.td-canvas-env-card, #td-canvas-env, [data-conditions-preview]');
      if (oldCard && oldCard.parentNode) oldCard.parentNode.replaceChild(card, oldCard);
      else slotEl.appendChild(card);

      // Full render pipeline — the same card-parameterized seam the
      // designer uses; renders sun, weather, freshness, best times, risks.
      var canvasRoot = (typeof document !== 'undefined') ? (document.getElementById('shell-canvas') || document.getElementById('td-canvas') || null) : null;
      tdRefreshEnvironmentPreview(canvasRoot, state, card);
      tdWireEnvRefresh(card);

      // Persisted collapse state (briefing's canonical key): a previously
      // collapsed card stays collapsed across refreshes.
      var collapsed = false;
      try {
        collapsed = (typeof window !== 'undefined' && window.localStorage &&
          window.localStorage.getItem(this.BR_CONDITIONS_KEY) === '0');
      } catch (_) {}
      if (collapsed && card.classList && !card.classList.contains('collapsed')) tdToggleEnvCard(card);
      else if (!collapsed && card.classList && card.classList.contains('collapsed')) tdToggleEnvCard(card);
      return card;
    },
  };

  // P2.10 PR-N: Trip Designer no longer hijacks the canvas slot. DashboardView
  // is the sole canvas owner. TripDesignerView listens for shellMode.onChange
  // ('designing') and mounts its content into #shell-canvas when that mode
  // fires (mirrors the ActiveTripView 'deployed' pattern). When mode changes
  // away from 'designing', the canvas + inspector are cleared.
  if (window.globalShellMode && typeof window.globalShellMode.onChange === 'function') {
    try {
      window.globalShellMode.onChange(function (mode) {
        if (mode === 'designing') {
          var canvasEl = (typeof document !== 'undefined') ? document.getElementById('shell-canvas') : null;
          if (canvasEl) globalMountTripDesignerView(canvasEl);
        } else {
            tdInspectorClose();
            var canvasClear = (typeof document !== 'undefined') ? document.getElementById('shell-canvas') : null;
            if (canvasClear) canvasClear.innerHTML = '';
            // Fresh-entry guarantee (user request): leaving the designer
            // resets the in-memory form state so the next visit starts
            // blank — the previous trip's values must not reappear like a
            // restored draft. Deliberate Resume (DashboardView populates
            // the singleton before mount) is unaffected. Draft auto-save
            // is disabled, so nothing is lost by this reset.
            try { tdStateStore.reset(); } catch (_) { /* best-effort */ }
            // P2.10: re-mount DashboardView when transitioning back to
            // dashboard mode. DashboardView only fires via the registry
            // at boot; without this explicit re-mount the canvas stays
            // blank after the Trip Designer is dismissed.
            if (mode === 'dashboard' && canvasClear && typeof window !== 'undefined' &&
                typeof window.globalMountDashboardView === 'function') {
              try { window.globalMountDashboardView(canvasClear); } catch (_) {}
            }

        }
      });
    } catch (_) { /* best-effort */ }
  }
}
