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

// Persistent journal sidebar (unchanged from P4.1).
var AT_JOURNAL_SIDEBAR_TEMPLATE = `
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
`;

var AT_STICKY_CTA_TEMPLATE = `
<div class="at-sticky-cta-bar" role="toolbar" aria-label="Trip actions">
  <button type="button" class="at-cta-btn at-cta-primary" id="at-cta-complete">✅ Mark Trip Complete</button>
  <button type="button" class="at-cta-btn at-cta-secondary" id="at-cta-journal">📓 Open Full Journal</button>
  <button type="button" class="at-cta-btn at-cta-secondary" id="at-cta-share">↗ Share</button>
</div>
`;

// ── PR-AT.1: Mission overview panel ────────────────────────────────────
// Mirrors the mockup's ov-hero card — at-a-glance trip context + weather
// snapshot + key metrics. Sits between the trip-card header and the
// briefing grid so the user sees mission status without expanding cards.
var AT_OVERVIEW_TEMPLATE = `
<section class="at-overview" id="at-overview" aria-label="Mission overview">
  <div class="at-ov-card">
    <div class="at-ov-main">
      <div class="at-ov-hero">
        <div class="at-ov-icon" aria-hidden="true" data-bind="at-ov-icon">🏔️</div>
        <div class="at-ov-title-block">
          <h2 class="at-ov-title" data-bind="at-ov-title">Mission Active</h2>
          <div class="at-ov-route" data-bind="at-ov-route">
            <span class="at-ov-route-origin" data-bind="at-ov-route-origin">—</span>
            <span class="at-ov-route-arrow" aria-hidden="true">→</span>
            <span class="at-ov-route-dest" data-bind="at-ov-route-dest">—</span>
          </div>
        </div>
        <span class="at-ov-badge" data-bind="at-ov-badge">⚡ Deployed</span>
      </div>
      <div class="at-ov-weather" id="at-ov-weather-block">
        <span class="at-ov-wx-icon" aria-hidden="true" data-bind="at-ov-wx-icon">⛅</span>
        <span class="at-ov-wx-temp" data-bind="at-ov-wx-temp">—°C</span>
        <span class="at-ov-wx-desc" data-bind="at-ov-wx-desc">Loading conditions…</span>
        <span class="at-ov-wx-chip high" data-bind="at-ov-wx-wind">💨 — km/h</span>
        <span class="at-ov-wx-chip med" data-bind="at-ov-wx-rain">🌧 —%</span>
      </div>
    </div>
    <div class="at-ov-metrics">
      <div class="at-ov-metric">
        <div class="at-ov-m-label">Duration</div>
        <div class="at-ov-m-value accent" data-bind="at-ov-m-duration">—</div>
      </div>
      <div class="at-ov-metric">
        <div class="at-ov-m-label">Activity</div>
        <div class="at-ov-m-value" data-bind="at-ov-m-activity">—</div>
      </div>
      <div class="at-ov-metric">
        <div class="at-ov-m-label">Crew</div>
        <div class="at-ov-m-value success" data-bind="at-ov-m-crew">—</div>
      </div>
      <div class="at-ov-metric">
        <div class="at-ov-m-label">Forecast</div>
        <div class="at-ov-m-value" data-bind="at-ov-m-forecast">—</div>
      </div>
    </div>
  </div>
</section>
`;

// ── PR-AT.2: Rail tabs ── switch canvas content between Overview /
// Journal / Gear / Map / Ready views. Mirrors the mockup's left-rail
// panel-switching pattern but rendered as horizontal pill tabs inside
// the canvas. Active tab persisted to localStorage.
var AT_RAIL_TABS_KEY = 'td_active_trip_rail_tab';
var AT_RAIL_TABS_TEMPLATE = `
<div class="at-rail-tabs" role="tablist" aria-label="Workspace sections" id="at-rail-tabs">
  <button type="button" class="at-rail-tab active" role="tab" aria-selected="true" data-at-tab="overview">
    <span aria-hidden="true">📋</span> Overview
  </button>
  <button type="button" class="at-rail-tab" role="tab" aria-selected="false" data-at-tab="journal">
    <span aria-hidden="true">📓</span> Journal
  </button>
  <button type="button" class="at-rail-tab" role="tab" aria-selected="false" data-at-tab="gear">
    <span aria-hidden="true">🎒</span> Gear
  </button>
  <button type="button" class="at-rail-tab" role="tab" aria-selected="false" data-at-tab="map">
    <span aria-hidden="true">🗺️</span> Map
  </button>
  <button type="button" class="at-rail-tab" role="tab" aria-selected="false" data-at-tab="ready">
    <span aria-hidden="true">✅</span> Ready
  </button>
</div>
`;

