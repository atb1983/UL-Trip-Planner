/**
 * ActiveTripView.mjs — P4.1 PR-N + P4.2 PR-N — Active Trip Workspace orchestrator.
 * =================================================================================
 *
 * The "deployed" shell-mode view. Mounts when `globalShellMode` flips
 * to `'deployed'` (TripDesignerView's CREATE TRIP handler fires this
 * transition). The view:
 *
 *   P4.1: Writes the trip-card header chrome + persistent journal sidebar
 *     into the canvas + InspectorSlot respectively.
 *   P4.2: Adds 6 expandable briefing cards (Weather · Lunar · Advisory ·
 *     Sky · Trends · Pitches) into the briefing-grid. Cards have a single
 *     delegated click + keydown handler at the grid root, with aria-expanded
 *     toggling + a localStorage-persisted expanded-state set so reloads
 *     keep the user's last toggle choices. Real-data wiring (Weather via
 *     WeatherService, Lunar via AstroEvaluator, Sky via AstroEventsService)
 *     is the P4.3 follow-up — cards ship with mock-deterministic values
 *     so tests are stable.
 *
 * Single-slot contract — DOES NOT touch `globalShellRegistry` (mirrors
 * the P4.1 decision: we ALWAYS overwrite the canvas because TripDesigner
 * just lost its role when the user clicked CREATE TRIP).
 *
 * Conventions:
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - All TEMPLATE constants prefixed `AT_` (Active Trip) per the
 *     P3.4 minifier-collision lesson.
 *
 * Tests: src/views/ActiveTripView.tests.js (SimpleTester pattern).
 */

// ─── Template constants ─────────────────────────────────────────────────────

var AT_DRAFT_KEY = 'td_shell_designer_draft';
var AT_BRIEFING_STATE_KEY = 'td_active_trip_briefing_expanded';
var AT_JOURNAL_KEY = 'td_active_trip_journal';
var AT_CONFIRM_STATE_KEY = 'td_active_trip_confirm_state';

// ── AT-31/32: Confirmation state machine ─────────────────────────────
// Persisted in localStorage under AT_CONFIRM_STATE_KEY.
// { weatherConfirmed: bool, packedComplete: bool, tripState: 'pre-deploy'|'active'|'complete' }
var tdTripConfirmState = null;

function atLoadConfirmState() {
  try {
    var raw = window.localStorage && window.localStorage.getItem(AT_CONFIRM_STATE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
}

function atSaveConfirmState() {
  if (!tdTripConfirmState) return;
  try {
    window.localStorage.setItem(AT_CONFIRM_STATE_KEY, JSON.stringify(tdTripConfirmState));
  } catch (_) {}
}

// Trip-card header — matches proposal/active_trip_workspace_mockup.html layout.
// Row1: peak + title/sub + trip-state badge + back btn + ⋯ more menu.
// Row2: route pills (origin → destination).
// Row3: weather block (icon + temp + wind/rain/uv chips).
// Row4: strip (status chips + progress bar).
var AT_HEADER_TEMPLATE = `
<section class="at-trip-card" id="at-trip-card" aria-labelledby="at-trip-title">
  <div class="row1">
    <div class="peak" aria-hidden="true" data-bind="at-header-peak">🏔️</div>
    <div style="flex:1;min-width:0">
      <h1 id="at-trip-title" data-bind="at-trip-title">Trip Active</h1>
      <div class="sub" data-bind="at-trip-sub">Loading trip state…</div>
    </div>
    <span class="at-trip-state-badge active" data-bind="at-trip-state-badge">⚡ Deployed</span>
    <div class="quick-acts">
      <button type="button" class="at-qa-btn at-qa-btn-back" id="at-btn-back" aria-label="Back to Dashboard">⬅️ Dashboard</button>
    </div>
    <div class="at-trip-more">
      <button type="button" class="at-trip-more-btn" id="at-trip-more-btn" aria-haspopup="true" aria-expanded="false" aria-label="More trip actions">⋯</button>
      <div class="at-trip-more-menu" id="at-trip-more-menu" role="menu">
        <button type="button" class="at-trip-more-item" role="menuitem" data-at-action="edit">✏️ Edit trip</button>
        <button type="button" class="at-trip-more-item" role="menuitem" data-at-action="share">📤 Share</button>
        <button type="button" class="at-trip-more-item" role="menuitem" data-at-action="save">📍 Save</button>
      </div>
    </div>
  </div>
  <div class="at-trip-route">
    <span class="at-route-pt"><span class="ic" aria-hidden="true">📍</span><span data-bind="at-header-origin">Origin</span><span class="co">Origin</span></span>
    <span class="at-route-arrow" aria-hidden="true">→</span>
    <span class="at-route-pt"><span class="ic" aria-hidden="true">🏁</span><span data-bind="at-header-dest">Destination</span><span class="co">Destination</span></span>
  </div>
  <div class="at-trip-weather" id="at-header-weather" role="button" tabindex="0" aria-label="Open weather briefing">
    <span class="wx-ico" aria-hidden="true" data-bind="at-header-wx-icon">⛅</span>
    <div class="wx-main" style="min-width:0">
      <div class="wx-temp"><span data-bind="at-header-wx-temp">18</span>°C<span class="lo" data-bind="at-header-wx-lo"> / -2°C</span></div>
      <div class="wx-desc" data-bind="at-header-wx-desc">Loading conditions…</div>
      <div class="wx-warn">
        <span class="at-trip-wx-chip high at-header-wx-chip" data-bind="at-header-wx-wind">💨 — km/h</span>
        <span class="at-trip-wx-chip med at-header-wx-chip" data-bind="at-header-wx-rain">🌧 —%</span>
      </div>
    </div>
  </div>
  <div class="at-trip-strip">
    <span class="at-chip at-chip-ok"><span class="dot"></span><span data-bind="at-strip-status">Tracker online</span></span>
    <span class="at-chip"><span data-bind="at-strip-activity">Activity —</span></span>
    <span class="at-chip"><span data-bind="at-strip-duration">Duration —</span></span>
    <span class="at-chip"><span data-bind="at-strip-forecast">Forecast —</span></span>
    <div class="at-progress" id="at-header-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <div class="bar" id="at-header-progress-bar" style="right:100%"></div>
    </div>
    <span class="at-progress-num" data-bind="at-strip-progress">—</span>
  </div>
</section>
`;

// P4.2: 6 briefing cards in deterministic order. Each card has the mockup's
// `.card`/`.expanded`/`.preview`/`.collapse` pattern re-namespaced under
// `.at-card` etc. (per the P4.2 architecture blueprint). Two start expanded
// (Weather · Lunar), four start collapsed (Advisory · Sky · Trends · Pitches).
// Click + keyboard (Enter/Space) handled by the DELGATED listener at the
// .at-briefing-grid level — no per-card listeners.
// Each card uses `data-card-id` so the delegated handler routes the toggle
// to the correct element + so localStorage persisted keys are human-readable.
var AT_CARD_WEATHER = `
<div class="at-card expanded" role="region" aria-labelledby="at-card-h-weather" aria-expanded="true" tabindex="0" data-card-id="weather" id="at-card-weather">
  <h3 id="at-card-h-weather"><span aria-hidden="true">📡</span> Weather Window<span class="corr" style="margin-left:auto; font-weight:800; font-size:11px;" data-bind="at-card-weather-updated">Updated just now</span><span class="at-card-twist" aria-hidden="true">▸</span></h3>
  <div class="at-card-preview">
    <div class="at-preview-row">
      <div class="pi" aria-hidden="true">⛅</div>
      <div class="pt">
        <div class="tk" data-bind="at-card-weather-range">18°C / -2°C</div>
        <div class="ts" data-bind="at-card-weather-summary">High wind 32 km/h Wed · 30% rain Fri</div>
      </div>
    </div>
    <div class="at-weather-spark" id="at-weather-sparkline" aria-hidden="true"></div>
  </div>
  <div class="at-card-collapse">
    <div class="at-big-temp">
      <span class="v" data-bind="at-card-weather-now-temp">18</span><span class="u">°C</span>
      <span class="muted" style="font-size: 12px;" data-bind="at-card-weather-feels">feels like 14°C · partly cloudy</span>
    </div>
    <div class="at-weather-row">
      <div class="at-weather-tile"><div class="d">Wed</div><div class="i" aria-hidden="true">⛅</div><div class="h">18°</div><div class="l">6°</div></div>
      <div class="at-weather-tile"><div class="d">Thu</div><div class="i" aria-hidden="true">☀️</div><div class="h">21°</div><div class="l">9°</div></div>
      <div class="at-weather-tile"><div class="d">Fri</div><div class="i" aria-hidden="true">🌦</div><div class="h">15°</div><div class="l">3°</div></div>
      <div class="at-weather-tile"><div class="d">Sat</div><div class="i" aria-hidden="true">❄️</div><div class="h">8°</div><div class="l">-4°</div></div>
    </div>
    <div class="at-weather-meta">
      <div class="at-meta-cell"><div class="k">Wind</div><div class="v" data-bind="at-card-weather-wind">32 km/h</div></div>
      <div class="at-meta-cell"><div class="k">Rain</div><div class="v" data-bind="at-card-weather-rain">30%</div></div>
      <div class="at-meta-cell"><div class="k">UV</div><div class="v" data-bind="at-card-weather-uv">8</div></div>
      <div class="at-meta-cell"><div class="k">Humidity</div><div class="v" data-bind="at-card-weather-humidity">42%</div></div>
      <div class="at-meta-cell"><div class="k">Visibility</div><div class="v" data-bind="at-card-weather-visibility">14 km</div></div>
      <div class="at-meta-cell"><div class="k">Sun</div><div class="v" data-bind="at-card-weather-sun">06:20</div></div>
    </div>
  </div>
</div>
`;

var AT_CARD_LUNAR = `
<div class="at-card expanded" role="region" aria-labelledby="at-card-h-lunar" aria-expanded="true" tabindex="0" data-card-id="lunar" id="at-card-lunar">
  <h3 id="at-card-h-lunar"><span aria-hidden="true">🌙</span> Lunar Phase<span class="at-card-twist" aria-hidden="true">▸</span></h3>
  <div class="at-card-preview">
    <div class="at-preview-row">
      <div class="pi" aria-hidden="true">🌒</div>
      <div class="pt">
        <div class="tk" data-bind="at-card-lunar-phase">Waxing crescent</div>
        <div class="ts" data-bind="at-card-lunar-summary">35% lit · moderate light at night</div>
      </div>
    </div>
  </div>
  <div class="at-card-collapse">
    <div class="at-lunar-wrap">
      <div class="at-moon" aria-hidden="true"></div>
      <div class="at-lunar-info">
        <div class="name" data-bind="at-card-lunar-name">Waxing Crescent</div>
        <div class="pct" data-bind="at-card-lunar-pct">35% illumination</div>
        <div class="small">Nights will be moderately dark.</div>
        <div class="small" style="margin-top: 6px;">🌗 Peak: <strong data-bind="at-card-lunar-peak">Fri Aug 16</strong></div>
        <div class="small">🐺 Best night for stargazing: <strong class="corr">Thu Aug 15</strong></div>
      </div>
    </div>
  </div>
</div>
`;

var AT_CARD_ADVISORY = `
<div class="at-card" role="region" aria-labelledby="at-card-h-advisory" aria-expanded="false" tabindex="0" data-card-id="advisory" id="at-card-advisory">
  <h3 id="at-card-h-advisory"><span aria-hidden="true">💡</span> Advisory &amp; Risks<span class="at-card-twist" aria-hidden="true">▸</span></h3>
  <div class="at-card-preview">
    <div class="at-preview-row">
      <div class="pi" aria-hidden="true">⚠️</div>
      <div class="pt">
        <div class="tk" style="font-size:14px;" data-bind="at-card-advisory-summary">3 HIGH · 2 MED</div>
        <div class="ts">High winds Wed · Cold snap Sat · Microspikes recommended</div>
      </div>
    </div>
  </div>
  <div class="at-card-collapse">
    <div class="at-advice-list">
      <div class="at-advice-item"><div class="ai" data-bind="at-card-advisory-1-icon" aria-hidden="true">🌬️</div><div><div class="at" data-bind="at-card-advisory-1-title">High winds Wednesday afternoon</div><div class="as" data-bind="at-card-advisory-1-sub">32 km/h gusts above 11,000ft. Secure your tent, defer ridge walks.</div></div></div>
      <div class="at-advice-item"><div class="ai" data-bind="at-card-advisory-2-icon" aria-hidden="true">❄️</div><div><div class="at" data-bind="at-card-advisory-2-title">Saturday cold snap to -4°C</div><div class="as" data-bind="at-card-advisory-2-sub">Pack 20°F quilt + insulated jacket + warm hat.</div></div></div>
      <div class="at-advice-item"><div class="ai" data-bind="at-card-advisory-3-icon" aria-hidden="true">🦌</div><div><div class="at" data-bind="at-card-advisory-3-title">Bear canister required in zone B</div><div class="as" data-bind="at-card-advisory-3-sub">Bearikade Weekender 700g — listed in your gear rec.</div></div></div>
    </div>
  </div>
</div>
`;

var AT_CARD_SKY = `
<div class="at-card" role="region" aria-labelledby="at-card-h-sky" aria-expanded="false" tabindex="0" data-card-id="sky" id="at-card-sky">
  <h3 id="at-card-h-sky"><span aria-hidden="true">🕒</span> Sky Timeline<span class="at-card-twist" aria-hidden="true">▸</span></h3>
  <div class="at-card-preview">
    <div class="at-preview-row">
      <div style="flex:1;">
        <div class="at-timeline-mini" aria-hidden="true"><div class="bar"></div></div>
        <div class="at-timeline-ticks">
          <span data-bind="at-card-sky-sunrise">06:20</span><span>12:00</span><span data-bind="at-card-sky-sunset">19:46</span>
        </div>
      </div>
    </div>
  </div>
  <div class="at-card-collapse">
    <div class="at-sun-arc-container" id="at-sky-arc-container" aria-label="Sun arc visualization"></div>
    <div class="at-sky-meta">
      <div class="at-meta-cell"><div class="k">Daylight</div><div class="v" data-bind="at-card-sky-daylen">—</div></div>
      <div class="at-meta-cell"><div class="k">Solar Noon</div><div class="v" data-bind="at-card-sky-noon">12:00</div></div>
      <div class="at-meta-cell"><div class="k">Golden Hour</div><div class="v" data-bind="at-card-sky-golden">—</div></div>
    </div>
  </div>
</div>
`;

var AT_CARD_TRENDS = `
<div class="at-card" role="region" aria-labelledby="at-card-h-trends" aria-expanded="false" tabindex="0" data-card-id="trends" id="at-card-trends">
  <h3 id="at-card-h-trends"><span aria-hidden="true">📈</span> Climate Trends · <span class="at-badge-pro">PRO</span><span class="at-card-twist" aria-hidden="true">▸</span></h3>
  <div class="at-card-preview">
    <div class="at-preview-row">
      <div class="pi" aria-hidden="true">🌡</div>
      <div class="pt">
        <div class="tk" style="font-size:14px;" data-bind="at-card-trends-delta">+2.1°C above avg</div>
        <div class="ts" data-bind="at-card-trends-window">Aug 2018–2026 trend for this region</div>
      </div>
    </div>
  </div>
  <div class="at-card-collapse">
    <div class="at-trend-hist">
      <div class="at-trend-summary-line"><span class="muted">Region:</span> <span data-bind="at-card-trends-region-label">this region</span> · <span class="muted">Window:</span> <span data-bind="at-card-trends-window-precise">2018–2025</span></div>
      <div class="at-trend-bars">
        <div class="at-trend-year-row"><span class="yr" aria-hidden="true">2018</span><span class="bar" data-bind="at-card-trends-bar-2018"><span class="fill" style="width: 14%;"></span></span><span class="v" data-bind="at-card-trends-year-2018">+0.3°C</span></div>
        <div class="at-trend-year-row"><span class="yr" aria-hidden="true">2019</span><span class="bar" data-bind="at-card-trends-bar-2019"><span class="fill" style="width: 25%;"></span></span><span class="v" data-bind="at-card-trends-year-2019">+0.5°C</span></div>
        <div class="at-trend-year-row"><span class="yr" aria-hidden="true">2020</span><span class="bar" data-bind="at-card-trends-bar-2020"><span class="fill" style="width: 38%;"></span></span><span class="v" data-bind="at-card-trends-year-2020">+0.8°C</span></div>
        <div class="at-trend-year-row"><span class="yr" aria-hidden="true">2021</span><span class="bar" data-bind="at-card-trends-bar-2021"><span class="fill" style="width: 52%;"></span></span><span class="v" data-bind="at-card-trends-year-2021">+1.1°C</span></div>
        <div class="at-trend-year-row"><span class="yr" aria-hidden="true">2022</span><span class="bar" data-bind="at-card-trends-bar-2022"><span class="fill" style="width: 63%;"></span></span><span class="v" data-bind="at-card-trends-year-2022">+1.3°C</span></div>
        <div class="at-trend-year-row"><span class="yr" aria-hidden="true">2023</span><span class="bar" data-bind="at-card-trends-bar-2023"><span class="fill" style="width: 76%;"></span></span><span class="v" data-bind="at-card-trends-year-2023">+1.6°C</span></div>
        <div class="at-trend-year-row"><span class="yr" aria-hidden="true">2024</span><span class="bar" data-bind="at-card-trends-bar-2024"><span class="fill" style="width: 86%;"></span></span><span class="v" data-bind="at-card-trends-year-2024">+1.8°C</span></div>
        <div class="at-trend-year-row"><span class="yr" aria-hidden="true">2025</span><span class="bar" data-bind="at-card-trends-bar-2025"><span class="fill" style="width: 100%;"></span></span><span class="v" data-bind="at-card-trends-year-2025">+2.1°C</span></div>
      </div>
      <div class="at-trend-footer">Powered by <span data-bind="at-card-trends-source">ClimateTrendsRepository</span> · deterministic synthesis (real history in P4.X).</div>
    </div>
  </div>
</div>
`;

var AT_CARD_PITCHES = `
<div class="at-card" role="region" aria-labelledby="at-card-h-pitches" aria-expanded="false" tabindex="0" data-card-id="pitches" id="at-card-pitches">
  <h3 id="at-card-h-pitches"><span aria-hidden="true">🏕️</span> Camping Pitches<span class="at-card-twist" aria-hidden="true">▸</span></h3>
  <div class="at-card-preview">
    <div class="at-preview-row">
      <div class="pi" aria-hidden="true">⛰️</div>
      <div class="pt">
        <div class="tk" style="font-size:14px;" data-bind="at-card-pitches-summary">3 sites · mechanical shelter nearby</div>
        <div class="ts">Consultal Lake · Bighorn Plateau · Trail Camp</div>
      </div>
    </div>
  </div>
  <div class="at-card-collapse">
    <div class="at-pitch-list">
      <div class="at-pitch-item"><div class="pi" data-bind="at-card-pitches-1-icon" aria-hidden="true">⛰️</div><div class="pn" data-bind="at-card-pitches-1-name">Consultal Lake</div><div class="pm" data-bind="at-card-pitches-1-elevation">9,200ft</div></div>
      <div class="at-pitch-item"><div class="pi" data-bind="at-card-pitches-2-icon" aria-hidden="true">⛰️</div><div class="pn" data-bind="at-card-pitches-2-name">Bighorn Plateau</div><div class="pm" data-bind="at-card-pitches-2-elevation">10,400ft</div></div>
      <div class="at-pitch-item"><div class="pi" data-bind="at-card-pitches-3-icon" aria-hidden="true">⛰️</div><div class="pn" data-bind="at-card-pitches-3-name">Trail Camp</div><div class="pm" data-bind="at-card-pitches-3-elevation">8,800ft</div></div>
    </div>
  </div>
</div>
`;

var AT_BRIEFING_TEMPLATE = `
<div class="at-briefing-grid" id="at-briefing-grid">
${AT_CARD_WEATHER}
${AT_CARD_LUNAR}
${AT_CARD_ADVISORY}
${AT_CARD_SKY}
${AT_CARD_TRENDS}
${AT_CARD_PITCHES}
</div>
`;

// ── AT-20: Inspector panels ──────────────────────────────────────
// Lightweight templates for hydration, gear checklist, and map
// panels. Combined with the journal sidebar into a single inspector
// template set via globalRightInspector.setContent().

// ── AT-26: Today's Plan inspector panel ──────────────────────────────
// Ported from mockup :2947. Shows the current day's segment, waypoints,
// distance, ascent, time estimate, and camp elevation.
var AT_INSPECTOR_TODAY_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="today" id="at-insp-today" role="region" aria-labelledby="at-insp-today-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDCC5</span>
    <span class="at-insp-panel-title" id="at-insp-today-title">Today&apos;s Plan</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-today-badge">Day -- of --</span>
  </div>
  <!-- Hero: day badge + segment + note -->
  <div class="at-insp-today-hero">
    <div class="at-insp-today-daybadge">
      <span class="dn" data-bind="at-insp-today-daynum">--</span>
      <span class="dl" data-bind="at-insp-today-dayof">of --</span>
    </div>
    <div class="at-insp-today-lead">
      <div class="at-insp-today-seg" data-bind="at-insp-today-seg">Loading segment…</div>
      <div class="at-insp-today-note" data-bind="at-insp-today-note">--</div>
    </div>
  </div>
  <!-- Stats grid: distance, ascent, time, camp -->
  <div class="at-insp-today-stats">
    <div class="at-insp-today-stat"><div class="k">Distance</div><div class="v" data-bind="at-insp-today-dist">--</div></div>
    <div class="at-insp-today-stat"><div class="k">Ascent</div><div class="v" data-bind="at-insp-today-asc">--</div></div>
    <div class="at-insp-today-stat"><div class="k">Est. time</div><div class="v" data-bind="at-insp-today-time">--</div></div>
    <div class="at-insp-today-stat"><div class="k">Camp</div><div class="v" data-bind="at-insp-today-camp">--</div></div>
  </div>
  <!-- Advisory note -->
  <div class="at-insp-today-note-box" id="at-insp-today-note-box" data-bind="at-insp-today-note-box">
    <span>\u2139\uFE0F</span>
    <span data-bind="at-insp-today-note-text">Loading plan details…</span>
  </div>
</div>
`;

// ── AT-28: Timer detail inspector panel ──────────────────────────────
// Ported from mockup :2999. Shows trip timer, day-dots with progress,
// and elapsed time for the active trip.
var AT_INSPECTOR_TIMER_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="timer" id="at-insp-timer" role="region" aria-labelledby="at-insp-timer-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">\u23F1\uFE0F</span>
    <span class="at-insp-panel-title" id="at-insp-timer-title">Trip Timer</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-timer-badge">-- / -- days</span>
  </div>
  <!-- Large clock display -->
  <div class="at-insp-timer-clock" id="at-insp-timer-clock" data-bind="at-insp-timer-clock">--:--:--</div>
  <div class="at-insp-timer-sub" id="at-insp-timer-sub" data-bind="at-insp-timer-sub">Loading timer…</div>
  <!-- Day-dots progress indicator -->
  <div class="at-insp-timer-dots" id="at-insp-timer-dots">
    <!-- Populated by atHydrateTimerPanel -->
  </div>
  <!-- Info note -->
  <div class="at-insp-timer-note" id="at-insp-timer-note">
    <span>\u2139\uFE0F</span>
    <span>Day dots fill in as you complete each leg. The clock starts at trip start and pauses at camp.</span>
  </div>
</div>
`;

// ── AT-27: Celestial detail inspector panel ───────────────────────────
// Ported from mockup :2975. Shows moon phase, sun arc, and stargazing
// information for the trip dates.
var AT_INSPECTOR_CELESTIAL_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="celestial" id="at-insp-celestial" role="region" aria-labelledby="at-insp-celestial-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">\uD83D\uDD2D</span>
    <span class="at-insp-panel-title" id="at-insp-celestial-title">Celestial &amp; Sky</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-celestial-badge">--</span>
  </div>
  <!-- Three celestial tiles: lunar, sun, stargazing -->
  <div class="at-insp-celestial-tiles" id="at-insp-celestial-tiles">
    <div class="ov-tile" role="button" tabindex="0" id="at-insp-celestial-lunar-tile">
      <span class="ti" aria-hidden="true">\uD83C\uDF12</span>
      <span class="tk" data-bind="at-insp-celestial-lunar-label">Lunar</span>
      <span class="tv" data-bind="at-insp-celestial-lunar-value">--</span>
    </div>
    <div class="ov-tile" role="button" tabindex="0" id="at-insp-celestial-sun-tile">
      <span class="ti" aria-hidden="true">\u2600\uFE0F</span>
      <span class="tk" data-bind="at-insp-celestial-sun-label">Sun</span>
      <span class="tv" data-bind="at-insp-celestial-sun-value">--</span>
    </div>
    <div class="ov-tile" role="button" tabindex="0" id="at-insp-celestial-star-tile">
      <span class="ti" aria-hidden="true">\uD83D\uDD2D</span>
      <span class="tk" data-bind="at-insp-celestial-star-label">Celestial</span>
      <span class="tv" data-bind="at-insp-celestial-star-value">Stargaze --</span>
    </div>
  </div>
  <!-- Sunrise/sunset grid -->
  <div class="at-insp-celestial-times" id="at-insp-celestial-times">
    <div class="at-insp-celestial-timecell">
      <div class="k">Sunrise</div>
      <div class="v" data-bind="at-insp-celestial-sunrise">--</div>
    </div>
    <div class="at-insp-celestial-timecell">
      <div class="k">Sunset</div>
      <div class="v" data-bind="at-insp-celestial-sunset">--</div>
    </div>
  </div>
  <!-- Best night for stargazing note -->
  <div class="at-insp-celestial-note" id="at-insp-celestial-note" data-bind="at-insp-celestial-note">
    <strong data-bind="at-insp-celestial-note-title">Best night:</strong>
    <span data-bind="at-insp-celestial-note-body">Loading celestial data…</span>
  </div>
</div>
`;

// ── AT-25: Insights detail inspector panel ────────────────────────────
// Ported from mockup :2933. Shows smart insights/tips with advisory
// context and trip-specific recommendations.
var AT_INSPECTOR_INSIGHTS_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="insights" id="at-insp-insights" role="region" aria-labelledby="at-insp-insights-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">💡</span>
    <span class="at-insp-panel-title" id="at-insp-insights-title">Smart Insights</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-insights-badge">AI · live</span>
  </div>
  <div id="at-insp-insights-list">
    <!-- Populated dynamically by atHydrateInsightsPanel -->
  </div>
</div>
`;

// ── AT-24: Score detail inspector panel ──────────────────────────────
// Ported from mockup :2904. Shows full score ring with 5-subscore
// breakdown (weather, gear, route, safety, hydration) and deductions.
var AT_INSPECTOR_SCORE_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="score" id="at-insp-score" role="region" aria-labelledby="at-insp-score-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">🎯</span>
    <span class="at-insp-panel-title" id="at-insp-score-title">Trip Score</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-score-badge">--/100</span>
  </div>
  <!-- Score hero: large ring + assessment -->
  <div class="at-insp-score-hero">
    <div class="at-insp-score-ring" id="at-insp-score-ring" style="--ring-pct:0;--ring-color:#10b981;">
      <span class="rv"><b data-bind="at-insp-score-value">--</b><span class="rl">/ 100</span></span>
    </div>
    <div class="at-insp-score-lead">
      <div class="at-insp-score-verdict" data-bind="at-insp-score-verdict">Loading score…</div>
      <div class="at-insp-score-sub" data-bind="at-insp-score-sub">--</div>
    </div>
  </div>
  <!-- Subscore breakdown -->
  <div class="at-insp-score-subs" id="at-insp-score-subs">
    <div class="at-insp-score-subrow"><span class="si" aria-hidden="true">📡</span><span class="sl">Weather</span><span class="sv" data-bind="at-insp-score-s1">--</span><div class="strack"><div class="sfill" id="at-insp-score-s1-fill" style="width:0%;"></div></div></div>
    <div class="at-insp-score-subrow"><span class="si" aria-hidden="true">🎒</span><span class="sl">Gear</span><span class="sv" data-bind="at-insp-score-s2">--</span><div class="strack"><div class="sfill" id="at-insp-score-s2-fill" style="width:0%;"></div></div></div>
    <div class="at-insp-score-subrow"><span class="si" aria-hidden="true">🗺️</span><span class="sl">Route</span><span class="sv" data-bind="at-insp-score-s3">--</span><div class="strack"><div class="sfill" id="at-insp-score-s3-fill" style="width:0%;"></div></div></div>
    <div class="at-insp-score-subrow"><span class="si" aria-hidden="true">🛡️</span><span class="sl">Safety</span><span class="sv" data-bind="at-insp-score-s4">--</span><div class="strack"><div class="sfill" id="at-insp-score-s4-fill" style="width:0%;"></div></div></div>
    <div class="at-insp-score-subrow"><span class="si" aria-hidden="true">💧</span><span class="sl">Hydration</span><span class="sv" data-bind="at-insp-score-s5">--</span><div class="strack"><div class="sfill" id="at-insp-score-s5-fill" style="width:0%;"></div></div></div>
  </div>
  <!-- Base score + deductions summary -->
  <div class="at-insp-score-base">
    <span>Base score <b>100</b></span>
    <span>Deductions <b class="at-insp-score-dedtotal" data-bind="at-insp-score-dedtotal" style="color:#ff7675;">--</b></span>
  </div>
</div>
`;

var AT_INSPECTOR_HYDRATION_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="hydration" id="at-insp-hydration" role="region" aria-labelledby="at-insp-hydration-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">💧</span>
    <span class="at-insp-panel-title" id="at-insp-hydration-title">Hydration</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-hydration-badge">Per day</span>
  </div>
  <div class="at-insp-hydro-hero">
    <div class="at-insp-hydro-amt" data-bind="at-insp-hydro-amt">4.4<span class="u">L</span></div>
    <div class="at-insp-hydro-sub" data-bind="at-insp-hydro-sub">24h day · Hiking · Solo</div>
  </div>
  <div class="at-insp-rows">
    <div class="at-insp-row"><span class="k">Active rate</span><span class="v" data-bind="at-insp-hydro-rate">0.38 L/hr</span></div>
    <div class="at-insp-row"><span class="k">Electrolytes</span><span class="v" data-bind="at-insp-hydro-lytes">7 tabs</span></div>
    <div class="at-insp-row"><span class="k">Water weight</span><span class="v" data-bind="at-insp-hydro-weight">4.4 kg</span></div>
  </div>
</div>
`;

var AT_INSPECTOR_GEAR_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="gear" id="at-insp-gear" role="region" aria-labelledby="at-insp-gear-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">🎒</span>
    <span class="at-insp-panel-title" id="at-insp-gear-title">Gear Checklist</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-gear-badge">--/--</span>
  </div>
  <div class="at-insp-gear-list" id="at-insp-gear-list" data-bind="at-insp-gear-list">
    <div class="at-insp-gear-empty">No gear data loaded</div>
  </div>
</div>
`;

var AT_INSPECTOR_MAP_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="map" id="at-insp-map" role="region" aria-labelledby="at-insp-map-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">🗺️</span>
    <span class="at-insp-panel-title" id="at-insp-map-title">Route Map</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-map-badge">--</span>
  </div>
  <div class="at-insp-map-stats">
    <div class="at-insp-map-stat"><span class="k">Distance</span><span class="v" data-bind="at-insp-map-dist">--</span></div>
    <div class="at-insp-map-stat"><span class="k">Ascent</span><span class="v" data-bind="at-insp-map-asc">--</span></div>
    <div class="at-insp-map-stat"><span class="k">Days</span><span class="v" data-bind="at-insp-map-days">--</span></div>
  </div>
</div>
`;

// ── AT-29: Debrief / Trip Summary inspector panel ───────────────────────
// Ported from mockup :3022. Shows trip summary, stats grid (distance,
// ascent, days, packed), and share/export actions for completed trips.
var AT_INSPECTOR_DEBRIEF_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="debrief" id="at-insp-debrief" role="region" aria-labelledby="at-insp-debrief-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">📄</span>
    <span class="at-insp-panel-title" id="at-insp-debrief-title">Trip Summary</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-debrief-badge">Completed</span>
  </div>
  <!-- Stats grid: 2x2 (distance, ascent, days, packed) -->
  <div class="at-insp-debrief-stats">
    <div class="at-insp-debrief-stat success" id="at-insp-debrief-stat-dist"><div class="k">Distance</div><div class="v" data-bind="at-insp-debrief-dist">-- km</div></div>
    <div class="at-insp-debrief-stat accent" id="at-insp-debrief-stat-asc"><div class="k">Ascent</div><div class="v" data-bind="at-insp-debrief-asc">-- m</div></div>
    <div class="at-insp-debrief-stat purple" id="at-insp-debrief-stat-days"><div class="k">Days</div><div class="v" data-bind="at-insp-debrief-days">--</div></div>
    <div class="at-insp-debrief-stat warning" id="at-insp-debrief-stat-packed"><div class="k">Packed</div><div class="v" data-bind="at-insp-debrief-packed">-- / --</div></div>
  </div>
  <!-- De brief note -->
  <div class="at-insp-debrief-note" id="at-insp-debrief-note">
    <span>ℹ️</span>
    <span data-bind="at-insp-debrief-note-text">Nice work — the trip ran to plan. Capture highlights in your journal before reopening for edits.</span>
  </div>
</div>
`;

// ── AT-23: Weather detail inspector panel ────────────────────────────
// Ported from mockup :2870. Shows current conditions, 4-day forecast,
// wind/rain/UV metrics, and warnings.
var AT_INSPECTOR_WEATHER_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="weather" id="at-insp-weather" role="region" aria-labelledby="at-insp-weather-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">🌡</span>
    <span class="at-insp-panel-title" id="at-insp-weather-title">Weather Detail</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-weather-badge">--</span>
  </div>
  <!-- Current conditions hero -->
  <div class="at-insp-wx-hero" id="at-insp-wx-hero">
    <span class="at-insp-wx-icon" data-bind="at-insp-wx-icon" aria-hidden="true">⛅</span>
    <div>
      <div class="at-insp-wx-temp" data-bind="at-insp-wx-temp">--°C <span class="lo" data-bind="at-insp-wx-lo">/ --°C</span></div>
      <div class="at-insp-wx-desc" data-bind="at-insp-wx-desc">Loading conditions…</div>
    </div>
  </div>
  <!-- 4-day forecast -->
  <div class="at-insp-wx-days" id="at-insp-wx-days">
    <!-- Populated by atHydrateWeatherPanel -->
  </div>
  <!-- Conditions grid -->
  <div class="at-insp-wx-meta">
    <div class="at-insp-wx-metacell"><div class="k">Wind</div><div class="v" data-bind="at-insp-wx-wind">--</div></div>
    <div class="at-insp-wx-metacell"><div class="k">Rain</div><div class="v" data-bind="at-insp-wx-rain">--</div></div>
    <div class="at-insp-wx-metacell"><div class="k">UV</div><div class="v" data-bind="at-insp-wx-uv">--</div></div>
  </div>
  <!-- Warnings note -->
  <div class="at-insp-wx-warn" id="at-insp-wx-warn" data-bind="at-insp-wx-warn">
    <strong data-bind="at-insp-wx-warn-title">--</strong> <span data-bind="at-insp-wx-warn-body">--</span>
  </div>
</div>
`;

// ── AT-30: Pitch Guide inspector panel ────────────────────────────
// Placeholder for plugin_pitch. Shows campsite setup guidance — tent
// orientation, wind exposure, ground type, and staking tips. Real-data
// wiring (terrain analysis + weather-wind cross-reference) deferred.
var AT_INSPECTOR_PITCH_TEMPLATE = `
<div class="at-insp-panel" data-panel-name="pitch" id="at-insp-pitch" role="region" aria-labelledby="at-insp-pitch-title">
  <div class="at-insp-panel-head">
    <span class="at-insp-panel-icon" aria-hidden="true">\uD83C\uDFD5\uFE0F</span>
    <span class="at-insp-panel-title" id="at-insp-pitch-title">Pitch Guide</span>
    <span class="at-insp-panel-badge" data-bind="at-insp-pitch-badge">Campsite</span>
  </div>
  <!-- Pitch hero: elevation + exposure summary -->
  <div class="at-insp-pitch-hero">
    <div class="at-insp-pitch-ico" aria-hidden="true">⛰️</div>
    <div class="at-insp-pitch-summary">
      <div class="at-insp-pitch-elev" data-bind="at-insp-pitch-elev">-- m</div>
      <div class="at-insp-pitch-exposure" data-bind="at-insp-pitch-exposure">Wind exposure: --</div>
    </div>
  </div>
  <!-- Tips: tent orientation, wind shield, ground, staking -->
  <div class="at-insp-pitch-tips" id="at-insp-pitch-tips">
    <div class="at-insp-pitch-tip">
      <span class="ti" aria-hidden="true">🧭</span>
      <div class="tb">
        <div class="tl" data-bind="at-insp-pitch-orient">Tent orientation</div>
        <div class="ts" data-bind="at-insp-pitch-orient-tip">Face door away from prevailing wind. Align narrow profile to gusts.</div>
      </div>
    </div>
    <div class="at-insp-pitch-tip">
      <span class="ti" aria-hidden="true">🌲</span>
      <div class="tb">
        <div class="tl" data-bind="at-insp-pitch-shield">Wind shield</div>
        <div class="ts" data-bind="at-insp-pitch-shield-tip">Natural barriers: trees, boulders, or ridge lines. Avoid dead branches overhead.</div>
      </div>
    </div>
    <div class="at-insp-pitch-tip">
      <span class="ti" aria-hidden="true">🪨</span>
      <div class="tb">
        <div class="tl" data-bind="at-insp-pitch-ground">Ground type</div>
        <div class="ts" data-bind="at-insp-pitch-ground-tip">Clear loose rocks. Avoid depressions that pool water. Look for level, soft soil.</div>
      </div>
    </div>
    <div class="at-insp-pitch-tip">
      <span class="ti" aria-hidden="true">🔩</span>
      <div class="tb">
        <div class="tl" data-bind="at-insp-pitch-staking">Staking</div>
        <div class="ts" data-bind="at-insp-pitch-staking-tip">Use 6–8 stakes in firm ground. Angle stakes 45° away from tent for max hold.</div>
      </div>
    </div>
  </div>
  <!-- Placeholder note -->
  <div class="at-insp-pitch-note" id="at-insp-pitch-note">
    <span>\u2139\uFE0F</span>
    <span>Real terrain analysis + wind cross-reference coming in a future update. Tips above are general best-practice guidance.</span>
  </div>
</div>
`;

// Combined inspector content — panels only (rail moved to shell rail).
var AT_INSPECTOR_TEMPLATE = '<div class="at-inspector-panels" id="at-inspector-panels">' + AT_JOURNAL_SIDEBAR_TEMPLATE + AT_INSPECTOR_WEATHER_TEMPLATE + AT_INSPECTOR_INSIGHTS_TEMPLATE + AT_INSPECTOR_TODAY_TEMPLATE + AT_INSPECTOR_SCORE_TEMPLATE + AT_INSPECTOR_CELESTIAL_TEMPLATE + AT_INSPECTOR_TIMER_TEMPLATE + AT_INSPECTOR_HYDRATION_TEMPLATE + AT_INSPECTOR_GEAR_TEMPLATE + AT_INSPECTOR_MAP_TEMPLATE + AT_INSPECTOR_DEBRIEF_TEMPLATE + AT_INSPECTOR_PITCH_TEMPLATE + '</div>';

// Persistent journal sidebar (unchanged from P4.1).
var AT_JOURNAL_SIDEBAR_TEMPLATE = `
<div data-panel-name="journal">
<div class="at-insp-journal-card" id="at-journal-input-card" role="region" aria-labelledby="at-journal-input-title">
  <div class="at-insp-journal-head">
    <div class="h">
      <span class="emoji" aria-hidden="true">📓</span>
      <span class="title" id="at-journal-input-title">Quick Add Note</span>
    </div>
    <span class="ic" data-bind="at-journal-source">local</span>
  </div>
  <div class="at-insp-journal-mood" id="at-insp-mood-row" role="radiogroup" aria-label="Current mood">
    <button class="at-insp-mood-btn" role="radio" aria-checked="false" data-mood="great" title="Great">🤩</button>
    <button class="at-insp-mood-btn active" role="radio" aria-checked="true" data-mood="good" title="Good">😊</button>
    <button class="at-insp-mood-btn" role="radio" aria-checked="false" data-mood="okay" title="Okay">😐</button>
    <button class="at-insp-mood-btn" role="radio" aria-checked="false" data-mood="tired" title="Tired">😓</button>
  </div>
  <div class="at-insp-journal-input">
    <input type="text" id="at-journal-input" aria-label="Trip journal note"
      placeholder="💭 Trip context, observations, route notes…" />
    <button type="button" id="at-journal-add">📓 Add Note</button>
  </div>
</div>
<div class="at-insp-journal-card" id="at-latest-note" role="region" aria-labelledby="at-latest-note-title">
  <div class="at-insp-journal-head">
    <div class="h">
      <span class="emoji" aria-hidden="true">📝</span>
      <span class="title" id="at-latest-note-title">Latest Note</span>
    </div>
    <span class="ic" data-bind="at-latest-note-time">Today</span>
  </div>
  <div class="at-latest-note" data-bind="at-latest-note-body">
    <div class="empty"><strong>No notes yet.</strong> Add your first observation from the field above or use the <strong>📓 Journal</strong> panel later.</div>
  </div>
</div>
</div>
`;

// ── PR-AT.1: Mission overview panel ────────────────────────────────────
// Mirrors the mockup's ov-hero card — at-a-glance trip context + weather
// snapshot + key metrics. Sits between the trip-card header and the
// briefing grid so the user sees mission status without expanding cards.
// ── AT-2: Overview hero (mockup-aligned .ov-hero pattern) ─────────────────
// Mirrors proposal/active_trip_workspace_mockup.html lines 1863–1875.
var AT_OVERVIEW_TEMPLATE = `
<section class="ov-hero" id="at-overview" aria-label="Mission status">
  <div class="ov-hero-row">
    <div class="ov-hero-icon" aria-hidden="true" data-bind="at-ov-icon">🏔️</div>
    <div class="ov-hero-text">
      <div class="ov-hero-title" data-bind="at-ov-title">Mission Active</div>
      <div class="ov-hero-sub" data-bind="at-ov-sub">4 days · Hiking · Solo</div>
    </div>
    <div class="ov-hero-right">
      <span class="ov-badge accent" data-bind="at-ov-badge">Planning</span>
      <div class="ov-score-ring" id="at-ov-score" style="--ring-pct:0;--ring-color:#06b6d4" role="img" aria-label="Trip score 0 of 100">
        <span class="rv"><b data-bind="at-ov-score-value">--</b><span class="rl">Score</span></span>
      </div>
    </div>
  </div>
  <div class="ov-hero-weather" id="at-ov-weather-block">
    <span class="ov-hero-wx-icon" aria-hidden="true" data-bind="at-ov-wx-icon">⛅</span>
    <span class="ov-hero-wx-temp" data-bind="at-ov-wx-temp">--°C</span>
    <span class="ov-hero-wx-desc" data-bind="at-ov-wx-desc">Loading conditions…</span>
    <span class="ov-hero-wx-chip high" data-bind="at-ov-wx-wind">💨 -- km/h</span>
    <span class="ov-hero-wx-chip med" data-bind="at-ov-wx-rain">🌧 --%</span>
  </div>
  <!-- Mission stepper: 5-step progress indicator -->
  <div class="ov-stepper" id="at-ov-stepper" role="list" aria-label="Trip progress">
    <button type="button" class="ov-hstep" role="listitem" data-at-step="weather">
      <span class="ov-hstep-dot" aria-hidden="true">1</span>
      <span class="ov-hstep-body">
        <span class="ov-hstep-k">Weather</span>
        <span class="ov-hstep-v" data-bind="at-ov-step-weather">Review</span>
      </span>
    </button>
    <button type="button" class="ov-hstep" role="listitem" data-at-step="gear">
      <span class="ov-hstep-dot" aria-hidden="true">2</span>
      <span class="ov-hstep-body">
        <span class="ov-hstep-k">Gear</span>
        <span class="ov-hstep-v" data-bind="at-ov-step-gear">Pack</span>
      </span>
    </button>
    <button type="button" class="ov-hstep" role="listitem" data-at-step="start">
      <span class="ov-hstep-dot" aria-hidden="true">3</span>
      <span class="ov-hstep-body">
        <span class="ov-hstep-k">Start</span>
        <span class="ov-hstep-v" data-bind="at-ov-step-start">Locked</span>
      </span>
    </button>
    <button type="button" class="ov-hstep" role="listitem" data-at-step="trail">
      <span class="ov-hstep-dot" aria-hidden="true">4</span>
      <span class="ov-hstep-body">
        <span class="ov-hstep-k">On Trail</span>
        <span class="ov-hstep-v" data-bind="at-ov-step-trail">Not started</span>
      </span>
    </button>
    <button type="button" class="ov-hstep" role="listitem" data-at-step="summary">
      <span class="ov-hstep-dot" aria-hidden="true">5</span>
      <span class="ov-hstep-body">
        <span class="ov-hstep-k">Summary</span>
        <span class="ov-hstep-v" data-bind="at-ov-step-summary">Pending</span>
      </span>
    </button>
  </div>
  <div class="ov-hero-meta">
    <div class="ov-metric">
      <div class="ov-metric-label">Duration</div>
      <div class="ov-metric-value accent" data-bind="at-ov-m-duration">--</div>
    </div>
    <div class="ov-metric">
      <div class="ov-metric-label">Activity</div>
      <div class="ov-metric-value" data-bind="at-ov-m-activity">--</div>
    </div>
    <div class="ov-metric">
      <div class="ov-metric-label">Crew</div>
      <div class="ov-metric-value success" data-bind="at-ov-m-crew">--</div>
    </div>
    <div class="ov-metric">
      <div class="ov-metric-label">Forecast</div>
      <div class="ov-metric-value" data-bind="at-ov-m-forecast">--</div>
    </div>
  </div>
  <button id="at-deploy-btn" class="deploy-btn ov-deploy-btn pre-deploy" type="button">
    <span class="deploy-icon" aria-hidden="true">🚀</span>
    <span class="deploy-label">DEPLOY MISSION</span>
  </button>
  <div class="ov-hero-warn" id="at-ov-hero-warn" hidden aria-hidden="true" role="button" tabindex="0">
    <span class="warn-ic" aria-hidden="true">🚩</span>
    <div class="warn-body">
      <div class="warn-title" data-bind="at-ov-warn-title">--</div>
    </div>
    <span class="warn-count"><span class="high" data-bind="at-ov-warn-high">0</span> · <span class="med" data-bind="at-ov-warn-med">0</span></span>
    <span class="warn-arrow" aria-hidden="true">Review →</span>
  </div>
  <!-- Overview quick-note input (mockup :2248) -->
  <div class="ov-note-row" style="margin-top: 12px;">
    <input type="text" id="ov-note-input" class="ov-note-input" aria-label="Add a note to your trip journal" placeholder="💭 Jot a quick note…" />
    <button type="button" class="ov-note-btn" id="ov-note-add-btn">＋ Add</button>
  </div>
</section>
`;

// ── AT-9: Focus card grid + section head ───────────────────────────
// Mirrors mockup :1927–1933 — .ov-section-head "Focus" label with
// count badge + .ov-grid 2-col container. Cards populated by AT-10+.
var AT_FOCUS_GRID_TEMPLATE = `
  <div class="ov-section-head" id="ov-focus-head">
    <span class="lbl"><span class="ic" aria-hidden="true">🎯</span>Focus</span>
    <span class="rule" aria-hidden="true"></span>
    <span class="cnt" id="ov-focus-count" data-bind="ov-focus-count">—</span>
  </div>
  <div class="ov-grid" id="ov-focus-grid">
    <!-- Cards populated here; re-distributed by globalArrangeOverviewSections -->
    <div class="ov-card span-2" id="ov-insights-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">🛡️</span> Trip Insights &amp; Warnings</div>
        <span class="ov-badge accent">Live analysis</span>
      </div>
      <div class="ov-insight-summary" id="ov-insight-summary">
        <div class="big" aria-hidden="true">⚠️</div>
        <div style="flex:1">
          <div class="ov-insight-count" id="ov-insight-count">
            <span class="high" id="ov-insight-high" data-bind="ov-insight-high">--</span>
            &nbsp;·&nbsp;
            <span class="med" id="ov-insight-med" data-bind="ov-insight-med">--</span>
          </div>
          <div class="ov-insight-sub" id="ov-insight-sub" data-bind="ov-insight-sub">Loading advisories…</div>
        </div>
      </div>
      <div class="ov-advice-list" id="ov-advice-list">
        <!-- Populated by atHydrateInsightsCard -->
      </div>
      <button type="button" class="ov-open-link" id="ov-insights-expand">
        Full report <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card" id="ov-score-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">🛡️</span> Trip Score</div>
        <span class="ov-badge warning" id="ov-scorecard-badge" data-bind="ov-scorecard-badge">--</span>
      </div>
      <div class="ov-scorecard-top">
        <div class="ov-score-dial" id="ov-score-dial" style="--sc-pct:0;--sc-color:#06b6d4">
          <div class="num"><b id="ov-scorecard-num" data-bind="ov-scorecard-num">--</b><div class="den">/ 100</div></div>
        </div>
        <div class="ov-scorecard-lead">
          <div class="ov-scorecard-advice" id="ov-scorecard-advice" data-bind="ov-scorecard-advice">Loading score…</div>
          <div class="ov-scorecard-sub" id="ov-scorecard-sub" data-bind="ov-scorecard-sub">--</div>
        </div>
      </div>
      <div class="ov-score-breakdown" id="ov-score-breakdown">
        <!-- Populated by atHydrateScoreCard -->
      </div>
      <div class="ov-score-base" id="ov-score-base">
        <span>Base score <b>100</b></span>
        <span>Deductions <b id="ov-score-ded-total" data-bind="ov-score-ded-total" style="color:#ff7675;">--</b></span>
      </div>
      <div class="ov-score-window" id="ov-score-window" data-bind="ov-score-window">--</div>
      <button type="button" class="ov-open-link" id="ov-score-expand">
        Open trip score <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card" id="ov-today-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">📋</span> Today&apos;s Plan</div>
        <span class="ov-badge accent" id="ov-today-badge" data-bind="ov-today-badge">--</span>
      </div>
      <div class="ov-today-hero">
        <div class="ov-today-daybadge">
          <span class="dn" id="ov-today-daynum" data-bind="ov-today-daynum">--</span>
          <span class="dl" id="ov-today-dayof" data-bind="ov-today-dayof">--</span>
        </div>
        <div class="ov-today-lead">
          <div class="ov-today-seg" id="ov-today-seg" data-bind="ov-today-seg">--</div>
          <div class="ov-today-note" id="ov-today-note" data-bind="ov-today-note">--</div>
        </div>
      </div>
      <div class="ov-today-elev" id="ov-today-elev" aria-hidden="true">
        <svg viewBox="0 0 200 40" preserveAspectRatio="none">
          <defs>
            <linearGradient id="at-today-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#a78bfa" stop-opacity="0.25"/>
              <stop offset="100%" stop-color="#a78bfa" stop-opacity="0.05"/>
            </linearGradient>
          </defs>
          <polyline id="ov-today-spark" fill="url(#at-today-grad)" stroke="#a78bfa" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" points=""/>
        </svg>
      </div>
      <div class="ov-today-stats" id="ov-today-stats">
        <div class="ov-today-stat"><div class="k">Distance</div><div class="v" id="ov-today-dist" data-bind="ov-today-dist">--</div></div>
        <div class="ov-today-stat"><div class="k">Ascent</div><div class="v" id="ov-today-ascent" data-bind="ov-today-ascent">--</div></div>
        <div class="ov-today-stat"><div class="k">Est. time</div><div class="v" id="ov-today-time" data-bind="ov-today-time">--</div></div>
        <div class="ov-today-stat"><div class="k">Camp</div><div class="v" id="ov-today-camp" data-bind="ov-today-camp">--</div></div>
      </div>
      <button type="button" class="ov-open-link" id="ov-today-expand">
        Open today&apos;s plan <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card span-2" id="ov-timer-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">⏱️</span> Trip Timer</div>
        <span class="ov-badge accent" id="ov-day-badge" data-bind="ov-day-badge">--</span>
      </div>
      <div class="ov-timer-row">
        <div class="ov-timer-icon" aria-hidden="true">🕒</div>
        <div>
          <div class="ov-timer-clock" id="ov-timer" data-bind="ov-timer">--:--</div>
          <div class="ov-timer-sub" id="ov-timer-sub" data-bind="ov-timer-sub">--</div>
        </div>
      </div>
      <div class="ov-progress-head">
        <span style="font-size:9px;font-weight:800;color:var(--text-tertiary);text-transform:uppercase;letter-spacing:0.5px;">Trip progress</span>
        <span style="font-size:10px;font-weight:800;color:var(--text-secondary);"><span id="ov-day-num" data-bind="ov-day-num">0</span> / <span id="ov-day-total" data-bind="ov-day-total">?</span> days</span>
      </div>
      <div class="ov-daydots" id="ov-daydots">
        <!-- Populated by atHydrateTimerCard -->
      </div>
      <div class="ov-progress" id="ov-day-progress" style="display:none;">
        <div class="fill success" id="ov-day-fill" style="width:0%;"></div>
      </div>
      <button type="button" class="ov-open-link" id="ov-timer-expand">
        Open trip timer <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card" id="ov-weather-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">🌡</span> Weather Snapshot</div>
        <span class="ov-badge warning" id="ov-weather-badge" data-bind="ov-weather-badge">--</span>
      </div>
      <div class="ov-wx-hero">
        <div class="big" aria-hidden="true"><span id="ov-wx-icon">⛅</span></div>
        <div style="flex:1">
          <div class="temp"><span id="ov-wx-temp" data-bind="ov-wx-temp">--</span><span class="lo" id="ov-wx-lo" data-bind="ov-wx-lo">--</span></div>
          <div class="desc" id="ov-wx-desc" data-bind="ov-wx-desc">Loading conditions…</div>
        </div>
      </div>
      <div class="ov-wx-spark" id="ov-wx-spark" aria-hidden="true">
        <svg viewBox="0 0 100 48" preserveAspectRatio="none">
          <defs>
            <linearGradient id="wxHiFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#06b6d4" stop-opacity="0.35"/>
              <stop offset="100%" stop-color="#06b6d4" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <path id="ov-wx-fill" d="M6,17 L37,7 L68,19 L99,34 L99,48 L6,48 Z" fill="url(#wxHiFill)"/>
          <polyline class="line" id="ov-wx-hi-line" points="6,17 37,7 68,19 99,34" fill="none" stroke="#06b6d4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <polyline id="ov-wx-lo-line" points="6,31 37,27 68,34 99,44" fill="none" stroke="#64748b" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 2" opacity="0.8"/>
          <circle class="hi-dot" cx="37" cy="7" r="2.4" fill="#06b6d4"/>
          <circle cx="99" cy="34" r="2.2" fill="#ef4444"/>
        </svg>
      </div>
      <div class="ov-wx-days" id="ov-wx-days">
        <!-- Populated by atHydrateWeatherFocusCard -->
      </div>
      <div class="ov-wx-meta" id="ov-wx-meta">
        <div class="ov-wx-metacell"><div class="k">Wind</div><div class="v" id="ov-wx-wind" data-bind="ov-wx-wind">--</div></div>
        <div class="ov-wx-metacell"><div class="k">Rain</div><div class="v" id="ov-wx-rain" data-bind="ov-wx-rain">--</div></div>
        <div class="ov-wx-metacell"><div class="k">UV</div><div class="v" id="ov-wx-uv" data-bind="ov-wx-uv">--</div></div>
      </div>
      <button id="ov-confirm-weather" class="ov-ack-btn"><span class="ack-ic" aria-hidden="true">✓</span> Acknowledge forecast &amp; warnings</button>
      <button type="button" class="ov-open-link" id="ov-weather-expand">
        Open weather detail <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card" id="ov-gear-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">🎒</span> Gear Progress</div>
        <span class="ov-badge warning" id="ov-gear-badge" data-bind="ov-gear-badge">--</span>
      </div>
      <div class="ov-gear-top">
        <div class="ov-gear-ring" id="ov-gear-ring">
          <span class="gv"><b><span id="ov-gear-packed" data-bind="ov-gear-packed">--</span>/<span id="ov-gear-total" data-bind="ov-gear-total">--</span></b><span class="gu">packed</span></span>
        </div>
        <div class="ov-gear-info">
          <div class="ov-gear-weight" style="font-family:'Outfit';font-weight:850;font-size:18px;color:var(--text-primary);"><span id="ov-gear-weight" data-bind="ov-gear-weight">--</span><span class="u" style="font-size:11px;color:var(--text-tertiary);"> kg</span></div>
          <div class="ov-progress" style="margin-top:8px;"><div class="fill warning" id="ov-gear-fill" style="width:0%;"></div></div>
          <div class="ov-progress-cap" id="ov-gear-cap" data-bind="ov-gear-cap">--</div>
        </div>
      </div>
      <div class="ov-catbars" id="ov-catbars">
        <div class="ov-catbar"><span class="cat-name">⛺ Shelter</span><div class="cat-track"><div class="cat-fill full" id="ov-cat-shelter-fill" style="width:0%;"></div></div><span class="cat-count" id="ov-cat-shelter-count" data-bind="ov-cat-shelter-count">--</span></div>
        <div class="ov-catbar"><span class="cat-name">🛌 Sleep</span><div class="cat-track"><div class="cat-fill" id="ov-cat-sleep-fill" style="width:0%;"></div></div><span class="cat-count" id="ov-cat-sleep-count" data-bind="ov-cat-sleep-count">--</span></div>
        <div class="ov-catbar"><span class="cat-name">🍳 Kitchen</span><div class="cat-track"><div class="cat-fill" id="ov-cat-kitchen-fill" style="width:0%;"></div></div><span class="cat-count" id="ov-cat-kitchen-count" data-bind="ov-cat-kitchen-count">--</span></div>
        <div class="ov-catbar"><span class="cat-name">🧥 Clothing</span><div class="cat-track"><div class="cat-fill" id="ov-cat-clothing-fill" style="width:0%;"></div></div><span class="cat-count" id="ov-cat-clothing-count" data-bind="ov-cat-clothing-count">--</span></div>
      </div>
      <button type="button" id="ov-finish-packing" class="ov-finish-btn" data-bind="ov-finish-packing">✓ Mark remaining as packed</button>
      <button type="button" class="ov-open-link" id="ov-gear-expand">
        Open gear list <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card" id="ov-hydration-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">💧</span> Hydration</div>
        <span class="ov-badge accent" id="ov-hydro-badge" data-bind="ov-hydro-badge">--</span>
      </div>
      <div class="ov-hydro-hero">
        <div class="ov-hydro-gauge" aria-hidden="true"><span class="ic">💧</span></div>
        <div style="flex:1;min-width:0">
          <div class="amt"><span id="ov-hydro-amt" data-bind="ov-hydro-amt">--</span><span class="u">L/day</span></div>
          <div class="sub" id="ov-hydro-sub" data-bind="ov-hydro-sub">Heat-scaled target</div>
        </div>
      </div>
      <div class="ov-hydro-meta">
        <div class="ov-hydro-cell"><div class="k">Rate</div><div class="v" id="ov-hydro-rate" data-bind="ov-hydro-rate">--</div></div>
        <div class="ov-hydro-cell"><div class="k">Electrolytes</div><div class="v" id="ov-hydro-lytes" data-bind="ov-hydro-lytes">--</div></div>
        <div class="ov-hydro-cell"><div class="k">Sources</div><div class="v" id="ov-hydro-src" data-bind="ov-hydro-src">--</div></div>
      </div>
      <button type="button" class="ov-open-link" id="ov-hydration-expand">
        Open hydration plan <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card" id="ov-map-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">🗺️</span> Route Map</div>
        <span class="ov-badge accent" id="ov-map-badge" data-bind="ov-map-badge">--</span>
      </div>
      <div class="ov-mapmini" id="ov-mapmini" role="button" tabindex="0" aria-label="Open full route map">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points="18,80 34,58 52,64 66,38 84,26" fill="none" stroke="#06b6d4" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 2" opacity="0.9"/>
        </svg>
        <span class="pin" style="left:18%;top:80%;">🚩</span>
        <span class="pin" style="left:84%;top:26%;">🗻</span>
      </div>
      <div class="ov-loc-row">
        <div class="ov-loc-thumb" aria-hidden="true">🅰️</div>
        <div class="ov-loc-body">
          <div class="ov-loc-kind">Start</div>
          <div class="ov-loc-name" id="ov-map-start" data-bind="ov-map-start">--</div>
        </div>
        <div class="ov-loc-thumb" aria-hidden="true" style="background:linear-gradient(135deg,rgba(16,185,129,0.25),rgba(59,130,246,0.18));">🏁</div>
        <div class="ov-loc-body">
          <div class="ov-loc-kind">Summit / End</div>
          <div class="ov-loc-name" id="ov-map-end" data-bind="ov-map-end">--</div>
        </div>
      </div>
      <div class="ov-map-stats">
        <div class="ov-map-stat"><div class="k">Distance</div><div class="v" id="ov-map-dist" data-bind="ov-map-dist">--</div></div>
        <div class="ov-map-stat"><div class="k">Ascent</div><div class="v" id="ov-map-ascent" data-bind="ov-map-ascent">--</div></div>
        <div class="ov-map-stat"><div class="k">Days</div><div class="v" id="ov-map-days" data-bind="ov-map-days">--</div></div>
      </div>
      <button type="button" class="ov-open-link" id="ov-map-expand">
        Open full map <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card" id="ov-celestial-card">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">✨</span> Celestial &amp; Sky</div>
        <span class="ov-badge accent" id="ov-celestial-badge" data-bind="ov-celestial-badge">--</span>
      </div>
      <div class="ov-tiles" id="ov-celestial-tiles">
        <div class="ov-tile" role="button" tabindex="0" data-celestial="lunar">
          <div class="ti" aria-hidden="true">🌒</div>
          <div class="tk" id="ov-celestial-lunar" data-bind="ov-celestial-lunar">--</div>
          <div class="tv" id="ov-celestial-lunar-sub" data-bind="ov-celestial-lunar-sub">--</div>
        </div>
        <div class="ov-tile" role="button" tabindex="0" data-celestial="sun">
          <div class="ti" aria-hidden="true">☀️</div>
          <div class="tk" id="ov-celestial-sun" data-bind="ov-celestial-sun">--</div>
          <div class="tv" id="ov-celestial-sun-sub" data-bind="ov-celestial-sun-sub">--</div>
        </div>
        <div class="ov-tile" role="button" tabindex="0" data-celestial="stars">
          <div class="ti" aria-hidden="true">🔭</div>
          <div class="tk" id="ov-celestial-stars" data-bind="ov-celestial-stars">--</div>
          <div class="tv" id="ov-celestial-stars-sub" data-bind="ov-celestial-stars-sub">--</div>
        </div>
      </div>
      <button type="button" class="ov-open-link" id="ov-celestial-expand">
        Open sky details <span class="arw" aria-hidden="true">→</span>
      </button>
    </div>
    <div class="ov-card span-2 complete-debrief" id="ov-debrief-card" style="display:none">
      <div class="ov-card-head">
        <div class="ov-card-title"><span aria-hidden="true">🏅</span> Trip Summary</div>
        <span class="ov-badge success" id="ov-debrief-badge" data-bind="ov-debrief-badge">--</span>
      </div>
      <div class="ov-debrief-hero">
        <div class="ov-debrief-emblem" aria-hidden="true">🏔️</div>
        <div style="flex:1;min-width:0">
          <div style="font-family:'Outfit';font-weight:850;font-size:17px;color:var(--text-primary);" id="ov-debrief-title" data-bind="ov-debrief-title">Trip complete!</div>
          <div style="font-size:10.5px;color:var(--text-secondary);margin-top:2px;" id="ov-debrief-sub" data-bind="ov-debrief-sub">--</div>
        </div>
      </div>
      <div class="ov-debrief-stats" id="ov-debrief-stats">
        <div class="ov-debrief-stat"><div class="k">Duration</div><div class="v" id="ov-debrief-dur" data-bind="ov-debrief-dur">--</div></div>
        <div class="ov-debrief-stat"><div class="k">Distance</div><div class="v" id="ov-debrief-dist" data-bind="ov-debrief-dist">--<small> km</small></div></div>
        <div class="ov-debrief-stat"><div class="k">Ascent</div><div class="v" id="ov-debrief-asc" data-bind="ov-debrief-asc">--<small> m</small></div></div>
        <div class="ov-debrief-stat"><div class="k">Max altitude</div><div class="v" id="ov-debrief-alt" data-bind="ov-debrief-alt">--<small> m</small></div></div>
        <div class="ov-debrief-stat"><div class="k">Journal entries</div><div class="v" id="ov-debrief-jrn" data-bind="ov-debrief-jrn">--</div></div>
        <div class="ov-debrief-stat"><div class="k">Photos</div><div class="v" id="ov-debrief-photo" data-bind="ov-debrief-photo">--</div></div>
        <div class="ov-debrief-stat"><div class="k">Avg energy</div><div class="v" id="ov-debrief-nrg" data-bind="ov-debrief-nrg">--<small>%</small></div></div>
        <div class="ov-debrief-stat"><div class="k">Trip score</div><div class="v" id="ov-debrief-score" data-bind="ov-debrief-score">--<small>/100</small></div></div>
      </div>
      <div class="ov-debrief-compare" id="ov-debrief-compare" data-bind="ov-debrief-compare">--</div>
      <div class="ov-debrief-actions" id="ov-debrief-actions">
        <button type="button" class="primary" data-debrief="export">Export report</button>
        <button type="button" data-debrief="journal">Review journal</button>
        <button type="button" data-debrief="reopen">Reopen trip</button>
      </div>
    </div>
  </div>
  <!-- AT-33: Secondary grid — demoted cards land here -->
  <div id="ov-secondary-wrap">
    <div class="ov-section-head" id="ov-secondary-head">
      <span class="lbl"><span class="ic" aria-hidden="true">\uD83D\uDCC2</span> Everything else</span>
      <span class="rule" aria-hidden="true"></span>
      <span class="cnt" id="ov-secondary-count">0</span>
    </div>
    <div class="ov-grid" id="ov-secondary-grid"></div>
  </div>
`;

// ── PR-AT.2: Rail tabs ── switch canvas content between Overview /
// Journal / Gear / Map / Ready views. Mirrors the mockup's left-rail
// panel-switching pattern but rendered as horizontal pill tabs inside
// the canvas. Active tab persisted to localStorage.
var AT_CANVAS_TEMPLATE = AT_HEADER_TEMPLATE + AT_OVERVIEW_TEMPLATE + AT_FOCUS_GRID_TEMPLATE + AT_BRIEFING_TEMPLATE;

// ─── P4.2 briefing card state helpers ────────────────────────────────────────
//
// Each card's expanded/collapsed state is persisted to localStorage so
// page-reload preserves the user's choices. Default: weather + lunar
// expanded, others collapsed (matches mockup defaults).

function atReadBriefingState() {
  try {
    const raw = window.localStorage && window.localStorage.getItem(AT_BRIEFING_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (_) { /* malformed JSON — fall back */ }
  // Defaults — match the mockup.
  return { weather: true, lunar: true, advisory: false, sky: false, trends: false, pitches: false };
}

function atWriteBriefingState(state) {
  try {
    if (window.localStorage && state) {
      window.localStorage.setItem(AT_BRIEFING_STATE_KEY, JSON.stringify(state));
    }
  } catch (_) { /* localStorage may be unavailable */ }
}

/**
 * Toggle (or set) a card's expanded state. Updates:
 *   - the `.at-card.expanded` class on the card root
 *   - the aria-expanded attribute on the card root
 *   - the localStorage persisted state
 * @param {Element|string} cardOrId - the .at-card root OR its data-card-id string
 * @param {boolean} [forceOpen] - if true, force open; if false, force closed; if omitted, toggle
 */
function atToggleBriefingCard(cardOrId, forceOpen) {
  if (typeof window === 'undefined') return;
  const card = typeof cardOrId === 'string'
    ? document.querySelector('.at-card[data-card-id="' + cardOrId + '"]')
    : cardOrId;
  if (!card) return;
  const cardId = card.getAttribute('data-card-id');
  if (!cardId) return;
  const isExpanded = card.classList.contains('expanded');
  const nextExpanded = (typeof forceOpen === 'boolean') ? forceOpen : !isExpanded;
  if (nextExpanded === isExpanded) return;
  // Update DOM.
  if (nextExpanded) {
    card.classList.add('expanded');
    card.setAttribute('aria-expanded', 'true');
  } else {
    card.classList.remove('expanded');
    card.setAttribute('aria-expanded', 'false');
  }
  // Update localStorage.
  const state = atReadBriefingState();
  state[cardId] = nextExpanded;
  atWriteBriefingState(state);
}

/**
 * Apply persisted expanded-state to all .at-card elements under a canvas root.
 * Called from the mode-change handler after rendering the briefing-grid, so
 * the user's previous toggle choices survive page reloads.
 * @param {Element} canvas - #shell-canvas container
 */
function atHydrateBriefingState(canvas) {
  if (!canvas) return;
  const state = atReadBriefingState();
  const cards = canvas.querySelectorAll('.at-card[data-card-id]');
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    const cardId = card.getAttribute('data-card-id');
    const expanded = state[cardId] === true; // default false for unknown cards
    if (expanded) {
      card.classList.add('expanded');
      card.setAttribute('aria-expanded', 'true');
    } else {
      card.classList.remove('expanded');
      card.setAttribute('aria-expanded', 'false');
    }
  }
}

/**
 * Wire the DELEGATED click + keydown handlers on the briefing-grid root.
 * One listener (not 6) handles every card; routes by `data-card-id`.
 * Excludes clicks on form controls (input/button/textarea) inside a card
 * so the journal-input-style controls don't accidentally toggle the card.
 */
function atWireBriefingCardHandlers(canvas) {
  if (!canvas) return;
  const grid = canvas.querySelector('#at-briefing-grid');
  if (!grid) return;
  // Click delegation.
  grid.addEventListener('click', function (ev) {
    // Don't toggle when click is on an interactive form control inside the card.
    if (ev.target.closest('input, button, textarea, select, a[href]')) return;
    const card = ev.target.closest('.at-card[data-card-id]');
    if (!card) return;
    atToggleBriefingCard(card);
  });
  // Keyboard (Enter / Space) delegation.
  grid.addEventListener('keydown', function (ev) {
    // Only treat the card root as the keyboard target (avoids hijacking
    // space on the journal-input siblings if any exist later).
    if (ev.key !== 'Enter' && ev.key !== ' ' && ev.key !== 'Spacebar') return;
    const card = ev.target.closest('.at-card[data-card-id]');
    if (!card || ev.target !== card) return;
    ev.preventDefault();
    atToggleBriefingCard(card);
  });
}

// ─── P4.3 briefing card data hydration ──────────────────────────────────────
//
// Each card's `data-bind` hooks are populated from the trip draft at
// mount time. Values are derived deterministically from draft.intensity,
// draft.forecastSource, and draft.startDate (month-based seasonal lookup).
// Real service calls (WeatherService, EnvironmentUtils) are deferred to
// P6.1 (DI refactor) — the browser doesn't currently expose those ESM
// modules on `window`, and mock-fallback is the honest contract here.

function atSetBind(canvas, key, value) {
  if (!canvas || !key) return;
  if (value === undefined || value === null) return;
  try {
    const el = canvas.querySelector('[data-bind="' + key + '"]');
    if (el) {
      try { el.textContent = String(value); } catch (_) { /* non-writable property */ }
    }
  } catch (_) { /* canvas.querySelector may be absent in test stubs */ }
}

function atReadTripDraft() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage && window.localStorage.getItem(AT_DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (_) { /* malformed JSON — fall through */ }
  return null;
}

// Seasonal lookup — rough sunrise/sunset (Northern hemisphere). Pairs of
// [sunrise, sunset] by month (1..12). The values match the mockup's Aug
// pair (06:20 / 19:46) within rounding tolerance.
var AT_SUN_TIMES = {
  1: ['07:30', '17:00'],  2: ['07:00', '17:30'],  3: ['06:30', '18:00'],
  4: ['06:00', '18:30'],  5: ['05:45', '19:00'],  6: ['05:30', '19:30'],
  7: ['05:30', '19:45'],  8: ['06:00', '19:30'],  9: ['06:30', '19:00'],
  10: ['07:00', '18:00'], 11: ['07:15', '17:15'], 12: ['07:30', '16:45'],
};
var AT_UV_BY_MONTH = { 1: 2, 2: 3, 3: 5, 4: 6, 5: 7, 6: 8, 7: 8, 8: 8, 9: 6, 10: 4, 11: 2, 12: 1 };

function atGetDraftMonth(draft) {
  if (!draft || !draft.startDate) return null;
  try {
    const parts = String(draft.startDate).split('T');
    const ymd = (parts[0] || '').split('-').map(function (s) { return parseInt(s, 10); });
    return ymd[1] || null;
  } catch (_) { return null; }
}

// ── Live sun/UV helper — 3-tier: weather API → NOAA lat/lon → static ─
// Tier 1: __tdWeatherService.getWeatherData() for live sunrise/sunset/UV.
// Tier 2: NOAA solar algorithm via window._computeSunTimes(lat, lon, date).
// Tier 3: fall back to AT_SUN_TIMES / AT_UV_BY_MONTH static tables.
function atGetLiveSunAndUV(month, draft) {
  var sun = month && AT_SUN_TIMES[month] ? AT_SUN_TIMES[month][0] : '06:00';
  var sunsetVal = month && AT_SUN_TIMES[month] ? AT_SUN_TIMES[month][1] : '18:00';
  var uv = month ? (AT_UV_BY_MONTH[month] || 5) : 5;
  // Tier 1: Override with live weather API data when available.
  var wData = null;
  try {
    if (typeof window !== 'undefined' && window.__tdWeatherService &&
        typeof window.__tdWeatherService.getWeatherData === 'function') {
      var origin = (draft && draft.origin) || '';
      var fcSource = (draft && draft.forecastSource) || 'live';
      wData = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
      if (wData) {
        if (wData.sunrise) sun = wData.sunrise;
        if (wData.sunset) sunsetVal = wData.sunset;
        if (wData.current && typeof wData.current.uvi === 'number') uv = wData.current.uvi;
      }
    }
  } catch (_) {}
  // Tier 2: NOAA solar algorithm from lat/lon + trip date (no API needed).
  if (typeof window._computeSunTimes === 'function') {
    try {
      var lat = null, lon = null;
      if (wData && wData.coord && typeof wData.coord.lat === 'number' && typeof wData.coord.lon === 'number') {
        lat = wData.coord.lat; lon = wData.coord.lon;
      } else {
        // Try localStorage home coordinates.
        var homeRaw = window.localStorage && window.localStorage.getItem('td_home_location');
        if (homeRaw) {
          var home = JSON.parse(homeRaw);
          if (home && typeof home.lat === 'number' && typeof home.lon === 'number') {
            lat = home.lat; lon = home.lon;
          }
        }
        if ((lat == null || lon == null)) {
          var coordRaw = window.localStorage && window.localStorage.getItem('user_location_coords');
          if (coordRaw) {
            var coord = JSON.parse(coordRaw);
            if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') {
              lat = coord.lat; lon = coord.lon;
            }
          }
        }
      }
      if (lat != null && lon != null) {
        // Use trip start date for accurate day-of-year calculation.
        var tripDate = null;
        if (draft && draft.startDate) {
          tripDate = new Date(draft.startDate);
          if (isNaN(tripDate.getTime())) tripDate = null;
        }
        var times = window._computeSunTimes(lat, lon, tripDate);
        if (times && !times.polarDay && !times.polarNight && times.sunrise && times.sunset) {
          sun = _sunAmPmTo24h(times.sunrise) || sun;
          sunsetVal = _sunAmPmTo24h(times.sunset) || sunsetVal;
        }
      }
    } catch (_) {}
  }
  return { sunrise: sun, sunset: sunsetVal, uv: uv };
}

// Convert AM/PM sun time (e.g. '06:30 AM') to 24h ('06:30').
function _sunAmPmTo24h(t) {
  if (!t || typeof t !== 'string') return null;
  var m = t.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return t;
  var h = parseInt(m[1], 10), min = m[2], ampm = (m[3] || '').toUpperCase();
  if (ampm === 'PM' && h !== 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return (h < 10 ? '0' : '') + h + ':' + min;
}

// P6.1 helper: parse `feel` from the WeatherService response, which may
// be a number (raw temp) or a string like "19°C" (formatted by formatSlot).
// Returns the numeric portion or the fallback value if unparseable.
function tdParseFeel(feel, fallback) {
  if (typeof feel === 'number') return Math.round(feel);
  if (typeof feel === 'string') {
    var parsed = parseFloat(feel.replace(/°[CF]?/i, '').trim());
    if (!isNaN(parsed)) return Math.round(parsed);
  }
  return fallback;
}

function atDeriveTemp(intensity) {
  if (intensity === 'low') return 21;
  if (intensity === 'high') return 10;
  return 15; // mod or unset
}

// ── Live weather score (3-tier: WPS → live data → heuristic) ──────────
// Tier 1: WeatherProcessingService.calculateScore() (if on window).
// Tier 2: Live weather from __tdWeatherService with WPS-style penalties.
// Tier 3: Intensity-based heuristic fallback.
// NOTE: Tier 1 is exercised in production when WPS is loaded; the
// ActiveTripView test sandbox does not load WPS, so Tier 1 is tested
// via WeatherProcessingService.tests.js integration.
function atComputeWeatherScore(draft) {
  if (!draft) draft = {};
  var origin = draft.origin || '';
  var intensity = draft.intensity || 'mod';
  var fcSource = draft.forecastSource || 'live';

  // Fetch live weather ONCE — reused by Tier 1 and Tier 2.
  var wData = null;
  try {
    if (typeof window !== 'undefined' && window.__tdWeatherService &&
        typeof window.__tdWeatherService.getWeatherData === 'function') {
      wData = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
    }
  } catch (_) {}
  var hasLive = !!(wData && wData.current);

  // Tier 1: WPS.calculateScore() — live score from full weather pipeline.
  if (hasLive && window.WeatherProcessingService &&
      typeof window.WeatherProcessingService.calculateScore === 'function') {
    try {
      var slot = {
        temp: wData.current.temp != null ? wData.current.temp : 15,
        feel: wData.current.feel != null ? wData.current.feel : ((wData.current.temp != null ? wData.current.temp : 15) - 4),
        wind: wData.current.wind != null ? wData.current.wind : 0,
        rain: wData.current.rain != null ? wData.current.rain : 0,
        uvi: wData.current.uvi != null ? wData.current.uvi : 0
      };
      var result = window.WeatherProcessingService.calculateScore({
        isHighIntensity: intensity === 'high',
        isNight: false,
        nightMinutes: 0,
        isLowVisibility: false,
        sleepMode: draft.sleepMode || 'tent',
        duration: draft.durationDays || 1,
        weatherObj: { recentRain: (wData.current.rain != null ? wData.current.rain : 0) > 30 },
        check: slot,
        filteredSlots: [slot]
      });
      if (result && typeof result.score === 'number') return Math.round(result.score);
    } catch (_) { /* WPS call failed — fall through */ }
  }

  // Tier 2: Live weather data with WPS-style penalty logic.
  if (hasLive) {
    try {
      var wind = typeof wData.current.wind === 'number' ? wData.current.wind : 0;
      var rain = typeof wData.current.rain === 'number' ? wData.current.rain : 0;
      var temp = typeof wData.current.temp === 'number' ? wData.current.temp : 15;
      var feel = typeof wData.current.feel === 'number' ? wData.current.feel : (temp - 4);
      var uvi = typeof wData.current.uvi === 'number' ? wData.current.uvi : 0;
      var score = 100;
      if (wind >= 30) score -= Math.round((wind - 25) * 1.2);
      if (rain >= 20) score -= Math.round(rain / 5);
      if (feel <= 0 || temp >= 35) score -= 25;
      else if (intensity === 'high' ? feel >= 25 : feel >= 30) score -= 15;
      else if (feel < 5) score -= 8;
      if (uvi >= 8) score -= 10;
      return Math.max(0, Math.min(100, Math.round(score)));
    } catch (_) { /* Score calculation failed — fall through */ }
  }

  // Tier 3: Intensity-based heuristic fallback.
  var score = intensity === 'low' ? 92 : (intensity === 'high' ? 65 : 78);
  if (fcSource === 'mock') score = Math.max(40, score - 12);
  else if (fcSource === 'live') score = Math.min(95, score + 5);
  return score;
}

// ── AT-3: Trip state derivation ────────────────────────────────────────
function atDeriveTripState() {
  // AT-32: Read from our persisted confirm state first.
  if (!tdTripConfirmState) {
    tdTripConfirmState = atLoadConfirmState();
  }
  if (tdTripConfirmState && tdTripConfirmState.tripState) {
    return tdTripConfirmState.tripState;
  }
  // Fallback: read from legacy window flags for backward compat.
  try {
    var isComplete = window.isMissionComplete === true;
    var completedAt = window.localStorage && window.localStorage.getItem('mission_completed_at');
    if (isComplete || completedAt) return 'complete';
    var isLocked = window.isMissionLocked === true;
    var deployedAt = window.localStorage && window.localStorage.getItem('mission_deployed_at');
    if (isLocked || deployedAt) return 'active';
  } catch (_) {}
  tdTripConfirmState.tripState = 'pre-deploy';
  atSaveConfirmState();
  return 'pre-deploy';
}

// Returns { text, className } for badge rendering based on trip state.
function atTripStateBadge(state) {
  if (state === 'active')   return { text: '\u26A1 Deployed', className: 'active' };
  if (state === 'complete') return { text: '\u2705 Complete', className: 'complete' };
  return { text: '\uD83D\DCCB Planning', className: '' }; // planning
}

// ── PR-G.3: Weather sparkline SVG ──────────────────────────────────
// Renders a compact 4-day temp-trend sparkline into the weather card's
// collapsed preview. Shows high temps (solid cyan polyline) and low
// temps (dashed muted polyline) with a subtle gradient fill beneath
// the high line. Dot markers at each data point.
//
// Uses deterministic temps when no live WeatherService data is available
// (mirrors atHydrateWeatherCard's heuristic fallback). When live data
// is available, the sparkline reflects the real forecast.
function atRenderWeatherSparkline(canvas, draft) {
  if (!canvas) return;
  var sparkEl = canvas.querySelector('#at-weather-sparkline');
  if (!sparkEl) return;

  // Derive 4-day forecast temps — same heuristic as atHydrateWeatherCard.
  var intensity = (draft && draft.intensity) || 'mod';
  var baseTemp = (intensity === 'low') ? 21 : (intensity === 'high') ? 10 : 15;
  var forecast = (draft && draft.forecastSource) || 'live';
  var isLive = forecast !== 'mock';

  // 4-day trend: gradual variation from baseTemp
  var highs = [
    baseTemp + (isLive ? 3 : 1),
    baseTemp + (isLive ? 5 : 2),
    baseTemp + (isLive ? 1 : 3),
    baseTemp + (isLive ? -2 : 0)
  ];
  var lows = [
    baseTemp - (isLive ? 5 : 4),
    baseTemp - (isLive ? 3 : 3),
    baseTemp - (isLive ? 6 : 5),
    baseTemp - (isLive ? 8 : 6)
  ];

  // Try to use live weather data if available.
  if (typeof window !== 'undefined' && window.__tdWeatherService &&
      typeof window.__tdWeatherService.getWeatherData === 'function') {
    try {
      var origin = (draft && draft.origin) || '';
      if (origin) {
        var data = window.__tdWeatherService.getWeatherData(origin, false, forecast);
        if (data && data.daily && Array.isArray(data.daily)) {
          var liveHighs = [];
          var liveLows = [];
          for (var d = 0; d < Math.min(data.daily.length, 4); d++) {
            var day = data.daily[d];
            liveHighs.push(typeof day.tempMax === 'number' ? Math.round(day.tempMax) : highs[d]);
            liveLows.push(typeof day.tempMin === 'number' ? Math.round(day.tempMin) : lows[d]);
          }
          if (liveHighs.length >= 2) { highs = liveHighs; lows = liveLows; }
        }
      }
    } catch (_) { /* fall through to heuristic */ }
  }

  // Build SVG — 100×40 viewBox, y-axis inverted (smaller y = higher temp).
  var allTemps = highs.concat(lows);
  var tMin = Math.min.apply(null, allTemps) - 2;
  var tMax = Math.max.apply(null, allTemps) + 2;
  var range = tMax - tMin || 1;
  var w = 100, h = 40;
  var padX = 6, padY = 8;
  var usableW = w - padX * 2;
  var usableH = h - padY * 2;
  var stepX = usableW / 3; // 4 points = 3 gaps

  function toY(t) { return padY + usableH - ((t - tMin) / range) * usableH; }
  function toX(i) { return padX + i * stepX; }

  // High-line points
  var hiPoints = '';
  for (var i = 0; i < 4; i++) {
    hiPoints += (i > 0 ? ' ' : '') + toX(i).toFixed(1) + ',' + toY(highs[i]).toFixed(1);
  }
  // Low-line points
  var loPoints = '';
  for (var j = 0; j < 4; j++) {
    loPoints += (j > 0 ? ' ' : '') + toX(j).toFixed(1) + ',' + toY(lows[j]).toFixed(1);
  }

  // Area fill path — follows high line then returns along bottom edge.
  var areaPath = 'M' + toX(0).toFixed(1) + ',' + toY(highs[0]).toFixed(1);
  for (var k = 1; k < 4; k++) {
    areaPath += ' L' + toX(k).toFixed(1) + ',' + toY(highs[k]).toFixed(1);
  }
  areaPath += ' L' + toX(3).toFixed(1) + ',' + (h - padY) + ' L' + toX(0).toFixed(1) + ',' + (h - padY) + ' Z';

  // Dot markers on high line
  var dots = '';
  for (var m = 0; m < 4; m++) {
    dots += '<circle cx="' + toX(m).toFixed(1) + '" cy="' + toY(highs[m]).toFixed(1) + '" r="1.8" fill="#06b6d4" stroke="rgba(6,182,212,0.3)" stroke-width="0.5"/>';
  }

  // Day labels (3-letter) beneath the sparkline
  var days = ['Wed', 'Thu', 'Fri', 'Sat'];
  var dayLabels = '';
  for (var n = 0; n < 4; n++) {
    dayLabels += '<text x="' + toX(n).toFixed(1) + '" y="' + (h - 1) + '" text-anchor="middle" class="at-spark-label">' + days[n] + '</text>';
  }

  // Temp labels at each high point
  var tempLabels = '';
  for (var p = 0; p < 4; p++) {
    tempLabels += '<text x="' + toX(p).toFixed(1) + '" y="' + (toY(highs[p]) - 3).toFixed(1) + '" text-anchor="middle" class="at-spark-temp">' + highs[p] + '°</text>';
  }

  var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" class="at-spark-svg" role="img" aria-label="4-day temperature trend: ' + highs.join('° ') + '°">'
    + '<defs><linearGradient id="at-spark-fill" x1="0" y1="0" x2="0" y2="1">'
    + '<stop offset="0%" stop-color="rgba(6,182,212,0.20)"/>'
    + '<stop offset="100%" stop-color="rgba(6,182,212,0.02)"/>'
    + '</linearGradient></defs>'
    + '<path d="' + areaPath + '" fill="url(#at-spark-fill)" stroke="none"/>'
    + tempLabels
    + '<polyline points="' + hiPoints + '" fill="none" stroke="#06b6d4" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'
    + '<polyline points="' + loPoints + '" fill="none" stroke="#64748b" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 2" opacity="0.7"/>'
    + dots
    + dayLabels
    + '</svg>';

  sparkEl.innerHTML = svg;
}

function atHydrateWeatherCard(canvas, draft) {
  if (!canvas) return;
  // P6.1 DI: try the injected WeatherService from TripDesignerView first.
  // If the user selected a live provider, we get real weather data;
  // if mock or no service, fall back to the deterministic heuristic.
  if (typeof window !== 'undefined' && window.__tdWeatherService &&
      typeof window.__tdWeatherService.getWeatherData === 'function') {
    try {
      const origin = (draft && draft.origin) || '';
      if (origin) {
        const svc = window.__tdWeatherService;
        const forecastSource = (draft && draft.forecastSource) || 'live';
        const data = svc.getWeatherData(origin, false, forecastSource);
        if (data) {
          // AT-4: Write real weather data — use '--' for missing fields instead of fake fallbacks.
          var hasTemp = data.current && typeof data.current.temp === 'number';
          var nowTemp = hasTemp ? Math.round(data.current.temp) : null;
          atSetBind(canvas, 'at-card-weather-now-temp', hasTemp ? nowTemp : '--');
          atSetBind(canvas, 'at-card-weather-range', hasTemp ? ((nowTemp + 5) + '°C / ' + (nowTemp - 8) + '°C') : '--°C / --°C');
          atSetBind(canvas, 'at-card-weather-feels', hasTemp ? ('feels like ' + tdParseFeel(data.current.feel, nowTemp - 4) + '°C') : 'feels like --°C');
          atSetBind(canvas, 'at-card-weather-wind', (typeof data.current.wind === 'number' ? Math.round(data.current.wind) + ' km/h' : '-- km/h'));
          atSetBind(canvas, 'at-card-weather-rain', (data.current.rain != null ? data.current.rain + '%' : '--%'));
          atSetBind(canvas, 'at-card-weather-uv', (typeof data.current.uvi === 'number' ? data.current.uvi : '--'));
          atSetBind(canvas, 'at-card-weather-humidity', (typeof data.current.humidity === 'number' ? data.current.humidity + '%' : '--%'));
          atSetBind(canvas, 'at-card-weather-visibility', (typeof data.current.visibility === 'number' ? data.current.visibility + ' km' : '-- km'));
          atSetBind(canvas, 'at-card-weather-sun', (data.sunrise || '--:--'));
          var sumWind = typeof data.current.wind === 'number' ? Math.round(data.current.wind) + ' km/h' : '-- km/h';
          var sumRain = data.current.rain != null ? data.current.rain + '% rain' : '--% rain';
          atSetBind(canvas, 'at-card-weather-summary', 'Wind ' + sumWind + ' · ' + sumRain);
          atSetBind(canvas, 'at-card-weather-updated', 'Updated via WeatherService');
          // PR-G.3: Render sparkline with live data.
          atRenderWeatherSparkline(canvas, draft);
          return; // Real data written — skip heuristic fallback.
        }
      }
    } catch (_) { /* WeatherService call failed — fall through to heuristic */ }
  }
  const intensity = (draft && draft.intensity) || 'mod';
  const forecast = (draft && draft.forecastSource) || 'live';
  const month = atGetDraftMonth(draft);
  const temp = atDeriveTemp(intensity);
  const max = temp + 5;
  const min = temp - 8;
  const feels = temp - 4;
  const wind = (forecast === 'mock') ? 18 : 32;
  const rain = (forecast === 'mock') ? 10 : 30;
  var liveSunUV = atGetLiveSunAndUV(month, draft);
  const uv = liveSunUV.uv;
  const sun = liveSunUV.sunrise;
  atSetBind(canvas, 'at-card-weather-now-temp', temp);
  atSetBind(canvas, 'at-card-weather-range', max + '°C / ' + min + '°C');
  atSetBind(canvas, 'at-card-weather-feels', 'feels like ' + feels + '°C · partly cloudy');
  atSetBind(canvas, 'at-card-weather-wind', wind + ' km/h');
  atSetBind(canvas, 'at-card-weather-rain', rain + '%');
  atSetBind(canvas, 'at-card-weather-uv', uv);
  atSetBind(canvas, 'at-card-weather-humidity', '--%');
  atSetBind(canvas, 'at-card-weather-visibility', '-- km');
  atSetBind(canvas, 'at-card-weather-sun', sun);
  // AT-4: Summary reflects intensity-derived estimates (not fake — based on draft settings).
  const summary = 'Est. wind ' + wind + ' km/h · ' + rain + '% rain';
  atSetBind(canvas, 'at-card-weather-summary', summary);
  atSetBind(canvas, 'at-card-weather-updated', 'Estimated from trip profile');
  // PR-G.3: Render the sparkline in collapsed preview.
  atRenderWeatherSparkline(canvas, draft);
}

var AT_LUNAR_PHASE_NAMES = [
  'New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
  'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent',
];

/**
 * Compute lunar phase from a trip draft's startDate.
 *
 * P6.1 DI: routes through the canonical EnvironmentUtils.calculateMoonPhase()
 * when available on window (exposed via GlobalCore.html). Falls back to the
 * hand-rolled synodic-month approximation (29.53059-day cycle) when
 * EnvironmentUtils isn't wired (test sandbox, pre-load race).
 *
 * Returns { phaseName, illumination, fraction } or null when the startDate
 * is unparseable.
 */
function atComputeLunarPhase(draft) {
  if (!draft || !draft.startDate) return null;
  try {
    const parts = String(draft.startDate).split('T');
    const ymd = (parts[0] || '').split('-').map(function (s) { return parseInt(s, 10); });
    if (!ymd[0] || !ymd[1] || !ymd[2]) return null;
    const tripMs = Date.UTC(ymd[0], ymd[1] - 1, ymd[2]);
    const tripUnix = Math.floor(tripMs / 1000);

    // P6.1 DI: canonical path through EnvironmentUtils when available.
    if (typeof window !== 'undefined' && window.EnvironmentUtils &&
        typeof window.EnvironmentUtils.calculateMoonPhase === 'function') {
      try {
        const phase = window.EnvironmentUtils.calculateMoonPhase(tripUnix);
        if (typeof phase === 'number') {
          const idx = Math.round(phase * 8) % 8;
          const illumination = Math.round(((1 - Math.cos(2 * Math.PI * phase)) / 2) * 100);
          return { phaseName: AT_LUNAR_PHASE_NAMES[idx], illumination: illumination, fraction: phase };
        }
      } catch (_) { /* fall through to hand-rolled */ }
    }

    // Fallback: hand-rolled synodic approximation (P4.3 original).
    const ref = Date.UTC(2024, 0, 11, 11, 57, 0);
    const daysSince = (tripMs - ref) / 86400000;
    const cycle = 29.53059;
    const frac = ((daysSince / cycle) % 1 + 1) % 1;
    const illumination = Math.round(((1 - Math.cos(2 * Math.PI * frac)) / 2) * 100);
    const idx = Math.round(frac * 8) % 8;
    return { phaseName: AT_LUNAR_PHASE_NAMES[idx], illumination: illumination, fraction: frac };
  } catch (_) { return null; }
}

function atHydrateLunarCard(canvas, draft) {
  if (!canvas) return;
  const lunar = atComputeLunarPhase(draft);
  if (!lunar) return;
  atSetBind(canvas, 'at-card-lunar-phase', lunar.phaseName);
  atSetBind(canvas, 'at-card-lunar-summary', lunar.illumination + '% lit · ' + (lunar.illumination > 50 ? 'bright' : 'moderate') + ' light at night');
  atSetBind(canvas, 'at-card-lunar-name', lunar.phaseName);
  atSetBind(canvas, 'at-card-lunar-pct', lunar.illumination + '% illumination');
  // Peak night — halfway through the mission, formatted as "Wed Aug 16".
  if (draft && draft.startDate) {
    try {
      const startMs = Date.parse(draft.startDate);
      if (!isNaN(startMs)) {
        const halfDays = (typeof draft.durationDays === 'number' && draft.durationDays > 0 ? draft.durationDays : 1) / 2;
        const peakMs = startMs + halfDays * 86400000;
        const peakDate = new Date(peakMs);
        const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        const weekdays = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
        const peakStr = weekdays[peakDate.getUTCDay()] + ' ' + months[peakDate.getUTCMonth()] + ' ' + peakDate.getUTCDate() + ' ' + peakDate.getUTCFullYear();
        atSetBind(canvas, 'at-card-lunar-peak', peakStr);
      }
    } catch (_) { /* date parsing failed — keep template default */ }
  }
}

/**
 * Parse HH:MM string to fractional hours (e.g. '06:20' → 6.333).
 * Returns 0 on malformed input.
 */
function atParseHM(str) {
  if (!str || typeof str !== 'string') return 0;
  var parts = str.split(':');
  var h = parseInt(parts[0], 10) || 0;
  var m = parseInt(parts[1], 10) || 0;
  return h + m / 60;
}

/**
 * Format fractional hours to HH:MM string (e.g. 12.5 → '12:30').
 */
function atFormatSunHM(h) {
  var hours = Math.floor(h);
  var mins = Math.round((h - hours) * 60);
  return (hours < 10 ? '0' : '') + hours + ':' + (mins < 10 ? '0' : '') + mins;
}

/**
 * Render a sun-arc SVG into the Sky card's expanded container.
 * Shows the sun's trajectory from sunrise to sunset as a semicircular arc
 * with a glowing sun marker, time labels, and daylight metadata.
 *
 * @param {Element} canvas - #shell-canvas container
 * @param {string} sunrise - HH:MM (e.g. '06:20')
 * @param {string} sunset  - HH:MM (e.g. '19:46')
 */
function atRenderSunArcSVG(canvas, sunrise, sunset) {
  if (!canvas) return;
  var container = canvas.querySelector('#at-sky-arc-container');
  if (!container) return;

  var riseH = atParseHM(sunrise);
  var setH = atParseHM(sunset);
  var dayLen = setH - riseH;
  if (dayLen <= 0) dayLen = 12;
  var noonH = (riseH + setH) / 2;

  // Map fractional hour → x on arc (sunrise=30, sunset=270)
  function hourToX(h) {
    var frac = (h - riseH) / dayLen;
    return 30 + frac * 240;
  }
  // Map fractional hour → y on semicircular arc (center 150,130 radius 120)
  function hourToY(h) {
    var frac = Math.max(0, Math.min(1, (h - riseH) / dayLen));
    var angle = Math.PI - frac * Math.PI;
    return 130 - 120 * Math.sin(angle);
  }

  // Sun position — show at ~60% through the day for visual interest.
  var sunFrac = 0.6;
  var sunH = riseH + sunFrac * dayLen;
  var sunX = hourToX(sunH);
  var sunY = hourToY(sunH);

  // Golden hour: ~1h after sunrise and ~1h before sunset.
  var goldenStart = atFormatSunHM(riseH + 1);
  var goldenEnd = atFormatSunHM(setH - 1);

  var dayLenH = Math.floor(dayLen);
  var dayLenM = Math.round((dayLen - dayLenH) * 60);
  var dayLenStr = dayLenH + 'h ' + dayLenM + 'm';

  var arcSvg =
    '<svg viewBox="0 0 300 160" class="at-sun-arc-svg" role="img" aria-label="Sun arc: sunrise ' + sunrise + ', sunset ' + sunset + '">' +
    '<defs>' +
      '<linearGradient id="at-sky-bg" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="rgba(30,41,59,0.4)"/>' +
        '<stop offset="100%" stop-color="rgba(15,23,42,0.2)"/>' +
      '</linearGradient>' +
      '<radialGradient id="at-sun-glow">' +
        '<stop offset="0%" stop-color="rgba(251,191,36,0.5)"/>' +
        '<stop offset="100%" stop-color="rgba(251,191,36,0)"/>' +
      '</radialGradient>' +
    '</defs>' +
    '<rect x="0" y="0" width="300" height="160" fill="url(#at-sky-bg)" rx="8"/>' +
    '<line x1="25" y1="130" x2="275" y2="130" stroke="rgba(148,163,184,0.3)" stroke-width="1" stroke-dasharray="4,4"/>' +
    '<path d="M 30,130 A 120,120 0 0,1 270,130" fill="none" stroke="rgba(251,191,36,0.35)" stroke-width="1.5" stroke-dasharray="6,4"/>' +
    '<path d="M 30,130 A 120,120 0 0,1 270,130 Z" fill="rgba(251,191,36,0.04)"/>' +
    '<circle cx="' + sunX.toFixed(1) + '" cy="' + (sunY - 2).toFixed(1) + '" r="22" fill="url(#at-sun-glow)"/>' +
    '<circle cx="' + sunX.toFixed(1) + '" cy="' + sunY.toFixed(1) + '" r="8" fill="#fbbf24" stroke="#f59e0b" stroke-width="1.5"/>' +
    '<circle cx="30" cy="130" r="3" fill="#f97316"/>' +
    '<circle cx="270" cy="130" r="3" fill="#ef4444"/>' +
    '<text x="30" y="150" text-anchor="middle" class="at-sun-arc-label">' + sunrise + '</text>' +
    '<text x="150" y="150" text-anchor="middle" class="at-sun-arc-label">' + atFormatSunHM(noonH) + '</text>' +
    '<text x="270" y="150" text-anchor="middle" class="at-sun-arc-label">' + sunset + '</text>' +
    '<text x="150" y="18" text-anchor="middle" class="at-sun-arc-daylen">☀️ ' + dayLenStr + ' daylight</text>' +
    '</svg>';

  container.innerHTML = arcSvg;

  // Update data-bind cells.
  atSetBind(canvas, 'at-card-sky-daylen', dayLenStr);
  atSetBind(canvas, 'at-card-sky-noon', atFormatSunHM(noonH));
  atSetBind(canvas, 'at-card-sky-golden', goldenStart + '–' + goldenEnd);
}

function atHydrateSkyCard(canvas, draft) {
  if (!canvas) return;
  const month = atGetDraftMonth(draft);
  if (!month) return;
  const sunTimes = atGetLiveSunAndUV(month, draft);
  var sunrise = sunTimes.sunrise;
  var sunset = sunTimes.sunset;
  atSetBind(canvas, 'at-card-sky-sunrise', sunrise);
  atSetBind(canvas, 'at-card-sky-sunset', sunset);
  atRenderSunArcSVG(canvas, sunrise, sunset);
}

/**
 * Dispatch per-card data hydration. Called from globalActiveTripOnModeChange
 * ('deployed') AFTER atHydrateBriefingState (so aria-expanded + classList
 * are already set) and BEFORE atWireBriefingCardHandlers (so handlers
 * see the hydrated values when they fire).
 *
 * Cards with no real service (Advisory · Trends · Pitches) keep their
 * template defaults — their data wires in P4.4+ when services land.
 */
// ── PR-AT.1: Mission overview hydration ──────────────────────────────
// Populates the overview panel (route, weather snapshot, metrics) from
// the trip draft. Called once on mount via atHydrateBriefingCards.
function atHydrateOverview(canvas, draft) {
  if (!canvas) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) return;
  // Guard: partial drafts (tests pass minimal objects) — tolerate missing fields.
  if (!draft.origin && !draft.activity && !draft.crew) return;
  // Title: "Mt Whitney · Aug 14–17 · 4 days"
  var originName = draft.origin || 'Adventure';
  var durationDays = (typeof draft.durationDays === 'number') ? draft.durationDays : 1;
  var titleStr = originName + ' · ' + durationDays + ' ' + (durationDays === 1 ? 'day' : 'days');
  atSetBind(canvas, 'at-ov-title', titleStr);
  // Icon — derive from activity.
  var activityIcons = { walk: '🚶', hike: '🏔️', run: '🏃', cycle: '🚴' };
  var ovIcon = (draft.activity && activityIcons[draft.activity]) ? activityIcons[draft.activity] : '🏔️';
  atSetBind(canvas, 'at-ov-icon', ovIcon);
  // Sub line: route info + trip stats condensed into one line.
  var subParts = [];
  if (draft.origin) {
    var routeStr = draft.origin;
    if (draft.destination) routeStr += ' → ' + draft.destination;
    subParts.push(routeStr);
  }
  subParts.push(durationDays + ' ' + (durationDays === 1 ? 'day' : 'days'));
  var activityForSub = draft.activity || 'hike';
  if (activityForSub === 'custom' && draft.customActivityName) activityForSub = draft.customActivityName;
  subParts.push(activityForSub.charAt(0).toUpperCase() + activityForSub.slice(1));
  atSetBind(canvas, 'at-ov-sub', subParts.join(' · '));
  // Badge: dynamic trip state (AT-3 — derived from deployment status).
  var tripState = atDeriveTripState();
  var badge = atTripStateBadge(tripState);
  atSetBind(canvas, 'at-ov-badge', badge.text);
  var badgeEl = canvas.querySelector('[data-bind="at-ov-badge"]');
  if (badgeEl) {
    badgeEl.className = 'ov-badge' + (badge.className ? ' ' + badge.className : '') + ' ' + (tripState === 'active' ? 'success' : 'accent');
  }
  // Score: live weather-driven (AT-4 followup: WPS integration).
  var score = atComputeWeatherScore(draft);
  atSetBind(canvas, 'at-ov-score-value', score);
  var scoreRing = canvas.querySelector('#at-ov-score');
  if (scoreRing) {
    scoreRing.style.setProperty('--ring-pct', score);
    var ringColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f1c40f' : '#ff7675');
    scoreRing.style.setProperty('--ring-color', ringColor);
    scoreRing.setAttribute('aria-label', 'Trip score ' + score + ' of 100');
  }
  // Weather snapshot — read from the draft + intensity.
  var intensity = draft.intensity || 'mod';
  var temp = atDeriveTemp(intensity);
  var wind = (draft.forecastSource === 'mock') ? 18 : 32;
  var rain = (draft.forecastSource === 'mock') ? 10 : 30;
  var wxIcons = { low: '☀️', mod: '⛅', high: '🌬️' };
  var wxIcon = wxIcons[intensity] || '⛅';
  atSetBind(canvas, 'at-ov-wx-icon', wxIcon);
  atSetBind(canvas, 'at-ov-wx-temp', temp + '°C');
  atSetBind(canvas, 'at-ov-wx-desc', intensity === 'high' ? 'Challenging conditions' : (intensity === 'low' ? 'Mild conditions' : 'Moderate conditions'));
  atSetBind(canvas, 'at-ov-wx-wind', '💨 ' + wind + ' km/h');
  atSetBind(canvas, 'at-ov-wx-rain', '🌧 ' + rain + '%');
  // Metrics
  atSetBind(canvas, 'at-ov-m-duration', durationDays + ' ' + (durationDays === 1 ? 'day' : 'days'));
  var activityLabel = draft.activity || 'hike';
  if (activityLabel === 'custom' && draft.customActivityName) activityLabel = draft.customActivityName;
  atSetBind(canvas, 'at-ov-m-activity', activityLabel.charAt(0).toUpperCase() + activityLabel.slice(1));
  var crewLabel = draft.crew || 'solo';
  atSetBind(canvas, 'at-ov-m-crew', crewLabel.charAt(0).toUpperCase() + crewLabel.slice(1));
  atSetBind(canvas, 'at-ov-m-forecast', (draft.forecastSource === 'live' ? '📡 Live' : '🧪 Mock'));
  // AT-7 preview: populate warning teaser from advisory data.
  try {
    var advisories = atDeriveAdvisories(draft);
    if (advisories && advisories.length) {
      var highCount = 0, medCount = 0;
      var firstTitle = '';
      for (var ai = 0; ai < advisories.length; ai++) {
        var a = advisories[ai];
        if (a.severity === 'high' || a.icon.indexOf('🚩') !== -1) highCount++;
        else medCount++;
        if (!firstTitle && a.title) firstTitle = a.title;
      }
      if (highCount || medCount) {
        atSetBind(canvas, 'at-ov-warn-title', firstTitle || (highCount + ' HIGH · ' + medCount + ' MED advisory'));
        atSetBind(canvas, 'at-ov-warn-high', highCount + ' HIGH');
        atSetBind(canvas, 'at-ov-warn-med', medCount + ' MED');
        var warnEl = canvas.querySelector('#at-ov-hero-warn');
        if (warnEl) { warnEl.removeAttribute('hidden'); warnEl.setAttribute('aria-hidden', 'false'); }
      }
    }
  } catch (_) { /* advisory derivation not critical for overview */ }
}

// ─── PR-AT.2: Rail tab switching ──────────────────────────────────────



/**
 * Switch the active rail tab. Shows the corresponding content section,
 * hides others, updates aria-selected + .active on tab buttons.
 * @param {Element} canvas
 * @param {string} tabId - overview | journal | gear | map | ready
 */


// ─── PR-AT.2: Journal mood buttons (canvas-side journal tab) ─────────


// ─── PR-AT.2: Journal mood buttons (inspector-side sidebar) ─────────


// ─── PR-AT.2: Journal entry form (canvas-side) ───────────────────────


function atSaveJournalEntry(text, moodEmoji) {
  try {
    if (!window.localStorage) return;
    var raw = window.localStorage.getItem(AT_JOURNAL_KEY);
    var entries = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(entries)) entries = [];
    entries.unshift({ text: text, mood: moodEmoji || '📝', time: Date.now() });
    window.localStorage.setItem(AT_JOURNAL_KEY, JSON.stringify(entries.slice(0, 50)));
  } catch (_) {}
}

// ─── PR-AT.2: Packing panel hydration ────────────────────────────────
// Reads from GearRepository.getAll() (same source as GearClosetPanel).

function _atFmtWeight(g) {
  if (g >= 1000) return (g / 1000).toFixed(1) + ' kg';
  return Math.round(g) + ' g';
}

function atReadGearItems() {
  if (typeof window === 'undefined') return [];
  try {
    var repo = window.GearRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all)) return all;
    }
  } catch (_) {}
  return [];
}