// ── PR-AT.2: Journal content panel (shown when Journal tab is active) ──
var AT_JOURNAL_CONTENT_TEMPLATE = `
<section class="at-content-section" id="at-section-journal" hidden aria-hidden="true">
  <div class="at-journal-panel">
    <div class="at-journal-header">
      <h2><span aria-hidden="true">📓</span> Trip Journal</h2>
      <button type="button" class="at-journal-add-entry" id="at-journal-new-entry">+ New Entry</button>
    </div>
    <div class="at-journal-mood-row" id="at-journal-mood-row" role="radiogroup" aria-label="How are you feeling?">
      <button class="at-journal-mood-btn active" role="radio" aria-checked="true" data-mood="great">
        <span class="mood-emoji" aria-hidden="true">🤩</span>Great
      </button>
      <button class="at-journal-mood-btn" role="radio" aria-checked="false" data-mood="good">
        <span class="mood-emoji" aria-hidden="true">😊</span>Good
      </button>
      <button class="at-journal-mood-btn" role="radio" aria-checked="false" data-mood="okay">
        <span class="mood-emoji" aria-hidden="true">😐</span>Okay
      </button>
      <button class="at-journal-mood-btn" role="radio" aria-checked="false" data-mood="tired">
        <span class="mood-emoji" aria-hidden="true">😓</span>Tired
      </button>
      <button class="at-journal-mood-btn" role="radio" aria-checked="false" data-mood="stoked">
        <span class="mood-emoji" aria-hidden="true">🔥</span>Stoked
      </button>
    </div>
    <div class="at-journal-entries" id="at-journal-entries">
      <div class="at-journal-empty">
        <span style="font-size:32px;display:block;margin-bottom:8px;opacity:0.5">📝</span>
        <strong>No journal entries yet.</strong>
        <p style="margin-top:4px;color:var(--text-tertiary,#64748b)">Add your first observation, photo, or trail note.</p>
      </div>
    </div>
    <div class="at-journal-new-entry-form" id="at-journal-entry-form" hidden>
      <textarea class="at-journal-textarea" id="at-journal-textarea" placeholder="What happened? Trail conditions, wildlife, weather, route notes…" rows="4"></textarea>
      <div style="display:flex;gap:8px;margin-top:8px;align-items:center;justify-content:flex-end">
        <button type="button" class="btn at-journal-cancel" id="at-journal-cancel">Cancel</button>
        <button type="button" class="btn primary at-journal-save" id="at-journal-save">💾 Save Entry</button>
      </div>
    </div>
  </div>
</section>
`;

// ── PR-AT.2: Gear packing panel (shown when Gear tab is active) ──
// Reuses GearRepository.getAll() from GearClosetPanel.mjs pattern.
// Items are grouped by category with checkboxes.
var AT_PACKING_TEMPLATE = `
<section class="at-content-section" id="at-section-gear" hidden aria-hidden="true">
  <div class="at-gear-panel">
    <div class="at-gear-header">
      <h2><span aria-hidden="true">🎒</span> Packing List</h2>
      <div class="at-gear-summary" id="at-packing-summary">
        <span class="at-gear-stat"><span class="label">Items</span><span class="value" data-bind="at-pack-total-items">0</span></span>
        <span class="at-gear-stat"><span class="label">Pack</span><span class="value accent" data-bind="at-pack-pack-weight">0 g</span></span>
        <span class="at-gear-stat"><span class="label">Worn</span><span class="value worn" data-bind="at-pack-worn-weight">0 g</span></span>
        <span class="at-gear-stat"><span class="label">Consum.</span><span class="value consum" data-bind="at-pack-consum-weight">0 g</span></span>
        <span class="at-gear-stat total"><span class="label">Total</span><span class="value" data-bind="at-pack-total-weight">0 g</span></span>
      </div>
    </div>
    <div class="at-gear-categories" id="at-packing-categories">
      <div class="at-gear-empty">
        <span style="font-size:32px;display:block;margin-bottom:8px;opacity:0.5">🎒</span>
        <strong>No gear loaded.</strong>
        <p style="margin-top:4px;color:var(--text-tertiary,#64748b)">Import gear from your closet or a CSV file to start packing.</p>
        <button type="button" class="btn primary" id="at-pack-import" style="margin-top:12px">📥 Import from Gear Closet</button>
      </div>
    </div>
  </div>
</section>
`;

// ── PR-AT.2: Map view placeholder (shown when Map tab is active) ──
var AT_MAP_CONTENT_TEMPLATE = `
<section class="at-content-section" id="at-section-map" hidden aria-hidden="true">
  <div class="at-map-panel">
    <div class="at-map-header">
      <h2><span aria-hidden="true">🗺️</span> Trip Map</h2>
      <span class="at-map-coords" data-bind="at-map-coords">—</span>
    </div>
    <div class="at-map-placeholder" id="at-map-container">
      <div class="at-map-empty-state">
        <span style="font-size:48px;display:block;margin-bottom:12px;opacity:0.6">🗺️</span>
        <strong>Map view coming soon</strong>
        <p style="margin-top:4px;color:var(--text-tertiary,#64748b);font-size:12px">Full topographic map with route overlay, waypoints, and campsite pins launches in P4.5.</p>
        <button type="button" class="btn" id="at-map-open-full" style="margin-top:12px">🗺️ Open in Full Map View</button>
      </div>
    </div>
  </div>
</section>
`;

// ── PR-AT.2: Ready checklist (shown when Ready tab is active) ──
var AT_READY_CONTENT_TEMPLATE = `
<section class="at-content-section" id="at-section-ready" hidden aria-hidden="true">
  <div class="at-ready-panel">
    <div class="at-ready-header">
      <h2><span aria-hidden="true">✅</span> Pre-Deployment Checklist</h2>
      <span class="at-ready-progress" data-bind="at-ready-progress">0/6</span>
    </div>
    <div class="at-ready-checks" id="at-ready-checks">
      <label class="at-ready-check">
        <input type="checkbox" data-ready-check="weather" />
        <span class="at-ready-check-body">
          <strong>Weather window verified</strong>
          <small>Confirm forecast is within safe parameters for the full trip duration.</small>
        </span>
      </label>
      <label class="at-ready-check">
        <input type="checkbox" data-ready-check="gear" />
        <span class="at-ready-check-body">
          <strong>Gear packed &amp; weighed</strong>
          <small>All essential gear checked off. Base weight under target.</small>
        </span>
      </label>
      <label class="at-ready-check">
        <input type="checkbox" data-ready-check="food" />
        <span class="at-ready-check-body">
          <strong>Food &amp; water planned</strong>
          <small>Calories, water sources, and resupply points mapped.</small>
        </span>
      </label>
      <label class="at-ready-check">
        <input type="checkbox" data-ready-check="nav" />
        <span class="at-ready-check-body">
          <strong>Navigation loaded</strong>
          <small>GPX track, offline maps, and key waypoints downloaded.</small>
        </span>
      </label>
      <label class="at-ready-check">
        <input type="checkbox" data-ready-check="permits" />
        <span class="at-ready-check-body">
          <strong>Permits secured</strong>
          <small>Wilderness permit, campfire permit, and any zone-specific passes.</small>
        </span>
      </label>
      <label class="at-ready-check">
        <input type="checkbox" data-ready-check="comms" />
        <span class="at-ready-check-body">
          <strong>Comms plan shared</strong>
          <small>Satellite messenger tested. Itinerary shared with emergency contact.</small>
        </span>
      </label>
    </div>
    <div style="padding:16px 0 0;text-align:center">
      <button type="button" class="deploy-btn ov-deploy-btn pre-deploy locked" id="at-ready-deploy" disabled>
        🚀 Deploy Mission
      </button>
      <p style="font-size:10px;color:var(--text-tertiary,#64748b);margin-top:6px">Complete all 6 checks to unlock deployment.</p>
    </div>
  </div>
</section>
`;