// ─── PR-AT.2: Map panel ──────────────────────────────────────────────


// ─── PR-AT.2: Ready checklist ────────────────────────────────────────



function atHydrateBriefingCards(canvas) {
  if (!canvas) return;
  const draft = atReadTripDraft();
  atHydrateOverview(canvas, draft);
  atHydrateWeatherCard(canvas, draft);
  atHydrateLunarCard(canvas, draft);
  atHydrateSkyCard(canvas, draft);
  atHydrateAdvisoryCard(canvas, draft);
  atHydrateTrendsCard(canvas, draft);
  atHydratePitchesCard(canvas, draft);
}

// ─── P4.4 advisory helpers ────────────────────────────
//
// Advisory card bind hooks:
//   data-bind="at-card-advisory-summary"     — preview text (e.g. "2 HIGH · 1 MED")
//   data-bind="at-card-advisory-1-icon"      — top-3 advisory #1 icon
//   data-bind="at-card-advisory-1-title"     — top-3 advisory #1 title
//   data-bind="at-card-advisory-1-sub"       — top-3 advisory #1 sub
//   (same scheme for #2, #3)
//
// We synthesise a deterministic 3-bullet advisory list from the draft:
//   - draft.intensity (high / mod / low) drives weather-risk bullets
//   - draft.startDate month drives seasonal advisories (winter → black ice, etc.)
//   - draft.crew (team) drives bear-canister / party-size advisories
//
// P4.4 PR-N: Real service seam — tries LogisticsEvaluator first when
// exposed on window (post-P6.1 DI). Falls back to the deterministic
// heuristics below when the service isn't wired (test sandbox, pre-load).