var AT_CANVAS_TEMPLATE = AT_HEADER_TEMPLATE + AT_OVERVIEW_TEMPLATE + AT_RAIL_TABS_TEMPLATE
  + '<div id="at-content-wrapper">'
  + '<div id="at-content-overview">' + AT_BRIEFING_TEMPLATE + '</div>'
  + AT_JOURNAL_CONTENT_TEMPLATE
  + AT_PACKING_TEMPLATE
  + AT_MAP_CONTENT_TEMPLATE
  + AT_READY_CONTENT_TEMPLATE
  + '</div>'
  + AT_STICKY_CTA_TEMPLATE;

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
          // Write real weather data into the card's data-bind cells.
          const nowTemp = data.current && typeof data.current.temp === 'number'
            ? Math.round(data.current.temp) : 15;
          atSetBind(canvas, 'at-card-weather-now-temp', nowTemp);
          atSetBind(canvas, 'at-card-weather-range', (nowTemp + 5) + '°C / ' + (nowTemp - 8) + '°C');
          atSetBind(canvas, 'at-card-weather-feels', 'feels like ' + tdParseFeel(data.current.feel, nowTemp - 4) + '°C');
          atSetBind(canvas, 'at-card-weather-wind', (typeof data.current.wind === 'number' ? Math.round(data.current.wind) : 18) + ' km/h');
          atSetBind(canvas, 'at-card-weather-rain', (data.current.rain != null ? data.current.rain : 'n/a') + '%');
          atSetBind(canvas, 'at-card-weather-uv', (typeof data.current.uvi === 'number' ? data.current.uvi : 5));
          atSetBind(canvas, 'at-card-weather-humidity', (typeof data.current.humidity === 'number' ? data.current.humidity : 42) + '%');
          atSetBind(canvas, 'at-card-weather-visibility', '14 km');
          atSetBind(canvas, 'at-card-weather-sun', (data.sunrise || '06:00'));
          atSetBind(canvas, 'at-card-weather-summary', 'Wind ' + (typeof data.current.wind === 'number' ? Math.round(data.current.wind) : 18) + ' km/h');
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
  const uv = month ? (AT_UV_BY_MONTH[month] || 5) : 5;
  const sun = month && AT_SUN_TIMES[month] ? AT_SUN_TIMES[month][0] : '06:00';
  atSetBind(canvas, 'at-card-weather-now-temp', temp);
  atSetBind(canvas, 'at-card-weather-range', max + '°C / ' + min + '°C');
  atSetBind(canvas, 'at-card-weather-feels', 'feels like ' + feels + '°C · partly cloudy');
  atSetBind(canvas, 'at-card-weather-wind', wind + ' km/h');
  atSetBind(canvas, 'at-card-weather-rain', rain + '%');
  atSetBind(canvas, 'at-card-weather-uv', uv);
  atSetBind(canvas, 'at-card-weather-humidity', '42%');
  atSetBind(canvas, 'at-card-weather-visibility', '14 km');
  atSetBind(canvas, 'at-card-weather-sun', sun);
  const summary = 'Wind ' + wind + ' km/h · ' + rain + '% rain';
  atSetBind(canvas, 'at-card-weather-summary', summary);
  atSetBind(canvas, 'at-card-weather-updated', 'Updated just now');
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
  if (!month || !AT_SUN_TIMES[month]) return;
  var sunrise = AT_SUN_TIMES[month][0];
  var sunset = AT_SUN_TIMES[month][1];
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
  // Route: origin → destination — use draft fields directly.
  atSetBind(canvas, 'at-ov-route-origin', draft.origin || '—');
  atSetBind(canvas, 'at-ov-route-dest', draft.destination || '—');
  // Badge: "⚡ Deployed" / "🟢 Active"
  atSetBind(canvas, 'at-ov-badge', '⚡ Deployed');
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
}

// ─── PR-AT.2: Rail tab switching ──────────────────────────────────────

function atReadRailTab() {
  try {
    var raw = window.localStorage && window.localStorage.getItem(AT_RAIL_TABS_KEY);
    if (raw) return raw;
  } catch (_) {}
  return 'overview';
}

function atWriteRailTab(tabId) {
  try {
    if (window.localStorage) window.localStorage.setItem(AT_RAIL_TABS_KEY, tabId);
  } catch (_) {}
}

/**
 * Switch the active rail tab. Shows the corresponding content section,
 * hides others, updates aria-selected + .active on tab buttons.
 * @param {Element} canvas
 * @param {string} tabId - overview | journal | gear | map | ready
 */
function atSwitchTab(canvas, tabId) {
  if (!canvas) return;
  // Update tab buttons.
  var tabs = canvas.querySelectorAll('.at-rail-tab[data-at-tab]');
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    if (t.getAttribute('data-at-tab') === tabId) {
      t.classList.add('active');
      t.setAttribute('aria-selected', 'true');
    } else {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    }
  }
  // Show/hide content sections.
  var overviewEl = canvas.querySelector('#at-content-overview');
  var sectionIds = ['at-section-journal', 'at-section-gear', 'at-section-map', 'at-section-ready'];
  if (tabId === 'overview') {
    if (overviewEl) { overviewEl.hidden = false; overviewEl.setAttribute('aria-hidden', 'false'); }
    for (var j = 0; j < sectionIds.length; j++) {
      var sec = canvas.querySelector('#' + sectionIds[j]);
      if (sec) { sec.hidden = true; sec.setAttribute('aria-hidden', 'true'); }
    }
  } else {
    if (overviewEl) { overviewEl.hidden = true; overviewEl.setAttribute('aria-hidden', 'true'); }
    for (var k = 0; k < sectionIds.length; k++) {
      var s = canvas.querySelector('#' + sectionIds[k]);
      if (!s) continue;
      var isTarget = sectionIds[k] === 'at-section-' + tabId;
      s.hidden = !isTarget;
      s.setAttribute('aria-hidden', isTarget ? 'false' : 'true');
    }
  }
  atWriteRailTab(tabId);
}