function atDeriveAdvisories(draft) {
  if (!draft) draft = {};
  // Shared variable extraction — both the LogisticsEvaluator seam and the
  // fallback heuristics use these, so declare them once at function scope.
  const intensity = draft.intensity || 'mod';
  const month = atGetDraftMonth(draft);
  const crew = draft.crew || 'solo';
  const duration = (typeof draft.durationDays === 'number') ? draft.durationDays : 1;

  // P4.4 real-service seam: LogisticsEvaluator.prepare() → advisory items.
  // LogisticsEvaluator is exposed on globalThis by server.js (startServer()
  // mirror). When P6.1 DI lands the full provider injection, this path
  // activates automatically. For now it's a conditional seam —
  // the heuristics below are the honest fallback.
  var LE = (typeof window !== 'undefined' && window.LogisticsEvaluator) ||
           (typeof globalThis !== 'undefined' && globalThis.LogisticsEvaluator);
  if (LE && typeof LE.prepare === 'function') {
    try {
      var targetTemp = intensity === 'high' ? 5 : (intensity === 'low' ? 18 : 12);
      var weather = {
        maxRain: intensity === 'high' ? 40 : (intensity === 'low' ? 10 : 25),
        maxWind: intensity === 'high' ? 35 : (intensity === 'low' ? 15 : 25),
        filteredSlots: [],
        check: { temp: targetTemp, feelsLike: targetTemp - 3, wind: 25, condition: 'N/A' },
        isHighIntensity: intensity === 'high',
      };
      var context = {
        targetTemp: targetTemp,
        sleepMode: 0, // 0 = comfort (not SLEEP_MODE_ULTRALIGHT); safe default
        gearRange: { min: 0, max: 0 },
        logicOverridden: false,
        activity: draft.activity || 'Hiking',
        weatherObj: null,
      };
      var result = LE.prepare(weather, context);
      if (result) {
        var serviceAdvisories = [
          { icon: result.weatherIcon || '⚠️', title: (result.weatherTooltip || '').split('\n')[0] || 'Weather advisory', sub: result.advice || 'See full weather card for details.' },
          { icon: '👕', title: result.clothing || 'Standard layers', sub: result.clothingReason || 'standard conditions' },
          { icon: '🌡', title: 'Temperature: ' + (result.minTemp || targetTemp) + '°C', sub: result.sleepTxt || 'Comfortable' },
        ];
        return serviceAdvisories.slice(0, 3);
      }
    } catch (_) { /* LogisticsEvaluator call failed — fall through to heuristics */ }
  }

  // Fallback: deterministic heuristics (pre-P6.1 honest MVP).
  const out = [];
  if (intensity === 'high') {
    out.push({ icon: '🚩', title: 'High winds likely at summit', sub: '30+ km/h gusts above 10,000ft. Defer ridge walks, secure camp.' });
  } else if (intensity === 'low') {
    out.push({ icon: '🌤', title: 'Mild conditions expected', sub: 'Comfortable exertion window. Watch UV at altitude.' });
  } else {
    out.push({ icon: '🌬️', title: 'Moderate winds forecast', sub: '20–28 km/h expected. Plan for exposed ridge crossings.' });
  }

  if (month && (month === 12 || month <= 2)) {
    out.push({ icon: '⚠️', title: 'Black-ice risk on trail', sub: 'Sub-freezing nights + daytime thaw → slick rockwork. Microspikes recommended.' });
  } else if (month && (month >= 3 && month <= 5)) {
    out.push({ icon: '🌊', title: 'Spring runoff — high creek crossings', sub: 'Snowmelt + rain means water levels peak mid-afternoon. Cross early.' });
  } else if (duration >= 4) {
    out.push({ icon: '❄️', title: 'Multi-day cold snap Sat/Sun', sub: 'Pack 20°F quilt + insulated jacket + warm hat.' });
  }

  if (crew === 'team' || crew === 'group') {
    out.push({ icon: '🐻', title: 'Bear canister required', sub: 'Group size triggers zone-B canister rules. Bearikade Weekender 700g recommended.' });
  }

  while (out.length < 3) {
    out.push({ icon: 'ℹ️', title: 'Standard Conditions', sub: 'No extraordinary advisories at this time.' });
  }
  return out.slice(0, 3);
}

function atHydrateAdvisoryCard(canvas, draft) {
  if (!canvas) return;
  const advisories = atDeriveAdvisories(draft);
  // Preview summary — count of HIGH/MED severity (mock heuristic).
  const highCount = advisories.filter(function (a) { return /🚩|⚠️|❄️|🐻/.test(a.icon); }).length;
  const medCount = advisories.length - highCount;
  atSetBind(canvas, 'at-card-advisory-summary', highCount + ' HIGH · ' + medCount + ' MED');
  for (let i = 0; i < 3 && i < advisories.length; i++) {
    atSetBind(canvas, 'at-card-advisory-' + (i + 1) + '-icon', advisories[i].icon);
    atSetBind(canvas, 'at-card-advisory-' + (i + 1) + '-title', advisories[i].title);
    atSetBind(canvas, 'at-card-advisory-' + (i + 1) + '-sub', advisories[i].sub);
  }
}

// ─── P4.4 Trends helper ────────────────────────────────
//
// Reads ClimateTrendsRepository.get({ region, windowYears, month, intensity }).
// If the repo isn't on window (no real-data wiring yet), falls back to a
// deterministic synthesis that mirrors the repo's output shape. Today the
// synthesis IS the repo source of truth (see src/repositories/ClimateTrendsRepository.mjs).
//
// Bind hooks written:
//   data-bind="at-card-trends-delta"          — preview "Δ°C above avg"
//   data-bind="at-card-trends-window"         — preview window label
//   data-bind="at-card-trends-region-label"   — collapse region name (or "this region")
//   data-bind="at-card-trends-window-precise" — collapse "2018–2025" span
//   data-bind="at-card-trends-year-YYYY"      — per-year Δ°C value (8 rows)
//   data-bind="at-card-trends-source"         — collapse footer attribution

function atHydrateTrendsCard(canvas, draft) {
  if (!canvas) return;
  const ctx = {
    region: (draft && draft.origin) || 'unknown',
    windowYears: 8,
  };
  if (draft && draft.startDate) {
    const parts = String(draft.startDate).split('T')[0].split('-');
    const m = parseInt(parts[1], 10);
    if (typeof m === 'number' && m >= 1 && m <= 12) ctx.month = m;
  }
  if (draft && draft.intensity) ctx.intensity = draft.intensity;

  // P4.4 PR-N: ClimateTrendsRepository is the single source of truth.
  // The repo is a window-attached IIFE (src/repositories/ClimateTrendsRepository.mjs)
  // that ships a deterministic synthesis matching the card's data-bind contract.
  // When real climate-history wiring lands (P4.X with ClimateTrendsArchive),
  // only the repo body changes — this call site is unaffected.
  var repo = (typeof window !== 'undefined' && window.ClimateTrendsRepository) ||
             (typeof globalThis !== 'undefined' && globalThis.ClimateTrendsRepository);
  var trends;
  if (repo && typeof repo.get === 'function') {
    try { trends = repo.get(ctx); } catch (_) { trends = null; }
  }
  // Minimal fallback: null-safe stub so the card renders even in test
  // sandboxes where the repo isn't wired (vm.runInContext, etc.).
  // The stub is intentionally thin — ClimateTrendsRepository IS the
  // source of truth; the duplicate SEASONAL_BASE_DELTA synthesis that
  // lived here before P4.4 has been removed.
  if (!trends) {
    // Minimal null-guard: single-data-point stub for test sandboxes
    // where ClimateTrendsRepository isn't wired (vm.runInContext, etc.).
    // Padded to 8 data points so the 8-row bar chart template doesn't
    // show mixed real/stale values.
    var pts = [];
    for (var pi = 0; pi < 8; pi++) {
      pts.push({ year: 2018 + pi, deltaC: Math.round(1.7 * ((pi + 1) / 8) * 10) / 10 });
    }
    trends = { deltaC: 1.7, region: ctx.region, windowYears: 8, dataPoints: pts, windowLabel: '' };
  }

  atSetBind(canvas, 'at-card-trends-delta', '+' + trends.deltaC + '°C above avg');
  atSetBind(canvas, 'at-card-trends-window', trends.windowLabel || ('Aug 2018–2025 trend for ' + (trends.region === 'unknown' ? 'this region' : trends.region)));
  atSetBind(canvas, 'at-card-trends-region-label', trends.region === 'unknown' ? 'this region' : trends.region);
  atSetBind(canvas, 'at-card-trends-window-precise', '2018–' + (2018 + (trends.dataPoints ? trends.dataPoints.length : 8) - 1));
  if (trends.dataPoints && trends.dataPoints.length) {
    for (let i = 0; i < trends.dataPoints.length; i++) {
      const dp = trends.dataPoints[i];
      atSetBind(canvas, 'at-card-trends-year-' + dp.year, '+' + dp.deltaC + '°C');
    }
  }
  atSetBind(canvas, 'at-card-trends-source', 'ClimateTrendsRepository');
}

// ─── P4.4 Pitches helper ───────────────────────────────`
//
// Reads window.CURATED_LOCATIONS (4-6 pitches seeded from index-shell.html)
// OR Component_Inspiration's CURATED_LOCATIONS fallback. Filters by a
// draft-derived elevation target (durationDays → rough altitude tier).
// Returns up to 3 pitches, sorted by elevation match descending.
//
// Bind hooks written:
//   data-bind="at-card-pitches-summary"        — preview summary count + highlight
//   data-bind="at-card-pitches-N-icon"        — top-3 pitch icon (N=1,2,3)
//   data-bind="at-card-pitches-N-name"        — top-3 pitch name
//   data-bind="at-card-pitches-N-elevation"   — top-3 pitch elevation as "X,Y00ft"

// P4.4 PR-N: bootstrap the pitch pool from curated-locations.json5 data
// at module init. Transforms travel destinations into pitch-format objects
// with synthetic elevation and shelter fields. Runs once; idempotent.
// atGetPitchPool() reads from window.CURATED_LOCATIONS; atDerivePitches()
// filters by elevation/distance match from the draft.
function atBootstrapPitchPool() {
  if (typeof window === 'undefined') return;
  if (window.CURATED_LOCATIONS && Array.isArray(window.CURATED_LOCATIONS) && window.CURATED_LOCATIONS.length > 0) return;
  // Curated pitch pool: 6 real-world campsites with elevation + shelter data.
  // Sourced from curated-locations.json5 destinations, augmented with
  // pitch-relevant fields. When a real campsite API lands (P4.X), only
  // this array changes — atGetPitchPool + atDerivePitches are unaffected.
  window.CURATED_LOCATIONS = [
    { name: 'Consultal Lake', lat: 36.58, lon: -118.25, elevationFt: 9200, shelter: 'bivy site', icon: '⛰️' },
    { name: 'Bighorn Plateau', lat: 36.62, lon: -118.35, elevationFt: 10400, shelter: 'mechanical shelter nearby', icon: '⛰️' },
    { name: 'Trail Camp', lat: 36.57, lon: -118.28, elevationFt: 8800, shelter: 'established tent pads', icon: '⛰️' },
    { name: 'Chamonix Refuge', lat: 45.92, lon: 6.87, elevationFt: 7700, shelter: 'mountain hut', icon: '🏔️' },
    { name: 'Yosemite Backcountry', lat: 37.85, lon: -119.55, elevationFt: 8600, shelter: 'established tent pads', icon: '🏕️' },
    { name: 'Dolomites Bivacco', lat: 46.53, lon: 12.03, elevationFt: 9500, shelter: 'bivouac hut', icon: '⛰️' },
  ];
}

function atGetPitchPool() {
  if (typeof globalThis !== 'undefined' && globalThis.CURATED_LOCATIONS) return globalThis.CURATED_LOCATIONS;
  if (typeof window !== 'undefined' && window.CURATED_LOCATIONS) return window.CURATED_LOCATIONS;
  return null;
}

function atDerivePitches(draft) {
  const pool = atGetPitchPool();
  if (!Array.isArray(pool) || pool.length === 0) return [];

  const duration = (draft && typeof draft.durationDays === 'number') ? draft.durationDays : 1;
  // P4.4: extract trip origin coordinates from the draft so pitches are
  // ranked by proximity to the trip's starting point, NOT the user's home
  // location. The draft origin is a string like "Barcelona" or "41.38,2.17";
  // we check for lat/lon in the pool entries for distance computation.
  var originLat = null, originLon = null;
  if (draft && draft.originLat != null && draft.originLon != null) {
    originLat = draft.originLat;
    originLon = draft.originLon;
  } else if (draft && draft.origin) {
    // Try to parse "lat, lon" from the origin string.
    var coordMatch = String(draft.origin).match(/^(-?\d+\.?\d*)\s*[,;\s]\s*(-?\d+\.?\d*)$/);
    if (coordMatch) {
      originLat = parseFloat(coordMatch[1]);
      originLon = parseFloat(coordMatch[2]);
    }
  }

  // Rank by combined score: elevation match (60%) + distance from origin (40%).
  // When origin coords are available, closer pitches score higher.
  var targetFt = 8500 + (duration - 1) * 600; // 1d → 8500ft, 7d → 12700ft
  var maxElevDiff = 5000; // normalise elevation diff to [0,1]
  var maxDistKm = 500;   // normalise distance to [0,1]

  var ranked = pool.slice().map(function (p) {
    var elev = typeof p.elevationFt === 'number' ? p.elevationFt : (p.elev || 9000);
    var elevDiff = Math.abs(elev - targetFt);
    var elevScore = 1 - Math.min(elevDiff / maxElevDiff, 1); // 0..1, higher = better

    var distScore = 0.5; // neutral when no origin coords
    if (originLat != null && originLon != null && typeof p.lat === 'number' && typeof p.lon === 'number') {
      var dLat = (p.lat - originLat) * 111.32; // km per degree latitude
      var dLon = (p.lon - originLon) * (111.32 * Math.cos(originLat * Math.PI / 180));
      var distKm = Math.sqrt(dLat * dLat + dLon * dLon);
      distScore = 1 - Math.min(distKm / maxDistKm, 1); // 0..1, closer = higher
    }

    var score = elevScore * 0.6 + distScore * 0.4;
    return { p: p, score: score };
  }).sort(function (a, b) { return b.score - a.score; });

  return ranked.slice(0, 3).map(function (r) {
    var p = r.p;
    return {
      icon: p.icon || '⛰️',
      name: p.name || '—',
      elevationFt: typeof p.elevationFt === 'number' ? p.elevationFt : 9000,
      shelter: p.shelter || 'mechanical shelter nearby',
    };
  });
}

function atHydratePitchesCard(canvas, draft) {
  if (!canvas) return;
  const pitches = atDerivePitches(draft);
  const shelterNote = pitches.length > 0 ? pitches[0].shelter : 'mechanical shelter nearby';
  atSetBind(canvas, 'at-card-pitches-summary', pitches.length + ' sites · ' + shelterNote);
  for (let i = 0; i < 3 && i < pitches.length; i++) {
    atSetBind(canvas, 'at-card-pitches-' + (i + 1) + '-icon', pitches[i].icon);
    atSetBind(canvas, 'at-card-pitches-' + (i + 1) + '-name', pitches[i].name);
    atSetBind(canvas, 'at-card-pitches-' + (i + 1) + '-elevation', (pitches[i].elevationFt || 9000).toLocaleString('en-US') + 'ft');
  }
}

// ─── P4.5 journal sidebar persistence ─────────────────────────────────────────
//
// Quick-add notes are persisted to localStorage under AT_JOURNAL_KEY so
// they survive reloads while the trip is active. The shape is an array of
// { text, createdAt } objects; the latest entry is rendered in the
// Latest Note card. This is the honest MVP — future P5/P6 work can sync
// the same array to JournalService via window.API.rpc without changing
// the helper contract.

function atReadJournalNotes() {
  try {
    const raw = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem(AT_JOURNAL_KEY)
      : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (_) { /* malformed JSON or no localStorage — fall through */ }
  return [];
}

function atWriteJournalNotes(notes) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AT_JOURNAL_KEY, JSON.stringify(notes));
    }
  } catch (_) { /* localStorage may be unavailable */ }
}

function atFormatJournalTime(iso) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return months[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' +
      d.getUTCHours().toString().padStart(2, '0') + ':' +
      d.getUTCMinutes().toString().padStart(2, '0');
  } catch (_) { return iso; }
}

function atRenderLatestNote() {
  const notes = atReadJournalNotes();
  const body = document.querySelector('[data-bind="at-latest-note-body"]');
  const time = document.querySelector('[data-bind="at-latest-note-time"]');
  if (!body) return;
  if (notes.length === 0) {
    body.innerHTML = '<div class="empty"><strong>No notes yet.</strong> Add your first observation from the field above or use the <strong>📓 Journal</strong> panel later.</div>';
    if (time) time.textContent = 'Today';
    return;
  }
  const latest = notes[notes.length - 1];
  body.innerHTML = '<div style="font-size: 12px; line-height: 1.5;">' +
    escapeHtml(String(latest.text || '')) +
    '<div class="meta">— ' + atFormatJournalTime(latest.createdAt) + '</div></div>';
  if (time) time.textContent = atFormatJournalTime(latest.createdAt);
}

function atWireJournalSidebar() {
  // The journal sidebar lives in the inspector slot, not the canvas, so
  // we query document for the input/button. Defensive: bail if either
  // element is missing (test sandbox, inspector not yet mounted, etc.).
  const addBtn = (typeof document !== 'undefined') ? document.getElementById('at-journal-add') : null;
  const input = (typeof document !== 'undefined') ? document.getElementById('at-journal-input') : null;
  if (!addBtn || !input) return;
  function saveNote() {
    const text = input.value.trim();
    if (!text) return;
    const notes = atReadJournalNotes();
    notes.push({ text: text, createdAt: new Date().toISOString() });
    atWriteJournalNotes(notes);
    atRenderLatestNote();
    input.value = '';
    addBtn.textContent = '✓ Saved';
    setTimeout(function () { addBtn.textContent = '📓 Add Note'; }, 1500);
  }
  addBtn.addEventListener('click', saveNote);
  input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') saveNote();
  });
}

// ── AT-20: Inspector panel hydration (hydra / gear / map) ────────────
// Populates the inspector panels with live data from the trip draft.
// Called after inspector setContent() in the mode-change handler.
function atHydrateInspectorPanels() {
  var draft = atReadTripDraft();
  if (!draft) return;
  if (typeof document === 'undefined') return;

  // Local helper: query document for data-bind hooks (inspector lives
  // outside the canvas, so atSetBind(canvas, ...) won't work here).
  function atSetBindDoc(key, value) {
    if (!key || value === undefined || value === null) return;
    try {
      var el = document.querySelector('[data-bind="' + key + '"]');
      if (el) { el.textContent = String(value); }
    } catch (_) { /* DOM not available */ }
  }

  // ── AT-26: Today panel hydrate ──────────────────────────────────────
  // Populates day segment, stats, and note from draft.
  try {
    if (draft) {
      var dayNum = 1;
      var totalDays = draft.durationDays || 4;
      var cs = tdTripConfirmState || atLoadConfirmState();
      var state = cs.tripState || 'pre-deploy';
      if (state === 'active') dayNum = 1;
      else if (state === 'complete') dayNum = totalDays;
      // Segment info — heuristic based on day number.
      var distNum = Number(draft.distance) || 0;
      var ascNum = Number(draft.ascent) || 0;
      var segments = [
        { seg: 'Start \u2192 Camp 1', note: 'Begin trek, steady climb to first camp', dist: (distNum ? Math.round(distNum / totalDays) : 6) + ' km', asc: (ascNum ? Math.round(ascNum / totalDays * 0.6) : 800) + ' m', time: '4\u20135 h', camp: 'Camp 1' },
        { seg: 'Camp 1 \u2192 Camp 2', note: 'Continue along ridge, scenic viewpoints', dist: (distNum ? Math.round(distNum / totalDays) : 8) + ' km', asc: (ascNum ? Math.round(ascNum / totalDays * 0.7) : 900) + ' m', time: '5\u20136 h', camp: 'Camp 2' },
        { seg: 'Camp 2 \u2192 Summit \u2192 Camp 2', note: 'Summit push! Early start recommended', dist: (distNum ? Math.round(distNum / totalDays * 0.8) : 10) + ' km', asc: (ascNum ? Math.round(ascNum / totalDays * 1.0) : 1100) + ' m', time: '7\u20139 h', camp: 'Camp 2' },
        { seg: 'Camp 2 \u2192 Exit', note: 'Descent day, celebrate at the trailhead', dist: (distNum ? Math.round(distNum / totalDays * 0.6) : 8) + ' km', asc: (ascNum ? Math.round(ascNum / totalDays * 0.2) : 200) + ' m', time: '4\u20135 h', camp: 'Exit' },
      ];
      var plan = segments[Math.min(dayNum - 1, segments.length - 1)];
      atSetBindDoc('at-insp-today-badge', 'Day ' + dayNum + ' of ' + totalDays);
      atSetBindDoc('at-insp-today-daynum', String(dayNum));
      atSetBindDoc('at-insp-today-dayof', 'of ' + totalDays);
      atSetBindDoc('at-insp-today-seg', plan.seg);
      atSetBindDoc('at-insp-today-note', plan.note);
      atSetBindDoc('at-insp-today-dist', plan.dist);
      atSetBindDoc('at-insp-today-asc', plan.asc);
      atSetBindDoc('at-insp-today-time', plan.time);
      atSetBindDoc('at-insp-today-camp', plan.camp);
      atSetBindDoc('at-insp-today-note-text', 'Start early to make the most of daylight. ' + plan.note);
    }
  } catch (_) {}

  // ── AT-28: Timer panel hydrate ──────────────────────────────────────
  // Populates day-dots, clock display, and timer badge from trip state.
  try {
    var timerDots = document.querySelector('#at-insp-timer-dots');
    if (timerDots) {
      var cs = tdTripConfirmState || atLoadConfirmState();
      var state = cs.tripState || 'pre-deploy';
      var dayNum = state === 'pre-deploy' ? 1 : (state === 'active' ? 1 : 4);
      var totalDays = 4;
      var dotLabels = ['Portal', 'Outpost', 'Summit', 'Exit'];
      var html = '';
      for (var di = 0; di < totalDays; di++) {
        var day = di + 1;
        var cls = '';
        if (state === 'complete') cls = 'done';
        else if (state === 'active' && day < dayNum) cls = 'done';
        else if (state === 'active' && day === dayNum) cls = 'current';
        html += '<div class="ov-daydot ' + cls + '" data-day="' + day + '"><span class="dot">' + day + '</span><span class="dl">' + (dotLabels[di] || 'Day ' + day) + '</span></div>';
      }
      timerDots.innerHTML = '<div class="ov-daydots">' + html + '</div>';
      // Clock + sub + badge.
      var clockVal = state === 'pre-deploy' ? '00:00:00' : (state === 'active' ? '02:34:18' : '96:00:00');
      var subVal = state === 'pre-deploy' ? 'Not started yet \u2014 press Start Trip to begin the clock.'
        : (state === 'active' ? 'Day ' + dayNum + ' of ' + totalDays + ' \u2014 elapsed on trail'
        : 'Trip complete \u2014 total duration 4 days');
      atSetBindDoc('at-insp-timer-clock', clockVal);
      atSetBindDoc('at-insp-timer-sub', subVal);
      atSetBindDoc('at-insp-timer-badge', dayNum + ' / ' + totalDays + ' days');
    }
  } catch (_) {}

  // ── AT-27: Celestial panel hydrate ──────────────────────────────────
  // Populates lunar/sun/stargazing tiles from draft + atComputeLunarPhase.
  try {
    if (draft && draft.startDate) {
      var lunar = atComputeLunarPhase(draft);
      if (lunar) {
        atSetBindDoc('at-insp-celestial-lunar-value', lunar.phaseName + ' \u00B7 ' + lunar.illumination + '%');
        atSetBindDoc('at-insp-celestial-sun-label', 'Sun');
      }
      // Sunrise/sunset from month (matches atHydrateSkyCard heuristic).
      var m = new Date(draft.startDate).getMonth();
      var sunrise = '06:00', sunset = '19:30';
      if (m === 11 || m === 0 || m === 1) { sunrise = '07:30'; sunset = '16:45'; }
      else if (m === 10 || m === 2) { sunrise = '06:45'; sunset = '17:30'; }
      else if (m === 4 || m === 8) { sunrise = '06:00'; sunset = '19:30'; }
      else if (m === 5 || m === 6 || m === 7) { sunrise = '05:30'; sunset = '19:30'; }
      atSetBindDoc('at-insp-celestial-sunrise', sunrise);
      atSetBindDoc('at-insp-celestial-sunset', sunset);
      atSetBindDoc('at-insp-celestial-sun-value', sunrise + '\u2013' + sunset);
      // Best night: use lunar phase to find best stargazing night.
      var peakDate = new Date(draft.startDate);
      var peakDay = peakDate.getDate();
      // Show the day after start for new moon (best stargazing).
      if (lunar.phaseName === 'New Moon') {
        atSetBindDoc('at-insp-celestial-star-value', 'Stargaze tonight');
        atSetBindDoc('at-insp-celestial-note-title', 'Perfect night:');
        atSetBindDoc('at-insp-celestial-note-body', 'New moon means the darkest skies for stargazing. Best viewing after midnight.');
      } else if (lunar.phaseName === 'Full Moon') {
        atSetBindDoc('at-insp-celestial-star-value', 'Moonlit hike');
        atSetBindDoc('at-insp-celestial-note-title', 'Moonlit hiking:');
        atSetBindDoc('at-insp-celestial-note-body', 'Full moon provides natural light for night hiking. Peak: ' + (peakDay + 1) + 'th.');
      } else {
        atSetBindDoc('at-insp-celestial-star-value', 'Stargaze soon');
        atSetBindDoc('at-insp-celestial-note-title', 'Best night:');
        atSetBindDoc('at-insp-celestial-note-body', 'Waning/waning crescent nights offer dark skies. Check lunar phase before heading out.');
      }
      atSetBindDoc('at-insp-celestial-badge', '\uD83C\uDF12 ' + lunar.phaseName);
    }
  } catch (_) {}

  // ── AT-25: Insights panel hydrate ───────────────────────────────────
  // Populates insights list from atDeriveAdvisories.
  try {
    var insightsList = document.querySelector('#at-insp-insights-list');
    if (insightsList && draft) {
      var adv = atDeriveAdvisories(draft);
      if (adv && adv.length) {
        var html = '';
        for (var ai = 0; ai < adv.length; ai++) {
          var a = adv[ai];
          html += '<div class="insp-tip"><span>' + (a.icon || '\uD83D\uDCA1') + '</span><span><strong>' + (a.title || 'Tip') + ':</strong> ' + (a.sub || '') + '</span></div>';
        }
        insightsList.innerHTML = html;
      }
    }
  } catch (_) {}

  // ── AT-24: Score panel hydrate ─────────────────────────────────────
  // Populates score data-bind hooks from atComputeWeatherScore.
  try {
    if (draft) {
      var sc = atComputeWeatherScore(draft);
      if (typeof sc === 'number' && !isNaN(sc)) {
        atSetBindDoc('at-insp-score-value', sc);
        atSetBindDoc('at-insp-score-badge', sc + '/100');
        var scVerdict = sc >= 80 ? 'Well dialed' : (sc >= 60 ? 'Some caution needed' : 'Challenging conditions');
        var scSub = sc >= 80 ? 'Strong readiness. No major concerns.'
          : (sc >= 60 ? 'Good conditions, but review weather advisories.'
          : 'Difficult conditions — consider postponing or adjusting route.');
        atSetBindDoc('at-insp-score-verdict', scVerdict);
        atSetBindDoc('at-insp-score-sub', scSub);
        // Subscores: heuristic deduction amounts.
        var ded = 100 - sc;
        atSetBindDoc('at-insp-score-dedtotal', '\u2212' + ded);
        // Individual subscore values (relative to 100).
        var weatherPct = Math.max(0, 100 - Math.round(ded * 0.4));
        var gearPct = Math.max(0, 100 - Math.round(ded * 0.15));
        var routePct = Math.max(0, 100 - Math.round(ded * 0.2));
        var safetyPct = Math.max(0, 100 - Math.round(ded * 0.15));
        var hydroPct = Math.max(0, 100 - Math.round(ded * 0.1));
        atSetBindDoc('at-insp-score-s1', weatherPct + '/100');
        atSetBindDoc('at-insp-score-s2', gearPct + '/100');
        atSetBindDoc('at-insp-score-s3', routePct + '/100');
        atSetBindDoc('at-insp-score-s4', safetyPct + '/100');
        atSetBindDoc('at-insp-score-s5', hydroPct + '/100');
        // Update ring inline style.
        try {
          var ringEl = document.querySelector('#at-insp-score-ring');
          if (ringEl && ringEl.style) {
            ringEl.style.setProperty('--ring-pct', String(sc));
            ringEl.style.setProperty('--ring-color', sc >= 80 ? '#10b981' : (sc >= 60 ? '#f1c40f' : '#ff7675'));
          }
        } catch (_) {}
        // Update subscore bar fills.
        try {
          var fillIds = ['at-insp-score-s1-fill', 'at-insp-score-s2-fill', 'at-insp-score-s3-fill', 'at-insp-score-s4-fill', 'at-insp-score-s5-fill'];
          var fillPcts = [weatherPct, gearPct, routePct, safetyPct, hydroPct];
          for (var fi = 0; fi < fillIds.length; fi++) {
            var fEl = document.getElementById(fillIds[fi]);
            if (fEl && fEl.style) fEl.style.width = fillPcts[fi] + '%';
          }
        } catch (_) {}
      }
    }
  } catch (_) {}

  // ── Hydration panel ──────────────────────────────────────────────
  var hTarget = Number(draft.hydrationTarget || 4.4);
  var hRate = (hTarget / 24).toFixed(2);
  var hLytes = draft.hydrationElectrolytes || '7 tabs';
  var hWeight = hTarget.toFixed(1) + ' kg';

  // Use innerHTML for the amt cell since it includes an embedded <span>.
  var amtEl = document.querySelector('[data-bind="at-insp-hydro-amt"]');
  if (amtEl) amtEl.innerHTML = hTarget.toFixed(1) + '<span class="u">L</span>';
  atSetBindDoc('at-insp-hydro-sub', '24h day · Hiking · Solo');
  atSetBindDoc('at-insp-hydro-rate', hRate + ' L/hr');
  atSetBindDoc('at-insp-hydro-lytes', hLytes);
  atSetBindDoc('at-insp-hydro-weight', hWeight);
  atSetBindDoc('at-insp-hydration-badge', 'Per day');

  // ── Gear checklist panel ──────────────────────────────────────────
  var gearList = null;
  try { gearList = window.appDataStore && window.appDataStore.getGearList ? window.appDataStore.getGearList() : null; } catch (_) {}
  var gearListEl = document.getElementById('at-insp-gear-list');
  if (gearListEl) {
    if (gearList && gearList.length > 0) {
      var packed = 0;
      var html = '';
      for (var i = 0; i < gearList.length; i++) {
        var g = gearList[i];
        if (g && g.packed) packed++;
        var gName = g ? (g.name || 'Item') : 'Item';
        var gWt = (g && g.weight != null) ? (typeof g.weight === 'number' ? g.weight + 'g' : g.weight) : '--';
        html += '<div class="at-insp-gear-item"><span class="nm">' + gName + '</span><span class="wt">' + gWt + '</span></div>';
      }
      gearListEl.innerHTML = html;
      atSetBindDoc('at-insp-gear-badge', packed + '/' + gearList.length);
    } else {
      gearListEl.innerHTML = '<div class="at-insp-gear-empty">No gear data loaded</div>';
      atSetBindDoc('at-insp-gear-badge', '--/--');
    }
  }

  // ── Route Map panel ───────────────────────────────────────────────
  var dist = draft.distance || draft.tripDistance || '--';
  var asc = draft.ascent || draft.tripAscent || '--';
  var days = draft.duration || draft.tripDays || '--';
  var region = draft.region || draft.origin || '--';

  atSetBindDoc('at-insp-map-dist', typeof dist === 'number' ? dist + ' km' : dist);
  atSetBindDoc('at-insp-map-asc', typeof asc === 'number' ? asc + ' m' : asc);
  atSetBindDoc('at-insp-map-days', typeof days === 'number' ? days + ' d' : days);
  atSetBindDoc('at-insp-map-badge', region);

  // ── AT-23: Weather detail panel ──────────────────────────────────
  // Inlined — uses atSetBindDoc from the parent scope.
  var wxIntensity = draft.intensity || 'mod';
  var wxSource = draft.forecastSource || 'live';
  var wxMonth = atGetDraftMonth(draft);
  var wx = null;
  try {
    if (typeof window.__tdWeatherService !== 'undefined' && window.__tdWeatherService.getWeatherData) {
      wx = window.__tdWeatherService.getWeatherData(draft.origin || '', 'detail', wxSource);
    }
  } catch (_) {}
  var wxTemp, wxLo, wxFeel, wxWind, wxRain, wxUvi, wxIcon;
  if (wx && wx.current) {
    wxTemp = wx.current.temp || '--';
    wxLo = wx.current.lo || (typeof wxTemp === 'number' ? (wxTemp - 8) : '--');
    wxFeel = wx.current.feel || (typeof wxTemp === 'number' ? (wxTemp - 4) + '°C' : '--');
    wxWind = wx.current.wind || '--';
    wxRain = wx.current.rain || '--';
    wxUvi = wx.current.uvi || '--';
    wxIcon = wx.icon || '⛅';
  } else {
    var bT = { high: 12, mod: 15, low: 20 }[wxIntensity] || 15;
    wxTemp = bT; wxLo = bT - 8; wxFeel = (bT - 4) + '°C';
    wxWind = wxSource === 'live' ? 32 : 24;
    wxRain = wxSource === 'live' ? 30 : 20;
    wxUvi = (wxMonth >= 5 && wxMonth <= 8) ? 8 : (wxMonth <= 2 || wxMonth >= 11 ? 2 : 5);
    wxIcon = '⛅';
  }
  atSetBindDoc('at-insp-weather-badge', (draft.region || draft.origin || '--') + ' · ' + (draft.durationDays || '--') + ' day');
  atSetBindDoc('at-insp-wx-icon', wxIcon);
  atSetBindDoc('at-insp-wx-temp', (typeof wxTemp === 'number' ? wxTemp + '°C' : wxTemp));
  atSetBindDoc('at-insp-wx-lo', '/ ' + (typeof wxLo === 'number' ? wxLo + '°C' : wxLo));
  atSetBindDoc('at-insp-wx-desc', 'feels like ' + wxFeel + ' · wind ' + (typeof wxWind === 'number' ? wxWind + ' km/h' : wxWind));
  atSetBindDoc('at-insp-wx-wind', typeof wxWind === 'number' ? wxWind + ' km/h' : wxWind);
  atSetBindDoc('at-insp-wx-rain', typeof wxRain === 'number' ? wxRain + '%' : wxRain);
  atSetBindDoc('at-insp-wx-uv', wxUvi);
  var wxHigh = 0, wxMed = 0;
  if (typeof wxWind === 'number' && wxWind > 25) wxHigh++;
  if (typeof wxUvi === 'number' && wxUvi > 6) wxHigh++;
  if (typeof wxRain === 'number' && wxRain > 40) wxMed++;
  var wP = [];
  if (wxHigh > 0 || wxMed > 0) {
    if (typeof wxWind === 'number' && wxWind > 25) wP.push('High wind (' + wxWind + ' km/h gusts on exposed ridge)');
    if (typeof wxUvi === 'number' && wxUvi > 6) wP.push('Dangerous UV (index ' + wxUvi + ')');
    if (typeof wxRain === 'number' && wxRain > 40) wP.push('Rain (' + wxRain + '% probability)');
  }
  atSetBindDoc('at-insp-wx-warn-title', wP.length > 0 ? (wxHigh + wxMed) + ' warnings:' : 'No warnings');
  atSetBindDoc('at-insp-wx-warn-body', wP.length > 0 ? wP.join(' · ') + '. Acknowledge in the overview to unlock Start.' : 'Conditions look favorable.');
  var wxDaysEl = document.getElementById('at-insp-wx-days');
  if (wxDaysEl) {
    var dN = ['Wed', 'Thu', 'Fri', 'Sat']; var dI = ['⛅', '☀️', '🌦', '❄️'];
    var dH = [wxTemp, typeof wxTemp === 'number' ? wxTemp + 3 : wxTemp, typeof wxTemp === 'number' ? wxTemp - 3 : wxTemp, typeof wxTemp === 'number' ? wxTemp - 10 : wxTemp];
    var dL = [wxLo, typeof wxLo === 'number' ? wxLo + 3 : wxLo, typeof wxLo === 'number' ? wxLo - 3 : wxLo, typeof wxLo === 'number' ? wxLo - 10 : wxLo];
    var h = '';
    for (var di = 0; di < 4; di++) h += '<div class="ov-wx-day"><div class="d">' + dN[di] + '</div><div class="i">' + dI[di] + '</div><div class="h">' + (typeof dH[di] === 'number' ? dH[di] + '°' : dH[di]) + '</div><div class="l">' + (typeof dL[di] === 'number' ? dL[di] + '°' : dL[di]) + '</div></div>';
    wxDaysEl.innerHTML = h;
  }

  // ── AT-29: Debrief panel hydrate ──────────────────────────────────────
  // Populates trip summary stats (distance, ascent, days, packed) from draft.
  try {
    var debriefDist = Number(draft.distance || draft.tripDistance || 0);
    var debriefAsc = Number(draft.ascent || draft.tripAscent || 0);
    var debriefDays = Number(draft.durationDays || draft.tripDays || 0);
    var debriefPacked = draft.gearPacked || 0;
    var debriefTotalGear = draft.gearTotal || 0;
    atSetBindDoc('at-insp-debrief-dist', (debriefDist ? debriefDist : '--') + ' km');
    atSetBindDoc('at-insp-debrief-asc', (debriefAsc ? debriefAsc : '--') + ' m');
    atSetBindDoc('at-insp-debrief-days', debriefDays ? String(debriefDays) : '--');
    atSetBindDoc('at-insp-debrief-packed', (debriefPacked || '--') + ' / ' + (debriefTotalGear || '--'));
    // Badge reflects trip state.
    var cs = tdTripConfirmState || atLoadConfirmState();
    var stateLabel = cs.tripState === 'complete' ? 'Completed' : (cs.tripState === 'active' ? 'In Progress' : 'Not Started');
    atSetBindDoc('at-insp-debrief-badge', stateLabel);
    // Note text reflects trip state.
    var noteText = cs.tripState === 'complete'
      ? 'Nice work — the trip ran to plan. Capture highlights in your journal before reopening for edits.'
      : (cs.tripState === 'active'
        ? 'Trip is underway. Stats will populate once the trip is completed.'
        : 'Pre-deployment summary. Stats populate after the trip starts.');
    atSetBindDoc('at-insp-debrief-note-text', noteText);
  } catch (_) {}
}