function atWireRailTabs(canvas) {
  if (!canvas) return;
  var tablist = canvas.querySelector('#at-rail-tabs');
  if (!tablist) return;
  tablist.addEventListener('click', function (ev) {
    var tab = ev.target.closest('.at-rail-tab[data-at-tab]');
    if (!tab) return;
    var tabId = tab.getAttribute('data-at-tab');
    atSwitchTab(canvas, tabId);
    // When switching to gear tab, hydrate the packing panel.
    if (tabId === 'gear') atHydratePackingPanel(canvas);
    // When switching to ready tab, refresh the checklist.
    if (tabId === 'ready') atRefreshReadyProgress(canvas);
  });
  // Restore persisted tab.
  var savedTab = atReadRailTab();
  if (savedTab && savedTab !== 'overview') {
    atSwitchTab(canvas, savedTab);
  }
}

// ─── PR-AT.2: Journal mood buttons (canvas-side journal tab) ─────────

function atWireMoodButtons(canvas) {
  if (!canvas) return;
  var moodRow = canvas.querySelector('#at-journal-mood-row');
  if (!moodRow) return;
  moodRow.addEventListener('click', function (ev) {
    var btn = ev.target.closest('.at-journal-mood-btn[data-mood]');
    if (!btn) return;
    var buttons = moodRow.querySelectorAll('.at-journal-mood-btn');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.remove('active');
      buttons[i].setAttribute('aria-checked', 'false');
    }
    btn.classList.add('active');
    btn.setAttribute('aria-checked', 'true');
    try {
      if (window.localStorage) window.localStorage.setItem('td_at_journal_mood', btn.getAttribute('data-mood'));
    } catch (_) {}
  });
  // Restore persisted mood.
  try {
    var savedMood = window.localStorage && window.localStorage.getItem('td_at_journal_mood');
    if (savedMood) {
      var savedBtn = moodRow.querySelector('.at-journal-mood-btn[data-mood="' + savedMood + '"]');
      if (savedBtn) {
        var all = moodRow.querySelectorAll('.at-journal-mood-btn');
        for (var j = 0; j < all.length; j++) {
          all[j].classList.remove('active');
          all[j].setAttribute('aria-checked', 'false');
        }
        savedBtn.classList.add('active');
        savedBtn.setAttribute('aria-checked', 'true');
      }
    }
  } catch (_) {}
}

// ─── PR-AT.2: Journal mood buttons (inspector-side sidebar) ─────────

function atWireInspectorMoodButtons(canvas) {
  if (!canvas) return;
  if (typeof document === 'undefined') return;
  var moodRow = document.getElementById('at-insp-mood-row');
  if (!moodRow) return;
  moodRow.addEventListener('click', function (ev) {
    var btn = ev.target.closest('.at-insp-mood-btn[data-mood]');
    if (!btn) return;
    var buttons = moodRow.querySelectorAll('.at-insp-mood-btn');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.remove('active');
      buttons[i].setAttribute('aria-checked', 'false');
    }
    btn.classList.add('active');
    btn.setAttribute('aria-checked', 'true');
    try {
      if (window.localStorage) window.localStorage.setItem('td_at_insp_mood', btn.getAttribute('data-mood'));
    } catch (_) {}
  });
}

// ─── PR-AT.2: Journal entry form (canvas-side) ───────────────────────

function atWireJournalEntryForm(canvas) {
  if (!canvas) return;
  var newBtn = canvas.querySelector('#at-journal-new-entry');
  var cancelBtn = canvas.querySelector('#at-journal-cancel');
  var saveBtn = canvas.querySelector('#at-journal-save');
  var form = canvas.querySelector('#at-journal-entry-form');
  var textarea = canvas.querySelector('#at-journal-textarea');
  var entries = canvas.querySelector('#at-journal-entries');
  if (newBtn) {
    newBtn.addEventListener('click', function () {
      if (form) form.hidden = false;
    });
  }
  if (cancelBtn) {
    cancelBtn.addEventListener('click', function () {
      if (form) form.hidden = true;
      if (textarea) textarea.value = '';
    });
  }
  if (saveBtn && textarea && entries && form) {
    saveBtn.addEventListener('click', function () {
      var text = (textarea.value || '').trim();
      if (!text) return;
      var now = new Date();
      var timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      var dateStr = now.toLocaleDateString([], { month: 'short', day: 'numeric' });
      // Read saved mood.
      var moodEmoji = '📝';
      try {
        var savedMood = window.localStorage && window.localStorage.getItem('td_at_journal_mood');
        var moodMap = { great: '🤩', good: '😊', okay: '😐', tired: '😓', stoked: '🔥' };
        if (savedMood && moodMap[savedMood]) moodEmoji = moodMap[savedMood];
      } catch (_) {}
      // Remove empty state if present.
      var emptyEl = entries.querySelector('.at-journal-empty');
      if (emptyEl) emptyEl.remove();
      // Prepend new entry.
      var entryHtml = '<div class="at-journal-entry" style="display:flex;gap:10px;padding:10px;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;margin-bottom:8px;align-items:flex-start">'
        + '<span style="font-size:20px;flex-shrink:0" aria-hidden="true">' + moodEmoji + '</span>'
        + '<div style="flex:1"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">'
        + '<span style="font-size:10px;font-weight:800;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.5px">' + dateStr + ' · ' + timeStr + '</span>'
        + '</div><div style="font-size:12px;color:var(--text-primary,#f8fafc);line-height:1.5">' + text.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</div></div></div>';
      entries.insertAdjacentHTML('afterbegin', entryHtml);
      // Persist to localStorage.
      atSaveJournalEntry(text, moodEmoji);
      textarea.value = '';
      form.hidden = true;
    });
  }
}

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