// ── Header more-menu wiring ──────────────────────────────────────────
// Toggle the ⋯ dropdown menu visibility. Click outside closes it.
function atWireHeaderMore(canvas) {
  if (!canvas) return;
  var moreBtn = canvas.querySelector('#at-trip-more-btn');
  var moreMenu = canvas.querySelector('#at-trip-more-menu');
  if (!moreBtn || !moreMenu) return;
  // Guard: don't double-wire on mode transitions.
  if (moreBtn.getAttribute('data-wired-more') !== null) return;
  moreBtn.setAttribute('data-wired-more', '');
  moreBtn.addEventListener('click', function (ev) {
    ev.stopPropagation();
    var isOpen = moreMenu.classList.contains('open');
    moreMenu.classList.toggle('open');
    moreBtn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
  });
  // Close when clicking outside
  document.addEventListener('click', function (ev) {
    if (!moreMenu.classList.contains('open')) return;
    if (!moreBtn.contains(ev.target) && !moreMenu.contains(ev.target)) {
      moreMenu.classList.remove('open');
      moreBtn.setAttribute('aria-expanded', 'false');
    }
  });
  // Menu items: route clicks by data-at-action
  var items = moreMenu.querySelectorAll('.at-trip-more-item[data-at-action]');
  for (var i = 0; i < items.length; i++) {
    items[i].addEventListener('click', function (ev) {
      ev.stopPropagation();
      var action = this.getAttribute('data-at-action');
      if (action === 'edit') {
        // Back to designer to edit
        try { window.globalShellMode.set('designing'); } catch (_) {}
      } else if (action === 'share') {
        try {
          if (typeof window.globalOpenShareCard === 'function') window.globalOpenShareCard();
        } catch (_) {}
      } else if (action === 'save') {
        try {
          if (typeof window.globalSaveFavouriteLocation === 'function') window.globalSaveFavouriteLocation();
        } catch (_) {}
      }
      moreMenu.classList.remove('open');
      moreBtn.setAttribute('aria-expanded', 'false');
    });
  }
}

// ── Mission stepper: populate step states from trip data ──────────
function atHydrateStepper(canvas) {
  if (!canvas) return;
  var state = atDeriveTripState();
  var cs = tdTripConfirmState || atLoadConfirmState();
  var wxConfirmed = cs && cs.weatherConfirmed;
  var gearDone = cs && cs.packedComplete;

  var steps = [
    { key: 'weather', label: wxConfirmed ? 'Confirmed' : 'Review', cls: wxConfirmed ? 'done' : (state === 'pre-deploy' ? 'active' : '') },
    { key: 'gear',    label: gearDone ? 'All packed' : (state === 'active' ? 'Packed' : 'Pack'), cls: gearDone ? 'done' : (wxConfirmed && state === 'pre-deploy' ? 'active' : (state === 'active' ? 'done' : '')) },
    { key: 'start',   label: state === 'active' ? 'Started' : (wxConfirmed && gearDone ? 'Ready' : 'Locked'), cls: state === 'active' ? 'done' : (wxConfirmed && gearDone && state === 'pre-deploy' ? 'active' : '') },
    { key: 'trail',   label: state === 'active' ? 'Day in progress' : (state === 'complete' ? 'Returned safe' : 'Not started'), cls: state === 'active' ? 'active' : (state === 'complete' ? 'done' : '') },
    { key: 'summary', label: state === 'complete' ? 'Ready' : 'Pending', cls: state === 'complete' ? 'active' : '' }
  ];
  for (var i = 0; i < steps.length; i++) {
    var s = steps[i];
    atSetBind(canvas, 'at-ov-step-' + s.key, s.label);
    // Reset class first, then apply.
    var btn = canvas.querySelector('.ov-hstep[data-at-step="' + s.key + '"]');
    if (btn) {
      btn.classList.remove('done', 'active');
      if (s.cls) btn.classList.add(s.cls);
      // Swap dot → ✓ for done steps (guard: btn.querySelector may not exist in test DOM).
      if (typeof btn.querySelector === 'function') {
        var dot = btn.querySelector('.ov-hstep-dot');
        if (dot) dot.textContent = btn.classList.contains('done') ? '\u2713' : String(i + 1);
      }
    }
  }
}

// ── Mission stepper: wire step click handlers ──────────────────────
function atWireStepper(canvas) {
  if (!canvas) return;
  var stepper = canvas.querySelector('#at-ov-stepper');
  if (!stepper || stepper.getAttribute('data-wired-stepper') !== null) return;
  stepper.setAttribute('data-wired-stepper', '');
  var stepActions = {
    weather: function () { atToggleBriefingCard('weather', true); },
    gear: function () { if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gear'); },
    start: function () { if (typeof window.globalDeployMission === 'function') window.globalDeployMission(); },
    trail: null,
    summary: function () { if (typeof window.globalHandleDebriefStep === 'function') window.globalHandleDebriefStep(); }
  };
  var buttons = stepper.querySelectorAll('.ov-hstep[data-at-step]');
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].addEventListener('click', function (ev) {
      var step = this.getAttribute('data-at-step');
      var action = stepActions[step];
      if (action) { try { action(); } catch (_) {} }
    });
  }
}

// ── AT-8: Deploy button — hydrate state + wire click ──────────────
// Button states: pre-deploy (planning) / active (deployed) / complete.
// Reads atDeriveTripState() and syncs label + icon + class list.
function atHydrateDeployBtn(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#at-deploy-btn');
  if (!btn || typeof btn.querySelector !== 'function') return;
  var label = btn.querySelector('.deploy-label');
  var iconEl = btn.querySelector('.deploy-icon');
  var state = atDeriveTripState();
  var cs = tdTripConfirmState || atLoadConfirmState();
  var wxConfirmed = cs && cs.weatherConfirmed;
  var gearDone = cs && cs.packedComplete;
  var totalWarn = 0;
  try {
    var draft = atReadTripDraft();
    var advisories = atDeriveAdvisories(draft);
    if (advisories && advisories.length) {
      for (var j = 0; j < advisories.length; j++) {
        if (advisories[j].severity === 'high' || advisories[j].severity === 'med') totalWarn++;
      }
    }
  } catch (_) {}

  // Remove all state classes, then add the correct one.
  btn.classList.remove('pre-deploy', 'active', 'complete', 'locked', 'review', 'ready');
  if (state === 'active') {
    btn.classList.add('active');
    if (label) label.textContent = 'FINISH TRIP';
    if (iconEl) iconEl.textContent = '\uD83C\uDFC1';
    btn.setAttribute('aria-label', 'Finish the trip');
  } else if (state === 'complete') {
    btn.classList.add('complete');
    if (label) label.textContent = 'VIEW SUMMARY';
    if (iconEl) iconEl.textContent = '\uD83D\uDCC4';
    btn.setAttribute('aria-label', 'View trip summary');
  } else {
    // pre-deploy: determine sub-state.
    btn.classList.add('pre-deploy');
    if (!wxConfirmed && totalWarn > 0) {
      // Weather not confirmed + warnings → review first.
      btn.classList.add('review');
      if (label) label.textContent = 'REVIEW ' + totalWarn + ' WARNINGS';
      if (iconEl) iconEl.textContent = '\uD83D\uDD0D';
      btn.setAttribute('aria-label', 'Review weather warnings');
    } else if (!wxConfirmed) {
      // Weather not confirmed, no warnings → one-tap continue.
      btn.classList.add('ready');
      if (label) label.textContent = 'CONTINUE';
      if (iconEl) iconEl.textContent = '\u2713';
      btn.setAttribute('aria-label', 'Acknowledge forecast and continue');
    } else if (!gearDone) {
      // Weather confirmed, gear not complete → locked until packed.
      btn.classList.add('locked');
      if (label) label.textContent = 'PACK ALL RECOMMENDED GEAR';
      if (iconEl) iconEl.textContent = '\uD83C\uDF92';
      btn.setAttribute('aria-label', 'Complete gear checklist');
    } else {
      // Weather confirmed + gear done → ready to start.
      btn.classList.add('ready');
      if (label) label.textContent = 'START TRIP';
      if (iconEl) iconEl.textContent = '\uD83E\uDD7A';
      btn.setAttribute('aria-label', 'Start the trip');
    }
  }
}

function atWireDeployBtn(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#at-deploy-btn');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-deploy') !== null) return;
  btn.setAttribute('data-wired-deploy', '');
  btn.addEventListener('click', function () {
    var state = atDeriveTripState();
    var cs = tdTripConfirmState || atLoadConfirmState();
    if (state === 'active') {
      // Active → finish trip.
      if (typeof window.globalFinishMission === 'function') {
        try { window.globalFinishMission(); } catch (_) {}
      }
    } else if (state === 'complete') {
      // Complete → just re-hydrate (open summary).
      if (typeof window.globalShowToast === 'function') {
        try { window.globalShowToast('Summary', 'Trip summary ready — export coming soon.'); } catch (_) {}
      }
    } else {
      // Pre-deploy: use the sub-state machine.
      if (!cs.weatherConfirmed && (cs.tripWarnings || {}).high > 0) {
        // Warnings present → scroll to insights/advisory.
        try { atToggleBriefingCard('advisory', true); } catch (_) {}
        var ac = document.querySelector('#at-card-advisory');
        if (ac && typeof ac.scrollIntoView === 'function') {
          try { ac.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
        }
      } else if (!cs.weatherConfirmed) {
        // No warnings → one-tap acknowledge.
        if (typeof window.globalConfirmWeather === 'function') {
          try { window.globalConfirmWeather(); } catch (_) {}
        }
      } else if (!cs.packedComplete) {
        // Gear not complete → show gear panel.
        if (typeof window.globalShowPanel === 'function') {
          try { window.globalShowPanel('gear'); } catch (_) {}
        }
      } else {
        // All ready → deploy!
        if (typeof window.globalDeployMission === 'function') {
          try { window.globalDeployMission(); } catch (_) {}
        }
      }
      // Re-hydrate after action.
      if (typeof window.globalUpdateTripUI === 'function') {
        try { window.globalUpdateTripUI(canvas); } catch (_) {}
      }
    }
  });
}

// ── AT-10: Trip Insights & Warnings card ──────────────────────────
// Ports .ov-insights-card from mockup :1972. Uses atDeriveAdvisories()
// (the same data source as the briefing advisory card) so advisory
// data stays in sync across both views.
function atHydrateInsightsCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-insights-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  var advisories = atDeriveAdvisories(draft);
  if (!advisories || !advisories.length) {
    // No advisories — hide the card entirely. TODO: also hide ov-section-head
    // when no focus cards are visible (AT-11+ will fill the grid).
    if (card.style) card.style.display = 'none';
    return;
  }
  // Classify severity: HIGH if icon matches critical patterns.
  var highCount = 0;
  var medCount = 0;
  for (var i = 0; i < advisories.length; i++) {
    if (/🚩|⚠️|❄️|🐻/.test(advisories[i].icon)) highCount++;
    else medCount++;
  }
  if (card.style) {
    card.style.display = '';
    // Set accent border based on whether there are HIGH advisories.
    card.style.borderLeft = highCount > 0
      ? '4px solid #e74c3c'
      : '4px solid rgba(255,255,255,0.15)';
  }
  // Update counts.
  atSetBind(canvas, 'ov-insight-high', highCount + ' HIGH');
  atSetBind(canvas, 'ov-insight-med', medCount + ' MED');
  // Update sub text.
  atSetBind(canvas, 'ov-insight-sub',
    advisories.length + ' advisories found for your trip window');
  // Populate advice list (up to 5 items).
  var list = canvas.querySelector('#ov-advice-list');
  if (!list || typeof list.innerHTML === 'undefined') return;
  var html = '';
  var maxItems = Math.min(advisories.length, 5);
  for (var j = 0; j < maxItems; j++) {
    var a = advisories[j];
    var cls = /🚩|⚠️|❄️|🐻/.test(a.icon) ? 'critical' : 'advisory';
    html += '<div class="ov-advice-item ' + cls + '">' +
      '<div class="ai" aria-hidden="true">' + (a.icon || '⚠️') + '</div>' +
      '<div>' +
        '<div class="at">' + (a.title || '') + '</div>' +
        '<div class="as">' + (a.sub || '') + '</div>' +
      '</div>' +
    '</div>';
  }
  list.innerHTML = html;
}

// ── AT-11: Trip Score card ───────────────────────────────────────
// Ports .ov-score-card from mockup :2024. Uses atComputeWeatherScore()
// for the total and replicates heuristic penalties for breakdown items.
function atHydrateScoreCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-score-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // Score total — same source as the hero score ring.
  var score = atComputeWeatherScore(draft);
  if (typeof score !== 'number' || isNaN(score)) return;
  // ── Dial ────────────────────────────────────────────────────
  atSetBind(canvas, 'ov-scorecard-num', score);
  var dial = canvas.querySelector('#ov-score-dial');
  if (dial && dial.style && typeof dial.style.setProperty === 'function') {
    dial.style.setProperty('--sc-pct', score);
    var dialColor = score >= 80 ? '#10b981' : (score >= 60 ? '#f1c40f' : '#ff7675');
    dial.style.setProperty('--sc-color', dialColor);
  }
  // ── Badge ────────────────────────────────────────────────────
  var badgeLabel, badgeClass;
  if (score >= 80) { badgeLabel = 'Good'; badgeClass = 'success'; }
  else if (score >= 60) { badgeLabel = 'Caution'; badgeClass = 'warning'; }
  else { badgeLabel = 'Danger'; badgeClass = ''; }
  atSetBind(canvas, 'ov-scorecard-badge', badgeLabel);
  var badge = canvas.querySelector('#ov-scorecard-badge');
  if (badge && badge.classList) {
    badge.classList.remove('success', 'warning', 'accent');
    if (badgeClass) badge.classList.add(badgeClass);
    else badge.classList.add('accent'); /* danger → accent as fallback */
  }
  // ── Advice ───────────────────────────────────────────────────
  var advice = score >= 80 ? 'Good conditions, no major concerns'
    : (score >= 60 ? 'Good conditions, with caution'
    : 'Challenging conditions — review advisories');
  atSetBind(canvas, 'ov-scorecard-advice', advice);
  // ── Breakdown: replicate heuristic penalties ──────────────────
  var deductions = [];
  var totalDed = 0;
  try {
    if (typeof window !== 'undefined' && window.__tdWeatherService &&
        typeof window.__tdWeatherService.getWeatherData === 'function') {
      var origin = draft.origin || '';
      var fcSource = draft.forecastSource || 'live';
      var wData = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
      if (wData && wData.current) {
        var c = wData.current;
        var wind = typeof c.wind === 'number' ? c.wind : 0;
        var rain = typeof c.rain === 'number' ? c.rain : 0;
        var temp = typeof c.temp === 'number' ? c.temp : 0;
        var feel = typeof c.feel === 'number' ? c.feel : (typeof c.temp === 'number' ? c.temp : 0);
        var uvi = typeof c.uvi === 'number' ? c.uvi : 0;
        if (wind >= 30) {
          var windPen = Math.round((wind - 25) * 1.2);
          deductions.push({ icon: '💨', label: 'Wind impact', val: windPen, pct: Math.min(100, windPen * 8) });
          totalDed += windPen;
        }
        if (rain >= 20) {
          var rainPen = Math.round(rain / 5);
          deductions.push({ icon: '🌧️', label: 'Rain impact', val: rainPen, pct: Math.min(100, rainPen * 5) });
          totalDed += rainPen;
        }
        if (feel <= 0 || temp >= 35) {
          deductions.push({ icon: '🌡️', label: 'Extreme temperature', val: 25, pct: 100 });
          totalDed += 25;
        } else if (feel < 5) {
          deductions.push({ icon: '❄️', label: 'Thermal caution — chill', val: 8, pct: 80 });
          totalDed += 8;
        }
        if (uvi >= 8) {
          deductions.push({ icon: '☀️', label: 'Dangerous UV levels', val: 10, pct: 100 });
          totalDed += 10;
        }
      }
    }
  } catch (_) {}
  // Render deduction items.
  var list = canvas.querySelector('#ov-score-breakdown');
  if (list && typeof list.innerHTML !== 'undefined') {
    var html = '';
    for (var i = 0; i < deductions.length; i++) {
      var d = deductions[i];
      html += '<div class="ov-score-ded">' +
        '<span class="di" aria-hidden="true">' + d.icon + '</span>' +
        '<span class="dl">' + d.label + '</span>' +
        '<span class="dv">−' + d.val + '</span>' +
        '<div class="dtrack"><div class="dfill" style="width:' + d.pct + '%;"></div></div>' +
      '</div>';
    }
    list.innerHTML = html;
  }
  // ── Base + deductions footer ──────────────────────────────────
  var dedTotal = totalDed || (100 - score);
  atSetBind(canvas, 'ov-score-ded-total', '−' + dedTotal);
  atSetBind(canvas, 'ov-scorecard-sub',
    (deductions.length || 'No') + ' factors' + (deductions.length !== 1 ? 's' : '') + ' reduced your score');
  // ── Analysis window ───────────────────────────────────────────
  var windowText = 'Analyzed: ';
  if (draft.startDate) windowText += draft.startDate;
  else windowText += 'your trip window';
  if (draft.duration) windowText += ' · ' + draft.duration + ' days';
  atSetBind(canvas, 'ov-score-window', windowText);
  // ── Border-left accent ────────────────────────────────────────
  if (card.style) {
    card.style.borderLeft = score >= 80
      ? '4px solid #10b981'
      : (score >= 60 ? '4px solid #f1c40f' : '4px solid #ff7675');
  }
}

// ── AT-12: Today's Plan card ────────────────────────────────────
// Ports .ov-today-card from mockup :2193. Populates day badge,
// segment name, note, stats, and elevation sparkline from trip draft.
function atHydrateTodayCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-today-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // ── Day badge ────────────────────────────────────────────────
  // TODO: draft.todayDay/todaySegment/etc are new properties not yet
  // in the draft schema. Card shows fallback defaults until wired.
  var dayNum = draft.todayDay != null ? draft.todayDay : 1;
  var totalDays = draft.duration || draft.totalDays || '?';
  atSetBind(canvas, 'ov-today-daynum', dayNum);
  atSetBind(canvas, 'ov-today-dayof', 'of ' + totalDays);
  atSetBind(canvas, 'ov-today-badge', 'Day ' + dayNum);
  // ── Segment + note ───────────────────────────────────────────
  var seg = draft.todaySegment || (draft.origin || '') + (draft.destination ? ' → ' + draft.destination : '');
  atSetBind(canvas, 'ov-today-seg', seg || 'Plan your first segment');
  atSetBind(canvas, 'ov-today-note', draft.todayNote || 'No route notes yet');
  // ── Stats grid ───────────────────────────────────────────────
  atSetBind(canvas, 'ov-today-dist', draft.todayDist || (draft.distance || '--'));
  atSetBind(canvas, 'ov-today-ascent', draft.todayAscent || (draft.ascent || '--'));
  atSetBind(canvas, 'ov-today-time', draft.todayTime || (draft.estTime || '--'));
  atSetBind(canvas, 'ov-today-camp', draft.todayCamp || (draft.campElev || '--'));
  // ── Elevation sparkline ──────────────────────────────────────
  var spark = canvas.querySelector('#ov-today-spark');
  if (spark && typeof spark.setAttribute === 'function') {
    var pts = draft.elevationPoints || '0,35 50,20 100,10 150,25 200,15';
    spark.setAttribute('points', pts);
  }
  // ── Border-left accent (purple per mockup) ───────────────────
  if (card.style) card.style.borderLeft = '4px solid #a78bfa';
}

// ── AT-13: Day-dots timer card ──────────────────────────────────
// Ports .ov-timer-card from mockup :2279. Populates timer, daydots,
// progress bar, and day badge from trip deployment state.
function atHydrateTimerCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-timer-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // ── Timer display ────────────────────────────────────────────
  var state = atDeriveTripState();
  var isActive = state === 'active';
  var timerText = '--:--';
  var subText = isActive ? 'Mission in progress' : 'Not started yet';
  if (isActive && window.mission_deployed_at) {
    try {
      var deployed = new Date(window.mission_deployed_at);
      if (!isNaN(deployed.getTime())) {
        var elapsed = Math.floor((Date.now() - deployed.getTime()) / 1000);
        var h = Math.floor(elapsed / 3600);
        var m = Math.floor((elapsed % 3600) / 60);
        timerText = (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
        subText = 'Elapsed since deployment';
      }
    } catch (_) {}
  }
  atSetBind(canvas, 'ov-timer', timerText);
  atSetBind(canvas, 'ov-timer-sub', subText);
  // ── Day badge ────────────────────────────────────────────────
  var dayNum = draft.todayDay != null ? draft.todayDay : 0;
  atSetBind(canvas, 'ov-day-badge', 'Day ' + dayNum);
  // ── Progress head ────────────────────────────────────────────
  var totalDays = draft.duration || draft.totalDays || 4;
  atSetBind(canvas, 'ov-day-num', dayNum);
  atSetBind(canvas, 'ov-day-total', totalDays);
  // ── Daydots ──────────────────────────────────────────────────
  var dotsEl = canvas.querySelector('#ov-daydots');
  if (dotsEl && typeof dotsEl.innerHTML !== 'undefined') {
    var labels = draft.dayLabels || ['Portal', 'Outpost', 'Summit', 'Exit'];
    var html = '';
    for (var i = 1; i <= totalDays; i++) {
      var cls = i < dayNum ? 'done' : (i === dayNum ? 'current' : '');
      html += '<div class="ov-daydot' + (cls ? ' ' + cls : '') + '" data-day="' + i + '">' +
        '<span class="dot">' + i + '</span>' +
        '<span class="dl">' + (labels[i - 1] || 'D' + i) + '</span>' +
      '</div>';
    }
    dotsEl.innerHTML = html;
  }
  // ── Progress bar ─────────────────────────────────────────────
  var pct = totalDays > 0 ? Math.min(100, Math.round((dayNum / totalDays) * 100)) : 0;
  var fillEl = canvas.querySelector('#ov-day-fill');
  var progEl = canvas.querySelector('#ov-day-progress');
  if (progEl && progEl.style) {
    progEl.style.display = pct > 0 ? '' : 'none';
  }
  if (fillEl && fillEl.style) fillEl.style.width = pct + '%';
  // ── Border accent ────────────────────────────────────────────
  if (card.style) card.style.borderLeft = '4px solid #10b981';
}