function atHydratePackingPanel(canvas) {
  if (!canvas) return;
  var items = atReadGearItems();
  var catsEl = canvas.querySelector('#at-packing-categories');
  if (!catsEl) return;
  if (items.length === 0) return; // Keep the empty state.

  // Calculate weight breakdown.
  var packWeight = 0, wornWeight = 0, consumableWeight = 0;
  var categories = {};
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var w = (typeof it.weight === 'number' && isFinite(it.weight)) ? it.weight : 0;
    var cat = (it.category || 'Other').toString().trim();
    if (!categories[cat]) categories[cat] = [];
    categories[cat].push(it);
    if (it.isWorn === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 1)) wornWeight += w;
    else if (it.isConsumable === true || (typeof it.markedAsWeightType === 'number' && it.markedAsWeightType === 2)) consumableWeight += w;
    else packWeight += w;
  }
  var totalWeight = packWeight + wornWeight + consumableWeight;

  // Update summary stats.
  atSetBind(canvas, 'at-pack-total-items', items.length);
  atSetBind(canvas, 'at-pack-pack-weight', _atFmtWeight(packWeight));
  atSetBind(canvas, 'at-pack-worn-weight', _atFmtWeight(wornWeight));
  atSetBind(canvas, 'at-pack-consum-weight', _atFmtWeight(consumableWeight));
  atSetBind(canvas, 'at-pack-total-weight', _atFmtWeight(totalWeight));

  // Build category accordions.
  var catNames = Object.keys(categories).sort();
  var html = '';
  for (var c = 0; c < catNames.length; c++) {
    var catName = catNames[c];
    var catItems = categories[catName];
    var catWeight = 0;
    for (var ci = 0; ci < catItems.length; ci++) {
      var ciw = (typeof catItems[ci].weight === 'number' && isFinite(catItems[ci].weight)) ? catItems[ci].weight : 0;
      catWeight += ciw;
    }
    html += '<div class="at-gear-cat"><div class="at-gear-cat-h"><span class="name">' + catName + '</span><span class="count">' + catItems.length + ' · ' + _atFmtWeight(catWeight) + '</span></div><div class="at-gear-cat-b">';
    for (var gi = 0; gi < catItems.length; gi++) {
      var gItem = catItems[gi];
      var gName = gItem.name || 'Unnamed item';
      var gWeight = (typeof gItem.weight === 'number' && isFinite(gItem.weight)) ? gItem.weight : 0;
      html += '<div class="at-gear-item" data-gear-id="' + (gi) + '"><span class="at-gear-cb" tabindex="0" role="checkbox" aria-checked="false"></span><span class="nm">' + gName.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</span><span class="wt">' + _atFmtWeight(gWeight) + '</span></div>';
    }
    html += '</div></div>';
  }
  catsEl.innerHTML = html;
}

function atWirePackingPanel(canvas) {
  if (!canvas) return;
  var importBtn = canvas.querySelector('#at-pack-import');
  if (importBtn) {
    importBtn.addEventListener('click', function () {
      atHydratePackingPanel(canvas);
    });
  }
  // Delegate checkbox clicks on gear items.
  var catsEl = canvas.querySelector('#at-packing-categories');
  if (catsEl) {
    catsEl.addEventListener('click', function (ev) {
      var cb = ev.target.closest('.at-gear-cb');
      if (!cb) return;
      var item = cb.closest('.at-gear-item');
      if (!item) return;
      var isChecked = cb.getAttribute('aria-checked') === 'true';
      if (isChecked) {
        cb.setAttribute('aria-checked', 'false');
        item.classList.remove('checked');
      } else {
        cb.setAttribute('aria-checked', 'true');
        item.classList.add('checked');
      }
    });
    // Keyboard support.
    catsEl.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var cb = ev.target.closest('.at-gear-cb');
      if (!cb || ev.target !== cb) return;
      ev.preventDefault();
      cb.click();
    });
  }
}

// ─── PR-AT.2: Map panel ──────────────────────────────────────────────