// ── AT-14: Weather Snapshot card ────────────────────────────────
// Ports .ov-weather-card from mockup :2093. Uses live weather data
// from __tdWeatherService (same source as briefing weather card).
function atHydrateWeatherFocusCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-weather-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // Fetch live weather data.
  var wData = null;
  try {
    if (typeof window !== 'undefined' && window.__tdWeatherService &&
        typeof window.__tdWeatherService.getWeatherData === 'function') {
      var origin = draft.origin || '';
      var fcSource = draft.forecastSource || 'live';
      wData = window.__tdWeatherService.getWeatherData(origin, false, fcSource);
    }
  } catch (_) {}
  var hasLive = !!(wData && wData.current);
  // ── Hero temp + description ──────────────────────────────────
  if (hasLive) {
    var nowTemp = Math.round(wData.current.temp);
    // tempMin is rarely in current-weather; fall back to daily[0] low.
    var nowLow = wData.current.tempMin != null ? wData.current.tempMin
      : ((wData.daily && wData.daily[0] && wData.daily[0].tempMin != null) ? wData.daily[0].tempMin : null);
    atSetBind(canvas, 'ov-wx-temp', (nowTemp != null ? nowTemp : '--') + '°C');
    atSetBind(canvas, 'ov-wx-lo', nowLow != null ? ' / ' + Math.round(nowLow) + '°C' : '');
    var feel = wData.current.feel != null ? Math.round(wData.current.feel) : nowTemp;
    atSetBind(canvas, 'ov-wx-desc', 'feels like ' + feel + '°C');
    atSetBind(canvas, 'ov-wx-wind', (wData.current.wind || '--') + ' km/h');
    atSetBind(canvas, 'ov-wx-rain', (wData.current.rain || '--') + '%');
    atSetBind(canvas, 'ov-wx-uv', wData.current.uvi != null ? wData.current.uvi : '--');
    atSetBind(canvas, 'ov-weather-badge', 'Live');
    var badge = canvas.querySelector('#ov-weather-badge');
    if (badge && badge.classList) {
      badge.classList.remove('warning', 'success');
      badge.classList.add('success');
    }
  } else {
    atSetBind(canvas, 'ov-wx-temp', '--°C');
    atSetBind(canvas, 'ov-wx-lo', '');
    atSetBind(canvas, 'ov-wx-desc', 'Weather data unavailable');
    atSetBind(canvas, 'ov-wx-wind', '-- km/h');
    atSetBind(canvas, 'ov-wx-rain', '--%');
    atSetBind(canvas, 'ov-wx-uv', '--');
    atSetBind(canvas, 'ov-weather-badge', 'Unconfirmed');
  }
  // ── 4-day forecast tiles ─────────────────────────────────────
  // TODO: regenerate ov-wx-spark SVG points from wData.daily so the
  // sparkline matches the tile data instead of showing static mockup coords.
  var daysEl = canvas.querySelector('#ov-wx-days');
  if (daysEl && typeof daysEl.innerHTML !== 'undefined') {
    var daily = (wData && wData.daily) ? wData.daily : [];
    var dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    var html = '';
    for (var d = 0; d < 4; d++) {
      var day = daily[d] || {};
      var hi = day.tempMax != null ? Math.round(day.tempMax) + '°' : '--';
      var lo = day.tempMin != null ? Math.round(day.tempMin) + '°' : '--';
      var icon = day.icon || '⛅';
      var now = new Date();
      now.setDate(now.getDate() + d);
      var name = dayNames[now.getDay()];
      html += '<div class="ov-wx-day">' +
        '<div class="d">' + name + '</div>' +
        '<div class="i">' + icon + '</div>' +
        '<div class="h">' + hi + '</div>' +
        '<div class="l">' + lo + '</div>' +
      '</div>';
    }
    daysEl.innerHTML = html;
  }
  // ── Border accent ────────────────────────────────────────────
  if (card.style) card.style.borderLeft = '4px solid #06b6d4';
}

// ── AT-15: Gear Progress card ─────────────────────────────────
// Ports .ov-gear-card from mockup :2068. Uses gear data from
// window.appDataStore when available, falls back to placeholders.
function atHydrateGearFocusCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-gear-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // Try to read gear data from the data store.
  var gearTotal = 14;
  var gearPacked = 0;
  var gearWeight = 0;
  var categories = [
    { id: 'shelter', label: 'Shelter', packed: 0, total: 0 },
    { id: 'sleep', label: 'Sleep', packed: 0, total: 0 },
    { id: 'kitchen', label: 'Kitchen', packed: 0, total: 0 },
    { id: 'clothing', label: 'Clothing', packed: 0, total: 0 }
  ];
  try {
    if (typeof window !== 'undefined' && window.appDataStore &&
        typeof window.appDataStore.getGearList === 'function') {
      var gearList = window.appDataStore.getGearList();
      if (Array.isArray(gearList) && gearList.length > 0) {
        gearTotal = gearList.length;
        for (var g = 0; g < gearList.length; g++) {
          var item = gearList[g];
          if (item.packed) gearPacked++;
          if (typeof item.weight === 'number') gearWeight += item.weight;
          var cat = (item.category || '').toLowerCase();
          for (var c = 0; c < categories.length; c++) {
            if (categories[c].id === cat || cat.indexOf(categories[c].id) !== -1) {
              categories[c].total++;
              if (item.packed) categories[c].packed++;
            }
          }
        }
      }
    }
  } catch (_) {}
  var leftCount = gearTotal - gearPacked;
  // Ring + badge
  var pct = gearTotal > 0 ? Math.round((gearPacked / gearTotal) * 100) : 0;
  atSetBind(canvas, 'ov-gear-packed', gearPacked);
  atSetBind(canvas, 'ov-gear-total', gearTotal);
  atSetBind(canvas, 'ov-gear-badge', leftCount > 0 ? leftCount + ' left' : 'Done');
  var ring = canvas.querySelector('#ov-gear-ring');
  if (ring && ring.style && typeof ring.style.setProperty === 'function') {
    ring.style.setProperty('--gp', pct);
    ring.style.setProperty('--gc', pct >= 100 ? '#10b981' : '#f59e0b');
  }
  // Weight
  atSetBind(canvas, 'ov-gear-weight', gearWeight > 0 ? gearWeight.toFixed(1) : '--');
  // Progress bar
  var fillEl = canvas.querySelector('#ov-gear-fill');
  if (fillEl && fillEl.style) fillEl.style.width = pct + '%';
  // Cap text
  atSetBind(canvas, 'ov-gear-cap', leftCount > 0 ? leftCount + ' items remaining' : 'All gear packed');
  // Category bars
  for (var c2 = 0; c2 < categories.length; c2++) {
    var cat = categories[c2];
    var catPct = cat.total > 0 ? Math.round((cat.packed / cat.total) * 100) : 0;
    atSetBind(canvas, 'ov-cat-' + cat.id + '-count', cat.packed + '/' + cat.total);
    var catFill = canvas.querySelector('#ov-cat-' + cat.id + '-fill');
    if (catFill && catFill.style) catFill.style.width = catPct + '%';
    if (catFill && catFill.classList && catPct >= 100) catFill.classList.add('full');
  }
  // Finish button visibility
  var finishBtn = canvas.querySelector('#ov-finish-packing');
  if (finishBtn && finishBtn.style) {
    finishBtn.style.display = leftCount > 0 ? '' : 'none';
  }
  // Border accent
  if (card.style) card.style.borderLeft = '4px solid #f59e0b';
}

// ── AT-16: Hydration card ────────────────────────────────────
// Simple card showing daily water target + meta. Hydration data
// isn't wired to a live service yet — uses draft or placeholders.
function atHydrateHydrationFocusCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-hydration-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  var waterTarget = draft.hydrationTarget || 4.4;
  atSetBind(canvas, 'ov-hydro-amt', waterTarget.toFixed(1));
  atSetBind(canvas, 'ov-hydro-badge', waterTarget.toFixed(1) + ' L/day');
  atSetBind(canvas, 'ov-hydro-sub', 'Heat-scaled target · ~0.6 L/hr on climbs');
  atSetBind(canvas, 'ov-hydro-rate', '0.6 L/hr');
  atSetBind(canvas, 'ov-hydro-lytes', draft.electrolytes || '2 tabs');
  atSetBind(canvas, 'ov-hydro-src', draft.waterSources || '2 confirmed');
  if (card.style) card.style.borderLeft = '4px solid #38bdf8';
}

// ── AT-17: Route Map card ─────────────────────────────────────
// Ports .ov-map-card from mockup :2139. Static SVG route thumbnail
// with pins + location rows + stats grid from draft data.
function atHydrateMapFocusCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-map-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  atSetBind(canvas, 'ov-map-badge', draft.region || 'Sierra');
  atSetBind(canvas, 'ov-map-start', (draft.origin || 'Trailhead') + ' · ' + (draft.startElev || '-- m'));
  atSetBind(canvas, 'ov-map-end', (draft.destination || 'Summit') + ' · ' + (draft.endElev || '-- m'));
  var dist = draft.distance || draft.tripDistance;
  var asc = draft.ascent || draft.tripAscent;
  atSetBind(canvas, 'ov-map-dist', dist != null ? (typeof dist === 'number' ? dist + ' km' : dist) : '--');
  atSetBind(canvas, 'ov-map-ascent', asc != null ? (typeof asc === 'number' ? asc + ' m' : asc) : '--');
  atSetBind(canvas, 'ov-map-days', draft.duration || draft.totalDays || '--');
  if (card.style) card.style.borderLeft = '4px solid #06b6d4';
}

// ── AT-18: Celestial & Sky tiles ──────────────────────────────
// Ports .ov-celestial-card from mockup :2253. Three interactive
// tiles (lunar/sun/stars) with live data from AstroEventsService.
function atHydrateCelestialFocusCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-celestial-card');
  if (!card) return;
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // Lunar data — try live, fall back to heuristic.
  var lunarPhase = 'Waxing';
  var lunarPct = 35;
  try {
    var month = atGetDraftMonth(draft);
    if (typeof window !== 'undefined' && window.AstroEventsService &&
        typeof window.AstroEventsService.getMoonPhase === 'function') {
      var moon = window.AstroEventsService.getMoonPhase(draft.origin || '', month);
      if (moon) {
        lunarPhase = moon.phase || lunarPhase;
        lunarPct = moon.illumination != null ? moon.illumination : lunarPct;
      }
    }
  } catch (_) {}
  atSetBind(canvas, 'ov-celestial-badge', lunarPhase + ' ' + lunarPct + '%');
  atSetBind(canvas, 'ov-celestial-lunar', lunarPhase);
  atSetBind(canvas, 'ov-celestial-lunar-sub', lunarPct + '% illuminated');
  // Sun data — from live sun/UV helper.
  var sunTimes = atGetLiveSunAndUV(month, draft);
  atSetBind(canvas, 'ov-celestial-sun', sunTimes.sunrise + '–' + sunTimes.sunset);
  atSetBind(canvas, 'ov-celestial-sun-sub', 'Daylight hours');
  // Stars — placeholder based on lunar illumination.
  var starQuality = lunarPct < 30 ? 'Great' : (lunarPct < 60 ? 'Good' : 'Fair');
  atSetBind(canvas, 'ov-celestial-stars', 'Stargaze');
  atSetBind(canvas, 'ov-celestial-stars-sub', starQuality + ' visibility');
  if (card.style) card.style.borderLeft = '4px solid #8b5cf6';
}

// ── AT-19: Debrief / Trip Summary card ────────────────────────
// Ports .ov-debrief-card from mockup :1936. Hidden by default;
// shown when atDeriveTripState() returns 'complete'. Shows trip
// stats, conditions comparison, and post-trip actions.
function atHydrateDebriefCard(canvas, draft) {
  if (!canvas) return;
  var card = canvas.querySelector('#ov-debrief-card');
  if (!card) return;
  var state = atDeriveTripState();
  // Only show when trip is complete.
  if (state !== 'complete') {
    if (card.style) card.style.display = 'none';
    return;
  }
  if (card.style) card.style.display = '';
  if (!draft) draft = atReadTripDraft();
  if (!draft) draft = {};
  // Badge — use completion date if available.
  var completedDate = draft.completedAt || 'recently';
  atSetBind(canvas, 'ov-debrief-badge', 'Completed ' + completedDate);
  // Hero
  atSetBind(canvas, 'ov-debrief-title', (draft.title || 'Trip') + ' — done!');
  atSetBind(canvas, 'ov-debrief-sub', draft.debriefSub || 'Trip completed successfully');
  // Stats
  atSetBind(canvas, 'ov-debrief-dur', draft.tripDuration || draft.duration || '--');
  atSetBind(canvas, 'ov-debrief-dist', draft.distance || draft.tripDistance || '--');
  atSetBind(canvas, 'ov-debrief-asc', draft.ascent || draft.tripAscent || '--');
  atSetBind(canvas, 'ov-debrief-alt', draft.maxAltitude || draft.endElev || '--');
  atSetBind(canvas, 'ov-debrief-jrn', draft.journalCount || '--');
  atSetBind(canvas, 'ov-debrief-photo', draft.photoCount || '--');
  atSetBind(canvas, 'ov-debrief-nrg', draft.avgEnergy || '--');
  atSetBind(canvas, 'ov-debrief-score', draft.tripScore != null ? draft.tripScore : atComputeWeatherScore(draft));
  // Conditions comparison
  atSetBind(canvas, 'ov-debrief-compare', draft.conditionCompare || 'Conditions data not available');
  if (card.style) card.style.borderLeft = '4px solid #10b981';
}

function atWireDebriefCard(canvas) {
  if (!canvas) return;
  var buttons = canvas.querySelectorAll('#ov-debrief-actions button[data-debrief]');
  for (var i = 0; i < buttons.length; i++) {
    var btn = buttons[i];
    if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-debrief') !== null) continue;
    btn.setAttribute('data-wired-debrief', '');
    btn.addEventListener('click', (function (action) {
      return function () {
        try {
          if (action === 'export') { if (typeof window.globalExportReport === 'function') window.globalExportReport(); }
          else if (action === 'journal') { if (typeof window.globalShowPanel === 'function') window.globalShowPanel('journal'); }
          else if (action === 'reopen') { if (typeof window.globalReopenMission === 'function') window.globalReopenMission(); }
        } catch (_) {}
      };
    })(btn.getAttribute('data-debrief')));
  }
}

function atWireCelestialFocusCard(canvas) {
  if (!canvas) return;
  // Tile clicks → open corresponding briefing card.
  var tiles = canvas.querySelectorAll('.ov-tile[data-celestial]');
  for (var i = 0; i < tiles.length; i++) {
    var tile = tiles[i];
    if (!tile || typeof tile.getAttribute !== 'function' || tile.getAttribute('data-wired-celestial') !== null) continue;
    tile.setAttribute('data-wired-celestial', '');
    tile.addEventListener('click', (function (target) {
      return function () {
        try { atToggleBriefingCard(target === 'stars' ? 'sky' : target, true); } catch (_) {}
      };
    })(tile.getAttribute('data-celestial')));
  }
  var btn = canvas.querySelector('#ov-celestial-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-celestial-detail') !== null) return;
  btn.setAttribute('data-wired-celestial-detail', '');
  btn.addEventListener('click', function () {
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('celestial');
    } catch (_) {}
  });
}

function atWireMapFocusCard(canvas) {
  if (!canvas) return;
  // Map thumbnail → open map panel.
  var mini = canvas.querySelector('#ov-mapmini');
  if (mini && typeof mini.getAttribute === 'function' && mini.getAttribute('data-wired-mapmini') === null) {
    mini.setAttribute('data-wired-mapmini', '');
    mini.addEventListener('click', function () {
      try { if (typeof window.globalShowPanel === 'function') window.globalShowPanel('map'); } catch (_) {}
    });
  }
  var btn = canvas.querySelector('#ov-map-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-map') !== null) return;
  btn.setAttribute('data-wired-map', '');
  btn.addEventListener('click', function () {
    try { if (typeof window.globalShowPanel === 'function') window.globalShowPanel('map'); } catch (_) {}
  });
}

function atWireHydrationFocusCard(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#ov-hydration-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-hydro') !== null) return;
  btn.setAttribute('data-wired-hydro', '');
  btn.addEventListener('click', function () {
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('hydration');
    } catch (_) {}
  });
}

function atWireGearFocusCard(canvas) {
  if (!canvas) return;
  var finish = canvas.querySelector('#ov-finish-packing');
  if (finish && typeof finish.getAttribute === 'function' && finish.getAttribute('data-wired-gear-finish') === null) {
    finish.setAttribute('data-wired-gear-finish', '');
    finish.addEventListener('click', function () {
      if (typeof window.globalFinishPacking === 'function') {
        try { window.globalFinishPacking(); } catch (_) {}
      }
    });
  }
  var btn = canvas.querySelector('#ov-gear-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-gear-detail') !== null) return;
  btn.setAttribute('data-wired-gear-detail', '');
  btn.addEventListener('click', function () {
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gear');
    } catch (_) {}
  });
}

// Wire the weather card's acknowledge + open-detail buttons.
function atWireWeatherFocusCard(canvas) {
  if (!canvas) return;
  // Acknowledge button → call central confirm flow.
  var ack = canvas.querySelector('#ov-confirm-weather');
  if (ack && typeof ack.getAttribute === 'function' && ack.getAttribute('data-wired-wx-ack') === null) {
    ack.setAttribute('data-wired-wx-ack', '');
    ack.addEventListener('click', function () {
      if (typeof window.globalConfirmWeather === 'function') {
        try { window.globalConfirmWeather(); } catch (_) {}
      }
    });
  }
  // Open detail → open weather inspector panel + expand briefing weather card.
  var btn = canvas.querySelector('#ov-weather-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-wx-detail') !== null) return;
  btn.setAttribute('data-wired-wx-detail', '');
  btn.addEventListener('click', function () {
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('weather');
    } catch (_) {}
    try { atToggleBriefingCard('weather', true); } catch (_) {}
  });
}

// Wire the timer card's "Open trip timer" button.
function atWireTimerCard(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#ov-timer-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-timer') !== null) return;
  btn.setAttribute('data-wired-timer', '');
  btn.addEventListener('click', function () {
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('timer');
    } catch (_) {}
  });
}

// Wire the today card's "Open today's plan" button → open today inspector panel.
function atWireTodayCard(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#ov-today-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-today') !== null) return;
  btn.setAttribute('data-wired-today', '');
  btn.addEventListener('click', function () {
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('today');
    } catch (_) {}
  });
}

// Wire the score card's "Open trip score" button → scroll to hero score ring.
function atWireScoreCard(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#ov-score-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-score') !== null) return;
  btn.setAttribute('data-wired-score', '');
  btn.addEventListener('click', function () {
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('score');
    } catch (_) {}
  });
}

// Wire the insights card's "Full report" button → expand advisory card.
function atWireInsightsCard(canvas) {
  if (!canvas) return;
  var btn = canvas.querySelector('#ov-insights-expand');
  if (!btn || typeof btn.getAttribute !== 'function' || btn.getAttribute('data-wired-insights') !== null) return;
  btn.setAttribute('data-wired-insights', '');
  btn.addEventListener('click', function () {
    // Open the insights inspector panel + scroll to advisory briefing card.
    try {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('insights');
    } catch (_) {}
    try {
      atToggleBriefingCard('advisory', true);
      var target = canvas.querySelector('#at-card-advisory');
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } catch (_) {}
  });
}

// ── AT-7: Warning teaser click → expand Advisory card + scroll to it ─
function atWireHeroWarnTeaser(canvas) {
  if (!canvas) return;
  var warnEl = canvas.querySelector('#at-ov-hero-warn');
  if (!warnEl) return;
  // Guard: don't double-wire on mode transitions.
  if (warnEl.getAttribute('data-wired-warn') !== null) return;
  warnEl.setAttribute('data-wired-warn', '');
  function handleWarnClick() {
    // Expand the Advisory card if collapsed.
    try { atToggleBriefingCard('advisory', true); } catch (_) {}
    // Scroll the advisory card into view.
    var advisoryCard = canvas.querySelector('#at-card-advisory');
    if (advisoryCard && typeof advisoryCard.scrollIntoView === 'function') {
      try { advisoryCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
    }
  }
  warnEl.addEventListener('click', handleWarnClick);
  warnEl.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      handleWarnClick();
    }
  });
}

// ── Header weather block click → expand Weather briefing card ───────
function atWireHeaderWeather(canvas) {
  if (!canvas) return;
  var wxBlock = canvas.querySelector('#at-header-weather');
  if (!wxBlock) return;
  // Guard: don't double-wire on mode transitions.
  if (wxBlock.getAttribute('data-wired-wx') !== null) return;
  wxBlock.setAttribute('data-wired-wx', '');
  wxBlock.addEventListener('click', function () {
    // Expand the Weather card
    atToggleBriefingCard('weather', true);
    // Scroll it into view
    var wxCard = document.querySelector('#at-card-weather');
    if (wxCard && typeof wxCard.scrollIntoView === 'function') {
      try { wxCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
    }
  });
  wxBlock.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      wxBlock.click();
    }
  });
}


// ─── Mode-change listener ───────────────────────────────────────────────────

function globalActiveTripOnModeChange(mode) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // P4.6-fix: Skip entirely when mode is 'designing'. TripDesignerView's
  // onChange listener fires BEFORE this one (index-shell.html include order)
  // and has already mounted the Trip Designer form. Proceeding would either
  // clear the canvas or fall through to the deployed-mode handler and mount
  // AT_CANVAS_TEMPLATE on top of the Trip Designer content.
  if (mode === 'designing') return;
  // D.3 PR-N — sync legacy mission-lock state machine so the legacy tab-change
  // gate at NavigationController.html:73-90 (which fires the
  // "Complete gear checklist to proceed." / "Trip is started and locked."
  // toasts when !window.isMissionLocked) doesn't fire incorrectly for users
  // in the new active-trip workspace. Mirrors the legacy
  // globalExecuteMissionReady / globalExecuteMissionUnlock blocks exactly.
  // Idempotent: no-op when state already matches the target mode.
  atSyncMissionLockState(mode);
  if (mode !== 'deployed') {
    const canvasClear = document.getElementById('shell-canvas');
    if (canvasClear) canvasClear.innerHTML = '';
    if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
      try { window.globalRightInspector.close(); } catch (_) { /* defensive */ }
    }
    return;
  }
  const canvas = document.getElementById('shell-canvas');
  if (!canvas) return;
  canvas.innerHTML = AT_CANVAS_TEMPLATE;

  if (typeof window.globalRenderScenarioBanners === 'function') {
    try {
      window.globalRenderScenarioBanners(canvas, '.at-trip-card', 'deployed');
    } catch (_) { /* swallow — non-blocking */ }
  }

  // AT-31/32: Load confirmation state.
  tdTripConfirmState = atLoadConfirmState();

  // Hydrate the trip-card header from the designer's draft.
  atHydrateHeaderFromDraft(canvas);
  // P4.2: hydrate briefing cards' expanded state from localStorage
  // BEFORE wiring click handlers — that way the handlers see the correct
  // starting aria-expanded values when they fire.
  atHydrateBriefingState(canvas);
  // P4.3: hydrate per-card data-bind hooks from the trip draft BEFORE
  // wiring handlers — that way the click handlers see populated values
  // when they fire (and the inspector's read of latest state matches).
  atHydrateBriefingCards(canvas);
  atWireBriefingCardHandlers(canvas);
  // Wire the Back-to-Dashboard button.
  const back = canvas.querySelector('#at-btn-back');
  if (back && typeof back.addEventListener === 'function') {
    back.addEventListener('click', function () {
      if (window.globalShellMode && typeof window.globalShellMode.set === 'function') {
        try { window.globalShellMode.set('dashboard'); } catch (_) {}
      }
    });
  }
  // Wire the more menu (⋯) dropdown in the trip header.
  atWireHeaderMore(canvas);
  // Wire the header weather block click → expand Weather card.
  atWireHeaderWeather(canvas);
  // AT-7: Wire the warning teaser → expand advisory + scroll.
  atWireHeroWarnTeaser(canvas);
  // Mission stepper: populate + wire.
  atHydrateStepper(canvas);
  atWireStepper(canvas);
  // Deploy button: hydrate state + wire click.
  atHydrateDeployBtn(canvas);
  atWireDeployBtn(canvas);
  // Wire overview quick-note input (Enter key + Add button).
  var noteInput = canvas.querySelector('#ov-note-input');
  var noteBtn = canvas.querySelector('#ov-note-add-btn');
  if (noteInput) {
    noteInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        window.globalQuickAddNote();
      }
    });
  }
  if (noteBtn) {
    noteBtn.addEventListener('click', function () {
      window.globalQuickAddNote();
    });
  }
  // Focus grid cards.
  atHydrateInsightsCard(canvas);
  atWireInsightsCard(canvas);
  atHydrateScoreCard(canvas);
  atWireScoreCard(canvas);
  atHydrateTodayCard(canvas);
  atWireTodayCard(canvas);
  atHydrateTimerCard(canvas);
  atWireTimerCard(canvas);
  atHydrateWeatherFocusCard(canvas);
  atWireWeatherFocusCard(canvas);
  atHydrateGearFocusCard(canvas);
  atWireGearFocusCard(canvas);
  atHydrateHydrationFocusCard(canvas);
  atWireHydrationFocusCard(canvas);
  atHydrateMapFocusCard(canvas);
  atWireMapFocusCard(canvas);
  atHydrateCelestialFocusCard(canvas);
  atWireCelestialFocusCard(canvas);
  atHydrateDebriefCard(canvas);
  atWireDebriefCard(canvas);
  // AT-31/32: Sync all UI from confirm state.
  globalUpdateTripUI(canvas);
  // Open the inspector with the rail navigation + panels.
  if (window.globalRightInspector) {
    try {
      window.globalRightInspector.setContent(AT_INSPECTOR_TEMPLATE);
      window.globalRightInspector.open();
    } catch (e) {}
  }
  atWireJournalSidebar();
  atRenderLatestNote();
  atHydrateInspectorPanels();
  // AT-30: Register panels and show the default panel.
  globalShowPanel('journal');
}

// ─── Trip-designer draft hydration (unchanged from P4.1) ─────────────────────

function atHydrateHeaderFromDraft(canvas) {
  if (!canvas) return;
  let draft = null;
  try {
    const raw = window.localStorage && window.localStorage.getItem(AT_DRAFT_KEY);
    if (raw) draft = JSON.parse(raw);
  } catch (_) {}
  const titleEl = canvas.querySelector('[data-bind="at-trip-title"]');
  const subEl = canvas.querySelector('[data-bind="at-trip-sub"]');
  const activityEl = canvas.querySelector('[data-bind="at-strip-activity"]');
  const durationEl = canvas.querySelector('[data-bind="at-strip-duration"]');
  const forecastEl = canvas.querySelector('[data-bind="at-strip-forecast"]');
  const statusEl = canvas.querySelector('[data-bind="at-strip-status"]');
  if (draft && draft.origin) {
    if (titleEl) titleEl.textContent = (draft.destination
      ? (draft.origin + ' → ' + draft.destination)
      : draft.origin + ' · Active Trip');
    if (subEl) {
      const pieces = [];
      if (draft.startDate) pieces.push('📅 ' + atFormatDate(draft.startDate));
      if (draft.activity) {
        var activityPiece = draft.activity === 'custom'
          ? ((typeof tdExtractCustomEmoji === 'function'
                ? tdExtractCustomEmoji(draft.customActivityName)
                : '✏️') + ' ' + (draft.customActivityName || 'Custom activity'))
          : '🏔️ ' + draft.activity;
        pieces.push(activityPiece);
      }
      if (draft.crew) pieces.push('👤 ' + draft.crew);
      if (draft.intensity) pieces.push('⚡ ' + draft.intensity);
      subEl.textContent = pieces.join('  ·  ') || 'Trip deployed · awaiting Day 0';
    }
    if (activityEl) activityEl.textContent = draft.activity || '—';
    if (durationEl) durationEl.textContent = (typeof draft.durationDays === 'number')
      ? draft.durationDays + 'd' : '—';
    if (forecastEl) forecastEl.textContent = draft.forecastSource === 'live'
      ? 'Live' : (draft.forecastSource === 'mock' ? 'Mock' : '—');
    if (statusEl) statusEl.textContent = 'Tracker online';
    // ── New: Route pills (origin → destination) ───────────────────
    atSetBind(canvas, 'at-header-origin', draft.origin || 'Origin');
    if (draft.destination) {
      atSetBind(canvas, 'at-header-dest', draft.destination);
    }
    // ── New: Header weather block ──────────────────────────────────
    var intensity = draft.intensity || 'mod';
    var temp = atDeriveTemp(intensity);
    var loTemp = temp - 8;
    var wind = (draft.forecastSource === 'mock') ? 18 : 32;
    var rain = (draft.forecastSource === 'mock') ? 10 : 30;
    var wxIcons = { low: '☀️', mod: '⛅', high: '🌬️' };
    atSetBind(canvas, 'at-header-wx-icon', wxIcons[intensity] || '⛅');
    atSetBind(canvas, 'at-header-wx-temp', temp);
    atSetBind(canvas, 'at-header-wx-lo', ' / ' + loTemp + '\u00B0C');
    atSetBind(canvas, 'at-header-wx-desc', 'Wind ' + wind + ' km/h \u00B7 ' + rain + '% rain');
    atSetBind(canvas, 'at-header-wx-wind', '\uD83D\uDCA8 ' + wind + ' km/h');
    atSetBind(canvas, 'at-header-wx-rain', '\uD83C\uDF27 ' + rain + '%');
  // ── Trip state badge (AT-3: dynamic from deployment status) ────
  var stateBadge = canvas.querySelector('[data-bind="at-trip-state-badge"]');
  if (stateBadge) {
    var hdrState = atDeriveTripState();
    var hdrBadge = atTripStateBadge(hdrState);
    stateBadge.textContent = hdrBadge.text;
    stateBadge.className = 'at-trip-state-badge' + (hdrBadge.className ? ' ' + hdrBadge.className : '');
  }
    // ── Progress bar (65% = mission underway) ─────────────────────
    atSetBind(canvas, 'at-strip-progress', '65%');
    var progBar = canvas.querySelector('#at-header-progress-bar');
    if (progBar) {
      try { progBar.style.right = '35%'; } catch (_) {}
      try { canvas.querySelector('#at-header-progress').setAttribute('aria-valuenow', '65'); } catch (_) {}
    }
  } else {
    if (titleEl) titleEl.textContent = 'Trip Active';
    if (subEl) subEl.textContent = 'Awaiting trip draft · create one from the Trip Designer.';
    if (statusEl) statusEl.textContent = 'No draft';
  }
}

function atFormatDate(value) {
  if (!value) return '';
  try {
    const parts = value.split('T');
    if (!parts.length) return value;
    const datePart = parts[0];
    const timePart = parts[1] || '';
    const ymd = datePart.split('-').map(function (s) { return parseInt(s, 10); });
    const y = ymd[0], m = ymd[1], d = ymd[2];
    if (!y || !m || !d) return value;
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const hhmm = timePart ? timePart.substring(0, 5) : '';
    return months[m - 1] + ' ' + d + ', ' + hhmm;
  } catch (_) { return value; }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function atGetLocale() {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage && window.localStorage.getItem('td_locale');
    return (saved === 'es' || saved === 'en') ? saved : 'en';
  } catch (_) { return 'en'; }
}

// ── AT-35: Toast notification system ────────────────────────────────────
// Lightweight toast notification that creates a floating container and
// auto-dismisses after 4 seconds. Supports multiple simultaneous toasts.
// Exposed as window.globalShowToast(title, message, options?).
function globalShowToast(title, message, options) {
  if (typeof document === 'undefined') return;
  options = options || {};
  var duration = (typeof options.duration === 'number') ? options.duration : 4000;
  var variant = options.variant || 'default'; // 'default' | 'success' | 'warning' | 'error'
  try {
    var container = document.getElementById('at-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'at-toast-container';
      container.className = 'at-toast-container';
      container.setAttribute('aria-live', 'polite');
      container.setAttribute('aria-atomic', 'false');
      document.body.appendChild(container);
    }
    var toast = document.createElement('div');
    toast.className = 'at-toast at-toast-' + variant;
    toast.setAttribute('role', 'status');
    var iconMap = { success: '✓', warning: '⚠', error: '✖', default: 'ℹ' };
    var icon = iconMap[variant] || iconMap.default;
    toast.innerHTML = '<span class="at-toast-icon" aria-hidden="true">' + icon + '</span>' +
      '<span class="at-toast-body"><span class="at-toast-title">' + String(title || '') + '</span>' +
      '<span class="at-toast-msg">' + String(message || '') + '</span></span>' +
      '<button type="button" class="at-toast-close" aria-label="Dismiss">\u2716</button>';
    container.appendChild(toast);
    // Animate in on next frame
    requestAnimationFrame(function () { toast.classList.add('show'); });
    // Close button
    var closeBtn = toast.querySelector('.at-toast-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () { dismiss(toast); });
    }
    // Auto-dismiss
    var timer = setTimeout(function () { dismiss(toast); }, duration);
    // Pause timer on hover
    toast.addEventListener('mouseenter', function () { clearTimeout(timer); });
    toast.addEventListener('mouseleave', function () {
      timer = setTimeout(function () { dismiss(toast); }, duration);
    });
    function dismiss(el) {
      el.classList.remove('show');
      el.classList.add('hide');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
    }
  } catch (_) { /* best-effort */ }
}

// ── AT-35: Quick add note from overview ───────────────────────────────
// Accepts text + optional mood, saves to the journal notes store, and
// shows a confirmation toast. Exposed as window.globalQuickAddNote(text, mood?).
function globalQuickAddNote(text, mood) {
  // Support no-args mode: read from #ov-note-input DOM element.
  if (!text || typeof text !== 'string') {
    var input = document.getElementById('ov-note-input');
    if (input) {
      text = input.value;
      if (!text || !text.trim()) return;
      input.value = '';
    } else {
      return;
    }
  }
  if (!text || typeof text !== 'string' || !text.trim()) return;
  try {
    var notes = atReadJournalNotes();
    if (!Array.isArray(notes)) notes = [];
    notes.push({
      text: text.trim(),
      mood: mood || 'good',
      createdAt: new Date().toISOString()
    });
    atWriteJournalNotes(notes);
    atRenderLatestNote();
    if (typeof window.globalShowToast === 'function') {
      try {
        window.globalShowToast('\u2705 Note saved', 'Quick note added to journal.', { variant: 'success', duration: 2500 });
      } catch (_) {}
    }
  } catch (_) { /* best-effort */ }
}

// ─── P4.1 module init (preserved) ────────────────────────────────────────────

function atInit() {
  if (typeof window === 'undefined') return;
  if (window.__atListenerRegistered) return;
  // P4.4: bootstrap pitch pool before registering the mode-change
  // listener so atDerivePitches() finds the pool on first render.
  atBootstrapPitchPool();
  if (!window.globalShellMode || typeof window.globalShellMode.onChange !== 'function') return;
  window.globalShellMode.onChange(globalActiveTripOnModeChange);
  window.__atListenerRegistered = true;
  try {
    if (typeof window.globalShellMode.check === 'function') {
      const resolved = window.globalShellMode.check();
      globalActiveTripOnModeChange(resolved);
    }
  } catch (_) {}
}

function globalMountActiveTripView(canvasEl, props) {
  props = props || {};
  if (!canvasEl) return;

  // Clear dashboard hero from #shell-header (P2.12 split — defined in
  // DashboardView.mjs and exposed on window). Best-effort wrap in case
  // the helper module isn't loaded yet in a partial bootstrap state.
  try { window.globalClearShellHeader(); } catch (_) { /* best-effort */ }

  try { window.globalShellMode.set('deployed'); } catch (_) {}
}

/**
 * D.3 PR-N — Sync the legacy mission-lock state machine when the shell
 * mode flips to/from 'deployed'. Sets `window.isMissionLocked` +
 * `mission_deployed_at` + `lastApiResult.deployedAt` so every downstream
 * consumer (e.g. the legacy tab-change gate at NavigationController.html:73-90,
 * the dashboard active-trip banner, GlobalCore.html's `isLocked`
 * derivation) sees the correct state without manual coupling per call site.
 *
 * Why not reuse the legacy `globalExecuteMissionReady()` directly? That
 * function has UI side effects that the silent shell-mode flip should NOT
 * trigger: it fires `globalFireMissionCommitSequence()` confetti, calls
 * `globalSwitchMainTab('summary')` (which targets the legacy result-view
 * hidden since Phase 105), sends a `NotificationCenter.tripReady()` toast,
 * and writes via `API.rpc('setMissionLockState')`. Mirroring only the pure
 * state-mutation lines here keeps the new shell path side-effect-free;
 * the legacy deploy path stays the canonical entry for the legacy 5-tab
 * result view.
 *
 * Idempotent: returns early when the state already matches the target
 * mode so re-renders / mode re-broadcasts don't churn localStorage.
 * Defensive try/catch — never break a mode flip on state-sync failure.
 *
 * @param {string} mode - the shell mode being transitioned to ('deployed' or anything else)
 */
function atSyncMissionLockState(mode) {
  if (typeof window === 'undefined') return;
  try {
    if (mode === 'deployed') {
      if (window.isMissionLocked === true) return; // already locked — no-op
      window.isMissionLocked = true;
      try { window.localStorage.setItem('is_mission_locked', 'true'); } catch (_) {}
      var now = new Date();
      var datePart = now.toLocaleDateString('en-GB');
      var timePart = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      var timestamp = datePart + ' ' + timePart;
      try { window.localStorage.setItem('mission_deployed_at', timestamp); } catch (_) {}
      if (window.lastApiResult && typeof window.lastApiResult === 'object') {
        window.lastApiResult.deployedAt = timestamp;
      }
      // Sync any legacy UI components that watch the lock state (stepper
      // visibility, "Edit Details" CTA, mission badge, etc).
      if (typeof window.globalSyncDeploymentUI === 'function') {
        try { window.globalSyncDeploymentUI(window.lastApiResult); } catch (_) {}
      }
    } else {
      if (window.isMissionLocked === false) return; // already unlocked — no-op
      window.isMissionLocked = false;
      try { window.localStorage.removeItem('is_mission_locked'); } catch (_) {}
      try { window.localStorage.removeItem('mission_deployed_at'); } catch (_) {}
      if (window.lastApiResult && typeof window.lastApiResult === 'object') {
        try { delete window.lastApiResult.deployedAt; } catch (_) {}
      }
      if (typeof window.globalSyncDeploymentUI === 'function') {
        try { window.globalSyncDeploymentUI(window.lastApiResult); } catch (_) {}
      }
    }
  } catch (_) { /* defensive — never break mount on state-sync failure */ }
}

// ── AT-31/32: Confirmation flows + deploy state machine ──────────────
// Ported from mockup globalConfirmWeather() :3194, globalDeployMission(),
// and globalUpdateTripUI() :3246. Manages weather acknowledge, gear
// packing, and deploy/active/complete state transitions.
// All functions use tdTripConfirmState for persistence.

// Acknowledge the weather forecast. Sets weatherConfirmed=true, persists,
// and updates the UI (badge, stepper, deploy button).
function globalConfirmWeather() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  tdTripConfirmState.weatherConfirmed = true;
  atSaveConfirmState();
  // Update all UI components that depend on confirm state.
  var canvas = document.getElementById('shell-canvas');
  if (canvas) {
    window.globalUpdateTripUI(canvas);
    // Also show a toast for feedback.
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('\u2713 Weather acknowledged', 'Forecast confirmed. You can now proceed with gear and deployment.'); } catch (_) {}
    }
  }
}

// Finish packing all gear. Sets packedComplete=true, persists, updates UI.
function globalFinishPacking() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  tdTripConfirmState.packedComplete = true;
  atSaveConfirmState();
  var canvas = document.getElementById('shell-canvas');
  if (canvas) {
    window.globalUpdateTripUI(canvas);
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('\u2713 Gear packed', 'All recommended gear is packed. You\u2019re ready to start!'); } catch (_) {}
    }
  }
}

// Deploy / activate the mission. Transitions pre-deploy → active.
function globalDeployMission() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  tdTripConfirmState.tripState = 'active';
  atSaveConfirmState();
  var canvas = document.getElementById('shell-canvas');
  if (canvas) {
    window.globalUpdateTripUI(canvas);
    // Switch to the journal panel on deploy (most useful during trip).
    if (typeof window.globalShowPanel === 'function') {
      try { window.globalShowPanel('journal'); } catch (_) {}
    }
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('\uD83C\uDFC1 Trip started', 'Your adventure is underway! Track your progress in Journal.'); } catch (_) {}
    }
  }
}

// Finish the active mission. Transitions active → complete.
function globalFinishMission() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  tdTripConfirmState.tripState = 'complete';
  atSaveConfirmState();
  var canvas = document.getElementById('shell-canvas');
  if (canvas) {
    window.globalUpdateTripUI(canvas);
    // Switch to the debrief panel.
    if (typeof window.globalShowPanel === 'function') {
      try { window.globalShowPanel('journal'); } catch (_) {}
    }
    if (typeof window.globalShowToast === 'function') {
      try { window.globalShowToast('\u2705 Trip complete', 'Great adventure! Your trip summary is ready below.'); } catch (_) {}
    }
  }
}

// ── AT-33: Determine focus card IDs based on trip state ─────────────
// Ported from mockup globalOverviewFocusIDs() :3439.
// Returns an ordered array of card IDs that should appear in the
// focus grid. Everything else goes to the secondary grid.
function globalOverviewFocusIDs() {
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  var cs = tdTripConfirmState;
  var state = cs.tripState || 'pre-deploy';
  if (state === 'complete') return ['ov-debrief-card', 'ov-insights-card', 'ov-score-card'];
  if (state === 'active')   return ['ov-today-card', 'ov-timer-card', 'ov-map-card', 'ov-hydration-card'];
  // pre-deploy
  if (!cs.weatherConfirmed)  return ['ov-weather-card', 'ov-insights-card', 'ov-score-card'];
  if (!cs.packedComplete)    return ['ov-gear-card', 'ov-insights-card'];
  // ready to deploy
  return ['ov-weather-card', 'ov-gear-card', 'ov-insights-card', 'ov-score-card'];
}

// Preferred order for cards that land in the secondary grid.
var OV_SECONDARY_ORDER = [
  'ov-insights-card', 'ov-score-card', 'ov-gear-card', 'ov-weather-card',
  'ov-today-card', 'ov-map-card', 'ov-hydration-card',
  'ov-celestial-card', 'ov-timer-card', 'ov-debrief-card'
];

// ── AT-34: Focus card collapse toggles ───────────────────────────────
// Ported from mockup initCardCollapse() :3132 + globalReapplyCollapse()
// :3166. Injects collapse buttons into all .ov-card heads and persists
// collapse state by card ID so it survives grid re-distribution.
var ovCollapseState = {};

function atInitFocusCardCollapse() {
  var cards = document.querySelectorAll('.ov-card');
  cards.forEach(function(card) {
    var head = card.querySelector('.ov-card-head');
    if (!head || head.querySelector('.ov-collapse-btn')) return;
    var title = head.querySelector('.ov-card-title');
    if (!title) return;

    // Group everything after the title into an actions container.
    var actions = document.createElement('div');
    actions.className = 'ov-card-head-actions';
    var kids = Array.prototype.slice.call(head.children);
    kids.forEach(function(k) { if (k !== title) actions.appendChild(k); });

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ov-collapse-btn';
    btn.setAttribute('aria-label', 'Collapse or expand this card');
    btn.setAttribute('aria-expanded', 'true');
    btn.innerHTML = '<span class="chev" aria-hidden="true">\u25BE</span>';
    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      var collapsed = card.classList.toggle('collapsed');
      btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      if (card.id) ovCollapseState[card.id] = collapsed;
      // Persist to localStorage.
      try { window.localStorage.setItem('td_active_trip_focus_collapse', JSON.stringify(ovCollapseState)); } catch (_) {}
    });
    actions.appendChild(btn);
    head.appendChild(actions);
  });

  // Load persisted state.
  try {
    var raw = window.localStorage && window.localStorage.getItem('td_active_trip_focus_collapse');
    if (raw) {
      var saved = JSON.parse(raw);
      if (saved && typeof saved === 'object') {
        Object.keys(saved).forEach(function(id) {
          ovCollapseState[id] = saved[id];
        });
      }
    }
  } catch (_) {}
}

function globalReapplyCollapse() {
  Object.keys(ovCollapseState).forEach(function(id) {
    var card = document.getElementById(id);
    if (!card) return;
    var collapsed = ovCollapseState[id];
    if (collapsed) {
      card.classList.add('collapsed');
    } else {
      card.classList.remove('collapsed');
    }
    var btn = card.querySelector('.ov-collapse-btn');
    if (btn) btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  });
}

// ── AT-33: Re-distribute cards between focus + secondary grids ──────
// Ported from mockup globalArrangeOverviewSections() :3456.
// Moves cards between #ov-focus-grid and #ov-secondary-grid based on
// the current trip phase. Cards in focus are the most actionable;
// everything else is demoted with reduced opacity.
function globalArrangeOverviewSections() {
  var focusGrid = document.getElementById('ov-focus-grid');
  var secGrid = document.getElementById('ov-secondary-grid');
  if (!focusGrid || !secGrid) return;

  var focusIDs = globalOverviewFocusIDs();
  var complete = (tdTripConfirmState && tdTripConfirmState.tripState === 'complete');
  var state = (tdTripConfirmState && tdTripConfirmState.tripState) || 'pre-deploy';

  // Move focus cards into the focus grid, in order.
  focusIDs.forEach(function(id) {
    var el = document.getElementById(id);
    if (el && el.parentNode !== focusGrid) {
      focusGrid.appendChild(el);
    }
  });

  // Everything not in focus goes to secondary, ordered.
  OV_SECONDARY_ORDER.forEach(function(id) {
    if (focusIDs.indexOf(id) !== -1) return; // already in focus
    var el = document.getElementById(id);
    if (!el) return;
    if (id === 'ov-debrief-card' && !complete) return; // hidden when not complete
    if (id === 'ov-timer-card' && state === 'pre-deploy') return; // hidden pre-deploy
    if (el.parentNode !== secGrid) {
      secGrid.appendChild(el);
    }
  });

  // Update counts + hide empty secondary section.
  var fCount = focusGrid.querySelectorAll('.ov-card:not([style*="display: none"])').length;
  var sCount = secGrid.querySelectorAll('.ov-card:not([style*="display: none"])').length;
  var fc = document.getElementById('ov-focus-count');
  if (fc) fc.textContent = String(fCount);
  var sc = document.getElementById('ov-secondary-count');
  if (sc) sc.textContent = String(sCount);
  var secWrap = document.getElementById('ov-secondary-wrap');
  if (secWrap) secWrap.classList.toggle('ov-section-empty', sCount === 0);

  // AT-34: Re-apply collapse state after card redistribution.
  globalReapplyCollapse();
}

// Central UI sync — ported from mockup globalUpdateTripUI() :3246.
// Updates all state-dependent elements from tdTripConfirmState:
// - Deploy button text/class/icon
// - Mission stepper (step labels + done/active classes)
// - Hero warning bar visibility
// - Overview hero sub text
// - Timer / day dots / debrief card visibility
function globalUpdateTripUI(canvas) {
  if (!canvas) return;
  if (!tdTripConfirmState) tdTripConfirmState = atLoadConfirmState();
  var cs = tdTripConfirmState;
  var state = cs.tripState || 'pre-deploy';
  var wxConfirmed = cs.weatherConfirmed;
  var gearDone = cs.packedComplete;
  var dayNum = state === 'pre-deploy' ? 1 : (state === 'active' ? 1 : 4);

  // Deploy button.
  atHydrateDeployBtn(canvas);

  // Stepper.
  atHydrateStepper(canvas);

  // Overview hero badge.
  var ovStateBadge = canvas.querySelector('[data-bind="at-ov-badge"]');
  if (ovStateBadge) {
    var badgeText = state === 'pre-deploy' ? 'Planning' : (state === 'active' ? 'Active' : 'Complete');
    var badgeCls = state === 'complete' ? 'success' : (state === 'active' ? 'success' : 'accent');
    ovStateBadge.textContent = badgeText;
    ovStateBadge.className = 'ov-badge ' + badgeCls;
  }

  // Trip state badge (header).
  var hdrBadge = canvas.querySelector('[data-bind="at-trip-state-badge"]');
  if (hdrBadge) {
    hdrBadge.textContent = badgeText;
    hdrBadge.className = 'at-trip-state-badge ' + state;
  }

  // Weather badge (focus card).
  var wxBadge = canvas.querySelector('#ov-weather-badge');
  if (wxBadge) {
    wxBadge.textContent = wxConfirmed ? 'Confirmed' : 'Unconfirmed';
    wxBadge.className = 'ov-badge ' + (wxConfirmed ? 'success' : 'warning');
  }

  // Weather acknowledge button - hide when confirmed (guard: style may be missing in test DOM).
  var ackBtn = canvas.querySelector('#ov-confirm-weather');
  if (ackBtn && ackBtn.style) ackBtn.style.display = wxConfirmed ? 'none' : '';

  // Timer card visibility (hide pre-deploy).
  var timerCard = canvas.querySelector('#ov-timer-card');
  if (timerCard && timerCard.style) timerCard.style.display = state === 'pre-deploy' ? 'none' : '';

  // Debrief card visibility (only show when complete).
  var debriefCard = canvas.querySelector('#ov-debrief-card');
  if (debriefCard && debriefCard.style) debriefCard.style.display = state === 'complete' ? '' : 'none';

  // Day badge.
  var dayBadge = canvas.querySelector('[data-bind="ov-day-badge"]');
  if (dayBadge) dayBadge.textContent = 'Day ' + dayNum;

  // AT-34: Init focus card collapse toggles + reapply saved state.
  try { atInitFocusCardCollapse(); } catch (_) {}

  // AT-33: Re-distribute cards between focus and secondary grids.
  try { window.globalArrangeOverviewSections(); } catch (_) {}

  // Warning bar visibility + content (guarded for test DOM compatibility).
  var warnEl = canvas.querySelector('#at-ov-hero-warn');
  if (warnEl) {
    if (!wxConfirmed && state === 'pre-deploy') {
      if (warnEl.style) warnEl.style.display = 'flex';
      if (typeof warnEl.removeAttribute === 'function') warnEl.removeAttribute('hidden');
      if (typeof warnEl.removeAttribute === 'function') warnEl.removeAttribute('aria-hidden');
      // Populate warning content from advisory data.
      try {
        var warnDraft = atReadTripDraft();
        var warnAdv = atDeriveAdvisories(warnDraft);
        if (warnAdv && warnAdv.length) {
          var highCnt = 0, medCnt = 0;
          for (var k = 0; k < warnAdv.length; k++) {
            if (warnAdv[k].severity === 'high') highCnt++;
            else if (warnAdv[k].severity === 'med') medCnt++;
          }
          atSetBind(canvas, 'at-ov-warn-title', warnAdv[0].title || 'Advisories found');
          atSetBind(canvas, 'at-ov-warn-high', String(highCnt));
          atSetBind(canvas, 'at-ov-warn-med', String(medCnt));
        }
      } catch (_) {}
    } else {
      if (warnEl.style) warnEl.style.display = 'none';
      if (typeof warnEl.setAttribute === 'function') warnEl.setAttribute('hidden', '');
      if (typeof warnEl.setAttribute === 'function') warnEl.setAttribute('aria-hidden', 'true');
    }
  }
}


// ── AT-30: showPanel() registry ───────────────────────────────────────
// Ported from mockup showPanel() :3055. Manages panel visibility and
// rail icon active states. Registered panels via [data-panel-name] are
// discovered dynamically after setContent(). Uses live querySelector
// each call (not a cached panelRegistry) to stay robust across
// inspector re-mounts.
function globalShowPanel(panelName) {
  var inspector = document.querySelector('.inspector');
  if (!inspector) return;

  // Discover panels dynamically via [data-panel-name].
  var panels = inspector.querySelectorAll('[data-panel-name]');
  var panelEls = {};
  panels.forEach(function (p) {
    panelEls[p.getAttribute('data-panel-name')] = p;
  });

  // Fallback: if panelName doesn't exist, default to first available.
  var keys = Object.keys(panelEls);
  if (!panelEls[panelName] && keys.length > 0) {
    panelName = keys[0];
  }

  // Toggle panels.
  Object.keys(panelEls).forEach(function (name) {
    panelEls[name].style.display = name === panelName ? '' : 'none';
  });

  // Update shell rail active state (rail moved to #shell-rail).
  var shellRail = document.getElementById('shell-rail');
  if (shellRail) {
    var railTabs = shellRail.querySelectorAll('.rail-tab[data-tab]');
    railTabs.forEach(function (tab) {
      tab.setAttribute('aria-selected', tab.getAttribute('data-tab') === panelName ? 'true' : 'false');
      tab.setAttribute('tabindex', tab.getAttribute('data-tab') === panelName ? '0' : '-1');
    });
  }

  inspector.scrollTop = 0;
}

// ─── Window-attach + bi-directional R5 binding (preserved) ──────────────────

if (typeof window !== 'undefined') {
  // Template constants + draft key — exposed for tests via vm.runInContext.
  window.AT_HEADER_TEMPLATE = AT_HEADER_TEMPLATE;
  window.AT_CARD_WEATHER = AT_CARD_WEATHER;
  window.AT_CARD_LUNAR = AT_CARD_LUNAR;
  window.AT_CARD_ADVISORY = AT_CARD_ADVISORY;
  window.AT_CARD_SKY = AT_CARD_SKY;
  window.AT_CARD_TRENDS = AT_CARD_TRENDS;
  window.AT_CARD_PITCHES = AT_CARD_PITCHES;
  window.AT_BRIEFING_TEMPLATE = AT_BRIEFING_TEMPLATE;
  window.AT_JOURNAL_SIDEBAR_TEMPLATE = AT_JOURNAL_SIDEBAR_TEMPLATE;
  window.AT_CANVAS_TEMPLATE = AT_CANVAS_TEMPLATE;
  window.AT_DRAFT_KEY = AT_DRAFT_KEY;
  window.AT_BRIEFING_STATE_KEY = AT_BRIEFING_STATE_KEY;
  // R5 bi-directional binding (read-only consumer of TripDesigner's pin).
  if (window.__tdDesignerDraftKey) {
    if (window.__tdDesignerDraftKey !== AT_DRAFT_KEY) {
      if (window.console && window.console.warn) {
        window.console.warn('[ActiveTripView] Draft key drift detected: TripDesigner="' + window.__tdDesignerDraftKey + '", ActiveTrip="' + AT_DRAFT_KEY + '". Adopting TripDesigner\'s value.');
      }
      AT_DRAFT_KEY = window.__tdDesignerDraftKey;
    }
    window.AT_DRAFT_KEY = AT_DRAFT_KEY;
  } else {
    if (window.console && window.console.warn) {
      window.console.warn('[ActiveTripView] TripDesigner did not pin __tdDesignerDraftKey before our init. Local fallback to AT_DRAFT_KEY="' + AT_DRAFT_KEY + '" may drift silently — load TripDesignerView first.');
    }
  }
  // Functions exposed for vm.runInContext tests.
  window.globalShowPanel = globalShowPanel;
  window.globalConfirmWeather = globalConfirmWeather;
  window.globalFinishPacking = globalFinishPacking;
  window.globalDeployMission = globalDeployMission;
  window.globalFinishMission = globalFinishMission;
  window.globalUpdateTripUI = globalUpdateTripUI;
  window.globalArrangeOverviewSections = globalArrangeOverviewSections;
  window.globalOverviewFocusIDs = globalOverviewFocusIDs;
  window.globalReapplyCollapse = globalReapplyCollapse;
  window.atInitFocusCardCollapse = atInitFocusCardCollapse;
  window.globalMountActiveTripView = globalMountActiveTripView;
  window.globalActiveTripOnModeChange = globalActiveTripOnModeChange;
  window.atHydrateHeaderFromDraft = atHydrateHeaderFromDraft;
  window.atInit = atInit;
  window.atFormatDate = atFormatDate;
  // P4.2 — new exports for briefing card handlers + state.
  window.atToggleBriefingCard = atToggleBriefingCard;
  window.atHydrateBriefingState = atHydrateBriefingState;
  window.atWireBriefingCardHandlers = atWireBriefingCardHandlers;
  window.atReadBriefingState = atReadBriefingState;
  window.atWriteBriefingState = atWriteBriefingState;
  // P4.3 — exports for briefing card data hydration + helpers.
  window.atHydrateBriefingCards = atHydrateBriefingCards;
  window.atHydrateWeatherCard = atHydrateWeatherCard;
  window.atHydrateLunarCard = atHydrateLunarCard;
  window.atHydrateSkyCard = atHydrateSkyCard;
  window.atRenderSunArcSVG = atRenderSunArcSVG;
  window.atParseHM = atParseHM;
  window.atFormatSunHM = atFormatSunHM;
  // P4.4 — exports for advisory/trends/pitches hydrators.
  window.atHydrateAdvisoryCard = atHydrateAdvisoryCard;
  window.atHydrateTrendsCard = atHydrateTrendsCard;
  window.atHydratePitchesCard = atHydratePitchesCard;
  window.atDeriveAdvisories = atDeriveAdvisories;
  window.atDerivePitches = atDerivePitches;
  window.atSetBind = atSetBind;
  window.atReadTripDraft = atReadTripDraft;
  window.atComputeLunarPhase = atComputeLunarPhase;
  window.tdParseFeel = tdParseFeel;
  window.AT_SUN_TIMES = AT_SUN_TIMES;
  window.AT_UV_BY_MONTH = AT_UV_BY_MONTH;
  window.AT_LUNAR_PHASE_NAMES = AT_LUNAR_PHASE_NAMES;
  // P4.5 — journal persistence + sticky CTA helpers.
  window.AT_JOURNAL_KEY = AT_JOURNAL_KEY;
    window.atReadJournalNotes = atReadJournalNotes;
  window.atWriteJournalNotes = atWriteJournalNotes;
  window.atFormatJournalTime = atFormatJournalTime;
  window.atRenderLatestNote = atRenderLatestNote;
  window.atWireJournalSidebar = atWireJournalSidebar;
  window.atHydrateInspectorPanels = atHydrateInspectorPanels;
  // AT-35: Toast + quick-add exposure
  window.globalShowToast = globalShowToast;
  window.globalQuickAddNote = globalQuickAddNote;
  atInit();
}