function atWireMapPanel(canvas) {
  if (!canvas) return;
  var openBtn = canvas.querySelector('#at-map-open-full');
  if (openBtn) {
    openBtn.addEventListener('click', function () {
      if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
        try { window.globalRightInspector.mountPanel('map'); } catch (_) {}
      }
    });
  }
  // Show coordinates if origin is set in draft.
  var draft = atReadTripDraft();
  if (draft && draft.origin) {
    atSetBind(canvas, 'at-map-coords', '📍 ' + draft.origin);
  }
}

// ─── PR-AT.2: Ready checklist ────────────────────────────────────────

function atRefreshReadyProgress(canvas) {
  if (!canvas) return;
  var checks = canvas.querySelectorAll('#at-ready-checks input[type="checkbox"]');
  var checked = 0;
  for (var i = 0; i < checks.length; i++) {
    if (checks[i].checked) checked++;
  }
  var progressEl = canvas.querySelector('[data-bind="at-ready-progress"]');
  if (progressEl) progressEl.textContent = checked + '/' + checks.length;
  var deployBtn = canvas.querySelector('#at-ready-deploy');
  if (deployBtn && deployBtn.classList) {
    if (checked === checks.length) {
      deployBtn.disabled = false;
      deployBtn.classList.remove('locked');
      deployBtn.classList.add('ready');
    } else {
      deployBtn.disabled = true;
      deployBtn.classList.add('locked');
      deployBtn.classList.remove('ready');
    }
  }
}

function atWireReadyChecklist(canvas) {
  if (!canvas) return;
  var checksContainer = canvas.querySelector('#at-ready-checks');
  if (checksContainer) {
    checksContainer.addEventListener('change', function (ev) {
      if (ev.target.matches('input[type="checkbox"][data-ready-check]')) {
        atRefreshReadyProgress(canvas);
        // Persist checks.
        atSaveReadyChecks(canvas);
      }
    });
    // Restore persisted checks.
    atLoadReadyChecks(canvas);
    atRefreshReadyProgress(canvas);
  }
  var deployBtn = canvas.querySelector('#at-ready-deploy');
  if (deployBtn) {
    deployBtn.addEventListener('click', function () {
      if (deployBtn.disabled) return;
      // TODO: actual deploy flow in P4.6.
      if (typeof window !== 'undefined' && window.alert) {
        window.alert('🚀 Mission deployed! Safe travels.');
      }
    });
  }
}

function atSaveReadyChecks(canvas) {
  try {
    if (!window.localStorage || !canvas) return;
    var checks = canvas.querySelectorAll('#at-ready-checks input[type="checkbox"][data-ready-check]');
    var state = {};
    for (var i = 0; i < checks.length; i++) {
      state[checks[i].getAttribute('data-ready-check')] = checks[i].checked;
    }
    window.localStorage.setItem('td_at_ready_checks', JSON.stringify(state));
  } catch (_) {}
}

function atLoadReadyChecks(canvas) {
  try {
    if (!window.localStorage || !canvas) return;
    var raw = window.localStorage.getItem('td_at_ready_checks');
    if (!raw) return;
    var state = JSON.parse(raw);
    if (!state || typeof state !== 'object') return;
    var checks = canvas.querySelectorAll('#at-ready-checks input[type="checkbox"][data-ready-check]');
    for (var i = 0; i < checks.length; i++) {
      var key = checks[i].getAttribute('data-ready-check');
      if (state[key] === true) checks[i].checked = true;
    }
  } catch (_) {}
}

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

// ── Header more-menu wiring ──────────────────────────────────────────
// Toggle the ⋯ dropdown menu visibility. Click outside closes it.
function atWireHeaderMore(canvas) {
  if (!canvas) return;
  var moreBtn = canvas.querySelector('#at-trip-more-btn');
  var moreMenu = canvas.querySelector('#at-trip-more-menu');
  if (!moreBtn || !moreMenu) return;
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

// ── Header weather block click → expand Weather briefing card ───────
function atWireHeaderWeather(canvas) {
  if (!canvas) return;
  var wxBlock = canvas.querySelector('#at-header-weather');
  if (!wxBlock) return;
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

function atWireStickyCtaBar(canvas) {
  if (!canvas) return;
  const completeBtn = canvas.querySelector('#at-cta-complete');
  const journalBtn = canvas.querySelector('#at-cta-journal');
  const shareBtn = canvas.querySelector('#at-cta-share');
  if (completeBtn) {
    completeBtn.addEventListener('click', function () {
      // A.8 PR-N — match the A.7/A.8 style for the 3 sticky-CTA handlers.
      // Drops the legacy typeof-check + fallback pattern; trusts the boot
      // order (globalShowToast is loaded by index-shell.html). console.warn
      // instead of silent catch(_).
      try { window.globalShowToast('Trip marked complete', 'success'); }
      catch (err) { console.warn('[ActiveTripView] complete-trip click threw:', err); }
    });
  }
  if (journalBtn) {
    journalBtn.addEventListener('click', function () {
      // D.3 PR-N — wire the "Open Full Journal" CTA to a real, shell-aware
      // action. The legacy `globalSwitchMainTab('journal')` call routed
      // through the legacy 5-tab result-view (`#view-journal-tab`), which
      // is hidden in the new shell since the Phase 105 shell decommission.
      // Now that `isMissionLocked` is set correctly (via atSyncMissionLockState),
      // the gate passes — but the destination DOM is gone, so the click
      // would silently no-op. The journal lives in the inspector slot
      // (#shell-inspector) as the Quick Add Note + Latest Note cards, so
      // "open full journal" scrolls to + focuses the inspector's input.
      // TODO(P5.x): upgrade to a dedicated shared-modal (mirrors
      // globalOpenAstroEventsInline pattern) for a true full-page journal.
      try {
        // Surface the limitation so the click isn't silently confusing —
        // the user expected a full-page journal, we open the inspector's
        // Quick Add Note instead. The toast is below the scroll/focus
        // path so the inspector opens first, then the toast pops over
        // it (visual flow: see journal, read toast, understand why).
        if (typeof window.globalShowToast === 'function') {
          try { window.globalShowToast('📓 Full journal panel coming soon — opening Quick Add for now', 'info'); }
          catch (_) { /* toast is best-effort */ }
        }
        var insp = document.getElementById('shell-inspector');
        var input = document.getElementById('at-journal-input');
        if (insp) {
          insp.classList.add('inspector-open');
          try { insp.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
        }
        if (input && typeof input.focus === 'function') {
          // 60ms delay = inspector scroll-settle + transitionend window.
          // Magic number — bump to 120ms if focus races the smooth-scroll.
          // preventScroll stops the focus() from re-scrolling the inspector
          // back to top after we just smooth-scrolled it into view.
          setTimeout(function () {
            try { input.focus({ preventScroll: true }); }
            catch (_) { try { input.focus(); } catch (_) {} }
          }, 60);
        }
      } catch (err) { console.warn('[ActiveTripView] open-full-journal click threw:', err); }
    });
  }
  if (shareBtn) {
    shareBtn.addEventListener('click', function (ev) {
      // A.8 PR-N — wire the "Share" CTA. The previous handler shipped a
      // P5.x placeholder toast. globalShareTrip (src/views/TripMainView.html:190)
      // is the canonical wrapper — it opens the SocialShareCard modal
      // with a navigator.share() fallback for mobile-native share. Same
      // pattern as Tab_Summary.html:101 btn-share-trip.
      try { window.globalShareTrip(ev); }
      catch (err) { console.warn('[ActiveTripView] share click threw:', err); }
    });
  }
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
  // Wire the sticky CTA bar (lives in the canvas).
  atWireStickyCtaBar(canvas);
  // Wire the more menu (⋯) dropdown in the trip header.
  atWireHeaderMore(canvas);
  // Wire the header weather block click → expand Weather card.
  atWireHeaderWeather(canvas);
  // PR-AT.2: Wire rail tabs (overview/journal/gear/map/ready).
  atWireRailTabs(canvas);
  // PR-AT.2: Wire canvas-side journal mood buttons + entry form.
  atWireMoodButtons(canvas);
  atWireJournalEntryForm(canvas);
  // PR-AT.2: Wire packing panel (import button + gear checkboxes).
  atWirePackingPanel(canvas);
  // PR-AT.2: Wire map panel.
  atWireMapPanel(canvas);
  // PR-AT.2: Wire ready checklist.
  atWireReadyChecklist(canvas);
  // Open the inspector with the persistent journal sidebar, THEN wire the
  // input/button (they live in the inspector DOM, not the canvas).
  if (window.globalRightInspector) {
    try {
      window.globalRightInspector.setContent(AT_JOURNAL_SIDEBAR_TEMPLATE);
      window.globalRightInspector.open();
    } catch (_) {}
  }
  atWireJournalSidebar();
  atWireInspectorMoodButtons(canvas);
  atRenderLatestNote();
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
    // ── New: Progress bar (65% = mission underway) ────────────────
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
  window.AT_STICKY_CTA_TEMPLATE = AT_STICKY_CTA_TEMPLATE;
  window.atReadJournalNotes = atReadJournalNotes;
  window.atWriteJournalNotes = atWriteJournalNotes;
  window.atFormatJournalTime = atFormatJournalTime;
  window.atRenderLatestNote = atRenderLatestNote;
  window.atWireJournalSidebar = atWireJournalSidebar;
  window.atWireStickyCtaBar = atWireStickyCtaBar;
  atInit();
}
